"""Evidence coverage, meta-analysis diagnostics, tables, readiness, package and duplicates."""
import io
import json
import unittest
import zipfile
from unittest import mock

from docx import Document

import intelligence
import library
import manuscript
import meta_extra
import pipeline_test
import review_tools
import server

TEXT = pipeline_test.TEXT


def reviewed(count=2):
    project = pipeline_test.review([pipeline_test.record(n) for n in range(count)])
    project["cells"] = [{"paper_id": f"p{n}", "column": "Findings", "value": f"Value {n}", "quote": TEXT, "page": 1,
                         "status": "found"} for n in range(count)]
    vote = {"votes": {"A": {"vote": "include"}, "B": {"vote": "include"}}}
    project["methods"]["screen"] = {json.dumps([f"p{n}", stage], separators=(",", ":")): vote
                                    for n in range(count) for stage in ("abstract", "full")}
    project["draft"] = "Review\n\nAbstract\nShort.\n\nResults\nScores improved. [1]\n\nReferences\n[1] Doe, Jane (2024). Study 0."
    project["claims"] = [{"text": "Scores improved. [1]", "paper_id": "p0", "quote": TEXT, "page": 1}]
    return project


class EvidenceTests(unittest.TestCase):
    def test_every_study_keeps_a_row_under_a_small_budget(self):
        cells = [{"paper_id": f"p{n}", "title": "T" * 80, "column": c, "value": "v" * 300, "quote": "q" * 600}
                 for n in range(30) for c in ("a", "b", "c")]
        rows = intelligence.evidence_rows(cells, 12_000)
        self.assertEqual(len({cells[r["id"]]["paper_id"] for r in rows}), 30)
        self.assertLessEqual(sum(len(json.dumps(r)) for r in rows), 12_000)
        self.assertEqual([r["id"] for r in rows], sorted(r["id"] for r in rows))

    def test_large_budget_keeps_everything_unchanged(self):
        cells = [{"paper_id": "p", "title": "T", "column": "a", "value": "v", "quote": "q"}] * 3
        self.assertEqual([r["quote"] for r in intelligence.evidence_rows(cells, 90_000)], ["q"] * 3)


class MetaTests(unittest.TestCase):
    def test_t_distribution_matches_published_values(self):
        for df, value in ((1, 12.7062), (2, 4.3027), (10, 2.2281), (30, 2.0423)):
            self.assertAlmostEqual(meta_extra.t_critical(df), value, places=3)
        self.assertAlmostEqual(meta_extra.t_p_value(2.0, 10), 0.07339, places=4)

    def test_diagnostics(self):
        studies = [{"label": str(i), "effect": e, "se": s} for i, (e, s) in
                   enumerate(((.1, .1), (.5, .2), (.9, .25), (.4, .15), (.7, .3)))]
        result = review_tools.meta(studies, "random", "MD")
        summary, extra = result["summary"], result["extra"]
        self.assertLess(extra["hartung_knapp"]["lo"], summary["lo"])
        self.assertLess(extra["prediction"]["lo"], summary["lo"])
        self.assertGreater(extra["prediction"]["hi"], summary["hi"])
        tau = extra["paule_mandel"]["tau2"]
        rows = [{"effect": s["effect"], "se": s["se"]} for s in studies]
        self.assertAlmostEqual(meta_extra._weighted(rows, tau)[2], 4, places=6)
        self.assertTrue(0 <= extra["egger"]["p"] <= 1)
        fixed = review_tools.meta(studies, "fixed", "MD")["extra"]
        self.assertEqual(list(fixed), ["egger"])

    def test_identical_standard_errors_have_no_egger_test(self):
        self.assertIsNone(meta_extra.egger([{"effect": e, "se": .2} for e in (.1, .2, .3)]))


