"""Deterministic manuscript material: study tables, reviewer agreement, readiness checks
and the submission package. Nothing here calls an AI provider or invents content."""
import csv
import io
import json
import re
import zipfile
from datetime import datetime, timezone

import generation
import intelligence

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
    """Cohen's kappa between reviewers A and B for each screening stage."""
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
        total = len(pairs)
        observed = sum(a == b for a, b in pairs) / total
        labels = {x for pair in pairs for x in pair}
        expected = sum((sum(a == x for a, _ in pairs) / total) * (sum(b == x for _, b in pairs) / total) for x in labels)
        kappa = None if expected >= 1 else (observed - expected) / (1 - expected)
        result[stage] = {"records": total, "agreement": observed, "kappa": kappa}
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


def prior_reviews(project, search):
    """Published reviews on the same question, so the authors can state what is new."""
    topic = " ".join(str(project.get("question") or project.get("name") or "").split()).rstrip("?.")[:300]
    if not topic:
        raise ValueError("Isi pertanyaan penelitian terlebih dahulu.")
    found, errors = {}, []
    query = f"{topic} systematic review"
    for source in ("Europe PMC", "OpenAlex", "Crossref"):
        try:
            response = search(query, [source])
        except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
            errors.append(f"{source}: {str(error)[:200]}")
            continue
        errors += [f"{name}: {message}"[:200] for name, message in (response.get("errors") or {}).items()]
        for paper in response.get("items") or []:
            title = str(paper.get("title") or "")
            if re.search(r"systematic|meta-?analysis|scoping review|umbrella review|tinjauan sistematis", title, re.I):
                key = "".join(ch for ch in title.casefold() if ch.isalnum())
                found.setdefault(key, {"title": title[:400], "year": paper.get("year", ""), "doi": paper.get("doi", ""),
                                       "authors": str(paper.get("authors") or "")[:200], "source": source})
    rows = sorted(found.values(), key=lambda row: str(row["year"]), reverse=True)[:20]
    return {"query": query, "results": rows, "errors": errors[:6],
            "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}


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
