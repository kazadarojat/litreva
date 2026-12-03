"""Litreva single-user research workspace. Bind only to the loopback interface."""
import argparse
from collections import OrderedDict, deque
from threading import Lock
from time import monotonic
import base64
import json
import io
import os
import re
import secrets
import sqlite3
import ssl
import sys
import uuid
import webbrowser
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from http.cookies import SimpleCookie, CookieError
from urllib.parse import parse_qs, urlsplit

import intelligence
import provider_storage
import semantic
import visual_evidence
import orcid_login
import library_connectors
import plagcheck
import library
import detector
import discovery
import generation
import project_transfer
import research_exports
import researcher_profile
import review_tools
from team import Team, TeamError

BASE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("LITREVA_DATA", BASE / "data"))
DATA.mkdir(parents=True, exist_ok=True)
TEAM = Team(DATA)
SCOPUS_KEYS = {}
WOS_KEYS = {}
SEARCH_KEYS = {}
AI_SETTINGS = {}
AI_TRACES = OrderedDict()
AI_TRACE_LOCK = Lock()


def register_ai_trace(token, user):
    if len(token)!=32 or any(ch not in "0123456789abcdef" for ch in token):
        return
    key=(user["id"] if user else None,token)
    events=deque(maxlen=64)
    with AI_TRACE_LOCK:
        AI_TRACES[key]=(monotonic(),events)
        AI_TRACES.move_to_end(key)
        if len(AI_TRACES)>128:
            AI_TRACES.popitem(last=False)

    def append(code, message):
        with AI_TRACE_LOCK:
            events.append({"at":datetime.now(timezone.utc).isoformat(),"code":code,"message":message,
                           "seq":events[-1]["seq"]+1 if events else 1})

    intelligence.trace_sink.set(append)
    intelligence.trace("server.accepted","Permintaan diterima Litreva.")



def provider_owner(user):
    return user["id"] if user else "local"


def saved_provider(user, settings=None):
    with db() as connection:
        connection.execute("CREATE TABLE IF NOT EXISTS ai_provider (owner TEXT PRIMARY KEY, settings BLOB NOT NULL)")
        owner = provider_owner(user)
        if settings is not None:
            encrypted = provider_storage.protect(json.dumps(settings).encode())
            connection.execute("INSERT OR REPLACE INTO ai_provider VALUES (?, ?)", (owner, encrypted))
            return settings
        row = connection.execute("SELECT settings FROM ai_provider WHERE owner=?", (owner,)).fetchone()
    if row:
        try:
            return json.loads(provider_storage.protect(row[0], decrypt=True))
        except (ValueError, AttributeError):
            return None


def select_provider(user):
    owner = provider_owner(user)
    if owner not in AI_SETTINGS:
        AI_SETTINGS[owner] = saved_provider(user)
    intelligence.provider_config.set(AI_SETTINGS[owner])


def scopus_info(user):
    return SCOPUS_KEYS.get(user["id"] if user else None,
                          (os.getenv("SCOPUS_API_KEY",""),os.getenv("SCOPUS_INST_TOKEN","")))


def wos_info(user):
    return WOS_KEYS.get(user["id"] if user else None,os.getenv("WOS_API_KEY","").strip())


@contextmanager
def db():
    connection = sqlite3.connect(DATA / "workspace.sqlite", timeout=15)
    connection.execute("CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, rev INTEGER, content TEXT)")
    connection.execute("CREATE TABLE IF NOT EXISTS pdfs(project TEXT,paper TEXT,content BLOB,PRIMARY KEY(project,paper))")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def now():
    return datetime.now(timezone.utc).isoformat()


def new_project(name, question="", outline="", language="Indonesia"):
    name = str(name).strip()[:160]
    if not name:
        raise ValueError("Nama proyek diperlukan.")
    return dict(id=uuid.uuid4().hex, name=name, question=question, outline=outline,
                language=language, papers=[], cells=[], columns=["Temuan utama", "Metode"],
                draft="", claims=[], methods={}, ai_history=[], history=[], rev=1, updated=now())


def insert(p, user=None, pdfs=()):
    with db() as c:
        c.execute("INSERT INTO projects VALUES(?,?,?)", (p["id"], 1, json.dumps(p)))
        TEAM.grant_owner(user,p["id"],connection=c)
        c.executemany("INSERT OR IGNORE INTO pdfs VALUES(?,?,?)", ((p["id"],ident,data) for ident,data in pdfs))


def seed():
    with db() as c:
        if c.execute("SELECT 1 FROM projects LIMIT 1").fetchone():
            return
    p = new_project("Membaca systematic review", "Bagaimana artikel review menyajikan metode dan temuan?")
    insert(p)


