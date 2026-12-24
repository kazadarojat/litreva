import json
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from unittest.mock import patch

import citation_statements
import consensus
import intelligence
import research_exports
import server
from team import Team


class CitationStatementTests(unittest.TestCase):
    def test_heuristic_context_classification(self):
        self.assertEqual(citation_statements.classify_context(
            "Our findings are consistent with the trial and support its main conclusion."), "supporting")
        self.assertEqual(citation_statements.classify_context(
            "In contrast, the trial contradicts earlier reports of benefit."), "contrasting")
        self.assertEqual(citation_statements.classify_context(
            "The trial was mentioned as background for the method."), "mentioning")

    def test_summary_counts_unique_citing_works(self):
        statements = [
            {"stance": "supporting", "citing_id": "w1"},
            {"stance": "contrasting", "citing_id": "w1"},
            {"stance": "mentioning", "citing_id": "w2"},
        ]
        summary = citation_statements.summarize(statements)
        self.assertEqual(summary, {"supporting": 1, "contrasting": 1, "mentioning": 1,
                                   "total": 3, "citing_works": 2})

    def test_identifier_prefers_doi_and_reads_semantic_id(self):
        self.assertEqual(citation_statements.identifier({"doi": "https://doi.org/10.1000/ABC"}), "DOI:10.1000/abc")
        s2 = "https://www.semanticscholar.org/paper/Example-Title/" + "a" * 40
        self.assertEqual(citation_statements.identifier({"url": s2}), "a" * 40)
        self.assertEqual(citation_statements.identifier({"semantic_id": "b" * 40}), "b" * 40)
        self.assertEqual(citation_statements.identifier({"title": "No identifier"}), "")

    def test_fetch_statements_parses_contexts_and_skips_empty_works(self):
        rows = [
            {"contexts": ["short", "Our results are consistent with the original trial findings.",
                          "Our results are consistent with the original trial findings.",
                          "A contrasting report contradicts the original trial."],
             "intents": ["result", "unknown"], "isInfluential": True,
             "citingPaper": {"paperId": "w1", "title": "Citing One", "year": 2024, "venue": "Journal",
                             "authors": [{"name": "A. Author"}], "externalIds": {"DOI": "10.1000/citing"}}},
            {"contexts": [], "citingPaper": {"paperId": "w2", "title": "No context"}},
            {"contexts": ["This study extends the previous trial and validates the scale."],
             "citingPaper": {"paperId": "w3", "title": "Citing Three", "year": 2023,
                             "externalIds": {}}},
        ]
        paper = {"id": "p1", "doi": "10.1000/base"}
        with patch.object(citation_statements, "_s2", return_value={"data": rows}) as request:
            result = citation_statements.fetch_statements(paper, limit=2)
        self.assertTrue(request.call_args.args[0].endswith("/DOI:10.1000/base/citations"))
        self.assertEqual(request.call_args.args[1]["limit"], 2)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["returned_works"], 3)
        self.assertEqual(result["works_with_contexts"], 2)
        self.assertEqual(result["without_context"], 1)
        self.assertEqual(result["truncated"], True)
        self.assertEqual([row["stance"] for row in result["statements"]],
                         ["supporting", "contrasting", "supporting"])
        first = result["statements"][0]
        self.assertEqual(first["citing_id"], "w1")
        self.assertEqual(first["doi"], "10.1000/citing")
        self.assertEqual(first["intents"], ["result"])
        self.assertTrue(first["influential"])
        self.assertEqual(first["classification"], "heuristic")
        self.assertEqual(first["heuristic_stance"], "supporting")
        self.assertEqual(result["summary"]["total"], 3)
        self.assertEqual(result["summary"]["citing_works"], 2)
        self.assertEqual(first["url"], "https://www.semanticscholar.org/paper/w1")

    def test_fetch_statements_reports_missing_contexts_and_bad_payload(self):
        paper = {"id": "p1", "doi": "10.1000/base"}
        with patch.object(citation_statements, "_s2", return_value={"data": []}):
            result = citation_statements.fetch_statements(paper)
        self.assertEqual(result["status"], "no_contexts")
        self.assertIn("Belum ada artikel pengutip", result["note"])
        self.assertEqual(result["statements"], [])
        with patch.object(citation_statements, "_s2", return_value={"data": [{"contexts": [], "citingPaper": {"paperId": "w"}}]}):
            result = citation_statements.fetch_statements(paper)
        self.assertEqual(result["status"], "no_contexts")
        self.assertIn("tidak menyediakan cuplikan", result["note"])
        with patch.object(citation_statements, "_s2", return_value={"unexpected": True}):
            with self.assertRaisesRegex(ValueError, "daftar sitasi"):
                citation_statements.fetch_statements(paper)
        with self.assertRaisesRegex(ValueError, "DOI atau tautan Semantic Scholar"):
            citation_statements.fetch_statements({"id": "p2", "title": "No id"})

    def test_semantic_scholar_errors_are_actionable(self):
        error = HTTPError("https://api.semanticscholar.org", 429, "Too Many Requests", None, None)
        with patch.object(citation_statements, "urlopen", side_effect=error):
            with self.assertRaisesRegex(ValueError, "429"):
                citation_statements._s2("https://api.semanticscholar.org/graph/v1/paper/x/citations", {})

    def test_classify_contexts_validates_and_falls_back(self):
        with self.assertRaisesRegex(ValueError, "Setujui pengiriman"):
            citation_statements.classify_contexts(["A long enough citation context."], consent=False)
        with self.assertRaisesRegex(ValueError, "1–120"):
            citation_statements.classify_contexts([], consent=True)
        with self.assertRaisesRegex(ValueError, "tidak valid"):
            citation_statements.classify_contexts(["ok"], consent=True)
        contexts = ["Our findings are consistent with the prior trial.",
                    "In contrast, this trial contradicts the earlier report."]
        with patch.object(intelligence, "_ask", return_value={"items": [{"id": 0, "stance": "supporting"}]}) as ask:
            labels = citation_statements.classify_contexts(contexts, consent=True)
        self.assertEqual(ask.call_count, 1)
        self.assertEqual(labels[0], {"id": 0, "stance": "supporting", "classification": "ai"})
        self.assertEqual(labels[1], {"id": 1, "stance": "contrasting", "classification": "heuristic"})
        with patch.object(intelligence, "_ask", return_value={"wrong": []}):
            with self.assertRaisesRegex(ValueError, "klasifikasi pernyataan"):
                citation_statements.classify_contexts(contexts, consent=True)

    def test_analyze_ai_requires_consent_and_updates_mode(self):
        paper = {"id": "p1", "doi": "10.1000/base"}
        with patch.object(citation_statements, "fetch_statements", side_effect=RuntimeError("should not fetch")):
            with self.assertRaisesRegex(ValueError, "Setujui"):
                citation_statements.analyze(paper, ai=True, consent=False)
        fetched = {"status": "ok", "note": "", "statements": [{"context": "Our findings are consistent with the prior trial.",
                                                                "stance": "mentioning", "classification": "heuristic"}]}
        with patch.object(citation_statements, "fetch_statements", return_value=dict(fetched)), \
                patch.object(intelligence, "_ask", return_value={"items": [{"id": 0, "stance": "supporting"}]}):
            result = citation_statements.analyze(paper, ai=True, consent=True)
        self.assertEqual(result["mode"], "ai")
        statement = result["statements"][0]
        self.assertEqual(statement["classification"], "ai")
        self.assertEqual(statement["stance"], "supporting")
        self.assertEqual(result["summary"]["supporting"], 1)
        self.assertEqual(result["summary"]["total"], 1)


