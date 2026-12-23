"""Tests for Cohen's kappa, quantitative review metrics, integrity, living updates, overlap and audit."""
import hashlib
import io
import json
import threading
import unittest
import urllib.parse
import zipfile
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import discovery
import integrity
import library
import living
import manuscript
import quality_test
import review_metrics
import server
from team import Team


def http_project():
    project = quality_test.reviewed(2)
    project["methods"]["generation"] = {"kind": "systematic"}
    return project


class KappaTests(unittest.TestCase):
    def test_cohen_kappa_matches_hand_calculation(self):
        pairs = [("include", "include")] * 20 + [("include", "exclude")] * 5 \
            + [("exclude", "include")] * 5 + [("exclude", "exclude")] * 20
        result = review_metrics.cohen_kappa(pairs, ["include", "exclude"])
        self.assertEqual(result["n"], 50)
        self.assertAlmostEqual(result["agreement"], .8)
        self.assertAlmostEqual(result["expected"], .5)
        self.assertAlmostEqual(result["kappa"], .6)
        self.assertAlmostEqual(result["pabak"], .6)
        expected_se = (0.8 * 0.2 / (50 * 0.25)) ** 0.5
        self.assertAlmostEqual(result["se"], expected_se)
        self.assertAlmostEqual(result["ci_low"], .6 - 1.96 * expected_se)
        self.assertAlmostEqual(result["ci_high"], .6 + 1.96 * expected_se)
        self.assertEqual(result["interpretation"], "moderate")
        self.assertEqual(len(result["table"]), 4)

    def test_kappa_handles_missing_and_degenerate_input(self):
        empty = review_metrics.cohen_kappa([(None, "include"), ("", "exclude")])
        self.assertEqual(empty["n"], 0)
        self.assertIsNone(empty["kappa"])
        self.assertEqual(empty["interpretation"], "undefined")
        same = review_metrics.cohen_kappa([("include", "include"), ("include", "include")])
        self.assertEqual(same["agreement"], 1)
        self.assertIsNone(same["kappa"])
        self.assertEqual(same["pabak"], 1)
        self.assertEqual(review_metrics.kappa_interpretation(.81), "almost_perfect")
        self.assertEqual(review_metrics.kappa_interpretation(-.1), "poor")

    def test_manual_matrix_and_pairs_validation(self):
        result = review_metrics.manual_kappa({"labels": ["Include", "Exclude"],
                                              "matrix": [[20, 5], [5, 20]]})
        self.assertAlmostEqual(result["kappa"], .6)
        self.assertEqual([cell["count"] for cell in result["table"]], [20, 5, 5, 20])
        pairs = review_metrics.manual_kappa({"pairs": [{"a": "include", "b": "include"},
                                                       {"a": "exclude", "b": "include"}]})
        self.assertEqual(pairs["n"], 2)
        self.assertEqual(pairs["agreement"], .5)
        for bad in ({"matrix": [[1, 2], [3]], "labels": ["A", "B"]},
                    {"matrix": [[1, 2], [3, 4]], "labels": ["A"]},
                    {"matrix": [[1, -1], [0, 0]], "labels": ["A", "B"]},
                    {"matrix": [[1.5, 0], [0, 0]], "labels": ["A", "B"]},
                    {"matrix": [[0, 0], [0, 0]], "labels": ["A", "B"]},
                    {"pairs": []}, {}):
            with self.assertRaises(ValueError):
                review_metrics.manual_kappa(bad)

    def test_screening_metrics_flow_yield_extraction_and_appraisal(self):
        project = server.new_project("Review")
        project["columns"] = ["Findings"]
        project["papers"] = [
            {"id": "a", "title": "A", "doi": "10.1234/a", "abstract": "x", "pages": ["text"], "study_id": "s1"},
            {"id": "b", "title": "B", "doi": "10.1234/b", "abstract": "x", "pages": [], "study_id": "s2"},
            {"id": "c", "title": "C", "doi": "10.1234/c", "abstract": "x", "pages": [], "study_id": "s3"},
            {"id": "d", "title": "D", "doi": "10.1234/d", "abstract": "x", "pages": [], "study_id": "s4"},
            {"id": "dup", "title": "A copy", "doi": "10.1234/a"},
        ]
        project["methods"]["duplicateRecords"] = {"dup": True}
        key = lambda pid, stage: json.dumps([pid, stage], separators=(",", ":"))
        screen = project["methods"]["screen"] = {}
        for pid, first, second in (("a", "include", "include"), ("b", "include", "exclude"),
                                   ("c", "exclude", "exclude")):
            screen[key(pid, "abstract")] = {"votes": {"A": {"vote": first}, "B": {"vote": second}}}
        screen[key("b", "abstract")]["resolution"] = {"vote": "include"}
        screen[key("a", "full")] = {"votes": {"A": {"vote": "include"}, "B": {"vote": "include"}}}
        screen[key("b", "full")] = {"votes": {"A": {"vote": "include"}, "B": {"vote": "exclude"}},
                                    "resolution": {"vote": "exclude"}}
        project["cells"] = [{"paper_id": "a", "column": "Findings", "value": "val", "status": "found"}]
        project["methods"]["appraisals"] = [{"paper_id": "a", "framework": "RoB 2", "domain": "Randomization"}]
        metrics = review_metrics.summary(project)
        records = metrics["records"]
        self.assertEqual(records["raw"], 5)
        self.assertEqual(records["duplicates_removed"], 1)
        self.assertEqual(records["screened"], 4)
        self.assertEqual(records["abstract_include"], 2)
        self.assertEqual(records["abstract_exclude"], 1)
        self.assertEqual(records["abstract_pending"], 1)
        self.assertEqual(records["reports_sought"], 2)
        self.assertEqual(records["full_include"], 1)
        self.assertEqual(records["full_exclude"], 1)
        self.assertEqual(records["full_pending"], 0)
        self.assertEqual(records["studies_included"], 1)
        self.assertAlmostEqual(metrics["yield"]["inclusion_rate"], .25)
        self.assertAlmostEqual(metrics["yield"]["nnr"], 4)
        self.assertAlmostEqual(metrics["extraction"]["coverage"], 1)
        self.assertAlmostEqual(metrics["appraisal"]["coverage"], 1)
        self.assertEqual(metrics["appraisal"]["manual_records"], 1)
        self.assertIn("abstract", metrics["kappa"])
        self.assertEqual(metrics["kappa"]["abstract"]["n"], 3)
        self.assertAlmostEqual(metrics["kappa"]["abstract"]["agreement"], 2 / 3)
        self.assertAlmostEqual(metrics["kappa"]["abstract"]["kappa"], .4)
        self.assertEqual(metrics["extraction"]["cells_possible"], 1)
        self.assertEqual(metrics["exclusion_reasons"][0]["reason"], "Alasan belum tercatat")


