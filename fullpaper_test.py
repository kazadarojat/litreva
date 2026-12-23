"""Tests for fullpaper data-consistency checks and the check endpoint."""
import json
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import fullpaper
import quality_test
import server
from team import Team


TEXT = "Adults completed the language programme and the results showed improved reading scores."


def manuscript_project():
    project = quality_test.reviewed(2)
    project["methods"]["manuscript"] = {"title": "Language programme", "statements": {}}
    project["outline"] = "Pendahuluan\nMetode\nHasil\nPembahasan\nKesimpulan"
    project["draft"] = (
        "# Pendahuluan\nAdults completed the language programme and the results showed improved reading scores. [@p0]\n\n"
        "# Metode\nWe searched two databases.\n\n"
        "# Hasil\nScores improved. [1]\n\n"
        "# Pembahasan\nScores improved in both groups. [@p1]\n\n"
        "# Kesimpulan\nFurther study is needed.\n\n"
        "# Daftar pustaka\n[1] Doe, Jane (2024). Study 0. https://doi.org/10.1234/0"
    )
    project["claims"] = [
        {"text": "We searched two databases.", "paper_id": "p0", "quote": TEXT, "page": 1},
        {"text": "Scores improved in both groups. [@p1]", "paper_id": "p1", "quote": TEXT, "page": 1},
    ]
    return project


def codes(result):
    return {row["code"] for row in result["issues"]}