class ConsensusTests(unittest.TestCase):
    def test_direction_heuristic(self):
        question = "Does exercise reduce blood pressure?"
        self.assertEqual(consensus.classify_direction(
            "Exercise significantly reduced blood pressure in the trial.", question), "supports")
        self.assertEqual(consensus.classify_direction(
            "Exercise did not reduce blood pressure and showed no significant difference.", question), "contradicts")
        self.assertEqual(consensus.classify_direction(
            "Exercise significantly reduced blood pressure in one trial, but had no effect in another.", question), "mixed")
        self.assertEqual(consensus.classify_direction(
            "Vitamin C shortened common cold duration in adults.", question), "unclear")
        self.assertEqual(consensus.classify_direction(
            "Exercise and blood pressure were measured at baseline.", question), "unclear")
        self.assertEqual(consensus.classify_direction(
            "We found mixed evidence: exercise improved blood pressure at home but not in the clinic, with some contradiction across subgroups.",
            question), "mixed")
        self.assertEqual(consensus.classify_direction(
            "Results were conflicting for exercise and blood pressure across the included samples.", question), "mixed")
        self.assertEqual(consensus.classify_direction(
            "This mixed-methods study measured exercise and blood pressure at baseline.", question), "unclear")

    def test_heuristic_study_extracts_snapshot_and_quote(self):
        paper = {"id": "p1", "title": "Exercise trial",
                 "abstract": "This randomized controlled trial enrolled 120 adults. Among 120 participants with "
                             "hypertension, exercise significantly reduced blood pressure compared with usual care."}
        study = consensus.heuristic_study(paper, "Does exercise reduce blood pressure?")
        self.assertEqual(study["direction"], "supports")
        self.assertEqual(study["snapshot"]["design"], "RCT")
        self.assertEqual(study["snapshot"]["sample_size"], "120")
        self.assertEqual(study["snapshot"]["population"], "120 participants")
        self.assertIn("significantly reduced blood pressure", study["quote"])
        self.assertEqual(study["quote_kind"], "abstract")
        self.assertIsNone(study["quote_page"])
        self.assertEqual(study["source"], "local")
        self.assertFalse(study["needs_review"])
        self.assertIn("significantly reduced blood pressure", study["snapshot"]["key_finding"])

    def test_heuristic_study_uses_pdf_page_when_abstract_missing(self):
        paper = {"id": "p2", "title": "Walking trial", "abstract": "",
                 "pages": ["This randomized trial enrolled 80 participants. Exercise significantly improved walking distance in patients."]}
        study = consensus.heuristic_study(paper, "Does exercise improve walking distance?")
        self.assertEqual(study["direction"], "supports")
        self.assertEqual(study["quote_kind"], "page")
        self.assertEqual(study["quote_page"], 1)
        self.assertEqual(study["snapshot"]["sample_size"], "80")

    def test_summarize_uses_override_and_percentages(self):
        studies = [
            {"auto": {"direction": "supports", "needs_review": False}, "override": {"direction": "contradicts"}},
            {"auto": {"direction": "supports", "needs_review": True}, "override": None},
            {"auto": {"direction": "unclear", "needs_review": False}, "override": None},
            {"auto": {"direction": "mixed", "needs_review": False}, "override": {"direction": "bad"}},
        ]
        summary = consensus.summarize(studies)
        self.assertEqual(summary["total"], 4)
        self.assertEqual(summary["classified"], 3)
        self.assertEqual((summary["supports"], summary["contradicts"], summary["mixed"], summary["unclear"]), (1, 1, 1, 1))
        self.assertEqual(summary["supports_pct"], 33)
        self.assertEqual(summary["contradicts_pct"], 33)
        self.assertEqual(summary["mixed_pct"], 33)
        self.assertEqual(summary["unclear_pct"], 25)
        self.assertEqual(summary["overrides"], 1)
        self.assertEqual(summary["needs_review"], 1)

    def test_analyze_validation_and_local_mode(self):
        paper = {"id": "p1", "title": "Exercise trial", "abstract": "Exercise significantly reduced blood pressure."}
        with self.assertRaises(ValueError):
            consensus.analyze([paper], "hi")
        with self.assertRaises(ValueError):
            consensus.analyze([{"id": "ex", "title": "Example", "role": "example"}], "Does exercise help?")
        result = consensus.analyze([paper], "Does exercise reduce blood pressure?")
        self.assertEqual(result["mode"], "local")
        self.assertEqual(result["summary"]["total"], 1)
        self.assertEqual(result["studies"][0]["auto"]["source"], "local")
        self.assertIsNone(result["studies"][0]["override"])
        many = [{"id": f"p{i}", "title": f"Study {i}"} for i in range(41)]
        with self.assertRaisesRegex(ValueError, "dibatasi 40"):
            consensus.analyze(many, "Does exercise reduce blood pressure?", consent=True)

    def test_ai_batch_validates_quotes_and_falls_back(self):
        p1 = {"id": "p1", "title": "Exercise study",
              "abstract": "Among adults with hypertension, exercise significantly reduced systolic blood pressure."}
        p2 = {"id": "p2", "title": "Exercise study two", "abstract": "Exercise had no effect on blood pressure."}
        answer = {"studies": [
            {"paper_id": "p1", "direction": "supports", "design": "RCT", "population": "adults",
             "sample_size": "120", "intervention": "exercise", "comparator": "usual care", "outcome": "blood pressure",
             "key_finding": "exercise reduced blood pressure", "passage_id": 1,
             "quote": "exercise significantly reduced systolic blood pressure"},
            {"paper_id": "p2", "direction": "contradicts", "design": "Cohort", "population": "adults",
             "sample_size": "80", "intervention": "exercise", "comparator": "control", "outcome": "blood pressure",
             "key_finding": "no effect", "passage_id": 1, "quote": "a sentence that is not in the passage"},
        ]}
        with patch.object(intelligence, "_ask", return_value=answer) as ask:
            result = consensus.analyze([p1, p2], "Does exercise reduce blood pressure?", consent=True)
        self.assertEqual(ask.call_count, 1)
        material = ask.call_args.args[1]
        self.assertEqual(material["question"], "Does exercise reduce blood pressure?")
        self.assertTrue(any(item["paper_id"] == "p1" and item["kind"] == "abstract" for item in material["passages"]))
        by_id = {study["paper_id"]: study for study in result["studies"]}
        first = by_id["p1"]["auto"]
        self.assertEqual(first["source"], "ai")
        self.assertEqual(first["direction"], "supports")
        self.assertEqual(first["snapshot"]["sample_size"], "120")
        self.assertEqual(first["quote_kind"], "abstract")
        self.assertFalse(first["needs_review"])
        second = by_id["p2"]["auto"]
        self.assertTrue(second["needs_review"])
        self.assertEqual(second["quote"], "")
        self.assertEqual(result["mode"], "ai")

    def test_ai_batch_rejects_quote_from_another_paper(self):
        p1 = {"id": "p1", "title": "First", "abstract": "Exercise significantly reduced blood pressure in adults."}
        p2 = {"id": "p2", "title": "Second", "abstract": "Diet had no consistent effect on blood pressure in adults."}
        answer = {"studies": [
            {"paper_id": "p1", "direction": "supports", "passage_id": 1,
             "quote": "Exercise significantly reduced blood pressure in adults."},
            {"paper_id": "p2", "direction": "contradicts", "passage_id": 1,
             "quote": "Exercise significantly reduced blood pressure in adults."},
        ]}
        with patch.object(intelligence, "_ask", return_value=answer):
            result = consensus.analyze([p1, p2], "Does exercise reduce blood pressure?", consent=True)
        by_id = {study["paper_id"]: study["auto"] for study in result["studies"]}
        self.assertEqual(by_id["p1"]["quote"], "Exercise significantly reduced blood pressure in adults.")
        self.assertEqual(by_id["p2"]["quote"], "")
        self.assertTrue(by_id["p2"]["needs_review"])

    def test_analyze_falls_back_to_local_when_ai_omits_a_study(self):
        p1 = {"id": "p1", "title": "First", "abstract": "Exercise significantly reduced blood pressure."}
        p2 = {"id": "p2", "title": "Second", "abstract": "Exercise showed no effect on blood pressure."}
        answer = {"studies": [{"paper_id": "p1", "direction": "supports", "passage_id": 1,
                               "quote": "Exercise significantly reduced blood pressure."}]}
        with patch.object(intelligence, "_ask", return_value=answer):
            result = consensus.analyze([p1, p2], "Does exercise reduce blood pressure?", consent=True)
        by_id = {study["paper_id"]: study["auto"] for study in result["studies"]}
        self.assertEqual(by_id["p1"]["source"], "ai")
        self.assertEqual(by_id["p2"]["source"], "local")
        self.assertEqual(by_id["p2"]["direction"], "contradicts")