class IntegrityTests(unittest.TestCase):
    def test_crossref_and_openalex_flag_parsing(self):
        work = {"DOI": "10.1234/work", "title": ["Retraction: A trial"], "type": "journal-article"}
        flags = integrity.flags_from_crossref(work)
        self.assertEqual([flag["kind"] for flag in flags], ["retracted"])
        work = {"DOI": "10.1234/work", "title": ["A trial"], "updated-by": [
            {"type": "retraction", "DOI": "10.1234/work", "updated": {"date-parts": [[2024, 5, 1]]}}],
            "relation": {"expression-of-concern": [{"id": "10.1234/notice", "id-type": "doi"}],
                         "is-corrected-by": [{"id": "https://example.org/correction", "id-type": "uri"}]}}
        flags = integrity.flags_from_crossref(work)
        self.assertEqual({flag["kind"] for flag in flags}, {"retracted", "expression_of_concern", "correction"})
        self.assertTrue(any(flag["url"] == "https://example.org/correction" for flag in flags))
        openalex = {"doi": "https://doi.org/10.1234/work", "is_retracted": True, "type": "article"}
        self.assertEqual([flag["kind"] for flag in integrity.flags_from_openalex(openalex)], ["retracted"])
        self.assertEqual(integrity.flags_from_openalex({"type": "retraction", "doi": "10.1234/x"})[0]["kind"], "retracted")

    def test_check_paper_reports_errors_and_never_hides_failures(self):
        paper = {"id": "p", "title": "T", "doi": "https://doi.org/10.1234/x"}
        no_doi = integrity.check_paper({"id": "q", "title": "T"})
        self.assertEqual(no_doi["status"], "unchecked")
        self.assertEqual(no_doi["errors"], ["DOI belum tersedia."])
        offline = integrity.check_paper(paper, crossref_fetcher=lambda doi: (_ for _ in ()).throw(OSError("down")),
                                        openalex_fetcher=lambda doi: (_ for _ in ()).throw(OSError("down")))
        self.assertEqual(offline["status"], "error")
        self.assertEqual(len(offline["errors"]), 2)
        partial = integrity.check_paper(paper, crossref_fetcher=lambda doi: {"DOI": doi, "title": ["T"]},
                                        openalex_fetcher=lambda doi: (_ for _ in ()).throw(OSError("down")))
        self.assertEqual(partial["status"], "partial")
        self.assertEqual(partial["sources"], ["Crossref"])
        flagged = integrity.check_paper(paper, crossref_fetcher=lambda doi: {"DOI": doi, "updated-by": [{"type": "retraction"}]},
                                        openalex_fetcher=lambda doi: {"is_retracted": True})
        self.assertEqual(flagged["status"], "flagged")
        self.assertEqual(sorted(flag["kind"] for flag in flagged["flags"]), ["retracted", "retracted"])

    def test_capture_cache_and_force_recheck(self):
        project = {"papers": [
            {"id": "a", "title": "A", "doi": "10.1234/a", "integrity_flags": [{"kind": "retracted", "source": "OpenAlex"}]},
            {"id": "b", "title": "B", "doi": "10.1234/b"},
            {"id": "c", "title": "C", "role": "example", "is_retracted": True},
            {"id": "d", "title": "No DOI"}], "methods": {}}
        self.assertEqual(integrity.capture(project), ["a"])
        self.assertEqual(integrity.summary(project)["flagged"], 1)
        self.assertIn("a", integrity.summary(project)["flagged_ids"])

        def crossref(doi):
            return {"DOI": doi, "updated-by": [{"type": "retraction"}]} if doi == "10.1234/b" else {"DOI": doi}

        first = integrity.check_project(project, crossref_fetcher=crossref, openalex_fetcher=lambda doi: {"doi": doi})
        self.assertEqual(first["processed"], 1)
        self.assertEqual(integrity.summary(project)["checked"], 2)
        self.assertEqual(integrity.summary(project)["flagged"], 2)
        second = integrity.check_project(project, crossref_fetcher=crossref, openalex_fetcher=lambda doi: {"doi": doi})
        self.assertEqual(second["processed"], 0)
        forced = integrity.check_project(project, crossref_fetcher=crossref, openalex_fetcher=lambda doi: {"doi": doi}, force=True)
        self.assertEqual(forced["processed"], 2)
        # A failed recheck keeps the previous flags instead of turning a flagged record clear.
        failed = integrity.check_project(project, crossref_fetcher=lambda doi: (_ for _ in ()).throw(OSError("down")),
                                         openalex_fetcher=lambda doi: (_ for _ in ()).throw(OSError("down")),
                                         only_ids=["b"])
        self.assertEqual(failed["processed"], 1)
        self.assertEqual(project["methods"]["integrity"]["records"]["b"]["status"], "error")
        self.assertTrue(project["methods"]["integrity"]["records"]["b"]["flags"])

    def test_readiness_blocks_included_retracted_paper(self):
        project = quality_test.reviewed(2)
        project["papers"][0]["integrity_flags"] = [{"kind": "retracted", "label": "Retracted", "source": "OpenAlex"}]
        integrity.capture(project)
        checks = manuscript.readiness(project)
        blocks = [row for row in checks if row["level"] == "block" and row["area"] == "Integritas referensi"]
        self.assertEqual(len(blocks), 1)
        self.assertIn("Doe (2024)", blocks[0]["message"])
        self.assertIn("retracted", blocks[0]["message"])


