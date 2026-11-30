"""Plan new research projects and build drafts from attributable evidence."""
import json
import re

import discovery
import intelligence

TYPES = {"narrative", "systematic", "scoping", "meta", "empirical"}
SEARCH_GOALS = {"evidence", "paper", "publish"}
GOALS = SEARCH_GOALS | {"plan", "prospero"}
FRAMEWORKS = {
    "PICO": {"population":"Populasi","intervention":"Intervensi","comparison":"Pembanding","outcome":"Luaran"},
    "PECO": {"population":"Populasi","exposure":"Paparan","comparison":"Pembanding","outcome":"Luaran"},
    "PEO": {"population":"Populasi","exposure":"Paparan atau pengalaman","outcome":"Luaran"},
}
PROSPERO_FIELDS = {
    "title":"Judul review", "question":"Pertanyaan review", "rationale":"Latar belakang dan alasan review",
    "health":"Relevansi luaran bagi kesehatan manusia", "eligibility":"Kriteria inklusi dan eksklusi",
    "outcomes":"Luaran utama dan tambahan", "search":"Basis data dan strategi pencarian",
    "screening":"Seleksi studi dan ekstraksi data", "bias":"Penilaian risiko bias studi",
    "reporting_bias":"Penilaian bias karena hasil yang tidak dilaporkan", "certainty":"Penilaian kepastian bukti",
    "synthesis":"Rencana sintesis", "timeline":"Jadwal dan tahap review", "protocol":"Tautan atau status protokol lengkap",
    "similar_reviews":"Tinjauan serupa dan alasan melakukan review ini",
    "team":"Tim, afiliasi, dan kontak penanggung jawab", "funding":"Pendanaan dan konflik kepentingan",
}
HEADINGS = {
    "English": ["Abstract", "Introduction", "Search methods", "Findings", "Discussion", "Limitations", "Conclusion"],
    "Indonesia": ["Abstrak", "Pendahuluan", "Metode penelusuran", "Hasil sintesis", "Pembahasan", "Keterbatasan", "Kesimpulan"],
}


def framework_data(value, fallback="PICO"):
    value = value if isinstance(value,dict) else {}
    kind = value.get("type") if isinstance(value.get("type"),str) else fallback
    kind = kind if kind in FRAMEWORKS else fallback
    return {"type":kind, **{field: value[field].strip()[:600]
            for field in FRAMEWORKS[kind] if isinstance(value.get(field),str) and value[field].strip()}}


