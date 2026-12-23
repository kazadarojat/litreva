"""Query scholarly indexes and preserve source provenance across DOI matches."""
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import urlencode
import json
import os
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from time import monotonic
from xml.etree import ElementTree

import library
import integrity
import search_query

SOURCES = ("Crossref", "OpenAlex", "PubMed", "Europe PMC", "Semantic Scholar", "Scopus", "Web of Science", "ClinicalTrials.gov")


def get(url, params, headers=None, *, timeout=17):
    req = Request(url + "?" + urlencode(params), headers={"Accept":"application/json"})
    for key, value in (headers or {}).items():
        req.add_unredirected_header(key, value)
    with urlopen(req, timeout=timeout) as response:
        return json.loads(response.read(8_000_000))


def clinical_trials(query, cursor=None):
    params = {"query.term":query,"pageSize":20,"countTotal":"true",
              "fields":"NCTId,BriefTitle,BriefSummary,OverallStatus,StudyFirstPostDate,StudyType,LeadSponsorName"}
    if cursor and cursor!="*":
        params["pageToken"]=cursor
    result=get("https://clinicaltrials.gov/api/v2/studies",params)
    articles=[]
    for record in result.get("studies",[]):
        protocol=record["protocolSection"]
        ident=protocol.get("identificationModule",{})
        nct=ident.get("nctId","")
        if not re.fullmatch(r"NCT[0-9]{8}",nct) or not ident.get("briefTitle"):
            continue
        status=protocol.get("statusModule",{})
        sponsor=protocol.get("sponsorCollaboratorsModule",{}).get("leadSponsor",{}).get("name","")
        articles.append(library._paper(ident["briefTitle"], sponsor,
            status.get("studyFirstPostDateStruct",{}).get("date","")[:4],
            abstract=protocol.get("descriptionModule",{}).get("briefSummary",""),
            identity="clinicaltrials:"+nct,origin="ClinicalTrials.gov",study_id=nct,
            registry_id=nct,registry_status=status.get("overallStatus",""),
            kind="techreport",url="https://clinicaltrials.gov/study/"+nct))
    return articles,result.get("nextPageToken"),result.get("totalCount")


def europe(query, start, end, page, pubmed=False, *, cursor=None):
    clauses = [f"({query})"]
    if start or end:
        clauses.append(f"FIRST_PDATE:[{start or 1000}-01-01 TO {end or 2999}-12-31]")
    if pubmed:
        clauses.append("SRC:MED")
    params = dict(query=" AND ".join(clauses), format="json", resultType="core", pageSize=20)
    if cursor is not None:
        params["cursorMark"]=cursor
    for _ in range(1 if cursor is not None else page + 1):
        endpoint = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
        try:
            data = get(endpoint, params)
        except TimeoutError:
            data = get(endpoint, params)
        params["cursorMark"] = data.get("nextCursorMark")
        if not params["cursorMark"]:
            break
    rows = data.get("resultList", {}).get("result", [])
    source = "PubMed" if pubmed else "Europe PMC"
    papers=[library._paper(x["title"], x.get("authorString"), x.get("pubYear"), x.get("doi"),
            library._plain(x.get("abstractText")), origin=source, identity="epmc:" + x["source"] + ":" + x["id"],
            journal=x.get("journalTitle"), citation_count=x.get("citedByCount"), open_access=x.get("isOpenAccess")=="Y",
            url=f"https://europepmc.org/article/{x['source']}/{x['id']}") for x in rows if x.get("title")]
    if cursor is None:
        return papers
    next_cursor=data.get("nextCursorMark")
    return papers,next_cursor if rows and next_cursor!=cursor else None,data.get("hitCount")


def pubmed(query, start, end, page, *, fallback=True):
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
        if not fallback:
            raise
        return europe(query,start,end,page,True)