class FullpaperAnalysisTests(unittest.TestCase):
    def test_clean_manuscript_has_no_errors(self):
        result = fullpaper.analyze(manuscript_project())
        self.assertTrue(result["ok"])
        self.assertEqual(result["counts"]["error"], 0)
        self.assertNotIn("missing_section", codes(result))
        stats = result["stats"]
        self.assertEqual(stats["citations_linked"], 2)
        self.assertEqual(stats["citations_numbered"], 1)
        self.assertGreater(stats["words"], 20)

    def test_editor_formatting_keeps_claims_and_word_counts(self):
        project = manuscript_project()
        clean = fullpaper.analyze(project)
        formatted = project["draft"].replace(
            "We searched two databases.", "We **searched** two databases.").replace(
            "Scores improved in both groups. [@p1]", "- **Scores** improved in both groups. [@p1]")
        result = fullpaper.analyze(project, formatted)
        self.assertTrue(result["ok"], result["issues"])
        self.assertNotIn("claim_missing", codes(result))
        self.assertEqual(result["stats"]["words"], clean["stats"]["words"])
        self.assertEqual(result["stats"]["claims"], clean["stats"]["claims"])

    def test_editor_markup_keeps_claims_and_word_counts(self):
        self.assertIn("Adults completed the language programme",
                      fullpaper._plain("> **Adults** completed the <mark>language</mark> programme"))
        self.assertIn("H2O and x2 old new", fullpaper._plain(
            "H<sub>2</sub>O and x<sup>2</sup> <s>old</s> <mark>new</mark>"))
        self.assertIn("Centered line.", fullpaper._plain('<p style="text-align:center">Centered line.</p>'))
        self.assertIn("Item", fullpaper._plain("  - Item"))
        project = manuscript_project()
        clean = fullpaper.analyze(project)
        formatted = project["draft"].replace(
            "We searched two databases.", '<p style="text-align:center">We **searched** two databases.</p>').replace(
            "Scores improved in both groups. [@p1]", "> <mark>Scores</mark> improved in both groups. [@p1]")
        result = fullpaper.analyze(project, formatted)
        self.assertTrue(result["ok"], result["issues"])
        self.assertNotIn("claim_missing", codes(result))
        self.assertEqual(result["stats"]["words"], clean["stats"]["words"])

    def test_split_sections_accepts_unmarked_headings(self):
        sections = fullpaper.split_sections("Review\n\nPendahuluan\nText A.\n\nMetode\nText B.\n\nReferences\n[1] Entry")
        titles = [section["title"] for section in sections if section["title"]]
        self.assertEqual(titles, ["Pendahuluan", "Metode", "References"])
        self.assertEqual(sections[1]["text"], "Text A.")

    def test_missing_outline_section_and_alias_match(self):
        project = manuscript_project()
        project["outline"] = "Pendahuluan\nMetode\nHasil\nPembahasan\nKesimpulan\nKeterbatasan"
        result = fullpaper.analyze(project)
        missing = [row for row in result["issues"] if row["code"] == "missing_section"]
        self.assertEqual([row["action"] for row in missing], ["insert_section:Keterbatasan"])
        english = project["draft"].replace("# Pendahuluan", "# Introduction")
        english_missing = [row["action"] for row in fullpaper.analyze(project, english)["issues"]
                           if row["code"] == "missing_section"]
        self.assertEqual(english_missing, ["insert_section:Keterbatasan"])

    def test_claim_mismatches_are_reported(self):
        project = manuscript_project()
        project["claims"][0]["stale"] = True
        project["claims"][1]["quote"] = "quote that is absent from the paper"
        result = fullpaper.analyze(project)
        self.assertIn("claim_stale", codes(result))
        self.assertIn("claim_quote_mismatch", codes(result))
        removed = fullpaper.analyze(project, project["draft"].replace("We searched two databases.", "We searched three."))
        self.assertIn("claim_missing", codes(removed))

    def test_excluded_and_flagged_sources_are_errors(self):
        project = manuscript_project()
        project["papers"][0]["integrity_flags"] = [{"kind": "retracted", "label": "Retracted"}]
        key = json.dumps(["p1", "full"], separators=(",", ":"))
        project["methods"]["screen"][key] = {"votes": {"A": {"vote": "exclude"}, "B": {"vote": "exclude"}},
                                            "resolution": {"vote": "exclude"}}
        project["claims"] = [claim for claim in project["claims"] if claim["paper_id"] == "p1"]
        result = fullpaper.analyze(project)
        found = codes(result)
        self.assertIn("citation_flagged", found)
        self.assertIn("claim_source_excluded", found)
        self.assertIn("citation_unknown", found)
        cited_claim = project["claims"][0]
        cited_claim["paper_id"] = "p0"
        found = codes(fullpaper.analyze(project))
        self.assertIn("claim_source_flagged", found)
        self.assertFalse(fullpaper.analyze(project)["ok"])

    def test_unknown_citation_and_references_consistency(self):
        project = manuscript_project()
        project["draft"] = project["draft"].replace("[@p0]", "[@missing]") \
            .replace("Scores improved. [1]", "Scores improved. [7]") \
            .replace("[1] Doe, Jane (2024). Study 0. https://doi.org/10.1234/0",
                     "[2] Doe, Jane (2024). Study 0. https://doi.org/10.9999/other")
        result = fullpaper.analyze(project)
        found = codes(result)
        self.assertIn("citation_unknown", found)
        self.assertIn("citation_number_missing", found)
        self.assertIn("reference_doi_mismatch", found)
        self.assertIn("reference_uncited", found)
        self.assertIn("citation_style_mixed", found)

    def test_references_without_entries_and_meta_result(self):
        project = manuscript_project()
        project["draft"] = project["draft"].split("# Daftar pustaka")[0] + "\n\n# Hasil\nScores improved. [1]"
        project["methods"]["meta"] = {"outcome": "Reading score", "result": {"summary": {"effect": 0.8123}}}
        result = fullpaper.analyze(project)
        found = codes(result)
        self.assertIn("references_missing", found)
        self.assertIn("meta_result_missing", found)
        with_effect = project["draft"].replace("Scores improved. [1]", "Scores improved (0.8123). [1]")
        self.assertNotIn("meta_result_missing", codes(fullpaper.analyze(project, with_effect)))

    def test_declarations_and_included_flagged_study(self):
        project = manuscript_project()
        project["papers"][1]["is_retracted"] = True
        project["draft"] = project["draft"].replace(" [@p1]", "")
        project["claims"] = [claim for claim in project["claims"] if claim["paper_id"] == "p0"]
        result = fullpaper.analyze(project)
        found = codes(result)
        self.assertIn("declarations_missing", found)
        self.assertIn("study_flagged", found)
        project["methods"]["manuscript"]["statements"] = {
            "ethics": "Not required.", "contributions": "Both authors.", "funding": "None.",
            "conflicts": "None.", "data": "On request.", "ai_use": "Editing only."}
        self.assertNotIn("declarations_missing", codes(fullpaper.analyze(project)))


