"""Reference integrity guard: retractions, withdrawals, expressions of concern and corrections.

Crossref's update/relation metadata and OpenAlex's retraction flag are checked per DOI. Results are
cached in ``methods.integrity`` so extraction, synthesis and submission checks can reuse them. A
missing or failed lookup is never treated as "clear".
"""
from collections import Counter
from datetime import datetime, timezone
import re
import urllib.parse

KINDS = ("retracted", "withdrawal", "expression_of_concern", "correction", "concern")
SERIOUS_KINDS = ("retracted", "withdrawal", "expression_of_concern")
DOI_PATTERN = re.compile(r"10\.\d{4,9}/[^\s<>\"\\]+", re.I)
_DEFAULT = object()


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _stamp(value=None):
    if value is None:
        return _now()
    return value() if callable(value) else str(value)


def _doi(value):
    text = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", str(value or "").strip(), flags=re.I)
    return text.rstrip(".,;]}").lower() if DOI_PATTERN.fullmatch(text.rstrip(".,;]}")) else ""


def _kind(raw):
    text = re.sub(r"[^a-z]+", "_", str(raw or "").lower())
    if "retract" in text:
        return "retracted"
    if "withdraw" in text or "removal" in text:
        return "withdrawal"
    if "expression" in text and "concern" in text or text == "concern":
        return "expression_of_concern"
    if "correct" in text or "errat" in text or "corrigend" in text:
        return "correction"
    if "concern" in text:
        return "concern"
    return ""


def _flag(kind, label, source, doi="", url="", date="", raw_type=""):
    doi = _doi(doi)
    if not url:
        url = "https://doi.org/" + doi if doi else ""
    return {"kind": kind, "label": str(label or kind)[:300], "source": source, "doi": doi,
            "url": url, "date": str(date or "")[:40], "raw_type": str(raw_type or "")[:80]}


def _date_from(value):
    if isinstance(value, dict) and value.get("date-parts"):
        parts = (value.get("date-parts") or [[]])[0]
        return "-".join(str(part) for part in parts if part is not None)
    if isinstance(value, dict) and value.get("timestamp"):
        try:
            return datetime.fromtimestamp(int(value["timestamp"]) / 1000, timezone.utc).date().isoformat()
        except (ValueError, TypeError, OSError):
            return ""
    return str(value or "")[:40]


def _relation_target(item):
    if isinstance(item, str):
        return item, ""
    if isinstance(item, dict):
        ident = item.get("id") or item.get("DOI") or item.get("doi") or ""
        return str(ident), str(item.get("id-type") or item.get("type") or "")
    return "", ""


def flags_from_crossref(work):
    """Extract integrity flags from a Crossref work object."""
    if not isinstance(work, dict):
        return []
    flags = []
    own_doi = _doi(work.get("DOI"))
    titles = work.get("title") or []
    title = " ".join(str(part) for part in titles) if isinstance(titles, list) else str(titles)
    title_key = _kind(title.split(":", 1)[0]) if ":" in title else ""
    if title_key:
        flags.append(_flag(title_key, title[:240], "Crossref", own_doi, date=_date_from(work.get("published")),
                           raw_type="title prefix"))
    for entry in work.get("updated-by") or []:
        if not isinstance(entry, dict):
            continue
        kind = _kind(entry.get("type") or entry.get("label"))
        if not kind:
            continue
        target, _ = _relation_target(entry)
        target_doi = _doi(entry.get("DOI") or target)
        date = _date_from(entry.get("updated") or entry.get("created"))
        flags.append(_flag(kind, entry.get("label") or entry.get("type"), "Crossref", target_doi or own_doi,
                           date=date, raw_type=entry.get("type") or ""))
    relation = work.get("relation") or {}
    if isinstance(relation, dict):
        for name, targets in relation.items():
            kind = _kind(name)
            if not kind:
                continue
            for target in targets if isinstance(targets, list) else [targets]:
                ident, ident_type = _relation_target(target)
                target_doi = _doi(ident)
                url = ident if ident.startswith(("http://", "https://")) else ""
                flags.append(_flag(kind, name, "Crossref", target_doi or own_doi, url=url, raw_type=name))
    return _dedupe(flags)