class LivingTests(unittest.TestCase):
    def test_living_update_adds_new_records_and_preserves_decisions(self):
        project = quality_test.reviewed(2)
        project["methods"]["generation"] = {"kind": "systematic"}
        project["methods"]["savedSearches"] = [{"name": "Main", "date": "2026-01-01", "source": "Crossref", "metrics": {},
            "session": {"query": "tutoring", "sources": ["Crossref"], "fields": {}, "strategies": {"Crossref": ""},
                        "queryStyle": "source-v2"}}]
        before_votes = json.dumps(project["methods"]["screen"], sort_keys=True)
        before_cells = json.dumps(project["cells"], sort_keys=True)
        calls = []

        def search(query, sources, start, end, **kwargs):
            calls.append((query, sources, start, end, kwargs))
            return {"items": [{"id": "other-id", "title": "Study 0", "doi": "https://doi.org/10.1234/0"},
                              {"title": "New trial", "authors": "New, A", "doi": "10.1234/new", "year": "2025"},
                              {"id": "dup-1", "title": "New trial but different id", "doi": "10.1234/new"}],
                    "errors": {}, "totals": {"Crossref": 3}, "executed": {"Crossref": "tutoring executed"}}

        entry = living.update(project, {"cutoff": "2025"}, search, server.merge, now="2026-12-23T00:00:00+00:00")
        self.assertEqual(calls[0][:4], ("tutoring", ["Crossref"], 2025, 2026))
        self.assertEqual(entry["found"], 2)
        self.assertEqual(entry["matched"], 1)
        self.assertEqual(len(entry["added"]), 1)
        self.assertEqual(len(project["papers"]), 3)
        new_id = entry["added"][0]
        new_paper = next(paper for paper in project["papers"] if paper["id"] == new_id)
        self.assertEqual(new_paper["living_update"]["id"], entry["id"])
        self.assertEqual(json.dumps(project["methods"]["screen"], sort_keys=True), before_votes)
        self.assertEqual(json.dumps(project["cells"], sort_keys=True), before_cells)
        self.assertEqual(project["methods"]["searches"][-1]["living_update"], entry["id"])
        self.assertEqual(project["methods"]["protocolHistory"][-1]["event"], "living_update")
        self.assertEqual(entry["prisma"]["raw"], 3)
        self.assertEqual(entry["protocol_version"], 0)
        self.assertEqual(living.summary(project)["updates"], 1)

    def test_living_validation_and_search_selection(self):
        project = {"papers": [], "methods": {"searches": [
            {"query": "fallback", "source": "Crossref", "fields": {}, "error": ""}]}}
        specs = living.search_specs(project)
        self.assertEqual(specs[0]["query"], "fallback")
        for bad in (None, "", "26", "2025-13-01"):
            with self.assertRaises(ValueError):
                living.update(project, {"cutoff": bad}, lambda *args, **kwargs: {})
        with self.assertRaises(ValueError):
            living.update({"papers": [], "methods": {}}, {"cutoff": "2025"}, lambda *args, **kwargs: {})
        saved = {"papers": [], "methods": {"savedSearches": [
            {"name": "A", "session": {"query": "one", "sources": ["Crossref"]}},
            {"name": "B", "session": {"query": "two", "strategies": {"OpenAlex": "native two"}, "queryStyle": "source-v2"}}]}}
        self.assertEqual([spec["name"] for spec in living.search_specs(saved)], ["A", "B"])
        self.assertEqual(living.search_specs(saved, "b")[0]["sources"], ["OpenAlex"])
        with self.assertRaises(ValueError):
            living.search_specs(saved, "missing")

    def test_living_records_source_error_and_keeps_going(self):
        project = {"papers": [], "methods": {"savedSearches": [
            {"name": "S", "session": {"query": "q", "sources": ["Crossref", "OpenAlex"], "strategies": {}}}]}}

        def search(query, sources, start, end, **kwargs):
            if sources == ["Crossref"]:
                raise OSError("quota")
            return {"items": [{"title": "Found", "doi": "10.1/found"}], "errors": {}, "totals": {"OpenAlex": 1},
                    "executed": {"OpenAlex": "q openalex"}}

        entry = living.update(project, {"cutoff": "2025", "year_to": "2026"}, search)
        self.assertTrue(any("Crossref: quota" in message for message in entry["errors"]))
        self.assertEqual(entry["added"], [project["papers"][0]["id"]])
        self.assertEqual(entry["per_source"]["OpenAlex"]["count"], 1)
        self.assertEqual(entry["per_source"]["Crossref"]["error"], "quota")


