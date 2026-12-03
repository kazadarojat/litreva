"""Read-only reference imports from fixed publisher API endpoints."""

import json
import re
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen

import library


def fetch(provider, token, user_id="", cursor=""):
    if not isinstance(token, str) or not re.fullmatch(r"[!-~]{1,4096}", token):
        raise ValueError("Masukkan kredensial API yang valid.")
    if not isinstance(cursor, str) or len(cursor)>2048:
        raise ValueError("Penanda halaman tidak valid.")
    params = {"limit":50}
    if provider=="Zotero":
        if not re.fullmatch(r"[0-9]{1,15}",str(user_id)) or cursor and not re.fullmatch(r"[0-9]{1,7}",cursor):
            raise ValueError("Masukkan ID pengguna Zotero numerik.")
        url = f"https://api.zotero.org/users/{user_id}/items/top"
        headers = {"Zotero-API-Key":token,"Zotero-API-Version":"3","Accept":"application/json"}
        params["start"] = int(cursor or 0)
    elif provider=="Mendeley":
        url = "https://api.mendeley.com/documents"
        headers = {"Authorization":"Bearer "+token,"Accept":"application/vnd.mendeley-document.1+json"}
        params["view"]="all"
        if cursor:
            params["marker"]=cursor
    else:
        raise ValueError("Pilih Zotero atau Mendeley.")
    req = Request(url+"?"+urlencode(params))
    for name,value in headers.items():
        req.add_unredirected_header(name,value)
    try:
        with urlopen(req,timeout=20) as response:
            rows=json.loads(response.read(8_000_000))
            link=response.headers.get("Link","")
            total=response.headers.get("Total-Results","")
    except HTTPError as error:
        raise ValueError(f"{provider} mengembalikan HTTP {error.code}. Periksa akses dan masa berlaku kredensial.") from None
    except (OSError,ValueError):
        raise ValueError(f"Gagal membaca pustaka {provider}. Periksa koneksi dan coba lagi.") from None
    if not isinstance(rows,list):
        raise ValueError("Format pustaka penyedia tidak dikenal.")
    papers=[]
    for row in rows:
        data=row.get("data",{}) if provider=="Zotero" else row
        if not data.get("title") or data.get("itemType") in {"attachment","note","annotation"}:
            continue
        if provider=="Zotero":
            authors=[" ".join(filter(None,[name.get("firstName"),name.get("lastName")])) or name.get("name","")
                     for name in data.get("creators",[]) if name.get("creatorType") in {"author","editor","bookAuthor"}]
            ident=data.get("key") or row.get("key")
            doi=data.get("DOI")
            year=re.search(r"\b(?:1\d{3}|20\d{2})\b",str(data.get("date","")))
            year=year.group() if year else ""
            abstract=data.get("abstractNote")
            journal=data.get("publicationTitle") or data.get("bookTitle")
            tags=[tag["tag"] for tag in data.get("tags",[]) if isinstance(tag.get("tag"),str)]
            address=data.get("url")
        else:
            authors=[" ".join(filter(None,[name.get("first_name"),name.get("last_name")])) for name in data.get("authors",[])]
            ident=data.get("id")
            doi=(data.get("identifiers") or {}).get("doi")
            year=data.get("year")
            abstract=data.get("abstract")
            journal=data.get("source")
            tags=[tag for tag in data.get("tags",[]) if isinstance(tag,str)]
            address=data.get("link")
        if ident:
            papers.append(library._paper(data["title"],"; ".join(filter(None,authors)),year,doi,library._plain(abstract),
                          origin=provider,identity=f"{provider}:{user_id}:{ident}",journal=journal,tags=tags,url=address))
    next_cursor=""
    next_link=re.search(r'<([^>]+)>\s*;\s*rel="?next"?',link)
    if provider=="Zotero":
        end=params["start"]+len(rows)
        if rows and (next_link or total.isdecimal() and end<int(total)):
            next_cursor=str(end)
    elif next_link:
        next_cursor=parse_qs(urlsplit(next_link.group(1)).query).get("marker",[""])[0]
    return {"items":papers,"next": next_cursor if next_cursor!=cursor else ""}
