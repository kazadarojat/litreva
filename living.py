"""Living review updates: rerun saved searches from a new cutoff and keep prior decisions.

Only new records enter the library; screening votes, extraction cells and appraisals on existing
records are never touched. Searches, PRISMA counts and a protocol-history event are recorded.
"""
import copy
from datetime import datetime, timezone
import re
import uuid

import integrity
import review_metrics


def _anchor(now=None):
    if now is None:
        return datetime.now(timezone.utc)
    if callable(now):
        value = now()
    else:
        value = now
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    text = str(value)
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return datetime.now(timezone.utc)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _stamp(now):
    return _anchor(now).isoformat(timespec="seconds")


def parse_cutoff(value):
    """Accept YYYY or YYYY-MM-DD and return (text, year)."""
    text = str(value or "").strip()
    if re.fullmatch(r"\d{4}", text):
        year = int(text)
    elif re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            datetime.strptime(text, "%Y-%m-%d")
        except ValueError as error:
            raise ValueError("Tanggal cutoff tidak valid.") from error
        year = int(text[:4])
    else:
        raise ValueError("Cutoff harus berupa tahun YYYY atau tanggal YYYY-MM-DD.")
    if not 1000 <= year <= 2999:
        raise ValueError("Tahun cutoff di luar jangkauan.")
    return text, year


def _year(value, label, fallback):
    if value in (None, ""):
        return fallback
    text = str(value).strip()
    if not re.fullmatch(r"\d{4}", text) or not 1000 <= int(text) <= 2999:
        raise ValueError(f"{label} harus empat digit.")
    return int(text)


def _title_key(title):
    return "".join(ch for ch in str(title or "").casefold() if ch.isalnum())


def _doi(value):
    import library
    return library._doi(value)


def search_specs(project, selector=None):
    """Saved searches first, then successful search-log rows as a fallback."""
    methods = project.get("methods") or {}
    saved = [item for item in methods.get("savedSearches") or [] if isinstance(item, dict)]
    specs = []
    if saved:
        selected = saved
        if selector not in (None, ""):
            if str(selector).isdigit() and 0 <= int(selector) < len(saved):
                selected = [saved[int(selector)]]
            else:
                selected = [item for item in saved if str(item.get("name") or "").casefold() == str(selector).casefold()]
                if not selected:
                    raise ValueError("Pencarian tersimpan tidak ditemukan.")
        for item in selected:
            session = item.get("session") if isinstance(item.get("session"), dict) else {}
            sources = [str(source) for source in session.get("sources") or [] if str(source or "").strip()]
            strategies = {str(key): str(value) for key, value in (session.get("strategies") or {}).items()
                          if str(value or "").strip()}
            if not sources:
                sources = [source for source in strategies if source]
            if not sources:
                sources = list(dict.fromkeys(
                    row.get("source") for row in methods.get("searches") or []
                    if isinstance(row, dict) and row.get("source") and not row.get("error")))[:6]
            if not sources:
                sources = ["Crossref"]
            query = " ".join(str(session.get("query") or "").split())
            fields = session.get("fields") if isinstance(session.get("fields"), dict) else {}
            if not query and not fields and not strategies:
                continue
            specs.append({"name": str(item.get("name") or "Pencarian tersimpan"), "query": query,
                          "fields": {k: str(v) for k, v in fields.items() if str(v or "").strip()},
                          "strategies": strategies, "sources": list(dict.fromkeys(sources)),
                          "native": session.get("queryStyle") == "source-v2"})
        if not specs:
            raise ValueError("Pencarian tersimpan tidak memiliki kueri untuk dijalankan ulang.")
        return specs
    latest = {}
    for row in methods.get("searches") or []:
        if not isinstance(row, dict) or not row.get("source") or row.get("error"):
            continue
        query = " ".join(str(row.get("query") or "").split())
        fields = row.get("fields") if isinstance(row.get("fields"), dict) else {}
        if query or fields:
            latest[str(row["source"])] = ((query, fields))
    for source, (query, fields) in latest.items():
        specs.append({"name": "Riwayat penelusuran", "query": query,
                      "fields": {k: str(v) for k, v in fields.items() if str(v or "").strip()},
                      "strategies": {}, "sources": [source], "native": False})
    if not specs:
        raise ValueError("Simpan pencarian atau catat penelusuran basis data terlebih dahulu.")
    return specs


