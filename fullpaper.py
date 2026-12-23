"""Fullpaper data-consistency checks.

The Fullpaper editor writes to the same canonical ``project["draft"]`` used by Manuskrip,
exports and every AI action. This module compares that draft with the project records so
mismatches are surfaced while writing: claims pointing at changed or excluded sources,
citations that no longer resolve, references that disagree with the library, missing outline
sections, missing declarations and saved meta-analysis estimates absent from Results.
"""
import json
import re

import integrity

SECTION_ALIASES = {
    "abstract": "abstract", "abstrak": "abstract",
    "introduction": "introduction", "pendahuluan": "introduction",
    "methods": "methods", "metode": "methods", "metode penelusuran": "methods", "metode penelitian": "methods",
    "method": "methods", "search methods": "methods", "materials and methods": "methods", "methodology": "methods",
    "results": "results", "result": "results", "hasil": "results", "hasil penelitian": "results",
    "hasil sintesis": "results", "findings": "results",
    "discussion": "discussion", "pembahasan": "discussion",
    "conclusion": "conclusion", "conclusions": "conclusion", "kesimpulan": "conclusion",
    "declarations": "declarations", "deklarasi": "declarations", "deklarasi dan informasi tambahan": "declarations",
    "references": "references", "referensi": "references", "daftar pustaka": "references", "bibliography": "references",
    "limitations": "limitations", "keterbatasan": "limitations",
}
SECTION_NAMES = {
    "abstract": "Abstrak", "introduction": "Pendahuluan", "methods": "Metode", "results": "Hasil",
    "discussion": "Pembahasan", "conclusion": "Kesimpulan", "declarations": "Deklarasi",
    "references": "Referensi", "limitations": "Keterbatasan",
}
STATEMENT_LABELS = {
    "ethics": "Persetujuan etik", "contributions": "Kontribusi penulis", "funding": "Pendanaan",
    "conflicts": "Konflik kepentingan", "data": "Ketersediaan data", "ai_use": "Penggunaan AI",
}
EXPLICIT = re.compile(r"\[@([A-Za-z0-9_-]+(?:;[A-Za-z0-9_-]+)*)\]")
NUMERIC = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")
REFERENCES_ENTRY = re.compile(r"(?m)^\s*\[(\d+)\]\s+(.+?)\s*$")
DOI = re.compile(r"10\.\d{4,9}/[^\s<>\"\\]+", re.I)
SEVERITY_ORDER = {"error": 0, "warning": 1, "info": 2}


