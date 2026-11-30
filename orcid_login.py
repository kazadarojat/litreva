"""ORCID OAuth and public profile mapping."""
import json
import os
import re
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def settings():
    sandbox = os.getenv("LITREVA_ORCID_SANDBOX") == "1"
    client = os.getenv("LITREVA_ORCID_CLIENT_ID","")
    secret = os.getenv("LITREVA_ORCID_CLIENT_SECRET","")
    redirect = os.getenv("LITREVA_ORCID_REDIRECT_URI","")
    try:
        uri = urlsplit(redirect)
        port = uri.port
    except ValueError:
        return None
    if (not client or not secret or uri.hostname not in {"localhost","127.0.0.1"}
            or uri.path != "/api/orcid/callback" or uri.username or uri.password or uri.query or uri.fragment
            or port==0 or uri.scheme not in ({"http","https"} if sandbox else {"https"})):
        return None
    domain = "sandbox.orcid.org" if sandbox else "orcid.org"
    return client,secret,redirect,domain


def valid_id(value):
    if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{4}-\d{4}-\d{3}[\dX]",value,re.ASCII):
        return False
    digits=value.replace("-","")
    total=0
    for digit in digits[:-1]:
        total=(total+int(digit))*2
    return digits[-1]=="0123456789X"[(12-total%11)%11]


def authorization(config,state,ident):
    client,_,redirect,domain=config
    params={"client_id":client,"response_type":"code","scope":"/authenticate","redirect_uri":redirect,"state":state}
    if ident:
        params["orcid"]=ident
    return "https://"+domain+"/oauth/authorize?"+urlencode(params)


def fetch(url, form=None, token=None):
    headers={"Accept":"application/json" if form else "application/vnd.orcid+json"}
    if token:
        headers["Authorization"]="Bearer "+token
    if form:
        headers["Content-Type"]="application/x-www-form-urlencoded"
    with build_opener(NoRedirect()).open(Request(url,data=urlencode(form).encode() if form else None,headers=headers),
                                         timeout=15) as response:
        return json.loads(response.read(12_000_000))


def exchange(config,code):
    client,secret,redirect,domain=config
    return fetch("https://"+domain+"/oauth/token",{"client_id":client,"client_secret":secret,
                 "grant_type":"authorization_code","code":code,"redirect_uri":redirect})


def profile(config, token, ident, name):
    record=fetch("https://pub."+config[3]+"/v3.0/"+ident+"/record",token=token)
    person=record.get("person") or {}
    activities=record.get("activities-summary") or {}

    def read(data,*keys):
        for key in keys:
            data=(data or {}).get(key)
        return data

    def values(data,section,entry,*path):
        return list(dict.fromkeys(value for row in read(data,section,entry) or []
                         if (value:=read(row,*path)) and isinstance(value,str)))

    names=person.get("name") or {}
    name=read(names,"credit-name","value") or " ".join(filter(None,[read(names,"given-names","value"),read(names,"family-name","value")])) or name
    external=read(person,"external-identifiers","external-identifier") or []
    scopus=[row["external-id-value"] for row in external
            if isinstance(row.get("external-id-type"),str) and "scopus" in row["external-id-type"].lower()
            and isinstance(row.get("external-id-value"),str)]
    for row in read(person,"researcher-urls","researcher-url") or []:
        url=urlsplit(read(row,"url","value") or "")
        if url.hostname in {"scopus.com","www.scopus.com"}:
            scopus.extend(value for key, entries in parse_qs(url.query).items() if key.lower()=="authorid"
                          for value in entries if value.isascii() and value.isdigit())
    employment=[]
    for group in read(activities,"employments","affiliation-group") or []:
        for item in group.get("summaries") or []:
            row=item.get("employment-summary") or {}
            employment.append(dict(organization=read(row,"organization","name"),role=row.get("role-title"),
                department=row.get("department-name"),country=read(row,"organization","address","country"),
                start=read(row,"start-date","year","value"),end=read(row,"end-date","year","value")))
    works=[]
    for group in read(activities,"works","group") or []:
        summaries=group.get("work-summary") or []
        if not summaries:
            continue
        row=summaries[0]
        doi=next((item.get("external-id-value") for item in read(row,"external-ids","external-id") or []
                  if item.get("external-id-type")=="doi"),None)
        works.append(dict(title=read(row,"title","title","value"),journal=read(row,"journal-title","value"),
                          year=read(row,"publication-date","year","value"),type=row.get("type"),doi=doi))
    return dict(orcid=ident,name=name,emails=values(person,"emails","email","email"),scopus=list(dict.fromkeys(scopus)),
                keywords=values(person,"keywords","keyword","content"),countries=values(person,"addresses","address","country","value"),
                employment=employment,works=works)
