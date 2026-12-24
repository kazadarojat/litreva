"""Tests for the guided research assistant tools and /api/assistant."""
import json
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import quality_test
import research_assistant
import server
from team import Team

DRAFT = ("# Pendahuluan\n\nLiterasi digital membantu mahasiswa menilai sumber informasi secara kritis. "
         "Penelitian ini menguji hubungan literasi digital dengan hasil belajar pada 120 mahasiswa. "
         "Hasil awal menunjukkan skor kelompok literasi tinggi lebih baik dibanding kelompok rendah.\n\n"
         "# Metode\n\nDesain kuasi-eksperimen dua kelompok independen dengan kuesioner dan tes akhir semester.")


def paper(ident="p0", **extra):
    item = {
        "id": ident, "title": "Studi " + ident, "authors": "Doe, Jane", "year": "2024",
        "journal": "Jurnal Uji", "abstract": "Abstrak tentang literasi digital dan hasil belajar " + ident,
        "kind": "article",
    }
    item.update(extra)
    return item


class StatsAdvisorTests(unittest.TestCase):
    def test_compare_nonparametric_with_string_small_sample(self):
        result = research_assistant.run("stats", {
            "question_type": "compare", "outcome_type": "continuous", "groups": "two_independent",
            "parametric": "no", "sample_size": "12"}, {})
        self.assertEqual(result["mode"], "local")
        self.assertEqual(result["primary"]["test"], "Mann–Whitney U")
        self.assertIn("n=12", result["sample_note"])
        self.assertIn("kecil", result["sample_note"])
        self.assertGreaterEqual(len(result["primary"]["assumptions"]), 2)
        self.assertTrue(result["visualizations"])
        self.assertTrue(result["data_checks"])
        self.assertTrue(result["cautions"])
        self.assertNotIn("consent", result)

    def test_compare_paired_and_multi_group_choices(self):
        paired = research_assistant.stats_advisor({
            "question_type": "compare", "outcome_type": "continuous", "groups": "paired", "parametric": "yes"})
        self.assertIn("berpasangan", paired["primary"]["test"])
        repeated = research_assistant.stats_advisor({
            "question_type": "compare", "outcome_type": "continuous", "groups": "repeated", "parametric": "no"})
        self.assertEqual(repeated["primary"]["test"], "Uji Friedman")
        binary = research_assistant.stats_advisor({
            "question_type": "compare", "outcome_type": "binary", "groups": "paired"})
        self.assertEqual(binary["primary"]["test"], "Uji McNemar")

    def test_association_prediction_diagnostic_and_reliability(self):
        association = research_assistant.stats_advisor({
            "question_type": "association", "outcome_type": "continuous", "predictor_type": "continuous",
            "parametric": "no"})
        self.assertIn("Spearman", association["primary"]["test"])
        prediction = research_assistant.stats_advisor({
            "question_type": "prediction", "outcome_type": "binary", "predictor_type": "mixed"})
        self.assertIn("logistik", prediction["primary"]["test"].lower())
        diagnostic = research_assistant.stats_advisor({
            "question_type": "diagnostic", "outcome_type": "binary", "predictor_type": "continuous"})
        diagnostic_text = diagnostic["primary"]["test"] + " ".join(item["test"] for item in diagnostic["alternatives"])
        self.assertIn("ROC", diagnostic_text)
        reliability = research_assistant.stats_advisor({
            "question_type": "reliability", "outcome_type": "continuous"})
        self.assertIn("ICC", reliability["primary"]["test"])

    def test_stats_rejects_invalid_choices_and_sample(self):
        with self.assertRaises(ValueError):
            research_assistant.stats_advisor({"question_type": "repeated", "outcome_type": "continuous"})
        with self.assertRaises(ValueError):
            research_assistant.stats_advisor({"question_type": "compare", "outcome_type": "text"})
        with self.assertRaises(ValueError):
            research_assistant.stats_advisor({"question_type": "compare", "outcome_type": "continuous", "sample_size": "abc"})
        with self.assertRaises(ValueError):
            research_assistant.stats_advisor({"question_type": "compare", "outcome_type": "continuous", "sample_size": 0})
        with self.assertRaises(ValueError):
            research_assistant.stats_advisor({
                "question_type": "compare", "outcome_type": "continuous", "context": "x" * 601})


