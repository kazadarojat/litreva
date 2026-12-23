"""Deterministic manuscript material: study tables, reviewer agreement, readiness checks
and the submission package. Nothing here calls an AI provider or invents content."""
import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timezone

import generation
import integrity
import intelligence
import review_metrics

DECISION_STAGES = ("abstract", "full")
GRADE_DOMAINS = (("risk", "Risiko bias", "Risk of bias"), ("inconsistency", "Inkonsistensi", "Inconsistency"),
                 ("indirectness", "Ketidaklangsungan", "Indirectness"), ("imprecision", "Ketidaktepatan", "Imprecision"),
                 ("publication", "Bias publikasi", "Publication bias"))
GRADE_LEVELS = ("very_low", "low", "moderate", "high")
GRADE_NAMES = {"very_low": ("Sangat rendah", "Very low"), "low": ("Rendah", "Low"),
               "moderate": ("Sedang", "Moderate"), "high": ("Tinggi", "High")}
PLACEHOLDERS = ("Evidence needed.", "Perlu bukti tambahan.", "[TO BE COMPLETED", "[ISI ", "TODO")


def english(project):
    return str(project.get("language") or "").strip().lower() in {"en", "en-us", "en-gb", "english", "inggris", "bahasa inggris"}


def without(project, ids):
    """A view of the project in which these papers count as excluded. The original is not changed."""
    if not ids:
        return project
    return {**project, "papers": [{**p, "excluded": True} if p["id"] in ids else p for p in project.get("papers") or []]}


def included_papers(project):
    """Studies in the review: screening decisions when recorded, otherwise studies with evidence."""
    methods = project.get("methods") or {}
    excluded = intelligence.excluded_ids(project)
    duplicates = methods.get("duplicateRecords") or {}
    papers = [p for p in project.get("papers") or [] if p.get("role") != "example" and not p.get("excluded")
              and p["id"] not in excluded and p["id"] not in duplicates]
    decided = [p for p in papers if generation.screening_vote(methods, p, "full")[0] == "include"]
    screened = methods.get("screen") or (methods.get("agentic") or {}).get("screening")
    if decided or screened:
        return decided
    cited = {c["paper_id"] for c in intelligence._valid_cells(project)[1]}
    return [p for p in papers if p["id"] in cited]


def label(paper):
    names = str(paper.get("authors") or "").split(";")[0].strip()
    name = names.split(",")[0].strip() if "," in names else (names.split()[-1] if names else "")
    return f"{name or str(paper.get('title') or '—')[:40]} ({paper.get('year') or 'n.d.'})"


def appraisals(project, ident):
    methods = project.get("methods") or {}
    return [row for row in (methods.get("appraisals") or []) + (methods.get("aiAppraisal") or [])
            if isinstance(row, dict) and row.get("paper_id") == ident]


def tables(project):
    """Characteristics, risk of bias and summary of findings, as (title, header, rows, note)."""
    en, result = english(project), []
    methods = project.get("methods") or {}
    studies = included_papers(project)
    cells = {(c.get("paper_id"), c.get("column")): c for c in project.get("cells") or []
             if c.get("status") not in ("not_found", "needs_review", "source_unavailable", "excluded")}
    columns = [c for c in project.get("columns") or [] if any((p["id"], c) in cells for p in studies)]
    for start in range(0, len(columns), 4):
        chosen = columns[start:start + 4]
        rows = [[label(p)] + [str(cells.get((p["id"], c), {}).get("value") or "—")[:300] for c in chosen] for p in studies]
        result.append(("Characteristics of included studies" if en else "Karakteristik studi yang disertakan",
                       ["Study" if en else "Studi"] + chosen, rows,
                       "Extracted values; verify against the source." if en else "Nilai hasil ekstraksi; verifikasi dengan sumber."))
    domains, judged = [], {}
    for paper in studies:
        for entry in appraisals(project, paper["id"]):
            items = entry.get("items") or ([entry] if entry.get("domain") else [])
            for item in items:
                domain = str(item.get("domain") or "")
                verdict = item.get("verdict") or item.get("decision")
                if domain and verdict:
                    domains.append(domain) if domain not in domains else None
                    judged.setdefault(paper["id"], {})[domain] = str(verdict)[:40]
    for start in range(0, len(domains), 5):
        chosen = domains[start:start + 5]
        rows = [[label(p)] + [judged.get(p["id"], {}).get(d, "—") for d in chosen] for p in studies if p["id"] in judged]
        note = "Domain-level judgements." if en else "Penilaian per domain."
        if any(row.get("source") == "agent_override" for row in methods.get("aiAppraisal") or []):
            note += (" Preliminary AI-assisted judgements; the authors must confirm them." if en
                     else " Penilaian awal berbantuan AI; penulis wajib mengonfirmasi.")
        if methods.get("manuscript", {}).get("includeAppraisal") and methods.get("appraisals"):
            break
        result.append(("Risk of bias" if en else "Risiko bias", ["Study" if en else "Studi"] + chosen, rows, note))
    meta = methods.get("meta") or {}
    summary = (meta.get("result") or {}).get("summary")
    if summary:
        rows = [[str(meta.get("outcome") or "—"), str(len(meta["result"].get("rows") or [])),
                 f"{meta['result'].get('measure', '')} {summary['effect']:.3g} ({summary['lo']:.3g} to {summary['hi']:.3g})",
                 f"{summary.get('i2', 0):.0f}%", certainty(project)[1]]]
        result.append(("Summary of findings" if en else "Ringkasan temuan",
                       ["Outcome", "Studies", "Pooled estimate (95% CI)", "I²", "Certainty (GRADE)"] if en else
                       ["Luaran", "Studi", "Estimasi gabungan (IK 95%)", "I²", "Kepastian (GRADE)"], rows,
                       "Certainty is the author's GRADE judgement." if en else "Kepastian adalah penilaian GRADE penulis."))
    return result


