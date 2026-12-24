"""Litreva scholarly discovery, import and portable exports. Network access is Crossref only."""

import csv
import hashlib
import html
import io
import json
import re
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import uuid
import shutil
import subprocess
import tempfile
import os
from pathlib import PurePath
from functools import lru_cache
import xml.etree.ElementTree as ET

import integrity
import citations


DOI_PATTERN = re.compile(r"10\.\d{4,9}/[^\s<>\"\\]+", re.I)
MAX_UPLOAD = 30 * 1024 * 1024
RIS_KIND = {
    "JOUR": "article", "JFULL": "article", "BOOK": "book", "CHAP": "incollection",
    "CONF": "proceedings", "CPAPER": "inproceedings", "RPRT": "techreport",
    "THES": "phdthesis", "DATA": "dataset", "ELEC": "online", "GEN": "misc",
}
CROSSREF_KIND = {
    "journal-article": "article", "book": "book", "edited-book": "book",
    "book-chapter": "incollection", "proceedings-article": "inproceedings",
    "proceedings": "proceedings", "report": "techreport", "dissertation": "phdthesis",
    "dataset": "dataset", "posted-content": "misc",
}


def _clean(value):
    """Single-line text for metadata."""
    return " ".join(str(value or "").split())


def _year(value):
    match = re.search(r"\b(?:1[4-9]\d{2}|20\d{2}|21\d{2})\b", str(value or ""))
    return match.group() if match else ""


def _doi(value):
    value = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", _clean(value), flags=re.I)
    return value.lower() if DOI_PATTERN.fullmatch(value) else ""


def _plain(value):
    return _clean(html.unescape(re.sub(r"<[^>]+>", " ", value or "")))


def _reference_dois(values):
    """Resolve explicitly cited DOI tokens; preserve punctuation internal to a DOI."""
    unique = {}
    for value in values:
        for match in DOI_PATTERN.finditer(str(value or "")):
            doi = match.group().rstrip(".,;]}").lower()
            while doi.endswith(")") and doi.count(")") > doi.count("("):
                doi = doi[:-1]
            if _doi(doi):
                unique[doi] = None
    return list(unique)


def _keywords(values):
    seen = {}
    for value in values:
        term = _clean(value)
        if term:
            seen.setdefault(term.casefold(), term)
    return list(seen.values())


def _paper(title, authors="", year="", doi="", abstract="", pages=None, origin="", identity="", **extra):
    doi = _doi(doi)
    title = _clean(title)
    if not title:
        raise ValueError("Judul referensi kosong.")
    key = "doi:" + doi if doi else identity or origin + ":" + title
    return dict(
        id=str(uuid.uuid5(uuid.NAMESPACE_URL, key)),
        title=title, authors=_clean(authors), year=_year(year), doi=doi,
        abstract=_clean(abstract), pages=pages or [], role="evidence", source=origin, **extra,
    )


def _crossref(path, *, report_http_errors=False):
    request = urllib.request.Request("https://api.crossref.org/works" + path, headers={
        "User-Agent": "Litreva/1.0 (literature research workspace)", "Accept": "application/json"
    })
    try:
        with urllib.request.urlopen(request, timeout=18) as response:
            payload = response.read(8 * 1024 * 1024 + 1)
        if len(payload) > 8 * 1024 * 1024:
            raise ValueError("Respons Crossref terlalu besar. Persempit pencarian.")
        return json.loads(payload)["message"]
    except urllib.error.HTTPError as error:
        if report_http_errors:
            raise
        if error.code == 404:
            raise ValueError("DOI tidak ditemukan di Crossref.") from error
        raise RuntimeError(f"Crossref mengembalikan HTTP {error.code}. Coba lagi atau impor berkas.") from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise RuntimeError("Crossref belum dapat dihubungi. Periksa koneksi atau impor pustaka lokal.") from error


def _work(item):
    def first(key):
        return (item.get(key) or [""])[0]
    names = [
        author.get("name") or _clean((author.get("given") or "") + " " + (author.get("family") or ""))
        for author in item.get("author", [])
    ]
    years = (item.get("issued") or {}).get("date-parts") or [[]]
    paper = _paper(
        _plain(first("title")), "; ".join(filter(None, names)), years[0][0] if years[0] else "",
        item.get("DOI"), _plain(item.get("abstract")), origin="Crossref", journal=first("container-title"),
        url=item.get("URL", ""), article_url=((item.get("resource") or {}).get("primary") or {}).get("URL"),
        keywords=_keywords(item.get("subject") or []),
        author_names=[{k:a[k] for k in ("family","given","name") if a.get(k)} for a in item.get("author",[])],
        volume=item.get("volume"), issue=item.get("issue"), pagination=item.get("page") or item.get("article-number"),
        references=_reference_dois(ref.get("DOI") or ref.get("unstructured") for ref in item.get("reference", [])),
        citation_count=item.get("is-referenced-by-count"), kind=CROSSREF_KIND.get(item.get("type"), "misc"),
    )
    flags = integrity.flags_from_crossref(item)
    if flags:
        paper["integrity_flags"] = flags
    return paper


def crossref_query(query, year_from, year_to, fields, *, native_terms=False):
    filters=[]
    if fields.get("issn"):
        filters.append("issn:"+fields["issn"])
    for key,year,suffix in [("from-pub-date",year_from,"-01-01"),("until-pub-date",year_to,"-12-31")]:
        if year:
            if not re.fullmatch(r"[1-9]\d{3}",str(year)):
                raise ValueError("Tahun harus empat digit.")
            filters.append(key+":"+str(year)+(suffix if native_terms else ""))
    if year_from and year_to and int(year_from)>int(year_to):
        raise ValueError("Tahun awal melampaui tahun akhir.")
    return {
        **{"query."+key:fields[name] for name,key in
           (("title","bibliographic" if native_terms else "title"),("author","author"),("journal","container-title")) if fields.get(name)},
        **({("query" if native_terms else "query.bibliographic"):query} if query else {}),
        **({"filter":",".join(filters)} if filters else {}),
    }


def search(query,offset=0,year_from=None,year_to=None,fields=None,*,cursor=None,native_terms=False):
    fields=fields or {}
    query = _clean(query)
    if len(query)>2000 or not (query or fields):
        raise ValueError("Kueri harus berisi 1–2.000 karakter.")
    doi = _doi(query)
    if doi:
        papers=[_work(_crossref("/" + urllib.parse.quote(doi, safe="")))] if not offset else []
        return (papers,None,len(papers)) if cursor is not None else papers
    if type(offset) is not int or offset<0:
        raise ValueError("Halaman pencarian di luar batas.")
    params = urllib.parse.urlencode({
        **crossref_query(query,year_from,year_to,fields,native_terms=native_terms),
        **({"sort":"score","order":"desc"} if native_terms and (query or any(fields.get(key) for key in ("title","author","journal"))) else {}),
        "rows": 20,**({"offset":offset} if cursor is None else {"cursor":cursor}),
        "select": "DOI,title,author,issued,abstract,container-title,URL,resource,is-referenced-by-count,type,reference,subject,volume,issue,page",
    })
    data=_crossref("?" + params,report_http_errors=True) if native_terms else _crossref("?" + params)
    items=data.get("items",[])
    papers=[_work(item) for item in items if item.get("title")]
    return (papers,data.get("next-cursor") if len(items)==20 else None,data.get("total-results")) if cursor is not None else papers