class TranscriptTests(unittest.TestCase):
    TEXT = ("Pembicara A: Literasi digital membantu mahasiswa memahami sumber. Literasi digital juga menuntut keterampilan evaluasi.\n\n"
            "Pembicara B: Hambatan utama adalah akses internet dan pelatihan literasi digital yang terbatas.")

    def test_local_transcript_statistics_without_ai(self):
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            result = research_assistant.transcript({"transcript": self.TEXT, "question": "Apa hambatan?"})
        ask.assert_not_called()
        self.assertEqual(result["mode"], "local")
        self.assertEqual(result["themes"], [])
        self.assertEqual(result["stats"]["speakers"][0]["name"], "Pembicara A")
        self.assertEqual(result["stats"]["speaker_turns"], 2)
        self.assertEqual(result["segments_analyzed"], 2)
        self.assertIn("bukan analisis tematik", result["local_note"])
        top = {item["term"]: item["count"] for item in result["top_terms"]}
        self.assertIn("literasi", top)
        self.assertNotIn("yang", top)

    def test_transcript_rejects_too_many_segments(self):
        text = "\n\n".join("segmen " + str(number) + " " + "x" * 300 for number in range(61))
        with self.assertRaises(ValueError):
            research_assistant.transcript({"transcript": text})

    def test_ai_themes_must_cite_real_segments_and_need_consent(self):
        mocked = {
            "themes": [
                {"label": "Peran literasi", "definition": "Literasi membantu evaluasi.",
                 "segment_ids": [1, 2, 99, "2", 0]},
                {"label": "Peran literasi", "definition": "Duplikat.", "segment_ids": [1]},
                {"label": "", "definition": "Label kosong.", "segment_ids": [1]},
                {"label": "Id palsu", "definition": "Tidak merujuk segmen nyata.", "segment_ids": [99]},
            ]
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=mocked) as ask:
            result = research_assistant.transcript({"transcript": self.TEXT, "ai": True, "consent": True,
                                                    "question": "Apa hambatan?"})
        ask.assert_called_once()
        self.assertEqual(result["mode"], "ai")
        self.assertEqual(len(result["themes"]), 1)
        theme = result["themes"][0]
        self.assertEqual([quote["segment"] for quote in theme["quotes"]], [1, 2])
        self.assertTrue(theme["quotes"][0]["text"].startswith("Pembicara A: Literasi digital"))
        self.assertEqual(theme["quotes"][1]["text"], "Pembicara B: Hambatan utama adalah akses internet dan pelatihan literasi digital yang terbatas.")
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            with self.assertRaises(ValueError):
                research_assistant.transcript({"transcript": self.TEXT, "ai": True})
        ask.assert_not_called()

    def test_ai_transcript_requires_valid_themes(self):
        with patch.object(research_assistant.intelligence, "_ask", return_value={"themes": [
                {"label": "Tema", "definition": "Definisi", "segment_ids": [99]}]}):
            with self.assertRaises(ValueError):
                research_assistant.transcript({"transcript": self.TEXT, "ai": True, "consent": True})


