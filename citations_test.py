"""Tests for deterministic citation formatting, Word consistency and /api/library/cite."""
import io
import json
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from docx import Document

import citations
import library
import quality_test
import server
from team import Team


def sample_paper(ident="p0", **extra):
    paper = {
        "id": ident,
        "title": "Study " + ident,
        "authors": "Doe, Jane; Smith, Bob",
        "year": "2024",
        "journal": "Journal of Tests",
        "volume": "10",
        "issue": "2",
        "pagination": "1-9",
        "doi": "https://doi.org/10.1234/ABC",
        "kind": "article",
        "keywords": ["literacy", "reading"],
    }
    paper.update(extra)
    return paper


class CitationFormatTests(unittest.TestCase):
    def test_five_styles_render_author_year_title_journal_and_doi(self):
        paper = sample_paper()
        apa = citations.reference_entry(paper, "apa")
        self.assertEqual(
            apa,
            "Doe, J. & Smith, B. (2024). Study p0. Journal of Tests, 10(2), 1-9. https://doi.org/10.1234/abc")
        harvard = citations.reference_entry(paper, "harvard")
        self.assertEqual(
            harvard,
            "Doe, J. and Smith, B. (2024) ‘Study p0’, Journal of Tests, 10(2), pp. 1-9. doi: 10.1234/abc.")
        ieee = citations.reference_entry(paper, "ieee", 3)
        self.assertEqual(
            ieee,
            "[3] J. Doe, B. Smith, “Study p0,” Journal of Tests, vol. 10, no. 2, pp. 1-9, 2024, doi: 10.1234/abc.")
        vancouver = citations.reference_entry(paper, "vancouver", 2)
        self.assertEqual(
            vancouver,
            "2. Doe J, Smith B. Study p0. Journal of Tests. 2024;10(2):1-9. doi:10.1234/abc")
        existing = citations.reference_entry(paper, "existing", 1)
        self.assertIn("[1] Doe, Jane; Smith, Bob. 2024. Study p0. Journal of Tests", existing)
        self.assertTrue(existing.endswith("https://doi.org/10.1234/abc"))

    def test_mla_and_chicago_styles(self):
        paper = sample_paper()
        self.assertEqual(
            citations.reference_entry(paper, "mla"),
            "Doe, Jane, and Bob Smith. “Study p0.” Journal of Tests, vol. 10, no. 2, 2024, pp. 1-9. https://doi.org/10.1234/abc.")
        self.assertEqual(
            citations.reference_entry(paper, "chicago"),
            "Doe, Jane, and Bob Smith. 2024. “Study p0.” Journal of Tests 10 (2): 1-9. https://doi.org/10.1234/abc.")
        self.assertEqual(citations.in_text([paper], "mla"), "(Doe and Smith)")
        self.assertEqual(citations.in_text([paper], "chicago"), "(Doe and Smith 2024)")
        three = sample_paper(authors="Doe, Jane; Smith, Bob; Roe, Rob")
        self.assertIn("Doe, Jane, et al. “Study p0.”", citations.reference_entry(three, "mla"))
        self.assertIn("Doe, Jane, Bob Smith, and Rob Roe. 2024.", citations.reference_entry(three, "chicago"))
        self.assertEqual(citations.in_text([three], "mla"), "(Doe et al.)")
        self.assertEqual(citations.in_text([three], "chicago"), "(Doe et al. 2024)")
        self.assertEqual(citations.short_author(paper, "mla"), "Doe and Smith")

    def test_chicago_disambiguates_and_mla_sorts_alphabetically(self):
        first = sample_paper("p0", title="Study 0", authors="Doe, Jane")
        second = sample_paper("p1", title="Study 1", authors="Doe, Jane")
        self.assertEqual(citations.in_text([second, first], "chicago"), "(Doe 2024a; Doe 2024b)")
        entries = citations.bibliography_entries([second, first], "chicago")
        self.assertIn("Doe, Jane. 2024a. “Study 0.”", entries[0]["text"])
        self.assertIn("Doe, Jane. 2024b. “Study 1.”", entries[1]["text"])
        alpha = sample_paper("a", title="Alpha", authors="Adams, Amy")
        zed = sample_paper("z", title="Zeta", authors="Zimmer, Zac")
        self.assertEqual([entry["id"] for entry in citations.bibliography_entries([zed, alpha], "mla")],
                         ["a", "z"])
        self.assertEqual(citations.in_text([zed, alpha], "mla"), "(Adams; Zimmer)")

    def test_literal_authors_and_author_names_are_supported(self):
        literal = sample_paper(authors="World Health Organization")
        self.assertEqual(citations.short_author(literal), "World Health Organization")
        self.assertEqual(citations.in_text([literal], "apa"), "(World Health Organization, 2024)")
        self.assertIn("World Health Organization. (2024).", citations.reference_entry(literal, "apa"))
        structured = sample_paper(authors="ignored", author_names=[
            {"family": "Doe", "given": "Jane"}, {"family": "Roe", "given": "Rob"}, {"literal": "WHO"}])
        self.assertEqual(citations.short_author(structured), "Doe et al.")
        self.assertIn("Doe, J., Roe, R., & WHO", citations.reference_entry(structured, "apa"))
        self.assertEqual(citations.names({"authors": "Doe, Jane; World Health Organization"}), [
            {"family": "Doe", "given": "Jane"}, {"literal": "World Health Organization"}])

    def test_author_date_disambiguates_same_author_and_year_in_text_and_bibliography(self):
        first = sample_paper("p0", title="Study 0", authors="Doe, Jane")
        second = sample_paper("p1", title="Study 1", authors="Doe, Jane")
        self.assertEqual(citations.in_text([second, first], "apa"), "(Doe, 2024a; Doe, 2024b)")
        entries = citations.bibliography_entries([second, first], "apa")
        self.assertEqual([entry["id"] for entry in entries], ["p0", "p1"])
        self.assertIn("(2024a). Study 0", entries[0]["text"])
        self.assertIn("(2024b). Study 1", entries[1]["text"])
        self.assertEqual(citations.in_text([first], "apa"), "(Doe, 2024)")

    def test_author_date_does_not_suffix_different_years(self):
        older = sample_paper("p0", title="Older", authors="Doe, Jane", year="2023")
        newer = sample_paper("p1", title="Newer", authors="Doe, Jane", year="2024")
        same = sample_paper("p2", title="Same year", authors="Doe, Jane", year="2024")
        self.assertEqual(citations.in_text([older, newer, same], "apa"),
                         "(Doe, 2023; Doe, 2024a; Doe, 2024b)")
        labels = citations._labels([older, newer, same], "apa")
        self.assertEqual(labels["p0"]["year"], "2023")
        self.assertEqual([labels["p1"]["year"], labels["p2"]["year"]], ["2024a", "2024b"])

    def test_numeric_styles_follow_numbering_and_ordered_list(self):
        first, second = sample_paper("p0"), sample_paper("p1")
        numbers = {"p0": 2, "p1": 1}
        self.assertEqual(citations.in_text([first, second], "ieee", numbers), "[2, 1]")
        entries = citations.bibliography_entries([first, second], "vancouver", numbers)
        self.assertEqual([entry["id"] for entry in entries], ["p1", "p0"])
        self.assertTrue(entries[0]["text"].startswith("1. "))
        self.assertTrue(entries[1]["text"].startswith("2. "))
        self.assertEqual(citations.in_text([first, second], "vancouver", ["p1", "p0"]), "[2, 1]")

    def test_missing_year_and_invalid_doi(self):
        paper = sample_paper(year="", doi="not-a-doi")
        self.assertEqual(citations.in_text([paper], "harvard"), "(Doe & Smith, n.d.)")
        self.assertIn("(n.d.).", citations.reference_entry(paper, "apa"))
        self.assertNotIn("doi.org", citations.reference_entry(paper, "apa"))
        self.assertEqual(citations.in_text([], "apa"), "")
        self.assertEqual(citations.bibliography([]), "")