def certainty(project):
    """The author's GRADE rating: (level or None, label). Never rated automatically."""
    grade = ((project.get("methods") or {}).get("grade")) or {}
    index = 0 if english(project) else 1
    if grade.get("start") not in ("high", "low"):
        return None, ("Not rated" if english(project) else "Belum dinilai")
    level = 3 if grade["start"] == "high" else 1
    for key, _, _ in GRADE_DOMAINS:
        step = (grade.get("downgrade") or {}).get(key)
        level -= step if step in (1, 2) else 0
    name = GRADE_LEVELS[max(0, level)]
    return name, GRADE_NAMES[name][1 - index]


def agreement(project):
    """Cohen's kappa with CI, PABAK and interpretation for each screening stage."""
    screen = (project.get("methods") or {}).get("screen") or {}
    result = {}
    for stage in DECISION_STAGES:
        pairs = []
        for key, record in screen.items():
            try:
                _, saved = json.loads(key)
            except (ValueError, TypeError):
                continue
            votes = (record or {}).get("votes") or {}
            first, second = ((votes.get(r) or {}).get("vote") for r in ("A", "B"))
            if saved == stage and first and second:
                pairs.append((first, second))
        if not pairs:
            continue
        stats = review_metrics.cohen_kappa(pairs, ["include", "exclude", "unavailable"])
        result[stage] = {
            "records": stats["n"], "agreement": stats["agreement"], "kappa": stats["kappa"],
            "expected": stats["expected"], "se": stats["se"], "ci_low": stats["ci_low"],
            "ci_high": stats["ci_high"], "pabak": stats["pabak"],
            "interpretation": stats["interpretation"], "table": stats["table"],
        }
    return result


def section_words(draft):
    names = {"abstract": "abstract", "abstrak": "abstract", "introduction": "introduction", "pendahuluan": "introduction",
             "methods": "methods", "metode": "methods", "results": "results", "hasil": "results",
             "discussion": "discussion", "pembahasan": "discussion", "conclusion": "conclusion", "kesimpulan": "conclusion",
             "references": "references", "daftar pustaka": "references"}
    counts, current = {}, None
    for line in str(draft or "").splitlines():
        key = names.get(line.strip().lstrip("#").strip().casefold())
        if key:
            current = key
            counts.setdefault(key, 0)
        elif current:
            counts[current] += len(line.split())
    return counts


