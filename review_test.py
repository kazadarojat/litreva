import unittest
from unittest.mock import patch
import discovery
import review_tools
import library
import json
import generation
import intelligence
import research_exports
import project_transfer
from io import BytesIO


class ReviewTests(unittest.TestCase):
    def test_orcid_record_maps_requested_public_fields(self):
        import orcid_login
        ident="0009-0002-6792-3718"
        record={
            "person":{
                "name":{"credit-name":{"value":"Nama publik"}},
                "emails":{"email":[{"email":"researcher@example.test"}]},
                "external-identifiers":{"external-identifier":[{"external-id-type":"Scopus Author ID","external-id-value":"12345"}]},
                "keywords":{"keyword":[{"content":"Literature review"}]},
                "addresses":{"address":[{"country":{"value":"ID"}}]}},
            "activities-summary":{
                "employments":{"affiliation-group":[{"summaries":[{"employment-summary":{"organization":{"name":"Universitas uji"}}}]}]},
                "works":{"group":[{"work-summary":[{"title":{"title":{"value":"Artikel uji"}}}]}]}},
        }
        with patch.object(orcid_login,"fetch",return_value=record) as fetch:
            result=orcid_login.profile(("client","secret","callback","orcid.org"),"test-token",ident,ident)
        fetch.assert_called_once_with("https://pub.orcid.org/v3.0/"+ident+"/record",token="test-token")
        self.assertEqual(result["name"],"Nama publik")
        self.assertEqual(result["emails"],["researcher@example.test"])
        self.assertEqual(result["scopus"],["12345"])
        self.assertEqual(result["keywords"],["Literature review"])
        self.assertEqual(result["countries"],["ID"])
        self.assertEqual(result["employment"][0]["organization"],"Universitas uji")
        self.assertEqual(result["works"][0]["title"],"Artikel uji")

    def test_orcid_callback_links_existing_project_owner_and_rejects_replay(self):
        from http.client import HTTPConnection
        import os
        import tempfile
        import threading
        from urllib.parse import parse_qs,urlsplit
        from pathlib import Path
        import server
        from team import Team

        ident="0009-0002-6792-3718"
        other="0000-0002-1825-0097"
        self.assertTrue(server.orcid_login.valid_id(ident))
        self.assertFalse(server.orcid_login.valid_id(ident[:-1]+"9"))
        with tempfile.TemporaryDirectory() as temp, server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler) as http:
            origin=f"http://127.0.0.1:{http.server_port}"
            data=Path(temp)
            with (patch.object(server,"DATA",data),patch.object(server,"TEAM",Team(data)),
                  patch.dict(os.environ,{"LITREVA_ORCID_SANDBOX":"1","LITREVA_ORCID_CLIENT_ID":"test-client",
                                         "LITREVA_ORCID_CLIENT_SECRET":"test-secret",
                                         "LITREVA_ORCID_REDIRECT_URI":origin+"/api/orcid/callback"}),
                  patch.object(server.orcid_login,"exchange",return_value={"orcid":ident,"name":"Peneliti","access_token":"test-token"}) as exchange,
                  patch.object(server.orcid_login,"profile",return_value={"orcid":ident,"name":"Peneliti","works":[{"title":"Studi uji"}]})):
                worker=threading.Thread(target=http.serve_forever,daemon=True)
                worker.start()
                conn=HTTPConnection("127.0.0.1",http.server_port,timeout=5)
                def ask(path,body=None,cookie=""):
                    conn.request("GET" if body is None else "POST",path,json.dumps(body) if body is not None else None,
                                 {"Origin":origin,"Cookie":cookie,"Content-Type":"application/json"})
                    response=conn.getresponse()
                    raw=response.read()
                    return response, json.loads(raw) if raw else {}
                try:
                    project=server.new_project("Proyek sebelum ORCID")
                    server.insert(project)
                    response,account=ask("/api/team/enable",{"login":"researcher","name":"Akun lokal","password":"password-uji","confirm":True})
                    existing=response.getheader("Set-Cookie").split(";")[0]
                    def start(expected,cookie=""):
                        response, result=ask("/api/orcid/start",{"orcid":expected},cookie)
                        self.assertEqual(response.status,200)
                        nonce=parse_qs(urlsplit(result["url"]).query)["state"][0]
                        return "/api/orcid/callback?code=test&state="+nonce,response.getheader("Set-Cookie").split(";")[0]
                    callback,state_cookie=start(other,existing)
                    self.assertIn("id-berbeda",ask(callback,cookie=state_cookie)[0].getheader("Location"))
                    callback,state_cookie=start(ident,existing)
                    self.assertIn("gagal",ask(callback)[0].getheader("Location"))
                    response,_=ask(callback,cookie=state_cookie)
                    self.assertIn("orcid=profil",response.getheader("Location"))
                    self.assertIn("gagal",ask(callback,cookie=state_cookie)[0].getheader("Location"))
                    self.assertEqual(exchange.call_count,2)
                    callback,state_cookie=start(ident)
                    response,_=ask(callback,cookie=state_cookie)
                    session=next(value.split(";")[0] for key,value in response.getheaders()
                                 if key=="Set-Cookie" and value.startswith("litreva_session="))
                    self.assertEqual(ask("/api/team/status",{},session)[1]["user"]["id"],account["user"]["id"])
                    self.assertEqual(ask("/api/project/"+project["id"],cookie=session)[0].status,200)
                    self.assertEqual(ask("/api/orcid/status",{},session)[1]["profile"]["works"][0]["title"],"Studi uji")
                    self.assertIsNone(ask("/api/orcid/status",{})[1]["profile"])
                finally:
                    conn.close()
                    http.shutdown()
                    worker.join()

    def test_matrix_requires_the_right_value_format_and_an_article_quote(self):
        quote="We enrolled 38 participants in the trial."
        paper={"id":"trial","pages":[quote]}
        column={"name":"Sampel","question":"How many participants enrolled?","type":"number"}
        answer={"status":"found","passage_id":0,"quote":quote,"value":"38"}
        with patch.object(intelligence,"_ask",return_value=answer):
            cell=intelligence.extract(paper,column,True)
            self.assertEqual((cell["status"],cell["page"],cell["quote"]),("found",1,quote))
            answer["value"]="8"
            self.assertEqual(intelligence.extract(paper,column,True)["status"],"needs_review")
            answer.update(value="38",quote="Invented passage.")
            self.assertEqual(intelligence.extract(paper,column,True)["status"],"needs_review")

    def test_project_round_trip_and_independent_identity(self):
        from server import new_project
        original=new_project("Riset teh","Apakah teh memengaruhi fokus?","Pendahuluan")
        original["draft"]="Pendahuluan\n\nTeks dengan ``` dan **Markdown**."
        original["papers"]=[{"id":"paper-1","title":"Referensi tèh","pages":["Bukti"],"doi":"10.1234/tea"}]
        original["cells"]=[{"paper_id":"paper-1","column":"Metode","quote":"Bukti"}]
        original["methods"]={"tools":["matrix"]}
        pdf=b"%PDF-1.7\n%%EOF"
        for fmt in ("json","md"):
            data,mime=project_transfer.export(original,[("paper-1",pdf)],fmt)
            copy,files=project_transfer.read(data,fmt,"test",new_project)
            self.assertNotEqual(copy["id"],original["id"])
            self.assertEqual(copy["rev"],1)
            self.assertEqual(files,[("paper-1",pdf)])
            self.assertEqual({k:copy[k] for k in project_transfer.FIELDS},{k:original[k] for k in project_transfer.FIELDS})
            self.assertIn(fmt if fmt=="json" else "markdown",mime)
        plain,files=project_transfer.read(b"# Naskah baru\n\nIsi awal.","md","test",new_project)
        self.assertEqual((plain["name"],plain["draft"],files),("Naskah baru","Isi awal.",[]))
        with self.assertRaises(ValueError):
            project_transfer.read(b'{"format":"litreva-project","version":999,"project":{"name":"Unknown"}}',"json","test",new_project)
        with self.assertRaises(ValueError):
            project_transfer.read(b'{"name":"Bad","papers":[{"id":"../other","title":"Bad"}]}',"json","test",new_project)

    def test_manuscript_export_contains_original_content(self):
        from pptx import Presentation
        manuscript={"name":"Uji & evaluasi","draft":"Pendahuluan\nSkor meningkat 8% pada kelompok A_1."}
        tex, _, _=library.export("latex",manuscript)
        self.assertIn(br"Uji \& evaluasi",tex)
        self.assertIn(br"8\% pada kelompok A\_1",tex)
        poster, _, _=library.export("poster",manuscript)
        self.assertIn(br"\begin{multicols}{3}",poster)
        deck, _, _=library.export("pptx",manuscript)
        presentation=Presentation(BytesIO(deck))
        self.assertEqual(len(presentation.slides),2)
        self.assertIn("8%",presentation.slides[1].placeholders[1].text)

    def test_chart_and_ai_revision_integrity(self):
        chart=research_exports.chart_data('Kelompok;Skor\n"A; B";-2,3',";")
        self.assertEqual(chart["data"],[{"label":"A; B","value":-2.3}])
        with self.assertRaises(ValueError):
            research_exports.chart_data("Nama,Nilai\nAda,NaN",",")
        with patch.object(generation.intelligence,"_ask",return_value={"text":"Teks baru [2]"}):
            with self.assertRaises(ValueError):
                research_exports.revise_excerpt("Teks lama [1]","polish","Indonesia")

    def test_one_prompt_creates_grounded_draft(self):
        task=generation.plan({"prompt":"Buat review naratif tentang pembelajaran bahasa","sources":["Crossref"]})
        project={"name":task["name"],"question":task["question"],"outline":task["outline"],"language":task["language"],
                 "methods":{},"papers":[],"cells":[],"columns":["Temuan utama"],"draft":"","claims":[],"ai_history":[]}
        papers=[dict(id=str(i),title="Study "+str(i),year="2025",abstract="The results showed improvements in language learning outcomes.") for i in (1,2)]
        generation.prepare(project,task,lambda *_:{"items":papers,"counts":{"Crossref":2},"errors":{}},
                           lambda state, records:state["papers"].extend(records),"2026-11-30")
        self.assertTrue(project["draft"])
        self.assertEqual({c["paper_id"] for c in project["claims"]},{"1","2"})
        self.assertTrue(generation.progress(project)["steps"][-1])

    def test_publish_requires_configured_ai_and_retains_framework(self):
        request={"prompt":"Scoping review tentang pembelajaran bahasa","goal":"publish","sources":["Scopus"],"journal":"Jurnal tujuan"}
        with self.assertRaises(ValueError):
            generation.plan(request)
        with (patch.object(intelligence,"provider_info",return_value={"configured":True}),
              patch.object(intelligence,"_ask",return_value={"framework":{"type":"PEO","population":"Mahasiswa","comparison":"abaikan"}})):
            plan=generation.plan(request|{"ai":True})
            self.assertEqual(plan["kind"],"scoping")
            self.assertEqual(plan["framework"],{"type":"PEO","population":"Mahasiswa"})
            self.assertEqual(generation.plan(plan,suggest=False)["journal"],"Jurnal tujuan")

    def test_publish_draft_uses_verified_quotes(self):
        from server import new_project
        papers=[dict(id=str(i),title="Study "+str(i),year="2025",
                     abstract="The results showed improvements in language learning outcomes.") for i in (1,2)]
        request={"prompt":"Buat review naratif pembelajaran bahasa","goal":"publish","sources":["Crossref"],
                 "ai":True,"journal":"Jurnal tujuan"}
        provider={"configured":True,"model":"mock"}

        def manuscript(_instruction, material):
            self.assertEqual(material["target_journal"],"Jurnal tujuan")
            ids=[row["id"] for row in material["evidence"]]
            return {"sections":[{"heading":heading,"sentences":[{"text":"Studi menilai pembelajaran bahasa.",
                                                                  "evidence_ids":ids}]} for heading in material["headings"]]}

        with (patch.object(intelligence,"provider_info",return_value=provider),
              patch.object(intelligence,"_ask",side_effect=manuscript)):
            task=generation.plan(request,suggest=False)
            project=new_project(task["name"],task["question"],task["outline"])
            generation.prepare(project,task,lambda *_:{"items":papers,"counts":{"Crossref":2},"errors":{}},
                               lambda state, records:state["papers"].extend(records),"2026-11-30")
            self.assertIn("Studi menilai pembelajaran bahasa.",project["draft"])
            self.assertEqual({claim["paper_id"] for claim in project["claims"]},{"1","2"})
            self.assertEqual(project["ai_history"][0]["model"],"mock")

    def test_scopus_filters_and_normalizes_with_private_headers(self):
        response={"search-results":{"entry":[{"eid":"2-s2.0-123","dc:title":"Paper Scopus","prism:doi":"10.1234/test",
                                               "prism:coverDate":"2024-02-01","citedby-count":"17"}]}}
        with patch.object(discovery,"get",return_value=response) as get:
            unconfigured=discovery.search("example query",["Scopus"])
            self.assertIn("API key Elsevier",unconfigured["errors"]["Scopus"])
            get.assert_not_called()
            found=discovery.search("example query",["Scopus"],2023,2025,1,scopus_credentials=("key","token"))
            url, params, headers=get.call_args.args
            self.assertEqual(url,"https://api.elsevier.com/content/search/scopus")
            self.assertEqual(headers,{"X-ELS-APIKey":"key","X-ELS-Insttoken":"token"})
            self.assertEqual(params["start"],20)
            self.assertIn("PUBYEAR > 2022 AND PUBYEAR < 2026",params["query"])
            self.assertEqual(found["items"][0]["doi"],"10.1234/test")
            self.assertEqual(found["items"][0]["citation_sources"]["Scopus"]["count"],17)

    def test_empirical_and_systematic_need_process_evidence(self):
        task=generation.plan({"prompt":"Buat systematic review penelitian pendidikan","sources":["Crossref"]})
        project={"name":task["name"],"question":task["question"],"methods":{},"papers":[],"draft":""}
        generation.prepare(project,task,lambda *_:{"items":[{"id":"1"}],"counts":{"Crossref":1},"errors":{}},
                           lambda state, records:state["papers"].extend(records),"2026-11-30")
        self.assertIn("protocols",project["methods"])
        self.assertFalse(project["draft"])
        with self.assertRaises(ValueError):
            generation.writing_corpus(project,None)
        project["methods"]["generation"]["kind"]="empirical"
        with self.assertRaises(ValueError):
            generation.writing_corpus(project,None,"Hasil penelitian")

    def test_fixed_meta_matches_hand_calculation(self):
        rows = [dict(label="A",effect=0.2,se=0.1),dict(label="B",effect=0.4,se=0.1)]
        result = review_tools.meta(rows,"fixed","MD")
        self.assertAlmostEqual(result["summary"]["effect"],0.3)
        self.assertAlmostEqual(result["summary"]["se"],0.1/2**0.5)
        self.assertAlmostEqual(result["summary"]["q"],2)
        self.assertAlmostEqual(result["summary"]["i2"],50)
        self.assertAlmostEqual(result["sensitivity"][0]["effect"],0.4)
        self.assertAlmostEqual(result["cumulative"][-1]["effect"],0.3)
        random = review_tools.meta(rows,"random","MD")
        self.assertAlmostEqual(random["summary"]["tau2"],0.01)
        with self.assertRaises(ValueError):
            review_tools.meta([rows[0], dict(rows[1],se=0)],"fixed","MD")

    def test_discovery_keeps_provenance_when_provider_fails(self):
        row = {"id":"same","title":"Paper","abstract":""}
        with (
            patch.object(discovery.library,"search",return_value=[dict(row)]),
            patch.object(discovery,"openalex",return_value=[dict(row,abstract="Abstract")]),
            patch.object(discovery,"semantic",side_effect=TimeoutError),
        ):
            found=discovery.search("question",["Crossref","OpenAlex","Semantic Scholar"])
        self.assertEqual(len(found["items"]),1)
        self.assertEqual(found["items"][0]["origins"],["Crossref","OpenAlex"])
        self.assertEqual(found["items"][0]["abstract"],"Abstract")
        self.assertIn("Semantic Scholar",found["errors"])

    def test_appraisal_needs_consent_and_checks_quotes(self):
        text = "Participants were assigned at random."
        paper = {"pages":[text]}
        with patch.object(review_tools.intelligence,"_ask",return_value={"items":[
            dict(domain="Randomisasi",verdict="reassuring",page=1,quote=text),
            dict(domain="Penyimpangan intervensi",verdict="reassuring",page=1,quote="Not in the document")
        ]}) as service:
            with self.assertRaises(ValueError):
                review_tools.appraisal(paper,"RoB 2","Outcome",False)
            service.assert_not_called()
            result = review_tools.appraisal(paper,"RoB 2","Outcome",True)
        self.assertEqual(result["items"][0]["quote"],text)
        self.assertEqual(result["items"][1]["verdict"],"inconclusive")
        self.assertEqual(result["items"][1]["quote"],"")

    def test_citation_explore_uses_direction_and_keeps_source(self):
        seed = {"id":"https://openalex.org/W100","referenced_works":["https://openalex.org/W200"],
                "related_works":["https://openalex.org/W300"]}
        found = {"results":[{"id":"https://openalex.org/W200","title":"Example","cited_by_count":7}]}
        with patch.object(discovery,"get",side_effect=[seed,found]) as get:
            items=discovery.explore("10.1234/test",None,"references")["items"]
        self.assertEqual(get.call_args.args[1]["filter"],"openalex_id:W200")
        self.assertEqual(items[0]["citation_sources"]["OpenAlex"]["count"],7)

    def test_csl_preserves_structured_metadata(self):
        paper = dict(id="x",title="Study",year="2024",doi="10.1234/test",
                     author_names=[dict(family="Chen",given="Yan")],journal="Journal",volume="9")
        data, _, filename = library.export("csl", {"papers":[paper]})
        record=json.loads(data)[0]
        self.assertTrue(filename.endswith(".json"))
        self.assertEqual(record["author"],[{"family":"Chen","given":"Yan"}])
        self.assertEqual(record["issued"],{"date-parts":[[2024]]})
        self.assertEqual(record["container-title"],"Journal")


if __name__ == "__main__":
    unittest.main()