class CitationExportTests(unittest.TestCase):
    def test_bibtex_ris_and_csl_exports_include_metadata(self):
        papers = [sample_paper("p0", title="A & B_study")]

        def ris(paper):
            item = dict(paper)
            item["keywords"] = list(item.get("keywords") or [])
            return library._references("ris", [item]).decode("utf-8")

        self.assertIn("TY  - JOUR", ris(papers[0]))
        self.assertIn("AU  - Doe, Jane", ris(papers[0]))
        self.assertIn("KW  - literacy", ris(papers[0]))
        self.assertIn("ER  -", ris(papers[0]))
        bibtex = library._references("bibtex", [sample_paper("p0")]).decode("utf-8")
        self.assertIn("@article{litreva1,", bibtex)
        self.assertIn("title = {Study p0}", bibtex)
        self.assertIn("author = {Doe, Jane and Smith, Bob}", bibtex)
        escaped = library._references("bibtex", [sample_paper("p0")]).decode("utf-8")
        self.assertIn("10.1234/ABC", escaped)
        csl = json.loads(library.csl_json(papers).decode("utf-8"))
        self.assertEqual(csl[0]["id"], "p0")
        self.assertEqual(csl[0]["type"], "article-journal")
        self.assertEqual(csl[0]["issued"], {"date-parts": [[2024]]})
        self.assertEqual(csl[0]["DOI"], "https://doi.org/10.1234/ABC")

    def test_word_export_uses_disambiguated_author_date_labels(self):
        project = quality_test.reviewed(2)
        for index, paper in enumerate(project["papers"]):
            paper.update(title=f"Study {index}", authors="Doe, Jane", year="2024",
                         journal="Journal of Tests", volume="1", issue="2", pagination="1-9",
                         doi=f"10.1234/{index}")
        project["citation_style"] = "apa"
        project["draft"] = ("# Pendahuluan\nLinked evidence [@p0;p1] supports the claim.\n\n"
                            "# Kesimpulan\nFurther work is needed.")
        data = library._word(project)
        paragraphs = [paragraph.text for paragraph in Document(io.BytesIO(data)).paragraphs]
        self.assertIn("Linked evidence (Doe, 2024a; Doe, 2024b) supports the claim.", paragraphs)
        references = [text for text in paragraphs if text.startswith("Doe, J. (2024")]
        self.assertEqual(len(references), 2)
        self.assertIn("(2024a). Study 0", references[0])
        self.assertIn("(2024b). Study 1", references[1])

    def test_word_export_supports_mla_and_chicago(self):
        for style, linked, first_ref, second_ref in (
            ("mla", "(Adams; Doe and Smith)",
             "Adams, Amy. “Study 0.”", "Doe, Jane, and Bob Smith. “Study 1.”"),
            ("chicago", "(Adams 2024; Doe and Smith 2024)",
             "Adams, Amy. 2024. “Study 0.”", "Doe, Jane, and Bob Smith. 2024. “Study 1.”"),
        ):
            project = quality_test.reviewed(2)
            project["papers"][0].update(title="Study 0", authors="Adams, Amy", year="2024",
                                        journal="Journal 0", volume="1", issue="2", pagination="1-9",
                                        doi="10.1234/0")
            project["papers"][1].update(title="Study 1", authors="Doe, Jane; Smith, Bob", year="2024",
                                        journal="Journal 1", volume="2", issue="3", pagination="10-20",
                                        doi="10.1234/1")
            project["citation_style"] = style
            project["draft"] = ("# Pendahuluan\nLinked evidence [@p0;p1] supports the claim.\n\n"
                                "# Kesimpulan\nFurther work is needed.")
            data = library._word(project)
            paragraphs = [paragraph.text for paragraph in Document(io.BytesIO(data)).paragraphs]
            self.assertIn("Linked evidence " + linked + " supports the claim.", paragraphs, style)
            self.assertTrue(any(text.startswith(first_ref) for text in paragraphs), (style, paragraphs))
            self.assertTrue(any(text.startswith(second_ref) for text in paragraphs), (style, paragraphs))
            self.assertFalse(any("et al.." in text for text in paragraphs), style)