class FullpaperWordExportTests(unittest.TestCase):
    def test_word_export_keeps_inline_formatting_and_lists(self):
        import io
        from docx import Document
        import library
        project = manuscript_project()
        project["citation_style"] = "existing"
        project["draft"] = (
            "# Pendahuluan\nThis is **bold**, *italic*, and <u>underlined</u>.\n\n"
            "- First bullet **strong**\n- Second bullet\n\n"
            "1. First numbered\n2. Second numbered\n\n"
            "# Kesimpulan\nDone."
        )
        readme = Document(io.BytesIO(library._word(project)))
        paragraphs = {paragraph.text: paragraph for paragraph in readme.paragraphs}
        formatted = paragraphs["This is bold, italic, and underlined."]
        runs = {run.text: run for run in formatted.runs}
        self.assertTrue(runs["bold"].bold)
        self.assertTrue(runs["italic"].italic)
        self.assertTrue(runs["underlined"].underline)
        self.assertNotIn("**", formatted.text)
        self.assertNotIn("<u>", formatted.text)
        bullets = [paragraph for paragraph in readme.paragraphs if paragraph.style.name == "List Bullet"]
        numbered = [paragraph for paragraph in readme.paragraphs if paragraph.style.name == "List Number"]
        self.assertEqual([paragraph.text for paragraph in bullets], ["First bullet strong", "Second bullet"])
        self.assertEqual([paragraph.text for paragraph in numbered], ["First numbered", "Second numbered"])
        self.assertTrue([run for run in bullets[0].runs if run.text == "strong" and run.bold])

    def test_word_export_maps_word_formatting_blocks(self):
        import io
        from docx import Document
        from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
        import library
        project = manuscript_project()
        project["citation_style"] = "existing"
        project["draft"] = (
            "# Pendahuluan\nText with <s>old</s>, H<sub>2</sub>O, x<sup>3</sup>, and <mark>marked</mark>.\n\n"
            "> A quoted line.\n\n"
            "- Level one\n  - Level two\n\n"
            "1. Number one\n  1. Number two\n\n"
            '<p style="text-align:center">Centered line.</p>\n\n'
            "# Kesimpulan\nDone."
        )
        document = Document(io.BytesIO(library._word(project)))
        by_text = {paragraph.text: paragraph for paragraph in document.paragraphs}
        runs = {run.text: run for run in by_text["Text with old, H2O, x3, and marked."].runs}
        self.assertTrue(runs["old"].font.strike)
        self.assertTrue(runs["2"].font.subscript)
        self.assertTrue(runs["3"].font.superscript)
        self.assertEqual(runs["marked"].font.highlight_color, WD_COLOR_INDEX.YELLOW)
        self.assertEqual(by_text["A quoted line."].style.name, "Quote")
        self.assertEqual(by_text["Level one"].style.name, "List Bullet")
        self.assertEqual(by_text["Level two"].style.name, "List Bullet 2")
        self.assertEqual(by_text["Number one"].style.name, "List Number")
        self.assertEqual(by_text["Number two"].style.name, "List Number 2")
        self.assertEqual(by_text["Centered line."].alignment, WD_ALIGN_PARAGRAPH.CENTER)


class FullpaperHttpTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.data = Path(self.temp.name)
        self.http = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        self.worker = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.patches = [patch.object(server, "DATA", self.data), patch.object(server, "TEAM", Team(self.data))]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)
        self.worker.start()
        self.addCleanup(self._stop)
        self.conn = HTTPConnection("127.0.0.1", self.http.server_port, timeout=5)
        self.addCleanup(self.conn.close)
        self.project = manuscript_project()
        server.insert(self.project, pdfs=[])

    def _stop(self):
        self.http.shutdown()
        self.worker.join(timeout=5)

    def request(self, method, path, body=None):
        self.conn.request(method, path, json.dumps(body) if body is not None else None,
                          {"Content-Type": "application/json"})
        response = self.conn.getresponse()
        content = response.read()
        return response, json.loads(content) if content else {}

    def test_check_endpoint_uses_draft_override_without_saving(self):
        before = self.project["rev"]
        response, result = self.request("POST", "/api/fullpaper/check",
                                        {"id": self.project["id"], "rev": before})
        self.assertEqual(response.status, 200, result)
        self.assertTrue(result["ok"])
        response, changed = self.request("POST", "/api/fullpaper/check",
                                         {"id": self.project["id"], "rev": before,
                                          "draft": "# Pendahuluan\nShort text. [@missing]"})
        self.assertEqual(response.status, 200, changed)
        self.assertIn("citation_unknown", codes(changed))
        self.assertIn("missing_section", codes(changed))
        _, current = self.request("GET", "/api/project/" + self.project["id"])
        self.assertEqual(current["rev"], before)
        self.assertEqual(current["draft"], self.project["draft"])

    def test_check_rejects_stale_revision_and_invalid_draft(self):
        response, stale = self.request("POST", "/api/fullpaper/check",
                                       {"id": self.project["id"], "rev": self.project["rev"] + 5})
        self.assertEqual(response.status, 409, stale)
        response, invalid = self.request("POST", "/api/fullpaper/check",
                                         {"id": self.project["id"], "rev": self.project["rev"], "draft": ["text"]})
        self.assertEqual(response.status, 422, invalid)


if __name__ == "__main__":
    unittest.main()