def _ocr_pdf(data, pages):
    renderer, ocr = shutil.which("pdftoppm"), shutil.which("tesseract")
    if not renderer or not ocr:
        return
    unread = [idx for idx,text in enumerate(pages,1) if not text.strip()]
    if len(unread) > 25:
        raise ValueError("OCR lokal mendukung hingga 25 halaman kosong per impor. Bagi PDF terlebih dahulu.")
    with tempfile.TemporaryDirectory(prefix="litreva-ocr-") as tmp:
        from pathlib import Path
        path = Path(tmp)
        pdf = path/"input.pdf"
        target = path/"page"
        pdf.write_bytes(data)
        for page in unread:
            try:
                subprocess.run([renderer,"-f",str(page),"-l",str(page),"-singlefile","-scale-to","2000","-png",
                                str(pdf),str(target)],capture_output=True,check=True,timeout=35)
                r = subprocess.run([ocr,str(target.with_suffix(".png")),"stdout","-l",os.getenv("LITREVA_OCR_LANG","eng")],
                                   capture_output=True,check=True,timeout=45)
                pages[page-1] = r.stdout.decode("utf-8",errors="replace").replace("\x00","")
            except (subprocess.SubprocessError,OSError) as exc:
                raise ValueError("OCR lokal gagal. Periksa instalasi, paket bahasa, atau halaman PDF.") from exc


def _pdf(filename, data, digest):
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ValueError("PDF terkunci. Unggah salinan yang dapat dibaca.")
        if len(reader.pages) > 600:
            raise ValueError("PDF melebihi 600 halaman. Unggah bagian yang relevan.")
        pages, table_blocks = [], {}
        total = 0
        for page_number, page in enumerate(reader.pages,1):
            text = (page.extract_text() or "").replace("\x00", "")
            total += len(text)
            if total > 8_000_000:
                raise ValueError("Teks PDF terlalu besar. Unggah bagian yang relevan.")
            pages.append(text)
            if re.search(r"(?im)\b(?:table|tabel)\s*[.:]?\s*\d{1,3}\b",text):
                try:
                    layout=(page.extract_text(extraction_mode="layout") or "").replace("\x00","")
                    blocks=[]
                    for match in re.finditer(r"(?im)^ *\b(?:table|tabel)\s*[.:]?\s*\d{1,3}\b[^\n]*",layout):
                        lines=layout[match.start():].splitlines()[:28]
                        rows=[line.rstrip() for line in lines if line.strip()]
                        if sum(bool(re.search(r"\S {2,}\S",line)) for line in rows[1:])>=2:
                            blocks.append("\n".join(rows)[:2600])
                    if blocks:
                        table_blocks[str(page_number)]=blocks[:4]
                except (PdfReadError,ValueError,TypeError,KeyError):
                    pass
        if not any(text.strip() for text in pages):
            _ocr_pdf(data,pages)
        if not any(text.strip() for text in pages):
            raise ValueError("PDF tidak berisi teks terbaca. Unggah salinan dengan OCR.")
        info = reader.metadata or {}
        try:
            xmp = reader.xmp_metadata
            xmp_title = (xmp.dc_title.get("x-default") if xmp else "") or ""
            xmp_authors = "; ".join(xmp.dc_creator or []) if xmp else ""
        except Exception:
            xmp_title, xmp_authors = "", ""
    except ValueError:
        raise
    except Exception as error:
        raise ValueError("PDF rusak atau struktur dokumen tidak dapat dibaca.") from error
    first = pages[0]
    title = xmp_title or info.get("/Title") or PurePath(filename).stem
    authors = xmp_authors or info.get("/Author") or ""
    # Some journal PDFs place the title and byline after the abstract in extraction order.
    tail = re.search(r"(?im)^keywords?[^\n]*\n([\s\S]{10,600})$", first.strip())
    if tail and not xmp_title and not info.get("/Title"):
        lines = tail.group(1).strip().splitlines()
        if len(lines) > 1 and re.search(r"\w[¹²³1-9][,* ]", lines[-1]):
            title = _clean(" ".join(lines[:-1]))
            if not authors:
                authors = re.sub(r"\s*(?:,\s*|\s+and\s+)", "; ", re.sub(r"(?<=\w)[\d*]+", "", lines[-1]))
    doi = info.get("/doi") or ""
    if not _doi(doi):
        labelled=re.search(r"\bDOI\s*:\s*("+DOI_PATTERN.pattern+r")",first,re.I)
        match=DOI_PATTERN.search(labelled[1] if labelled else _clean(info.get("/Subject"))+" "+first[:3000])
        doi = match.group().rstrip(".,;") if match else ""
    abstract_match = re.search(r"(?is)\babstract\b[:\s]*(.{30,8000}?)(?:\n\s*(?:keywords?|lay summary|introduction)\b|$)", first)
    abstract = abstract_match.group(1) if abstract_match else ""
    # Publication year must come from the article text, not the PDF modification date.
    year = _year(first[:1600])
    return _paper(title, authors, year, doi, abstract, pages=pages, origin=filename, identity=digest,
                  **({"table_blocks":table_blocks} if table_blocks else {}))


def _ris(text, filename, digest):
    records, fields, tag = [], {}, None
    def append():
        def val(*keys):
            return next((fields[key][0] for key in keys if fields.get(key)), "")
        if fields:
            refs = [value for key in ("CR", "RF") for value in fields.get(key, [])]
            refs.extend(note for note in fields.get("N1", [])
                        if re.match(r"(?i)^\s*(?:cited references|references|referensi)\s*:", note))
            records.append(_paper(val("TI", "T1", "CT"), "; ".join(fields.get("AU") or fields.get("A1") or []),
                val("PY", "Y1", "DA"), val("DO"), val("AB", "N2"), origin=filename,
                identity=f"{digest}:{len(records)}", journal=val("JO", "JF", "T2"),
                keywords=_keywords(k for line in fields.get("KW", []) for k in line.split(";")),
                references=_reference_dois(refs),
                kind=RIS_KIND.get(val("TY"), "misc"), ris_type=val("TY"), url=val("UR")))
    for line in text.splitlines():
        match = re.match(r"^([A-Z0-9]{2})\s{1,3}-\s?(.*)$", line)
        if match:
            tag, value = match.groups()
            if tag in ("TY", "ER"):
                append()
                fields = {}
            if tag != "ER":
                fields.setdefault(tag, []).append(value)
        elif fields.get(tag) and line.strip():
            fields[tag][-1] += " " + line.strip()
    append()
    return records


