"""Deterministic citation and bibliography formatting for the library workspace.

The styles mirror the reference list emitted by ``library._word`` so quick-copy,
bibliography previews and Word/PDF exports agree on author, year, title, journal,
volume, issue, pages and DOI formatting.
"""
import re

STYLES = ("existing", "apa", "vancouver", "harvard", "ieee")
AUTHOR_DATE = {"apa", "harvard"}
NUMERIC = {"existing", "vancouver", "ieee"}


def _clean(value):
    return " ".join(str(value or "").split())


def _year(value):
    match = re.search(r"\b(?:1[4-9]\d{2}|20\d{2}|21\d{2})\b", str(value or ""))
    return match.group() if match else ""


def _doi(value):
    value = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", _clean(value), flags=re.I)
    return value.lower() if re.fullmatch(r"10\.\d{4,9}/[^\s<>\"\\]+", value, re.I) else ""


def names(paper):
    if paper.get("author_names"):
        return [entry if entry.get("family") else {"literal": entry.get("literal") or entry.get("name", "")}
                for entry in paper["author_names"] if isinstance(entry, dict)]
    return [{"family": value.split(",", 1)[0].strip(), "given": value.split(",", 1)[1].strip()}
            if "," in value else {"literal": value}
            for value in (part.strip() for part in str(paper.get("authors") or "").split(";")) if value]


def short_author(paper):
    others = [entry.get("family") or entry.get("literal") or "" for entry in names(paper)]
    others = [name for name in others if name]
    if not others:
        return _clean(paper.get("title")) or "—"
    if len(others) == 2:
        return " & ".join(others)
    return others[0] + (" et al." if len(others) > 2 else "")


def _author_text(author, style):
    if not author.get("family"):
        return author.get("literal") or "—"
    initials = [part[0] for part in re.findall(r"[^\W\d_]+", author.get("given") or "")]
    if style == "apa":
        return author["family"] + (", " + " ".join(part + "." for part in initials) if initials else "")
    if style == "harvard":
        return author["family"] + (", " + "".join(part + "." for part in initials) if initials else "")
    if style == "ieee":
        return " ".join([part + "." for part in initials] + [author["family"]])
    return author["family"] + (" " + "".join(initials) if initials else "")


def _labels(papers, style):
    """Author-year labels with a/b suffixes when the same author and year repeat."""
    if style not in AUTHOR_DATE:
        return {}
    entries = sorted(papers, key=lambda paper: (short_author(paper).casefold(), _year(paper.get("year")) or "",
                                                _clean(paper.get("title")).casefold(), paper["id"]))
    counts, result, seen = {}, {}, {}
    def base_year(paper):
        return _year(paper.get("year")) or "n.d."
    def key(paper):
        return (short_author(paper).casefold(), base_year(paper))
    for paper in entries:
        counts[key(paper)] = counts.get(key(paper), 0) + 1
    for paper in entries:
        current = key(paper)
        year = current[1]
        if counts[current] > 1:
            position = seen.get(current, 0)
            seen[current] = position + 1
            letters = ""
            value = position
            while True:
                letters = chr(ord("a") + value % 26) + letters
                value = value // 26 - 1
                if value < 0:
                    break
            year += letters
        result[paper["id"]] = {"short": short_author(paper), "year": year}
    return result


def _numbered(papers, numbered=None):
    if isinstance(numbered, dict):
        return {paper["id"]: int(numbered.get(paper["id"]) or index)
                for index, paper in enumerate(papers, 1)}
    ids = list(numbered or [])
    position = {ident: index for index, ident in enumerate(ids, 1)}
    return {paper["id"]: position.get(paper["id"], index) for index, paper in enumerate(papers, 1)}