def openalex(query, start, end, page, fields=None, *, cursor=None, credential=""):
    fields=fields or {}
    params = {"per-page":20,**({"page":page+1} if cursor is None else {"cursor":cursor})}
    doi=library._doi(query)
    if query and not doi:
        params["search"]=query
    filters=[]
    if doi:
        filters.append("doi:https://doi.org/"+doi)
    if start and end:
        filters.append(f"publication_year:{start}-{end}")
    elif start:
        filters.append(f"publication_year:>{int(start)-1}")
    elif end:
        filters.append(f"publication_year:<{int(end)+1}")
    if fields.get("title"):
        filters.append("title.search:"+fields["title"].replace(","," ").replace("|"," "))
    if fields.get("issn"):
        filters.append("primary_location.source.issn:"+fields["issn"])
    key=credential or os.getenv("OPENALEX_API_KEY")
    credentials={"api_key":key} if key else {}
    for name,collection,target in (("author","authors","author.id"),("journal","sources","primary_location.source.id")):
        if fields.get(name):
            value=fields[name]
            if name=="author":
                identifier=re.fullmatch(r"(?:https://openalex\.org/)?(A\d+)",value,re.I)
                orcid=re.fullmatch(r"(?:https://orcid\.org/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])",value,re.I)
                if identifier or orcid:
                    filters.append("author.id:"+identifier[1].upper() if identifier else "author.orcid:https://orcid.org/"+orcid[1].upper())
                    continue
            candidates=get("https://api.openalex.org/"+collection,{"search":fields[name],"per-page":5,**credentials})["results"]
            identifiers=[item["id"].rsplit("/",1)[-1] for item in candidates]
            if not identifiers:
                return ([],None,0) if cursor is not None else []
            filters.append(target+":"+"|".join(identifiers))
    if filters:
        params["filter"] = ",".join(filters)
    params.update(credentials)
    data = get("https://api.openalex.org/works", params)
    papers=openalex_papers(data["results"])
    meta=data.get("meta") or {}
    return (papers,meta.get("next_cursor") if data["results"] else None,meta.get("count")) if cursor is not None else papers


def openalex_papers(rows):
    papers = []
    for x in rows:
        words = [(i,w) for w, indexes in (x.get("abstract_inverted_index") or {}).items() for i in indexes]
        if x.get("title"):
            paper = library._paper(x["title"], "; ".join(a["author"].get("display_name") or "" for a in x.get("authorships",[])),
                x.get("publication_year"), x.get("doi"), " ".join(w for _,w in sorted(words)), origin="OpenAlex", identity=x["id"],
                citation_count=x.get("cited_by_count"), url=x["id"],
                article_url=(x.get("primary_location") or {}).get("landing_page_url"), counts_by_year=x.get("counts_by_year") or [],
                pdf_url=(x.get("best_oa_location") or {}).get("pdf_url") or (x.get("primary_location") or {}).get("pdf_url"),
                open_access=(x.get("open_access") or {}).get("is_oa"))
            flags = integrity.flags_from_openalex(x)
            if flags:
                paper["integrity_flags"] = flags
            papers.append(paper)
    return papers


def citation_snapshot(paper, source):
    count = paper.get("citation_count")
    if type(count) is int and count >= 0:
        paper.setdefault("citation_sources", {})[source] = {
            "count":count, "retrieved_at":datetime.now(timezone.utc).isoformat(),
            "counts_by_year":paper.get("counts_by_year") or [],
        }
        if source in ("Crossref","OpenAlex","PubMed","Semantic Scholar","Web of Science") and paper.get("authors"):
            paper["citation_sources"][source]["author_count"] = len(
                [name for name in paper["authors"].split(";") if name.strip()])
    return paper


def explore(doi, alex_id, relation, page=0, *, credential=""):
    if relation not in ("references","citing","related") or type(page) is not int or not 0 <= page <= 20:
        raise ValueError("Pilih hubungan dan halaman yang valid.")
    doi = library._doi(doi)
    alex_id = str(alex_id or "").rsplit("/",1)[-1]
    work = re.fullmatch(r"W[0-9]+",alex_id)
    if not doi and not work:
        raise ValueError("Artikel awal memerlukan DOI atau ID OpenAlex.")
    key = credential or os.getenv("OPENALEX_API_KEY")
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