def _bibtex(text, filename, digest):
    """Read balanced braced/quoted fields and preserve multiline values."""
    records, terms, pos = [], {}, 0
    start = re.compile(r"@([A-Za-z]+)\s*([({])")
    while match := start.search(text, pos):
        kind, opening = match.groups()
        closing = "}" if opening == "{" else ")"
        pos = match.end()
        depth, quoted, escaped = 1, False, False
        body_start = pos
        while pos < len(text) and depth:
            character = text[pos]
            if not escaped:
                if character == '"' and depth == 1:
                    quoted = not quoted
                elif not quoted:
                    depth += (character == opening) - (character == closing)
            escaped = character == "\\" and not escaped
            pos += 1
        if depth:
            raise ValueError("Entri BibTeX belum ditutup dengan benar.")
        body = text[body_start:pos-1]
        if kind.lower() in ("comment", "preamble"):
            continue
        if kind.lower() != "string":
            _, delimiter, body = body.partition(",")
            if not delimiter:
                raise ValueError("Entri BibTeX tidak memiliki kolom.")
        i, fields = 0, {}
        while i < len(body):
            key = re.match(r"[, \r\n\t]*([\w:-]+)\s*=\s*", body[i:])
            if not key:
                if body[i:].strip(" ,\r\n\t"):
                    raise ValueError("Format kolom BibTeX tidak dikenali.")
                break
            i += key.end()
            field = key.group(1).lower()
            pieces = []
            while i < len(body):
                if body[i] in '{"':
                    opener = body[i]
                    end = '"' if opener == '"' else '}'
                    i += 1
                    begin, nesting = i, 0
                    while i < len(body):
                        c = body[i]
                        if c == "\\":
                            i += 2
                            continue
                        if c == end and not nesting:
                            break
                        nesting += (c == "{") - (c == "}" and nesting > 0)
                        i += 1
                    if i >= len(body):
                        raise ValueError("Nilai kolom BibTeX belum ditutup.")
                    pieces.append(body[begin:i])
                    i += 1
                else:
                    token = re.match(r"[\w:./-]+", body[i:])
                    if not token:
                        raise ValueError("Nilai BibTeX tidak valid.")
                    raw = token.group()
                    pieces.append(terms.get(raw.lower(), raw))
                    i += token.end()
                while i < len(body) and body[i].isspace():
                    i += 1
                if i >= len(body) or body[i] != "#":
                    break
                i += 1
                while i < len(body) and body[i].isspace():
                    i += 1
            value = "".join(pieces)
            value = re.sub(r"(?<!\\)[{}]", "", value)
            fields[field] = re.sub(r"\\([{}%&#_$])", r"\1", value).replace(r"\textbackslash", "\\")
        if kind.lower() == "string":
            terms.update(fields)
            continue
        records.append(_paper(fields.get("title"), re.sub(r"\s+and\s+", "; ", fields.get("author", "")),
            fields.get("year") or fields.get("date"), fields.get("doi"), fields.get("abstract"), origin=filename,
            identity=f"{digest}:{len(records)}", journal=fields.get("journal", "") or fields.get("booktitle", ""),
            kind=kind.lower(), url=fields.get("url", ""),
            keywords=_keywords(re.split("[;,]", fields.get("keywords", ""))),
            references=_reference_dois(fields.get(key) for key in
                ("references", "cited-references", "cited_references", "citedreferences", "referenced-dois"))))
    return records


PDF_RETRIEVAL_VERSION = 3
MANUAL_PDF_STATUSES = {"needs_access", "retry", "blocked_by_source"}
PDF_TIMEOUT = 30
PMC_BUCKET = "https://pmc-oa-opendata.s3.amazonaws.com/"
OPEN_PDF_HOSTS = {
    "europepmc.org", "www.ebi.ac.uk", "pmc.ncbi.nlm.nih.gov", "ftp.ncbi.nlm.nih.gov",
    "pmc-oa-opendata.s3.amazonaws.com", "real.mtak.hu", "journals.plos.org",
    "arxiv.org", "export.arxiv.org", "zenodo.org", "osf.io",
    "onlinelibrary.wiley.com", "api.onlinelibrary.wiley.com", "www.mdpi.com", "mdpi.com",
    "mdpi-res.com", "www.frontiersin.org", "public-pages-files-2025.frontiersin.org",
    "link.springer.com", "bmccancer.biomedcentral.com", "bmcmedicine.biomedcentral.com",
    "www.nature.com", "www.dovepress.com", "www.cureus.com",
}


def mark_manual_pdf(agent, ident, status, at=""):
    agent.setdefault("manualUpload", {})[ident] = {
        "auto": True, "at": at or status.get("at") or "",
        "status": status.get("status") or "", "detail": status.get("detail") or "",
        "version": status.get("version") or PDF_RETRIEVAL_VERSION}


def clear_manual_pdf(agent, ident):
    entries = agent.get("manualUpload")
    if isinstance(entries, dict):
        entries.pop(ident, None)
        if not entries:
            agent.pop("manualUpload", None)


@lru_cache(maxsize=512)
def _retrieval_json(url):
    with urllib.request.urlopen(url, timeout=PDF_TIMEOUT) as response:
        raw = response.read(2_000_001)
    if len(raw) > 2_000_000:
        raise ValueError("Respons metadata terlalu besar.")
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("Respons metadata tidak valid.")
    return value


def _open_pdf_url(url):
    try:
        link=urllib.parse.urlsplit(url or "")
        return (link.scheme=="https" and link.hostname in OPEN_PDF_HOSTS and
                link.port in (None,443) and not (link.username or link.password))
    except ValueError:
        return False


class _OpenPdfRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        if not _open_pdf_url(newurl):
            raise ValueError("Pengalihan PDF menuju situs di luar repositori yang didukung.")
        return super().redirect_request(req,fp,code,msg,headers,newurl)


def _open_pdf_bytes(url):
    if not _open_pdf_url(url):
        raise ValueError("Repositori PDF perlu dibuka melalui tautan sumber.")
    with urllib.request.build_opener(_OpenPdfRedirect()).open(url,timeout=PDF_TIMEOUT) as response:
        return response.read(MAX_UPLOAD+1)


def pmc_open_pdf(doi, pmcid=""):
    doi = _doi(doi)
    if not pmcid:
        args = urllib.parse.urlencode({"ids": doi, "format": "json", "idtype": "doi", "tool": "litreva"})
        result = _retrieval_json("https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?" + args)
        match = next((row for row in result.get("records", []) if _doi(row.get("doi")) == doi
                      and re.fullmatch(r"PMC[0-9]+", row.get("pmcid") or "")), None)
        if not match:
            return None, None
        pmcid = match["pmcid"]
    if not re.fullmatch(r"PMC[0-9]+", pmcid):
        raise ValueError("Identitas PMC tidak valid.")
    query = urllib.parse.urlencode({"list-type": 2, "prefix": pmcid + ".", "delimiter": "/", "max-keys": 1000})
    with urllib.request.urlopen(PMC_BUCKET + "?" + query, timeout=PDF_TIMEOUT) as response:
        raw = response.read(500_001)
    if len(raw) > 500_000:
        raise ValueError("Daftar versi PMC terlalu besar.")
    try:
        resource = ET.fromstring(raw)
    except ET.ParseError as error:
        raise ValueError("Respons PMC tidak valid.") from error
    ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
    if resource.findtext("s:IsTruncated", namespaces=ns) == "true":
        raise ValueError("Daftar versi PMC belum lengkap.")
    versions = []
    for entry in resource.findall("s:CommonPrefixes/s:Prefix", ns):
        match = re.fullmatch(re.escape(pmcid) + r"\.([1-9][0-9]*)/", entry.text or "")
        if match:
            version = pmcid + "." + match[1]
            metadata = _retrieval_json(PMC_BUCKET + version + "/" + version + ".json")
            if metadata.get("pmcid") != pmcid or (doi and _doi(metadata.get("doi")) != doi):
                continue
            if metadata.get("pdf_url"):
                versions.append((metadata.get("is_manuscript") not in (True, "yes"), int(match[1]), version))
    # PMC versions may represent author manuscripts; prefer the published version.
    for _, _, version in sorted(versions, reverse=True):
        url = PMC_BUCKET + version + "/" + version + ".pdf"
        try:
            return url, _open_pdf_bytes(url)
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
    return None, None