def update(project, payload, search_fn, merge_fn=None, now=None):
    """Run saved searches from ``cutoff`` onward and append a living-review record."""
    payload = payload if isinstance(payload, dict) else {}
    cutoff, cutoff_year = parse_cutoff(payload.get("cutoff"))
    stamp = _stamp(now)
    current_year = _anchor(now).year
    year_to = _year(payload.get("year_to"), "Tahun akhir", max(current_year, cutoff_year))
    if year_to < cutoff_year:
        raise ValueError("Tahun akhir tidak boleh sebelum cutoff.")
    specs = search_specs(project, payload.get("search"))
    methods = project.setdefault("methods", {})
    update_id = uuid.uuid4().hex
    queries, errors, per_source, items = [], [], {}, []
    seen_ids, seen_dois, seen_titles = set(), set(), set()
    logs = []
    for spec in specs:
        found_spec = []
        for source in spec["sources"]:
            strategy = spec["strategies"].get(source, "")
            query = strategy or spec["query"]
            fields = {} if strategy else dict(spec["fields"])
            style = "native" if strategy and spec["native"] else ""
            record = {"search": spec["name"], "source": source, "query": query, "query_text": spec["query"],
                      "fields": fields, "style": style, "year_from": cutoff_year, "year_to": year_to,
                      "count": 0, "total": None, "executed": "", "error": ""}
            if not query and not fields:
                record["error"] = "Kueri kosong."
                errors.append(f"{source}: Kueri kosong.")
            else:
                try:
                    response = search_fn(query, [source], cutoff_year, year_to, page=0, fields=fields, style=style)
                    if not isinstance(response, dict):
                        raise ValueError("respons pencarian kosong")
                    source_error = (response.get("errors") or {}).get(source)
                    if source_error:
                        raise ValueError(str(source_error))
                    found = response.get("items") or []
                    record["count"] = len(found) if isinstance(found, list) else 0
                    total = (response.get("totals") or {}).get(source)
                    record["total"] = total if isinstance(total, int) else None
                    record["executed"] = str((response.get("executed") or {}).get(source) or query)[:4000]
                    for item in found if isinstance(found, list) else []:
                        if not isinstance(item, dict) or not item.get("title"):
                            continue
                        paper = copy.deepcopy(item)
                        if not paper.get("id"):
                            paper["id"] = uuid.uuid4().hex
                        paper.setdefault("role", "evidence")
                        origins = paper.setdefault("origins", [])
                        if isinstance(origins, list) and source not in origins:
                            origins.append(source)
                        doi, title_key = _doi(paper.get("doi")), _title_key(paper.get("title"))
                        if paper["id"] in seen_ids or (doi and doi in seen_dois) or (title_key and title_key in seen_titles):
                            continue
                        seen_ids.add(paper["id"])
                        if doi:
                            seen_dois.add(doi)
                        if title_key:
                            seen_titles.add(title_key)
                        items.append(paper)
                        found_spec.append(paper["id"])
                except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
                    record["error"] = str(error)[:200]
                    errors.append(f"{source}: {record['error']}")
            queries.append(record)
            logs.append(record)
            bucket = per_source.setdefault(source, {"count": 0, "total": None, "error": ""})
            bucket["count"] += record["count"]
            if isinstance(record["total"], int):
                bucket["total"] = (bucket["total"] or 0) + record["total"]
            if record["error"]:
                bucket["error"] = record["error"]
    added_ids, matched = [], 0
    if items:
        if merge_fn is not None:
            before = {paper["id"] for paper in project.get("papers") or []}
            targets = merge_fn(project, items) or []
            unique = [ident for ident in dict.fromkeys(targets) if ident]
            added_ids = [ident for ident in unique if ident not in before]
            matched = len(unique) - len(added_ids)
        else:
            existing_ids = {paper.get("id") for paper in project.get("papers") or []}
            existing_dois = {_doi(paper.get("doi")) for paper in project.get("papers") or []} - {""}
            existing_titles = {_title_key(paper.get("title")) for paper in project.get("papers") or []} - {""}
            for paper in items:
                doi, title_key = _doi(paper.get("doi")), _title_key(paper.get("title"))
                if paper["id"] in existing_ids or (doi and doi in existing_dois) or (title_key and title_key in existing_titles):
                    matched += 1
                    continue
                project.setdefault("papers", []).append(paper)
                added_ids.append(paper["id"])
                existing_ids.add(paper["id"])
                if doi:
                    existing_dois.add(doi)
                if title_key:
                    existing_titles.add(title_key)
    added_set = set(added_ids)
    for paper in project.get("papers") or []:
        if paper.get("id") in added_set:
            paper["living_update"] = {"id": update_id, "cutoff": cutoff, "at": stamp, "search": spec_names(specs)}
    if added_ids:
        integrity.capture(project, added_ids, now=stamp)
    lookups = {paper.get("id"): paper for paper in project.get("papers") or []}
    added_records = [{"id": ident, "title": lookups[ident].get("title", ""), "doi": lookups[ident].get("doi", ""),
                      "year": lookups[ident].get("year", ""), "authors": str(lookups[ident].get("authors") or "")[:200]}
                     for ident in added_ids if ident in lookups]
    protocols = methods.get("protocols") or []
    active_version = protocols[-1].get("v") if protocols and isinstance(protocols[-1], dict) else len(protocols)
    if not isinstance(active_version, int):
        active_version = len(protocols) or 0
    metrics = review_metrics.summary(project)
    entry = {
        "id": update_id, "at": stamp, "cutoff": cutoff, "cutoff_year": cutoff_year, "year_to": year_to,
        "saved_searches": [spec["name"] for spec in specs], "sources": [spec["sources"] for spec in specs],
        "queries": queries, "per_source": per_source, "errors": errors[:20],
        "found": len(items), "matched": matched, "added": added_ids, "added_records": added_records,
        "prisma": metrics["records"], "kappa": metrics["kappa"], "protocol_version": active_version,
    }
    for record in logs:
        methods.setdefault("searches", []).append({
            "query": record["query"], "source": record["source"], "fields": record["fields"],
            "year_from": cutoff_year, "year_to": year_to, "offset": 0, "date": stamp,
            "count": record["count"], "executed": record["executed"], "total": record["total"],
            "cursor": None, "living_update": update_id, **({"error": record["error"]} if record["error"] else {}),
        })
    methods.setdefault("protocolHistory", []).append({
        "v": active_version, "at": stamp, "event": "living_update", "update_id": update_id,
        "cutoff": cutoff, "search": ", ".join(spec["name"] for spec in specs),
        "added": len(added_ids), "note": f"Living review update cutoff {cutoff}: "
                                          f"{len(added_ids)} record baru, {matched} sudah ada di pustaka.",
    })
    methods.setdefault("livingReviews", []).append(entry)
    return entry


def spec_names(specs):
    return ", ".join(spec["name"] for spec in specs)


def summary(project):
    methods = project.get("methods") or {}
    updates = [row for row in methods.get("livingReviews") or [] if isinstance(row, dict)]
    return {"updates": len(updates), "latest": updates[-1] if updates else None,
            "protocol_history": methods.get("protocolHistory") or []}