def readiness(project):
    """Checks a submission would fail on. Returns [{level: block|warn|ok, area, message}]."""
    methods = project.get("methods") or {}
    draft = str(project.get("draft") or "")
    front = methods.get("manuscript") or {}
    profile = front.get("journalProfile") or {}
    kind = (methods.get("generation") or {}).get("kind", "narrative")
    checks = []

    def add(level, area, message):
        checks.append({"level": level, "area": area, "message": message})

    if not draft.strip():
        add("block", "Naskah", "Belum ada naskah.")
        return checks
    counts = section_words(draft)
    missing = [name for name in ("abstract", "introduction", "methods", "results", "discussion", "conclusion")
               if name not in counts]
    if missing:
        add("warn", "Struktur", "Bagian belum ditemukan: " + ", ".join(missing) + ".")
    body = sum(v for k, v in counts.items() if k not in ("references", "abstract"))
    if profile.get("wordLimit") and body > profile["wordLimit"]:
        add("block", "Jurnal", f"Teks utama {body} kata, batas jurnal {profile['wordLimit']}.")
    if profile.get("abstractLimit") and counts.get("abstract", 0) > profile["abstractLimit"]:
        add("block", "Jurnal", f"Abstrak {counts['abstract']} kata, batas jurnal {profile['abstractLimit']}.")
    if kind in ("systematic", "meta") and body < 3000:
        add("warn", "Panjang", f"Teks utama {body} kata. Review sistematis biasanya jauh lebih panjang.")
    if any(mark in draft for mark in PLACEHOLDERS):
        add("block", "Naskah", "Masih ada penanda bagian kosong di naskah.")

    text, _, listed = draft.rpartition("\nReferences\n") if "\nReferences\n" in draft else draft.rpartition("\nDaftar pustaka\n")
    if not text:
        text, listed = draft, ""
    cited = {int(n) for group in re.findall(r"\[(\d+(?:\s*,\s*\d+)*)\]", text) for n in group.split(",")}
    numbers = {int(n) for n in re.findall(r"(?m)^\[(\d+)\]", listed)}
    if listed and cited - numbers:
        add("block", "Sitasi", "Nomor sitasi tanpa entri daftar pustaka: " + ", ".join(map(str, sorted(cited - numbers))) + ".")
    if listed and numbers - cited:
        add("warn", "Sitasi", "Entri daftar pustaka tidak disitasi: " + ", ".join(map(str, sorted(numbers - cited))) + ".")
    if profile.get("referenceLimit") and len(numbers) > profile["referenceLimit"]:
        add("block", "Jurnal", f"{len(numbers)} referensi, batas jurnal {profile['referenceLimit']}.")

    sentences = {}
    for claim in project.get("claims") or []:
        if claim.get("text") and claim["text"] in draft:
            sentences[claim["text"]] = (claim.get("support") or {}).get("verdict")
            if claim.get("stale"):
                add("block", "Klaim", "Bukti berubah: " + claim["text"][:160])
    verdicts = list(sentences.values())
    if verdicts.count("unsupported"):
        add("block", "Klaim", f"{verdicts.count('unsupported')} kalimat dinilai tidak didukung kutipannya.")
    if verdicts.count("partial"):
        add("warn", "Klaim", f"{verdicts.count('partial')} kalimat hanya didukung sebagian.")
    if verdicts.count(None):
        add("warn", "Klaim", f"{verdicts.count(None)} kalimat bersitasi belum diperiksa dukungannya.")

    studies = included_papers(project)
    integrity_state = integrity.summary(project)
    evidence_papers = [paper for paper in project.get("papers") or [] if paper.get("role") != "example"]
    study_ids = {paper["id"] for paper in studies}
    cited_ids = {claim.get("paper_id") for claim in project.get("claims") or []
                 if claim.get("text") and claim["text"] in draft and claim.get("paper_id")}
    serious_all, serious_relevant, notices_relevant = [], [], []
    for paper in evidence_papers:
        flags = integrity.flags_for(project, paper)
        if not flags:
            continue
        kinds = sorted({flag.get("kind") for flag in flags if flag.get("kind") in integrity.KINDS})
        if not kinds:
            continue
        relevant = not study_ids or paper["id"] in study_ids or paper["id"] in cited_ids
        if set(kinds) & set(integrity.SERIOUS_KINDS):
            serious_all.append((paper, kinds))
            if relevant:
                serious_relevant.append((paper, kinds))
        elif relevant:
            notices_relevant.append((paper, kinds))
    if serious_relevant:
        names = "; ".join(f"{label(paper)} [{'/'.join(kinds)}]" for paper, kinds in serious_relevant[:5])
        add("block", "Integritas referensi",
            f"{len(serious_relevant)} referensi yang disertakan atau disitasi ditandai retraksi/penarikan/expression of concern: "
            + names + ("." if len(serious_relevant) <= 5 else f"; dan {len(serious_relevant) - 5} lainnya."))
    elif serious_all:
        add("warn", "Integritas referensi",
            f"{len(serious_all)} referensi di pustaka ditandai retraksi/penarikan/expression of concern; pastikan tidak dipakai sebagai bukti.")
    if notices_relevant:
        names = "; ".join(f"{label(paper)} [{'/'.join(kinds)}]" for paper, kinds in notices_relevant[:5])
        add("warn", "Integritas referensi",
            f"{len(notices_relevant)} referensi yang dipakai memiliki koreksi atau keberatan: " + names + ".")
    if integrity_state["with_doi"] and integrity_state["unchecked"]:
        add("warn", "Integritas referensi",
            f"{integrity_state['unchecked']} referensi berDOI belum diperiksa status retraksinya. Jalankan pemeriksaan integritas.")
    if kind in ("systematic", "scoping", "meta"):
        overlap = methods.get("overlapCheck")
        if not isinstance(overlap, dict):
            add("warn", "Kebaruan", "Pemeriksaan tumpang tindih dengan review yang sudah terbit belum dijalankan.")
        elif (overlap.get("counts") or {}).get("high"):
            top = next((row for row in overlap.get("results") or [] if row.get("level") == "high"), None)
            if top:
                add("warn", "Kebaruan",
                    f"Kemiripan topik tinggi dengan review terbit: {top.get('title')} ({top.get('year') or 'n.d.'}). "
                    "Nyatakan perbedaan review Anda.")
    if kind in ("systematic", "scoping", "meta"):
        if not studies:
            add("block", "Sintesis", "Tidak ada studi yang disertakan. Hanya laporan seleksi tersedia, bukan sintesis atau meta-analisis.")
        retrieval = (methods.get("agentic") or {}).get("retrieval") or {}
        failed = [p for p in project.get("papers") or [] if generation.screening_vote(methods, p, "abstract")[0] == "include"
                  and not any(str(page or "").strip() for page in p.get("pages") or [])
                  and (retrieval.get(p["id"]) or {}).get("status") in {"retry", "blocked_by_source"}]
        if failed:
            add("block", "Teks lengkap", f"{len(failed)} laporan gagal diambil karena gangguan atau blokir sumber; kelayakan belum ditentukan.")
        used = {c.get("paper_id") for c in project.get("claims") or [] if c.get("text") and c["text"] in draft}
        unused = [label(p) for p in studies if p["id"] not in used]
        if unused:
            add("block", "Sintesis", f"{len(unused)} studi inklusi belum disitasi: " + ", ".join(unused[:8]) + ".")
    if kind in ("systematic", "meta"):
        unappraised = [p for p in studies if not appraisals(project, p["id"])]
        if unappraised:
            add("block", "Risiko bias", f"{len(unappraised)} studi inklusi belum dinilai risiko biasnya.")
        searches = [row for row in methods.get("searches") or [] if row.get("source") and not row.get("error")]
        if not searches:
            add("block", "Penelusuran", "Tidak ada catatan penelusuran basis data.")
        else:
            if len({row["source"] for row in searches}) < 2:
                add("warn", "Penelusuran", "Hanya satu basis data. Review sistematis umumnya memakai beberapa.")
            latest = max(str(row.get("date") or "") for row in searches)[:10]
            try:
                age = (datetime.now(timezone.utc).date() - datetime.fromisoformat(latest).date()).days
                if age > 365:
                    add("warn", "Penelusuran", f"Penelusuran terakhir {latest}, lebih dari 12 bulan.")
            except ValueError:
                pass
        if (methods.get("discoverySession") or {}).get("truncated"):
            add("block", "Penelusuran", "Ada basis data yang berhenti di batas rekaman sebelum semua hasil diambil.")
        if not agreement(project):
            add("warn", "Seleksi", "Tidak ada keputusan dua penilai; kesepakatan (kappa) tidak dapat dilaporkan.")
        if "prisma" not in (methods.get("manuscriptFigures") or {}):
            add("block", "PRISMA", "Diagram PRISMA belum ditambahkan ke manuskrip.")
        if not str((methods.get("registration") or {}).get("id") or front.get("registration") or "").strip() \
                and not re.search(r"CRD\d{6,}", draft):
            add("warn", "Protokol", "Nomor registrasi protokol tidak ditemukan; nyatakan status registrasi.")
        if certainty(project)[0] is None:
            add("warn", "Kepastian bukti", "GRADE belum dinilai.")
    statements = front.get("statements") or {}
    empty = [key for key in ("ethics", "contributions", "funding", "conflicts", "data", "ai_use")
             if not str(statements.get(key) or "").strip()]
    if empty:
        add("block", "Deklarasi", f"{len(empty)} deklarasi penulis belum diisi.")
    if not str(front.get("authors") or "").strip():
        add("block", "Halaman judul", "Nama penulis belum diisi.")
    if not str(front.get("affiliation") or "").strip():
        add("warn", "Halaman judul", "Afiliasi belum diisi.")
    if not checks:
        add("ok", "Semua", "Tidak ada masalah yang dapat diperiksa otomatis.")
    return checks