def retrieve_open_pdf(paper,openalex_key=""):
    """Try open PDF locations and verify identity before attaching a document."""
    doi = _doi(paper.get("doi") or "")
    status={"provider":"","status":"needs_access","url":"","detail":"",
            "version":PDF_RETRIEVAL_VERSION,"attempts":[]}
    pmid=next((match[1] for value in (paper.get("url"),paper.get("article_url"))
               if (match:=re.fullmatch(r"https://(?:pubmed\.ncbi\.nlm\.nih\.gov/|europepmc\.org/article/MED/)([0-9]+)/?",str(value or "")))), "")
    if not (doi or pmid):
        status["detail"]="DOI dan PMID belum tersedia. Buka tautan artikel atau unggah PDF yang sudah diverifikasi."
        return status,None,None

    def attached(provider,url,raw,exact=False):
        if not raw.startswith(b"%PDF-") or len(raw)>MAX_UPLOAD:
            raise ValueError("Sumber tidak mengirim PDF yang dapat diimpor.")
        parsed=ingest("fulltext.pdf",raw)[0]
        if not any(str(page or "").strip() for page in parsed.get("pages") or []):
            raise ValueError("PDF tidak memiliki teks yang dapat dibaca; unggah salinan berteks atau gunakan OCR.")
        found=_doi(parsed.get("doi") or "")
        if (doi and found and found!=doi) or (exact and (not doi or found!=doi)):
            raise ValueError("Identitas DOI PDF tidak cocok atau tidak dapat dikonfirmasi.")
        status.update(provider=provider,status="retrieved",url=url,
                      detail="PDF terbuka terverifikasi dari "+provider+".")
        return status,parsed,raw

    def failure(provider, error):
        code = getattr(error, "code", None)
        if code in (401, 403):
            result = "blocked_by_source"
        elif code == 404:
            result = "not_found"
        elif code in (408, 429) or (code is not None and code >= 500) or (code is None and isinstance(error, OSError)):
            result = "retry"
        else:
            result = "unusable"
        detail = f"HTTP {code}" if code else (str(error) if isinstance(error, ValueError) else "Koneksi gagal atau melewati batas waktu.")
        status["attempts"].append({"provider": provider, "result": result, "detail": detail})

    stored=paper.get("pdf_url")
    if doi and _open_pdf_url(stored):
        try:
            return attached("Tautan PDF dari indeks",stored,_open_pdf_bytes(stored),exact=True)
        except (OSError,ValueError,RuntimeError) as error:
            failure("Tautan PDF dari indeks",error)

    pmc_tried = False
    if doi:
        pmc_tried = True
        try:
            url, raw = pmc_open_pdf(doi)
            if url:
                return attached("PubMed Central", url, raw)
            status["attempts"].append({"provider": "PubMed Central", "result": "not_found"})
        except (OSError, ValueError, RuntimeError) as error:
            failure("PubMed Central", error)
            pmc_tried = False

    lookup=f'DOI:"{doi}"' if doi else f'EXT_ID:{pmid} AND SRC:MED'
    query=urllib.parse.urlencode({"query":lookup,"format":"json","resultType":"core","pageSize":10})
    catalog="https://www.ebi.ac.uk/europepmc/webservices/rest/search?"+query
    pmcid, match = "", {}
    try:
        result = _retrieval_json(catalog)
        match = next((row for row in result.get("resultList", {}).get("result", [])
                      if (_doi(row.get("doi")) == doi if doi else str(row.get("pmid")) == pmid)), {})
        doi = doi or _doi(match.get("doi"))
        if re.fullmatch(r"PMC[0-9]+", match.get("pmcid") or ""):
            pmcid = match["pmcid"]
        if not pmcid or match.get("isOpenAccess") != "Y":
            status["attempts"].append({"provider": "Europe PMC", "result": "not_found"})
    except (OSError, ValueError, RuntimeError) as error:
        failure("Europe PMC", error)

    if not pmc_tried and pmcid:
        try:
            url, raw = pmc_open_pdf(doi, pmcid)
            if url:
                return attached("PubMed Central", url, raw)
            status["attempts"].append({"provider": "PubMed Central", "result": "not_found"})
        except (OSError, ValueError, RuntimeError) as error:
            failure("PubMed Central", error)

    if pmcid and match.get("isOpenAccess") == "Y":
        url = "https://europepmc.org/backend/ptpmcrender.fcgi?accid=" + pmcid + "&blobtype=pdf"
        try:
            return attached("Europe PMC", url, _open_pdf_bytes(url))
        except (OSError, ValueError, RuntimeError) as error:
            failure("Europe PMC", error)

    key = openalex_key or os.getenv("OPENALEX_API_KEY")
    if doi:
        try:
            endpoint = "https://api.openalex.org/works/doi:" + urllib.parse.quote(doi, safe="/") + "?"
            query = {"select": "doi,best_oa_location,locations"}
            if key:
                query["api_key"] = key
            work = _retrieval_json(endpoint + urllib.parse.urlencode(query))
            locations = [work.get("best_oa_location") or {}, *(work.get("locations") or [])]
            urls = dict.fromkeys(row.get("pdf_url") for row in locations if row.get("is_oa") is True
                                 and row.get("pdf_url") != stored and _open_pdf_url(row.get("pdf_url")))
            if _doi(work.get("doi")) == doi:
                for url in list(urls)[:5]:
                    try:
                        return attached("OpenAlex", url, _open_pdf_bytes(url), exact=True)
                    except (OSError, ValueError, RuntimeError) as error:
                        failure("OpenAlex", error)
            if not urls or _doi(work.get("doi")) != doi:
                status["attempts"].append({"provider": "OpenAlex", "result": "not_found"})
        except (OSError, ValueError, RuntimeError) as error:
            failure("OpenAlex", error)

    email = os.getenv("LITREVA_UNPAYWALL_EMAIL", "").strip()
    if doi and email:
        try:
            endpoint = "https://api.unpaywall.org/v2/" + urllib.parse.quote(doi, safe="")
            work = _retrieval_json(endpoint + "?" + urllib.parse.urlencode({"email": email}))
            locations = [work.get("best_oa_location") or {}, *(work.get("oa_locations") or [])]
            urls = dict.fromkeys(row.get("url_for_pdf") for row in locations
                                 if row.get("url_for_pdf") != stored and _open_pdf_url(row.get("url_for_pdf")))
            if _doi(work.get("doi")) == doi:
                for url in list(urls)[:5]:
                    try:
                        return attached("Unpaywall", url, _open_pdf_bytes(url), exact=True)
                    except (OSError, ValueError, RuntimeError) as error:
                        failure("Unpaywall", error)
            if not urls or _doi(work.get("doi")) != doi:
                status["attempts"].append({"provider": "Unpaywall", "result": "not_found"})
        except (OSError, ValueError, RuntimeError) as error:
            failure("Unpaywall", error)

    summary = "; ".join(item["provider"] + ": " + item.get("detail", item["result"]) for item in status["attempts"])
    results = {item["result"] for item in status["attempts"]}
    if "retry" in results:
        status["status"] = "retry"
    elif "blocked_by_source" in results:
        status["status"] = "blocked_by_source"
    status["detail"] = "PDF belum diperoleh. " + summary + ". Buka sumber atau unggah PDF terverifikasi."
    return status, None, None


