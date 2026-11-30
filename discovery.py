"""Query scholarly indexes and preserve source provenance across DOI matches."""
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import urlencode
import json
import os
import re
from datetime import datetime, timezone
from xml.etree import ElementTree

import library

SOURCES = ("Crossref", "OpenAlex", "PubMed", "Europe PMC", "Semantic Scholar", "Scopus")


def get(url, params, headers=None):
    req = Request(url + "?" + urlencode(params), headers={"Accept":"application/json"})
    for key, value in (headers or {}).items():
        req.add_unredirected_header(key, value)
    with urlopen(req, timeout=17) as response:
        return json.loads(response.read(8_000_000))


def europe(query, start, end, page, pubmed=False):
    clauses = [f"({query})"]
    if start or end:
        clauses.append(f"FIRST_PDATE:[{start or 1000}-01-01 TO {end or 2999}-12-31]")
    if pubmed:
        clauses.append("SRC:MED")
    params = dict(query=" AND ".join(clauses), format="json", resultType="core", pageSize=20)
    for _ in range(page + 1):
        data = get("https://www.ebi.ac.uk/europepmc/webservices/rest/search", params)
        params["cursorMark"] = data.get("nextCursorMark")
        if not params["cursorMark"]:
            break
    rows = data.get("resultList", {}).get("result", [])
    source = "PubMed" if pubmed else "Europe PMC"
    return [library._paper(x["title"], x.get("authorString"), x.get("pubYear"), x.get("doi"),
            library._plain(x.get("abstractText")), origin=source, identity="epmc:" + x["source"] + ":" + x["id"],
            journal=x.get("journalTitle"), citation_count=x.get("citedByCount"), open_access=x.get("isOpenAccess")=="Y",
            url=f"https://europepmc.org/article/{x['source']}/{x['id']}") for x in rows if x.get("title")]