class ManuscriptTests(unittest.TestCase):
    def test_kappa(self):
        project = reviewed(2)
        key = json.dumps(["p1", "full"], separators=(",", ":"))
        project["methods"]["screen"][key] = {"votes": {"A": {"vote": "include"}, "B": {"vote": "exclude"}}}
        result = manuscript.agreement(project)
        self.assertEqual(result["abstract"]["agreement"], 1)
        self.assertEqual(result["full"]["agreement"], .5)
        self.assertEqual(result["full"]["kappa"], 0)

    def test_grade_is_only_what_the_author_rated(self):
        project = reviewed()
        self.assertIsNone(manuscript.certainty(project)[0])
        project["methods"]["grade"] = {"start": "high", "downgrade": {"risk": 1, "imprecision": 2}}
        self.assertEqual(manuscript.certainty(project)[0], "very_low")

    def test_readiness_blocks_and_tables(self):
        project = reviewed()
        messages = " ".join(row["message"] for row in manuscript.readiness(project) if row["level"] == "block")
        self.assertIn("studi inklusi belum disitasi", messages)
        self.assertIn("deklarasi", messages)
        self.assertIn("penelusuran", messages)
        titles = [table[0] for table in manuscript.tables(project)]
        self.assertEqual(titles, ["Characteristics of included studies"])

    def test_word_export_includes_tables_and_new_styles(self):
        project = reviewed()
        for style in ("existing", "apa", "vancouver", "harvard", "ieee"):
            data = library.export("docx", {**project, "citation_style": style})[0]
            document = Document(io.BytesIO(data))
            self.assertEqual(document.tables[-1].rows[1].cells[0].text, "Doe (2024)")

    def test_submission_package(self):
        project = reviewed()
        project["columns"] = ["=cmd"]
        project["cells"][0]["column"] = "=cmd"
        name_data = library.export("package", project)
        with zipfile.ZipFile(io.BytesIO(name_data[0])) as archive:
            names = set(archive.namelist())
            self.assertTrue({"manuscript.docx", "manuscript.tex", "title-page.docx", "cover-letter.docx",
                             "prisma-2020-checklist.docx", "READINESS.txt", "supplement/extraction.csv",
                             "supplement/search-strategy.csv", "supplement/included-studies.ris"} <= names)
            self.assertIn("'=cmd", archive.read("supplement/extraction.csv").decode("utf-8-sig"))
            title = Document(io.BytesIO(archive.read("title-page.docx")))
            self.assertIn("TO BE COMPLETED: author names", " ".join(p.text for p in title.paragraphs))
            self.assertIn(r"\begin{longtable}", archive.read("manuscript.tex").decode())


class ReviewTests(unittest.TestCase):
    def test_peer_review_keeps_only_usable_comments(self):
        answer = {"summary": "s", "comments": [{"severity": "fatal", "issue": "No registration."}, {"issue": ""}, "x"]}
        with mock.patch.object(intelligence, "_ask", return_value=answer):
            result = manuscript.peer_review(reviewed())
        self.assertEqual([(c["severity"], c["issue"]) for c in result["comments"]], [("minor", "No registration.")])

    def test_prior_reviews_lists_only_reviews_and_reports_errors(self):
        def search(query, sources):
            if sources == ["Crossref"]:
                raise OSError("offline")
            return {"items": [{"title": "Tutoring: a systematic review", "year": "2023"}, {"title": "A trial"}],
                    "errors": {}}
        result = manuscript.prior_reviews(reviewed(), search)
        self.assertEqual([row["year"] for row in result["results"]], ["2023"])
        self.assertIn("Crossref: offline", result["errors"])


class DuplicateTests(unittest.TestCase):
    def test_same_report_without_doi_is_merged_but_different_dois_are_not(self):
        base = {"title": "A long enough title about language programmes for adults", "authors": "Doe, Jane",
                "year": "2024"}
        project = {"papers": [{**base, "id": "a", "doi": "10.1234/x"}]}
        self.assertEqual(server.merge(project, [{**base, "id": "b"}]), ["a"])
        self.assertEqual(server.merge(project, [{**base, "id": "c", "doi": "10.1234/y"}]), ["c"])
        self.assertEqual(server.merge(project, [{**base, "id": "d", "title": "Editorial"}]), ["d"])


if __name__ == "__main__":
    unittest.main()
