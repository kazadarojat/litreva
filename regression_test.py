import json
import threading
import unittest
from base64 import b64encode
from http.client import HTTPConnection
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch

import discovery
import intelligence
import library
import server
from team import Team


class RegressionTests(unittest.TestCase):
    def test_local_draft_of_meta_analysis_project(self):
        project = server.new_project("Meta")
        project["papers"] = [{"id": "p1", "title": "A", "abstract": "Mortality fell by 10 percent."}]
        project["cells"] = [{"paper_id": "p1", "column": "Temuan utama", "value": "fell",
                             "quote": "Mortality fell", "page": None, "status": "found"}]
        project["methods"] = {"generation": {"kind": "meta"}, "meta": {"outcome": "Mortalitas", "result": {
            "model": "fixed", "measure": "logOR", "rows": [{}, {}],
            "summary": {"effect": -0.2, "lo": -0.4, "hi": -0.1, "i2": 0.0}}}}
        text = intelligence.draft(project)["text"]
        self.assertIn("ln(OR) -0.2", text)

    def post(self, path, payload):
        with TemporaryDirectory() as temp, server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as http:
            with patch.object(server, "DATA", Path(temp)), patch.object(server, "TEAM", Team(Path(temp))):
                thread = threading.Thread(target=http.serve_forever, daemon=True)
                thread.start()
                try:
                    return self.requests(http.server_port, path, payload)
                finally:
                    http.shutdown()
                    thread.join()

    def request(self, port, method, path, body=None):
        connection = HTTPConnection("127.0.0.1", port, timeout=15)
        connection.request(method, path, None if body is None else json.dumps(body),
                           {"Content-Type": "application/json"})
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response.status, data

    def requests(self, port, path, payload):
        _, raw = self.request(port, "POST", "/api/new", {"name": "Uji"})
        project = json.loads(raw)
        _, raw = self.request(port, "POST", "/api/import", {"id": project["id"], "rev": project["rev"],
            "papers": [library._paper("Studi lama", doi="10.1234/abc", abstract="Abstrak.")
                       | {"doi": "https://doi.org/10.1234/ABC"}]})
        project = json.loads(raw)
        status, raw = self.request(port, "POST", path, {"id": project["id"], "rev": project["rev"], **payload})
        result = json.loads(raw)
        if status == 200:
            paper = result["papers"][0]["id"]
            return status, result, self.request(port, "GET", f"/api/project/{project['id']}/pdf/{paper}")
        return status, result, None

    def test_pdf_attaches_to_record_with_differently_written_doi(self):
        parsed = [library._paper("Studi PDF", doi="10.1234/abc", pages=["teks"], identity="x") | {"id": "other"}]
        with patch.object(library, "ingest", return_value=parsed):
            status, result, pdf = self.post("/api/import", {"filename": "a.pdf", "file": b64encode(b"%PDF-1").decode()})
        self.assertEqual(status, 200, result)
        self.assertEqual(len(result["papers"]), 1)
        self.assertEqual(pdf, (200, b"%PDF-1"))

    def test_failed_retrieval_flags_manual_upload_and_upload_clears_it(self):
        with TemporaryDirectory() as temp, server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as http:
            with patch.object(server, "DATA", Path(temp)), patch.object(server, "TEAM", Team(Path(temp))):
                thread = threading.Thread(target=http.serve_forever, daemon=True)
                thread.start()
                try:
                    port = http.server_port
                    _, raw = self.request(port, "POST", "/api/new", {"name": "Uji"})
                    project = json.loads(raw)
                    _, raw = self.request(port, "POST", "/api/import", {
                        "id": project["id"], "rev": project["rev"],
                        "papers": [library._paper("Studi PDF", doi="10.1234/abc", abstract="Abstrak.")]})
                    project = json.loads(raw)
                    paper_id = project["papers"][0]["id"]
                    failed = {"status": "blocked_by_source", "version": library.PDF_RETRIEVAL_VERSION,
                              "provider": "", "url": "", "detail": "PDF belum diperoleh. OpenAlex: HTTP 403."}
                    with patch.object(library, "retrieve_open_pdf", return_value=(failed, None, None)):
                        status, raw = self.request(port, "POST", "/api/retrieve-fulltext", {
                            "id": project["id"], "rev": project["rev"], "paper_id": paper_id})
                    self.assertEqual(status, 200, raw)
                    project = json.loads(raw)
                    agent = project["methods"]["agentic"]
                    self.assertTrue(agent["manualUpload"][paper_id]["auto"])
                    self.assertNotIn(paper_id, agent.get("unavailable") or {})
                    parsed = [library._paper("Studi PDF", doi="10.1234/abc", pages=["teks lengkap"], identity="x")]
                    with patch.object(library, "ingest", return_value=parsed):
                        status, raw = self.request(port, "POST", "/api/upload-pdf", {
                            "id": project["id"], "rev": project["rev"], "paper_id": paper_id,
                            "filename": "studi.pdf", "file": b64encode(b"%PDF-1").decode()})
                    self.assertEqual(status, 200, raw)
                    result = json.loads(raw)
                    paper = next(row for row in result["papers"] if row["id"] == paper_id)
                    self.assertEqual(paper["pages"], ["teks lengkap"])
                    agent = result["methods"]["agentic"]
                    self.assertNotIn(paper_id, agent.get("manualUpload") or {})
                    self.assertEqual(agent["retrieval"][paper_id]["status"], "retrieved")
                    status, _ = self.request(port, "GET", f"/api/project/{project['id']}/pdf/{paper_id}")
                    self.assertEqual(status, 200)
                    wrong = [library._paper("Artikel lain", doi="10.9999/other", pages=["teks"], identity="y")]
                    with patch.object(library, "ingest", return_value=wrong):
                        status, raw = self.request(port, "POST", "/api/upload-pdf", {
                            "id": project["id"], "rev": result["rev"], "paper_id": paper_id,
                            "filename": "salah.pdf", "file": b64encode(b"%PDF-1").decode()})
                    self.assertEqual(status, 422)
                    self.assertIn("DOI PDF tidak cocok", json.loads(raw)["error"])
                finally:
                    http.shutdown()
                    thread.join()

    def test_project_attachment_pdf_follows_merged_record(self):
        records = {"a.ris": [library._paper("Sama", doi="10.1234/x", identity="a") | {"id": "first"}],
                   "b.pdf": [library._paper("Sama", doi="10.1234/x", pages=["teks"], identity="b") | {"id": "second"}]}
        with TemporaryDirectory() as temp, server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as http:
            with patch.object(server, "DATA", Path(temp)), patch.object(server, "TEAM", Team(Path(temp))), \
                    patch.object(library, "ingest", side_effect=lambda name, raw: records[name]):
                threading.Thread(target=http.serve_forever, daemon=True).start()
                try:
                    status, raw = self.request(http.server_port, "POST", "/api/generate/project", {
                        "prompt": "Rencana riset uji", "goal": "plan", "kind": "narrative", "name": "n",
                        "question": "q", "outline": "o",
                        "attachments": [{"name": name, "content": b64encode(b"%PDF-1").decode()} for name in records]})
                    self.assertEqual(status, 201, raw)
                    project = json.loads(raw)
                    status, _ = self.request(http.server_port, "GET", f"/api/project/{project['id']}/pdf/first")
                    self.assertEqual(status, 200)
                finally:
                    http.shutdown()

    def test_interface_keys_reach_semantic_scholar_and_openalex(self):
        with patch.object(discovery, "semantic", return_value=[]) as semantic:
            discovery.search("kueri", ["Semantic Scholar"], semantic_key="kunci-s2")
        self.assertEqual(semantic.call_args.kwargs.get("credential"), "kunci-s2")
        seen = []
        with patch.object(discovery, "get", side_effect=lambda url, params, *a, **k:
                          seen.append(params) or {"id": "W1", "results": []}):
            discovery.explore(None, "W1", "citing", credential="kunci-oa")
        self.assertTrue(seen and all(params.get("api_key") == "kunci-oa" for params in seen))


if __name__ == "__main__":
    unittest.main()
