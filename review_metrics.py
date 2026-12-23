"""Quantitative review metrics: Cohen's kappa and screening/extraction yield.

All calculations are deterministic from data the project already stores. Nothing here calls an AI
provider or invents counts; missing decisions stay missing and are reported as pending.
"""
from collections import Counter
import json
import math

import generation


KAPPA_LABELS = {
    "undefined": "Tidak terdefinisi",
    "poor": "Buruk",
    "slight": "Sangat lemah",
    "fair": "Cukup",
    "moderate": "Sedang",
    "substantial": "Kuat",
    "almost_perfect": "Hampir sempurna",
}


def kappa_interpretation(value):
    if value is None:
        return "undefined"
    value = round(value, 10)
    if value < 0:
        return "poor"
    if value <= 0.20:
        return "slight"
    if value <= 0.40:
        return "fair"
    if value <= 0.60:
        return "moderate"
    if value <= 0.80:
        return "substantial"
    return "almost_perfect"


def cohen_kappa(pairs, categories=None):
    """Cohen's kappa with observed/expected agreement, approximate SE/CI and PABAK.

    ``pairs`` contains one (rater_a, rater_b) decision per unit. Pairs with a missing or empty
    decision are ignored. ``categories`` fixes the category order for reporting.
    """
    clean = []
    for item in pairs or []:
        if isinstance(item, dict):
            first, second = item.get("a", item.get("A")), item.get("b", item.get("B"))
        else:
            try:
                first, second = item
            except (TypeError, ValueError):
                continue
        if first is None or second is None:
            continue
        first, second = str(first).strip(), str(second).strip()
        if not first or not second:
            continue
        clean.append((first, second))
    if not clean:
        return {"n": 0, "agreement": None, "expected": None, "kappa": None, "se": None,
                "ci_low": None, "ci_high": None, "pabak": None, "interpretation": "undefined",
                "categories": [], "table": []}
    n = len(clean)
    observed = sum(a == b for a, b in clean) / n
    names = list(dict.fromkeys([*(str(c) for c in (categories or [])),
                                *(x for pair in clean for x in pair)]))
    first_counts = Counter(a for a, _ in clean)
    second_counts = Counter(b for _, b in clean)
    expected = sum((first_counts[name] / n) * (second_counts[name] / n) for name in names)
    kappa = None if expected >= 1 else (observed - expected) / (1 - expected)
    se = None if kappa is None else math.sqrt(max(0.0, observed * (1 - observed) / (n * (1 - expected) ** 2)))
    cells = Counter(clean)
    return {
        "n": n,
        "agreement": observed,
        "expected": expected,
        "kappa": kappa,
        "se": se,
        "ci_low": None if kappa is None or se is None else kappa - 1.96 * se,
        "ci_high": None if kappa is None or se is None else kappa + 1.96 * se,
        "pabak": 2 * observed - 1,
        "interpretation": kappa_interpretation(kappa),
        "categories": names,
        "table": [{"a": a, "b": b, "count": cells[(a, b)]} for a in names for b in names if cells[(a, b)]],
    }


def manual_kappa(payload):
    """Kappa from a manual NxN matrix (rater A rows, rater B columns) or a list of pairs."""
    if not isinstance(payload, dict):
        raise ValueError("Data kappa tidak valid.")
    if "matrix" in payload:
        matrix, labels = payload.get("matrix"), payload.get("labels")
        if not isinstance(matrix, list) or not 2 <= len(matrix) <= 12 or any(
                not isinstance(row, list) or len(row) != len(matrix) for row in matrix):
            raise ValueError("Matriks harus berbentuk persegi 2–12 kategori.")
        if not isinstance(labels, list) or len(labels) != len(matrix) or any(
                not str(label).strip() for label in labels):
            raise ValueError("Isi label untuk setiap kategori.")
        labels = [str(label).strip()[:80] for label in labels]
        pairs = []
        for row_index, row in enumerate(matrix):
            for column_index, value in enumerate(row):
                if type(value) is not int or value < 0:
                    raise ValueError("Jumlah dalam matriks harus bilangan bulat 0 atau lebih.")
                pairs.extend([(labels[row_index], labels[column_index])] * value)
        if not pairs:
            raise ValueError("Masukkan minimal satu pasangan keputusan.")
        if len(pairs) > 1_000_000:
            raise ValueError("Total pasangan melebihi 1.000.000.")
        return cohen_kappa(pairs, labels)
    if "pairs" in payload:
        raw = payload["pairs"]
        if not isinstance(raw, list) or not 1 <= len(raw) <= 100_000:
            raise ValueError("Masukkan 1–100.000 pasangan keputusan.")
        result = cohen_kappa(raw, payload.get("categories"))
        if not result["n"]:
            raise ValueError("Tidak ada pasangan keputusan yang lengkap.")
        return result
    raise ValueError("Sertakan matrix atau pairs untuk menghitung kappa.")


