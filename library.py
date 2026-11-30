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


def _crossref(path):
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
    return _paper(
        _plain(first("title")), "; ".join(filter(None, names)), years[0][0] if years[0] else "",
        item.get("DOI"), _plain(item.get("abstract")), origin="Crossref", journal=first("container-title"),
        url=item.get("URL", ""), keywords=_keywords(item.get("subject") or []),
        author_names=[{k:a[k] for k in ("family","given","name") if a.get(k)} for a in item.get("author",[])],
        volume=item.get("volume"), issue=item.get("issue"), pagination=item.get("page") or item.get("article-number"),
        references=_reference_dois(ref.get("DOI") or ref.get("unstructured") for ref in item.get("reference", [])),
        citation_count=item.get("is-referenced-by-count"), kind=CROSSREF_KIND.get(item.get("type"), "misc"),
    )


def search(query,offset=0,year_from=None,year_to=None):
    query = _clean(query)
    if not 1 <= len(query) <= 2000:
        raise ValueError("Kueri harus berisi 1–2.000 karakter.")
    doi = _doi(query)
    if doi:
        return [_work(_crossref("/" + urllib.parse.quote(doi, safe="")))]
    if type(offset) is not int or offset<0 or offset>9980:
        raise ValueError("Halaman pencarian di luar batas.")
    filters=[]
    for key,year in [("from-pub-date",year_from),("until-pub-date",year_to)]:
        if year:
            if not re.fullmatch(r"[1-9]\d{3}",str(year)):
                raise ValueError("Tahun harus empat digit.")
            filters.append(key+":"+str(year))
    if year_from and year_to and int(year_from)>int(year_to):
        raise ValueError("Tahun awal melampaui tahun akhir.")
    params = urllib.parse.urlencode({
        "query.bibliographic": query, "rows": 20,"offset":offset,
        **({"filter":",".join(filters)} if filters else {}),
        "select": "DOI,title,author,issued,abstract,container-title,URL,is-referenced-by-count,type,reference,subject,volume,issue,page",
    })
    return [_work(item) for item in _crossref("?" + params).get("items", []) if item.get("title")]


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

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ValueError("PDF terkunci. Unggah salinan yang dapat dibaca.")
        if len(reader.pages) > 600:
            raise ValueError("PDF melebihi 600 halaman. Unggah bagian yang relevan.")
        pages = []
        total = 0
        for page in reader.pages:
            text = (page.extract_text() or "").replace("\x00", "")
            total += len(text)
            if total > 8_000_000:
                raise ValueError("Teks PDF terlalu besar. Unggah bagian yang relevan.")
            pages.append(text)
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
        match = DOI_PATTERN.search(_clean(info.get("/Subject")) + " " + first[:3000])
        doi = match.group().rstrip(".,;") if match else ""
    abstract_match = re.search(r"(?is)\babstract\b[:\s]*(.{30,8000}?)(?:\n\s*(?:keywords?|lay summary|introduction)\b|$)", first)
    abstract = abstract_match.group(1) if abstract_match else ""
    # Publication year must come from the article text, not the PDF modification date.
    year = _year(first[:1600])
    return _paper(title, authors, year, doi, abstract, pages=pages, origin=filename, identity=digest)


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
        if not entries or "" in entries or len(entries) > 30:
            raise ValueError("Masukkan maksimum 30 DOI valid, satu DOI per baris.")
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
    from docx.shared import Pt

    def safe(text):
        return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", str(text or ""))
    doc = Document()
    doc.core_properties.title = safe(state.get("name"))
    doc.core_properties.author = "Litreva"
    style = doc.styles["Normal"]
    style.font.name = "Cambria"
    style.font.size = Pt(11)
    doc.add_heading(safe(state.get("name")) or "Manuskrip", 0)
    papers = state.get("papers") or []
    draft = safe(state.get("draft"))
    if not draft.strip():
        raise ValueError("Naskah kosong. Tulis atau buat draf sebelum mengekspor ke Word.")
    used = {}
    def cite(m):
        key = m.group(1)
        paper = next((p for p in papers if p.get("id") == key), None)
        if not paper and key.isdigit() and 0 < int(key) <= len(papers):
            paper = papers[int(key)-1]
        if not paper:
            return m.group()
        used[paper["id"]] = paper
        return f"[{list(used).index(paper['id']) + 1}]"
    # Accepted proposals already carry a bibliography whose numbers refer to
    # cited papers in evidence order, independent of the library sort order.
    has_bibliography = bool(re.search(r"(?im)^\s*(?:#{1,6}\s*)?(?:references|daftar pustaka)\s*$", draft))
    if not has_bibliography:
        draft = re.sub(r"\[([A-Za-z0-9_-]+)\]", cite, draft)
    lines = draft.strip().splitlines()
    if lines[0].strip().lstrip("#").strip() == safe(state.get("name")).strip():
        lines = lines[1:]
    outline = state.get("outline") or ""
    headings = {x.strip().lstrip("#").strip() for x in outline.splitlines()} if isinstance(outline, str) else set()
    headings.update(("Abstrak", "Pendahuluan", "Metode penelusuran", "Hasil sintesis", "Pembahasan",
        "Keterbatasan", "Kesimpulan", "Daftar pustaka", "Abstract", "Introduction", "Search methods",
        "Findings", "Discussion", "Limitations", "Conclusion", "References"))
    for line in lines:
        line = line.strip()
        if not line:
            continue
        heading = re.match(r"^(#{1,6})\s+(.+)$", line)
        if heading:
            doc.add_heading(heading[2], min(len(heading[1]), 3))
        elif line in headings:
            doc.add_heading(line, 1)
        else:
            doc.add_paragraph(line)
    if used:
        doc.add_heading("Daftar pustaka", 1)
        for index, paper in enumerate(used.values(), 1):
            citation = ". ".join(safe(paper.get(k)).rstrip(".") for k in ("authors", "year", "title", "journal") if paper.get(k))
            if paper.get("doi"):
                citation += ". https://doi.org/" + safe(paper["doi"])
            doc.add_paragraph(f"[{index}] {citation}")
    warnings = list(state.get("warnings") or [])
    warnings.extend(c.get("text", "") for c in state.get("claims", [])
                    if c.get("status") == "needs_review" or c.get("needs_review"))
    if warnings:
        doc.add_heading("Klaim yang perlu diperiksa", 1)
        for item in warnings:
            doc.add_paragraph(safe(item))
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
    if fmt in ("latex","poster","pptx"):
        import research_exports
        return research_exports.export(state,fmt,stem)
    if fmt == "csv":
        return _csv(state), "text/csv; charset=utf-8", stem + ".csv"
    if fmt == "csl":
        return csl_json(state.get("papers") or []),"application/json; charset=utf-8",stem+".json"
    if fmt in ("ris", "bib", "bibtex"):
        return _references(fmt, state.get("papers") or []), "application/x-research-info-systems" if fmt == "ris" else "application/x-bibtex", stem + (".ris" if fmt == "ris" else ".bib")
    raise ValueError("Format ekspor tidak didukung.")
