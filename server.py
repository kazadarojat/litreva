"""Litreva single-user research workspace. Bind only to the loopback interface."""
import argparse
import base64
import json
import io
import os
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
import orcid_login
import library
import detector
import discovery
import generation
import project_transfer
import research_exports
import review_tools
from team import Team, TeamError

BASE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("LITREVA_DATA", BASE / "data"))
DATA.mkdir(parents=True, exist_ok=True)
TEAM = Team(DATA)
SCOPUS_KEYS = {}


def scopus_info(user):
    return SCOPUS_KEYS.get(user["id"] if user else None,
                          (os.getenv("SCOPUS_API_KEY",""),os.getenv("SCOPUS_INST_TOKEN","")))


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
    def doi(item):
        return (item.get("doi") or "").strip().lower().removeprefix("https://doi.org/").removeprefix("doi:").strip()
    for paper in papers:
        old = next((v for v in p["papers"] if v["id"] == paper["id"] or (doi(v) and doi(v) == doi(paper))), None)
        if old:
            for key in ["abstract", "doi", "year", "authors", "pages", "references", "keywords", "journal", "citation_count",
                        "author_names","volume","issue","pagination"]:
                if not old.get(key) and paper.get(key):
                    old[key] = paper[key]
            old["origins"] = list(dict.fromkeys(old.get("origins", []) + paper.get("origins", [])))
            old.setdefault("citation_sources",{}).update(paper.get("citation_sources",{}))
        else:
            p["papers"].append(paper)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send(self, status, body, mime="application/json; charset=utf-8", filename=None, cookie=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        if mime.startswith("text/html"):
            self.send_header("Content-Security-Policy", "script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; "
                             "font-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        if filename:
            self.send_header("Content-Disposition", 'attachment; filename="litreva.' + filename.split(".")[-1] + '"')
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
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
                                  "scopus":bool(scopus_info(user)[0])})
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
            if action == "/api/generate/plan":
                return self.send(200,generation.plan(a))
            if action == "/api/generate/project":
                attachments=a.get("attachments",[])
                if not isinstance(attachments,list) or len(attachments)>6:
                    raise ValueError("Lampirkan maksimal enam dokumen.")
                task=generation.plan(a|{"attachment_count":len(attachments)}, suggest=False)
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
                generation.prepare(project,task,partial(discovery.search,scopus_credentials=scopus_info(user)),merge,now())
                insert(project,user,pdfs)
                return self.send(201,project|{"access_role":"owner"})
            if action == "/api/search":
                if "sources" in a:
                    return self.send(200,discovery.search(a["query"],a["sources"],a.get("year_from"),a.get("year_to"),
                                                         a.get("page",0),scopus_credentials=scopus_info(user)))
                return self.send(200,library.search(a["query"],a.get("offset",0),a.get("year_from"),a.get("year_to")))
            if action == "/api/explore":
                return self.send(200,discovery.explore(a.get("doi"),a.get("alex_id"),a["relation"],a.get("page",0)))
            if action == "/api/meta":
                return self.send(200,review_tools.meta(a["studies"],a["model"],a["measure"]))
            if action == "/api/chart-data":
                return self.send(200,research_exports.chart_data(a.get("text"),a.get("separator")))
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
                endpoint=str(a.get("url","")).strip().rstrip("/")
                parsed=urlsplit(endpoint)
                if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or not (parsed.scheme=="https" or parsed.scheme=="http" and parsed.hostname in ("localhost","127.0.0.1","::1")):
                    raise ValueError("Gunakan endpoint HTTPS atau HTTP localhost.")
                if not str(a.get("model","")).strip():
                    raise ValueError("Nama model wajib diisi.")
                if TEAM.status(user)["enabled"]:
                    return self.send(403,{"error":"Pada mode tim, konfigurasi penyedia melalui variabel lingkungan server."})
                os.environ.update(LITREVA_AI_URL=endpoint,LITREVA_AI_KEY=str(a.get("key","")),LITREVA_AI_MODEL=str(a["model"]).strip())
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
                return self.send(200,{"evidence":[{"title":paper["title"],**intelligence.extract(
                    paper,question,a.get("consent") is True)} for paper in selected]})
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
            if action == "/api/save":
                for key in project_transfer.FIELDS:
                    if key in a["project"]:
                        p[key] = a["project"][key]
            elif action == "/api/import":
                if a.get("file") is not None:
                    data=base64.b64decode(a["file"],validate=True)
                    papers = library.ingest(Path(a["filename"]).name,data)
                else:
                    papers = a["papers"]
                for item in papers:
                    item.setdefault("origins",[]).append(a.get("filename") or "Crossref")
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
                cell = intelligence.extract(paper,col,a.get("consent") is True)
                existing = next((x for x in p["cells"] if x["paper_id"]==paper["id"] and x["column"]==name),None)
                if existing and existing.get("manual"):
                    existing["proposal"] = cell
                else:
                    p["cells"] = [x for x in p["cells"] if x != existing] + [cell]
            elif action == "/api/propose":
                generation.writing_corpus(p,TEAM.decisions(p["id"],user) if TEAM.status(user)["enabled"] else None,a.get("section"))
                if a.get("section"):
                    p["outline"]=[str(a["section"])[:200]]
                for paper in p["papers"]:
                    if paper["id"] in official:
                        paper["excluded"]=True
                return self.send(200,intelligence.draft(p,a.get("consent") is True))
            elif action == "/api/export":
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