def flags_from_openalex(work):
    """Extract integrity flags from an OpenAlex work object."""
    if not isinstance(work, dict):
        return []
    flags = []
    if work.get("is_retracted") is True:
        doi = _doi(work.get("doi") or (work.get("ids") or {}).get("doi"))
        url = str(work.get("id") or "")
        if not url.startswith(("http://", "https://")):
            url = "https://doi.org/" + doi if doi else ""
        flags.append(_flag("retracted", "Retracted (OpenAlex)", "OpenAlex", doi, url=url, raw_type="is_retracted"))
    if str(work.get("type") or "").lower() in ("retraction", "withdrawal"):
        doi = _doi(work.get("doi") or (work.get("ids") or {}).get("doi"))
        flags.append(_flag(_kind(work.get("type")), work.get("type"), "OpenAlex", doi, url=str(work.get("id") or ""),
                           raw_type=work.get("type") or ""))
    return _dedupe(flags)


def inline_flags(paper):
    """Flags already present on a record from a Crossref/OpenAlex search result."""
    flags = []
    if isinstance(paper.get("integrity_flags"), list):
        for item in paper["integrity_flags"]:
            if isinstance(item, dict) and item.get("kind"):
                flags.append(_flag(item["kind"], item.get("label"), item.get("source") or "Metadata",
                                   item.get("doi") or paper.get("doi") or "", item.get("url") or "",
                                   item.get("date") or "", item.get("raw_type") or ""))
    if paper.get("is_retracted") is True:
        flags.append(_flag("retracted", "Retracted", "OpenAlex", paper.get("doi") or "",
                           raw_type="is_retracted"))
    return _dedupe(flags)


def flags_for(project, paper):
    """Inline flags plus the cached lookup result for one paper."""
    ident = paper.get("id") if isinstance(paper, dict) else None
    record = ((((project or {}).get("methods") or {}).get("integrity") or {}).get("records") or {}).get(ident) or {}
    return _dedupe(list(inline_flags(paper if isinstance(paper, dict) else {})) + list(record.get("flags") or []))


def _dedupe(flags):
    seen, result = set(), []
    for flag in flags:
        if flag["kind"] not in KINDS:
            continue
        key = (flag["kind"], flag["source"].lower(), flag["doi"], flag["label"].lower(), flag["url"])
        if key in seen:
            continue
        seen.add(key)
        result.append(flag)
    result.sort(key=lambda row: (KINDS.index(row["kind"]), row["source"], row["label"]))
    return result


def _default_crossref(doi):
    import library
    return library._crossref("/" + urllib.parse.quote(doi, safe=""))


def _default_openalex(doi):
    import discovery
    url = "https://api.openalex.org/works/https://doi.org/" + urllib.parse.quote(doi, safe="")
    return discovery.get(url, {})


def check_paper(paper, crossref_fetcher=_DEFAULT, openalex_fetcher=_DEFAULT, *, sources=("crossref", "openalex"),
                now=None):
    """Check one paper against the selected sources; failures are reported, never hidden."""
    doi = _doi(paper.get("doi"))
    stamp = _stamp(now)
    if not doi:
        return {"status": "unchecked", "doi": "", "flags": inline_flags(paper), "errors": ["DOI belum tersedia."],
                "sources": [], "checked_at": stamp, "cached": False}
    flags = list(inline_flags(paper))
    errors, succeeded = [], []
    if "crossref" in sources:
        fetch = _default_crossref if crossref_fetcher is _DEFAULT else crossref_fetcher
        try:
            work = fetch(doi)
            if not isinstance(work, dict):
                raise ValueError("respons Crossref kosong")
            flags.extend(flags_from_crossref(work))
            succeeded.append("Crossref")
        except Exception as error:  # noqa: BLE001 - each source failure is reported to the user
            errors.append(f"Crossref: {str(error)[:180]}")
    if "openalex" in sources:
        fetch = _default_openalex if openalex_fetcher is _DEFAULT else openalex_fetcher
        try:
            work = fetch(doi)
            if not isinstance(work, dict):
                raise ValueError("respons OpenAlex kosong")
            flags.extend(flags_from_openalex(work))
            succeeded.append("OpenAlex")
        except Exception as error:  # noqa: BLE001
            errors.append(f"OpenAlex: {str(error)[:180]}")
    flags = _dedupe(flags)
    if flags:
        status = "flagged"
    elif succeeded and errors:
        status = "partial"
    elif succeeded:
        status = "clear"
    else:
        status = "error"
    return {"status": status, "doi": doi, "flags": flags, "errors": errors, "sources": succeeded,
            "checked_at": stamp, "cached": False}