def semantic(query, start, end, page, *, cursor=None, credential=""):
    params = dict(query=query,limit=20,offset=page*20,fields="title,authors,year,abstract,externalIds,url,citationCount,isOpenAccess,openAccessPdf")
    if start or end:
        params["year"] = f"{start or ''}-{end or ''}"
    key = credential or os.getenv("SEMANTIC_SCHOLAR_API_KEY")
    endpoint="https://api.semanticscholar.org/graph/v1/paper/search"
    if cursor is not None:
        endpoint+="/bulk"
        del params["limit"],params["offset"]
        if cursor!="*":
            params["token"]=cursor
    data=get(endpoint,params,{"x-api-key":key} if key else {})
    papers=[library._paper(x["title"], "; ".join(a["name"] for a in x.get("authors") or []), x.get("year"),
            (x.get("externalIds") or {}).get("DOI"), x.get("abstract"), origin="Semantic Scholar",
            identity="s2:"+x["paperId"], url=x.get("url"), citation_count=x.get("citationCount"),
            open_access=x.get("isOpenAccess"), pdf_url=(x.get("openAccessPdf") or {}).get("url"))
            for x in data.get("data",[]) if x.get("title") and x.get("paperId")]
    return (papers,data.get("token"),data.get("total")) if cursor is not None else papers


def scopus(query, start, end, page, credentials, *, native=False):
    key, token = credentials
    doi = library._doi(query)
    keywords = query.translate(str.maketrans({c:" " for c in '"{}()\\'})).strip()
    if not keywords:
        raise ValueError("Kueri Scopus kosong.")
    if native:
        expression=query
    elif doi:
        expression = f'DOI("{doi}")'
    elif re.match(r"^(?:TITLE-ABS-KEY|TITLE|ABS|AUTHKEY|DOI|AUTH|SRCTITLE|ISSN)\s*\(",query,re.I):
        expression = f"({query})"
    elif query.startswith('"') and query.endswith('"'):
        expression = f'TITLE-ABS-KEY("{keywords}")'
    else:
        expression = "TITLE-ABS-KEY("+" AND ".join(f'"{word}"' for word in keywords.split())+")"
    if native and start and end and int(start)==int(end):
        expression+=f" AND PUBYEAR = {int(start)}"
    elif start:
        expression += f" AND PUBYEAR > {int(start)-1}"
    if end and not (native and start and int(start)==int(end)):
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


def web_of_science(query, start, end, page, key, *, native=False):
    strategy = query if native or re.match(r"\s*\(?[A-Z]+\s*=", query) else f"TI=({query})"
    if native and start and end and int(start)==int(end):
        strategy=f"({strategy}) AND PY={int(start)}"
    elif native and (start or end):
        strategy=f"({strategy}) AND PY=({start or 1800}-{end or 2100})"
    elif start or end:
        strategy = f"({strategy}) AND PY=({start or 1000}-{end or 2999})"
    data = get("https://api.clarivate.com/apis/wos-starter/v1/documents",
               {"db":"WOS","q":strategy,"limit":20,"page":page+1}, {"X-ApiKey":key})
    result = []
    for hit in data.get("hits", []):
        if not hit.get("title") or not hit.get("uid"):
            continue
        source = hit.get("source") or {}
        authors = [author.get("displayName") or author.get("wosStandard") for author in
                   (hit.get("names") or {}).get("authors", [])]
        citations = next((entry.get("count") for entry in hit.get("citations", [])
                          if entry.get("db")=="WOS"), None)
        result.append(library._paper(hit["title"], "; ".join(filter(None, authors)), source.get("publishYear"),
                      (hit.get("identifiers") or {}).get("doi"), origin="Web of Science", identity=hit["uid"],
                      journal=source.get("sourceTitle"), citation_count=citations,
                      url="https://www.webofscience.com/wos/woscc/full-record/"+hit["uid"]))
    return result