def screening_kappa(project):
    """Kappa between local reviewers A and B for each screening stage."""
    screen = (project.get("methods") or {}).get("screen") or {}
    result = {}
    for stage in ("abstract", "full"):
        pairs = []
        for key, record in screen.items():
            try:
                _, saved = json.loads(key)
            except (ValueError, TypeError):
                continue
            votes = (record or {}).get("votes") or {}
            first, second = ((votes.get(reviewer) or {}).get("vote") for reviewer in ("A", "B"))
            if saved == stage and first and second:
                pairs.append((first, second))
        if pairs:
            result[stage] = cohen_kappa(pairs, ["include", "exclude", "unavailable"])
    return result


def _vote_reason(methods, paper, stage):
    year = generation.publication_year_check(methods, paper)
    if year and year["verdict"] == "fails":
        return "Publication year outside eligibility"
    record = (methods.get("screen") or {}).get(
        json.dumps([paper["id"], stage], separators=(",", ":"), ensure_ascii=False)) or {}
    for vote in [record.get("resolution")] + list((record.get("votes") or {}).values()):
        if vote and vote.get("reason"):
            return str(vote["reason"])[:300]
    run = ((methods.get("agentic") or {}).get("screening") or {}).get(stage) or {}
    for row in run.get("results") or []:
        if row.get("paper_id") == paper["id"]:
            failed = [f"{item.get('criterion', '')}: {item.get('reason', '')}" for item in row.get("items") or []
                      if item.get("verdict") == "fails"]
            if failed:
                return "; ".join(failed)[:300]
    if paper["id"] in ((methods.get("agentic") or {}).get("unavailable") or {}):
        return "Full text not retrieved"
    return "Alasan belum tercatat"


def _counts(papers, verdicts, statuses):
    tally = Counter()
    for paper in papers:
        value = verdicts.get(paper["id"])
        if value in statuses:
            tally[value] += 1
    return {name: tally.get(name, 0) for name in statuses}