class CitationHttpTests(unittest.TestCase):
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
        self.project = quality_test.reviewed(2)
        for index, paper in enumerate(self.project["papers"]):
            paper.update(title=f"Study {index}", authors="Doe, Jane", year="2024",
                         journal=f"Journal {index}", volume="1", issue="2", pagination="1-9",
                         doi=f"10.1234/{index}", keywords=["literacy"])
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

    def test_citation_and_bibliography_disambiguate_author_year(self):
        response, result = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0", "p1"], "style": "apa", "mode": "citation"})
        self.assertEqual(response.status, 200, result)
        self.assertEqual(result["text"], "(Doe, 2024a; Doe, 2024b)")
        self.assertEqual(result["count"], 2)
        self.assertEqual(result["entries"], [])
        response, bibliography = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p1", "p0"], "style": "apa", "mode": "bibliography"})
        self.assertEqual(response.status, 200, bibliography)
        self.assertEqual([entry["id"] for entry in bibliography["entries"]], ["p0", "p1"])
        self.assertIn("(2024a). Study 0", bibliography["entries"][0]["text"])
        self.assertIn("(2024b). Study 1", bibliography["entries"][1]["text"])
        self.assertEqual(bibliography["text"],
                         "\n".join(entry["text"] for entry in bibliography["entries"]))

    def test_ordered_ids_control_numeric_numbering(self):
        response, result = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0", "p1"], "ordered_ids": ["p1"], "style": "vancouver",
            "mode": "citation"})
        self.assertEqual(response.status, 200, result)
        self.assertEqual(result["text"], "[2, 1]")
        _, bibliography = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0", "p1"], "ordered_ids": ["p1"],
            "style": "vancouver", "mode": "bibliography"})
        self.assertEqual([entry["id"] for entry in bibliography["entries"]], ["p1", "p0"])
        self.assertTrue(bibliography["entries"][0]["text"].startswith("1. "))
        self.assertEqual(bibliography["entries"][0]["index"], 1)

    def test_export_modes(self):
        response, bibtex = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0", "p1"], "style": "apa", "mode": "bibtex"})
        self.assertEqual(response.status, 200, bibtex)
        self.assertIn("@article{litreva1,", bibtex["text"])
        self.assertIn("@article{litreva2,", bibtex["text"])
        self.assertIn("keywords = {literacy}", bibtex["text"])
        response, ris = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0"], "style": "apa", "mode": "ris"})
        self.assertEqual(response.status, 200, ris)
        self.assertIn("TY  - JOUR", ris["text"])
        self.assertIn("KW  - literacy", ris["text"])
        response, csl = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0", "p1"], "style": "apa", "mode": "csl"})
        self.assertEqual(response.status, 200, csl)
        parsed = json.loads(csl["text"])
        self.assertEqual([item["id"] for item in parsed], ["p0", "p1"])
        self.assertEqual(csl["count"], 2)

    def test_validation_missing_project_and_unknown_reference(self):
        for body in (
            {"id": self.project["id"], "paper_ids": [], "style": "apa", "mode": "citation"},
            {"id": self.project["id"], "paper_ids": "p0", "style": "apa", "mode": "citation"},
            {"id": self.project["id"], "paper_ids": ["p0"], "style": "unknown", "mode": "citation"},
            {"id": self.project["id"], "paper_ids": ["p0"], "style": "apa", "mode": "html"},
            {"id": self.project["id"], "paper_ids": ["p0", "p0x"], "style": "apa", "mode": "citation"},
            {"id": self.project["id"], "paper_ids": ["p0"], "ordered_ids": ["p0", {}], "style": "apa", "mode": "citation"},
            {"id": self.project["id"], "paper_ids": ["p0"], "ordered_ids": "p0", "style": "apa", "mode": "citation"},
        ):
            response, result = self.request("POST", "/api/library/cite", body)
            self.assertEqual(response.status, 422, (body, result))
        response, missing = self.request("POST", "/api/library/cite", {
            "id": "does-not-exist", "paper_ids": ["p0"], "style": "apa", "mode": "citation"})
        self.assertEqual(response.status, 404, missing)

    def test_duplicate_ids_are_deduplicated_and_citation_is_read_only(self):
        before = self.request("GET", "/api/project/" + self.project["id"])[1]
        response, result = self.request("POST", "/api/library/cite", {
            "id": self.project["id"], "paper_ids": ["p0", "p0", "p1"], "style": "harvard",
            "mode": "citation"})
        self.assertEqual(response.status, 200, result)
        self.assertEqual(result["count"], 2)
        self.assertEqual(result["text"], "(Doe, 2024a; Doe, 2024b)")
        after = self.request("GET", "/api/project/" + self.project["id"])[1]
        self.assertEqual(after["rev"], before["rev"])
        self.assertEqual(after["draft"], before["draft"])


if __name__ == "__main__":
    unittest.main()
