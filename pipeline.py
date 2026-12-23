"""Run a systematic review from stored protocol to draft, stopping where the author must decide.

Every step saves into the project and skips finished work, so a stopped run continues
where it left off. Results use the same records as the browser tools.
"""
import copy
import hashlib
import json
from datetime import datetime, timezone

import generation
import intelligence
import library
import manuscript
import review_tools

SECTIONS = {
    "abstract": ("Abstrak", "Abstract", 180),
    "introduction": ("Pendahuluan", "Introduction", 650),
    "methods": ("Metode", "Methods", 750),
    "results": ("Hasil", "Results", 750),
    "discussion": ("Pembahasan", "Discussion", 1000),
    "conclusion": ("Kesimpulan", "Conclusion", 200),
}
# The abstract is written last so it can summarise the other sections.
WRITING_ORDER = ("introduction", "methods", "results", "discussion", "conclusion", "abstract")
BATCH = 25
GENERIC_COLUMNS = ["Temuan utama", "Metode"]
STANDARD_COLUMNS = {
    False: ["Desain", "Populasi", "Intervensi atau paparan", "Pembanding", "Luaran", "Waktu ukur", "Temuan utama", "Keterbatasan"],
    True: ["Design", "Population", "Intervention or exposure", "Comparator", "Outcome", "Follow-up", "Main findings", "Limitations"],
}
FAILURE_LIMIT = 3


class Blocked(Exception):
    """The run needs the author before it can continue."""

    def __init__(self, stage, message, items=()):
        super().__init__(message)
        self.stage, self.message, self.items = stage, message, list(items)


class Paused(Exception):
    pass


def now():
    return datetime.now(timezone.utc).isoformat()


def options(value):
    value = value if isinstance(value, dict) else {}
    criteria = value.get("criteria")
    criteria = [line.strip() for line in criteria if isinstance(line, str) and line.strip()] if isinstance(criteria, list) else []
    if not 1 <= len(criteria) <= 12 or any(len(line) > 240 for line in criteria):
        raise ValueError("Isi 1–12 kriteria inklusi, satu per baris, maksimal 240 karakter.")
    limit = value.get("maxPerSource", 200)
    if type(limit) is not int or not 20 <= limit <= 1000:
        raise ValueError("Batas rekaman per basis data harus 20–1000.")
    framework = value.get("framework") or ""
    if framework and framework not in review_tools.DOMAINS:
        raise ValueError("Pilih instrumen risiko bias yang tersedia.")
    return {"criteria": criteria, "maxPerSource": limit, "framework": framework,
            "outcome": str(value.get("outcome") or "").strip()[:300],
            "finalizeUnretrieved": value.get("finalizeUnretrieved") is True,
            "skipFailedSources": value.get("skipFailedSources") is True}