SEVERITIES = ("major", "minor")


def peer_review(project):
    """An AI reader's criticism of the draft. Advice for the authors, never applied automatically."""
    draft = str(project.get("draft") or "")
    if not draft.strip():
        raise ValueError("Belum ada naskah untuk ditelaah.")
    methods = project.get("methods") or {}
    response = intelligence._ask(
        "Act as a demanding peer reviewer for a high-ranking journal. Criticise the manuscript draft: question and "
        "novelty, methods and their reporting, synthesis rather than study-by-study listing, overstatement, internal "
        "consistency, limitations and missing items. Be specific and say what to change. Do not invent facts, studies or "
        "references, and do not rewrite the manuscript. Write in " + ("English" if english(project) else "Indonesian") +
        ". Return {summary:string, comments:[{severity:\"major\"|\"minor\", section:string, issue:string, suggestion:string}]}.",
        {"article_type": (methods.get("generation") or {}).get("kind", "narrative"),
         "target_journal": (methods.get("generation") or {}).get("journal", ""),
         "automatic_checks": [row["message"] for row in readiness(project) if row["level"] != "ok"],
         "manuscript": draft[:70_000], "truncated": len(draft) > 70_000})
    comments = [{"severity": row.get("severity") if row.get("severity") in SEVERITIES else "minor",
                 "section": str(row.get("section") or "")[:80], "issue": str(row.get("issue") or "")[:1200],
                 "suggestion": str(row.get("suggestion") or "")[:1200]}
                for row in response.get("comments") or [] if isinstance(row, dict) and row.get("issue")]
    if not comments:
        raise ValueError("Model tidak mengembalikan komentar telaah yang valid.")
    return {"summary": str(response.get("summary") or "")[:2000], "comments": comments[:40],
            "model": intelligence.provider_info()["model"], "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def _review_topic(project):
    return " ".join(str(project.get("question") or project.get("name") or "").split()).rstrip("?.")[:300]


REVIEW_TITLE = re.compile(r"systematic|meta-?analysis|scoping review|umbrella review|tinjauan sistematis", re.I)
STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "into", "among", "between", "effect", "effects",
    "impact", "impacts", "study", "studies", "review", "reviews", "systematic", "literature", "analysis",
    "does", "what", "which", "how", "are", "was", "were", "has", "have", "its", "their", "can", "could",
    "yang", "dan", "pada", "untuk", "dengan", "dari", "dalam", "terhadap", "adalah", "atau", "sebagai",
    "apakah", "bagaimana", "serta", "oleh", "ini", "itu", "studi", "penelitian", "review", "sistematis",
    "tinjauan", "literatur", "analisis", "pengaruh", "efek", "hubungan", "antara", "pada",
}


def _tokens(text):
    words = re.findall(r"[^\W\d_]+", str(text or "").casefold())
    return {word for word in words if len(word) > 2 and word not in STOPWORDS}


def overlap_similarity(topic, title):
    """Deterministic topical overlap between the review question and a candidate title."""
    topic_tokens, title_tokens = _tokens(topic), _tokens(title)
    if not topic_tokens or not title_tokens:
        return {"score": 0.0, "shared": [], "coverage": 0.0, "jaccard": 0.0}
    shared = sorted(topic_tokens & title_tokens)
    coverage = len(shared) / len(topic_tokens)
    jaccard = len(shared) / len(topic_tokens | title_tokens)
    score = round(0.65 * coverage + 0.35 * jaccard, 3)
    return {"score": score, "shared": shared, "coverage": round(coverage, 3), "jaccard": round(jaccard, 3)}


def _review_level(similarity):
    if similarity["score"] >= 0.55 and len(similarity["shared"]) >= 2:
        return "high"
    if similarity["shared"] and similarity["score"] >= 0.3:
        return "moderate"
    return "low"