def fill_missing_abstracts(papers):
    missing={library._doi(paper.get("doi")):paper for paper in papers if not paper.get("abstract")}
    missing.pop("",None)
    dois=list(missing)
    deadline=monotonic()+5
    for start in range(0,len(dois),20):
        remaining=deadline-monotonic()
        if remaining<=0:
            break
        batch=dois[start:start+20]
        try:
            response=get("https://www.ebi.ac.uk/europepmc/webservices/rest/search",{
                "query":" OR ".join(f'DOI:"{doi}"' for doi in batch),
                "format":"json","resultType":"core","pageSize":100,
            },timeout=remaining)
        except (OSError,ValueError):
            break
        for record in response.get("resultList",{}).get("result",[]):
            doi=library._doi(record.get("doi"))
            abstract=library._plain(record.get("abstractText"))
            if doi in batch and abstract and not missing[doi].get("abstract"):
                missing[doi].update(abstract=abstract,abstract_source="Europe PMC")


def complete_paper_metadata(paper):
    """Fill missing metadata only when an index record can be matched reliably."""
    doi=library._doi(paper.get("doi"))
    if not doi:
        title=library._clean(paper.get("title"))
        year=library._year(paper.get("year"))
        if not title or not year or not paper.get("authors"):
            return paper
        query=title.replace('"'," ")
        response=get("https://www.ebi.ac.uk/europepmc/webservices/rest/search",
                     {"query":f'TITLE:"{query}"',"format":"json","resultType":"core","pageSize":10},timeout=6)
        normalize=lambda value: re.sub(r"[^\w]+","",str(value or "").casefold())
        authors=set(normalize(word) for word in re.findall(r"[^\W\d_]{3,}",paper["authors"]) if len(word)>=3)
        matches=[row for row in response.get("resultList",{}).get("result",[])
                 if normalize(row.get("title"))==normalize(title)
                 and library._year(row.get("pubYear"))==year
                 and authors.intersection(normalize(word) for word in re.findall(r"[^\W\d_]{3,}",row.get("authorString") or ""))
                 and library._doi(row.get("doi"))]
        dois={library._doi(row["doi"]) for row in matches}
        if len(dois)==1:
            doi=dois.pop()
            paper["doi"]=doi
            abstract=library._plain(matches[0].get("abstractText"))
            if abstract and not paper.get("abstract"):
                paper.update(abstract=abstract,abstract_source="Europe PMC")
    if doi and not paper.get("abstract"):
        fill_missing_abstracts([paper])
    return paper


