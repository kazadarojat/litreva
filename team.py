"""Optional local account and project authorization for the Litreva workspace."""

from contextlib import contextmanager
import hashlib
from datetime import datetime, timezone
import hmac
from http.cookies import CookieError, SimpleCookie
import json
from pathlib import Path
import re
import secrets
import sqlite3
import time


class TeamError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


class Team:
    cookie_name = "litreva_session"
    lifetime = 8 * 3600

    def __init__(self, data_path):
        self.path = Path(data_path) / "workspace.sqlite"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._db() as c:
            c.executescript("""
                CREATE TABLE IF NOT EXISTS team_users (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE,
                    salt BLOB NOT NULL, passwd BLOB NOT NULL);
                CREATE TABLE IF NOT EXISTS team_sessions (
                    digest TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES team_users, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS team_orcid (
                    issuer TEXT NOT NULL, orcid TEXT NOT NULL, uid TEXT NOT NULL REFERENCES team_users,
                    profile TEXT NOT NULL, PRIMARY KEY(issuer,orcid), UNIQUE(issuer,uid));
                CREATE TABLE IF NOT EXISTS team_profiles (
                    uid TEXT PRIMARY KEY REFERENCES team_users, profile TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS orcid_pending (
                    state TEXT PRIMARY KEY, uid TEXT, session TEXT, expected TEXT, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS trashed_projects (project TEXT PRIMARY KEY, deleted_at TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS team_roles (
                    pid TEXT NOT NULL, uid TEXT NOT NULL REFERENCES team_users, role TEXT NOT NULL,
                    PRIMARY KEY(pid,uid));
                CREATE TABLE IF NOT EXISTS team_attempts (
                    login TEXT PRIMARY KEY, count INTEGER NOT NULL, since INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS team_votes (
                    pid TEXT NOT NULL,paper TEXT NOT NULL,stage TEXT NOT NULL,
                    uid TEXT NOT NULL REFERENCES team_users, vote TEXT NOT NULL,
                    reason TEXT NOT NULL, decided INTEGER NOT NULL,
                    PRIMARY KEY(pid,paper,stage,uid));
                CREATE TABLE IF NOT EXISTS team_resolutions (
                    pid TEXT NOT NULL,paper TEXT NOT NULL,stage TEXT NOT NULL,
                    uid TEXT NOT NULL REFERENCES team_users, vote TEXT NOT NULL,
                    reason TEXT NOT NULL, decided INTEGER NOT NULL, PRIMARY KEY(pid,paper,stage));
                CREATE TABLE IF NOT EXISTS team_matrix_votes (
                    pid TEXT NOT NULL,paper TEXT NOT NULL,column_name TEXT NOT NULL,
                    uid TEXT NOT NULL REFERENCES team_users, content TEXT NOT NULL, submitted INTEGER NOT NULL,
                    PRIMARY KEY(pid,paper,column_name,uid));
            """)

    @contextmanager
    def _db(self, write=False):
        c = sqlite3.connect(self.path, timeout=15)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys=ON")
        try:
            if write:
                c.execute("BEGIN IMMEDIATE")
            yield c
            c.commit()
        except BaseException:
            c.rollback()
            raise
        finally:
            c.close()

    def _enabled(self, c):
        return bool(c.execute("SELECT 1 FROM team_users LIMIT 1").fetchone())

    def _token(self, header):
        try:
            cookie = SimpleCookie()
            cookie.load(header or "")
            value = cookie.get(self.cookie_name)
            return hashlib.sha256(value.value.encode()).hexdigest() if value else ""
        except (CookieError, UnicodeError):
            return ""

    def user(self, cookie_header):
        with self._db() as c:
            row = c.execute("""SELECT u.id,u.name,u.login FROM team_users u JOIN team_sessions s ON s.uid=u.id
                        WHERE s.digest=? AND s.expires>?""", (self._token(cookie_header), int(time.time()))).fetchone()
        return dict(row) if row else None

    def status(self, user):
        with self._db() as c:
            return {"enabled": self._enabled(c), "user": user}

    def local_profile(self, uid, update=None):
        with self._db(update is not None) as c:
            row = c.execute("SELECT profile FROM team_profiles WHERE uid=?", (uid,)).fetchone()
            current = json.loads(row[0]) if row else {}
            if update is not None:
                current.update(update)
                c.execute("INSERT INTO team_profiles VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET profile=excluded.profile",
                          (uid, json.dumps(current, ensure_ascii=False)))
            return current

    def orcid_start(self, state, user, session, expected):
        with self._db(True) as c:
            if not self._enabled(c):
                raise TeamError(409,"Aktifkan akun lokal dahulu sebelum menggunakan ORCID.")
            now=int(time.time())
            c.execute("DELETE FROM orcid_pending WHERE expires<=?",(now,))
            c.execute("INSERT INTO orcid_pending VALUES(?,?,?,?,?)",
                      (state,user["id"] if user else None,session,expected,now+600))

    def orcid_pending(self, state):
        with self._db(True) as c:
            return c.execute("DELETE FROM orcid_pending WHERE state=? AND expires>? RETURNING uid,session,expected",
                             (state,int(time.time()))).fetchone()

    def orcid_sign_in(self, issuer, ident, identity_name, profile, pending, secure):
        with self._db(True) as c:
            row=c.execute("SELECT uid FROM team_orcid WHERE issuer=? AND orcid=?",(issuer,ident)).fetchone()
            uid=pending["uid"]
            if uid:
                if not c.execute("SELECT 1 FROM team_sessions WHERE digest=? AND uid=? AND expires>?",
                                 (pending["session"],uid,int(time.time()))).fetchone():
                    raise TeamError(403,"Sesi akun berakhir. Masuk kembali sebelum menghubungkan ORCID.")
                if row and row["uid"]!=uid:
                    raise TeamError(409,"ORCID ini sudah terhubung ke akun Litreva lain.")
                previous=c.execute("SELECT orcid FROM team_orcid WHERE issuer=? AND uid=?",(issuer,uid)).fetchone()
                if previous and previous["orcid"]!=ident:
                    raise TeamError(409,"Akun ini sudah terhubung ke ORCID lain.")
            elif row:
                uid=row["uid"]
            else:
                uid=secrets.token_hex(16)
                login=("sandbox.orcid." if issuer.startswith("sandbox.") else "orcid.")+ident
                while c.execute("SELECT 1 FROM team_users WHERE login=?",(login,)).fetchone():
                    login=("orcid."+ident+"."+secrets.token_hex(6))
                c.execute("INSERT INTO team_users VALUES(?,?,?,?,?)",(uid,identity_name[:100],login,b"",b""))
            if profile is None and not row:
                profile={"name":identity_name,"orcid":ident,"unavailable":True}
            if profile is not None:
                c.execute("""INSERT INTO team_orcid VALUES(?,?,?,?)
                    ON CONFLICT(issuer,orcid) DO UPDATE SET profile=excluded.profile""",
                    (issuer,ident,uid,json.dumps(profile,ensure_ascii=False)))
            return self._session(c,uid,secure)

    def orcid_profile(self,user,issuer):
        if not user:
            return None
        with self._db() as c:
            row=c.execute("SELECT profile FROM team_orcid WHERE issuer=? AND uid=?",(issuer,user["id"])).fetchone()
            return json.loads(row["profile"]) if row else None

    def require_login(self, user):
        with self._db() as c:
            if self._enabled(c) and not user:
                raise TeamError(401, "Masuk untuk membuka ruang kerja.")

    def _role(self, c, user, pid, permission, include_trashed=False):
        if not include_trashed and c.execute("SELECT 1 FROM trashed_projects WHERE project=?",(pid,)).fetchone():
            raise TeamError(404, "Proyek ada di Sampah Proyek.")
        if not self._enabled(c):
            return "owner"
        if not user:
            raise TeamError(401, "Masuk untuk membuka ruang kerja.")
        row = c.execute("SELECT role FROM team_roles WHERE pid=? AND uid=?", (pid, user["id"])).fetchone()
        if not row:
            raise TeamError(404, "Proyek tidak ditemukan.")
        if permission == "owner" and row[0] != "owner" or permission == "write" and row[0] == "reader":
            raise TeamError(403, "Peran akun ini tidak mengizinkan tindakan tersebut.")
        return row[0]

    def require(self, user, pid, permission="read", include_trashed=False):
        if permission not in ("read", "write", "owner"):
            raise ValueError("Izin tidak dikenal.")
        with self._db() as c:
            return self._role(c, user, pid, permission, include_trashed)

    def visible(self, user, pid):
        try:
            self.require(user, pid)
            return True
        except TeamError:
            return False

    def grant_owner(self, user, pid, connection=None):
        if connection is None:
            with self._db(True) as c:
                return self.grant_owner(user, pid, c)
        if self._enabled(connection):
            if not user:
                raise TeamError(401, "Masuk dahulu untuk membuat proyek.")
            connection.execute("INSERT INTO team_roles VALUES(?,?,'owner')", (pid,user["id"]))

    def _login_name(self, a):
        value = str(a.get("login", "")).strip().lower()
        if not re.fullmatch(r"[a-z0-9._@+-]{3,120}", value):
            raise TeamError(422, "ID akun memerlukan 3–120 karakter huruf, angka, atau . _ @ + -")
        return value

    def _passwd(self, secret, salt):
        return hashlib.scrypt(secret.encode(), salt=salt, n=2**15, r=8, p=1, dklen=64, maxmem=128*1024*1024)

    def _session(self, c, uid, secure):
        token = secrets.token_urlsafe(32)
        digest = hashlib.sha256(token.encode()).hexdigest()
        c.execute("DELETE FROM team_sessions WHERE expires<=?", (int(time.time()),))
        c.execute("INSERT INTO team_sessions VALUES(?,?,?)", (digest, uid, int(time.time()) + self.lifetime))
        return f"{self.cookie_name}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={self.lifetime}" + ("; Secure" if secure else "")

    def _auth(self, action, a, secure):
        login = self._login_name(a)
        password = a.get("password")
        if not isinstance(password,str) or len(password) > 256:
            raise TeamError(422, "Kata sandi tidak valid.")
        with self._db(True) as c:
            enabled = self._enabled(c)
            if action == "enable" and enabled:
                raise TeamError(409, "Mode akun sudah aktif.")
            if action != "enable" and not enabled:
                raise TeamError(409, "Aktifkan mode akun terlebih dahulu.")
            if action in ("enable","register"):
                if not password:
                    raise TeamError(422, "Isi kata sandi.")
                name = str(a.get("name","")).strip()
                if not 1 <= len(name) <= 100:
                    raise TeamError(422, "Nama diperlukan, maksimal 100 karakter.")
                if action=="enable" and a.get("confirm") is not True:
                    raise TeamError(422, "Setujui penguncian ruang kerja terlebih dahulu.")
                uid, salt = secrets.token_hex(16), secrets.token_bytes(16)
                try:
                    c.execute("INSERT INTO team_users VALUES(?,?,?,?,?)", (uid,name,login,salt,self._passwd(password,salt)))
                except sqlite3.IntegrityError as error:
                    raise TeamError(409,"ID akun sudah digunakan.") from error
                if action=="enable":
                    c.execute("INSERT INTO team_roles(pid,uid,role) SELECT id,?,'owner' FROM projects", (uid,))
            else:
                ts=int(time.time())
                c.execute("DELETE FROM team_attempts WHERE since < ?", (ts-600,))
                attempts=c.execute("SELECT count FROM team_attempts WHERE login=?", (login,)).fetchone()
                if attempts and attempts[0]>=8:
                    raise TeamError(429,"Terlalu banyak percobaan. Coba lagi dalam 10 menit.")
                row=c.execute("SELECT id,passwd,salt FROM team_users WHERE login=?", (login,)).fetchone()
                calculated=self._passwd(password, row["salt"] if row else bytes(16))
                if not row or not hmac.compare_digest(row["passwd"],calculated):
                    c.execute("""INSERT INTO team_attempts VALUES(?,1,?) ON CONFLICT(login)
                                DO UPDATE SET count=team_attempts.count+1""", (login,ts))
                    c.commit()
                    raise TeamError(401,"ID akun atau kata sandi salah.")
                uid=row["id"]
                c.execute("DELETE FROM team_attempts WHERE login=?", (login,))
            cookie=self._session(c,uid,secure)
            account=c.execute("SELECT id,login,name FROM team_users WHERE id=?",(uid,)).fetchone()
            return {"enabled":True,"user":dict(account)},cookie

    def _members(self,c,pid):
        return [dict(r) for r in c.execute("""SELECT u.name,u.login,r.role FROM team_users u
                    JOIN team_roles r ON r.uid=u.id WHERE pid=? ORDER BY r.role,u.name""",(pid,))]

    def _ballot(self,c,pid,paper,stage,user):
        args=(pid,paper,stage)
        votes=[dict(r) for r in c.execute("""SELECT v.uid,u.name,v.vote,v.reason,v.decided FROM team_votes v
                    JOIN team_users u ON u.id=v.uid WHERE pid=? AND paper=? AND stage=? ORDER BY decided,v.uid""",args)]
        resolution=c.execute("""SELECT u.name,r.vote,r.reason,r.decided FROM team_resolutions r
                    JOIN team_users u ON u.id=r.uid WHERE pid=? AND paper=? AND stage=?""",args).fetchone()
        final=resolution["vote"] if resolution else "pending"
        if not resolution and len(votes)==2:
            final=votes[0]["vote"] if votes[0]["vote"]==votes[1]["vote"] else "conflict"
        return {"stage":stage,"paper":paper,"count":len(votes),"final":final,
                "votes":votes if len(votes)>=2 else [v for v in votes if v["uid"]==user["id"]],
                "mine":any(v["uid"]==user["id"] for v in votes),"resolution":dict(resolution) if resolution else None}

    def _screen(self,c,action,pid,project,a,user,role):
        paper, stage=a.get("paper"),a.get("stage")
        duplicates=(project.get("methods") or {}).get("duplicateRecords") or {}
        if not isinstance(paper,str) or paper in duplicates or not any(x.get("id")==paper and x.get("role")!="example" for x in project["papers"]):
            raise TeamError(404,"Artikel sumber bukti tidak ditemukan.")
        if stage not in ("abstract","full"):
            raise TeamError(422,"Tahap screening tidak valid.")
        result=self._ballot(c,pid,paper,stage,user)
        if action=="ballot":
            return {**result,"role":role}
        vote=a.get("vote")
        reason=str(a.get("reason","")).strip()[:2500]
        if vote not in (("include","exclude","unavailable") if stage=="full" else ("include","exclude")):
            raise TeamError(422,"Keputusan tidak valid.")
        if stage=="full" and self._ballot(c,pid,paper,"abstract",user)["final"]!="include":
            raise TeamError(409,"Selesaikan inklusi tahap judul dan abstrak terlebih dahulu.")
        if (vote in ("exclude","unavailable") or action=="resolve") and not reason:
            raise TeamError(422,"Masukkan alasan keputusan.")
        if action=="vote":
            if result["mine"] or result["count"]>=2:
                raise TeamError(409,"Keputusan sudah final atau kedua penilai telah memilih.")
            c.execute("INSERT INTO team_votes VALUES(?,?,?,?,?,?,?)",(pid,paper,stage,user["id"],vote,reason,int(time.time())))
        else:
            if result["final"]!="conflict":
                raise TeamError(409,"Tidak ada konflik terbuka.")
            c.execute("INSERT INTO team_resolutions VALUES(?,?,?,?,?,?,?)",(pid,paper,stage,user["id"],vote,reason,int(time.time())))
        return {**self._ballot(c,pid,paper,stage,user),"role":role}

    def excluded(self, project_id):
        with self._db() as c:
            return {row[0] for row in c.execute("""SELECT paper FROM team_resolutions WHERE pid=?
                AND vote IN ('exclude','unavailable') UNION SELECT paper FROM team_votes WHERE pid=?
                GROUP BY paper,stage HAVING COUNT(*)=2 AND MIN(vote)=MAX(vote) AND MIN(vote) IN ('exclude','unavailable')""",
                (project_id,project_id))}

    def decisions(self, project_id, user):
        with self._db() as c:
            self._role(c,user,project_id,"read")
            keys = c.execute("SELECT DISTINCT paper,stage FROM team_votes WHERE pid=?",(project_id,))
            result = {}
            for paper, stage in keys:
                if user:
                    ballot = self._ballot(c, project_id, paper, stage, user)
                    if ballot["final"] in ("pending","conflict"):
                        result.setdefault(paper,{})[stage] = {"status":ballot["final"],"count":ballot["count"]}
                    else:
                        resolution = ballot["resolution"]
                        result.setdefault(paper,{})[stage] = {
                            "vote":ballot["final"],
                            "reason":resolution["reason"] if resolution else " / ".join(dict.fromkeys(v["reason"] for v in ballot["votes"] if v["reason"]))
                        }
            return result

    def _matrix(self,c,action,pid,project,a,user,role):
        import intelligence
        paper_id,column=a.get("paper"),a.get("column")
        paper=next((item for item in project["papers"] if item["id"]==paper_id),None)
        if not paper or column not in project["columns"]:
            raise TeamError(404,"Sel ekstraksi tidak ditemukan.")
        if paper_id in intelligence.excluded_ids(project)|self.excluded(pid):
            raise TeamError(422,"Pilih artikel yang masih termasuk sumber bukti.")
        key=(pid,paper_id,column)
        def entries():
            return [{**json.loads(row["content"]),"reviewer":row["uid"],"reviewer_name":row["name"]}
                    for row in c.execute("""SELECT v.uid,v.content,u.name FROM team_matrix_votes v
                        JOIN team_users u ON u.id=v.uid JOIN team_roles r ON r.uid=v.uid AND r.pid=v.pid
                        WHERE v.pid=? AND v.paper=? AND v.column_name=? AND r.role IN ('owner','reviewer')
                        ORDER BY v.submitted,v.uid""",key)]
        def matches(page,quote):
            return any(page==source_page and quote in text
                       for source_page,text in intelligence._pages(paper,include_tables=True))
        votes=entries()
        if action=="matrix-vote":
            if any(vote["reviewer"]==user["id"] for vote in votes) or len(votes)>=2:
                raise TeamError(409,"Sel ini sudah memiliki dua penilaian atau keputusanmu sudah terkirim.")
            value, quote=(str(a.get(field) or "").strip() for field in ("value","quote"))
            page=a.get("page")
            if page is not None and (type(page) is not int or page<1):
                raise TeamError(422,"Nomor halaman tidak valid.")
            if not value or len(value)>1200 or not quote or len(quote)>2600 or not matches(page,quote):
                raise TeamError(422,"Masukkan nilai dan kutipan persis dari sumber pada halaman yang dipilih.")
            c.execute("INSERT INTO team_matrix_votes VALUES(?,?,?,?,?,?)",
                      (*key,user["id"],json.dumps({"value":value,"quote":quote,"page":page},ensure_ascii=False),time.time_ns()))
            votes=entries()
        if action=="matrix-resolve":
            winner=next((vote for vote in votes if vote["reviewer"]==a.get("reviewer")),None)
            reason=str(a.get("reason") or "").strip()
            if len(votes)!=2 or not winner or not 1<=len(reason)<=1200:
                raise TeamError(422,"Perlu dua penilaian dan alasan untuk menyimpan hasil rekonsiliasi.")
            if project["rev"]!=a.get("rev"):
                raise TeamError(409,"Revisi proyek berubah. Muat ulang proyek.")
            if not matches(winner["page"],winner["quote"]):
                raise TeamError(422,"Kutipan tidak lagi ditemukan pada versi sumber saat ini.")
            project["cells"]=[item for item in project["cells"] if (item["paper_id"],item["column"])!=(paper_id,column)]
            project["cells"].append({"paper_id":paper_id,"column":column,"value":winner["value"],"quote":winner["quote"],
                "page":winner["page"],"manual":True,"status":"found","review":{"reason":reason,"votes":votes,"chosen":winner["reviewer"]}})
            for claim in project["claims"]:
                if claim.get("paper_id")==paper_id:
                    claim["stale"]=True
            project.update(rev=project["rev"]+1,updated=datetime.now(timezone.utc).isoformat())
            c.execute("UPDATE projects SET rev=?,content=? WHERE id=?",
                      (project["rev"],json.dumps(project,ensure_ascii=False),pid))
        mine=any(vote["reviewer"]==user["id"] for vote in votes)
        return {"role":role,"count":len(votes),"mine":mine,
                "votes":votes if len(votes)==2 else [vote for vote in votes if vote["reviewer"]==user["id"]]}

    def dispatch(self,action,payload,cookie_header,secure=False):
        action=action.rsplit("/",1)[-1]
        if action in ("enable","register","login"):
            return self._auth(action,payload,secure)
        user=self.user(cookie_header)
        if action=="status":
            return self.status(user),None
        if action=="logout":
            with self._db(True) as c:
                c.execute("DELETE FROM team_sessions WHERE digest=?",(self._token(cookie_header),))
            return {"ok":True},f"{self.cookie_name}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" + ("; Secure" if secure else "")
        if action not in ("member","members","screening-progress","ballot","vote","resolve","matrix-ballot","matrix-vote","matrix-resolve"):
            raise TeamError(404,"Operasi tim tidak dikenal.")
        if not user:
            raise TeamError(401,"Aktifkan mode akun lalu masuk.")
        pid=payload.get("id")
        with self._db(action in ("member","vote","resolve","matrix-vote","matrix-resolve")) as c:
            level="owner" if action in ("member","resolve","matrix-resolve") else "write" if action in ("vote","matrix-vote") else "read"
            role=self._role(c,user,pid,level)
            project=c.execute("SELECT content FROM projects WHERE id=?",(pid,)).fetchone()
            if not project:
                raise TeamError(404,"Proyek tidak ditemukan.")
            if action=="member":
                login=self._login_name(payload)
                new_role=payload.get("role")
                if new_role not in ("reviewer","reader","remove"):
                    raise TeamError(422,"Peran anggota tidak valid.")
                account=c.execute("SELECT id FROM team_users WHERE login=?",(login,)).fetchone()
                if not account:
                    raise TeamError(404,"Akun belum terdaftar pada perangkat ini.")
                old=c.execute("SELECT role FROM team_roles WHERE pid=? AND uid=?",(pid,account[0])).fetchone()
                if old and old[0]=="owner":
                    raise TeamError(409,"Akun pemilik harus tetap menjadi anggota proyek.")
                if new_role=="remove":
                    c.execute("DELETE FROM team_roles WHERE pid=? AND uid=?",(pid,account[0]))
                else:
                    c.execute("""INSERT INTO team_roles VALUES(?,?,?) ON CONFLICT(pid,uid)
                        DO UPDATE SET role=excluded.role""",(pid,account[0],new_role))
            if action in ("members","member"):
                return {"role":role,"members":self._members(c,pid)},None
            if action=="screening-progress":
                mine = {"abstract":[], "full":[]}
                for row in c.execute("SELECT stage,paper FROM team_votes WHERE pid=? AND uid=?",
                                     (pid,user["id"])):
                    mine[row["stage"]].append(row["paper"])
                return {"mine":mine},None
            if action.startswith("matrix-"):
                return self._matrix(c,action,pid,json.loads(project[0]),payload,user,role),None
            return self._screen(c,action,pid,json.loads(project[0]),payload,user,role),None