def _review_candidates(project, search):
    topic = _review_topic(project)
    if not topic:
        raise ValueError("Isi pertanyaan penelitian terlebih dahulu.")
    found, errors = {}, []
    query = f"{topic} systematic review"
    for source in ("Europe PMC", "OpenAlex", "Crossref"):
        try:
            response = search(query, [source])
            if not isinstance(response, dict):
                raise ValueError("respons kosong")
        except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
            errors.append(f"{source}: {str(error)[:200]}")
            continue
        errors += [f"{name}: {message}"[:200] for name, message in (response.get("errors") or {}).items()]
        for paper in response.get("items") or []:
            if not isinstance(paper, dict):
                continue
            title = str(paper.get("title") or "")
            if not REVIEW_TITLE.search(title):
                continue
            key = "".join(ch for ch in title.casefold() if ch.isalnum())
            found.setdefault(key, {"title": title[:400], "year": paper.get("year", ""),
                                   "doi": paper.get("doi", ""), "authors": str(paper.get("authors") or "")[:200],
                                   "source": source})
    return {"query": query, "topic": topic, "results": list(found.values()), "errors": errors[:8],
            "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def prior_reviews(project, search):
    """Published reviews on the same question, so the authors can state what is new."""
    candidates = _review_candidates(project, search)
    rows = sorted(candidates["results"], key=lambda row: str(row["year"]), reverse=True)[:20]
    return {"query": candidates["query"], "results": rows, "errors": candidates["errors"][:6],
            "at": candidates["at"]}


def overlap_check(project, search):
    """Compare the project topic with published reviews and classify overlap risk."""
    candidates = _review_candidates(project, search)
    rows = []
    for row in candidates["results"]:
        similarity = overlap_similarity(candidates["topic"], row["title"])
        rows.append({**row, "similarity": similarity["score"], "shared": similarity["shared"],
                     "level": _review_level(similarity)})
    rows.sort(key=lambda row: (-row["similarity"], -int(re.sub(r"\D", "", str(row.get("year") or "")) or 0),
                               row["title"].casefold()))
    counts = {level: sum(1 for row in rows if row["level"] == level) for level in ("high", "moderate", "low")}
    highest = "high" if counts["high"] else "moderate" if counts["moderate"] else "low" if rows else "none"
    en = english(project)
    if highest == "high":
        message = ("A closely related published review was found. Confirm and state clearly what your review adds "
                   "before registering the protocol." if en else
                   "Ditemukan review terbit dengan kemiripan topik tinggi. Pastikan dan nyatakan perbedaan review Anda sebelum mendaftarkan protokol.")
    elif highest == "moderate":
        message = ("Related reviews exist. Compare their scope, population and outcomes with your protocol." if en else
                   "Ada review terkait. Bandingkan cakupan, populasi, dan luarannya dengan protokol Anda.")
    elif highest == "low":
        message = ("No strongly overlapping review title was found, but check PROSPERO and Cochrane manually." if en else
                   "Tidak ada judul review dengan kemiripan tinggi, tetapi periksa PROSPERO dan Cochrane secara manual.")
    else:
        message = ("No matching review title was retrieved. Missing results do not prove the topic is novel." if en else
                   "Tidak ada judul review yang cocok. Hasil yang kosong bukan bukti topik benar-benar baru.")
    return {"query": candidates["query"], "topic": candidates["topic"], "results": rows[:20],
            "candidates": len(candidates["results"]), "counts": counts, "highest": highest, "message": message,
            "registry_links": [
                {"name": "PROSPERO", "url": "https://www.crd.york.ac.uk/prospero/"},
                {"name": "Cochrane Library", "url": "https://www.cochranelibrary.com/"},
            ],
            "errors": candidates["errors"], "at": candidates["at"]}


PRISMA_ITEMS = (
    "Title identifies the report as a systematic review", "Abstract", "Rationale", "Objectives", "Eligibility criteria",
    "Information sources", "Search strategy", "Selection process", "Data collection process", "Data items",
    "Study risk of bias assessment", "Effect measures", "Synthesis methods", "Reporting bias assessment",
    "Certainty assessment", "Study selection results", "Study characteristics", "Risk of bias in studies",
    "Results of individual studies", "Results of syntheses", "Reporting biases", "Certainty of evidence", "Discussion",
    "Registration and protocol", "Support", "Competing interests", "Availability of data, code and other materials")


def _document(title, blocks):
    from docx import Document
    document = Document()
    document.add_heading(title, 0)
    for heading, content in blocks:
        if heading:
            document.add_heading(heading, 1)
        if isinstance(content, tuple):
            header, rows = content
            table = document.add_table(rows=1, cols=len(header))
            table.style = "Table Grid"
            for cell, value in zip(table.rows[0].cells, header):
                cell.text = value
            for row in rows:
                for cell, value in zip(table.add_row().cells, row):
                    cell.text = _clean(value)
        else:
            for line in content:
                document.add_paragraph(_clean(line))
    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


def _clean(value):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]", "", str(value))


def _csv(header, rows):
    stream = io.StringIO()
    writer = csv.writer(stream)
    # A leading =, +, - or @ would run as a formula in a spreadsheet.
    safe = lambda value: "'" + value if str(value)[:1] in "=+-@" else value
    writer.writerow(header)
    writer.writerows([safe(value) for value in row] for row in rows)
    return ("﻿" + stream.getvalue()).encode("utf-8")