def summary(project):
    """Deterministic review-flow, reliability, extraction and appraisal metrics."""
    import integrity

    methods = project.get("methods") or {}
    raw = [p for p in project.get("papers") or [] if p.get("role") != "example"]
    duplicates = methods.get("duplicateRecords") or {}
    duplicate_count = sum(1 for p in raw if p["id"] in duplicates)
    corpus = [p for p in raw if p["id"] not in duplicates]
    abstract = {p["id"]: generation.screening_vote(methods, p, "abstract") for p in corpus}
    abstract_vote = {ident: value[0] for ident, value in abstract.items()}
    abstract_auto = {ident for ident, value in abstract.items() if value[1]}
    abstract_counts = _counts(corpus, abstract_vote, ("include", "exclude"))
    abstract_counts["pending"] = len(corpus) - abstract_counts["include"] - abstract_counts["exclude"]
    sought = [p for p in corpus if abstract_vote.get(p["id"]) == "include"]
    full = {p["id"]: generation.screening_vote(methods, p, "full") for p in sought}
    full_vote = {ident: value[0] for ident, value in full.items()}
    full_auto = {ident for ident, value in full.items() if value[1]}
    full_counts = _counts(sought, full_vote, ("include", "exclude", "unavailable"))
    full_counts["pending"] = len(sought) - sum(full_counts[key] for key in ("include", "exclude", "unavailable"))
    included_reports = [p for p in sought if full_vote.get(p["id"]) == "include"]
    readable = lambda p: any(str(page or "").strip() for page in p.get("pages") or [])
    retrieved_full = sum(1 for p in sought if readable(p))
    excluded = [p for p in sought if full_vote.get(p["id"]) == "exclude"]
    reasons = Counter(_vote_reason(methods, p, "full") for p in excluded)

    agentic = methods.get("agentic") or {}
    retrieval = agentic.get("retrieval") or {}
    retrieval_counts = Counter((value or {}).get("status") for value in retrieval.values() if isinstance(value, dict))
    columns = [str(column) for column in project.get("columns") or []]
    included_ids = {p["id"] for p in included_reports}
    cells = [cell for cell in project.get("cells") or [] if cell.get("paper_id") in included_ids]
    filled_cells = [cell for cell in cells if str(cell.get("value") or "").strip() and cell.get("status") not in
                    ("not_found", "needs_review", "source_unavailable", "excluded")]
    possible_cells = len(included_reports) * len(columns)
    assessments = [row for row in (methods.get("appraisals") or []) + (methods.get("aiAppraisal") or [])
                   if isinstance(row, dict) and row.get("paper_id") in included_ids]
    appraised_ids = {row["paper_id"] for row in assessments}
    searches = [row for row in methods.get("searches") or [] if isinstance(row, dict)]
    successful_searches = [row for row in searches if row.get("source") and not row.get("error")]
    records_screened = len(corpus)
    inclusion_rate = len(included_reports) / records_screened if records_screened else None
    abstract_rate = abstract_counts["include"] / records_screened if records_screened else None
    assessed = full_counts["include"] + full_counts["exclude"]
    return {
        "records": {
            "raw": len(raw), "duplicates_removed": duplicate_count, "screened": records_screened,
            "abstract_include": abstract_counts["include"], "abstract_exclude": abstract_counts["exclude"],
            "abstract_pending": abstract_counts["pending"],
            "reports_sought": len(sought), "reports_assessed": assessed,
            "full_include": full_counts["include"], "full_exclude": full_counts["exclude"],
            "full_unavailable": full_counts["unavailable"], "full_pending": full_counts["pending"],
            "studies_included": len({str(p.get("study_id") or "").strip().lower() or "publication:" + p["id"]
                                     for p in included_reports}),
            "full_text_readable": retrieved_full,
            "automated_decisions": len(abstract_auto | full_auto),
        },
        "yield": {
            "abstract_include_rate": abstract_rate,
            "full_text_assessed": assessed,
            "inclusion_rate": inclusion_rate,
            "full_text_inclusion_rate": (len(included_reports) / assessed) if assessed else None,
            "nnr": (1 / inclusion_rate) if inclusion_rate else None,
            "nnr_abstract": (records_screened / abstract_counts["include"]) if abstract_counts["include"] else None,
            "exclusion_rate": (abstract_counts["exclude"] / records_screened) if records_screened else None,
        },
        "exclusion_reasons": [{"reason": reason, "count": count} for reason, count in reasons.most_common()],
        "retrieval": {status: count for status, count in sorted(retrieval_counts.items(), key=lambda x: str(x[0]))
                      if status},
        "extraction": {
            "columns": len(columns), "included_reports": len(included_reports),
            "cells_total": len(cells), "cells_filled": len(filled_cells), "cells_possible": possible_cells,
            "coverage": (len(filled_cells) / possible_cells) if possible_cells else None,
            "missing_cells": max(0, possible_cells - len(filled_cells)),
        },
        "appraisal": {
            "included_reports": len(included_reports), "appraised_reports": len(appraised_ids),
            "manual_records": len(methods.get("appraisals") or []),
            "ai_records": len(methods.get("aiAppraisal") or []),
            "coverage": (len(appraised_ids) / len(included_reports)) if included_reports else None,
        },
        "searches": {
            "records": len(searches), "successful": len(successful_searches),
            "with_errors": len([row for row in searches if row.get("error")]),
            "manual": len([row for row in searches if row.get("manual")]),
            "sources": sorted({str(row.get("source")) for row in successful_searches if row.get("source")}),
        },
        "kappa": screening_kappa(project),
        "integrity": integrity.summary(project),
    }
