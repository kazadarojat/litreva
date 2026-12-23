"""Checks for Litreva Advice roles, groundings, persistence and failure handling."""
import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import advice
import intelligence
import server
from team import Team


def fixture_project(**changes):
    project = server.new_project("Konsultasi proyek", "Bagaimana dampak umpan balik AI?", "Pendahuluan\nMetode")
    project.update(draft="# Abstract\nRingkasan.\n\n# Introduction\nTeks " + "a" * 30500, **changes)
    project["methods"] = {"generation": {"kind": "systematic", "goal": "publish", "journal": "Jurnal Uji",
                                         "prompt": "Tinjau bukti tentang umpan balik AI."},
                          "manuscript": {"journalProfile": {"wordLimit": 5000, "abstractLimit": 250}}}
    return project


class AdviceUnitTests(unittest.TestCase):
    def settings(self):
        return patch.object(intelligence, "provider_info", return_value={"configured": True, "model": "model-uji"})

    def test_consent_persona_question_and_provider_are_validated(self):
        project = fixture_project()
        with self.settings():
            for kwargs, message in (
                ({"consent": False}, "persetujuan"),
                ({"consent": True, "persona": "other", "question": "Halo"}, "mode"),
                ({"consent": True, "persona": "mentor", "question": "   "}, "Pertanyaan"),
                ({"consent": True, "persona": "mentor", "question": "x" * 2001}, "Pertanyaan"),
            ):
                with self.assertRaisesRegex(ValueError, message):
                    advice.consult(project, **{"persona": "mentor", "question": "Halo", "consent": True} | kwargs)
        self.assertEqual(advice.PERSONAS["mentor"]["label"], "Pembimbing")
        self.assertEqual(advice.PERSONAS["peer"]["label"], "Rekan sejawat")
        self.assertEqual(advice.PERSONAS["editor"]["label"], "Editor jurnal")
        with patch.object(intelligence, "provider_info", return_value={"configured": False}):
            with self.assertRaisesRegex(ValueError, "Aktifkan Penyedia AI"):
                advice.consult(project, "mentor", "Apa langkah berikutnya?", consent=True)

    def test_context_is_bounded_and_never_sends_full_pdf_or_example_text(self):
        project = fixture_project()
        paper = {"id": "p1", "title": "Studi bukti", "authors": "Doe, Jane", "year": "2024",
                 "abstract": "Abstrak sumber.", "pages": ["SECRET FULLTEXT PAGE"],
                 "role": "evidence"}
        excluded = {"id": "p2", "title": "Studi dikecualikan", "abstract": "Excluded abstract", "pages": []}
        example = {"id": "p3", "title": "Contoh penulisan", "abstract": "Example text", "pages": [], "role": "example"}
        project["papers"] = [paper, excluded, example]
        project["papers"][1]["excluded"] = True
        project["methods"]["screen"] = {json.dumps(["p1", "full"], separators=(",", ":")): {"resolution": {"vote": "include"}}}
        project["methods"]["analysis"] = {"themes": [{"title": "Tema", "summary": "Ringkasan tema", "relation": "aligned"}]}
        captured = {}

        def ask(instruction, material):
            captured["instruction"] = instruction
            captured["material"] = material
            return {"reply": "  Perkuat metode.  ", "follow_ups": ["Pertanyaan 1", "Pertanyaan 1", " ", "Q2", "Q3", "Q4", "Q5"]}

        with self.settings(), patch.object(intelligence, "_ask", side_effect=ask):
            turn = advice.consult(project, "mentor", "  Apa langkah berikutnya?  ", consent=True)
        material = captured["material"]
        context = material["project_context"]
        self.assertIn("supervisor", captured["instruction"])
        self.assertIn("Never invent", captured["instruction"])
        self.assertEqual(material["role"], "Pembimbing")
        self.assertEqual(material["question"], "Apa langkah berikutnya?")
        self.assertEqual(context["project"]["target_journal"], "Jurnal Uji")
        self.assertEqual(context["project"]["journal_limits"], {"wordLimit": 5000, "abstractLimit": 250})
        self.assertEqual(context["included_studies"], ["Doe (2024) — Studi bukti"])
        self.assertEqual(context["evidence_counts"]["included_studies"], 1)
        self.assertTrue(context["draft"]["truncated"])
        self.assertEqual(len(context["draft"]["text"]), advice.DRAFT_LIMIT)
        self.assertEqual(turn["reply"], "Perkuat metode.")
        self.assertEqual(turn["follow_ups"], ["Pertanyaan 1", "Q2", "Q3", "Q4"])
        self.assertEqual(turn["model"], "model-uji")
        self.assertNotIn("SECRET FULLTEXT", json.dumps(material))
        self.assertNotIn("Excluded abstract", json.dumps(material))
        self.assertNotIn("Example text", json.dumps(material))
        self.assertEqual(len(context["themes"]), 1)

    def test_history_is_limited_to_recent_valid_turns(self):
        project = fixture_project()
        turns = [{"persona": "mentor", "question": "Q" + str(i), "reply": "A" + str(i)} for i in range(12)]
        turns.insert(0, {"persona": "invalid", "question": "Bad", "reply": "Ignored"})
        captured = {}

        def ask(instruction, material):
            captured["material"] = material
            return {"reply": "Jawaban."}

        with self.settings(), patch.object(intelligence, "_ask", side_effect=ask):
            advice.consult(project, "editor", "Pertanyaan baru", turns, consent=True)
        history = captured["material"]["conversation"]
        self.assertEqual(len(history), advice.MAX_HISTORY)
        self.assertEqual([row["question"] for row in history], ["Q" + str(i) for i in range(4, 12)])
        self.assertTrue(all(row["persona"] == "Pembimbing" for row in history))
        self.assertEqual(captured["material"]["role"], "Editor jurnal")

    def test_invalid_model_output_is_rejected(self):
        project = fixture_project()
        with self.settings(), patch.object(intelligence, "_ask", return_value={"reply": "  ", "follow_ups": []}):
            with self.assertRaisesRegex(ValueError, "tidak mengembalikan"):
                advice.consult(project, "peer", "Apa kritik utama?", consent=True)

    def test_question_language_selects_default_reply_language(self):
        captured = []
        with self.settings(), patch.object(intelligence, "_ask", side_effect=lambda instruction, material: captured.append(instruction) or {"reply": "ok"}):
            advice.consult(fixture_project(language="English"), "peer", "What is weak?", consent=True)
            advice.consult(fixture_project(language="Indonesia"), "peer", "Apa yang lemah?", consent=True)
        self.assertIn("use English", captured[0])
        self.assertIn("use Indonesian", captured[1])


class AdviceEndpointTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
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
        self.project = fixture_project()
        server.insert(self.project, pdfs=[])

    def _stop(self):
        self.http.shutdown()
        self.worker.join(timeout=5)

    def request(self, method, path, body=None):
        self.conn.request(method, path, json.dumps(body) if body is not None else None,
                          {"Content-Type": "application/json"})
        response = self.conn.getresponse()
        raw = response.read()
        return response, json.loads(raw) if raw else {}

    def test_advice_is_saved_with_history_and_revision_checks(self):
        calls = []

        def ask(instruction, material):
            calls.append(material)
            return {"reply": "Saran " + str(len(calls)), "follow_ups": ["Lanjut?"]}

        base = {"id": self.project["id"], "rev": self.project["rev"]}
        with patch.object(intelligence, "provider_info", return_value={"configured": True, "model": "model-uji"}), \
                patch.object(intelligence, "_ask", side_effect=ask):
            response, body = self.request("POST", "/api/advice",
                                          base | {"persona": "mentor", "question": "Apa langkah berikutnya?"})
            self.assertEqual(response.status, 422)
            self.assertIn("Izinkan", body["error"])

            response, first = self.request("POST", "/api/advice",
                                           base | {"persona": "mentor", "question": "Apa langkah berikutnya?", "consent": True})
            self.assertEqual(response.status, 200, first)
            self.assertEqual(first["rev"], self.project["rev"] + 1)
            saved = first["methods"]["advice"]
            self.assertEqual(saved["persona"], "mentor")
            self.assertEqual(len(saved["turns"]), 1)
            turn = saved["turns"][0]
            self.assertEqual((turn["question"], turn["reply"], turn["follow_ups"]),
                             ("Apa langkah berikutnya?", "Saran 1", ["Lanjut?"]))
            self.assertTrue(turn["id"])
            self.assertEqual(turn["model"], "model-uji")

            response, body = self.request("POST", "/api/advice",
                                          base | {"persona": "editor", "question": "Siap dikirim?", "consent": True})
            self.assertEqual(response.status, 409, body)

            response, second = self.request("POST", "/api/advice",
                                            {"id": self.project["id"], "rev": first["rev"],
                                             "persona": "editor", "question": "Siap dikirim?", "consent": True})
            self.assertEqual(response.status, 200, second)
            saved = second["methods"]["advice"]
            self.assertEqual(saved["persona"], "editor")
            self.assertEqual([row["persona"] for row in saved["turns"]], ["mentor", "editor"])
            self.assertEqual(calls[1]["conversation"][0]["question"], "Apa langkah berikutnya?")
            self.assertEqual(calls[1]["conversation"][0]["reply"], "Saran 1")
            self.assertEqual(calls[1]["role"], "Editor jurnal")

            _, loaded = self.request("GET", "/api/project/" + self.project["id"])
            self.assertEqual(len(loaded["methods"]["advice"]["turns"]), 2)

    def test_failed_provider_call_does_not_overwrite_saved_turns(self):
        base = {"id": self.project["id"], "rev": self.project["rev"], "persona": "peer",
                "question": "Apa kritiknya?", "consent": True}
        with patch.object(intelligence, "provider_info", return_value={"configured": True, "model": "model-uji"}), \
                patch.object(intelligence, "_ask", side_effect=ValueError("provider down")):
            response, body = self.request("POST", "/api/advice", base)
        self.assertEqual(response.status, 422)
        self.assertIn("provider down", body["error"])
        with server.db() as connection:
            stored = json.loads(connection.execute("SELECT content FROM projects WHERE id=?",
                                                   (self.project["id"],)).fetchone()[0])
        self.assertNotIn("advice", stored["methods"])
        self.assertEqual(stored["rev"], self.project["rev"])


if __name__ == "__main__":
    unittest.main()