def merge(p, papers):
    ids, dois = {}, {}
    def index(position, item):
        ids.setdefault(item["id"], position)
        doi = library._doi(item.get("doi"))
        if doi:
            dois[doi] = min(dois.get(doi, position), position)
    for position, item in enumerate(p["papers"]):
        index(position, item)
    for paper in papers:
        end = len(p["papers"])
        position = min(ids.get(paper["id"], end), dois.get(library._doi(paper.get("doi")), end))
        if position < end:
            old = p["papers"][position]
            for key in ["abstract", "doi", "year", "authors", "pages", "references", "keywords", "journal", "citation_count",
                        "author_names","volume","issue","pagination","table_blocks","url","article_url","pdf_url","open_access"]:
                if not old.get(key) and paper.get(key):
                    old[key] = paper[key]
                    if key=="abstract" and paper.get("abstract_source"):
                        old["abstract_source"]=paper["abstract_source"]
            old["origins"] = list(dict.fromkeys(old.get("origins", []) + paper.get("origins", [])))
            old.setdefault("citation_sources",{}).update(paper.get("citation_sources",{}))
            index(position, old)
        else:
            p["papers"].append(paper)
            index(position, paper)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send(self, status, body, mime="application/json; charset=utf-8", filename=None, cookie=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        intelligence.trace("server.response",f"Litreva mengembalikan HTTP {status}.")
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        viewer = mime.startswith("text/html") and urlsplit(self.path).path == "/vosviewer.html"
        self.send_header("X-Frame-Options", "SAMEORIGIN" if viewer or mime=="application/pdf" else "DENY")
        if mime.startswith("text/html"):
            policy = ("script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; "
                      "font-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'")
            if viewer:
                policy = policy.replace("connect-src 'self'", "connect-src 'none'").replace("font-src 'self'", "font-src 'self' data:")
                policy += "; worker-src 'self' blob:; frame-ancestors 'self'"
            self.send_header("Content-Security-Policy", policy)
        if cookie:
            self.send_header("Set-Cookie", cookie)
        if filename:
            self.send_header("Content-Disposition", 'attachment; filename="litreva.' + filename.split(".")[-1] + '"')
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command!="HEAD":
            self.wfile.write(body)

    def allowed(self):
        hosts = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
        scheme="https" if isinstance(self.connection,ssl.SSLSocket) else "http"
        origins={scheme+"://"+host for host in hosts}
        if config:=orcid_login.settings():
            redirect=urlsplit(config[2])
            hosts.add(redirect.netloc)
            origins.add(redirect.scheme+"://"+redirect.netloc)
        return self.headers.get("Host") in hosts and self.headers.get("Origin") in origins|{None}

    def orcid_callback(self,config):
        query=parse_qs(urlsplit(self.path).query)
        state=query.get("state",[""])[0]
        cookies=SimpleCookie()
        session=None
        outcome="gagal"
        secure=config[2].startswith("https:")
        try:
            cookies.load(self.headers.get("Cookie",""))
            if len(state)!=43 or "litreva_orcid_state" not in cookies or not secrets.compare_digest(
                    state,cookies["litreva_orcid_state"].value):
                raise ValueError()
            pending=TEAM.orcid_pending(state)
            code=query.get("code",[""])[0]
            if not pending or not code or len(code)>2048:
                raise ValueError()
            token=orcid_login.exchange(config,code)
            ident=token.get("orcid")
            if not orcid_login.valid_id(ident):
                raise ValueError()
            if pending["expected"] and ident!=pending["expected"]:
                outcome="id-berbeda"
                raise ValueError()
            name=str(token.get("name") or ident)[:100]
            try:
                profile=orcid_login.profile(config,token["access_token"],ident,name)
            except (OSError,ValueError,KeyError,TypeError,AttributeError):
                profile=None
            session=TEAM.orcid_sign_in(config[3],ident,name,profile,pending,secure)
            outcome="profil" if profile is not None else "profil-terbatas"
        except TeamError as exc:
            outcome="sudah-terhubung" if exc.status==409 else "gagal"
        except (CookieError,OSError,ValueError,KeyError,TypeError,AttributeError):
            pass
        self.send_response(303)
        self.send_header("Location","/?orcid="+outcome+"#home")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Cache-Control","no-store")
        self.send_header("Set-Cookie","litreva_orcid_state=; Path=/api/orcid/callback; HttpOnly; SameSite=Lax; Max-Age=0"
                         +("; Secure" if secure else ""))
        if session:
            self.send_header("Set-Cookie",session)
        self.send_header("Content-Length","0")
        self.end_headers()

    def do_HEAD(self):
        if re.fullmatch(r"/api/project/[^/]+/pdf/[^/]+",urlsplit(self.path).path):
            return self.do_GET()
        self.send_error(405)

    def do_GET(self):
        try:
            self.get()
        except TeamError as exc:
            self.send(exc.status, {"error":str(exc)})

    def get(self):
        if not self.allowed():
            return self.send(403, {"error": "Akses hanya dari perangkat ini."})
        path = urlsplit(self.path).path
        if path == "/api/health":
            return self.send(200, {"app":"Litreva"})
        if path=="/api/orcid/callback" and (config:=orcid_login.settings()):
            return self.orcid_callback(config)
        user = TEAM.user(self.headers.get("Cookie",""))
        if path.startswith("/api/"):
            select_provider(user)
        if path == "/api/ai-trace":
            TEAM.require_login(user)
            key=(user["id"] if user else None,self.headers.get("X-Litreva-Trace",""))
            with AI_TRACE_LOCK:
                trace=AI_TRACES.get(key)
                events=list(trace[1]) if trace and monotonic()-trace[0]<900 else []
            return self.send(200, {"events":events})
        if path == "/api/provider":
            TEAM.require_login(user)
            saved = saved_provider(user) or {}
            return self.send(200, {"url":saved.get("LITREVA_AI_URL",""), "model":saved.get("LITREVA_AI_MODEL",""),
                "embedding":saved.get("LITREVA_EMBED_MODEL",""), "vision":saved.get("LITREVA_VISION_MODEL",""),
                "has_key":bool(saved.get("LITREVA_AI_KEY")), "can_save":sys.platform=="win32"})
        if path == "/api/detector":
            TEAM.require_login(user)
            return self.send(200,detector.info())
        if path == "/api/projects":
            TEAM.require_login(user)
            projects=[]
            with db() as c:
                for ident, raw in c.execute(
                    "SELECT id,content FROM projects WHERE id NOT IN (SELECT project FROM trashed_projects) ORDER BY rowid DESC"):
                    try:
                        role=TEAM.require(user,ident)
                    except TeamError:
                        continue
                    project=json.loads(raw)
                    projects.append({k:project[k] for k in ("id","name","question","updated","rev")} |
                        {"count":len(project["papers"]),"progress":generation.progress(project),"access_role":role})
            provider = intelligence.provider_info()
            return self.send(200,{"projects":projects,"ai":provider["configured"],"provider":provider["host"],
                                  "embedding":provider.get("embedding_model",""),"vision":provider.get("vision_model",""),
                                  "scopus":bool(scopus_info(user)[0]),"wos":bool(wos_info(user))})
        if path == "/api/projects/trash":
            TEAM.require_login(user)
            result=[]
            with db() as c:
                for ident, raw, deleted_at in c.execute("""SELECT p.id,p.content,t.deleted_at FROM trashed_projects t
                    JOIN projects p ON p.id=t.project ORDER BY t.deleted_at DESC"""):
                    try:
                        TEAM.require(user,ident,"owner",include_trashed=True)
                    except TeamError:
                        continue
                    project=json.loads(raw)
                    result.append({"id":ident,"name":project["name"],"rev":project["rev"],"deleted_at":deleted_at})
            return self.send(200,result)
        if path.startswith("/api/project/"):
            parts=path.strip("/").split("/")
            if len(parts)==5 and parts[3]=="pdf":
                TEAM.require(user,parts[2],"read")
                with db() as c:
                    pdf=c.execute("SELECT content FROM pdfs WHERE project=? AND paper=? AND project NOT IN (SELECT project FROM trashed_projects)",
                                  (parts[2],parts[4])).fetchone()
                return self.send(200,pdf[0],"application/pdf") if pdf else self.send(404,{"error":"PDF asli belum tersimpan. Impor ulang PDF untuk melihatnya."})
            role = TEAM.require(user,path.split("/")[-1],"read")
            with db() as c:
                row = c.execute("SELECT content FROM projects WHERE id=? AND id NOT IN (SELECT project FROM trashed_projects)",
                                (path.split("/")[-1],)).fetchone()
            return self.send(200, json.loads(row[0]) | {"access_role":role,"official_exclusions":list(TEAM.excluded(parts[2])),
                "official_decisions":TEAM.decisions(parts[2],user)}) if row else self.send(404, {"error":"Proyek tidak ditemukan."})
        file = BASE / "static" / ("index.html" if path == "/" else path.lstrip("/"))
        mime = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",
                ".svg":"image/svg+xml",".woff2":"font/woff2",".txt":"text/plain; charset=utf-8"}.get(file.suffix)
        if mime and file.resolve().parent in (BASE/"static",BASE/"static"/"fonts") and file.is_file():
            return self.send(200,file.read_bytes(),mime)
        self.send(404, {"error":"Halaman tidak ditemukan."})

    def do_POST(self):
        context=intelligence.trace_sink.set(None)
        try:
            return self.post()
        finally:
            intelligence.trace_sink.reset(context)

    def post(self):
        route=urlsplit(self.path)
        raw_import=route.path=="/api/projects/import"
        if not self.allowed() or self.headers.get_content_type() != ("application/octet-stream" if raw_import else "application/json"):
            return self.send(403, {"error":"Permintaan ditolak."})
        try:
            length = int(self.headers.get("Content-Length",0))
            if not 0<=length<=project_transfer.MAX_BYTES:
                return self.send(413, {"error":"Ukuran permintaan terlalu besar."})
            body=self.rfile.read(length)
            action = route.path
            cookie = self.headers.get("Cookie","")
            if raw_import:
                user=TEAM.user(cookie)
                TEAM.require_login(user)
                params=parse_qs(route.query)
                filename=Path(params.get("name",[""])[0]).stem
                project,pdfs=project_transfer.read(body,params.get("format",[""])[0],filename,new_project)
                insert(project,user,pdfs)
                return self.send(201,project|{"access_role":"owner"})
            a = json.loads(body)
            if action.startswith("/api/team/"):
                result, set_cookie = TEAM.dispatch(action.split("/")[-1],a,cookie,isinstance(self.connection,ssl.SSLSocket))
                return self.send(200,result,cookie=set_cookie)
            user = TEAM.user(cookie)
            if action.startswith("/api/profile/"):
                operation=action.rsplit("/",1)[-1]
                if operation not in ("status","save","export"):
                    raise TeamError(404,"Operasi profil tidak dikenal.")
                if not user:
                    if operation=="status":
                        return self.send(200,{"profile":None})
                    raise TeamError(401,"Masuk untuk mengelola profil.")
                config=orcid_login.settings()
                record=TEAM.orcid_profile(user,config[3] if config else "orcid.org")
                custom=TEAM.local_profile(user["id"])
                if operation=="save":
                    update={"avatar":researcher_profile.avatar(a["avatar"])} if set(a)=={"avatar"} else researcher_profile.update(a)
                    custom=TEAM.local_profile(user["id"],update)
                profile=researcher_profile.view(user,custom,record)
                if operation=="export":
                    fmt=a.get("format")
                    if fmt=="md":
                        return self.send(200,researcher_profile.markdown(profile),"text/markdown; charset=utf-8","litreva-id.md")
                    if fmt=="pdf":
                        return self.send(200,researcher_profile.pdf(profile),"application/pdf","litreva-id.pdf")
                    raise ValueError("Format profil harus Markdown atau PDF.")
                return self.send(200,{"profile":profile,"custom":custom})
            if action=="/api/orcid/status":
                config=orcid_login.settings()
                redirect=urlsplit(config[2]) if config else None
                origin=redirect.scheme+"://"+redirect.netloc if config else ""
                issuer=config[3] if config else "orcid.org"
                return self.send(200,{"configured":bool(config),"origin":origin,"sandbox":issuer.startswith("sandbox."),
                                      "profile":TEAM.orcid_profile(user,issuer)})
            if action=="/api/orcid/start":
                config=orcid_login.settings()
                if not config:
                    raise ValueError("OAuth ORCID belum dikonfigurasi pada server.")
                redirect=urlsplit(config[2])
                if self.headers.get("Origin")!=redirect.scheme+"://"+redirect.netloc:
                    raise ValueError("Buka Litreva dari alamat callback ORCID yang dikonfigurasi.")
                ident=str(a.get("orcid") or "").strip().upper()
                if ident and not orcid_login.valid_id(ident):
                    raise ValueError("ORCID iD perlu 16 karakter dengan digit verifikasi yang valid.")
                state=secrets.token_urlsafe(32)
                TEAM.orcid_start(state,user,TEAM._token(cookie),ident)
                return self.send(200,{"url":orcid_login.authorization(config,state,ident)},
                    cookie=f"litreva_orcid_state={state}; Path=/api/orcid/callback; Max-Age=600; HttpOnly; SameSite=Lax"
                           +("; Secure" if redirect.scheme=="https" else ""))
            TEAM.require_login(user)
            select_provider(user)
            if self.headers.get("X-Litreva-Trace"):
                register_ai_trace(self.headers["X-Litreva-Trace"],user)
            if action in ("/api/projects/trash","/api/projects/restore"):
                ident=a["id"]
                TEAM.require(user,ident,"owner",include_trashed=True)
                moving=action=="/api/projects/trash"
                with db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    row=c.execute("""SELECT content,rev,EXISTS(SELECT 1 FROM trashed_projects WHERE project=projects.id)
                        FROM projects WHERE id=?""",(ident,)).fetchone()
                    if not row:
                        return self.send(404,{"error":"Proyek tidak ditemukan."})
                    raw,rev,trashed=row
                    if a.get("rev")!=rev or bool(trashed)==moving:
                        return self.send(409,{"error":"Status atau revisi proyek berubah. Muat ulang daftar dan coba lagi."})
                    time=now()
                    project=json.loads(raw)
                    project.update(rev=rev+1,updated=time)
                    c.execute("UPDATE projects SET rev=?,content=? WHERE id=?",(rev+1,json.dumps(project),ident))
                    if moving:
                        c.execute("INSERT INTO trashed_projects VALUES(?,?)",(ident,time))
                    else:
                        c.execute("DELETE FROM trashed_projects WHERE project=?",(ident,))
                return self.send(200,{"id":ident,"rev":project["rev"]})
            if action == "/api/new":
                p = new_project(a["name"], a.get("question",""), a.get("outline",""), a.get("language","Indonesia"))
                insert(p,user)
                return self.send(201,p|{"access_role":"owner"})
            if action == "/api/generate/revelation":
                keys=SEARCH_KEYS.get(user["id"] if user else None,{})
                return self.send(200,generation.revelation(a,partial(discovery.search,openalex_key=keys.get("OpenAlex",""))))
            if action == "/api/generate/polish":
                return self.send(200,generation.polish(a))
            if action == "/api/generate/plan":
                return self.send(200,generation.plan(a))
            if action == "/api/generate/project":
                attachments=a.get("attachments",[])
                if not isinstance(attachments,list) or len(attachments)>6:
                    raise ValueError("Lampirkan maksimal enam dokumen.")
                task=generation.plan(a|{"attachment_count":len(attachments)}, suggest=False)
                task["publicationYears"]=generation.publication_year_range(a.get("publicationYears"))
                searching=task["goal"] in generation.SEARCH_GOALS and bool(task["sources"])
                if searching and a.get("search_consent") is not True:
                    raise ValueError("Setujui pengiriman kueri sebelum pencarian.")
                for field, limit in (("name",160),("question",600),("outline",2500),("query",350)):
                    value=str(a.get(field) or "").strip()[:limit]
                    if not value and (field!="query" or searching):
                        raise ValueError("Lengkapi nama, pertanyaan, kerangka, dan kueri.")
                    task[field]=value
                project=new_project(task["name"],task["question"],task["outline"],task["language"])
                pdfs=[]
                total=0
                for item in attachments:
                    filename=Path(str(item["name"])).name
                    suffix=Path(filename).suffix.lower()
                    if suffix not in (".pdf",".ris",".bib",".bibtex"):
                        raise ValueError("Lampiran harus berformat PDF, RIS, atau BibTeX.")
                    raw=base64.b64decode(item["content"],validate=True)
                    total+=len(raw)
                    if total>24*1024*1024:
                        raise ValueError("Total lampiran maksimal 24 MB.")
                    try:
                        records=library.ingest(filename,raw)
                    except ValueError as error:
                        raise ValueError(f"{filename}: {error}") from error
                    merge(project,records)
                    if suffix==".pdf":
                        pdfs.append((records[0]["id"],raw))
                keys=SEARCH_KEYS.get(user["id"] if user else None,{})
                generation.prepare(project,task,partial(discovery.search,scopus_credentials=scopus_info(user),wos_key=wos_info(user),
                    openalex_key=keys.get("OpenAlex",""),semantic_key=keys.get("Semantic Scholar","")),merge,now())
                insert(project,user,pdfs)
                return self.send(201,project|{"access_role":"owner"})
            if action == "/api/search":
                if "sources" in a:
                    keys=SEARCH_KEYS.get(user["id"] if user else None,{})
                    return self.send(200,discovery.search(a["query"],a["sources"],a.get("year_from"),a.get("year_to"),
                                                         a.get("page",0),scopus_credentials=scopus_info(user),wos_key=wos_info(user),
                                                         fields=a.get("fields"),cursor=a.get("cursor"),style=a.get("style",""),
                                                         openalex_key=keys.get("OpenAlex",""),semantic_key=keys.get("Semantic Scholar",""),
                                                         enrich_abstracts=True))
                return self.send(200,library.search(a["query"],a.get("offset",0),a.get("year_from"),a.get("year_to")))
            if action == "/api/search/credentials":
                ident=user["id"] if user else None
                names={"OpenAlex":"OPENALEX_API_KEY","Semantic Scholar":"SEMANTIC_SCHOLAR_API_KEY"}
                keys=SEARCH_KEYS.get(ident,{})
                if a.get("source") in names:
                    source=a["source"]
                    key=str(a.get("key") or "").strip()
                    if key and (len(key)>512 or any(not 33<=ord(char)<=126 for char in key)):
                        raise ValueError("Format kunci API tidak valid.")
                    SEARCH_KEYS[ident]=keys={**keys,source:key}
                return self.send(200,{source:bool(keys.get(source) or os.getenv(variable)) for source,variable in names.items()})
            if action == "/api/search/export":
                TEAM.require(user,a["id"],"read")
                fmt,papers=a.get("format"),a.get("papers")
                if fmt not in ("ris","bibtex") or not isinstance(papers,list) or not papers:
                    raise ValueError("Pilih format dan hasil pencarian untuk diekspor.")
                allowed=("title","authors","year","journal","doi","url","abstract")
                records=[{key:str(paper.get(key) or "") for key in allowed}
                         for paper in papers if isinstance(paper,dict) and paper.get("title")]
                return self.send(200,library._references(fmt,records),"text/plain; charset=utf-8")
            if action == "/api/explore":
                return self.send(200,discovery.explore(a.get("doi"),a.get("alex_id"),a["relation"],a.get("page",0)))
            if action == "/api/meta":
                return self.send(200,review_tools.meta(a["studies"],a["model"],a["measure"]))
            if action == "/api/chart-data":
                return self.send(200,research_exports.chart_data(a.get("text"),a.get("separator")))
            if action == "/api/wos-config":
                ident=user["id"] if user else None
                if a.get("clear") is True:
                    WOS_KEYS.pop(ident,None)
                else:
                    key=str(a.get("key") or "").strip()
                    if not key or len(key)>512 or any(not 33<=ord(char)<=126 for char in key):
                        raise ValueError("Masukkan kunci Clarivate Starter yang valid.")
                    WOS_KEYS[ident]=key
                return self.send(200,{"configured":bool(wos_info(user))})
            if action == "/api/scopus-config":
                ident=user["id"] if user else None
                if a.get("clear") is True:
                    SCOPUS_KEYS.pop(ident,None)
                else:
                    key, token = (str(a.get(field) or "").strip() for field in ("key","token"))
                    if not key or any(len(value)>512 or any(not 33<=ord(char)<=126 for char in value)
                                      for value in (key,token)):
                        raise ValueError("Masukkan API key dan token institusi yang valid.")
                    SCOPUS_KEYS[ident]=(key,token)
                return self.send(200,{"configured":bool(scopus_info(user)[0])})
            if action == "/api/provider":
                if a.get("kind") == "codex":
                    settings = {"LITREVA_AI_KIND":"codex"}
                    intelligence.provider_config.set(settings)
                    if not intelligence.provider_info()["configured"]:
                        raise ValueError("Codex CLI tidak ditemukan pada perangkat ini.")
                    AI_SETTINGS[provider_owner(user)] = settings
                    return self.send(200,intelligence.provider_info())
                endpoint=str(a.get("url","")).strip().rstrip("/")
                parsed=urlsplit(endpoint)
                if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or not (parsed.scheme=="https" or parsed.scheme=="http" and parsed.hostname in ("localhost","127.0.0.1","::1")):
                    raise ValueError("Gunakan endpoint HTTPS atau HTTP localhost.")
                if not str(a.get("model","")).strip():
                    raise ValueError("Nama model wajib diisi.")
                settings=dict(LITREVA_AI_KIND="",LITREVA_AI_URL=endpoint,LITREVA_AI_KEY=str(a.get("key","")),
                    LITREVA_AI_MODEL=str(a["model"]).strip(),LITREVA_EMBED_MODEL=str(a.get("embedding") or "").strip()[:120],
                    LITREVA_VISION_MODEL=str(a.get("vision") or "").strip()[:120])
                if a.get("reuse_key") is True and not settings["LITREVA_AI_KEY"]:
                    saved = saved_provider(user) or {}
                    if saved.get("LITREVA_AI_URL") == endpoint:
                        settings["LITREVA_AI_KEY"] = saved.get("LITREVA_AI_KEY","")
                if a.get("save") is True:
                    if sys.platform != "win32":
                        raise ValueError("Penyimpanan penyedia tersedia di Litreva Windows.")
                    saved_provider(user, settings)
                AI_SETTINGS[provider_owner(user)] = settings
                intelligence.provider_config.set(settings)
                return self.send(200,intelligence.provider_info())
            TEAM.require(user,a["id"],"owner")
            with db() as c:
                row = c.execute("SELECT content FROM projects WHERE id=? AND id NOT IN (SELECT project FROM trashed_projects)", (a["id"],)).fetchone()
            if not row:
                return self.send(404, {"error":"Proyek tidak ditemukan."})
            p = json.loads(row[0])
            uploaded_pdf=None
            rev = p["rev"]
            if a.get("rev") != rev:
                return self.send(409, {"error":"Proyek berubah di tab lain. Salin suntingan Anda sebelum memuat ulang."})
            if action == "/api/projects/export":
                fmt=a.get("format")
                with db() as c:
                    c.execute("BEGIN")
                    current=c.execute("SELECT rev FROM projects WHERE id=? AND id NOT IN (SELECT project FROM trashed_projects)",(p["id"],)).fetchone()
                    if not current or current[0]!=rev:
                        return self.send(409,{"error":"Proyek berubah sebelum ekspor. Muat ulang dan coba lagi."})
                    pdfs=c.execute("SELECT paper,content FROM pdfs WHERE project=?",(p["id"],)).fetchall()
                paper_ids={paper["id"] for paper in p["papers"]}
                pdfs=[(ident,data) for ident,data in pdfs if ident in paper_ids]
                data,mime=project_transfer.export(p,pdfs,fmt)
                return self.send(200,data,mime,"litreva."+fmt)
            official = TEAM.excluded(p["id"]) if TEAM.status(user)["enabled"] else set()
            if action in {"/api/no-ref/suggest","/api/no-ref/revise"}:
                decisions=TEAM.decisions(p["id"],user) if TEAM.status(user)["enabled"] else None
                methods=p["methods"]
                prior_generation=methods.get("generation") or {}
                kind=prior_generation.get("kind")
                review_kind=kind if kind in {"systematic","scoping","meta"} else "systematic"
                counts=generation.writing_corpus(
                    {**p,"papers":[paper.copy() for paper in p["papers"]],
                     "methods":{**methods,"generation":{"kind":review_kind}}},decisions,None,allow_empty=True)
                if counts is None:
                    raise ValueError("Proyek belum berstatus NO REF.")
                if action.endswith("/suggest"):
                    if a.get("consent") is not True:
                        raise ValueError("Izinkan pengiriman protokol dan ringkasan seleksi ke penyedia AI.")
                    return self.send(200,generation.no_ref_suggestion(p,counts))
                revision=generation.no_ref_revision(a.get("proposal"))
                project=new_project(p["name"][:149]+" (revisi)",revision["question"],p["outline"],p["language"])
                project["papers"]=[{k:v for k,v in paper.items() if k!="excluded"} for paper in p["papers"]]
                project["methods"]={
                    "generation":{**prior_generation,"kind":review_kind,"goal":prior_generation.get("goal","paper"),
                                  "sources":prior_generation.get("sources",[]),"warnings":[]},
                    "framework":revision["framework"], "agentic":{"criteria":revision["criteria"]+
                        ["Studi tidak memenuhi kondisi eksklusi ini: "+line.strip()
                         for line in revision["exclusion"].splitlines() if line.strip()],"screening":{}},
                    "duplicateRecords":methods.get("duplicateRecords",{}),
                    "protocols":[{"v":1,"at":now(),"text":revision["rationale"]+"\n\nInklusi\n"
                                  +"\n".join(revision["criteria"])+"\n\nEksklusi\n"+revision["exclusion"]}],
                    "protocolRevision":{"source":p["id"],"source_rev":rev,"query":revision["query"],"at":now()},
                }
                with db() as c:
                    pdfs=c.execute("SELECT paper,content FROM pdfs WHERE project=?",(p["id"],)).fetchall()
                insert(project,user,pdfs)
                return self.send(201,project|{"access_role":"owner"})
            if action=="/api/translate/manuscript":
                if a.get("consent") is not True:
                    raise ValueError("Setujui pengiriman isi naskah dan label ke penyedia AI.")
                return self.send(200,{"items":research_exports.translate_units(a.get("items"),a.get("target"))})
            if action=="/api/translate/export":
                target=a.get("target")
                fmt=a.get("format")
                if target not in research_exports.TRANSLATION_LANGUAGES or fmt not in {"docx","pdf"}:
                    raise ValueError("Bahasa atau format ekspor tidak valid.")
                draft=a.get("draft")
                if not isinstance(draft,str) or not draft.strip() or len(draft)>500000:
                    raise ValueError("Isi terjemahan belum tersedia.")
                fields=a.get("front") or {}
                front={**(p["methods"].get("manuscript") or {}),
                       **{key:str(fields[key])[:3000] for key in ("title","keywords","affiliation") if key in fields}}
                figures=a.get("figures") or {}
                appraisals=a.get("appraisals") or []
                copy={**p,"name":front.get("title") or p["name"],"draft":draft,"language":research_exports.TRANSLATION_LANGUAGES[target],
                      "methods":{**p["methods"],"manuscript":front,"manuscriptFigures":figures,"appraisals":appraisals,
                                 "translatedLabels":a.get("labels") or {}}}
                content,mime,name=library.export(fmt,copy)
                return self.send(200,content,mime,name)
            if action == "/api/generate/visual":
                if a.get("consent") is not True:
                    raise ValueError("Izinkan pengiriman naskah dan metadata ke penyedia AI.")
                source={**p,"papers":[paper for paper in p["papers"] if paper["id"] not in official|intelligence.excluded_ids(p)]}
                return self.send(200,research_exports.generate_visual(source,a.get("kind"),a.get("instruction"),a.get("size")))
            if action == "/api/export/visual":
                visual=(p["methods"].get("aiVisuals") or {}).get(a.get("kind"))
                if not visual:
                    raise ValueError("Buat keluaran Studio sebelum mengunduh.")
                content,mime,name=research_exports.visual_export(visual)
                return self.send(200,content,mime,name)
            if action == "/api/plagcheck":
                if a.get("consent") is not True:
                    raise ValueError("Setujui pemeriksaan naskah melalui PlagCheck.")
                if a.get("semantic") is True and a.get("provider_consent") is not True:
                    raise ValueError("Setujui pengiriman teks ke model embedding Litreva.")
                return self.send(200,plagcheck.check(a.get("text"),a.get("semantic") is True,
                                                     a.get("strip_citations") is True))
            if action == "/api/library/preview":
                return self.send(200,library_connectors.fetch(a.get("provider"),a.get("token"),
                                 a.get("user_id",""),a.get("cursor","")))
            if action in ("/api/semantic/status","/api/semantic/index","/api/semantic/query"):
                method=action.rsplit("/",1)[-1]
                query=str(a.get("query") or "").strip()
                if method!="status" and a.get("consent") is not True:
                    raise ValueError("Setujui pengiriman metadata atau kueri ke model embedding.")
                if method=="query" and not 2<=len(query)<=800:
                    raise ValueError("Isi kueri semantik 2–800 karakter.")
                excluded=official|intelligence.excluded_ids(p)
                papers=[item for item in p["papers"] if item["id"] not in excluded]
                return self.send(200,semantic.work(DATA/"semantic.sqlite",p["id"],papers,method,query))
            if action in ("/api/visual-proposal","/api/visual-accept"):
                paper=next((item for item in p["papers"] if item["id"]==a.get("paper_id")),None)
                column,page=a.get("column"),a.get("page")
                if (not paper or paper["id"] in (official|intelligence.excluded_ids(p)) or column not in p["columns"]
                        or type(page) is not int or not 1<=page<=len(paper.get("pages") or [])):
                    raise ValueError("Pilih artikel, kolom, dan halaman PDF yang valid.")
                if action=="/api/visual-proposal" and a.get("consent") is not True:
                    raise ValueError("Setujui pengiriman cuplikan gambar ke penyedia AI.")
                if action=="/api/visual-accept" and a.get("verified") is not True:
                    raise ValueError("Tinjau dan sahkan pembacaan gambar sebelum menyimpan.")
                image=visual_evidence.normalize(a.get("file"))
                if action=="/api/visual-proposal":
                    prompt=str(a.get("question") or column).strip()[:1500]
                    return self.send(200,visual_evidence.propose(image,prompt))
                value,transcript=(str(a.get(key) or "").strip() for key in ("value","transcript"))
                if not 1<=len(value)<=1200 or not 1<=len(transcript)<=2600:
                    raise ValueError("Isi nilai dan transkripsi visual.")
                visual_evidence.accept(p,paper["id"],column,page,image,value,transcript)
            if action == "/api/revise-excerpt":
                if a.get("consent") is not True:
                    raise ValueError("Setujui pengiriman kutipan ke model.")
                return self.send(200,{"text":research_exports.revise_excerpt(a.get("text"),a.get("operation"),a.get("language"))})
            if action == "/api/ask-papers":
                question = str(a.get("question") or "").strip()
                ids = a.get("paper_ids")
                if not question or len(question)>600 or not isinstance(ids,list) or not 1<=len(ids)<=5 or +                        any(not isinstance(x,str) for x in ids):
                    raise ValueError("Pilih 1–5 artikel dan masukkan pertanyaan hingga 600 karakter.")
                excluded = official | intelligence.excluded_ids(p)
                selected = [x for x in p["papers"] if x["id"] in ids and x["id"] not in excluded]
                previous=a.get("previous_questions",[])
                if not isinstance(previous,list) or len(previous)>4 or any(not isinstance(item,str) or len(item)>600 for item in previous):
                    raise ValueError("Riwayat pertanyaan tidak valid.")
                return self.send(200,intelligence.answer_papers(selected,question,previous,a.get("consent") is True))
            if action in ("/api/screening-ai","/api/screening-ai/batch"):
                criteria=a.get("criteria")
                stage=a.get("stage")
                if (a.get("consent") is not True or stage not in ("abstract","full") or not isinstance(criteria,list)
                        or not 1<=len(criteria)<=12 or any(not isinstance(item,str) or not 1<=len(item.strip())<=240 for item in criteria)):
                    raise ValueError("Setujui penggunaan AI dan isi 1–12 kriteria screening.")
                if action.endswith("/batch"):
                    ids=a.get("paper_ids")
                    if (stage!="abstract" or not isinstance(ids,list) or not 1<=len(ids)<=25
                            or any(not isinstance(key,str) for key in ids) or len(set(ids))!=len(ids)):
                        raise ValueError("Batch judul dan abstrak memerlukan 1–25 artikel berbeda.")
                    eligible={item["id"]:item for item in p["papers"] if item.get("role")!="example"
                              and item["id"] not in (p["methods"].get("duplicateRecords") or {})}
                    if not all(key in eligible for key in ids):
                        raise ValueError("Artikel batch tidak tersedia.")
                    papers=[eligible[key] for key in ids]
                    checks={paper["id"]:generation.publication_year_check(p["methods"],paper) for paper in papers}
                    excluded=[paper for paper in papers if (checks[paper["id"]] or {}).get("verdict")=="fails"]
                    candidates=[paper for paper in papers if paper not in excluded]
                    results=intelligence.assess_abstract_batch(candidates,criteria) if candidates else []
                    for result in results:
                        result["publicationYear"]=checks[result["paper_id"]]
                    results.extend({"paper_id":paper["id"],"title":paper["title"],"stage":stage,
                                    "publicationYear":checks[paper["id"]],"items":[]} for paper in excluded)
                    return self.send(200,{"results":results})
                paper=next((item for item in p["papers"] if item["id"]==a.get("paper_id")),None)
                if not paper or paper.get("role")=="example" or paper["id"] in (p["methods"].get("duplicateRecords") or {}):
                    raise ValueError("Pilih artikel sumber yang tersedia.")
                year=generation.publication_year_check(p["methods"],paper)
                skip=year and (year["verdict"]=="fails" or (stage=="full" and year["verdict"]=="unclear"))
                return self.send(200,{"paper_id":paper["id"],"title":paper["title"],"stage":stage,
                                      "publicationYear":year,
                                      "items":[] if skip else intelligence.assess_screening(paper,criteria,stage)})
            if action == "/api/appraisal":
                paper=next((x for x in p["papers"] if x["id"]==a["paper_id"]),None)
                if not paper:
                    raise ValueError("Artikel tidak ditemukan.")
                return self.send(200,review_tools.appraisal(paper,a["framework"],a.get("outcome",""),a.get("consent") is True))
            if action == "/api/detect":
                config=detector.info()
                if config["configured"] and any(a.get(k)!=config.get(k) for k in ("provider","host","model","version","retention")):
                    return self.send(409,{"error":"Konfigurasi detektor berubah. Tinjau kembali penyedia dan retensi."})
                return self.send(200,detector.check(a.get("text",p["draft"]),a.get("language",p["language"]),a.get("consent") is True))
            if action == "/api/read-draft":
                raw=base64.b64decode(a["file"],validate=True)
                if len(raw)>16*1024*1024:
                    raise ValueError("Batas naskah 16 MB.")
                if a["filename"].lower().endswith(".docx"):
                    from docx import Document
                    text="\n\n".join(x.text for x in Document(io.BytesIO(raw)).paragraphs)
                else:
                    text=raw.decode("utf-8-sig")
                if not text.strip():
                    raise ValueError("Tidak ditemukan paragraf pada naskah.")
                return self.send(200,{"text":text})
            if action == "/api/visual-accept":
                pass
            elif action == "/api/screening-years":
                years=generation.publication_year_range(a.get("publicationYears"))
                if years!=p["methods"].get("publicationYears"):
                    p["methods"].setdefault("publicationYearHistory",[]).append(
                        {"before":p["methods"].get("publicationYears"),"after":years,"at":now()})
                    p["methods"]["publicationYears"]=years
            elif action == "/api/save":
                for key in project_transfer.FIELDS:
                    if key in a["project"]:
                        p[key] = a["project"][key]
            elif action == "/api/retrieve-fulltext":
                paper=next((row for row in p["papers"] if row["id"]==a.get("paper_id") and row.get("role")!="example"),None)
                if not paper:
                    raise ValueError("Rekaman tidak ditemukan.")
                agent=p["methods"].setdefault("agentic",{})
                prior=(agent.get("retrieval") or {}).get(paper["id"])
                if (a.get("finalize_unretrieved") is True and prior and prior.get("status")=="needs_access"
                        and prior.get("version")==library.PDF_RETRIEVAL_VERSION
                        and not any(str(page or "").strip() for page in paper.get("pages") or [])):
                    agent.setdefault("unavailable",{})[paper["id"]]=now()
                    status={**prior,"confirmed_unretrieved_at":now()}
                    parsed=raw=None
                else:
                    keys=SEARCH_KEYS.get(user["id"] if user else None,{})
                    status,parsed,raw=library.retrieve_open_pdf(paper,keys.get("OpenAlex",""))
                    status["at"]=now()
                agent.setdefault("retrieval",{})[paper["id"]]=status
                if parsed:
                    for key in ("pages","table_blocks"):
                        if key in parsed:
                            paper[key]=parsed[key]
                    uploaded_pdf=(p["id"],paper["id"],raw)
                    (agent.get("unavailable") or {}).pop(paper["id"],None)
                elif a.get("finalize_unretrieved") is True and status["status"]=="needs_access":
                    agent.setdefault("unavailable",{})[paper["id"]]=status["at"]
            elif action == "/api/import":
                if a.get("file") is not None:
                    data=base64.b64decode(a["file"],validate=True)
                    papers = library.ingest(Path(a["filename"]).name,data)
                else:
                    papers = a["papers"]
                for item in papers:
                    origin=a.get("filename") or item.get("source")
                    origins=item.setdefault("origins",[])
                    if origin and origin not in origins:
                        origins.append(origin)
                    item.setdefault("role", "evidence")
                    if a.get("role") == "example":
                        item["role"] = "example"
                merge(p,papers)
                if a.get("filename","").lower().endswith(".pdf"):
                    item=papers[0]
                    dest=next(x for x in p["papers"] if x["id"]==item["id"] or item.get("doi") and x.get("doi")==item["doi"])
                    uploaded_pdf=(p["id"],dest["id"],data)
            elif action == "/api/extract":
                paper = next((x for x in p["papers"] if x["id"] == a["paper_id"]),None)
                if not paper or paper["id"] in (intelligence.excluded_ids(p)|official):
                    raise ValueError("Pilih artikel dengan peran sumber bukti.")
                name, _ = intelligence._column(a["column"])
                if name not in p["columns"]:
                    raise ValueError("Kolom ekstraksi tidak ditemukan.")
                col = {**(p["methods"].get("matrixColumns") or {}).get(name,{}), "name":name}
                batch=p["methods"].get("matrixRun") or {}
                job=None
                if a.get("batch"):
                    if batch.get("id")!=a["batch"]:
                        raise ValueError("Antrean ekstraksi berubah. Muat ulang proyek.")
                    job=next((row for row in batch.get("jobs",[]) if row["paper_id"]==paper["id"] and row["column"]==name),None)
                    if not job:
                        raise ValueError("Sel tidak ditemukan dalam antrean ekstraksi.")
                try:
                    source = paper | {"abstract":""} if a.get("full_text") is True else paper
                    if a.get("full_text") is True and not any(source.get("pages") or []):
                        raise ValueError("Teks lengkap belum tersedia untuk ekstraksi.")
                    cell = intelligence.extract(source,col,a.get("consent") is True)
                except (ValueError,OSError) as error:
                    if job is None:
                        raise
                    job.update(status="failed",error=str(error)[:240])
                else:
                    if job is not None:
                        if cell["status"]=="needs_review":
                            job.update(status="failed",error="Jawaban AI belum memiliki format dan kutipan yang bisa diverifikasi.")
                        else:
                            job.update(status="done",error="")
                    existing=next((x for x in p["cells"] if x["paper_id"]==paper["id"] and x["column"]==name),None)
                    if existing and existing.get("manual"):
                        existing["proposal"]=cell
                    elif not existing or cell["status"]=="found" or not existing.get("quote"):
                        p["cells"]=[x for x in p["cells"] if x!=existing]+[cell]
            elif action == "/api/propose":
                live=a.get("agentic_live") is True
                if live and (not p["methods"].get("generation") or a.get("consent") is not True):
                    raise ValueError("Aktifkan Litreva Agentic dan izinkan penggunaan penyedia AI.")
                empty_selection=generation.writing_corpus(p,TEAM.decisions(p["id"],user) if TEAM.status(user)["enabled"] else None,
                                          None if live else a.get("section"),allow_empty=live)
                if a.get("section"):
                    p["outline"]=[str(a["section"])[:200]]
                if empty_selection is not None:
                    return self.send(200,intelligence.empty_screening_draft(p,empty_selection))
                for paper in p["papers"]:
                    if paper["id"] in official:
                        paper["excluded"]=True
                return self.send(200,intelligence.draft(p,a.get("consent") is True, agentic_live=live))
            elif action == "/api/export":
                if a.get("format") in ("docx","pdf"):
                    p["citation_style"]=a.get("citation_style","existing")
                excluded = intelligence.excluded_ids(p) | official
                for claim in p["claims"]:
                    if claim.get("stale") or claim.get("paper_id") in excluded:
                        claim["needs_review"] = True
                if a["format"] == "csv":
                    p["papers"] = [x for x in p["papers"] if x["id"] not in excluded]
                content,mime,filename = library.export(a["format"],p)
                return self.send(200,content,mime,filename)
            else:
                return self.send(404, {"error":"Operasi tidak ditemukan."})
            p.update(rev=rev+1,updated=now())
            with db() as c:
                ok = c.execute("UPDATE projects SET content=?,rev=? WHERE id=? AND rev=? AND id NOT IN (SELECT project FROM trashed_projects)",
                               (json.dumps(p),rev+1,p["id"],rev)).rowcount
                if ok and uploaded_pdf:
                    c.execute("INSERT OR IGNORE INTO pdfs VALUES(?,?,?)",uploaded_pdf)
            return self.send(200,p|{"access_role":"owner","official_exclusions":list(official)}) if ok else self.send(409,{"error":"Konflik revisi. Muat ulang proyek."})
        except TeamError as exc:
            self.send(exc.status, {"error":str(exc)})
        except (ValueError, KeyError, TypeError) as exc:
            self.send(422, {"error":str(exc)[:300]})
        except Exception as exc:
            print(type(exc).__name__,file=sys.stderr,flush=True)
            self.send(502, {"error":"Operasi gagal. Periksa koneksi penyedia atau format berkas, lalu coba lagi."})


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8765)
    parser.add_argument("--open",action="store_true")
    parser.add_argument("--tls-cert",type=Path)
    parser.add_argument("--tls-key",type=Path)
    args=parser.parse_args()
    if bool(args.tls_cert)!=bool(args.tls_key):
        parser.error("--tls-cert and --tls-key must be supplied together")
    tls=None
    if args.tls_cert:
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version=ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(args.tls_cert,args.tls_key)
    seed()
    server=ThreadingHTTPServer(("127.0.0.1",args.port),Handler)
    if tls:
        server.socket=tls.wrap_socket(server.socket,server_side=True)
    if args.open:
        webbrowser.open(f"{'https' if tls else 'http'}://127.0.0.1:{args.port}")
    server.serve_forever()