def package(project):
    """A zip of submission drafts. Missing information is marked, never invented."""
    import library

    methods = project.get("methods") or {}
    front = methods.get("manuscript") or {}
    statements = front.get("statements") or {}
    title = str(front.get("title") or project.get("name") or "Manuscript").strip()
    blank = lambda value, what: str(value).strip() if str(value or "").strip() else f"[TO BE COMPLETED: {what}]"
    state = {**project, "citation_style": project.get("citation_style") or "existing"}
    files = {"manuscript.docx": library.export("docx", state)[0],
             "manuscript.tex": library.export("latex", state)[0]}
    counts = section_words(project.get("draft"))
    files["title-page.docx"] = _document(title, [
        ("Authors", [blank(front.get("authors"), "author names")]),
        ("Affiliations", [blank(front.get("affiliation"), "affiliations")]),
        ("Corresponding author", [blank(front.get("corresponding"), "name, address and email")]),
        ("Keywords", [blank(front.get("keywords"), "keywords")]),
        ("Word count", [f"Main text: {sum(v for k, v in counts.items() if k not in ('abstract', 'references'))}; "
                        f"abstract: {counts.get('abstract', 0)}"]),
        ("Declarations", [f"{heading}: {blank(statements.get(key), heading.lower())}" for key, heading in
                          (("ethics", "Ethics approval"), ("contributions", "Author contributions"), ("funding", "Funding"),
                           ("conflicts", "Competing interests"), ("data", "Data availability"), ("ai_use", "Use of AI tools"))])])
    journal = str((methods.get("generation") or {}).get("journal") or front.get("journal") or "").strip()
    files["cover-letter.docx"] = _document("Cover letter", [(None, [
        "Dear Editor,",
        f"We submit the manuscript \"{title}\" for consideration in {blank(journal, 'journal name')}.",
        "[TO BE COMPLETED: two or three sentences on what this work adds and why it suits the journal]",
        "The manuscript is original, is not under consideration elsewhere, and all authors have approved this version. "
        "[Confirm each statement before sending.]",
        "Sincerely,", blank(front.get("corresponding") or front.get("authors"), "corresponding author")])])
    files["highlights.docx"] = _document("Highlights", [(None, [
        "[TO BE COMPLETED: 3-5 highlights of at most 85 characters each, written from the verified findings]"])])
    headings = [h for h in ("Abstract", "Introduction", "Methods", "Results", "Discussion", "Conclusion")
                if h.lower() in counts]
    place = lambda index: ("Title" if index == 0 else "Abstract" if index == 1 else "Introduction" if index < 4
                           else "Methods" if index < 15 else "Results" if index < 22 else "Discussion" if index == 22
                           else "Declarations")
    files["prisma-2020-checklist.docx"] = _document("PRISMA 2020 checklist (to be verified by the authors)", [
        (None, (["#", "Item", "Expected section", "Reported? (authors to verify)"],
                [[str(i + 1), item, place(i) + ("" if place(i) in headings + ["Title", "Declarations"] else " (not found)"), ""]
                 for i, item in enumerate(PRISMA_ITEMS)]))])
    files["supplement/search-strategy.csv"] = _csv(
        ["Database", "Date", "Query as executed", "Retrieved", "Total reported", "Error"],
        [[r.get("source", ""), r.get("date", ""), r.get("executed") or r.get("query", ""), r.get("count", ""),
          r.get("total", ""), r.get("error", "")] for r in methods.get("searches") or []])
    excluded = []
    for paper in project.get("papers") or []:
        for stage in DECISION_STAGES:
            if generation.screening_vote(methods, paper, stage)[0] in ("exclude", "unavailable"):
                excluded.append([label(paper), paper.get("title", ""), paper.get("doi", ""), stage, reason(methods, paper, stage)])
                break
    files["supplement/excluded-records.csv"] = _csv(["Study", "Title", "DOI", "Stage", "Reason"], excluded)
    files["supplement/extraction.csv"] = _csv(
        ["Study", "Field", "Value", "Page", "Quote"],
        [[label(p), c.get("column", ""), c.get("value", ""), c.get("page") or "abstract", c.get("quote", "")]
         for p in included_papers(project) for c in project.get("cells") or [] if c.get("paper_id") == p["id"]])
    included = included_papers(project)
    if included:
        files["supplement/included-studies.ris"] = library.export("ris", {**project, "papers": included})[0]
    files["READINESS.txt"] = ("\n".join(f"[{row['level'].upper()}] {row['area']}: {row['message']}"
                                        for row in readiness(project))
                              + "\n\nThese files are drafts. Check every item before submission.\n").encode("utf-8")
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return stream.getvalue()


def _json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, default=str) + "\n").encode("utf-8")


def _audit_vote(value):
    if isinstance(value, dict):
        return (str(value.get("vote") or value.get("verdict") or "")[:40],
                str(value.get("reason") or "")[:1000])
    return str(value)[:40] if value not in (None, "") else "", ""


def _audit_screening_rows(project, papers):
    methods = project.get("methods") or {}
    rows = []
    for key, record in (methods.get("screen") or {}).items():
        try:
            parsed = json.loads(key)
            paper_id, stage = parsed[0], parsed[1]
        except (ValueError, TypeError, IndexError):
            continue
        record = record if isinstance(record, dict) else {}
        paper = papers.get(paper_id) or {}
        votes = record.get("votes") or {}
        first, second = _audit_vote(votes.get("A")), _audit_vote(votes.get("B"))
        resolution = _audit_vote(record.get("resolution"))
        final, automated = generation.screening_vote(methods, paper, stage) if paper.get("id") else (None, False)
        rows.append(["Manual", str(paper_id), str(stage), str(paper.get("title") or ""), str(paper.get("doi") or ""),
                     first[0], first[1], second[0], second[1], resolution[0], resolution[1],
                     str(final or ""), "Yes" if automated else "No"])
    for stage in DECISION_STAGES:
        run = ((methods.get("agentic") or {}).get("screening") or {}).get(stage) or {}
        for row in run.get("results") or []:
            if not isinstance(row, dict):
                continue
            paper = papers.get(row.get("paper_id"))
            if not paper:
                continue
            items = [item for item in row.get("items") or [] if isinstance(item, dict)]
            failed = [f"{item.get('criterion', '')}: {item.get('reason', '')}" for item in items
                      if item.get("verdict") == "fails"]
            if failed:
                decision, reason = "exclude", "; ".join(failed)[:1000]
            elif items and all(item.get("verdict") == "meets" for item in items):
                decision, reason = "include", ""
            else:
                decision = "pending"
                reason = "; ".join(f"{item.get('criterion', '')}: {item.get('reason', '')}" for item in items
                                   if item.get("verdict") != "meets")[:1000]
            final, automated = generation.screening_vote(methods, paper, stage)
            rows.append(["Agentic", str(paper["id"]), str(stage), str(paper.get("title") or ""),
                         str(paper.get("doi") or ""), decision, reason, "", "", "", "", str(final or ""),
                         "Yes" if automated else "No"])
    return rows