class OverlapTests(unittest.TestCase):
    def test_similarity_and_overlap_classification(self):
        similarity = manuscript.overlap_similarity("tutoring programs adult literacy", "Tutoring programs for adult literacy: a systematic review")
        self.assertEqual(similarity["shared"], ["adult", "literacy", "programs", "tutoring"])
        self.assertGreater(similarity["score"], .5)
        project = quality_test.reviewed(2)
        project["question"] = "tutoring programs adult literacy"

        def search(query, sources):
            if sources == ["Crossref"]:
                raise OSError("offline")
            return {"items": [{"title": "Tutoring programs for adult literacy: a systematic review", "year": "2024",
                               "doi": "10.1/review", "source": "OpenAlex"},
                              {"title": "A randomized trial", "year": "2023"}], "errors": {}}

        result = manuscript.overlap_check(project, search)
        self.assertEqual(result["counts"]["high"], 1)
        self.assertEqual(result["highest"], "high")
        self.assertEqual(result["results"][0]["level"], "high")
        self.assertIn("Crossref: offline", result["errors"])
        self.assertEqual({row["name"] for row in result["registry_links"]}, {"PROSPERO", "Cochrane Library"})


class AuditTests(unittest.TestCase):
    def test_audit_package_manifest_and_formula_safety(self):
        project = quality_test.reviewed(2)
        project["papers"][0]["title"] = "=HYPERLINK(\"http://evil\")"
        project["methods"]["protocols"] = [{"v": 1, "text": "Include adults", "at": "2026-01-01"}]
        project["methods"]["protocolHistory"] = [{"v": 1, "at": "2026-01-01", "event": "created", "note": "v1"}]
        project["methods"]["overlapCheck"] = {"topic": "q", "counts": {"high": 0}, "results": [], "errors": []}
        data, mime, filename = library.export("audit", project)
        self.assertEqual(mime, "application/zip")
        self.assertTrue(filename.endswith("-audit.zip"))
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = set(archive.namelist())
            required = {"README.txt", "manifest.json", "protocol.md", "protocol.json", "search-strategy.csv",
                        "searches.json", "duplicates.csv", "screening.csv", "extraction.csv",
                        "appraisals.csv", "analysis.json", "prisma.json", "metrics.json", "agreement.json",
                        "integrity.json", "records.csv", "records.json", "records.ris", "included-studies.ris"}
            self.assertTrue(required <= names, required - names)
            self.assertTrue(archive.read("records.csv").decode("utf-8-sig").lstrip("\ufeff").count("'=HYPERLINK") >= 1)
            manifest = json.loads(archive.read("manifest.json"))
            listed = {row["path"]: row for row in manifest["files"]}
            self.assertEqual(set(listed), names - {"manifest.json"})
            for path, row in listed.items():
                content = archive.read(path)
                self.assertEqual(row["bytes"], len(content))
                self.assertEqual(row["sha256"], hashlib.sha256(content).hexdigest())
            self.assertIn("Include adults", archive.read("protocol.md").decode())
            self.assertIn("'=HYPERLINK", archive.read("records.csv").decode("utf-8-sig"))

    def test_audit_export_word_and_package_unchanged(self):
        project = quality_test.reviewed(2)
        for fmt in ("package", "docx"):
            data, _mime, _filename = library.export(fmt, project)
            self.assertTrue(len(data) > 100)