def ingest(filename, data):
    filename = PurePath(str(filename).replace("\\", "/")).name
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise ValueError("Berkas kosong.")
    if len(data) > MAX_UPLOAD:
        raise ValueError("Batas ukuran berkas adalah 30 MB.")
    suffix = PurePath(filename.lower()).suffix
    digest = hashlib.sha256(data).hexdigest()
    if suffix == ".pdf":
        return [_pdf(filename, data, digest)]
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = data.decode("utf-16") if data[:2] in (b"\xff\xfe", b"\xfe\xff") else data.decode("cp1252")
        except UnicodeError as error:
            raise ValueError("Pengodean teks tidak dikenali. Simpan ulang sebagai UTF-8.") from error
    if suffix == ".ris":
        records = _ris(text, filename, digest)
    elif suffix in (".bib", ".bibtex"):
        records = _bibtex(text, filename, digest)
    elif suffix in (".doi", ".txt") or filename.lower() == "doi":
        entries = list(dict.fromkeys(_doi(line.strip()) for line in text.splitlines() if line.strip()))
        if not entries or "" in entries:
            raise ValueError("Masukkan DOI valid, satu DOI per baris.")
        records = [search(doi)[0] for doi in entries]
    else:
        raise ValueError("Pilih PDF, RIS, BibTeX, atau daftar DOI.")
    if not records:
        raise ValueError("Tidak ada referensi yang dapat diimpor dari berkas.")
    return records


def _authors(paper):
    return [a.strip() for a in (paper.get("authors") or "").split(";") if a.strip()]


def _references(fmt, papers):
    entries = []
    for index, paper in enumerate(papers, 1):
        authors = _authors(paper)
        if fmt == "ris":
            kind = paper.get("kind", "article")
            ris_type = paper.get("ris_type") or next((tag for tag, bib in RIS_KIND.items() if bib == kind), "GEN")
            values = [("TY", ris_type), ("TI", paper.get("title"))]
            values.extend(("AU", name) for name in authors)
            values.extend((tag, paper.get(field)) for tag, field in [
                ("PY", "year"), ("JO", "journal"), ("DO", "doi"), ("AB", "abstract"), ("UR", "url")])
            values.extend(("KW", word) for word in paper.get("keywords", []))
            refs = paper.get("references") or []
            if refs:
                values.append(("N1", "Cited references: " + "; ".join(refs)))
            entries.append("\n".join(f"{tag}  - {_clean(value)}" for tag, value in values if value) + "\nER  -")
        else:
            values = dict(title=paper.get("title"), author=" and ".join(authors), year=paper.get("year"),
                          journal=paper.get("journal"), doi=paper.get("doi"), abstract=paper.get("abstract"),
                          keywords=", ".join(paper.get("keywords") or []), url=paper.get("url"),
                          references="; ".join(paper.get("references") or []))
            def tex(value):
                return re.sub(r"[\\{}&#%_$]", lambda m: r"\textbackslash{}" if m[0] == "\\" else "\\" + m[0], _clean(value))
            kind = paper.get("kind", "article")
            kind = kind if re.fullmatch(r"[a-z]+", kind) else "misc"
            entries.append(f"@{kind}{{litreva{index},\n" +
                ",\n".join(f"  {key} = {{{tex(val)}}}" for key, val in values.items() if val) + "\n}")
    return ("\n\n".join(entries) + "\n").encode("utf-8")


def _csv(state):
    cols = list(dict.fromkeys(c.get("name") if isinstance(c, dict) else c for c in state.get("columns", [])))
    cells = {}
    for cell in state.get("cells", []):
        name = cell.get("column", "")
        if name and name not in cols:
            cols.append(name)
        cells[cell.get("paper_id"), name] = cell
    cols = [c for c in cols if c]
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    def row(values):
        out = []
        for value in values:
            val = str(value if value is not None else "")
            if val.startswith(("\t", "\r", "\n")) or val.lstrip().startswith(("=", "+", "-", "@")):
                val = "'" + val
            out.append(val)
        writer.writerow(out)
    header = ["Judul", "Penulis", "Tahun", "DOI"]
    for col in cols:
        header.extend((col, col+" · status", col+" · halaman", col+" · kutipan"))
    row(header)
    for paper in state.get("papers", []):
        values = [paper.get(k) for k in ("title","authors","year","doi")]
        for col in cols:
            c = cells.get((paper.get("id"), col), {})
            values.extend((c.get("value"), c.get("status") or ("tersedia" if c.get("value") else "belum dinilai"),
                           c.get("page"), c.get("quote")))
        row(values)
    return buffer.getvalue().encode("utf-8-sig")