class AssistantToolTests(unittest.TestCase):
    def test_ai_tools_require_explicit_consent_before_calling_provider(self):
        project = {"papers": [paper("p0")], "draft": DRAFT, "name": "Proyek Uji"}
        payloads = {
            "topic": {"topic": "Literasi digital dan hasil belajar"},
            "gap": {"scope": "Celah literasi digital dan hasil belajar"},
            "theory": {"topic": "Literasi digital dan hasil belajar", "variables": "Literasi digital\nHasil belajar"},
            "method": {"question": "Apakah literasi digital berhubungan dengan hasil belajar?",
                       "data_available": "Kuesioner dan nilai akhir"},
            "instrument": {"constructs": "Literasi digital | evaluasi sumber; pemahaman"},
            "interpret": {"output": "p = 0.031, mean difference 2.4"},
            "abstract": {},
            "defense": {"count": 5},
        }
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            for tool, payload in payloads.items():
                with self.assertRaises(ValueError, msg=tool):
                    research_assistant.run(tool, payload, project)
                with self.assertRaises(ValueError, msg=tool):
                    research_assistant.run(tool, {**payload, "consent": "yes"}, project)
        ask.assert_not_called()

    def test_topic_validation_and_language(self):
        valid = {
            "titles": ["Judul A", "Judul B"], "problem_statement": "Rumusan masalah yang cukup panjang untuk diuji.",
            "research_questions": ["Pertanyaan satu?", "Pertanyaan dua?"], "objectives": ["Tujuan satu", "Tujuan dua"],
            "gap_summary": "Celah tentatif.", "novelty": "Kebaruan tentatif.",
            "keywords": ["literasi", "hasil belajar", "mahasiswa"],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=valid):
            result = research_assistant.run("topic", {
                "topic": "Literasi digital dan hasil belajar", "approach": "kuantitatif", "language": "en",
                "consent": True}, {})
        self.assertEqual(result["language"], "English")
        self.assertEqual(result["titles"], ["Judul A", "Judul B"])
        self.assertTrue(result["review_required"])
        self.assertIn("wajib diperiksa", result["disclaimer"])
        with patch.object(research_assistant.intelligence, "_ask", return_value={**valid, "titles": ["Hanya satu"]}):
            with self.assertRaises(ValueError):
                research_assistant.topic({"topic": "Literasi digital", "consent": True})
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            with self.assertRaises(ValueError):
                research_assistant.topic({"topic": "Literasi digital", "language": "Prancis", "consent": True})
        ask.assert_not_called()

    def test_parse_constructs_and_instrument_coverage(self):
        constructs = research_assistant.parse_constructs("Kepuasan kerja | gaji; rekan kerja\nKinerja | kualitas; kuantitas")
        self.assertEqual(len(constructs), 2)
        for bad in ("Tanpa pemisah", "Kepuasan | gaji\nKepuasan | rekan", "A | x", "Kepuasan | "):
            with self.assertRaises(ValueError, msg=bad):
                research_assistant.parse_constructs(bad)
        mocked = {
            "introduction": "Pengantar kuesioner.", "instructions": "Pilih jawaban paling sesuai.",
            "items": [
                {"variable": "kepuasan kerja", "indicator": "Gaji", "text": "Gaji saya sesuai beban kerja.", "reversed": False},
                {"variable": "Kepuasan kerja", "indicator": "gaji", "text": "Gaji saya sesuai beban kerja.", "reversed": True},
                {"variable": "Kepuasan kerja", "indicator": "Rekan kerja", "text": "Rekan kerja saling mendukung.", "reversed": True},
                {"variable": "Kinerja", "indicator": "Kualitas", "text": "Hasil kerja saya memenuhi standar mutu.", "reversed": False},
                {"variable": "Tidak ada", "indicator": "Tidak ada", "text": "Butir liar yang tidak boleh lolos.", "reversed": False},
                {"variable": "Kepuasan kerja", "indicator": "Gaji", "text": "x", "reversed": False},
            ],
            "validation_notes": ["Catatan tambahan dari AI."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=mocked):
            result = research_assistant.instrument({
                "constructs": "Kepuasan kerja | gaji; rekan kerja\nKinerja | kualitas; kuantitas",
                "scale": "likert4", "items_per_indicator": 1, "consent": True})
        self.assertEqual(result["scale"]["key"], "likert4")
        self.assertEqual(result["scale"]["options"][0]["value"], 1)
        self.assertEqual([item["number"] for item in result["items"]], [1, 2, 3])
        self.assertEqual(result["items"][1]["indicator"], "rekan kerja")
        self.assertTrue(result["items"][1]["reversed"])
        self.assertEqual(result["items"][2]["variable"], "Kinerja")
        self.assertEqual(result["coverage"]["expected"], 4)
        self.assertEqual(result["coverage"]["generated"], 3)
        missing = {(item["variable"], item["indicator"]): item["generated"] for item in result["coverage"]["missing"]}
        self.assertEqual(missing, {("Kinerja", "kuantitas"): 0})
        self.assertTrue(any("draf awal" in note.lower() for note in result["validation_notes"]))

    def test_gap_uses_only_selected_library_evidence_and_valid_ids(self):
        project = {"papers": [paper("p0"), paper("p1", abstract=""), paper("p2", role="example")]}
        mocked = {
            "gap_types": [{"type": "Celah konteks", "explanation": "Konteks lokal belum banyak diteliti."}],
            "gaps": [{"statement": "Studi di konteks lokal masih terbatas.",
                      "supporting_ids": ["p0", "p1", "p2", "invented", "p0"],
                      "verification": "Telusuri basis data tambahan."}],
            "novelty_statement": "Penelitian ini menawarkan konteks lokal yang belum banyak diuji.",
            "positioning": "Berbeda dari studi terpilih yang berfokus pada konteks lain.",
            "cautions": ["Hanya berdasarkan dua referensi."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=mocked) as ask:
            result = research_assistant.research_gap({
                "scope": "Celah literasi digital", "paper_ids": ["p0", "p1"], "consent": True}, project["papers"])
        self.assertEqual(len(result["evidence"]), 2)
        self.assertEqual(result["library_profile"], {"papers_used": 2, "with_abstract": 1})
        self.assertEqual(result["gaps"][0]["supporting_ids"], ["p0", "p1"])
        sent = ask.call_args.args[1]
        self.assertEqual([item["id"] for item in sent["library_papers"]], ["p0", "p1"])
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            for ids in ([], ["p2"], ["p0", "p1", "p2"],
                        [f"p{i}" for i in range(26)]):
                with self.assertRaises(ValueError, msg=str(ids)):
                    research_assistant.research_gap({"scope": "Celah literasi digital", "paper_ids": ids,
                                                     "consent": True}, project["papers"])
            with self.assertRaises(ValueError):
                research_assistant.research_gap({"scope": "Celah literasi digital", "consent": True}, [])
        ask.assert_not_called()

    def test_interpret_drops_quotes_not_matching_source(self):
        source = "Group A mean = 12.4; group B mean = 10.1; t = 2.41; p = 0.031."
        mocked = {
            "summary": "Perbedaan rata-rata sekitar dua poin dengan p di bawah 0,05.",
            "key_findings": [
                {"quote": "p = 0.031", "meaning": "Ada bukti perbedaan yang tidak konsisten dengan nol."},
                {"quote": "P = 0.031", "meaning": "Duplikat huruf besar diabaikan."},
                {"quote": "p = 0.001", "meaning": "Angka ini tidak ada di sumber."},
                "bukan objek",
                {"quote": "t = 2.41", "meaning": "x"},
            ],
            "cautions": ["Tidak boleh menyimpulkan kausalitas."],
            "reporting_sentences": ["Terdapat perbedaan rata-rata (t = 2.41; p = 0.031)."],
            "next_checks": ["Periksa asumsi dan ukuran efek."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=mocked):
            result = research_assistant.interpret({"output": source, "consent": True})
        self.assertEqual([item["quote"] for item in result["key_findings"]], ["p = 0.031"])
        self.assertEqual(result["unverified_omitted"], 2)
        self.assertEqual(result["reporting_sentences"], ["Terdapat perbedaan rata-rata (t = 2.41; p = 0.031)."])
        self.assertIn("tidak boleh menyimpulkan kausalitas", " ".join(result["cautions"]).lower())

    def test_abstract_uses_project_draft_and_leaves_missing_fields_empty(self):
        mocked = {
            "title": "", "abstract_structured": {
                "background": "Literasi digital penting.", "objective": "Menguji hubungan literasi dan hasil belajar.",
                "methods": "", "results": "", "conclusions": ""},
            "abstract_unstructured": "", "keywords": ["literasi digital", "hasil belajar", "mahasiswa"],
            "highlights": ["Literasi digital dikaitkan dengan hasil belajar."],
            "conversion": [{"thesis_section": "Bab 1", "article_section": "Pendahuluan",
                            "action": "Ringkas", "note": "Batasi latar belakang."}],
            "integrity_notes": ["Hasil belum dilaporkan di naskah."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=mocked) as ask:
            result = research_assistant.run("abstract", {"consent": True}, {"draft": DRAFT, "name": "Nama Proyek"})
        self.assertEqual(result["abstract_structured"]["results"], "")
        self.assertIn("Menguji hubungan", result["abstract_unstructured"])
        self.assertEqual(result["title"], "Nama Proyek")
        self.assertEqual(result["conversion"][0]["thesis_section"], "Bab 1")
        self.assertEqual(result["source_stats"]["characters"], len(DRAFT))
        self.assertEqual(ask.call_args.args[1]["manuscript"], DRAFT)
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            with self.assertRaises(ValueError):
                research_assistant.abstract({"consent": True}, "terlalu pendek", "Judul")
            with self.assertRaises(ValueError):
                research_assistant.abstract({"text": "teks pendek", "consent": True}, DRAFT, "Judul")
        ask.assert_not_called()
        with patch.object(research_assistant.intelligence, "_ask", return_value={
                "abstract_structured": {"background": "Latar belakang cukup panjang.",
                                        "objective": "Tujuan penelitian ini jelas.",
                                        "methods": "", "results": "", "conclusions": ""},
                "highlights": [], "keywords": ["satu", "dua", "tiga"]}):
            fallback = research_assistant.abstract({"consent": True}, DRAFT, "Judul Cadangan")
        self.assertEqual(fallback["title"], "Judul Cadangan")
        self.assertEqual(fallback["abstract_unstructured"], "Latar belakang cukup panjang. Tujuan penelitian ini jelas.")

    def test_defense_validates_questions_and_limits_by_count(self):
        mocked = {
            "questions": [
                {"category": "Metode", "question": "Mengapa memilih desain kuasi-eksperimen?",
                 "why": "Memeriksa justifikasi desain.", "key_points": ["Alasan etis", "Keterbatasan randomisasi"],
                 "follow_up": "Bagaimana mengatasi bias seleksi?"},
                {"category": "Hasil", "question": "Apakah temuan konsisten dengan literatur?",
                 "why": "Menguji interpretasi.", "key_points": ["Bandingkan studi", "Sebut keterbatasan"], "follow_up": ""},
                {"category": "Pendek", "question": "Pendek", "key_points": ["x"], "follow_up": ""},
                {"category": "Tanpa poin", "question": "Pertanyaan tanpa poin kunci harus dibuang ya?",
                 "key_points": [], "follow_up": ""},
                {"category": "Kontribusi", "question": "Apa kontribusi kebaruan penelitian ini?",
                 "why": "Menguji klaim.", "key_points": ["Konteks lokal", "Bukti empiris"], "follow_up": ""},
            ],
            "preparation_notes": ["Baca ulang tabel hasil."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=mocked):
            result = research_assistant.run("defense", {"consent": True, "focus": "methods", "count": "5"},
                                            {"draft": DRAFT})
        self.assertEqual(len(result["questions"]), 3)
        self.assertEqual([item["number"] for item in result["questions"]], [1, 2, 3])
        self.assertIn("bukan pertanyaan resmi", result["disclaimer"])
        self.assertEqual(result["focus"], "methods")
        with patch.object(research_assistant.intelligence, "_ask") as ask:
            with self.assertRaises(ValueError):
                research_assistant.defense({"consent": True, "count": 4}, DRAFT)
            with self.assertRaises(ValueError):
                research_assistant.defense({"consent": True}, "pendek")
        ask.assert_not_called()

    def test_theory_and_method_shapes_and_errors(self):
        theory_mock = {
            "theories": [
                {"name": "Teori A", "core_idea": "Gagasan inti A.", "relevance": "Relevan untuk literasi.", "use": "Dasar hipotesis."},
                {"name": "Teori B", "core_idea": "Gagasan inti B.", "relevance": "Relevan untuk hasil belajar.", "use": "Penjelasan mekanisme."},
            ],
            "constructs": [{"variable": "Literasi digital", "definition": "Kemampuan menilai informasi.",
                            "indicators": ["evaluasi sumber", "pemahaman"]}],
            "hypotheses": [{"code": "H1", "statement": "Literasi digital berhubungan positif dengan hasil belajar.",
                            "rationale": "Berdasarkan teori A.", "direction": "positif"}],
            "framework_narrative": "Literasi digital memengaruhi cara mahasiswa memproses informasi dan hasil belajar.",
            "caution": "Verifikasi sumber primer teori A dan B.",
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=theory_mock):
            result = research_assistant.theory({
                "topic": "Literasi digital dan hasil belajar", "variables": "Literasi digital\nHasil belajar",
                "consent": True})
        self.assertEqual([item["name"] for item in result["theories"]], ["Teori A", "Teori B"])
        self.assertEqual(result["hypotheses"][0]["code"], "H1")
        self.assertIn("sumber primer", result["caution"])
        method_mock = {
            "recommendation": {"design": "Kuasi-eksperimen", "rationale": "Data yang tersedia mendukung perbandingan dua kelompok.",
                               "unit_of_analysis": "", "population_or_sources": "", "sampling_or_selection": "",
                               "data_collection": "Kuesioner dan tes.", "analysis_plan": "Uji t independen.",
                               "quality": "", "ethics": "", "limitations": ["Tidak ada randomisasi."]},
            "alternatives": [{"design": "Survei observasional", "fit": "Bila intervensi tidak mungkin.",
                              "tradeoff": "Tidak dapat menyimpulkan perubahan."}],
            "preparation_checks": ["Periksa izin penelitian."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=method_mock):
            result = research_assistant.method({
                "question": "Apakah literasi digital berhubungan dengan hasil belajar?",
                "data_available": "Kuesioner dan nilai akhir", "consent": True})
        self.assertEqual(result["recommendation"]["design"], "Kuasi-eksperimen")
        self.assertEqual(result["recommendation"]["unit_of_analysis"], "")
        self.assertEqual(result["limitations"], ["Tidak ada randomisasi."])
        self.assertEqual(result["alternatives"][0]["design"], "Survei observasional")

    def test_unknown_tool_and_bad_payload(self):
        with self.assertRaises(ValueError):
            research_assistant.run("nope", {}, {})
        with self.assertRaises(ValueError):
            research_assistant.run("stats", "bukan objek", {})
        with self.assertRaises(ValueError):
            research_assistant.run("stats", {}, "bukan proyek")
        with self.assertRaises(ValueError):
            research_assistant.run("topic", {"topic": "Topik", "consent": True}, {})
        with self.assertRaises(ValueError):
            research_assistant.topic({"topic": "Topik", "language": "Prancis", "consent": True})


class AssistantHttpTests(unittest.TestCase):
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
        self.project.update(name="Proyek Asisten", question="Bagaimana literasi digital memengaruhi hasil belajar?",
                            language="Indonesia", draft=DRAFT)
        for index, item in enumerate(self.project["papers"]):
            item.update(title=f"Studi {index}", authors="Doe, Jane", year="2024",
                        journal="Jurnal Uji", abstract="Abstrak literasi digital " + str(index))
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

    def test_local_stats_and_transcript_are_read_only(self):
        before = self.request("GET", "/api/project/" + self.project["id"])[1]
        response, stats = self.request("POST", "/api/assistant", {
            "project_id": self.project["id"], "tool": "stats", "payload": {
                "question_type": "compare", "outcome_type": "binary", "groups": "paired"}})
        self.assertEqual(response.status, 200, stats)
        self.assertEqual(stats["mode"], "local")
        self.assertEqual(stats["primary"]["test"], "Uji McNemar")
        response, transcript = self.request("POST", "/api/assistant", {
            "project_id": self.project["id"], "tool": "transcript",
            "payload": {"transcript": TranscriptTests.TEXT}})
        self.assertEqual(response.status, 200, transcript)
        self.assertEqual(transcript["mode"], "local")
        self.assertIn("literasi", [item["term"] for item in transcript["top_terms"]])
        after = self.request("GET", "/api/project/" + self.project["id"])[1]
        self.assertEqual(after["rev"], before["rev"])
        self.assertNotIn("assistant", after.get("methods", {}))

    def test_consent_validation_and_missing_project(self):
        for body, expected in (
            ({"project_id": self.project["id"], "tool": "topic",
              "payload": {"topic": "Literasi digital dan hasil belajar"}}, 422),
            ({"project_id": self.project["id"], "tool": "topic",
              "payload": {"topic": "x", "consent": True}}, 422),
            ({"project_id": self.project["id"], "tool": "stats",
              "payload": {"question_type": "bukan", "outcome_type": "continuous"}}, 422),
            ({"project_id": self.project["id"], "tool": "abstract",
              "payload": {"text": "pendek", "consent": True}}, 422),
            ({"project_id": self.project["id"], "tool": "tidak-ada", "payload": {}}, 422),
            ({"project_id": self.project["id"], "tool": "stats", "payload": "x"}, 422),
        ):
            response, result = self.request("POST", "/api/assistant", body)
            self.assertEqual(response.status, expected, (body, result))
            self.assertIn("error", result)
        response, result = self.request("POST", "/api/assistant", {
            "project_id": "tidak-ada", "tool": "stats",
            "payload": {"question_type": "compare", "outcome_type": "continuous"}})
        self.assertEqual(response.status, 404, result)

    def test_trashed_project_returns_404(self):
        current = self.request("GET", "/api/project/" + self.project["id"])[1]
        response, trashed = self.request("POST", "/api/projects/trash", {
            "id": self.project["id"], "rev": current["rev"]})
        self.assertEqual(response.status, 200, trashed)
        response, result = self.request("POST", "/api/assistant", {
            "project_id": self.project["id"], "tool": "stats",
            "payload": {"question_type": "compare", "outcome_type": "continuous"}})
        self.assertEqual(response.status, 404, result)

    def test_ai_topic_and_library_grounded_gap_end_to_end(self):
        topic_mock = {
            "titles": ["Judul A", "Judul B"],
            "problem_statement": "Literasi digital diduga berkaitan dengan hasil belajar mahasiswa.",
            "research_questions": ["Bagaimana hubungan literasi digital dengan hasil belajar?",
                                   "Apakah hubungan berbeda menurut kelompok?"],
            "objectives": ["Menguji hubungan literasi digital dan hasil belajar.", "Membandingkan kelompok."],
            "gap_summary": "Konteks lokal masih terbatas.", "novelty": "Konteks lokal.",
            "keywords": ["literasi digital", "hasil belajar", "mahasiswa"],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=topic_mock):
            response, result = self.request("POST", "/api/assistant", {
                "project_id": self.project["id"], "tool": "topic",
                "payload": {"topic": "Literasi digital dan hasil belajar", "consent": True}})
        self.assertEqual(response.status, 200, result)
        self.assertEqual(result["titles"], ["Judul A", "Judul B"])
        gap_mock = {
            "gap_types": [{"type": "Celah konteks", "explanation": "Konteks lokal terbatas."}],
            "gaps": [{"statement": "Penelitian di konteks lokal masih jarang.",
                      "supporting_ids": ["p0", "fiktif"], "verification": "Telusuri basis data lain."}],
            "novelty_statement": "Penelitian ini mengisi konteks lokal yang terbatas.",
            "positioning": "Fokus pada konteks lokal.", "cautions": ["Dua referensi saja."],
        }
        with patch.object(research_assistant.intelligence, "_ask", return_value=gap_mock) as ask:
            response, gap = self.request("POST", "/api/assistant", {
                "project_id": self.project["id"], "tool": "gap",
                "payload": {"scope": "Celah literasi digital", "paper_ids": ["p0"], "consent": True}})
        self.assertEqual(response.status, 200, gap)
        self.assertEqual([item["id"] for item in gap["evidence"]], ["p0"])
        self.assertEqual(gap["gaps"][0]["supporting_ids"], ["p0"])
        self.assertEqual(ask.call_args.args[1]["library_papers"][0]["id"], "p0")


if __name__ == "__main__":
    unittest.main()
