"""The one-prompt systematic review run, with fake indexes and a fake AI provider."""
import copy
import time
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import intelligence
import pipeline
import library
import server
from team import Team

TEXT = "Adults completed the language programme and the results showed improved reading scores."


def record(number, pages=True):
    return {"id": f"p{number}", "title": f"Study {number}", "authors": "Doe, Jane", "year": "2024",
            "doi": f"10.1234/{number}", "abstract": TEXT, "pages": [TEXT] if pages else []}


class FakeAI:
    """Answers each kind of request with a verbatim quote from the material it was given."""

    def __init__(self):
        self.calls = []

    def __call__(self, instruction, material, **_):
        if "claim_checks" in material:
            self.calls.append("verify")
            return {"results": [{"id": row["id"], "verdict": "unsupported" if "Discussion" in row["sentence"] else "supported",
                                 "reason": "test"} for row in material["claim_checks"]]}
        if "records" in material:
            self.calls.append("abstract")
            return {"records": [{"id": r["id"], "items": []} for r in material["records"]]}
        if "criteria" in material:
            self.calls.append("full")
            quote = material["passages"][0]["text"]
            return {"items": [{"criterion_id": c["id"], "verdict": "meets", "reason": "ok", "passage_id": 0,
                               "quote": quote} for c in material["criteria"]]}
        if "domains" in material:
            self.calls.append("appraisal")
            return {"items": []}
        if "headings" in material:
            self.calls.append("write:" + material["headings"][0])
            ids = [row["id"] for row in material["evidence"] if row["id"] >= 0]
            return {"sections": [{"heading": h, "sentences": [{"text": f"Finding in {h}.", "evidence_ids": ids}]}
                                 for h in material["headings"]]}
        self.calls.append("extract")
        quote = material["passages"][0]["text"]
        return {"status": "found", "value": quote, "passage_id": 0, "quote": quote}


class Env:
    def __init__(self, project, pages=None, retrieved=True):
        self.project, self.pages, self.retrieved = project, pages or [], retrieved
        self.pdfs, self.stop = [], False

    def load(self):
        return copy.deepcopy(self.project)

    def update(self, change, pdfs=()):
        state = self.load()
        change(state)
        state["rev"] += 1
        self.project = state
        self.pdfs.extend(pdfs)
        return self.load()

    def merge(self, project, records):
        server.merge(project, copy.deepcopy(records))

    def search(self, query, sources, start, end, page, **_):
        items = self.pages[page] if page < len(self.pages) else []
        return {"items": items, "counts": {sources[0]: len(items)}, "errors": {}, "cursors": {}, "totals": {}, "executed": {}}

    def retrieve(self, paper):
        if not self.retrieved:
            return {"status": "needs_access", "version": library.PDF_RETRIEVAL_VERSION, "detail": "none"}, None, None
        return {"status": "retrieved", "version": library.PDF_RETRIEVAL_VERSION, "detail": "ok"}, {"pages": [TEXT]}, b"%PDF-"

    def official(self):
        return None

    def excluded(self):
        return set()

    def stopped(self):
        return self.stop


def review(papers, **methods):
    project = server.new_project("Review", "Does it help?", "Abstract", "English")
    project["papers"] = papers
    project["columns"] = ["Findings"]
    project["methods"] = {"generation": {"kind": "systematic"}, "agentic": {"screening": {}}, **methods}
    return project


def settings(**extra):
    return pipeline.options({"criteria": ["Adults"], "framework": "RoB 2", "outcome": "Reading", **extra})


class PipelineTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        for target, value in (("DATA", Path(directory.name)), ("TEAM", Team(Path(directory.name)))):
            patcher = patch.object(server, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.ai = FakeAI()
        for target, value in (("_ask", self.ai), ("provider_info", lambda: {"configured": True, "model": "fake"})):
            patcher = patch.object(intelligence, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def state(self, env):
        return env.project["methods"]["pipeline"]

    def test_runs_from_search_to_complete_draft(self):
        first = [record(n, pages=False) for n in range(20)]
        session = {"query": "reading", "sources": ["Crossref"], "next": {"Crossref": 1}, "items": []}
        env = Env(review(first, discoverySession=session), pages=[[], [record(20, pages=False)]])
        pipeline.run(env, settings())
        project, state = env.project, self.state(env)
        self.assertEqual(state["status"], "done", state["message"])
        self.assertEqual(len(project["papers"]), 21)
        self.assertEqual(len(env.pdfs), 21)
        self.assertEqual(len(project["methods"]["aiAppraisal"]), 21)
        for heading in ("Abstract", "Introduction", "Methods", "Results", "Discussion", "Conclusion"):
            self.assertIn("\n\n" + heading + "\n", project["draft"])
        self.assertLess(project["draft"].index("\nAbstract\n"), project["draft"].index("\nIntroduction\n"))
        self.assertEqual(project["draft"].count("\nReferences\n"), 1)
        self.assertIn("[21] Doe, Jane", project["draft"])
        self.assertTrue(project["claims"])
        self.assertTrue(all(c["support"]["verdict"] for c in project["claims"]))
        self.assertTrue(any(item.startswith("Tidak didukung: Finding in Discussion") for item in state["items"]))
        self.assertTrue(any("target minimum" in item for item in state["items"]))
        # Running again repeats no AI work.
        self.ai.calls.clear()
        pipeline.run(env, settings())
        self.assertEqual(self.ai.calls, [])

    def test_waits_for_pdf_then_continues(self):
        env = Env(review([record(1, pages=False)]), retrieved=False)
        pipeline.run(env, settings())
        self.assertEqual((self.state(env)["status"], self.state(env)["stage"]), ("blocked", "upload"))
        self.assertEqual(self.state(env)["items"], ["Study 1"])
        self.assertTrue(env.project["methods"]["agentic"]["manualUpload"]["p1"]["auto"])
        env.project["papers"][0]["pages"] = [TEXT]
        self.ai.calls.clear()
        pipeline.run(env, settings())
        self.assertEqual(self.state(env)["status"], "done", self.state(env)["message"])
        self.assertNotIn("abstract", self.ai.calls)

    def test_unretrieved_reports_end_in_selection_report(self):
        env = Env(review([record(1, pages=False)]), retrieved=False)
        pipeline.run(env, settings(finalizeUnretrieved=True))
        self.assertEqual(self.state(env)["status"], "selection_report", self.state(env)["message"])
        self.assertIn("p1", env.project["methods"]["agentic"]["unavailable"])
        self.assertTrue(env.project["draft"])
        self.assertIn("bukan fullpaper", self.state(env)["message"])
        self.assertTrue(any("none" in line for line in self.state(env)["items"]))

    def test_repeated_retrieval_errors_never_finalize_unavailable(self):
        for status in ("retry", "blocked_by_source"):
            env = Env(review([record(n, pages=False) for n in range(5)]))
            response = {"status": status, "version": library.PDF_RETRIEVAL_VERSION,
                        "attempts": [{"provider": "Europe PMC", "result": status, "detail": "HTTP 503"}]}
            with patch.object(env, "retrieve", return_value=(response, None, None)) as retrieve:
                for _ in range(3):
                    pipeline.run(env, settings(finalizeUnretrieved=True))
                self.assertEqual(retrieve.call_count, 9)
            self.assertEqual((self.state(env)["status"], self.state(env)["stage"]), ("blocked", "retrieval"))
            self.assertNotIn("unavailable", env.project["methods"]["agentic"])
            self.assertEqual(set(env.project["methods"]["agentic"]["manualUpload"]), {"p0", "p1", "p2"})
            self.assertTrue(all(flag["auto"] for flag in env.project["methods"]["agentic"]["manualUpload"].values()))
            self.assertFalse(env.project["draft"])
            self.assertTrue(any("HTTP 503" in line for line in self.state(env)["items"]))

    def test_successful_retrieval_clears_manual_upload_flag(self):
        env = Env(review([record(1, pages=False)]))
        env.project["methods"]["agentic"]["manualUpload"] = {"p1": {"auto": True, "status": "needs_access"}}
        pipeline.run(env, settings())
        self.assertNotIn("manualUpload", env.project["methods"]["agentic"])
        self.assertEqual(self.state(env)["status"], "done")

    def test_old_unavailable_retries_new_retrieval_and_clears_stale_mark(self):
        env = Env(review([record(1, pages=False)]))
        env.project["methods"]["agentic"].update(unavailable={"p1": "old"},
            retrieval={"p1": {"status": "needs_access", "version": 2}})
        with patch.object(env, "retrieve", return_value=({"status": "retry", "version": library.PDF_RETRIEVAL_VERSION}, None, None)):
            pipeline.run(env, settings(finalizeUnretrieved=True))
        self.assertNotIn("p1", env.project["methods"]["agentic"]["unavailable"])
        self.assertEqual(self.state(env)["status"], "blocked")

    def test_uploaded_pdf_clears_retrieval_block_without_network(self):
        env = Env(review([record(1)]))
        env.project["methods"]["agentic"]["retrieval"] = {"p1": {"status": "retry"}}
        with patch.object(env, "retrieve") as retrieve:
            pipeline.run(env, settings())
        retrieve.assert_not_called()
        self.assertEqual(self.state(env)["status"], "done")

    def test_failed_section_resumes_without_rewriting(self):
        env = Env(review([record(1)]))
        real = self.ai.__call__

        def failing(instruction, material, **kwargs):
            if material.get("headings") == ["Results"]:
                raise ValueError("down")
            return real(instruction, material, **kwargs)

        with patch.object(intelligence, "_ask", failing):
            pipeline.run(env, settings())
        self.assertEqual(self.state(env)["stage"], "writing")
        self.assertIn("\nMethods\n", env.project["draft"])
        env.project["draft"] += "\nMy own note."
        self.ai.calls.clear()
        pipeline.run(env, settings())
        self.assertEqual(self.state(env)["status"], "done", self.state(env)["message"])
        self.assertEqual(self.ai.calls, ["write:Results", "write:Discussion", "write:Conclusion", "write:Abstract", "verify"])
        self.assertTrue(any("My own note." in row["text"] for row in env.project["history"]))

    def test_appraisal_needs_instrument_and_provider_failures_stop(self):
        env = Env(review([record(1)]))
        pipeline.run(env, settings(framework=""))
        self.assertEqual(self.state(env)["stage"], "appraisal")

        def down(*_, **__):
            raise ValueError("HTTP 401")

        env = Env(review([record(n) for n in range(5)]))
        env.project["methods"]["agentic"]["screening"] = {}
        with patch.object(intelligence, "assess_abstract_batch", down):
            pipeline.run(env, settings())
        self.assertEqual(self.state(env)["status"], "blocked")
        self.assertIn("HTTP 401", self.state(env)["message"])

    def test_pause_keeps_progress(self):
        env = Env(review([record(1)]))
        env.stop = True
        pipeline.run(env, settings())
        self.assertEqual(self.state(env)["status"], "paused")

    def test_claim_support_flags_missing_numbers(self):
        claims = [{"text": "Scores rose by 40 percent. [1]", "quote": TEXT},
                  {"text": "Reading improved. [1]", "quote": TEXT}]
        intelligence.verify_claims(claims)
        self.assertEqual([c["support"]["verdict"] for c in claims], ["partial", "supported"])
        self.assertIn("40", claims[0]["support"]["reason"])

    def test_unanswered_claim_stays_unchecked(self):
        claim = {"text": "Reading improved. [1]", "quote": TEXT}
        with patch.object(intelligence, "_ask", lambda *a, **k: {"results": [{"id": 9, "verdict": "supported"}]}):
            intelligence.verify_claims([claim])
        self.assertNotIn("support", claim)

    def test_options_are_validated(self):
        for bad in ({"criteria": []}, {"criteria": ["x"], "maxPerSource": 5}, {"criteria": ["x"], "framework": "no"}):
            with self.assertRaises(ValueError):
                pipeline.options(bad)

    def test_server_runs_the_job_in_the_background(self):
        project = review([record(1)])
        server.insert(project, None)
        request = {"consent": True, "options": settings()}
        self.addCleanup(server.PIPELINES.clear)
        server.start_pipeline(project["id"], None, request)
        for _ in range(200):
            if not server.pipeline_running(project["id"]):
                break
            time.sleep(.05)
        saved = server.PipelineEnv(project["id"], None, None).load()
        self.assertEqual(saved["methods"]["pipeline"]["status"], "done", saved["methods"]["pipeline"]["message"])
        self.assertIn("Finding in Results.", saved["draft"])
        with self.assertRaises(ValueError):
            server.start_pipeline(project["id"], None, {"options": settings()})


if __name__ == "__main__":
    unittest.main()