def plan(request, suggest=True):
    prompt = str(request.get("prompt") or "").strip()
    if not 5 <= len(prompt) <= 4000:
        raise ValueError("Masukkan prompt riset 5–4.000 karakter.")
    kind, goal = request.get("kind","auto"), request.get("goal","paper")
    language = request.get("language","Indonesia")
    sources = request.get("sources", [])
    if kind not in TYPES | {"auto"} or goal not in GOALS or language not in HEADINGS:
        raise ValueError("Pilihan jenis artikel, target, atau bahasa tidak valid.")
    if not isinstance(sources,list) or any(s not in discovery.SOURCES for s in sources):
        raise ValueError("Pilih basis data yang tersedia.")
    if goal in SEARCH_GOALS and not sources and not request.get("attachment_count"):
        raise ValueError("Pilih basis data atau lampirkan referensi.")
    if kind=="auto":
        if re.search(r"meta[ -]?(analisis|analysis)",prompt,re.I):
            kind="meta"
        elif re.search(r"sco+ping review|tinjauan cakupan",prompt,re.I):
            kind="scoping"
        elif goal=="prospero" or re.search(r"systematic review|tinjauan sistematis|kajian sistematis|\bslr\b",prompt,re.I):
            kind="systematic"
        elif re.search(r"studi empiris|artikel empiris|riset primer|penelitian primer|original research|empirical study",prompt,re.I):
            kind="empirical"
        else:
            kind="narrative"
    if goal=="prospero" and kind not in {"systematic","meta"}:
        raise ValueError("Untuk metadata PROSPERO, pilih systematic review atau meta-analisis berbasis systematic review.")
    mode = request.get("ai") is True
    if goal=="publish" and (not mode or not intelligence.provider_info()["configured"]):
        raise ValueError("Hubungkan penyedia AI di Home → Pengaturan dan izinkan pengiriman materi pada Preferensi.")
    journal = str(request.get("journal") or "").strip()[:180] if goal=="publish" else ""
    fallback = "PEO" if kind=="scoping" else "PICO"
    framework = framework_data(request.get("framework") if not suggest else None,fallback)
    registration = request.get("prospero") if goal=="prospero" and not suggest else None
    first = next((line.strip() for line in prompt.splitlines() if line.strip()),prompt)
    name = re.sub(r"^(tolong\s+)?(?:buatkan|buat|susun|tulis|generate|write|draft)\s+","",first,flags=re.I).strip()
    words = re.findall(r"[^\W_]{3,}",first,flags=re.U)
    stop = {"tolong","buatkan","buat","susun","tulis","sebuah","review","artikel","literatur","literature",
            "tentang","mengenai","dengan","untuk","yang","pada","dalam","bahasa","write","draft","about","from","using","the","and"}
    query = " ".join(w for w in words if w.casefold() not in stop)[:350] or first[:350]
    outline = HEADINGS[language].copy()
    if kind=="empirical":
        outline = ["Abstract","Introduction","Methods","Results","Discussion","Conclusion"] if language=="English" else [
            "Abstrak","Pendahuluan","Metode penelitian","Hasil penelitian","Pembahasan","Kesimpulan"]
    if kind=="meta":
        outline[3] = "Results and quantitative synthesis" if language=="English" else "Hasil dan sintesis kuantitatif"
    if mode and suggest:
        output = intelligence._ask(
            "Plan a research project in the requested language. Preserve specified article type and target. "
            "Do not produce study results, citations, or a manuscript. Return JSON with name, question, search_query "
            "(short keywords for academic indices, no personal information), outline (ordered section names), "
            "and framework {type: PICO, PECO or PEO, population, intervention, exposure, comparison, outcome}. "
            "Use only framework elements explicitly supported by the prompt and leave unknown fields blank. "
            "For the PROSPERO goal, also return prospero with fields from the supplied registration_fields. "
            "Fill only information present in the prompt. Never infer team identities, funding, dates, or study stage.",
            {"prompt":prompt,"language":language,"article_type":kind,"goal":goal,"target_journal":journal,
             "registration_fields":list(PROSPERO_FIELDS) if goal=="prospero" else []})
        name = str(output.get("name") or name).strip()
        first = str(output.get("question") or first).strip()
        query = str(output.get("search_query") or query).strip()[:350]
        suggested=output.get("outline")
        if isinstance(suggested,list) and 3<=len(suggested)<=12 and all(isinstance(x,str) and 1<=len(x.strip())<=140 and "\n" not in x for x in suggested):
            outline = suggested
        framework = framework_data(output.get("framework"),fallback)
        registration = output.get("prospero") if goal=="prospero" else None
    registration = registration if isinstance(registration,dict) else {}
    return {"name":name[:160] or "Proyek riset","question":first[:600],"query":query,"outline":"\n".join(outline),
            "prompt":prompt,"kind":kind,"goal":goal,"language":language,"sources":list(dict.fromkeys(sources)),
            "ai":mode,"journal":journal,"framework":framework,
            "prospero":{field:registration[field].strip()[:2400] for field in PROSPERO_FIELDS
                        if isinstance(registration.get(field),str) and registration[field].strip()}}