def pubmed(query, start, end, page):
    base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
    params = {"db":"pubmed","term":query,"retstart":page*20,"retmax":20,"retmode":"json"}
    if start or end:
        params.update(datetype="pdat",mindate=str(start or 1000),maxdate=str(end or 2999))
    try:
        ids = get(base+"esearch.fcgi",params)["esearchresult"]["idlist"]
        if not ids:
            return []
        with urlopen(base+"efetch.fcgi?"+urlencode({"db":"pubmed","id":",".join(ids),"retmode":"xml"}),timeout=17) as response:
            records=ElementTree.fromstring(response.read(8_000_000))
        papers = []
        for node in records.findall("PubmedArticle"):
            medline=node.find("MedlineCitation")
            art=medline.find("Article")
            pmid=medline.findtext("PMID")
            title="".join(art.find("ArticleTitle").itertext())
            authors=[" ".join(filter(None,[a.findtext("ForeName"),a.findtext("LastName")])) or a.findtext("CollectiveName","")
                     for a in art.findall("AuthorList/Author")]
            abstract=" ".join("".join(x.itertext()) for x in art.findall("Abstract/AbstractText"))
            doi=node.findtext("PubmedData/ArticleIdList/ArticleId[@IdType='doi']")
            year=art.findtext("Journal/JournalIssue/PubDate/Year") or art.findtext("Journal/JournalIssue/PubDate/MedlineDate")
            papers.append(library._paper(title,"; ".join(filter(None,authors)),year,doi,abstract,
                origin="PubMed",identity="epmc:MED:"+pmid,journal=art.findtext("Journal/Title"),url=f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"))
        return papers
    except (OSError,KeyError,TypeError,AttributeError,ElementTree.ParseError):
        return europe(query,start,end,page,True)


def openalex(query, start, end, page):
    params = {"search":query,"per-page":20,"page":page+1}
    filters = ([f"from_publication_date:{start}-01-01"] if start else []) + ([f"to_publication_date:{end}-12-31"] if end else [])
    if filters:
        params["filter"] = ",".join(filters)
    if os.getenv("OPENALEX_API_KEY"):
        params["api_key"] = os.environ["OPENALEX_API_KEY"]
    rows = get("https://api.openalex.org/works", params)["results"]
    return openalex_papers(rows)


def openalex_papers(rows):
    papers = []
    for x in rows:
        words = [(i,w) for w, indexes in (x.get("abstract_inverted_index") or {}).items() for i in indexes]
        if x.get("title"):
            papers.append(library._paper(x["title"], "; ".join(a["author"].get("display_name") or "" for a in x.get("authorships",[])),
                x.get("publication_year"), x.get("doi"), " ".join(w for _,w in sorted(words)), origin="OpenAlex", identity=x["id"],
                citation_count=x.get("cited_by_count"), url=x["id"], counts_by_year=x.get("counts_by_year") or [],
                open_access=(x.get("open_access") or {}).get("is_oa")))
    return papers


def citation_snapshot(paper, source):
    count = paper.get("citation_count")
    if type(count) is int and count >= 0:
        paper.setdefault("citation_sources", {})[source] = {
            "count":count, "retrieved_at":datetime.now(timezone.utc).isoformat(),
            "counts_by_year":paper.get("counts_by_year") or [],
        }
    return paper


def explore(doi, alex_id, relation, page=0):
    if relation not in ("references","citing","related") or type(page) is not int or not 0 <= page <= 20:
        raise ValueError("Pilih hubungan dan halaman yang valid.")
    doi = library._doi(doi)
    alex_id = str(alex_id or "").rsplit("/",1)[-1]
    work = re.fullmatch(r"W[0-9]+",alex_id)
    if not doi and not work:
        raise ValueError("Artikel awal memerlukan DOI atau ID OpenAlex.")
    key = os.getenv("OPENALEX_API_KEY")
    args = {"api_key":key} if key else {}
    base = "https://api.openalex.org/works"
    identifier = work.group() if work else "https://doi.org/"+doi
    from urllib.parse import quote
    try:
        seed = get(base+"/"+quote(identifier,safe=":/"),args)
        short = seed["id"].rsplit("/",1)[-1]
        if relation == "citing":
            query = {"filter":"cites:"+short, "per-page":20, "page":page+1,"sort":"cited_by_count:desc"}
        else:
            choices = seed.get("referenced_works" if relation=="references" else "related_works",[])
            choices = choices[page*20:page*20+20]
            if not choices:
                return {"items":[],"more":False}
            query = {"filter":"openalex_id:"+"|".join(x.rsplit("/",1)[-1] for x in choices),"per-page":20}
        rows = get(base,{**args,**query})["results"]
    except HTTPError as exc:
        raise ValueError(f"Penelusuran OpenAlex mengembalikan HTTP {exc.code}. Periksa pengenal atau akses API.") from None
    except (OSError,KeyError,TypeError):
        raise ValueError("Penelusuran OpenAlex belum tersedia untuk artikel ini. Coba lagi.") from None
    papers = [citation_snapshot(p,"OpenAlex") for p in openalex_papers(rows)]
    return {"items":papers,"more":len(rows)==20}


def semantic(query, start, end, page):
    params = dict(query=query,limit=20,offset=page*20,fields="title,authors,year,abstract,externalIds,url,citationCount,isOpenAccess")
    if start or end:
        params["year"] = f"{start or ''}-{end or ''}"
    key = os.getenv("SEMANTIC_SCHOLAR_API_KEY")
    rows = get("https://api.semanticscholar.org/graph/v1/paper/search",params,{"x-api-key":key} if key else {}).get("data",[])
    return [library._paper(x["title"], "; ".join(a["name"] for a in x.get("authors") or []), x.get("year"),
            (x.get("externalIds") or {}).get("DOI"), x.get("abstract"), origin="Semantic Scholar",
            identity="s2:"+x["paperId"], url=x.get("url"), citation_count=x.get("citationCount"),
            open_access=x.get("isOpenAccess")) for x in rows if x.get("title") and x.get("paperId")]


def scopus(query, start, end, page, credentials):
    key, token = credentials
    doi = library._doi(query)
    keywords = query.translate(str.maketrans({c:" " for c in '"{}()\\'})).strip()
    if not keywords:
        raise ValueError("Kueri Scopus kosong.")
    if doi:
        expression = f'DOI("{doi}")'
    elif re.match(r"^(?:TITLE-ABS-KEY|TITLE|ABS|AUTHKEY|DOI)\s*\(",query,re.I):
        expression = f"({query})"
    elif query.startswith('"') and query.endswith('"'):
        expression = f'TITLE-ABS-KEY("{keywords}")'
    else:
        expression = "TITLE-ABS-KEY("+" AND ".join(f'"{word}"' for word in keywords.split())+")"
    if start:
        expression += f" AND PUBYEAR > {int(start)-1}"
    if end:
        expression += f" AND PUBYEAR < {int(end)+1}"
    headers = {"X-ELS-APIKey":key}
    if token:
        headers["X-ELS-Insttoken"] = token
    rows = get("https://api.elsevier.com/content/search/scopus",
               dict(query=expression,start=page*20,count=20,view="STANDARD"),headers)["search-results"].get("entry") or []
    return [library._paper(x["dc:title"],x.get("dc:creator"),str(x.get("prism:coverDate") or "")[:4],
            x.get("prism:doi"),x.get("dc:description"),origin="Scopus",identity=x["eid"],
            url=next((link.get("@href") for link in x.get("link",[]) if link.get("@ref")=="scopus"),None),
            journal=x.get("prism:publicationName"),
            citation_count=int(x["citedby-count"]) if str(x.get("citedby-count","")).isdecimal() else None)
            for x in rows if x.get("dc:title") and x.get("eid")]


def search(query, sources, start=None, end=None, page=0, *, scopus_credentials=("", "")):
    query = query.strip()
    if not 1 <= len(query) <= 2000 or not isinstance(sources,list) or any(x not in SOURCES for x in sources) or not sources:
        raise ValueError("Isi kueri dan pilih minimal satu basis data.")
    if type(page) is not int or not 0 <= page <= 49:
        raise ValueError("Halaman di luar batas.")
    for year in (start,end):
        if year and (not str(year).isdigit() or not 1000 <= int(year) <= 2999):
            raise ValueError("Masukkan tahun empat digit.")
    if start and end and int(start)>int(end):
        raise ValueError("Tahun awal melampaui tahun akhir.")
    jobs = {"Crossref":lambda:library.search(query,page*20,start,end),"OpenAlex":lambda:openalex(query,start,end,page),
            "PubMed":lambda:pubmed(query,start,end,page),"Europe PMC":lambda:europe(query,start,end,page),
            "Semantic Scholar":lambda:semantic(query,start,end,page),
            "Scopus":lambda:scopus(query,start,end,page,scopus_credentials)}
    counts, errors, merged = {}, {}, {}
    if "Scopus" in sources and not scopus_credentials[0]:
        errors["Scopus"] = "Tambahkan API key Elsevier melalui Home → Pengaturan → API Scopus."
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        calls = {source:pool.submit(jobs[source]) for source in dict.fromkeys(sources) if source not in errors}
        for source, job in calls.items():
            try:
                papers = job.result()
            except HTTPError as exc:
                errors[source] = {429:"Batas permintaan penyedia tercapai. Coba lagi atau gunakan kunci API.",
                                  401:"Penyedia meminta kredensial yang valid.",
                                  403:"Penyedia menolak akses untuk permintaan ini."}.get(exc.code,f"Penyedia mengembalikan HTTP {exc.code}.")
                continue
            except (OSError, ValueError, KeyError, RuntimeError, TypeError):
                errors[source] = "Sumber tidak dapat diakses. Periksa koneksi, batas permintaan, atau kunci API."
                continue
            counts[source] = len(papers)
            for paper in papers:
                citation_snapshot(paper,source)
                saved = merged.setdefault(paper["id"], paper)
                saved.setdefault("origins", [])
                if source not in saved["origins"]:
                    saved["origins"].append(source)
                saved.setdefault("citation_sources",{}).update(paper.get("citation_sources",{}))
                for key, value in paper.items():
                    if not saved.get(key) and value and key != "origins":
                        saved[key] = value
    return dict(items=list(merged.values()),counts=counts,errors=errors,more=any(v==20 for v in counts.values()))
