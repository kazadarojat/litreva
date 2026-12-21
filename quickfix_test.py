"""Checks for AI extraction, provider retry, manuscript language and author statements."""
import io
import unittest
from unittest.mock import patch

import docx

import generation
import intelligence
import library
import research_exports


def answer(*_, **__):
    return {"choices": [{"message": {"content": '{"ok": true}'}}]}


def project(language="English", draft="# Introduction\nText [1].\n\n# References\n[1] Doe.", **manuscript):
    return {"name": "Study", "language": language, "draft": draft, "papers": [], "claims": [],
            "outline": "", "methods": {"manuscript": manuscript}}


def paragraphs(state):
    content = library.export("docx", state)[0]
    return [p.text for p in docx.Document(io.BytesIO(content)).paragraphs]


class ExtractionTests(unittest.TestCase):
    papers = [{"id": str(i), "abstract": "text"} for i in range(25)]

    def test_uses_ai_for_first_papers_only_with_consent(self):
        consents = []
        def extract(paper, column, consent=False):
            consents.append(consent)
            return {"paper_id": paper["id"]}
        with patch.object(intelligence, "extract", extract):
            messages = []
            cells = generation.initial_cells(self.papers, ["a"], True, messages)
            self.assertEqual([c["paper_id"] for c in cells], [p["id"] for p in self.papers])
            self.assertEqual(sum(consents), generation.AI_EXTRACTION_PAPERS)
            self.assertEqual(len(messages), 1)
            consents.clear()
            generation.initial_cells(self.papers, ["a"], False, messages)
            self.assertFalse(any(consents))

    def test_parallel_extraction_preserves_request_provider_and_trace(self):
        settings = {"LITREVA_AI_URL": "https://example.com/v1", "LITREVA_AI_KEY": "fixture-key"}
        events = []
        def extract(paper, column, consent=False):
            intelligence.trace("fixture", paper["id"])
            return {"paper_id": paper["id"], "provider": intelligence.provider_config.get()}
        provider = intelligence.provider_config.set(settings)
        trace = intelligence.trace_sink.set(lambda *event: events.append(event))
        try:
            with patch.object(intelligence, "extract", extract):
                cells = generation.initial_cells(self.papers, ["a", "b"], True, [])
        finally:
            intelligence.trace_sink.reset(trace)
            intelligence.provider_config.reset(provider)
        self.assertTrue(all(cell["provider"] == settings for cell in cells))
        self.assertEqual(len(events), 50)

    def test_failing_provider_falls_back_and_stops_being_called(self):
        calls = []
        def extract(paper, column, consent=False):
            if consent:
                calls.append(1)
                raise ValueError("down")
            return {"source": "local"}
        with patch.object(intelligence, "extract", extract):
            messages = []
            cells = generation.initial_cells(self.papers, ["a", "b"], True, messages)
        self.assertEqual(len(cells), 50)
        self.assertLess(len(calls), 10)
        self.assertIn("down", messages[0])


class RetryTests(unittest.TestCase):
    def ask(self, *outcomes):
        with patch.object(intelligence, "provider_info", return_value={"configured": True, "model": "m"}), \
                patch.object(intelligence, "provider_value", return_value=""), \
                patch.object(intelligence, "RETRY_DELAY", 0), \
                patch.object(intelligence, "_provider_json", side_effect=outcomes) as request:
            try:
                return intelligence._ask("i", {}), request.call_count
            except ValueError:
                return None, request.call_count

    def test_temporary_failure_is_retried_once(self):
        busy = intelligence.TransientError("busy")
        self.assertEqual(self.ask(busy, answer()), ({"ok": True}, 2))
        self.assertEqual(self.ask(busy, busy), (None, 2))

    def test_rejected_request_is_not_retried(self):
        self.assertEqual(self.ask(ValueError("401")), (None, 1))

    def test_rejected_manuscript_is_requested_again(self):
        outcomes = [intelligence.RejectedDraft("bad"), {"text": "ok"}]
        with patch.object(intelligence, "_draft", side_effect=outcomes):
            self.assertEqual(intelligence.draft({}, True), {"text": "ok"})


class ExportTests(unittest.TestCase):
    def test_statements_precede_typed_reference_list(self):
        text = paragraphs(project(statements={"funding": "No funding.", "ethics": " "}))
        self.assertLess(text.index("No funding."), text.index("References"))
        self.assertIn("Funding", text)
        self.assertNotIn("Ethics approval", text)

    def test_latex_includes_statements_before_references(self):
        source = research_exports.export(project(statements={"data": "On request."}), "latex", "s")[0].decode()
        self.assertLess(source.index("On request."), source.index("[1] Doe."))

    def test_generated_reference_heading_follows_language(self):
        for language, heading in (("English", "References"), ("Indonesia", "Daftar pustaka")):
            state = project(language, draft="Claim [@a].")
            state["papers"] = [{"id": "a", "title": "Paper", "authors": "Doe, Jane", "year": "2024"}]
            self.assertIn(heading, paragraphs(state))


if __name__ == "__main__":
    unittest.main()