class Run:
    """``env`` supplies storage and network access:

    load() -> project; update(change, pdfs) -> project; merge(project, records);
    search(...); retrieve(paper); official() -> team decisions or None;
    excluded() -> ids excluded by the team; stopped() -> bool.
    """

    def __init__(self, env, settings):
        self.env, self.settings = env, settings
        self.failures, self.last_error = 0, ""

    # -- bookkeeping -------------------------------------------------------
    def check(self):
        if self.env.stopped():
            raise Paused()

    def note(self, stage, message):
        def change(project):
            state = project["methods"].setdefault("pipeline", {})
            state.update(stage=stage, message=message, updated=now())
            state["log"] = (state.get("log") or [])[-59:] + [{"at": now(), "text": message}]
        return self.env.update(change)

    def attempt(self, call):
        """Run one AI request. A provider that keeps failing stops the run."""
        try:
            result = call()
        except ValueError as error:
            self.failures, self.last_error = self.failures + 1, str(error)
            if self.failures >= FAILURE_LIMIT:
                raise Blocked("provider", "Penyedia AI gagal berulang kali. " + str(error)) from None
            return None
        self.failures = 0
        return result

    def papers(self, project):
        duplicates = project["methods"].get("duplicateRecords") or {}
        excluded = self.env.excluded()
        return [p for p in project["papers"] if p.get("role") != "example" and not p.get("excluded")
                and p["id"] not in duplicates and p["id"] not in excluded]

    def vote(self, project, paper, stage):
        return generation.screening_vote(project["methods"], paper, stage, self.env.official())[0]

    def included(self, project, stage):
        return [p for p in self.papers(project) if self.vote(project, p, stage) == "include"]

    # -- search ------------------------------------------------------------
    def search(self):
        while True:
            project = self.env.load()
            session = project["methods"].get("discoverySession") or {}
            pending = session.get("next") or {}
            if not pending:
                return
            self.check()
            source, page = next(iter(pending.items()))
            fetched = sum(row.get("count") or 0 for row in project["methods"].get("searches") or []
                          if row.get("source") == source and not row.get("manual"))
            if fetched >= self.settings["maxPerSource"]:
                self.finish_source(source, truncated=True)
                continue
            self.note("search", f"Menelusuri {source}, halaman {page + 1}")
            cursor = (session.get("cursors") or {}).get(source) or None
            try:
                result = self.env.search(session["query"], [source], None, None, page, cursor=cursor,
                                         style="structured" if session.get("queryStyle") else "")
                error = result["errors"].get(source)
            except (OSError, ValueError, RuntimeError) as problem:
                result, error = None, str(problem)
            if error:
                if not self.settings["skipFailedSources"]:
                    raise Blocked("search", f"{source} belum dapat ditelusuri: {error} Lanjutkan untuk mencoba lagi, "
                                            "atau centang lewati sumber yang gagal.")
                self.finish_source(source, error=error)
                continue
            self.save_page(source, page, cursor, result)

    def finish_source(self, source, truncated=False, error=""):
        def change(project):
            session = project["methods"]["discoverySession"]
            session["next"].pop(source, None)
            if truncated:
                session.setdefault("truncated", {})[source] = self.settings["maxPerSource"]
            if error:
                project["methods"].setdefault("searches", []).append(
                    {"query": session["query"], "source": source, "date": now(), "count": 0, "offset": 0, "error": error})
        self.env.update(change)

    def save_page(self, source, page, cursor, result):
        def change(project):
            session = project["methods"]["discoverySession"]
            count = result["counts"].get(source, 0)
            self.env.merge(project, result["items"])
            project["methods"].setdefault("searches", []).append(
                {"query": session["query"], "executed": result.get("executed", {}).get(source, session["query"]),
                 "source": source, "date": now(), "count": count, "offset": page,
                 **({"total": result["totals"][source]} if source in (result.get("totals") or {}) else {})})
            following = (result.get("cursors") or {}).get(source)
            more = bool(following) if source in (result.get("cursors") or {}) else count == 20
            if following:
                session.setdefault("cursors", {})[source] = following
            else:
                (session.get("cursors") or {}).pop(source, None)
            if count and more and following != (cursor or object()):
                session["next"][source] = page + 1
            else:
                session["next"].pop(source, None)
            known = {item.get("id") for item in session.get("items") or []}
            session.setdefault("items", []).extend(item for item in result["items"] if item.get("id") not in known)
        self.env.update(change)

    # -- screening ---------------------------------------------------------
    def records(self, project, stage):
        """Saved Override results that still match the criteria and source text."""
        run = ((project["methods"].get("agentic") or {}).get("screening") or {}).get(stage) or {}
        if run.get("criteria") != self.settings["criteria"]:
            return {}
        by_id = {p["id"]: p for p in project["papers"]}
        return {row["paper_id"]: row for row in run.get("results") or []
                if row.get("paper_id") in by_id and row.get("appliedBy") == "agent_override"
                and row.get("sourceKey") == generation.source_key(by_id[row["paper_id"]], stage)}

    def save_screening(self, stage, rows):
        def change(project):
            screening = project["methods"]["agentic"].setdefault("screening", {})
            run = screening.get(stage) or {}
            saved = {row["paper_id"]: row for row in run.get("results") or []} \
                if run.get("criteria") == self.settings["criteria"] else {}
            by_id = {p["id"]: p for p in project["papers"]}
            for row in rows:
                saved[row["paper_id"]] = {**row, "appliedBy": "agent_override", "appliedAt": now(),
                                          "sourceKey": generation.source_key(by_id[row["paper_id"]], stage)}
            record = {"criteria": self.settings["criteria"], "stage": stage, "results": list(saved.values()), "at": now()}
            screening[stage] = record
            project["methods"]["screeningAi"] = record
        self.env.update(change)

    def screen_abstracts(self):
        for _ in range(2):
            project = self.env.load()
            done = self.records(project, "abstract")
            queue = [p for p in self.papers(project) if p["id"] not in done and (p.get("title") or p.get("abstract"))
                     and not self.vote(project, p, "abstract")]
            for start in range(0, len(queue), BATCH):
                self.check()
                batch = queue[start:start + BATCH]
                self.note("screening", f"Menyeleksi judul dan abstrak {start + 1}–{start + len(batch)} dari {len(queue)}")
                rows = self.attempt(lambda: intelligence.assess_abstract_batch(batch, self.settings["criteria"]))
                if rows:
                    self.save_screening("abstract", rows)
        project = self.env.load()
        left = [p for p in self.papers(project) if not self.vote(project, p, "abstract")]
        if left:
            raise Blocked("screening", f"{len(left)} rekaman belum punya keputusan judul dan abstrak. "
                          "Putuskan di Seleksi studi atau lanjutkan untuk mencoba lagi. " + self.last_error,
                          [p["title"] for p in left[:50]])

    def retrieve(self):
        project = self.env.load()
        queue = [p for p in self.included(project, "abstract")
                 if not any(str(page or "").strip() for page in p.get("pages") or [])]
        failures = 0
        for number, paper in enumerate(queue, 1):
            self.check()
            agent = self.env.load()["methods"]["agentic"]
            prior = (agent.get("retrieval") or {}).get(paper["id"]) or {}
            tried = prior.get("status") == "needs_access" and prior.get("version") == library.PDF_RETRIEVAL_VERSION
            if tried and (paper["id"] in (agent.get("unavailable") or {}) or not self.settings["finalizeUnretrieved"]):
                continue
            parsed = raw = None
            if tried:
                status = {**prior, "confirmed_unretrieved_at": now()}
            else:
                self.note("retrieval", f"Mencari teks lengkap {number} dari {len(queue)}: {paper['title'][:120]}")
                status, parsed, raw = self.env.retrieve(paper)
                status["at"] = now()
                if status.get("status") == "retry":
                    status["retries"] = int(prior.get("retries") or 0) + 1
            self.save_retrieval(paper["id"], status, parsed, raw)
            failures = failures + 1 if status["status"] in {"retry", "blocked_by_source"} else 0
            if failures >= FAILURE_LIMIT:
                raise Blocked("retrieval", "Pengambilan teks lengkap gagal berulang kali. Tidak diubah menjadi laporan "
                              "tidak diperoleh. Periksa koneksi atau unggah PDF, lalu lanjutkan.", self.retrieval_report())
        project = self.env.load()
        records = project["methods"]["agentic"].get("retrieval") or {}
        problems = [paper for paper in self.included(project, "abstract")
                    if not any(str(page or "").strip() for page in paper.get("pages") or [])
                    and (records.get(paper["id"]) or {}).get("status") in {"retry", "blocked_by_source"}]
        if problems:
            raise Blocked("retrieval", "Ada kegagalan sumber saat mengambil teks lengkap. Coba lagi atau unggah PDF; "
                          "kegagalan ini bukan keputusan kelayakan studi.", self.retrieval_report())

    def retrieval_report(self):
        project = self.env.load()
        records = (project["methods"]["agentic"].get("retrieval") or {})
        counts = {}
        for paper in self.included(project, "abstract"):
            row = records.get(paper["id"]) or {}
            if not row or any(str(page or "").strip() for page in paper.get("pages") or []):
                continue
            for attempt in row.get("attempts") or [{"provider": "Teks lengkap", "detail": row.get("detail", "")}]:
                key = (attempt.get("provider", "Sumber"), attempt.get("detail") or attempt.get("result", ""))
                counts[key] = counts.get(key, 0) + 1
        return [f"{provider}: {count} laporan · {detail}" for (provider, detail), count in counts.items()]

    def save_retrieval(self, ident, status, parsed, raw):
        def change(project):
            agent = project["methods"]["agentic"]
            agent.setdefault("retrieval", {})[ident] = status
            if parsed:
                paper = next(p for p in project["papers"] if p["id"] == ident)
                for key in ("pages", "table_blocks"):
                    if key in parsed:
                        paper[key] = parsed[key]
                (agent.get("unavailable") or {}).pop(ident, None)
                library.clear_manual_pdf(agent, ident)
            elif self.settings["finalizeUnretrieved"] and status["status"] == "needs_access":
                agent.setdefault("unavailable", {})[ident] = now()
                library.clear_manual_pdf(agent, ident)
            else:
                (agent.get("unavailable") or {}).pop(ident, None)
                if status.get("status") in library.MANUAL_PDF_STATUSES:
                    library.mark_manual_pdf(agent, ident, status, now())
                else:
                    library.clear_manual_pdf(agent, ident)
        self.env.update(change, [(ident, raw)] if parsed else [])

    def screen_full_texts(self):
        project = self.env.load()
        done = self.records(project, "full")
        queue = [p for p in self.included(project, "abstract")
                 if p["id"] not in done and not self.vote(project, p, "full") and any(p.get("pages") or [])]
        for number, paper in enumerate(queue, 1):
            self.check()
            self.note("eligibility", f"Menilai teks lengkap {number} dari {len(queue)}: {paper['title'][:120]}")
            items = self.attempt(lambda: intelligence.assess_screening(paper, self.settings["criteria"], "full"))
            if items is not None:
                self.save_screening("full", [{"paper_id": paper["id"], "title": paper["title"],
                                              "stage": "full", "items": items}])
        project = self.env.load()
        pending = [p for p in self.included(project, "abstract") if not self.vote(project, p, "full")]
        if not pending:
            return
        missing = [p for p in pending if not any(p.get("pages") or [])]
        if missing:
            raise Blocked("upload", f"{len(missing)} laporan belum punya teks lengkap. Unggah PDF di Pustaka pada laporan "
                          "yang ditandai perlu unggah manual, atau centang tandai tidak diperoleh, lalu lanjutkan.",
                          [p["title"] for p in missing[:100]])
        raise Blocked("eligibility", f"{len(pending)} laporan memerlukan keputusan Anda. Periksa di Seleksi studi "
                      "(dan tahun publikasi di Pustaka), lalu lanjutkan. " + self.last_error,
                      [p["title"] for p in pending[:100]])

    # -- appraisal and extraction -------------------------------------------
    def appraise(self):
        project = self.env.load()
        methods = project["methods"]
        assessed = {row.get("paper_id") for row in (methods.get("appraisals") or []) + (methods.get("aiAppraisal") or [])}
        queue = [p for p in self.included(project, "full") if p["id"] not in assessed]
        if not queue:
            return
        framework, outcome = self.settings["framework"], self.settings["outcome"]
        if not (framework and outcome):
            raise Blocked("appraisal", "Pilih instrumen risiko bias dan isi luaran, lalu lanjutkan.")
        for number, paper in enumerate(queue, 1):
            self.check()
            self.note("appraisal", f"Menilai risiko bias {number} dari {len(queue)}: {paper['title'][:120]}")
            result = self.attempt(lambda: review_tools.appraisal(paper, framework, outcome, True))
            if result is None:
                continue
            entry = {"paper_id": paper["id"], "title": paper["title"], "framework": framework, "outcome": outcome,
                     "items": result["items"], "model": result["model"], "version": "Telaah domain AI · Override",
                     "source": "agent_override", "at": now()}
            self.env.update(lambda state: state["methods"].setdefault("aiAppraisal", []).append(entry))
        project = self.env.load()
        methods = project["methods"]
        assessed = {row.get("paper_id") for row in (methods.get("appraisals") or []) + (methods.get("aiAppraisal") or [])}
        left = [p["title"] for p in queue if p["id"] not in assessed]
        if left:
            raise Blocked("appraisal", f"{len(left)} studi belum dinilai. Lanjutkan untuk mencoba lagi atau nilai sendiri. "
                          + self.last_error, left[:50])

    def extract(self):
        def standard(project):
            if project["columns"] == GENERIC_COLUMNS and not project["cells"]:
                english = manuscript.english(project)
                project["columns"] = list(STANDARD_COLUMNS[english])
        self.env.update(standard)
        project = self.env.load()
        matrix = project["methods"].get("matrixColumns") or {}
        cells = {(c["paper_id"], c["column"]): c for c in project["cells"]}

        def finished(cell):
            return cell and (cell.get("manual") or cell.get("fulltext")
                             or (cell.get("status") == "found" and cell.get("page") is not None))

        queue = [(p, column) for p in self.included(project, "full") for column in project["columns"]
                 if not finished(cells.get((p["id"], column)))]
        for number, (paper, column) in enumerate(queue, 1):
            self.check()
            self.note("extraction", f"Mengekstraksi {number} dari {len(queue)}: {column} · {paper['title'][:100]}")
            cell = self.attempt(lambda: intelligence.extract({**paper, "abstract": ""},
                                                             {**matrix.get(column, {}), "name": column}, True))
            if cell is None:
                continue
            self.save_cell({**cell, "fulltext": True})

    def save_cell(self, cell):
        def change(project):
            key = (cell["paper_id"], cell["column"])
            old = next((c for c in project["cells"] if (c["paper_id"], c["column"]) == key), None)
            if old and old.get("manual"):
                old["proposal"] = cell
            elif not old or cell.get("status") == "found" or not old.get("quote"):
                project["cells"] = [c for c in project["cells"] if c is not old] + [cell]
        self.env.update(change)

    # -- writing -------------------------------------------------------------
    def write(self):
        project = self.env.load()
        view = copy.deepcopy(project)
        excluded = self.env.excluded()
        for paper in view["papers"]:
            if paper["id"] in excluded:
                paper["excluded"] = True
        try:
            empty = generation.writing_corpus(view, self.env.official(), allow_empty=True)
        except ValueError as error:
            raise Blocked("extraction", str(error) + " Periksa Matriks bukti, lalu lanjutkan.") from None
        english = manuscript.english(view)
        if empty is not None:
            self.publish(intelligence.empty_screening_draft(view, empty)["text"], [], output_kind="selection_report")
            return ["Tidak ada studi yang disertakan. Yang disusun hanya laporan seleksi."]
        fingerprint = hashlib.sha256(json.dumps(
            [view["question"], intelligence._valid_cells(view)[1]]
            + [view["methods"].get(key) for key in ("searches", "aiAppraisal", "appraisals", "meta")]
            + [view["methods"]["agentic"].get(key) for key in ("screening", "unavailable")],
            sort_keys=True, ensure_ascii=False).encode("utf-8", "surrogatepass")).hexdigest()
        saved = (project["methods"].get("pipeline") or {}).get("sections") or {}
        written = {key: row for key, row in saved.items() if row.get("fingerprint") == fingerprint}
        for key in WRITING_ORDER:
            if key in written:
                continue
            self.check()
            heading = SECTIONS[key][1 if english else 0]
            self.note("writing", f"Menulis {heading}")
            request = {**view, "outline": heading, "draft": self.assemble(view, written, english)[0]}
            try:
                document = intelligence.draft(request, True, agentic_live=True)
            except ValueError as error:
                raise Blocked("writing", f"{heading} belum tersusun: {error} Bagian sebelumnya sudah tersimpan.") from None
            parsed = self.parse(document["text"], view["name"], heading)
            document, parsed = self.lengthen(request, view["name"], heading, key, document, parsed)
            written[key] = {**parsed, "claims": document["claims"], "fingerprint": fingerprint}
            text, claims = self.assemble(view, written, english)
            self.publish(text, claims, key, written[key])
        self.verify()
        return self.shortfalls(written, english)

    def lengthen(self, request, title, heading, key, document, parsed):
        """Ask once for more depth when a section is far below its target; keep the longer text."""
        minimum = intelligence.fullpaper_spec(heading)["minimum"]
        words = len(parsed["text"].split())
        if key == "abstract" or words >= minimum * .7 or len(document["claims"]) < 3:
            return document, parsed
        self.check()
        self.note("writing", f"Memperdalam {heading} ({words} dari target {minimum} kata)")
        try:
            longer = intelligence.draft(request, True, agentic_live=True, note=(
                f"The previous version of this section had {words} words; the target is at least {minimum}. Develop "
                "comparison, explanation and limits of the findings only where the supplied evidence supports it. "
                "Never pad or repeat. Staying short is correct when evidence is insufficient."))
        except ValueError:
            return document, parsed
        again = self.parse(longer["text"], title, heading)
        return (longer, again) if len(again["text"].split()) > words else (document, parsed)

    def verify(self):
        """Check every cited sentence against its quotes, after the draft is safely stored."""
        pending = intelligence.pending_claims(self.env.load())
        texts = list(dict.fromkeys(c["text"] for c in pending))
        for start in range(0, len(texts), 15):
            self.check()
            batch = [c for c in pending if c["text"] in texts[start:start + 15]]
            self.note("verification", f"Memeriksa dukungan klaim {start + 1}–{min(start + 15, len(texts))} dari {len(texts)}")
            self.attempt(lambda: intelligence.verify_claims(batch))
            checked = {intelligence.claim_key(c): c["support"] for c in batch if c.get("support")}
            if checked:
                def change(project):
                    for claim in project["claims"]:
                        if intelligence.claim_key(claim) in checked:
                            claim["support"] = checked[intelligence.claim_key(claim)]
                self.env.update(change)

    def support_report(self, project):
        verdicts = {}
        for claim in project["claims"]:
            if claim.get("text") and claim["text"] in project["draft"]:
                verdicts[claim["text"]] = (claim.get("support") or {}).get("verdict")
        if not verdicts:
            return []
        count = list(verdicts.values()).count
        result = [f"Dukungan klaim menurut AI: {count('supported')} didukung, {count('partial')} sebagian, "
                  f"{count('unsupported')} tidak didukung, {count(None)} belum diperiksa (halaman Sintesis & klaim)."]
        weak = [text for text, verdict in verdicts.items() if verdict == "unsupported"]
        return result + ["Tidak didukung: " + text[:220] for text in weak[:5]]

    def parse(self, text, title, heading):
        title_block = str(title) + "\n\n"
        body = text[len(title_block):] if text.startswith(title_block) else text
        references = ""
        for label in ("References", "Daftar pustaka"):
            marker = "\n\n" + label + "\n"
            if marker in body:
                body, references = body.rsplit(marker, 1)
                break
        content = body[len(heading) + 1:] if body.startswith(heading + "\n") else body
        return {"heading": heading, "text": content.strip(),
                "references": [line for line in references.splitlines() if line.strip()]}

    def assemble(self, project, written, english):
        parts = [str(project.get("name") or project.get("question"))]
        references, claims = {}, []
        for key in SECTIONS:
            row = written.get(key)
            if not row:
                continue
            parts.append(row["heading"] + "\n" + row["text"])
            claims.extend(c for c in row["claims"] if c not in claims)
            for line in row["references"]:
                references[int(line[1:line.index("]")])] = line
        if references:
            parts.append(("References" if english else "Daftar pustaka") + "\n"
                         + "\n".join(references[n] for n in sorted(references)))
        return "\n\n".join(parts), claims

    def publish(self, text, claims, key=None, section=None, output_kind="draft"):
        def change(project):
            state = project["methods"].setdefault("pipeline", {})
            state["outputKind"] = output_kind
            # Text the author typed or edited goes to the version history first.
            if project["draft"].strip() and project["draft"] not in (state.get("output"), text):
                project["history"].append({"text": project["draft"], "at": now()})
            project["draft"] = state["output"] = text
            # Keep verdicts already given to unchanged claims.
            checked = {intelligence.claim_key(c): c for c in project["claims"] if c.get("support")}
            fresh = [checked.get(intelligence.claim_key(c), c) for c in claims]
            keys = {intelligence.claim_key(c) for c in fresh}
            kept = [c for c in project["claims"]
                    if c.get("text") and c["text"] in text and intelligence.claim_key(c) not in keys]
            project["claims"] = kept + fresh
            if key:
                state.setdefault("sections", {})[key] = section
                project["ai_history"].append({"at": now(), "action": "Alur otomatis · " + section["heading"],
                                              "model": intelligence.provider_info()["model"]})
        self.env.update(change)

    def shortfalls(self, written, english):
        result = []
        for key, (_, _, minimum) in SECTIONS.items():
            row = written[key]
            words = len(row["text"].split())
            if words < minimum:
                result.append(f"{row['heading']}: {words} kata, target minimum {minimum}.")
        return result

    # -- orchestration -------------------------------------------------------
    def report(self, shortfalls):
        project = self.env.load()
        methods = project["methods"]
        result = self.support_report(project) + list(shortfalls) + self.retrieval_report()
        for source, limit in ((methods.get("discoverySession") or {}).get("truncated") or {}).items():
            result.append(f"{source}: penelusuran berhenti pada batas {limit} rekaman, belum semua hasil diambil.")
        failed = sorted({row["source"] for row in methods.get("searches") or [] if row.get("error")}
                        - {row["source"] for row in methods.get("searches") or [] if row.get("count")})
        if failed:
            result.append("Basis data tanpa hasil karena gagal: " + ", ".join(failed) + ".")
        statements = (methods.get("manuscript") or {}).get("statements") or {}
        if sum(bool(str(value).strip()) for value in statements.values()) < 6:
            result.append("Deklarasi penulis belum lengkap (halaman Manuskrip).")
        if "prisma" not in (methods.get("manuscriptFigures") or {}):
            result.append("Diagram PRISMA belum ditambahkan ke ekspor (halaman Diagram PRISMA).")
        result.append("Periksa keputusan seleksi, angka ekstraksi, penilaian bias, dan setiap klaim sebelum mengirim.")
        return result

    def execute(self):
        def adopt(project):
            agent = project["methods"].setdefault("agentic", {})
            agent["criteria"] = self.settings["criteria"]
            agent.setdefault("screening", {})
        self.env.update(adopt)
        self.search()
        if not self.papers(self.env.load()):
            raise Blocked("search", "Belum ada referensi. Impor sumber di Pustaka atau jalankan pencarian, lalu lanjutkan.")
        self.screen_abstracts()
        self.retrieve()
        self.screen_full_texts()
        self.appraise()
        self.extract()
        return self.report(self.write())


def run(env, settings):
    """Advance the project as far as possible and record why it stopped."""
    job = Run(env, settings)

    def finish(status, message, items=(), stage=None):
        def change(project):
            state = project["methods"].setdefault("pipeline", {})
            state.update(status=status, message=message, items=list(items), updated=now())
            if stage:
                state["stage"] = stage
        env.update(change)

    try:
        items = job.execute()
        if env.load()["methods"]["pipeline"].get("outputKind") == "selection_report":
            finish("selection_report", "Hanya laporan seleksi tersedia; tidak ada studi untuk sintesis atau meta-analisis. "
                   "Ini bukan fullpaper siap submit.", items, "done")
        else:
            finish("done", "Draf selesai disusun. Lanjutkan dengan pemeriksaan di bawah.", items, "done")
    except Paused:
        finish("paused", "Dijeda. Hasil yang sudah ada tersimpan.")
    except Blocked as problem:
        finish("blocked", problem.message, problem.items, problem.stage)
    except Exception as error:  # A background run must always leave a readable state.
        finish("failed", "Alur berhenti: " + (str(error)[:200] or type(error).__name__))
