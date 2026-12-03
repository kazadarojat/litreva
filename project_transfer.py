"""Portable project snapshots with no account settings or permissions."""
import base64
import json
import re
from generation import FRAMEWORKS, PROSPERO_FIELDS

FIELDS = ("name","question","outline","language","papers","columns","cells","draft","claims","methods","history","ai_history")
MAX_BYTES = 96 * 1024 * 1024
MARKER = "<!-- LITREVA-PROJECT v1 -->"
SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")


def export(project, pdfs, fmt):
    snapshot = {key:project[key] for key in FIELDS if key in project}
    envelope = {"format":"litreva-project","version":1,"project":snapshot,
                "pdfs":{ident:base64.b64encode(data).decode("ascii") for ident,data in pdfs}}
    payload = json.dumps(envelope, ensure_ascii=False, indent=2, allow_nan=False)
    if fmt == "md":
        question = project.get("question") or ""
        draft = project.get("draft") or ""
        outline = project.get("outline") or ""
        if isinstance(outline,list):
            outline = "\n".join(outline)
        methods = project.get("methods") or {}
        framework = methods.get("framework") or {}
        framework_type = framework.get("type")
        framework_text = "\n".join(f"- **{label}** {framework[key]}" for key,label in FRAMEWORKS.get(framework_type,{}).items()
                                   if framework.get(key))
        registration = methods.get("prospero") or {}
        registration_text = "\n\n".join(f"### {label}\n\n{registration[key]}" for key,label in PROSPERO_FIELDS.items()
                                        if registration.get(key))
        references = "\n".join(f"- {paper['title']}" + (f" — DOI: {paper['doi']}" if paper.get("doi") else "")
                               for paper in project.get("papers",[]))
        parts = ["# "+project["name"],
                 "## Pertanyaan riset\n\n"+question if question else "",
                 "## Kerangka\n\n"+outline if outline else "",
                 f"## Kerangka {framework_type}\n\n{framework_text}" if framework_type in FRAMEWORKS else "",
                 "## Metadata PROSPERO\n\n"+registration_text if registration_text else "",
                 "## Manuskrip\n\n"+draft if draft else "",
                 "## Pustaka\n\n"+references if references else "",
                 MARKER+"\n\n<details>\n<summary>Data proyek untuk impor ulang</summary>\n\n```json\n"+payload+"\n```\n\n</details>"]
        payload = "\n\n".join(part for part in parts if part)
    elif fmt != "json":
        raise ValueError("Pilih format JSON atau Markdown.")
    data = (payload+"\n").encode("utf-8")
    if len(data) > MAX_BYTES:
        raise ValueError("Cadangan proyek melebihi 96 MB.")
    return data, "text/markdown; charset=utf-8" if fmt=="md" else "application/json; charset=utf-8"


def _snapshot(value, new_project):
    if not isinstance(value,dict) or not isinstance(value.get("name"),str):
        raise ValueError("Data proyek harus memuat nama proyek.")
    project = new_project(value["name"])
    expected = {key:type(project[key]) for key in FIELDS}
    for key in FIELDS:
        if key not in value:
            continue
        allowed = (str,list) if key=="outline" else (expected[key],)
        if not isinstance(value[key],allowed):
            raise ValueError(f"Tipe data “{key}” pada proyek tidak valid.")
        if key!="name":
            project[key]=value[key]
    if isinstance(project["outline"],list) and any(not isinstance(item,str) for item in project["outline"]):
        raise ValueError("Kerangka harus berisi teks.")
    aliases={"id":"Indonesia","id-id":"Indonesia","en":"English","en-us":"English","en-gb":"English"}
    project["language"]=aliases.get(project["language"].strip().lower(),project["language"])
    if project["language"] not in ("Indonesia","English"):
        raise ValueError("Bahasa proyek harus Indonesia atau English.")
    if any(not isinstance(column,str) for column in project["columns"]):
        raise ValueError("Kolom matriks harus berisi teks.")
    ids = set()
    for paper in project["papers"]:
        if (not isinstance(paper,dict) or not isinstance(paper.get("id"),str) or not SAFE_ID.fullmatch(paper["id"])
                or not isinstance(paper.get("title"),str) or paper["id"] in ids):
            raise ValueError("Setiap referensi perlu judul dan ID unik yang valid.")
        pages=paper.get("pages",[])
        if not isinstance(pages,list) or any(not isinstance(page,str) for page in pages):
            raise ValueError("Halaman referensi harus berisi teks.")
        ids.add(paper["id"])
    for key in ("cells","claims","history","ai_history"):
        if any(not isinstance(row,dict) for row in project[key]):
            raise ValueError(f"Isi “{key}” pada proyek tidak valid.")
    return project,ids


def read(content, fmt, filename, new_project):
    try:
        text=content.decode("utf-8-sig").strip()
    except UnicodeDecodeError as exc:
        raise ValueError("Simpan berkas proyek sebagai UTF-8.") from exc
    if not text:
        raise ValueError("Berkas proyek kosong.")
    if fmt=="md":
        if MARKER not in text:
            title=re.match(r"#\s+([^\n]+)(?:\n|$)",text)
            project=new_project(title.group(1).strip() if title else filename or "Proyek Markdown")
            project["draft"]=text[title.end():].strip() if title else text
            return project,[]
        block=text.rpartition(MARKER)[2]
        embedded=re.fullmatch(r"\s*<details>\s*<summary>[^<]*</summary>\s*```json\s*([\s\S]+?)\s*```\s*</details>\s*",block)
        if not embedded:
            raise ValueError("Bagian data proyek pada Markdown rusak.")
        text=embedded.group(1)
    elif fmt!="json":
        raise ValueError("Pilih berkas .json atau .md.")
    try:
        value=json.loads(text)
        json.dumps(value,allow_nan=False)
    except (ValueError,RecursionError) as exc:
        raise ValueError("Data JSON proyek tidak valid.") from exc
    if not isinstance(value,dict):
        raise ValueError("Berkas bukan data proyek Litreva.")
    if value.get("format")=="litreva-project":
        if value.get("version")!=1:
            raise ValueError("Versi cadangan proyek belum didukung.")
        project,ids=_snapshot(value.get("project"),new_project)
        originals=value.get("pdfs",{})
        if not isinstance(originals,dict) or not originals.keys()<=ids:
            raise ValueError("PDF cadangan harus merujuk ke referensi proyek.")
        pdfs=[]
        for ident,encoded in originals.items():
            try:
                content=base64.b64decode(encoded,validate=True)
            except (ValueError,TypeError) as exc:
                raise ValueError("Data PDF pada cadangan rusak.") from exc
            if b"%PDF-" not in content[:1024]:
                raise ValueError("Lampiran cadangan bukan berkas PDF.")
            pdfs.append((ident,content))
        return project,pdfs
    if fmt=="md":
        raise ValueError("Data pada Markdown bukan cadangan proyek Litreva.")
    project,_=_snapshot(value,new_project)
    return project,[]
