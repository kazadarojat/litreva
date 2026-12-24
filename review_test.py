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
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import semantic
import library_connectors
import plagcheck


class ReviewTests(unittest.TestCase):
    def setUp(self):
        library._retrieval_json.cache_clear()
        self.addCleanup(library._retrieval_json.cache_clear)

    def test_meta_matches_inverse_variance_reference(self):
        rows=[{"label":"A","effect":1,"se":1},{"label":"B","effect":3,"se":2}]
        fixed=review_tools.meta(rows,"fixed","MD")["summary"]
        self.assertAlmostEqual(fixed["effect"],1.4)
        self.assertAlmostEqual(fixed["se"],(1/1.25)**0.5)
        random=review_tools.meta(rows,"random","MD")["summary"]
        self.assertAlmostEqual(random["effect"],1.4)
        self.assertAlmostEqual(random["tau2"],0)

    def test_backup_import_normalizes_legacy_language(self):
        import project_transfer
        from server import new_project
        for code,expected in (("en","English"),("id","Indonesia")):
            project=new_project("Example",language=code)
            project["papers"]=[{"id":"p1","title":"Example","pages":["text"]}]
            data,_=project_transfer.export(project,[("p1",b"%PDF-1.4\nexample")],"json")
            restored,pdfs=project_transfer.read(data,"json","backup.json",new_project)
            self.assertEqual(restored["language"],expected)
            self.assertEqual(pdfs[0][1],b"%PDF-1.4\nexample")

    def test_europe_pmc_retries_timed_out_cursor(self):
        def reply(_, params):
            self.assertEqual(params["cursorMark"], "page-2")
            if fetch.call_count == 1:
                raise TimeoutError()
            return {"hitCount":1,"resultList":{"result":[{"title":"Study","source":"MED","id":"1"}]}}

        with patch.object(discovery, "get", side_effect=reply) as fetch:
            papers, cursor, total = discovery.europe("query", None, None, 1, cursor="page-2")
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual((papers[0]["title"], cursor, total), ("Study", None, 1))

    def test_plagcheck_passes_text_to_worker_without_a_socket(self):
        payload={"overall_score":0.25,"corpus_size":20,"flagged_paragraphs":1,"total_paragraphs":4,
                 "matches":[{"query_text":"kutipan","source_title":"Artikel","preview_html":"<script>wrong</script>"}]}
        with TemporaryDirectory() as directory, patch.dict(os.environ,{"LITREVA_PLAGCHECK_ROOT":directory,
                "LITREVA_AI_KEY":"test-secret"}), patch.object(plagcheck.subprocess,"Popen") as spawn:
            root=Path(directory)
            for name in ("core","corpus",".windows-deps"):
                (root/name).mkdir()
            (root/"core"/"engine.py").touch()
            spawn.return_value.communicate.return_value=(json.dumps(payload).encode(),None)
            result=plagcheck.check("Contoh naskah UTF-8")
        args=spawn.call_args.args[0]
        self.assertTrue(args[1].endswith("plagcheck_worker.py"))
        self.assertNotIn("LITREVA_AI_KEY",spawn.call_args.kwargs["env"])
        self.assertEqual(json.loads(spawn.return_value.communicate.call_args.args[0])["text"],"Contoh naskah UTF-8")
        self.assertEqual(result["score"],0.25)
        self.assertEqual(result["matches"][0]["source_title"],"Artikel")
        self.assertNotIn("preview_html",result["matches"][0])
    def test_wos_uses_only_core_collection_citation_count(self):
        hit={"uid":"WOS:123","title":"Indexed document","source":{"publishYear":2024},
             "citations":[{"db":"OTHER","count":90},{"db":"WOS","count":7}]}
        with patch.object(discovery,"get",return_value={"hits":[hit]}) as request:
            result=discovery.search("writing",["Web of Science"],2020,2025,wos_key="test")
        self.assertEqual(result["items"][0]["citation_sources"]["Web of Science"]["count"],7)
        self.assertEqual(request.call_args.args[1]["q"],"(TI=(writing)) AND PY=(2020-2025)")
        self.assertEqual(request.call_args.args[2],{"X-ApiKey":"test"})

    def test_pdf_retrieval_prefers_pmc_cloud_before_slow_catalog(self):
        paper=library._paper("Artikel",doi="10.1234/target")
        parsed={**paper,"pages":["Isi artikel"]}
        raw=b"%PDF-1.4\nfixture"
        with (patch.object(library.urllib.request,"urlopen",return_value=BytesIO(b'{"resultList":{"result":[]}}')),
              patch.object(library,"pmc_open_pdf",return_value=("https://ftp.ncbi.nlm.nih.gov/pub/pmc/test.pdf",raw)) as fallback,
              patch.object(library,"ingest",return_value=[parsed])):
            status,document,data=library.retrieve_open_pdf(paper)
        fallback.assert_called_once_with(paper["doi"])
        self.assertEqual((status["status"],status["provider"]),("retrieved","PubMed Central"))
        self.assertEqual(status["attempts"],[])
        self.assertEqual((document,data),(parsed,raw))
        self.assertFalse(library._open_pdf_url("https://127.0.0.1/test.pdf"))
        self.assertFalse(library._open_pdf_url("https://real.mtak.hu.example.org/test.pdf"))
        self.assertFalse(library._open_pdf_url("https://real.mtak.hu:8080/test.pdf"))

    def test_pdf_retrieval_accepts_exact_pmid_and_rejects_unverified_index_pdf(self):
        paper=library._paper("Artikel",url="https://pubmed.ncbi.nlm.nih.gov/12345678/")
        record={"resultList":{"result":[{"pmid":"12345678","doi":"10.1234/target",
                                         "pmcid":"PMC123456","isOpenAccess":"Y"}]}}
        parsed={**paper,"doi":"10.1234/target","pages":["Isi artikel"]}
        with (patch.object(library.urllib.request,"urlopen",return_value=BytesIO(json.dumps(record).encode())) as lookup,
              patch.object(library,"_open_pdf_bytes",return_value=b"%PDF-1.4"),
              patch.object(library,"pmc_open_pdf",return_value=(None,None)),
              patch.object(library,"ingest",return_value=[parsed])):
            status,_,_=library.retrieve_open_pdf(paper)
        self.assertEqual(status["status"],"retrieved")
        self.assertIn("12345678",lookup.call_args.args[0])
        paper.update(doi="10.1234/target",pdf_url="https://real.mtak.hu/fixture.pdf")
        with (patch.object(library.urllib.request,"urlopen",return_value=BytesIO(b'{"resultList":{"result":[]}}')),
              patch.object(library,"_open_pdf_bytes",return_value=b"%PDF-1.4"),
              patch.object(library,"ingest",return_value=[{**parsed,"doi":"10.1234/other"}]),
              patch.object(library,"pmc_open_pdf",return_value=(None,None))):
            status,document,data=library.retrieve_open_pdf(paper)
        self.assertEqual(status["status"],"needs_access")
        self.assertIsNone(document)
        self.assertIsNone(data)

    def test_pmc_cloud_prefers_published_version_and_validates_doi(self):
        listing = b'''<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
            <IsTruncated>false</IsTruncated>
            <CommonPrefixes><Prefix>PMC123456.1/</Prefix></CommonPrefixes>
            <CommonPrefixes><Prefix>PMC123456.2/</Prefix></CommonPrefixes>
            <CommonPrefixes><Prefix>PMC123456.3/</Prefix></CommonPrefixes>
            <CommonPrefixes><Prefix>PMC123456.evil/</Prefix></CommonPrefixes>
            </ListBucketResult>'''
        def metadata(url):
            version = int(url.rsplit("/", 1)[-1].split(".")[1])
            return {"pmcid": "PMC123456", "doi": "10.1234/other" if version == 3 else "10.1234/target",
                    "is_manuscript": version == 2, "pdf_url": "s3://pmc-oa-opendata/file.pdf"}
        with (patch.object(library.urllib.request, "urlopen", return_value=BytesIO(listing)) as lookup,
              patch.object(library, "_retrieval_json", side_effect=metadata),
              patch.object(library, "_open_pdf_bytes", return_value=b"%PDF-1.4") as download):
            url, raw = library.pmc_open_pdf("10.1234/target", "PMC123456")
        self.assertEqual(url, library.PMC_BUCKET + "PMC123456.1/PMC123456.1.pdf")
        self.assertEqual(raw, b"%PDF-1.4")
        self.assertEqual(download.call_count, 1)
        self.assertEqual(lookup.call_args.kwargs["timeout"], 30)
        self.assertIn("delimiter=%2F", lookup.call_args.args[0])

    def test_pmc_uses_current_id_converter_and_validates_identifier(self):
        records = {"records": [{"doi": "10.1234/target", "pmcid": "PMC123456"}]}
        listing = b'<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>'
        with (patch.object(library, "_retrieval_json", return_value=records) as convert,
              patch.object(library.urllib.request, "urlopen", return_value=BytesIO(listing))):
            self.assertEqual(library.pmc_open_pdf("10.1234/target"), (None, None))
        self.assertTrue(convert.call_args.args[0].startswith("https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?"))
        with self.assertRaises(ValueError):
            library.pmc_open_pdf("10.1234/target", "PMC123456/../../")

    def test_pdf_errors_distinguish_source_blocks_timeouts_and_missing_files(self):
        paper = library._paper("Article", doi="10.1234/target", pdf_url="https://www.mdpi.com/test.pdf")
        for code, expected in ((403, "blocked_by_source"), (401, "blocked_by_source"), (404, "needs_access"),
                               (429, "retry"), (503, "retry")):
            error = library.urllib.error.HTTPError(paper["pdf_url"], code, "test", {}, None)
            with (patch.object(library, "_open_pdf_bytes", side_effect=error),
                  patch.object(library, "_retrieval_json", return_value={}),
                  patch.object(library, "pmc_open_pdf", return_value=(None, None))):
                status, parsed, raw = library.retrieve_open_pdf(paper)
            self.assertEqual(status["status"], expected)
            self.assertIn(f"HTTP {code}", status["detail"])
            self.assertIsNone(parsed)
            self.assertIsNone(raw)

    def test_openalex_without_key_tries_all_open_locations(self):
        paper = library._paper("Article", doi="10.1234/target")
        good = "https://www.mdpi.com/good.pdf"
        def lookup(url):
            if "openalex.org" in url:
                self.assertNotIn("api_key", url)
                return {"doi": paper["doi"], "best_oa_location": {"is_oa": True, "pdf_url": "https://evil.example/x.pdf"},
                        "locations": [{"is_oa": True, "pdf_url": "https://www.mdpi.com/bad.pdf"},
                                      {"is_oa": True, "pdf_url": good}]}
            return {}
        with (patch.dict(os.environ, {"OPENALEX_API_KEY": ""}),
              patch.object(library, "_retrieval_json", side_effect=lookup),
              patch.object(library, "pmc_open_pdf", return_value=(None, None)),
              patch.object(library, "_open_pdf_bytes", side_effect=[ValueError("Not PDF"), b"%PDF-1.4"]) as download,
              patch.object(library, "ingest", return_value=[{**paper, "pages": ["Full text"]}])):
            status, _, _ = library.retrieve_open_pdf(paper)
        self.assertEqual((status["status"], status["provider"], status["url"]), ("retrieved", "OpenAlex", good))
        self.assertEqual(download.call_count, 2)

    def test_unpaywall_uses_configured_email_and_verifies_pdf_identity(self):
        paper = library._paper("Article", doi="10.1234/target")
        def lookup(url):
            if "unpaywall.org" in url:
                self.assertIn("email=research%40example.org", url)
                return {"doi": paper["doi"], "best_oa_location": {"url_for_pdf": "https://www.mdpi.com/test.pdf"}}
            return {}
        with (patch.dict(os.environ, {"LITREVA_UNPAYWALL_EMAIL": "research@example.org"}),
              patch.object(library, "_retrieval_json", side_effect=lookup),
              patch.object(library, "pmc_open_pdf", return_value=(None, None)),
              patch.object(library, "_open_pdf_bytes", return_value=b"%PDF-1.4"),
              patch.object(library, "ingest", return_value=[{**paper, "pages": ["Full text"]}])):
            status, _, _ = library.retrieve_open_pdf(paper)
        self.assertEqual((status["status"], status["provider"]), ("retrieved", "Unpaywall"))

    def test_catalog_success_is_cached_but_failures_are_not(self):
        url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=test"
        with patch.object(library.urllib.request, "urlopen", side_effect=[TimeoutError(), BytesIO(b'{"resultList":{}}')]) as get:
            with self.assertRaises(TimeoutError):
                library._retrieval_json(url)
            self.assertEqual(library._retrieval_json(url), {"resultList": {}})
            self.assertEqual(library._retrieval_json(url), {"resultList": {}})
        self.assertEqual(get.call_count, 2)
        self.assertEqual(get.call_args.kwargs["timeout"], 30)

    def test_pdf_allowlist_and_redirects_reject_untrusted_destinations(self):
        for url in ("https://127.0.0.1/a.pdf", "https://www.mdpi.com.evil.org/a.pdf", "https://user:pass@www.mdpi.com/a.pdf",
                    "https://www.mdpi.com:8080/a.pdf", "http://www.mdpi.com/a.pdf"):
            self.assertFalse(library._open_pdf_url(url))
            with self.assertRaises(ValueError):
                library._OpenPdfRedirect().redirect_request(None, None, 302, "", {}, url)
        self.assertTrue(library._open_pdf_url(library.PMC_BUCKET + "PMC123456.1/PMC123456.1.pdf"))

    def test_publication_year_filter_uses_fixed_inclusive_bounds(self):
        years=generation.publication_year_range({"from":2022,"to":2026})
        methods={"publicationYears":years,"generation":{"kind":"systematic"}}
        for value,verdict in [("2021","fails"),("2022","meets"),("2026","meets"),("2027","fails"),("","unclear")]:
            self.assertEqual(generation.publication_year_check(methods,{"year":value})["verdict"],verdict)
        with self.assertRaises(ValueError):
            generation.publication_year_range({"from":2026,"to":2022})
        self.assertIsNone(generation.publication_year_check({},{"year":"2021"}))
        outside=library._paper("Outside",year="2021")
        unknown=library._paper("Unknown")
        decisions={paper["id"]:{"abstract":{"vote":"include"},"full":{"vote":"include"}}
                   for paper in (outside,unknown)}
        counts=generation.writing_corpus({"methods":methods,"papers":[outside]},decisions,allow_empty=True)
        self.assertEqual(counts["excluded"],1)
        with self.assertRaisesRegex(ValueError,"Konfirmasikan studi"):
            generation.writing_corpus({"methods":methods,"papers":[unknown]},decisions,allow_empty=True)

    def test_screening_batch_validates_quotes_within_each_of_25_records(self):
        papers=[library._paper(f"Paper {i}",abstract=f"The population only included adults in record {i}.")
                for i in range(25)]
        quote=papers[0]["abstract"]
        def record(index):
            return {"id":index,"items":[{"criterion_id":0,"verdict":"fails","reason":"Adults only",
                                        "passage_id":1,"quote":quote}]}
        with patch.object(intelligence,"_ask",return_value={"records":[record(i) for i in range(24)]}) as model:
            results=intelligence.assess_abstract_batch(papers,["Includes children"])
        self.assertEqual(len(model.call_args.args[1]["records"]),25)
        self.assertEqual(len(results),24)
        self.assertEqual(results[0]["items"][0]["verdict"],"fails")
        self.assertEqual(results[1]["items"][0]["verdict"],"unclear")
        self.assertNotIn(papers[-1]["id"],[row["paper_id"] for row in results])

    def test_search_fills_only_missing_abstracts_for_exact_dois(self):
        missing=library._paper("Rekaman awal",doi="10.1234/missing")
        complete=library._paper("Rekaman lengkap",doi="10.1234/complete",abstract="Abstrak penerbit.")
        unmatched=library._paper("Belum tersedia",doi="10.1234/unmatched")
        records={"resultList":{"result":[
            {"doi":"10.1234/MISSING","abstractText":"<p>Teks dari Europe PMC.</p>"},
            {"doi":"10.1234/other","abstractText":"Abstrak dari DOI lain."},
            {"doi":"10.1234/complete","abstractText":"Abstrak duplikat."},
        ]}}
        with (patch.object(library,"search",return_value=[missing,complete,unmatched]),
              patch.object(discovery,"get",return_value=records) as request):
            result=discovery.search("review",["Crossref"],enrich_abstracts=True)
        self.assertEqual(result["counts"],{"Crossref":3})
        self.assertEqual(result["items"][0]["abstract"],"Teks dari Europe PMC.")
        self.assertEqual(result["items"][0]["abstract_source"],"Europe PMC")
        self.assertEqual(result["items"][1]["abstract"],"Abstrak penerbit.")
        self.assertFalse(result["items"][2]["abstract"])
        self.assertNotIn("complete",request.call_args.args[1]["query"])

    def test_structured_crossref_keeps_relevance_with_cursor(self):
        from urllib.parse import parse_qs

        item={"title":["Risk prediction"],"DOI":"10.1234/diabetes",
              "resource":{"primary":{"URL":"https://journals.example/risk-prediction"}}}
        with patch.object(library,"_crossref",return_value={"items":[item],"total-results":1}) as request:
            result=discovery.search("diabetes",["Crossref"],2025,2025,fields={"title":"risk prediction"},
                                    cursor="*",style="structured")
        params=parse_qs(request.call_args.args[0][1:])
        self.assertEqual(params["query"],["diabetes"])
        self.assertEqual(params["query.bibliographic"],["risk prediction"])
        self.assertEqual(params["filter"],["from-pub-date:2025-01-01,until-pub-date:2025-12-31"])
        self.assertEqual((params["cursor"],params["sort"],params["order"]),(["*"],["score"],["desc"]))
        self.assertIn("resource",params["select"][0].split(","))
        self.assertEqual(result["items"][0]["article_url"],"https://journals.example/risk-prediction")
        self.assertEqual(result["totals"],{"Crossref":1})
        self.assertFalse(result["more"])

    def test_library_connector_does_not_forward_provider_next_url(self):
        class Response(BytesIO):
            headers={"Link":'<https://external.invalid/?marker=document-50>; rel="next"'}

        payload=[{"id":"m1","title":"Mendeley record","identifiers":{"doi":"10.1234/demo"}}]
        with patch.object(library_connectors,"urlopen",side_effect=lambda *args,**kwargs:
                Response(json.dumps(payload).encode())) as remote:
            first=library_connectors.fetch("Mendeley","token")
            second=library_connectors.fetch("Mendeley","token",cursor=first["next"])
        self.assertEqual(first["items"][0]["doi"],"10.1234/demo")
        self.assertEqual(second["next"],"")
        self.assertEqual(remote.call_args.args[0].host,"api.mendeley.com")
        self.assertNotIn("token",remote.call_args.args[0].full_url)

    def test_zotero_import_maps_metadata_and_versions_request(self):
        class Response(BytesIO):
            headers={"Total-Results":"80"}

        rows=[{"key":"ABC123","data":{"title":"Zotero record","date":"March 2023","DOI":"10.1234/zotero",
               "creators":[{"creatorType":"author","firstName":"Ana","lastName":"Liu"}],
               "tags":[{"tag":"methods"}]}},{"data":{"title":"PDF","itemType":"attachment"}}]
        with patch.object(library_connectors,"urlopen",return_value=Response(json.dumps(rows).encode())) as remote:
            page=library_connectors.fetch("Zotero","test","42","50")
        self.assertEqual(page["next"],"52")
        self.assertEqual(len(page["items"]),1)
        paper=page["items"][0]
        self.assertEqual((paper["authors"],str(paper["year"]),paper["tags"]),("Ana Liu","2023",["methods"]))
        self.assertEqual(remote.call_args.args[0].get_header("Zotero-api-version"),"3")

    def test_semantic_index_ranks_and_invalidates_changed_metadata(self):
        papers=[{"id":"a","title":"Writing support","abstract":"Feedback"},
                {"id":"b","title":"Marine ecology","abstract":"Reef survey"}]

        def provider(path, body, **kwargs):
            self.assertEqual(path,"/embeddings")
            return {"data":[{"index":i,"embedding":[3,0] if "Writing" in value else [0,3]}
                            for i,value in reversed(list(enumerate(body["input"])))]}

        with TemporaryDirectory() as directory, patch.dict(os.environ, {
                "LITREVA_AI_URL":"https://models.example.test/v1","LITREVA_EMBED_MODEL":"embedding-test"
        }), patch.object(intelligence,"_provider_json",side_effect=provider) as request:
            cache=Path(directory)/"index.sqlite"
            self.assertEqual(semantic.work(cache,"project",papers,"status"),{"indexed":0,"total":2})
            request.assert_not_called()
            self.assertEqual(semantic.work(cache,"project",papers,"index")["indexed"],2)
            matches=semantic.work(cache,"project",papers,"query","Writing research")["items"]
            self.assertEqual([item["paper_id"] for item in matches],["a","b"])
            papers[0]["abstract"]="New abstract"
            self.assertEqual(semantic.work(cache,"project",papers,"status")["indexed"],1)
            self.assertEqual(semantic.work(cache,"other",papers,"status")["indexed"],0)

    def test_cross_paper_answer_rejects_unknown_citations(self):
        papers=[{"id":"a","title":"Study A","abstract":"The study measured writing outcomes in 30 participants."},
                {"id":"b","title":"Study B","abstract":"The study measured writing outcomes in 50 participants."}]
        proposed={"answers":[{"text":"Both examined writing outcomes.","evidence_ids":[1,2]},
                            {"text":"Untraceable claim.","evidence_ids":[999]}]}
        with patch.object(intelligence,"_ask",return_value=proposed) as ask:
            result=intelligence.answer_papers(papers,"Compare writing outcomes",["What did they measure?"],True)
        self.assertEqual([item["text"] for item in result["answers"]],["Both examined writing outcomes."])
        self.assertEqual({item["paper_id"] for item in result["evidence"]},{"a","b"})
        self.assertEqual(ask.call_args.args[1]["previous_questions"],["What did they measure?"])

    def test_screening_requires_verbatim_evidence(self):
        quote="Participants were adults and received group feedback."
        paper={"title":"Feedback trial","abstract":quote}
        proposed={"items":[{"criterion_id":0,"passage_id":1,"verdict":"meets","quote":quote,"reason":"Adults were enrolled."},
                           {"criterion_id":1,"passage_id":1,"verdict":"fails","quote":"Participants were minors.","reason":"Incorrect quote."}]}
        with patch.object(intelligence,"_ask",return_value=proposed):
            result=intelligence.assess_screening(paper,["Adults only","Randomized design"],"abstract")
        self.assertEqual(result[0]["verdict"],"meets")
        self.assertEqual(result[1]["verdict"],"unclear")
        self.assertTrue(all(item["verdict"]=="unclear"
                            for item in intelligence.assess_screening(paper,["Adults only"],"full")))

    def test_styled_word_preserves_citation_identity(self):
        from docx import Document
        from server import new_project
        project=new_project("Naskah")
        paper={"id":"p-1","title":"A verified article","authors":"Example, Alice","year":"2025",
               "journal":"Journal Example","volume":"10","issue":"2","pagination":"12–16","doi":"10.1234/example"}
        project.update(papers=[paper],draft="Satu temuan [@p-1].")
        for style, citation, reference in (("apa","(Example, 2025)","Example, A. (2025)."),
                                          ("vancouver","[1]","1. Example A.")):
            doc=Document(BytesIO(library._word(project|{"citation_style":style})))
            text="\n".join(line.text for line in doc.paragraphs)
            self.assertIn(citation,text)
            self.assertIn(reference,text)
            self.assertNotIn("[@p-1]",text)
        generated="Satu temuan [1].\n\nDaftar pustaka\n[1] Example, Alice (2025). A verified article. https://doi.org/10.1234/example"
        doc=Document(BytesIO(library._word(project|{"draft":generated,"citation_style":"apa"})))
        self.assertIn("Satu temuan (Example, 2025).",[line.text for line in doc.paragraphs])

    def test_table_quote_and_related_meta_results_are_verifiable(self):
        block="Table 2\nGroup       Effect      Standard error\nControl      0.48           0.12"
        paper={"id":"trial","title":"Trial","pages":["Table 2   Effects"],"table_blocks":{"1":[block]}}
        result={"status":"found","passage_id":0,"value":"0.48","quote":"Control      0.48           0.12"}
        with patch.object(intelligence,"_ask",return_value=result):
            cell=intelligence.extract(paper,{"name":"Effect","question":"Effect in Table 2","type":"number"},True)
        self.assertEqual(cell["status"],"found")
        self.assertEqual(intelligence._valid_cells({"papers":[paper],"cells":[cell]})[1][0]["quote"],result["quote"])

    def test_team_matrix_hides_first_value_and_reconciles_after_two(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        import server
        from team import Team
        with TemporaryDirectory() as temp:
            directory=Path(temp)
            team=Team(directory)
            with patch.object(server,"DATA",directory),patch.object(server,"TEAM",team):
                project=server.new_project("Ekstraksi ganda")
                project["papers"]=[{"id":"a","title":"Studi","abstract":"The effect was 1 in group A and 2 in group B."}]
                server.insert(project)
                owner,first_cookie=team.dispatch("enable",{"login":"first","name":"First","password":"test-password","confirm":True},"")
                second,second_cookie=team.dispatch("register",{"login":"second","name":"Second","password":"test-password"},"")
                pid=project["id"]
                team.dispatch("member",{"id":pid,"login":"second","role":"reviewer"},first_cookie)
                scope={"id":pid,"paper":"a","column":project["columns"][0]}
                quote=project["papers"][0]["abstract"]
                team.dispatch("matrix-vote",scope|{"value":"1","quote":quote},first_cookie)
                visible,_=team.dispatch("matrix-ballot",scope,second_cookie)
                self.assertEqual((visible["count"],visible["votes"]),(1,[]))
                team.dispatch("matrix-vote",scope|{"value":"2","quote":quote},second_cookie)
                team.dispatch("matrix-resolve",scope|{"reviewer":second["user"]["id"],"reason":"Kelompok B adalah target.","rev":1},first_cookie)
                with server.db() as conn:
                    state=json.loads(conn.execute("SELECT content FROM projects WHERE id=?",(pid,)).fetchone()[0])
                self.assertEqual(state["cells"][0]["value"],"2")
                self.assertEqual(len(state["cells"][0]["review"]["votes"]),2)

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

    def test_no_ref_revision_copies_pdf_without_copying_screening(self):
        from http.client import HTTPConnection
        import tempfile
        import threading
        import server
        from team import Team

        proposal={"question":"Pertanyaan revisi?", "rationale":"Perlu perluasan pencarian.",
                  "query":"alpha AND beta", "criteria":["Studi primer"],
                  "exclusion":"Editorial", "framework":{"type":"PEO","outcome":"Luaran"}}
        pdf=b"%PDF-1.4\nfixture"
        with tempfile.TemporaryDirectory() as temp, server.ThreadingHTTPServer(("127.0.0.1",0),server.Handler) as http:
            data=Path(temp)
            with (patch.object(server,"DATA",data),patch.object(server,"TEAM",Team(data)),
                  patch.object(intelligence,"_ask",return_value=proposal)):
                worker=threading.Thread(target=http.serve_forever,daemon=True)
                worker.start()
                conn=HTTPConnection("127.0.0.1",http.server_port,timeout=5)
                def request(method,path,body=None):
                    conn.request(method,path,json.dumps(body) if body else None,{"Content-Type":"application/json"})
                    response=conn.getresponse()
                    return response,response.read()
                try:
                    project=server.new_project("Review awal")
                    project["papers"]=[library._paper("Studi",abstract="Abstrak",pages=["Isi teks lengkap."])]
                    paper_id=project["papers"][0]["id"]
                    screen={json.dumps([paper_id,"abstract"],separators=(",",":")):{"resolution":{"vote":"exclude"}}}
                    project["methods"]={"screen":screen}
                    server.insert(project,pdfs=[(paper_id,pdf)])
                    payload={"id":project["id"],"rev":project["rev"]}
                    self.assertEqual(request("POST","/api/no-ref/suggest",payload)[0].status,422)
                    response,body=request("POST","/api/no-ref/suggest",payload|{"consent":True})
                    self.assertEqual(response.status,200,body)
                    response,body=request("POST","/api/no-ref/revise",payload|{"proposal":json.loads(body)})
                    self.assertEqual(response.status,201,body)
                    revision=json.loads(body)
                    self.assertNotIn("screen",revision["methods"])
                    self.assertIn("Editorial",revision["methods"]["agentic"]["criteria"][-1])
                    self.assertEqual(revision["methods"]["protocolRevision"]["source"],project["id"])
                    path="/api/project/"+revision["id"]+"/pdf/"+paper_id
                    response,body=request("HEAD",path)
                    self.assertEqual(response.getheader("X-Frame-Options"),"SAMEORIGIN")
                    self.assertEqual(body,b"")
                    self.assertEqual(request("GET",path)[1],pdf)
                    _,body=request("GET","/api/project/"+project["id"])
                    self.assertEqual(json.loads(body)["methods"]["screen"],screen)
                finally:
                    conn.close()
                    http.shutdown()
                    worker.join(timeout=5)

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

    def test_revision_accepts_project_language_codes(self):
        for code, expected in (("en", "English"), ("id", "Indonesia")):
            with self.subTest(code=code), patch.object(generation.intelligence, "_ask",
                    return_value={"text":"Revised passage [1]"}) as ask:
                self.assertEqual(research_exports.revise_excerpt("Original passage [1]", "polish", code),
                                 "Revised passage [1]")
                self.assertEqual(ask.call_args.args[1]["language"], expected)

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

    def test_continue_draft_plans_from_uploaded_manuscript(self):
        draft=("Wildfire Smoke Exposure and Kidney Outcomes: A Systematic Review\n\n"
               "Research question: Does wildfire smoke exposure increase acute kidney injury risk in adults?\n\n"
               "Abstract\n\nWildfire smoke exposure has been linked to kidney injury in recent cohorts.")
        local=generation.plan({"prompt":"Lanjutkan riset dari draf","goal":"paper","sources":["Crossref"],"draft":draft})
        self.assertEqual(local["kind"],"systematic")
        self.assertEqual(local["name"],"Wildfire Smoke Exposure and Kidney Outcomes: A Systematic Review")
        self.assertEqual(local["question"],
                         "Does wildfire smoke exposure increase acute kidney injury risk in adults?")
        self.assertEqual(local["prompt"],"Lanjutkan riset dari draf")
        self.assertNotIn("Wildfire Smoke",local["prompt"])
        with (patch.object(intelligence,"provider_info",return_value={"configured":True}),
              patch.object(intelligence,"_ask",return_value={"name":"Unrelated stroke protocol",
                                                              "question":"Unrelated stroke question?",
                                                              "outline":["Introduction","Methods","Results"]}) as ask):
            planned=generation.plan({"prompt":"Rancang SLR","goal":"paper","kind":"systematic",
                                     "sources":["Crossref"],"ai":True,"draft":draft})
            self.assertEqual(ask.call_args.args[1]["draft_excerpt"],draft[:12000])
            self.assertIn("existing manuscript",ask.call_args.args[0])
            self.assertEqual(planned["name"],"Wildfire Smoke Exposure and Kidney Outcomes: A Systematic Review")
            self.assertEqual(planned["question"],
                             "Does wildfire smoke exposure increase acute kidney injury risk in adults?")

    def test_publish_draft_uses_verified_quotes(self):
        from server import new_project
        papers=[dict(id=str(i),title="Study "+str(i),year="2025",
                     abstract="The results showed improvements in language learning outcomes.") for i in (1,2)]
        request={"prompt":"Buat review naratif pembelajaran bahasa","goal":"publish","sources":["Crossref"],
                 "ai":True,"journal":"Jurnal tujuan"}
        provider={"configured":True,"model":"mock"}

        def manuscript(_instruction, material):
            if "passages" in material:
                quote=material["passages"][0]["text"]
                return {"status":"found","value":quote,"passage_id":0,"quote":quote}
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