def _audit_appraisal_rows(project, papers):
    methods = project.get("methods") or {}
    rows = []
    framework_default = methods.get("framework") or ""
    for source, entries in (("Manual", methods.get("appraisals") or []), ("AI", methods.get("aiAppraisal") or [])):
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            paper = papers.get(entry.get("paper_id"))
            framework = entry.get("framework") or framework_default
            items = entry.get("items") if isinstance(entry.get("items"), list) and entry.get("items") else (
                [entry] if entry.get("domain") else [])
            if not items:
                rows.append([source, str(entry.get("paper_id") or ""), label(paper) if paper else "", str(framework),
                             "", "", str(entry.get("summary") or entry.get("reason") or "")[:1000],
                             str(entry.get("at") or entry.get("date") or "")])
            for item in items:
                if not isinstance(item, dict):
                    continue
                rows.append([source, str(entry.get("paper_id") or ""), label(paper) if paper else "", str(framework),
                             str(item.get("domain") or item.get("criterion") or ""),
                             str(item.get("verdict") or item.get("decision") or item.get("judgement") or ""),
                             str(item.get("reason") or item.get("rationale") or item.get("note") or item.get("quote") or "")[:1000],
                             str(item.get("at") or entry.get("at") or entry.get("date") or "")])
    return rows


