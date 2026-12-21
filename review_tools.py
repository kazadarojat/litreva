"""Evidence-checked appraisal proposals and inverse-variance synthesis."""
import math
import intelligence
import meta_extra

DOMAINS = {
    "ROBINS-I": ["Perancu", "Seleksi peserta", "Klasifikasi intervensi", "Penyimpangan intervensi",
                 "Data hilang", "Pengukuran luaran", "Seleksi hasil yang dilaporkan"],
    "RoB 2": ["Randomisasi", "Penyimpangan intervensi", "Data luaran hilang",
              "Pengukuran luaran", "Seleksi hasil yang dilaporkan"],
    "JBI Potong lintang analitik": ["Kriteria inklusi", "Subjek dan konteks", "Pengukuran paparan",
        "Pengukuran kondisi", "Identifikasi perancu", "Penanganan perancu", "Pengukuran luaran", "Analisis statistik"],
    "CASP Kualitatif": ["Tujuan", "Kesesuaian metodologi", "Desain", "Rekrutmen", "Pengumpulan data",
        "Refleksivitas", "Etika", "Analisis data", "Penyajian temuan", "Kontribusi"],
    "CASP Kohort": ["Fokus", "Rekrutmen", "Pengukuran paparan", "Pengukuran luaran", "Perancu",
        "Tindak lanjut", "Hasil dan presisi", "Penerapan"],
}


def appraisal(paper, framework, outcome, consent):
    if framework not in DOMAINS:
        raise ValueError("Pilih kerangka yang tersedia.")
    if not consent:
        raise ValueError("Setujui pengiriman teks sebelum meminta bantuan AI.")
    pages = paper.get("pages") or []
    if not pages or not any(pages):
        raise ValueError("Unggah teks lengkap sebelum meminta appraisal metodologis.")
    domains = DOMAINS[framework]
    passages = []
    remaining = 75_000
    for i, text in enumerate(pages, 1):
        if remaining <= 0:
            break
        passages.append({"page":i,"text":text[:remaining]})
        remaining -= len(passages[-1]["text"])
    response = intelligence._ask(
        "Draft an Indonesian critical appraisal. Use the supplied domain names. This is a preliminary domain review, "
        "not an official instrument algorithm. Output {items:[{domain, verdict, reason, page, quote}]} with verdict "
        "concern, inconclusive or reassuring. For a judgment cite a verbatim quote and correct 1-based page. "
        "If evidence is missing use inconclusive, null page and empty quote. Assess only the requested outcome.",
        {"framework":framework,"outcome":str(outcome)[:300],"domains":domains,"passages":passages})
    items = response.get("items")
    if not isinstance(items,list):
        raise ValueError("Model tidak mengembalikan lembar penilaian yang valid.")
    output = []
    for domain in domains:
        item = next((x for x in items if isinstance(x,dict) and x.get("domain")==domain),{})
        page, quote = item.get("page"), item.get("quote")
        verified = type(page) is int and 1<=page<=len(passages) and isinstance(quote,str) and len(quote.strip())>=8 and quote in passages[page-1]["text"]
        verdict = item.get("verdict")
        output.append(dict(domain=domain, verdict=verdict if verified and verdict in ("concern","inconclusive","reassuring") else "inconclusive",
            reason=str(item.get("reason",""))[:1500] if verified else "Bukti yang dapat diverifikasi tidak ditemukan pada teks yang diperiksa.",
            page=page if verified else None, quote=quote if verified else ""))
    return {"items":output,"model":intelligence.provider_info()["model"],"pages_examined":len(passages),"pages_total":len(pages)}


def _pool(rows, model):
    fixed = [1 / r["se"]**2 for r in rows]
    sw = sum(fixed)
    center = sum(w*r["effect"] for w,r in zip(fixed,rows))/sw
    q = sum(w*(r["effect"]-center)**2 for w,r in zip(fixed,rows))
    df = len(rows)-1
    c = max(0,sw-sum(w*w for w in fixed)/sw)
    tau = max(0,(q-df)/c) if c else 0
    weights = fixed if model=="fixed" else [1/(r["se"]**2+tau) for r in rows]
    total = sum(weights)
    effect = sum(w*r["effect"] for w,r in zip(weights,rows))/total
    se = math.sqrt(1/total)
    return dict(effect=effect,se=se,lo=effect-1.95996398454*se,hi=effect+1.95996398454*se,
                q=q,df=df,i2=100*max(0,(q-df)/q) if q else 0,tau2=tau if model=="random" else 0,
                weights=[w/total for w in weights], contributions=[w*(r["effect"]-center)**2 for w,r in zip(fixed,rows)])


def meta(studies, model, measure):
    if not isinstance(studies,list) or not 2<=len(studies)<=150:
        raise ValueError("Masukkan 2–150 studi independen untuk satu luaran.")
    if model not in ("fixed","random") or measure not in ("MD","SMD","logOR","logRR","logHR","generic"):
        raise ValueError("Model atau jenis ukuran efek tidak valid.")
    rows = []
    for index,row in enumerate(studies,1):
        try:
            e, s = float(row["effect"]),float(row["se"])
        except (ValueError,TypeError,KeyError):
            raise ValueError(f"Efek dan SE pada baris {index} harus berupa angka.")
        if not math.isfinite(e) or not math.isfinite(s) or not 1e-12<=s<=1e12 or abs(e)>1e12:
            raise ValueError(f"Efek atau SE di luar batas pada baris {index}. SE harus positif.")
        rows.append(dict(label=str(row.get("label") or index)[:120],group=str(row.get("group") or "")[:120],
                         effect=e,se=s,lo=e-1.95996398454*s,hi=e+1.95996398454*s))
    summary = _pool(rows,model)
    sensitivity = [dict(label=r["label"],**_pool(rows[:i]+rows[i+1:],model)) for i,r in enumerate(rows)]
    groups = {group:_pool([r for r in rows if r["group"]==group],model)
              for group in dict.fromkeys(r["group"] for r in rows) if group}
    cumulative = [dict(label=f"{i+1}. {r['label']}",**_pool(rows[:i+1],model)) for i,r in enumerate(rows)]
    extra = meta_extra.diagnostics(rows, summary["tau2"]) if model == "random" else {"egger": meta_extra.egger(rows)}
    return dict(rows=rows,summary=summary,sensitivity=sensitivity,groups=groups,cumulative=cumulative,model=model,measure=measure,
                extra=extra)