class WritingAssistTests(unittest.TestCase):
    def test_revise_excerpt_tone_is_validated_and_sent(self):
        with patch.object(intelligence, "_ask", return_value={"text": "Revisi teks [1]."}) as ask:
            result = research_exports.revise_excerpt("Teks asli [1].", "paraphrase", "Indonesia", "ringkas")
        self.assertEqual(result, "Revisi teks [1].")
        material = ask.call_args.args[1]
        self.assertEqual(material["style"], "concise wording that keeps essential meaning")
        with self.assertRaisesRegex(ValueError, "Nada hanya berlaku"):
            research_exports.revise_excerpt("Teks asli [1].", "summarize", "Indonesia", "ringkas")
        with self.assertRaisesRegex(ValueError, "Pilih aksi"):
            research_exports.revise_excerpt("Teks asli [1].", "paraphrase", "Indonesia", "unknown")
        with patch.object(intelligence, "_ask", return_value={"text": "Revisi teks [2]."}):
            with self.assertRaisesRegex(ValueError, "penanda sitasi"):
                research_exports.revise_excerpt("Teks asli [1].", "paraphrase", "Indonesia")

    def test_revise_excerpt_without_tone_keeps_old_material_shape(self):
        with patch.object(intelligence, "_ask", return_value={"text": "Revisi teks [1]."}) as ask:
            research_exports.revise_excerpt("Teks asli [1].", "polish", "Indonesia")
        self.assertNotIn("style", ask.call_args.args[1])

    def test_continue_text_builds_request_and_rejects_markers(self):
        context = "Penelitian sebelumnya menunjukkan bahwa latihan rutin menurunkan tekanan darah pada pasien hipertensi."
        with patch.object(intelligence, "_ask", return_value={"text": "Lanjutan paragraf yang wajar."}) as ask:
            result = research_exports.continue_text(context, "Indonesia", "formal", "Fokus pada implikasi klinis. " + "x" * 400)
        self.assertEqual(result, "Lanjutan paragraf yang wajar.")
        material = ask.call_args.args[1]
        self.assertEqual(material["language"], "Indonesia")
        self.assertEqual(material["style"], "formal professional tone")
        self.assertEqual(material["context"], context)
        self.assertLessEqual(len(material["direction"]), 300)
        self.assertTrue(material["direction"].startswith("Fokus pada implikasi klinis."))
        with patch.object(intelligence, "_ask", return_value={"text": "Lanjutan dengan penanda [1]."}):
            with self.assertRaisesRegex(ValueError, "penanda sitasi"):
                research_exports.continue_text(context)
        with self.assertRaisesRegex(ValueError, "konteks 20–6.000"):
            research_exports.continue_text("terlalu pendek")
        with self.assertRaisesRegex(ValueError, "Pilih bahasa dan nada"):
            research_exports.continue_text(context, "Indonesia", "tidak-dikenal")
        with patch.object(intelligence, "_ask", return_value={"text": ""}):
            with self.assertRaisesRegex(ValueError, "belum menghasilkan lanjutan"):
                research_exports.continue_text(context)

    def test_continue_text_english_and_no_tone_omits_style(self):
        context = "Previous trials suggest that regular exercise lowers blood pressure in adults with hypertension."
        with patch.object(intelligence, "_ask", return_value={"text": "Future trials should test adherence."}) as ask:
            research_exports.continue_text(context, "en")
        material = ask.call_args.args[1]
        self.assertEqual(material["language"], "English")
        self.assertNotIn("style", material)
        self.assertNotIn("direction", material)


class ServerEndpointTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        data = Path(self.temp.name)
        self.http = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        self.worker = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.patches = [patch.object(server, "DATA", data), patch.object(server, "TEAM", Team(data))]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)
        self.worker.start()
        self.addCleanup(self._stop)
        self.conn = HTTPConnection("127.0.0.1", self.http.server_port, timeout=15)
        self.addCleanup(self.conn.close)
        self.project = server.new_project("Konsensus")
        self.project["question"] = "Does exercise reduce blood pressure?"
        self.project["papers"] = [
            {"id": "p1", "title": "Exercise trial", "doi": "10.1000/p1", "year": "2024",
             "abstract": "Exercise significantly reduced blood pressure compared with usual care in adults."},
            {"id": "p2", "title": "Inactive trial", "doi": "10.1000/p2", "year": "2023",
             "abstract": "Exercise showed no effect on blood pressure in a controlled trial of adults."},
        ]
        server.insert(self.project, pdfs=[])

    def _stop(self):
        self.http.shutdown()
        self.worker.join(timeout=5)

    def send(self, path, body, cookie=""):
        self.conn.request("POST", path, json.dumps(body),
                          {"Content-Type": "application/json", "Cookie": cookie})
        response = self.conn.getresponse()
        raw = response.read()
        return response, json.loads(raw) if raw else {}

    def request(self, path, body, cookie=""):
        response, result = self.send(path, body, cookie)
        return response.status, result

    def test_consensus_endpoint_returns_local_draft_and_validates_question(self):
        status, result = self.request("/api/consensus", {"id": self.project["id"], "consent": False})
        self.assertEqual(status, 200, result)
        self.assertEqual(result["mode"], "local")
        self.assertEqual(len(result["studies"]), 2)
        self.assertEqual(result["summary"]["supports"], 1)
        self.assertEqual(result["summary"]["contradicts"], 1)
        status, error = self.request("/api/consensus", {"id": self.project["id"], "question": "x"})
        self.assertEqual(status, 422)
        self.assertIn("error", error)

    def test_citation_statements_endpoint_classify_and_consent(self):
        status, error = self.request("/api/citation-statements", {
            "id": self.project["id"], "classify": ["Our findings are consistent with the trial."], "consent": False})
        self.assertEqual(status, 422)
        self.assertIn("Setujui", error["error"])
        with patch.object(intelligence, "_ask", return_value={"items": [{"id": 0, "stance": "supporting"}]}):
            status, result = self.request("/api/citation-statements", {
                "id": self.project["id"], "classify": ["Our findings are consistent with the trial."], "consent": True})
        self.assertEqual(status, 200, result)
        self.assertEqual(result["items"][0]["stance"], "supporting")
        fetched = {"status": "ok", "note": "", "statements": [], "summary": citation_statements.summarize([])}
        with patch.object(citation_statements, "fetch_statements", return_value=dict(fetched)) as fetch:
            status, result = self.request("/api/citation-statements", {
                "id": self.project["id"], "paper_id": "p1"})
            self.assertEqual(status, 200, result)
            self.assertEqual(result["mode"], "heuristic")
            self.assertEqual(fetch.call_count, 1)
            status, error = self.request("/api/citation-statements", {
                "id": self.project["id"], "paper_id": "p1", "ai": True, "consent": False})
            self.assertEqual(status, 422)
            self.assertIn("Setujui", error["error"])
            self.assertEqual(fetch.call_count, 1)

    def test_continue_writing_endpoint_requires_consent(self):
        response, account = self.send("/api/team/enable", {
            "login": "researcher", "name": "Akun lokal", "password": "test-password", "confirm": True})
        self.assertEqual(response.status, 200, account)
        cookie = response.getheader("Set-Cookie").split(";")[0]
        context = "Penelitian sebelumnya menunjukkan bahwa latihan rutin menurunkan tekanan darah pada pasien hipertensi."
        body = {"id": self.project["id"], "rev": self.project["rev"], "context": context,
                "language": "Indonesia"}
        status, error = self.request("/api/continue-writing", body, cookie)
        self.assertEqual(status, 422)
        self.assertIn("Setujui", error["error"])
        with patch.object(intelligence, "_ask", return_value={"text": "Lanjutan paragraf yang wajar."}):
            status, result = self.request("/api/continue-writing", body | {"tone": "ringkas", "consent": True}, cookie)
        self.assertEqual(status, 200, result)
        self.assertEqual(result["text"], "Lanjutan paragraf yang wajar.")


if __name__ == "__main__":
    unittest.main()