def audit_package(project, now=None):
    """A reproducible audit bundle with protocol, searches, decisions, data and checksums."""
    import library

    methods = project.get("methods") or {}
    stamp = str(now) if now is not None else datetime.now(timezone.utc).isoformat(timespec="seconds")
    papers_list = [paper for paper in project.get("papers") or [] if paper.get("role") != "example"]
    papers = {paper["id"]: paper for paper in papers_list}
    included = included_papers(project)
    included_ids = {paper["id"] for paper in included}
    duplicates = methods.get("duplicateRecords") or {}
    excluded_ids = intelligence.excluded_ids(project)
    files = {}

    protocols = methods.get("protocols") or []
    protocol_history = methods.get("protocolHistory") or []
    active_protocol = protocols[-1] if protocols and isinstance(protocols[-1], dict) else {}
    protocol_text = str(active_protocol.get("text") or "").strip()
    protocol_md = "# Protocol\n\n" + (protocol_text or "[No protocol text recorded]") + "\n"
    if protocol_history:
        protocol_md += "\n## Protocol history\n\n" + "\n".join(
            f"- {row.get('at', '')} · v{row.get('v', '')} · {row.get('event', '')}: {row.get('note', '')}"
            for row in protocol_history if isinstance(row, dict)) + "\n"
    files["protocol.md"] = protocol_md.encode("utf-8")
    files["protocol.json"] = _json_bytes({
        "active_version": active_protocol.get("v"),
        "protocols": protocols, "protocol_history": protocol_history,
        "protocol_revision": methods.get("protocolRevision"), "registration": methods.get("registration"),
        "prospero": methods.get("prospero"), "framework": methods.get("framework"),
        "generation": methods.get("generation"), "publication_years": methods.get("publicationYears"),
        "overlap_check": methods.get("overlapCheck"), "prior_reviews": methods.get("priorReviews"),
    })

    searches = [row for row in methods.get("searches") or [] if isinstance(row, dict)]
    files["search-strategy.csv"] = _csv(
        ["Database", "Date", "Year from", "Year to", "Query input", "Query as executed", "Offset",
         "Retrieved", "Total reported", "Error", "Living update"],
        [[row.get("source", ""), row.get("date", ""), row.get("year_from", ""), row.get("year_to", ""),
          row.get("query", ""), row.get("executed") or row.get("query", ""), row.get("offset", ""),
          row.get("count", ""), row.get("total", ""), row.get("error", ""), row.get("living_update", "")]
         for row in searches])
    files["searches.json"] = _json_bytes({
        "log": searches, "saved": methods.get("savedSearches") or [],
        "discovery_session": methods.get("discoverySession") or {},
        "imported": methods.get("importedSearches") or [],
        "living_reviews": methods.get("livingReviews") or [],
    })

    files["duplicates.csv"] = _csv(
        ["Paper ID", "Title", "DOI", "Year", "Authors", "Decision"],
        [[ident, (papers.get(ident) or {}).get("title", ""), (papers.get(ident) or {}).get("doi", ""),
          (papers.get(ident) or {}).get("year", ""), (papers.get(ident) or {}).get("authors", ""),
          "Marked as duplicate and removed from the screened corpus" if ident in papers
          else "Duplicate ID no longer present in the library"]
         for ident in duplicates])

    screening_rows = _audit_screening_rows(project, papers)
    files["screening.csv"] = _csv(
        ["Source", "Paper ID", "Stage", "Title", "DOI", "Reviewer A vote", "Reviewer A reason",
         "Reviewer B vote", "Reviewer B reason", "Resolution vote", "Resolution reason", "Final vote", "Automated"],
        screening_rows)
    files["screening.json"] = _json_bytes({
        "screen": methods.get("screen") or {},
        "agentic_screening": (methods.get("agentic") or {}).get("screening") or {},
        "screening_ai": methods.get("screeningAi") or {},
        "unavailable": (methods.get("agentic") or {}).get("unavailable") or {},
        "manual_upload": (methods.get("agentic") or {}).get("manualUpload") or {},
        "duplicate_records": duplicates, "publication_years": methods.get("publicationYears") or {},
        "rows": [dict(zip(["source", "paper_id", "stage", "title", "doi", "a_vote", "a_reason", "b_vote",
                           "b_reason", "resolution_vote", "resolution_reason", "final_vote", "automated"], row))
                 for row in screening_rows],
    })

    extraction_cells = [cell for cell in project.get("cells") or [] if isinstance(cell, dict)]
    files["extraction.csv"] = _csv(
        ["Study", "Paper ID", "Field", "Value", "Page", "Quote", "Status", "Manual"],
        [[label(papers[cell["paper_id"]]) if cell.get("paper_id") in papers else "",
          cell.get("paper_id", ""), cell.get("column", ""), cell.get("value", ""),
          cell.get("page") if cell.get("page") is not None else "abstract", cell.get("quote", ""),
          cell.get("status", ""), "Yes" if cell.get("manual") else "No"]
         for cell in extraction_cells if cell.get("paper_id") in papers])
    files["extraction.json"] = _json_bytes({
        "columns": project.get("columns") or [], "matrix_columns": methods.get("matrixColumns") or {},
        "matrix_run": methods.get("matrixRun") or {}, "cells": extraction_cells,
    })

    appraisal_rows = _audit_appraisal_rows(project, papers)
    files["appraisals.csv"] = _csv(
        ["Source", "Paper ID", "Study", "Framework", "Domain", "Verdict", "Reason", "At"], appraisal_rows)
    files["appraisals.json"] = _json_bytes({
        "framework": methods.get("framework") or "",
        "manual": methods.get("appraisals") or [], "ai": methods.get("aiAppraisal") or [],
        "ai_run": methods.get("aiAppraisalRun") or {},
    })

    certainty_level, certainty_label = certainty(project)
    files["analysis.json"] = _json_bytes({
        "meta": methods.get("meta") or {}, "grade": methods.get("grade") or {},
        "certainty": {"level": certainty_level, "label": certainty_label},
        "analysis": methods.get("analysis") or {}, "claims": project.get("claims") or [],
        "manuscript_figures": methods.get("manuscriptFigures") or {},
    })

    metrics = review_metrics.summary(project)
    files["prisma.json"] = _json_bytes({
        "records": metrics["records"], "yield": metrics["yield"],
        "exclusion_reasons": metrics["exclusion_reasons"], "retrieval": metrics["retrieval"],
        "searches": metrics["searches"],
    })
    files["metrics.json"] = _json_bytes(metrics)
    files["agreement.json"] = _json_bytes({
        "stage_agreement": agreement(project), "screening_kappa": review_metrics.screening_kappa(project),
        "interpretation_labels": review_metrics.KAPPA_LABELS,
    })
    files["integrity.json"] = _json_bytes({
        "summary": metrics["integrity"], "storage": methods.get("integrity") or {},
    })

    record_rows = []
    for paper in papers_list:
        status = ("Duplicate" if paper["id"] in duplicates else "Included" if paper["id"] in included_ids
                  else "Excluded" if paper.get("excluded") or paper["id"] in excluded_ids else "Library")
        record_rows.append([paper["id"], paper.get("title", ""), paper.get("authors", ""), paper.get("year", ""),
                            paper.get("journal", ""), paper.get("doi", ""), paper.get("role", "evidence"),
                            ", ".join(str(origin) for origin in paper.get("origins") or []), status])
    files["records.csv"] = _csv(
        ["Paper ID", "Title", "Authors", "Year", "Journal", "DOI", "Role", "Origins", "Status"], record_rows)
    stored_keys = ("id", "title", "authors", "year", "journal", "doi", "url", "article_url", "pdf_url",
                   "abstract", "keywords", "origins", "role", "citation_count", "integrity_flags",
                   "is_retracted", "living_update", "excluded")
    files["records.json"] = _json_bytes([
        {key: paper[key] for key in stored_keys if key in paper} for paper in papers_list])
    if papers_list:
        files["records.ris"] = library.export("ris", {**project, "papers": papers_list})[0]
    if included:
        files["included-studies.ris"] = library.export("ris", {**project, "papers": included})[0]

    readme = [
        "Litreva reproducible audit bundle",
        f"Generated: {stamp}",
        f"Project: {project.get('name', '')}",
        f"Library records: {len(papers_list)}; included studies: {len(included)}; searches: {len(searches)}",
        "",
        "Files in this bundle:",
        *[f"- {name} ({len(data)} bytes)" for name, data in sorted(files.items())],
        "- manifest.json (SHA-256 hashes and sizes for every other file, including this README)",
        "",
        "manifest.json stores the SHA-256 hash and byte size for every other file. Verify hashes before archiving.",
        "This bundle reflects the stored project state and recorded decisions; it is not proof that screening or",
        "appraisal was performed independently. Integrity checks only report sources actually consulted; unchecked",
        "references remain unchecked.",
    ]
    files["README.txt"] = ("\n".join(readme) + "\n").encode("utf-8")
    hashed = {name: data for name, data in files.items()}
    manifest = {
        "format": "litreva-audit", "version": 1, "generated_at": stamp,
        "project": {"id": project.get("id", ""), "name": project.get("name", ""),
                    "question": project.get("question", ""), "rev": project.get("rev")},
        "files": [{"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                  for name, data in sorted(hashed.items())],
    }
    files["manifest.json"] = _json_bytes(manifest)
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return stream.getvalue()


def reason(methods, paper, stage):
    year = generation.publication_year_check(methods, paper)
    if year and year["verdict"] == "fails":
        return "Publication year outside eligibility"
    record = (methods.get("screen") or {}).get(json.dumps([paper["id"], stage], separators=(",", ":"), ensure_ascii=False)) or {}
    for vote in [record.get("resolution")] + list((record.get("votes") or {}).values()):
        if vote and vote.get("reason"):
            return str(vote["reason"])
    run = ((methods.get("agentic") or {}).get("screening") or {}).get(stage) or {}
    for row in run.get("results") or []:
        if row.get("paper_id") == paper["id"]:
            failed = [f"{i.get('criterion', '')}: {i.get('reason', '')}" for i in row.get("items") or []
                      if i.get("verdict") == "fails"]
            if failed:
                return "; ".join(failed)[:500]
    if paper["id"] in ((methods.get("agentic") or {}).get("unavailable") or {}):
        return "Full text not retrieved"
    return ""