def _norm(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def _plain(text):
    """Strip editor inline/block markup to compare against plain claim sentences."""
    value = str(text or "")
    for _ in range(4):
        value = re.sub(r"\*\*\*(.+?)\*\*\*", r"\1", value, flags=re.S)
        value = re.sub(r"\*\*(.+?)\*\*", r"\1", value, flags=re.S)
        value = re.sub(r"</?(?:u|s|sup|sub|mark)>", "", value, flags=re.I)
        value = re.sub(r"</?(?:p|div)\b[^>]*>", "", value, flags=re.I)
        value = re.sub(r"(?<!\*)\*(?=\S)([^*\n]+?)(?<=\S)\*(?!\*)", r"\1", value)
    value = re.sub(r"(?m)^[ \t]*>[ \t]?", "", value)
    return re.sub(r"(?m)^[ \t]*(?:[-*•]|\d+[.)])[ \t]+", "", value)


def _key(text):
    return _norm(text).strip("#").strip().strip(":").strip().lower()


def _word_count(text):
    return len([word for word in re.split(r"\s+", str(text or "").strip()) if word])


def _outline(project):
    raw = project.get("outline")
    lines = raw if isinstance(raw, list) else str(raw or "").split("\n")
    result = []
    for line in lines:
        title = re.sub(r"^#+\s*", "", str(line or "")).strip().rstrip(":").strip()
        if title and title.casefold() not in {item.casefold() for item in result}:
            result.append(title)
    return result


def split_sections(draft, outline=()):
    """Split the canonical draft into heading/body sections without changing the text."""
    extra = {_key(title) for title in outline if _key(title)}
    sections, current = [], {"key": "other", "title": "", "lines": []}
    for raw in str(draft or "").replace("\r\n", "\n").split("\n"):
        stripped = raw.strip()
        marked = re.match(r"^#{1,6}\s+(.*\S)\s*$", stripped)
        title = (marked.group(1) if marked else stripped.rstrip(":").strip())
        heading = bool(marked) or (bool(stripped) and _key(stripped) in SECTION_ALIASES) \
            or (bool(stripped) and _key(stripped) in extra)
        if heading:
            if current["lines"] or current["key"] != "other" or current["title"]:
                sections.append(current)
            current = {"key": SECTION_ALIASES.get(_key(title), "other"), "title": title, "lines": []}
        else:
            current["lines"].append(raw)
    if current["lines"] or current["key"] != "other" or current["title"]:
        sections.append(current)
    for section in sections:
        section["text"] = "\n".join(section.pop("lines")).strip()
    return sections


def _decision(project, paper_id, stage):
    methods = project.get("methods") or {}
    official = ((project.get("official_decisions") or {}).get(paper_id) or {}).get(stage)
    if isinstance(official, dict):
        return official.get("vote")
    record = (methods.get("screen") or {}).get(json.dumps([paper_id, stage], separators=(",", ":"), ensure_ascii=False))
    if not isinstance(record, dict):
        return None
    resolution = (record.get("resolution") or {}).get("vote")
    if resolution:
        return resolution
    votes = record.get("votes") or {}
    first = (votes.get("A") or {}).get("vote")
    second = (votes.get("B") or {}).get("vote")
    return first if first and first == second else None


def _out_of_corpus(project, paper):
    """Why a paper is no longer part of the analysed corpus, or an empty string."""
    if not paper:
        return "tidak ditemukan di pustaka proyek"
    methods = project.get("methods") or {}
    if paper.get("role") == "example":
        return "berperan sebagai contoh penulisan, bukan sumber bukti"
    if paper["id"] in (methods.get("duplicateRecords") or {}):
        return "tercatat sebagai duplikat"
    if paper["id"] in set(project.get("official_exclusions") or []):
        return "dikeluarkan oleh keputusan resmi tim"
    if paper.get("excluded"):
        return "ditandai dikeluarkan dari korpus"
    for stage in ("abstract", "full"):
        if _decision(project, paper["id"], stage) in ("exclude", "unavailable"):
            return f"dieksklusi pada tahap {stage}"
    return ""


def _location(paper, page):
    if page is None:
        return str(paper.get("abstract") or "")
    try:
        index = int(page) - 1
    except (TypeError, ValueError):
        return ""
    pages = paper.get("pages") or []
    return str(pages[index]) if 0 <= index < len(pages) else ""


def _dedupe_doi(text):
    match = DOI.search(str(text or ""))
    return match.group(0).rstrip(".,;])").lower() if match else ""


def _number_variants(value):
    variants = set()
    try:
        number = float(value)
    except (TypeError, ValueError):
        return variants
    for digits in range(1, 5):
        text = f"{number:.{digits}f}"
        variants.update({text, text.replace(".", ",")})
    return variants


def _contains_number(text, variants):
    for value in variants:
        if re.search(r"(?<![\d.,])" + re.escape(value) + r"(?!\d)", text):
            return True
    return False


def analyze(project, draft=None):
    """Return consistency issues between the manuscript draft and project data."""
    plan = dict(project)
    if draft is not None:
        plan["draft"] = str(draft)[:500_000]
    text = str(plan.get("draft") or "")
    plain_text = _plain(text)
    plain_norm = _norm(plain_text)
    outline = _outline(plan)
    sections = split_sections(text, outline)
    issues = []

    def add(code, severity, message, action="", where=""):
        issues.append({"code": code, "severity": severity, "message": message[:500],
                       "action": action, "where": where[:200]})

    # 1. Outline sections missing from the draft.
    present = set()
    for section in sections:
        present.add(_key(section["title"]))
        if section["key"] != "other":
            present.add(section["key"])
    for heading in outline:
        key = _key(heading)
        if key not in present and SECTION_ALIASES.get(key) not in present:
            add("missing_section", "warning", f'Bagian "{heading}" ada di kerangka tetapi belum ada di fullpaper.',
                "insert_section:" + heading, heading)

    # 2. Claims must match the current draft, sources and quotes.
    papers = {paper["id"]: paper for paper in plan.get("papers") or []}
    flagged = set()
    for index, claim in enumerate(plan.get("claims") or []):
        if not isinstance(claim, dict) or not _norm(claim.get("text")):
            continue
        snippet = _norm(_plain(claim.get("text")))[:110]
        claim_text = _plain(claim.get("text")).strip()
        paper = papers.get(claim.get("paper_id"))
        where = snippet
        claim_present = bool(claim_text) and _norm(claim_text) in plain_norm
        if not claim_present:
            add("claim_missing", "warning", "Klaim sudah tidak ditemukan di naskah: " + snippet, f"review_claim:{index}", where)
        if claim.get("stale"):
            add("claim_stale", "warning", "Bukti pendukung klaim ditandai berubah: " + snippet, f"review_claim:{index}", where)
        if claim.get("needs_review") or claim.get("status") == "needs_review":
            add("claim_needs_review", "warning", "Klaim ditandai perlu ditinjau: " + snippet, f"review_claim:{index}", where)
        reason = _out_of_corpus(plan, paper)
        if reason:
            title = (paper or {}).get("title") or snippet
            add("claim_source_excluded", "error",
                f"Sumber klaim {reason}: {str(title)[:140]}", f"review_claim:{index}", where)
            continue
        quote = claim.get("quote")
        if quote and quote not in _location(paper, claim.get("page")):
            add("claim_quote_mismatch", "error",
                "Kutipan sumber untuk klaim ini tidak lagi cocok dengan teks artikel: " + snippet,
                f"review_claim:{index}", where)
        serious = [flag for flag in integrity.flags_for(plan, paper) if flag.get("kind") in integrity.SERIOUS_KINDS]
        if serious:
            kinds = ", ".join(sorted({flag["kind"] for flag in serious}))
            add("claim_source_flagged", "error",
                f"Sumber klaim ditandai {kinds}: {str(paper.get('title') or '')[:140]}",
                f"review_claim:{index}", where)
            flagged.add(paper["id"])
        assessment = claim.get("support") or {}
        if assessment.get("verdict") in ("partial", "unsupported") and claim_present:
            add("claim_weak_support", "warning",
                "Pemeriksaan AI menilai klaim belum didukung penuh oleh kutipannya: " + snippet,
                f"review_claim:{index}", where)

    # 3. Linked [@id] citations must resolve to usable library records.
    body_sections = [section for section in sections if section["key"] != "references"]
    bibliography = [section for section in sections if section["key"] == "references"]
    body_text = "\n\n".join(section["text"] for section in body_sections)
    reference_text = "\n\n".join(section["text"] for section in bibliography)
    explicit_ids = []
    for match in EXPLICIT.finditer(body_text):
        for ident in match.group(1).split(";"):
            if ident not in explicit_ids:
                explicit_ids.append(ident)
    for ident in explicit_ids:
        paper = papers.get(ident)
        reason = _out_of_corpus(plan, paper)
        if reason:
            title = (paper or {}).get("title") or ident
            add("citation_unknown", "error",
                f"Sitasi [@{ident}] merujuk referensi yang {reason}: {str(title)[:140]}",
                "go:library", f"[@{ident}]")
            continue
        serious = [flag for flag in integrity.flags_for(plan, paper) if flag.get("kind") in integrity.SERIOUS_KINDS]
        if serious and paper["id"] not in flagged:
            kinds = ", ".join(sorted({flag["kind"] for flag in serious}))
            add("citation_flagged", "error",
                f"Sitasi [@{ident}] merujuk artikel yang ditandai {kinds}: {str(paper.get('title') or '')[:140]}",
                "go:quality", f"[@{ident}]")
            flagged.add(paper["id"])

    # 4. Numbered [n] citations and the bibliography block.
    cited_numbers = set()
    for match in NUMERIC.finditer(body_text):
        for value in match.group(1).split(","):
            if value.strip().isdigit():
                cited_numbers.add(int(value.strip()))
    entries = {}
    for match in REFERENCES_ENTRY.finditer(reference_text):
        entries[int(match.group(1))] = match.group(2)
    if cited_numbers and not entries:
        add("references_missing", "warning",
            "Naskah memakai sitasi bernomor, tetapi daftar pustaka bernomor belum tersedia.",
            "go:draft", "Referensi")
    if entries:
        missing_numbers = sorted(cited_numbers - set(entries))
        if missing_numbers:
            add("citation_number_missing", "error",
                "Sitasi [" + ", ".join(map(str, missing_numbers)) + "] tidak ada di daftar pustaka.",
                "go:draft", "Referensi")
        uncited = sorted(set(entries) - cited_numbers)
        if uncited:
            add("reference_uncited", "info",
                "Referensi [" + ", ".join(map(str, uncited[:12])) + ("…" if len(uncited) > 12 else "")
                + "] belum disitasi di naskah.", "go:draft", "Referensi")
        library_dois = {_dedupe_doi(paper.get("doi")): paper for paper in papers.values()
                        if paper.get("role") != "example" and _dedupe_doi(paper.get("doi"))}
        for number, entry in sorted(entries.items()):
            doi = _dedupe_doi(entry)
            if doi and doi not in library_dois:
                add("reference_doi_mismatch", "warning",
                    f"Referensi [{number}] memiliki DOI {doi} yang tidak cocok dengan pustaka proyek.",
                    "go:library", f"[{number}]")
    if explicit_ids and entries:
        add("citation_style_mixed", "warning",
            "Naskah mencampur sitasi tertaut [@…] dengan daftar pustaka bernomor. Pilih gaya APA atau Vancouver saat ekspor.",
            "go:draft", "Sitasi")

    # 5. Saved meta-analysis estimate should appear in Results.
    meta = (plan.get("methods") or {}).get("meta") or {}
    summary = (meta.get("result") or {}).get("summary") or {}
    effect = summary.get("effect")
    if isinstance(effect, (int, float)):
        results_text = _plain("\n\n".join(section["text"] for section in sections if section["key"] == "results"))
        if results_text and not _contains_number(results_text, _number_variants(effect)):
            add("meta_result_missing", "warning",
                f"Estimasi gabungan meta-analisis ({meta.get('outcome') or 'luaran'}: {effect:.4g}) belum muncul di bagian Hasil.",
                "go:meta", "Hasil")

    # 6. Author declarations and integrity of the included corpus.
    front = (plan.get("methods") or {}).get("manuscript") or {}
    statements = front.get("statements") or {}
    missing = [label for key, label in STATEMENT_LABELS.items() if not str(statements.get(key) or "").strip()]
    if missing:
        add("declarations_missing", "warning", "Deklarasi penulis belum lengkap: " + ", ".join(missing) + ".",
            "go:draft", "Deklarasi")

    # 7. Currently included papers with serious integrity flags.
    try:
        import manuscript
        included = manuscript.included_papers(plan)
    except Exception:  # noqa: BLE001 - consistency check must never fail because of optional context
        included = []
    for paper in included:
        if paper["id"] in flagged:
            continue
        serious = [flag for flag in integrity.flags_for(plan, paper) if flag.get("kind") in integrity.SERIOUS_KINDS]
        if serious:
            kinds = ", ".join(sorted({flag["kind"] for flag in serious}))
            add("study_flagged", "error",
                f"Studi yang disertakan ditandai {kinds}: {str(paper.get('title') or '')[:140]}",
                "go:quality", paper.get("title") or "")
            flagged.add(paper["id"])

    issues.sort(key=lambda row: (SEVERITY_ORDER.get(row["severity"], 9), row["code"], row["message"]))
    counts = {name: sum(1 for row in issues if row["severity"] == name) for name in SEVERITY_ORDER}
    return {
        "ok": counts["error"] == 0,
        "issues": issues,
        "counts": counts,
        "stats": {
            "words": _word_count(plain_text),
            "citations_linked": len(explicit_ids),
            "citations_numbered": len(cited_numbers),
            "claims": len(plan.get("claims") or []),
            "sections": [{"title": section["title"] or SECTION_NAMES.get(section["key"], "Bagian awal"),
                          "key": section["key"], "words": _word_count(_plain(section["text"]))}
                         for section in sections if section["title"] or section["text"]],
        },
    }