def search(query, sources, start=None, end=None, page=0, *, scopus_credentials=("", ""), wos_key="", fields=None, cursor=None,
           style="", semantic_key="", openalex_key="", enrich_abstracts=False):
    query = query.strip()
    fields=fields or {}
    if not isinstance(fields,dict) or any(not isinstance(fields.get(k,""),str) or len(fields.get(k,""))>500 for k in ("title","author","journal","issn")):
        raise ValueError("Bidang pencarian tidak valid.")
    fields={k:fields[k].strip() for k in ("title","author","journal","issn") if fields.get(k,"").strip()}
    if fields.get("issn") and not re.fullmatch(r"[0-9]{4}-?[0-9]{3}[0-9Xx]",fields["issn"]):
        raise ValueError("Format ISSN tidak valid.")
    if len(query)>2000 or not (query or fields) or not isinstance(sources,list) or any(x not in SOURCES for x in sources) or not sources:
        raise ValueError("Isi kueri dan pilih minimal satu basis data.")
    if type(page) is not int or page < 0:
        raise ValueError("Halaman di luar batas.")
    if cursor is not None and (not isinstance(cursor,str) or not 1<=len(cursor)<=4096
                               or len(sources)!=1 or sources[0] not in ("Crossref","OpenAlex","Europe PMC","Semantic Scholar","ClinicalTrials.gov")):
        raise ValueError("Penanda halaman tidak valid.")
    for year in (start,end):
        if year and (not str(year).isdigit() or not 1000 <= int(year) <= 2999):
            raise ValueError("Masukkan tahun empat digit.")
    if start and end and int(start)>int(end):
        raise ValueError("Tahun awal melampaui tahun akhir.")
    def tagged(tags, formatter):
        return " AND ".join(([f"({query})"] if query else [])+[formatter(tag,fields[name].replace('"',' '))
                            for name,tag in tags if name in fields])
    names=("title","author","journal","issn")
    pub_query=tagged(zip(names,("ti","au","ta","is")),lambda tag,value:f'"{value}"[{tag}]')
    europe_query=tagged(zip(names,("TITLE","AUTH","JOURNAL","ISSN")),lambda tag,value:f'{tag}:"{value}"')
    scopus_query=" AND ".join(([f'TITLE-ABS-KEY("{query.replace(chr(34)," ")}")'] if query else [])
                              +[f'{tag}("{fields[name].replace(chr(34)," ")}")' for name,tag in
                                zip(names,("TITLE","AUTH","SRCTITLE","ISSN")) if name in fields])
    wos_query=" AND ".join(([f'TI=("{query.replace(chr(34)," ")}")'] if query else [])
                           +[f'{tag}=("{fields[name].replace(chr(34)," ")}")' for name,tag in
                             zip(names,("TI","AU","SO","IS")) if name in fields])
    jobs = {"Crossref":lambda:library.search(query,page*20,start,end,fields) if fields else library.search(query,page*20,start,end),
            "OpenAlex":lambda:openalex(query,start,end,page,fields) if fields else openalex(query,start,end,page),
            "PubMed":lambda:pubmed(pub_query if fields else query,start,end,page),
            "Europe PMC":lambda:europe(europe_query if fields else query,start,end,page),
            "Semantic Scholar":lambda:semantic(query,start,end,page,credential=semantic_key),
            "Scopus":lambda:scopus(scopus_query if fields else query,start,end,page,scopus_credentials),
            "Web of Science":lambda:web_of_science(wos_query if fields else query,start,end,page,wos_key),
            "ClinicalTrials.gov":lambda:clinical_trials(query,cursor)}
    if cursor is not None:
        jobs.update({"Crossref":lambda:library.search(query,page*20,start,end,fields,cursor=cursor),
                     "OpenAlex":lambda:openalex(query,start,end,page,fields,cursor=cursor,credential=openalex_key),
                     "Europe PMC":lambda:europe(europe_query if fields else query,start,end,page,cursor=cursor),
                     "Semantic Scholar":lambda:semantic(query,start,end,page,cursor=cursor,credential=semantic_key)})
    elif openalex_key:
        jobs["OpenAlex"]=lambda:openalex(query,start,end,page,fields,credential=openalex_key)
    executed={source:query for source in sources}
    if style=="structured":
        compiled={source:search_query.provider_expression(source,query,fields)
                  for source in sources if source in ("PubMed","Europe PMC","Scopus","Web of Science","Semantic Scholar")}
        doi=library._doi(query) if not fields else None
        if doi:
            exact={"PubMed":f'"{doi}"[AID]',"Europe PMC":f'DOI:"{doi}"',
                   "Scopus":f'DOI("{doi}")',"Web of Science":f'DO=("{doi}")'}
            compiled.update({source:exact[source] for source in exact if source in compiled})
        if "PubMed" in compiled and (start or end):
            period=str(int(start)) if start and end and int(start)==int(end) else f"{start or 1800}:{end or 2100}"
            compiled["PubMed"]+=f" AND {period}[Publication Date]"
        executed.update(compiled)
        cross_fields={**fields}
        if "title" in fields:
            cross_fields["title"]=search_query.crossref(fields["title"])
        cross_keywords=search_query.crossref(query)
        if "Crossref" in sources:
            parameters=library.crossref_query(cross_keywords,start,end,cross_fields,native_terms=True)
            executed["Crossref"]=f"DOI={doi}" if doi else ", ".join(f"{key}={value}" for key,value in parameters.items())
        jobs["Crossref"]=lambda:library.search(cross_keywords,page*20,start,end,cross_fields,
                                               cursor=cursor,native_terms=True)
        jobs.update({
            "PubMed":lambda:pubmed(compiled["PubMed"],None,None,page,fallback=False),
            "Europe PMC":lambda:europe(compiled["Europe PMC"],start,end,page,cursor=cursor),
            "Scopus":lambda:scopus(compiled["Scopus"],start,end,page,scopus_credentials,native=True),
            "Web of Science":lambda:web_of_science(compiled["Web of Science"],start,end,page,wos_key,native=True),
            "Semantic Scholar":lambda:semantic(compiled["Semantic Scholar"],start,end,page,cursor=cursor,credential=semantic_key),
        })
    elif style=="native":
        jobs["Crossref"]=lambda:library.search(query,page*20,start,end,cursor=cursor,native_terms=True)
        jobs["PubMed"]=lambda:pubmed(query,start,end,page,fallback=False)
        jobs["Scopus"]=lambda:scopus(query,start,end,page,scopus_credentials,native=True)
        jobs["Web of Science"]=lambda:web_of_science(query,start,end,page,wos_key,native=True)
        jobs["Semantic Scholar"]=lambda:semantic(query,start,end,page,cursor=cursor,credential=semantic_key)
    counts, errors, retry_after, merged = {}, {}, {}, {}
    cursors,totals={},{}
    if fields and "Semantic Scholar" in sources:
        errors["Semantic Scholar"]="Gunakan kata kunci atau kueri khusus untuk Semantic Scholar tanpa filter terstruktur."
    if "Scopus" in sources and not scopus_credentials[0]:
        errors["Scopus"] = "Tambahkan API key Elsevier melalui Home → Pengaturan → API Scopus."
    if "Web of Science" in sources and not wos_key:
        errors["Web of Science"] = "Tambahkan kunci Clarivate Starter melalui Home → API Web of Science."
    if "ClinicalTrials.gov" in sources and (fields or start or end or not query):
        errors["ClinicalTrials.gov"] = "Gunakan kueri atau NCT ID. Masukkan filter registri dalam kueri khusus ClinicalTrials.gov."
    elif "ClinicalTrials.gov" in sources and page and cursor is None:
        errors["ClinicalTrials.gov"] = "Muat halaman ClinicalTrials.gov dengan penanda dari hasil sebelumnya."
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        calls = {source:pool.submit(jobs[source]) for source in dict.fromkeys(sources) if source not in errors}
        for source, job in calls.items():
            try:
                papers = job.result()
                if cursor is not None or source=="ClinicalTrials.gov":
                    papers,cursors[source],total=papers
                    if type(total) is int and total>=0:
                        totals[source]=total
            except HTTPError as exc:
                errors[source] = {429:"Batas permintaan penyedia tercapai. Coba lagi atau gunakan kunci API.",
                                  401:"Penyedia meminta kredensial yang valid.",
                                  403:"Penyedia menolak akses untuk permintaan ini."}.get(exc.code,f"Penyedia mengembalikan HTTP {exc.code}.")
                if exc.code==429:
                    delay=(exc.headers or {}).get("Retry-After","")
                    if re.fullmatch(r"[0-9]{1,8}",delay):
                        retry_after[source]=min(int(delay),86400)
                    else:
                        try:
                            wait=(parsedate_to_datetime(delay)-datetime.now(timezone.utc)).total_seconds()
                            retry_after[source]=max(1,min(86400,int(wait)+1))
                        except (ValueError,TypeError,OverflowError):
                            retry_after[source]=60
                continue
            except (OSError, ValueError, KeyError, RuntimeError, TypeError):
                errors[source] = "Sumber tidak dapat diakses. Periksa koneksi, batas permintaan, atau kunci API."
                continue
            counts[source] = len(papers)
            for paper in papers:
                if paper.get("abstract"):
                    paper.setdefault("abstract_source",source)
                citation_snapshot(paper,source)
                saved = merged.setdefault(paper["id"], paper)
                saved.setdefault("origins", [])
                if source not in saved["origins"]:
                    saved["origins"].append(source)
                saved.setdefault("citation_sources",{}).update(paper.get("citation_sources",{}))
                for key, value in paper.items():
                    if not saved.get(key) and value and key != "origins":
                        saved[key] = value
    if enrich_abstracts:
        fill_missing_abstracts(merged.values())
    more=any(bool(cursors[source]) if source in cursors else count==20 for source,count in counts.items())
    return dict(items=list(merged.values()),counts=counts,errors=errors,retry_after=retry_after,more=more,cursors=cursors,
                executed=executed,totals=totals)