def in_text(papers, style="apa", numbered=None):
    papers = list(papers)
    if not papers:
        return ""
    if style in AUTHOR_DATE:
        labels = _labels(papers, style)
        ordered = sorted(papers, key=lambda paper: (labels[paper["id"]]["short"].casefold(),
                                                   labels[paper["id"]]["year"].casefold(), paper["id"]))
        return "(" + "; ".join(f"{labels[paper['id']]['short']}, {labels[paper['id']]['year']}" for paper in ordered) + ")"
    numbers = _numbered(papers, numbered)
    return "[" + ", ".join(str(numbers[paper["id"]]) for paper in papers) + "]"


def reference_entry(paper, style="apa", index=1, year_override=None):
    authors = names(paper)
    title = _clean(paper.get("title")).rstrip(".")
    year = _clean(year_override) or _year(paper.get("year")) or "n.d."
    journal = _clean(paper.get("journal"))
    volume, issue, pages = (_clean(paper.get(field)) for field in ("volume", "issue", "pagination"))
    doi = _doi(paper.get("doi"))
    people = [_author_text(author, style) for author in authors]
    if style == "apa":
        if len(people) > 20:
            show = ", ".join(people[:19]) + ", … " + people[-1]
        elif len(people) > 2:
            show = ", ".join(people[:-1]) + ", & " + people[-1]
        elif len(people) == 2:
            show = ", ".join(people[:-1]) + " & " + people[-1]
        else:
            show = people[0] if people else ""
        text = (show.rstrip(".") + ". " if show else "") + f"({year}). {title}. "
        if journal or volume:
            text += ", ".join(part for part in (journal, volume) if part)
        text += (f"({issue})" if issue else "") + (f", {pages}" if pages else "")
        text += ("." if journal or volume else "") + (f" https://doi.org/{doi}" if doi else "")
        return text.strip()
    if style == "harvard":
        show = ", ".join(people[:-1]) + " and " + people[-1] if len(people) > 1 else (people[0] if people else "")
        text = (show + " " if show else "") + f"({year}) ‘{title}’"
        if journal:
            text += ", " + journal
        text += (f", {volume}" if volume else "") + (f"({issue})" if issue else "")
        text += (f", pp. {pages}" if pages else "") + "."
        if doi:
            text += f" doi: {doi}."
        return text.strip()
    if style == "ieee":
        text = f"[{index}] " + (", ".join(people) + ", " if people else "") + f"“{title},” "
        if journal:
            text += journal + ", "
        text += ((f"vol. {volume}, " if volume else "") + (f"no. {issue}, " if issue else "")
                 + (f"pp. {pages}, " if pages else "") + year + (f", doi: {doi}" if doi else "") + ".")
        return text.strip()
    if style == "vancouver":
        publication = year + (f";{volume}" if volume else "") + (f"({issue})" if issue else "") + (f":{pages}" if pages else "")
        text = f"{index}. " + " ".join(part + "." for part in (", ".join(people), title, journal, publication) if part)
        if doi:
            text += f" doi:{doi}"
        return text.strip()
    citation = ". ".join(part for part in (_clean(paper.get("authors")), _year(paper.get("year")), title, journal) if part)
    if doi:
        citation += ". https://doi.org/" + doi
    return f"[{index}] {citation}"


def bibliography_entries(papers, style="apa", numbered=None):
    papers = list(papers)
    if not papers:
        return []
    numbers = _numbered(papers, numbered)
    if style in AUTHOR_DATE:
        labels = _labels(papers, style)
        ordered = sorted(papers, key=lambda paper: (labels[paper["id"]]["short"].casefold(),
                                                   labels[paper["id"]]["year"].casefold(),
                                                   _clean(paper.get("title")).casefold(), paper["id"]))
    else:
        labels = {}
        ordered = sorted(papers, key=lambda paper: numbers[paper["id"]])
    return [{"id": paper["id"], "index": numbers[paper["id"]],
             "text": reference_entry(paper, style, numbers[paper["id"]],
                                     labels[paper["id"]]["year"] if labels else None)} for paper in ordered]


def bibliography(papers, style="apa", numbered=None):
    return "\n".join(entry["text"] for entry in bibliography_entries(papers, style, numbered))