def capture(project, ids=None, now=None):
    """Store flags already present on imported records (no network). Returns captured record ids."""
    methods = project.setdefault("methods", {})
    storage = methods.setdefault("integrity", {})
    storage.setdefault("schema", 1)
    records = storage.setdefault("records", {})
    wanted = set(ids) if ids is not None else None
    captured = []
    for paper in project.get("papers") or []:
        if paper.get("role") == "example" or (wanted is not None and paper["id"] not in wanted):
            continue
        flags = inline_flags(paper)
        if not flags:
            continue
        existing = records.get(paper["id"]) or {}
        combined = _dedupe(list(existing.get("flags") or []) + flags)
        records[paper["id"]] = {
            **existing, "paper_id": paper["id"], "title": paper.get("title", ""),
            "doi": _doi(paper.get("doi")), "status": "flagged", "flags": combined,
            "errors": existing.get("errors") or [], "sources": sorted(
                set(existing.get("sources") or []) | {flag["source"] for flag in flags}),
            "checked_at": existing.get("checked_at") or _stamp(now), "detected_from_metadata": True,
        }
        captured.append(paper["id"])
    return captured


def check_project(project, *, crossref_fetcher=_DEFAULT, openalex_fetcher=_DEFAULT, only_ids=None,
                  force=False, limit=40, sources=("crossref", "openalex"), now=None):
    """Check project papers, reusing cached results unless forced. No DOI is stored as unchecked."""
    methods = project.setdefault("methods", {})
    storage = methods.setdefault("integrity", {})
    storage.setdefault("schema", 1)
    records = storage.setdefault("records", {})
    papers = [paper for paper in project.get("papers") or [] if paper.get("role") != "example"]
    selected = [paper for paper in papers if only_ids is None or paper["id"] in set(only_ids)]
    force = bool(force or only_ids is not None)
    pending = []
    for paper in selected:
        existing = records.get(paper["id"])
        current = _doi(paper.get("doi"))
        reusable = (existing and not force and existing.get("status") in ("clear", "flagged")
                    and existing.get("doi") == current)
        if not reusable:
            pending.append(paper)
    limit = max(1, int(limit or 40))
    batch = pending[:limit]
    processed = 0
    for paper in batch:
        result = check_paper(paper, crossref_fetcher, openalex_fetcher, sources=sources, now=now)
        previous = records.get(paper["id"]) or {}
        if result["status"] == "unchecked" and not result["flags"]:
            continue
        if result["status"] == "error" and previous.get("flags"):
            result["flags"] = _dedupe(list(previous["flags"]) + list(result["flags"]))
        records[paper["id"]] = {
            **result, "paper_id": paper["id"], "title": paper.get("title", ""),
        }
        processed += 1
    storage["checked_at"] = _stamp(now)
    remaining = len(pending) - processed
    return {"processed": processed, "remaining": remaining, **summary(project)}


def summary(project):
    methods = project.get("methods") or {}
    records = (methods.get("integrity") or {}).get("records") or {}
    papers = [paper for paper in project.get("papers") or [] if paper.get("role") != "example"]
    current = {paper["id"]: paper for paper in papers}
    counts = Counter()
    flagged_ids, checked_ids = [], []
    for ident, record in records.items():
        if ident not in current or not isinstance(record, dict):
            continue
        flags = record.get("flags") or []
        if flags:
            flagged_ids.append(ident)
            for kind in {flag.get("kind") for flag in flags if flag.get("kind") in KINDS}:
                counts[kind] += 1
        if record.get("status") in ("clear", "flagged", "partial"):
            checked_ids.append(ident)
    statuses = Counter((record or {}).get("status") for ident, record in records.items()
                       if ident in current and isinstance(record, dict))
    without_doi = [paper for paper in papers if not _doi(paper.get("doi"))]
    with_doi = [paper for paper in papers if _doi(paper.get("doi"))]
    checked = len(checked_ids)
    unchecked = sum(1 for paper in with_doi if paper["id"] not in set(checked_ids))
    return {
        "total_papers": len(papers), "with_doi": len(with_doi), "without_doi": len(without_doi),
        "checked": checked, "unchecked": unchecked, "flagged": len(flagged_ids),
        "clear": sum(1 for ident in checked_ids if not (records.get(ident) or {}).get("flags")),
        "partial": statuses.get("partial", 0), "errors": statuses.get("error", 0),
        "counts": {kind: counts.get(kind, 0) for kind in KINDS},
        "flagged_ids": flagged_ids,
    }