def _word(state):
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt, RGBColor

    def safe(text):
        return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", str(text or ""))

    inline_markup = re.compile(
        r"\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|<u>(.*?)</u>|<s>(.*?)</s>|<sup>(.*?)</sup>|"
        r"<sub>(.*?)</sub>|<mark>(.*?)</mark>|\*(.+?)\*", re.I)

    def add_runs(paragraph, text, bold=False, italic=False, underline=False,
                 strike=False, superscript=False, subscript=False, highlight=False):
        def style_run(run):
            if bold: run.bold = True
            if italic: run.italic = True
            if underline: run.underline = True
            if strike: run.font.strike = True
            if superscript: run.font.superscript = True
            if subscript: run.font.subscript = True
            if highlight: run.font.highlight_color = WD_COLOR_INDEX.YELLOW

        value = safe(text)
        position = 0
        for match in inline_markup.finditer(value):
            if match.start() > position:
                style_run(paragraph.add_run(value[position:match.start()]))
            if match.group(1) is not None:
                add_runs(paragraph, match.group(1), True, True, underline, strike, superscript, subscript, highlight)
            elif match.group(2) is not None:
                add_runs(paragraph, match.group(2), True, italic, underline, strike, superscript, subscript, highlight)
            elif match.group(3) is not None:
                add_runs(paragraph, match.group(3), bold, italic, True, strike, superscript, subscript, highlight)
            elif match.group(4) is not None:
                add_runs(paragraph, match.group(4), bold, italic, underline, True, superscript, subscript, highlight)
            elif match.group(5) is not None:
                add_runs(paragraph, match.group(5), bold, italic, underline, strike, True, subscript, highlight)
            elif match.group(6) is not None:
                add_runs(paragraph, match.group(6), bold, italic, underline, strike, superscript, True, highlight)
            elif match.group(7) is not None:
                add_runs(paragraph, match.group(7), bold, italic, underline, strike, superscript, subscript, True)
            else:
                add_runs(paragraph, match.group(8), bold, True, underline, strike, superscript, subscript, highlight)
            position = match.end()
        if position < len(value):
            style_run(paragraph.add_run(value[position:]))

    def list_style(base, level):
        if level <= 0:
            return base
        name = f"{base} {level + 1}"
        return name if name in [style.name for style in doc.styles] else base

    def add_list_paragraph(base, level, text):
        style_name = list_style(base, level)
        paragraph = doc.add_paragraph(style=style_name)
        if level > 0 and style_name == base:
            paragraph.paragraph_format.left_indent = Pt(18 * level)
        add_runs(paragraph, text)
        return paragraph

    def add_quote_paragraph(text):
        try:
            paragraph = doc.add_paragraph(style="Quote")
        except KeyError:
            paragraph = doc.add_paragraph()
        add_runs(paragraph, text)
        return paragraph

    def add_heading_runs(level, text):
        style = "Title" if level == 0 else f"Heading {min(int(level), 3)}"
        paragraph = doc.add_paragraph(style=style)
        add_runs(paragraph, text)
        return paragraph

    doc = Document()
    front = (state.get("methods") or {}).get("manuscript") or {}
    title = safe(front.get("title")).strip() or safe(state.get("name")).strip() or "Manuskrip"
    doc.core_properties.title = title
    doc.core_properties.author = safe(front.get("authors"))
    doc.core_properties.keywords = safe(front.get("keywords"))
    page = doc.sections[0]
    page.page_width, page.page_height = Mm(210), Mm(297)
    page.left_margin = page.right_margin = page.top_margin = page.bottom_margin = Mm(25)
    footer = page.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    page_number = OxmlElement("w:fldSimple")
    page_number.set(qn("w:instr"), "PAGE")
    footer._p.append(page_number)
    style = doc.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(12)
    style.paragraph_format.line_spacing = 1.5
    style.paragraph_format.space_after = Pt(6)
    for name, size in (("Title",20),("Heading 1",15),("Heading 2",13),("Heading 3",12)):
        heading_style=doc.styles[name]
        heading_style.font.name = "Times New Roman"
        heading_style.font.size = Pt(size)
        heading_style.font.bold = True
        heading_style.font.color.rgb = RGBColor.from_string("171717")
        heading_style.paragraph_format.keep_with_next = True
    add_heading_runs(0, title)
    for key in ("authors","affiliation"):
        for line in safe(front.get(key)).splitlines():
            if line.strip():
                add_runs(doc.add_paragraph(), line.strip())
    keywords = safe(front.get("keywords")).strip()
    english = str(state.get("language") or "").strip().lower() in {"en","en-us","en-gb","english","inggris","bahasa inggris"}
    keyword_label = "Keywords" if english else "Kata kunci"
    papers = state.get("papers") or []
    draft = safe(state.get("draft"))
    if not draft.strip():
        raise ValueError("Naskah kosong. Tulis atau buat draf sebelum mengekspor full paper.")
    used = {}
    citation_style=state.get("citation_style","existing")
    if citation_style not in citations.STYLES:
        raise ValueError("Pilih gaya sitasi yang valid.")
    by_id={paper["id"]:paper for paper in papers}

    def names(paper):
        if paper.get("author_names"):
            return [entry if entry.get("family") else {"literal":entry.get("literal") or entry.get("name","")}
                    for entry in paper["author_names"]]
        return [{"family":value.split(",",1)[0].strip(),"given":value.split(",",1)[1].strip()}
                if "," in value else {"literal":value} for value in _authors(paper)]

    def short_author(paper):
        return citations.short_author(paper,citation_style)

    def track(paper):
        used[paper["id"]]=paper
        return list(used).index(paper["id"])+1

    def explicit(match):
        keys=match.group(1).split(";")
        if not all(key in by_id for key in keys):
            raise ValueError("Salah satu referensi tertaut sudah tidak tersedia dalam pustaka.")
        refs=[by_id[key] for key in dict.fromkeys(keys)]
        numbers=[track(paper) for paper in refs]
        if citation_style in citations.AUTHOR_DATE:
            def label(paper):
                return author_date_labels.get(paper["id"],{}).get("year") or citations._year(paper.get("year")) or "n.d."
            ordered=sorted(refs,key=lambda paper:(citations.short_author(paper,citation_style).casefold(),label(paper).casefold(),paper["id"]))
            separator=" " if citation_style=="chicago" else ", "
            return "("+"; ".join(f"{citations.short_author(paper,citation_style)}{separator}{label(paper)}" for paper in ordered)+")"
        if citation_style=="mla":
            ordered=sorted(refs,key=lambda paper:(citations.short_author(paper,"mla").casefold(),
                                                  safe(paper.get("title")).casefold(),paper["id"]))
            return "("+"; ".join(citations.short_author(paper,"mla") for paper in ordered)+")"
        return "["+", ".join(map(str,numbers))+"]"
    # Accepted proposals already carry a bibliography whose numbers refer to
    # cited papers in evidence order, independent of the library sort order.
    bibliography=re.search(r"(?im)^[ \t]*(?:#{1,6}[ \t]*)?(?:references|daftar pustaka|referensi|bibliography|referencias|bibliograf[ií]a|références|bibliographie|literaturverzeichnis|literatur|referências)[ \t]*$",draft)
    has_bibliography=bool(bibliography)
    if citation_style!="existing" and bibliography:
        tail=draft[bibliography.end():].strip()
        body=draft[:bibliography.start()]
        old_refs={}
        for ref in re.finditer(r"(?m)^\[(\d+)\]\s+(.+)$",tail):
            text=ref[2]
            doi=re.search(r"https://doi\.org/(\S+)$",text)
            matches=[paper for paper in papers if doi and _doi(paper.get("doi"))==_doi(doi[1].rstrip(".;,"))]
            if not matches:
                matches=[paper for paper in papers if paper.get("title") and f". {paper['title']}." in text]
            if len(matches)==1:
                old_refs[ref[1]]=matches[0]["id"]
        if not tail or (len(old_refs)==len(tail.splitlines()) and all(
                value.strip() in old_refs for match in re.finditer(r"\[([0-9]+(?:,\s*[0-9]+)*)\]",body)
                for value in match[1].split(","))):
            draft=re.sub(r"\[([0-9]+(?:,\s*[0-9]+)*)\]",
                         lambda match:"[@"+ ";".join(old_refs[value.strip()] for value in match[1].split(","))+"]",body) if tail else body
            has_bibliography=False
        else:
            raise ValueError("Daftar pustaka lama memiliki entri tanpa kecocokan unik. Periksa referensi dan sisipkan sitasi tertaut sebelum mengubah gaya.")
    if citation_style=="existing" and has_bibliography and re.search(r"\[@",draft):
        raise ValueError("Untuk menggabungkan sitasi tertaut dengan daftar pustaka, pilih APA atau Vancouver.")
    if not has_bibliography:
        def link_legacy(match):
            key=match[1]
            if key in by_id:
                return "[@"+key+"]"
            if key.isdigit() and 0<int(key)<=len(papers):
                return "[@"+papers[int(key)-1]["id"]+"]"
            return match[0]
        draft=re.sub(r"\[([A-Za-z0-9_-]+)\]",link_legacy,draft)
    linked_papers,linked_ids=[],set()
    for match in re.finditer(r"\[@([A-Za-z0-9_-]+(?:;[A-Za-z0-9_-]+)*)\]",draft):
        for key in match.group(1).split(";"):
            if key in by_id and key not in linked_ids:
                linked_ids.add(key)
                linked_papers.append(by_id[key])
    author_date_labels=(citations._labels(linked_papers,citation_style)
                        if citation_style in citations.AUTHOR_DATE else {})
    draft=re.sub(r"\[@([A-Za-z0-9_-]+(?:;[A-Za-z0-9_-]+)*)\]",explicit,draft)
    lines = draft.strip().splitlines()
    if lines and lines[0].strip().lstrip("#").strip() in {title,safe(state.get("name")).strip()}:
        lines = lines[1:]
    from research_exports import statements
    added=[line for name,body in statements(state) for line in ["## "+name,*body]]
    if added:
        # A bibliography written inside the draft stays last.
        position=next((i for i,line in enumerate(lines) if re.fullmatch(
            r"(?i)\s*(?:#{1,6}\s*)?(?:references|daftar pustaka|referensi|bibliography)\s*",line)),len(lines))
        lines[position:position]=added
    outline = state.get("outline") or ""
    headings = {x.strip().lstrip("#").strip() for x in outline.splitlines()} if isinstance(outline, str) else set()
    headings.update(("Abstrak", "Pendahuluan", "Metode", "Hasil", "Referensi", "Deklarasi dan informasi tambahan",
        "Methods", "Results", "Declarations", "Metode penelusuran", "Hasil sintesis", "Pembahasan",
        "Keterbatasan", "Kesimpulan", "Daftar pustaka", "Abstract", "Introduction", "Search methods",
        "Findings", "Discussion", "Limitations", "Conclusion", "References"))
    abstract_started=False
    align_map={"left":WD_ALIGN_PARAGRAPH.LEFT,"center":WD_ALIGN_PARAGRAPH.CENTER,
               "right":WD_ALIGN_PARAGRAPH.RIGHT,"justify":WD_ALIGN_PARAGRAPH.JUSTIFY}
    aligned_line=re.compile(r'^<(p|div)\b[^>]*\bstyle\s*=\s*["\']([^"\']*)["\'][^>]*>([\s\S]*?)</\1>$', re.I)
    def indent_level(raw):
        match=re.match(r"[ \t]*", raw)
        spaces=sum(2 if ch=="\t" else 1 for ch in (match.group(0) if match else ""))
        return min(2, spaces//2)
    def add_keywords():
        paragraph=doc.add_paragraph()
        paragraph.add_run(keyword_label+": ").bold=True
        add_runs(paragraph, keywords)
    if keywords and not any(line.strip().lstrip("#").strip().casefold() in {"abstrak","abstract"} for line in lines):
        add_keywords()
        keywords=""
    position=0
    while position<len(lines):
        raw=lines[position]
        line=raw.strip()
        position+=1
        if not line:
            continue
        aligned=aligned_line.fullmatch(line)
        align_match=re.search(r"text-align\s*:\s*(left|center|right|justify)", aligned.group(2), re.I) if aligned else None
        if aligned and align_match:
            paragraph=doc.add_paragraph()
            paragraph.alignment=align_map[align_match.group(1).lower()]
            add_runs(paragraph, aligned.group(3))
            continue
        if line.startswith("|") and line.endswith("|") and position<len(lines):
            split=lambda row:[cell.strip() for cell in row.strip().strip("|").split("|")]
            fields=split(line)
            rule=lines[position].strip()
            separators=split(rule)
            if (2<=len(fields)<=12 and rule.startswith("|") and len(fields)==len(separators)
                and all(re.fullmatch(r":?-{3,}:?",cell) for cell in separators)):
                table=doc.add_table(rows=1,cols=len(fields))
                table.style="Table Grid"
                for cell,value in zip(table.rows[0].cells,fields):
                    cell.paragraphs[0].add_run(value).bold=True
                position+=1
                while position<len(lines):
                    row=lines[position].strip()
                    if not row.startswith("|") or not row.endswith("|") or len(split(row))!=len(fields):
                        break
                    for cell,value in zip(table.add_row().cells,split(row)):
                        cell.text=value
                    position+=1
                continue
        heading = re.match(r"^(#{1,6})\s+(.+)$", line)
        bullet = re.match(r"^[-*•]\s+(.+)$", line)
        numbered = re.match(r"^\d+[.)]\s+(.+)$", line)
        quote = re.match(r"^>\s?(.*)$", line)
        label=heading[2] if heading else line if line in headings else None
        if label and abstract_started and keywords:
            add_keywords()
            keywords=""
        if label and label.casefold() in {"abstrak","abstract"}:
            abstract_started=True
        if heading:
            add_heading_runs(min(len(heading[1]), 3), heading[2])
        elif line in headings:
            add_heading_runs(1, line)
        elif quote:
            add_quote_paragraph(quote.group(1))
        elif bullet:
            add_list_paragraph("List Bullet", indent_level(raw), bullet.group(1))
        elif numbered:
            add_list_paragraph("List Number", indent_level(raw), numbered.group(1))
        else:
            add_runs(doc.add_paragraph(), line)
    if keywords:
        add_keywords()
    if used:
        from research_exports import indonesian
        translated=((state.get("methods") or {}).get("translatedLabels") or {}).get("references")
        doc.add_heading(safe(translated) or ("Daftar pustaka" if indonesian(state) else "References"), 1)
        ordered=list(used.values())
        if citation_style in citations.AUTHOR_DATE:
            ordered.sort(key=lambda paper:(short_author(paper).casefold(),
                (author_date_labels.get(paper["id"],{}).get("year") or _year(paper.get("year")) or "").casefold(),
                safe(paper.get("title")).casefold(),paper["id"]))
        elif citation_style=="mla":
            ordered.sort(key=lambda paper:(short_author(paper).casefold(),safe(paper.get("title")).casefold(),paper["id"]))
        for index, paper in enumerate(ordered, 1):
            if citation_style in {"apa","vancouver","harvard","ieee","mla","chicago"}:
                paragraph=doc.add_paragraph()
                authors=names(paper)
                people=[citations._author_text(author,citation_style,position==0) for position,author in enumerate(authors)]
                title=safe(paper.get("title")).rstrip(".")
                year=safe(paper.get("year")) or "n.d."
                if citation_style in citations.AUTHOR_DATE:
                    year=author_date_labels.get(paper["id"],{}).get("year") or year
                journal=safe(paper.get("journal"))
                volume,issue,pages=(safe(paper.get(field)) for field in ("volume","issue","pagination"))
                doi=_doi(paper.get("doi"))
                if citation_style=="mla":
                    show=citations._mla_authors(people)
                    paragraph.add_run(citations._authors_lead(show))
                    if journal:
                        paragraph.add_run(f"“{citations._title_sentence(title)}” ")
                        paragraph.add_run(journal).italic=True
                        details=[f"vol. {volume}" if volume else "",f"no. {issue}" if issue else "",year,
                                 f"pp. {pages}" if pages else ""]
                        paragraph.add_run(", "+", ".join(part for part in details if part)+".")
                    else:
                        paragraph.add_run(citations._title_sentence(title)).italic=True
                    locator=citations._locator(paper,doi)
                    paragraph.add_run(f" {locator}." if locator else "")
                elif citation_style=="chicago":
                    show=citations._chicago_authors(people)
                    paragraph.add_run(citations._authors_lead(show)+f"{year}. ")
                    if journal:
                        paragraph.add_run(f"“{citations._title_sentence(title)}” ")
                        paragraph.add_run(journal).italic=True
                        paragraph.add_run((f" {volume}" if volume else "")+(f" ({issue})" if issue else "")
                                          +(f": {pages}" if pages else "")+".")
                    else:
                        paragraph.add_run(citations._title_sentence(title)).italic=True
                    locator=citations._locator(paper,doi)
                    paragraph.add_run(f" {locator}." if locator else "")
                elif citation_style=="apa":
                    show=(", ".join(people[:19])+", … "+people[-1] if len(people)>20 else
                          ", ".join(people[:-1])+(", " if len(people)>2 else " ")+"& "+people[-1] if len(people)>1 else
                          people[0] if people else "")
                    paragraph.add_run(f"{show.rstrip('.')+'. ' if show else ''}({year}). {title}. ")
                    if journal or volume:
                        paragraph.add_run(", ".join(filter(None,(journal,volume)))).italic=True
                    paragraph.add_run((f"({issue})" if issue else "")+(f", {pages}" if pages else "")
                                      +("." if journal or volume else "")+(f" https://doi.org/{doi}" if doi else ""))
                elif citation_style=="harvard":
                    show=", ".join(people[:-1])+" and "+people[-1] if len(people)>1 else people[0] if people else ""
                    paragraph.add_run((show+" " if show else "")+f"({year}) ‘{title}’")
                    if journal:
                        paragraph.add_run(", ")
                        paragraph.add_run(journal).italic=True
                    paragraph.add_run((f", {volume}" if volume else "")+(f"({issue})" if issue else "")
                                      +(f", pp. {pages}" if pages else "")+"."+(f" doi: {doi}." if doi else ""))
                elif citation_style=="ieee":
                    paragraph.add_run(f"[{index}] "+(", ".join(people)+", " if people else "")+f"“{title},” ")
                    if journal:
                        paragraph.add_run(journal).italic=True
                        paragraph.add_run(", ")
                    paragraph.add_run((f"vol. {volume}, " if volume else "")+(f"no. {issue}, " if issue else "")
                                      +(f"pp. {pages}, " if pages else "")+year+(f", doi: {doi}" if doi else "")+".")
                else:
                    publication=(year+(f";{volume}" if volume else "")+(f"({issue})" if issue else "")+(f":{pages}" if pages else ""))
                    paragraph.add_run(f"{index}. "+" ".join(part+"." for part in (", ".join(people),title,journal,publication) if part)
                                      +(f" doi:{doi}" if doi else ""))
                continue
            citation = ". ".join(safe(paper.get(k)).rstrip(".") for k in ("authors", "year", "title", "journal") if paper.get(k))
            if paper.get("doi"):
                citation += ". https://doi.org/" + safe(paper["doi"])
            doc.add_paragraph(f"[{index}] {citation}")
    warnings = list(state.get("warnings") or [])
    warnings.extend(dict.fromkeys(c.get("text", "") for c in state.get("claims", [])
                                  if c.get("status") == "needs_review" or c.get("needs_review")))
    if warnings:
        doc.add_heading("Klaim yang perlu diperiksa" if not english else "Claims that need checking", 1)
        for item in warnings:
            doc.add_paragraph(safe(item))
    from research_exports import append_manuscript_material
    append_manuscript_material(doc,state)
    from research_exports import append_study_tables
    append_study_tables(doc,state)
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def csl_json(papers):
    types={"article":"article-journal","book":"book","incollection":"chapter","inproceedings":"paper-conference",
           "techreport":"report","phdthesis":"thesis","dataset":"dataset","online":"webpage"}
    entries=[]
    for paper in papers:
        names=paper.get("author_names") or [{"literal":a} for a in _authors(paper)]
        authors=[{"literal":a["name"]} if a.get("name") else a for a in names]
        item={"id":paper["id"],"type":types.get(paper.get("kind"),"article-journal"),"title":paper["title"],"author":authors}
        year=_year(paper.get("year"))
        if year:
            item["issued"]={"date-parts":[[int(year)]]}
        for key, field in (("DOI","doi"),("URL","url"),("container-title","journal"),("volume","volume"),
                           ("issue","issue"),("page","pagination")):
            if paper.get(field):
                item[key]=paper[field]
        entries.append(item)
    return json.dumps(entries,ensure_ascii=False,indent=2).encode("utf-8")


def export(fmt, state):
    fmt = fmt.lower().lstrip(".")
    stem = re.sub(r"[^\w -]", "", unicodedata.normalize("NFKD", state.get("name") or "Litreva"))[:75].strip() or "Litreva"
    if fmt == "docx":
        return _word(state), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", stem + ".docx"
    if fmt == "pdf":
        import research_exports
        return research_exports.manuscript_pdf(_word(state)), "application/pdf", stem + ".pdf"
    if fmt in ("latex","poster","pptx"):
        import research_exports
        return research_exports.export(state,fmt,stem)
    if fmt == "package":
        import manuscript
        return manuscript.package(state), "application/zip", stem + "-submission.zip"
    if fmt == "audit":
        import manuscript
        return manuscript.audit_package(state), "application/zip", stem + "-audit.zip"
    if fmt == "csv":
        return _csv(state), "text/csv; charset=utf-8", stem + ".csv"
    if fmt == "csl":
        return csl_json(state.get("papers") or []),"application/json; charset=utf-8",stem+".json"
    if fmt in ("ris", "bib", "bibtex"):
        return _references(fmt, state.get("papers") or []), "application/x-research-info-systems" if fmt == "ris" else "application/x-bibtex", stem + (".ris" if fmt == "ris" else ".bib")
    raise ValueError("Format ekspor tidak didukung.")