class ReviewQualityHttpTests(unittest.TestCase):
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
        self.project = http_project()
        server.insert(self.project, pdfs=[])

    def _stop(self):
        self.http.shutdown()
        self.worker.join(timeout=5)

    def request(self, method, path, body=None, raw=False):
        self.conn.request(method, path, json.dumps(body) if body is not None else None,
                          {"Content-Type": "application/json"})
        response = self.conn.getresponse()
        content = response.read()
        if raw:
            return response, content
        return response, json.loads(content) if content else {}

    def live_project(self):
        _, current = self.request("GET", "/api/project/" + self.project["id"])
        return current

    def test_kappa_and_review_metrics_endpoints(self):
        response, result = self.request("POST", "/api/kappa",
                                        {"labels": ["Include", "Exclude"], "matrix": [[20, 5], [5, 20]]})
        self.assertEqual(response.status, 200, result)
        self.assertAlmostEqual(result["kappa"], .6)
        response, bad = self.request("POST", "/api/kappa", {"matrix": [[1]], "labels": ["A"]})
        self.assertEqual(response.status, 422)

        project = self.live_project()
        key = json.dumps(["p1", "full"], separators=(",", ":"))
        project["methods"]["screen"][key] = {"votes": {"A": {"vote": "include"}, "B": {"vote": "exclude"}},
                                            "resolution": {"vote": "include"}}
        response, saved = self.request("POST", "/api/save", {"id": project["id"], "rev": project["rev"], "project": project})
        self.assertEqual(response.status, 200, saved)
        response, data = self.request("POST", "/api/review-metrics", {"id": project["id"], "rev": saved["rev"]})
        self.assertEqual(response.status, 200, data)
        self.assertEqual(data["agreement"]["full"]["agreement"], .5)
        self.assertEqual(data["agreement"]["full"]["kappa"], 0)
        self.assertIn("abstract", data["agreement"])
        self.assertEqual(data["metrics"]["records"]["screened"], 2)
        self.assertEqual(data["metrics"]["records"]["studies_included"], 2)
        self.assertEqual(data["labels"]["moderate"], "Sedang")
        self.assertIn("updates", data["living"])

    def test_integrity_check_endpoint_and_extraction_guard(self):
        retracted = {"DOI": "10.1234/0", "title": ["Study 0"], "updated-by": [{"type": "retraction"}]}
        def crossref(doi):
            return retracted if doi.endswith("/0") else {"DOI": doi, "title": ["Study 1"]}
        with patch.object(library, "_crossref",
                          side_effect=lambda path: crossref(urllib.parse.unquote(path).lstrip("/"))), \
                patch.object(discovery, "get", return_value={"doi": "https://doi.org/10.1234/1"}):
            response, updated = self.request("POST", "/api/integrity-check",
                                             {"id": self.project["id"], "rev": self.project["rev"]})
        self.assertEqual(response.status, 200, updated)
        record = updated["methods"]["integrity"]["records"]["p0"]
        self.assertEqual(record["status"], "flagged")
        self.assertEqual(record["flags"][0]["kind"], "retracted")
        response, blocked = self.request("POST", "/api/extract",
                                         {"id": self.project["id"], "rev": updated["rev"],
                                          "paper_id": "p0", "column": "Findings", "consent": True})
        self.assertEqual(response.status, 422, blocked)
        self.assertIn("tidak dapat diekstraksi", blocked["error"])
        response, readiness = self.request("POST", "/api/readiness",
                                           {"id": self.project["id"], "rev": updated["rev"]})
        self.assertEqual(response.status, 200, readiness)
        self.assertTrue(any(row["area"] == "Integritas referensi" and row["level"] == "block"
                            for row in readiness["checks"]))
        self.assertEqual(readiness["integrity"]["flagged"], 1)
        self.assertIn("labels", readiness)

    def test_living_update_and_overlap_endpoints(self):
        project = self.live_project()
        project["methods"]["generation"] = {"kind": "systematic"}
        project["methods"]["savedSearches"] = [{"name": "Main", "date": "2026-01-01", "source": "Crossref", "metrics": {},
            "session": {"query": "tutoring", "sources": ["Crossref"], "fields": {}, "strategies": {}, "queryStyle": "source-v2"}}]
        response, saved = self.request("POST", "/api/save", {"id": project["id"], "rev": project["rev"], "project": project})
        self.assertEqual(response.status, 200, saved)

        def fake_search(query, sources, *args, **kwargs):
            return {"items": [{"title": "Study 0", "doi": "10.1234/0"},
                              {"title": "New trial", "doi": "10.1234/new", "year": "2026"}],
                    "errors": {}, "totals": {sources[0]: 2}, "executed": {sources[0]: query}}

        with patch.object(discovery, "search", side_effect=fake_search):
            response, updated = self.request("POST", "/api/living-update",
                                             {"id": project["id"], "rev": saved["rev"], "cutoff": "2025"})
        self.assertEqual(response.status, 200, updated)
        entry = updated["methods"]["livingReviews"][-1]
        self.assertEqual(entry["matched"], 1)
        self.assertEqual(len(entry["added"]), 1)
        self.assertEqual(len(updated["papers"]), 3)
        self.assertTrue(any(paper.get("living_update") for paper in updated["papers"]))

        def fake_review_search(query, sources, *args, **kwargs):
            return {"items": [{"title": "A trial of tutoring: a systematic review", "year": "2024",
                               "doi": "10.1234/rev"}], "errors": {}}

        with patch.object(discovery, "search", side_effect=fake_review_search):
            response, overlapped = self.request("POST", "/api/overlap-check",
                                                {"id": project["id"], "rev": updated["rev"]})
        self.assertEqual(response.status, 200, overlapped)
        self.assertIn("overlapCheck", overlapped["methods"])
        self.assertIn("counts", overlapped["methods"]["overlapCheck"])

    def test_audit_export_endpoint_returns_zip(self):
        response, content = self.request("POST", "/api/export",
                                         {"id": self.project["id"], "rev": self.project["rev"], "format": "audit"}, raw=True)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.getheader("Content-Type"), "application/zip")
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            self.assertIn("manifest.json", archive.namelist())
            self.assertIn("README.txt", archive.namelist())


if __name__ == "__main__":
    unittest.main()