def prepare(project, task, search, merge, timestamp):
    """Keep partial work even when an index or writing provider is unavailable."""
    messages = []
    kind, goal = task["kind"], task["goal"]
    project["methods"]["generation"] = {
        "prompt":task["prompt"],"kind":kind,"goal":goal,"sources":task["sources"],"warnings":messages,"journal":task["journal"],
    }
    project["methods"]["framework"] = task["framework"]
    if kind in {"systematic","scoping","meta"}:
        project["methods"]["protocols"]=[{"v":1,"at":timestamp,"text":
            "Draf protokol — tinjau sebelum screening. Pertanyaan: "+project["question"]+
            "\nTetapkan populasi, jenis studi, luaran, strategi pencarian per basis data, dan alasan eksklusi."}]
    if goal=="prospero":
        project["methods"]["prospero"] = task["prospero"] | {"title":project["name"],"question":project["question"]}
        return
    if goal not in SEARCH_GOALS:
        return
    if task["sources"]:
        try:
            result = search(task["query"],task["sources"])
        except (OSError,ValueError,RuntimeError) as error:
            messages.append("Pencarian belum selesai: "+str(error))
        else:
            for source,error in result["errors"].items():
                messages.append(f"{source}: {error}")
            project["methods"]["searches"]=[{"query":task["query"],"source":source,"date":timestamp,"count":count,"offset":0}
                                              for source,count in result["counts"].items()]
            merge(project,result["items"][:20])
    if not project["papers"]:
        messages.append("Belum ada referensi. Coba kueri lain atau impor sumber dari Pustaka.")
        return
    if kind!="narrative" and goal in {"paper","publish"}:
        messages.append({
            "systematic":"Selesaikan seleksi teks lengkap, appraisal, dan ekstraksi sebelum menyusun draf.",
            "scoping":"Selesaikan seleksi teks lengkap dan pemetaan bukti sebelum menyusun draf.",
            "meta":"Selesaikan seleksi teks lengkap, appraisal, ekstraksi, dan perhitungan efek gabungan sebelum menyusun draf.",
            "empirical":"Tambahkan data dan keluaran analisis penelitian sendiri di editor untuk menulis bagian hasil.",
        }[kind])
        return
    if kind in {"systematic","scoping","meta"}:
        messages.append("Referensi tersimpan sebagai kandidat. Konfirmasikan kriteria protokol sebelum ekstraksi.")
        return
    for paper in [x for x in project["papers"] if x.get("pages") or x.get("abstract")][:6]:
        for column in project["columns"]:
            project["cells"].append(intelligence.extract(paper,column))
    if goal not in {"paper","publish"}:
        return
    _, cells = intelligence._valid_cells(project)
    if len({cell["paper_id"] for cell in cells})<2:
        messages.append("Draf menunggu sedikitnya dua sumber dengan kutipan yang bisa diverifikasi.")
        return
    try:
        document = intelligence.draft(project,task["ai"])
    except ValueError as error:
        messages.append(str(error))
        return
    project["draft"], project["claims"] = document["text"],document["claims"]
    if document["source"]=="ai":
        project["ai_history"].append({"at":timestamp,"action":"Draf proyek dari prompt","model":intelligence.provider_info()["model"]})
    messages.append("Tinjau sumber, metode, dan panduan jurnal sebelum mengirim naskah. Konfirmasi klaim berbasis abstrak dengan teks lengkap.")


def progress(project):
    """Summary shared by the project catalogue and generation feedback."""
    excluded = intelligence.excluded_ids(project)
    papers = [x for x in project.get("papers",[]) if x.get("id") not in excluded]
    paper_ids = {x["id"] for x in papers}
    evidence_count = len({x.get("paper_id") for x in project.get("cells",[])
                          if x.get("paper_id") in paper_ids and x.get("quote") and x.get("value")
                          and x.get("status") in ("found", "ready", None)})
    methods = project.get("methods") or {}
    steps = [bool(str(project.get("question") or "").strip()), bool(papers), bool(evidence_count),
             bool((methods.get("analysis") or {}).get("themes")),bool(str(project.get("draft") or "").strip())]
    return {"steps":steps,"sources":len(papers),"with_evidence":evidence_count}


def writing_corpus(project, official_decisions, section=None):
    methods=project.get("methods") or {}
    job=methods.get("generation") or {}
    kind=job.get("kind")
    if job.get("kind")=="empirical":
        if not section or re.search(r"hasil|results|abstract|abstrak|discussion|pembahasan|conclu|kesimpulan",section,re.I):
            raise ValueError("Bagian hasil dan ringkasannya perlu ditulis dari data penelitian. Kamu bisa menulisnya langsung di editor.")
    if kind not in {"systematic","scoping","meta"}:
        return
    appraisal_ids={x.get("paper_id") for x in (methods.get("appraisals") or [])+(methods.get("aiAppraisal") or [])}
    local=methods.get("screen") or {}
    included=[]
    for paper in project["papers"]:
        ident=paper["id"]
        if official_decisions is not None:
            verdict=(official_decisions.get(ident) or {}).get("full",{}).get("vote")
        else:
            record=local.get(json.dumps([ident,"full"],separators=(",",":"),ensure_ascii=False),{})
            votes=record.get("votes") or {}
            a,b=((votes.get(reviewer) or {}).get("vote") for reviewer in ("A","B"))
            verdict=(record.get("resolution") or {}).get("vote") or (a if a==b else None)
        if verdict=="include":
            included.append(ident)
        else:
            paper["excluded"]=True
    if not included:
        raise ValueError("Konfirmasikan studi yang disertakan pada seleksi teks lengkap sebelum membuat draf.")
    if kind in {"systematic","meta"} and not set(included).issubset(appraisal_ids):
        raise ValueError("Selesaikan appraisal studi yang disertakan sebelum membuat draf.")
    if kind=="meta" and not (methods.get("meta") or {}).get("result"):
        raise ValueError("Hitung dan simpan hasil pada alat Meta-analisis sebelum membuat draf.")
