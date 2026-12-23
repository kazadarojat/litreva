// Run against a disposable Litreva server (pass --port; use a temporary LITREVA_DATA).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
function checkReviewerQueue(){
  const failures=[];
  const check=(name,condition)=>{if(!condition)failures.push(name);};
  const paper=(id,pages=[])=>({id,title:"Study "+id,abstract:"Source quote",pages});
  const state=()=>({papers:[],cells:[],claims:[],draft:"",methods:{generation:{kind:"systematic"},screen:{}}});
  const vote=(p,id,stage,a,b=a)=>p.methods.screen[JSON.stringify([id,stage])]={votes:{A:{vote:a},...(b?{B:{vote:b}}:{})}};
  const decision=p=>(paper,stage)=>{
    const official=p.official_decisions?.[paper.id]?.[stage];
    if(official)return official;
    const record=p.methods.screen?.[JSON.stringify([paper.id,stage])];
    return record?.resolution||{vote:record?.votes?.A?.vote===record?.votes?.B?.vote?record?.votes?.A?.vote:undefined};
  };
  const queue=(p,team=false)=>reviewerQueue(p,decision(p),team);
  let p=state();
  check("empty project",queue(p).length===0);
  p.papers=[paper("a")];vote(p,"a","abstract","include",null);
  check("one reviewer is pending, not conflict",queue(p)[0]?.level==="warn"&&queue(p)[0]?.category==="screening");
  vote(p,"a","abstract","include","exclude");
  check("different votes are conflict",queue(p)[0]?.level==="block"&&queue(p).length===1);
  p.methods.screen[JSON.stringify(["a","abstract"])].resolution={vote:"include"};
  check("resolution overrides conflict",queue(p).every(row=>row.category!=="screening"));
  p.methods.agentic={retrieval:{a:{status:"retry",detail:"private error"}}};
  check("temporary failure is not missing access",queue(p)[0]?.category==="retrieval"&&queue(p)[0]?.level==="block");
  p.methods.agentic.retrieval.a.status="blocked_by_source";
  check("source block is failure",queue(p)[0]?.category==="retrieval");
  p.methods.agentic.retrieval.a.status="needs_access";
  check("missing access is separate",queue(p)[0]?.category==="access");
  p.papers[0].pages=["   "];
  check("whitespace is not readable text",queue(p)[0]?.category==="access");
  p.papers[0].pages=["Source quote"];
  check("uploaded text clears stale retrieval failure",queue(p).every(row=>!["retrieval","access"].includes(row.category)));
  vote(p,"a","full","unavailable");
  check("explicit not-retrieved decision is settled",queue(p).length===0);
  vote(p,"a","full","include");
  check("included uncited study",queue(p)[0]?.category==="synthesis");
  p.draft="Finding.";
  p.claims=[{text:"Finding.",paper_id:"a",page:1,quote:"Source quote",support:{verdict:"unsupported"}}];
  check("weak AI claim",queue(p)[0]?.category==="claims"&&queue(p)[0]?.level==="block");
  const audit=window.claimReviewState(p,"Finding.",p.claims);
  p.methods.analysis={reviews:[{key:audit.key,snapshot:audit.snapshot,reviewer:"A",status:"supported"}]};
  check("human review overrides AI",queue(p).length===0);
  p.methods.analysis.reviews.push({key:audit.key,snapshot:audit.snapshot,reviewer:"B",status:"unsupported"});
  check("human disagreement",queue(p)[0]?.detail.includes("Reviewer berbeda"));
  p.methods.analysis.reviews.push({key:audit.key,snapshot:audit.snapshot,reviewer:"B",status:"supported"});
  check("latest vote per reviewer",queue(p).length===0);
  p.claims[0].stale=true;
  check("stale claim blocks and stops coverage",queue(p).some(row=>row.category==="claims"&&row.level==="block")&&queue(p).some(row=>row.category==="synthesis"));
  delete p.claims[0].stale;
  p.cells=[{paper_id:"a",column:"Finding",quote:"Source quote",status:"found",value:"changed"}];
  check("old review snapshot is stale",queue(p)[0]?.detail.includes("Revisi bukti"));
  p.methods.analysis.reviews=[];p.claims.push({...p.claims[0]});
  check("one task per sentence",queue(p).filter(row=>row.category==="claims").length===1);
  p.draft="Edited sentence.";
  check("removed claims are not active work",queue(p).every(row=>row.category!=="claims"));
  p=state();p.papers=[paper("example"),paper("dup"),{...paper("excluded"),excluded:true}];
  p.papers[0].role="example";p.methods.duplicateRecords={dup:"other"};
  check("examples duplicates and manual exclusions",queue(p).length===0);
  p=state();p.papers=[paper("a")];p.official_decisions={a:{abstract:{status:"conflict",count:2}}};
  check("team conflict without leaking votes",queue(p,true)[0]?.level==="block"&&queue(p,true)[0]?.category==="screening");
  p.official_decisions.a.abstract={status:"pending",count:1};
  vote(p,"a","abstract","include","exclude");
  check("team ignores local ballots",queue(p,true)[0]?.level==="warn");
  p.official_decisions.a.abstract={vote:"include"};p.official_decisions.a.full={vote:"exclude"};
  check("team exclusion is settled",queue(p,true).length===0);
  p.papers[0].pages=["Source quote"];p.draft="Finding.";
  p.claims=[{text:"Finding.",paper_id:"a",page:1,quote:"Source quote"}];
  p.official_decisions.a.full={vote:"include"};vote(p,"a","full","exclude");
  check("official inclusion overrides local claim exclusion",window.claimReviewState(p,"Finding.",p.claims).issues.length===0);
  p.official_exclusions=["a"];
  check("official exclusions invalidate claim evidence",window.claimReviewState(p,"Finding.",p.claims).issues.length>0);
  p=state();p.methods.generation.kind="narrative";p.papers=[paper("a")];
  check("narrative does not require screening",queue(p).length===0);
  p.methods.agentic={retrieval:{a:{status:"retry"}}};
  check("requested narrative PDF failures remain actionable",queue(p)[0]?.category==="retrieval");
  delete p.methods.agentic;
  p.cells=[{paper_id:"a",quote:"Source quote",status:"found"}];
  check("narrative evidence without synthesis",queue(p)[0]?.category==="synthesis");
  const before=JSON.stringify(p);queue(p);
  check("dashboard does not mutate project",JSON.stringify(p)===before);
  check("large queue is complete",queue({...state(),papers:Array.from({length:55},(_,i)=>paper(String(i)))}).length===55);
  return failures;
}

(async () => {
  const base = process.argv[2];
  if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error("Expected local test URL");
  const browser = await chromium.launch({
    executablePath:process.env.LITREVA_TEST_BROWSER, headless:true
  });
  try {
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    const errors=[];
    page.on("pageerror", e=>errors.push(e.message));
    await page.goto(base);
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(checkReviewerQueue),[]);
    await page.getByRole("heading",{name:"Apa yang ingin kamu teliti?",exact:true}).waitFor();
    assert.deepEqual(await page.locator(".chat-shortcuts").evaluateAll(groups=>groups.map(group=>group.querySelectorAll("button").length)),[8,7,8]);
    await page.getByRole("button",{name:"Full paper dengan AI",exact:true}).click();
    await page.getByLabel("Jurnal tujuan (opsional)").waitFor();
    assert.equal(await page.locator('#generation-form [name="goal"]').inputValue(),"publish");
    await page.getByRole("button",{name:"Scoping review",exact:true}).click();
    assert.equal(await page.locator('#generation-form [name="kind"]').inputValue(),"scoping");
    await page.getByRole("button",{name:"Meta-analisis",exact:true}).click();
    assert.equal(await page.locator('#generation-form [name="kind"]').inputValue(),"meta");
    await page.getByRole("button",{name:"API Scopus",exact:true}).click();
    await page.getByLabel("API key Elsevier").fill("mock-scopus-key");
    await page.getByRole("button",{name:"Simpan API Scopus",exact:true}).click();
    await page.locator("dialog").waitFor({state:"hidden"});
    assert.equal((await (await page.request.get(base+"/api/projects")).json()).scopus,true);
    await page.getByRole("button",{name:"API Scopus",exact:true}).click();
    await page.getByRole("button",{name:"Hapus kredensial sesi",exact:true}).click();
    await page.locator("dialog").waitFor({state:"hidden"});
    assert.equal((await (await page.request.get(base+"/api/projects")).json()).scopus,false);
    await page.getByRole("button",{name:"Preferensi",exact:true}).click();
    await page.getByRole("button",{name:"Bandingkan temuan",exact:true}).click();
    assert.match(await page.locator("#research-prompt").inputValue(),/matriks bukti/);
    assert.equal(await page.locator('#generation-form [name="goal"]').inputValue(),"evidence");
    assert.equal(await page.getByRole("button",{name:"Bandingkan temuan",exact:true}).getAttribute("aria-pressed"),"true");
    await page.locator("#research-prompt").fill("");
    await page.getByRole("heading",{name:"Aplikasi riset",exact:true}).waitFor();
    assert.equal(await page.locator(".home-app").count(),22);
    await page.getByRole("searchbox",{name:"Cari aplikasi"}).fill("forest plot");
    assert.equal(await page.locator(".home-app:visible").count(),1);
    await page.getByRole("searchbox",{name:"Cari aplikasi"}).fill("tidak-ada-alat-uji");
    await page.getByText("Tidak ada aplikasi yang cocok.",{exact:true}).waitFor();
    await page.getByRole("searchbox",{name:"Cari aplikasi"}).fill("");
    const galleryToggle=page.locator("#home-app-toggle");
    await galleryToggle.press("Enter");
    assert.equal(await galleryToggle.getAttribute("aria-expanded"),"false");
    assert.equal(await page.locator(".home-app:visible").count(),0);
    assert.equal(await page.locator("#home-app-search").isVisible(),false);
    await page.reload();
    await page.getByRole("button",{name:"Tampilkan aplikasi riset",exact:true}).waitFor();
    assert.equal(await page.locator(".home-app:visible").count(),0);
    await galleryToggle.click();
    assert.equal(await galleryToggle.getAttribute("aria-expanded"),"true");
    assert.equal(await page.locator(".home-app:visible").count(),22);
    const homeLayout=await page.locator("#workspace").evaluate(root=>{
      const chat=root.querySelector(".research-chat");
      const projects=root.querySelector("h1");
      return {chatFirst:chat.getBoundingClientRect().top<projects.getBoundingClientRect().top,
        background:getComputedStyle(document.documentElement).backgroundColor};
    });
    assert.deepEqual(homeLayout,{chatFirst:true,background:"rgb(248, 250, 252)"});
    assert.match(await page.locator("html").evaluate(el=>getComputedStyle(el).fontFamily),/^Manrope/);
    assert((await page.evaluate(async()=>(await document.fonts.load('700 1rem Manrope')).length))>0);
    const logo=await page.locator(".brandmark").evaluate(img=>({loaded:img.complete&&img.naturalWidth>0,
      width:img.clientWidth,height:img.clientHeight}));
    assert.deepEqual(logo,{loaded:true,width:32,height:32});
    assert.equal(await page.locator(".chat-send").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(4, 122, 107)");
    await page.getByRole("button",{name:"Apa yang ingin kamu teliti?",exact:true}).press("Enter");
    assert.equal(await page.evaluate(()=>document.activeElement.id),"research-prompt");
    await page.emulateMedia({reducedMotion:"reduce"});
    assert.equal(await page.locator("#chat-title").evaluate(el=>getComputedStyle(el).animationName),"none");
    const titleTrack=page.locator(".chat-title-track");
    assert.deepEqual(await titleTrack.locator(".chat-title-word").allTextContents(),["teliti?","tulis?","publish?","kuasai?","teliti?"]);
    assert.equal(await titleTrack.locator('[data-word="tulis"]').evaluate(el=>getComputedStyle(el).textDecorationLine),"underline");
    assert.equal(await titleTrack.evaluate(el=>getComputedStyle(el).animationName),"none");
    assert.equal(await titleTrack.locator(".chat-title-word").first().evaluate(el=>getComputedStyle(el).animationName),"none");
    assert.equal(await page.locator(".chat-composer").evaluate(el=>getComputedStyle(el).animationName),"none");
    const composer=page.locator(".chat-composer");
    assert.equal(await composer.evaluate(el=>getComputedStyle(el,"::before").animationName),"none");
    assert.equal(await composer.evaluate(el=>getComputedStyle(el,"::before").opacity),"0.9");
    await page.emulateMedia({reducedMotion:"no-preference"});
    assert.deepEqual(await page.locator(".chat-title-part").evaluateAll(parts=>parts.map(part=>getComputedStyle(part).animationDelay)),["0s","0.07s","0.14s"]);
    assert.equal(await titleTrack.evaluate(el=>getComputedStyle(el).animationName),"chat-title-slide");
    assert.equal(await titleTrack.locator(".chat-title-word").first().evaluate(el=>getComputedStyle(el).animationName),"chat-title-sheen-active");
    assert.equal(await titleTrack.evaluate(el=>{
      const slide=el.getAnimations().find(animation=>animation.animationName==="chat-title-slide");
      slide.currentTime=2800;
      return Math.round(new DOMMatrix(getComputedStyle(el).transform).m42/el.getBoundingClientRect().height*100);
    }),-40);
    assert.equal(await page.locator(".chat-composer").evaluate(el=>getComputedStyle(el).animationName),"composer-settle");
    assert.equal(await composer.evaluate(el=>getComputedStyle(el,"::before").animationName),"prompt-glow");
    const meter=page.locator(".home-meter").first();
    await meter.scrollIntoViewIfNeeded();
    await page.locator(".home-meter.is-visible").first().waitFor();
    assert.equal(await meter.locator("span").evaluate(el=>getComputedStyle(el).animationName),"home-meter-fill");
    const metaShortcut=page.locator('.home-app[data-a="app:meta"]');
    await metaShortcut.hover();
    assert.equal(await metaShortcut.locator(".icon").evaluate(el=>getComputedStyle(el).animationName),"home-icon-rise");
    assert.equal(await page.getByRole("heading",{name:"Progres artikel"}).count(),0);
    assert.equal(await page.locator('nav [data-a="go:overview"]').count(),1);
    await page.screenshot({path:path.join(os.tmpdir(),"litreva-desktop.png")});
    await page.getByRole("button",{name:"Tampilan aplikasi"}).click();
    const prefs=page.locator("#appearance-form");
    await prefs.getByLabel("Tema",{exact:true}).selectOption("system");
    await page.emulateMedia({colorScheme:"dark"});
    assert.equal(await page.locator("html").evaluate(x=>getComputedStyle(x).backgroundColor),"rgb(20, 33, 30)");
    await prefs.getByLabel("Tema",{exact:true}).selectOption("dark");
    await prefs.getByLabel("Font",{exact:true}).selectOption("mono");
    await prefs.getByLabel("Ukuran teks").selectOption("larger");
    await prefs.getByLabel("Kepadatan").selectOption("compact");
    await prefs.getByLabel("Lebar area kerja").selectOption("wide");
    await prefs.getByRole("button",{name:"Selesai"}).click();
    await page.reload();
    assert.deepEqual(await page.locator("html").evaluate(x=>({...x.dataset})),
      {theme:"dark",font:"mono",size:"larger",density:"compact",width:"wide",accent:"auto"});
    assert.equal(await page.locator("html").evaluate(x=>getComputedStyle(x).fontSize),"20px");
    assert.equal(await page.locator("#workspace").evaluate(x=>getComputedStyle(x).maxWidth),"none");
    await page.getByRole("button",{name:"Buat grafik data",exact:true}).click();
    await page.locator("dialog").getByRole("button",{name:"Membaca systematic review",exact:true}).click();
    await page.getByRole("heading",{name:"Visualisasi data",exact:true}).waitFor();
    await page.locator('nav [data-a="go:maps"]').click();
    await page.locator(".lm .panel").first().waitFor();
    assert.equal(await page.locator(".lm .panel").first().evaluate(x=>getComputedStyle(x).backgroundColor),"rgb(30, 48, 42)");
    await page.screenshot({path:path.join(os.tmpdir(),"litreva-dark.png")});
    await page.setViewportSize({width:390,height:844});
    await page.locator("#menu").click();
    await page.locator('nav [data-a="go:home"]').click();
    await page.getByRole("button",{name:"Tampilan aplikasi"}).click();
    await prefs.getByLabel("Tema",{exact:true}).selectOption("sepia");
    assert.equal(await page.locator("html").evaluate(x=>getComputedStyle(x).backgroundColor),"rgb(245, 235, 218)");
    await prefs.getByLabel("Tema",{exact:true}).selectOption("lavender");
    await prefs.getByLabel("Font",{exact:true}).selectOption("poppins");
    assert((await page.evaluate(async()=>(await document.fonts.load('400 1rem Poppins')).length))>0);
    await prefs.getByLabel("Warna aksen",{exact:true}).selectOption("amber");
    assert.equal(await page.locator("html").getAttribute("data-accent"),"amber");
    await prefs.getByRole("button",{name:"Pulihkan bawaan"}).click();
    assert.equal(await prefs.getByLabel("Tema",{exact:true}).inputValue(),"light");
    await prefs.getByRole("button",{name:"Selesai"}).click();
    await page.setViewportSize({width:1440,height:960});
    await page.locator('nav [data-a="go:home"]').click();
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    assert.match(await page.locator("#switch").innerText(),/Membaca systematic review/);
    await page.locator('.home-app[data-a="app:overview"]').click();
    await page.getByRole("heading",{name:"Progres artikel"}).waitFor();
    await page.locator('nav [data-a="go:home"]').click();
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    await page.locator('nav [data-a="go:overview"]').waitFor();
    await page.getByRole("button",{name:"Pilih alat proyek",exact:true}).click();
    const relatedTools=page.locator('#tools-project-options [value="explore"]');
    await relatedTools.uncheck();
    await page.getByRole("button",{name:"Simpan pilihan",exact:true}).click();
    await page.locator("dialog").waitFor({state:"hidden"});
    assert.equal(await page.locator('nav [data-a="go:explore"]').count(),0);
    await page.getByRole("button",{name:"Cari di PubMed",exact:true}).click();
    assert.equal(await page.getByRole("button",{name:"Cari di PubMed",exact:true}).getAttribute("aria-pressed"),"true");
    assert.deepEqual(await page.locator('#chat-options [name="source"]:checked').evaluateAll(inputs=>inputs.map(input=>input.value)),["PubMed"]);
    await page.locator('#generation-form textarea').fill("Buat systematic review tentang pembelajaran bahasa");
    await page.getByRole("button",{name:"Rancangan riset",exact:true}).click();
    assert.equal(await page.locator('#generation-form [name=goal]').inputValue(),"plan");
    await page.locator("#generation-upload").setInputFiles({name:"seed.ris",mimeType:"text/plain",
      buffer:Buffer.from("TY  - JOUR\nTI  - Lampiran dari chat\nAU  - Nomi\nER  -\n")});
    let resumePlan;
    const allowPlan=new Promise(resolve=>{resumePlan=resolve});
    await page.route("**/api/generate/plan",async route=>{await allowPlan;await route.continue()},{times:1});
    await page.getByRole("button",{name:"Kirim prompt",exact:true}).click();
    try{
      await page.locator("#chat-planning").waitFor({state:"visible"});
      assert.equal(await composer.getAttribute("aria-busy"),"true");
      assert.equal(await composer.evaluate(el=>getComputedStyle(el,"::after").animationName),"prompt-orbit");
    }finally{resumePlan();}
    await page.locator("#generation-preview").getByText(/Systematic review/).waitFor();
    assert.deepEqual(await page.locator("#generation-preview > .generation-edit-field, #generation-preview > label").evaluateAll(labels=>labels.slice(0,3)
      .map(el=>getComputedStyle(el).animationDelay)),["0.045s","0.09s","0.135s"]);
    await page.locator("#chat-planning").waitFor({state:"hidden"});
    assert.equal(await composer.getAttribute("aria-busy"),null);
    await page.locator("#generation-transcript .chat-turn").getByText(/Buat systematic review/).waitFor();
    await page.locator("#generate-name").fill("Proyek satu prompt");
    await page.getByRole("button",{name:"Buat proyek dari rancangan",exact:true}).click();
    await page.getByRole("heading",{name:"Proyek dari prompt",exact:true}).waitFor();
    await page.locator('nav [data-a="go:library"]').click();
    await page.locator("#papers").getByText("Lampiran dari chat").waitFor();
    await page.locator('nav [data-a="go:home"]').click();
    await page.locator("article").filter({hasText:"Proyek satu prompt"}).getByText("2 / 5 milestone",{exact:false}).waitFor();
    await page.getByText("＋ Proyek baru").click();
    await page.locator("#name").fill("Uji alur riset");
    await page.locator("#question").fill("Bagaimana artikel menyajikan hasil review?");
    await page.getByText("Buat proyek",{exact:true}).click();
    await page.locator(".heading p").filter({hasText:"Uji alur riset"}).waitFor();
    await page.getByRole("heading",{name:"Overview"}).waitFor();
    await page.getByRole("heading",{name:"Progres artikel"}).waitFor();
    const portable=await browser.newPage();
    try {
      await portable.goto(base);
      await portable.getByRole("button",{name:"Metadata PROSPERO",exact:true}).click();
      await portable.locator("#research-prompt").fill("Systematic review tentang luaran kesehatan manusia");
      await portable.getByRole("button",{name:"Kirim prompt",exact:true}).click();
      await portable.getByRole("button",{name:"Buat proyek dari rancangan",exact:true}).click();
      await portable.getByRole("heading",{name:"Metadata PROSPERO"}).waitFor();
      await portable.locator("#framework-form select").selectOption("PECO");
      await portable.locator("#framework-form [name=population]").fill("Orang dewasa");
      await portable.locator("#framework-form [name=exposure]").fill("Paparan studi uji");
      await portable.getByRole("button",{name:"Simpan kerangka",exact:true}).click();
      await portable.getByText("Kerangka PECO tersimpan.",{exact:true}).waitFor();
      await portable.locator('#prospero-form [name=outcomes]').fill("Luaran uji per protokol");
      await portable.getByRole("button",{name:"Simpan metadata PROSPERO",exact:true}).click();
      await portable.locator("#prospero-completion").getByText("3 / 17 bidang terisi").waitFor();
      await portable.reload();
      const framework=portable.locator("#framework-form");
      assert.equal(await framework.locator("select").inputValue(),"PECO");
      assert.equal(await framework.locator("[name=exposure]").inputValue(),"Paparan studi uji");
      for(const label of ["Markdown","JSON"]){
        const download=portable.waitForEvent("download");
        await portable.getByRole("button",{name:"Ekspor "+label,exact:true}).click();
        const data=fs.readFileSync(await (await download).path(),"utf8");
        if(label==="Markdown"){
          assert.match(data,/## Kerangka PECO/);
          assert.match(data,/## Metadata PROSPERO/);
          assert.match(data,/Luaran uji per protokol/);
        }else{
          const {project}=JSON.parse(data);
          assert.equal(project.methods.framework.exposure,"Paparan studi uji");
          assert.equal(project.methods.prospero.outcomes,"Luaran uji per protokol");
        }
      }
    }finally{await portable.close();}
    assert.equal(await page.getByText("＋ Proyek baru").count(),0);
    const projectRoute=page.url();
    await page.goBack();
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    const activeCard=page.locator("article").filter({hasText:"Uji alur riset"});
    await activeCard.getByText("Proyek aktif",{exact:true}).waitFor();
    assert.match(await page.locator("#switch").innerText(),/Uji alur riset/);
    await page.goForward();
    await page.getByRole("heading",{name:"Overview"}).waitFor();
    assert.equal(page.url(),projectRoute);
    await page.reload();
    await page.getByRole("heading",{name:"Overview"}).waitFor();
    assert.match(await page.locator(".heading p").innerText(),/Uji alur riset/);
    await page.locator('nav [data-a="go:search"]').click();
    await page.getByText("Basis data ilmiah",{exact:true}).waitFor();
    assert.equal(await page.locator('#discovery-form input[name="source"]').count(),7);
    await page.getByRole("checkbox",{name:"Web of Science",exact:true}).waitFor();
    await page.getByRole("button",{name:"Buka Google Scholar",exact:true}).waitFor();
    let crossrefFailed=false;
    let requests=[];
    await page.route("**/api/search",async route=>{
      const data=route.request().postDataJSON();
      const [source]=data.sources;
      requests.push([source,data.page,data.query]);
      if(source==="Crossref"&&!crossrefFailed){
        crossrefFailed=true;
        return route.fulfill({json:{errors:{Crossref:"Kuota sementara"},counts:{},items:[],more:false}});
      }
      const title=source+" halaman "+data.page;
      return route.fulfill({json:{errors:{},counts:{[source]:source==="OpenAlex"&&data.page===0?20:1},
        items:[{id:source+data.page,title,origins:[source],citation_sources:{[source]:{count:data.page+2}}}],more:source==="OpenAlex"&&data.page===0}});
    });
    await page.getByText("Kueri khusus per basis data",{exact:true}).click();
    await page.locator('#discovery-form [name="query-1"]').fill("Strategi khusus OpenAlex");
    await page.getByRole("button",{name:"Cari artikel",exact:true}).click();
    await page.getByText("OpenAlex halaman 0",{exact:true}).waitFor();
    await page.reload();
    await page.getByText("OpenAlex halaman 0",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Ulangi sumber yang gagal",exact:true}).click();
    await page.getByText("Crossref halaman 0",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Muat berikutnya",exact:true}).click();
    await page.getByText("OpenAlex halaman 1",{exact:true}).waitFor();
    await page.getByLabel("Sumber metrik").selectOption("OpenAlex");
    assert.match(await page.locator("#discovery-metrics").innerText(),/5 sitasi/);
    await page.getByRole("checkbox",{name:"Pilih OpenAlex halaman 1",exact:true}).check();
    assert.match(await page.locator("#discovery-metrics").innerText(),/3 sitasi/);
    const searchCsv=page.waitForEvent("download");
    await page.getByRole("button",{name:"Ekspor CSV",exact:true}).click();
    assert.equal((await searchCsv).suggestedFilename(),"hasil-pencarian.csv");
    assert.equal(requests.filter(([source])=>source==="Crossref").length,2);
    assert.deepEqual(requests.filter(([source])=>source==="OpenAlex").map(([,page,query])=>[page,query]),
      [[0,"Strategi khusus OpenAlex"],[1,"Strategi khusus OpenAlex"]]);
    await page.unroute("**/api/search");
    await page.locator('nav [data-a="go:library"]').click();
    await page.getByText("Impor referensi",{exact:true}).click();
    const ris = "TY  - JOUR\nTI  - Uji waktu pengukuran\nAU  - Reviewer, A\nPY  - 2024\nAB  - Participants reported improved writing outcomes four weeks after feedback. This qualitative study examined student experiences.\nER  -\n";
    await page.locator("#files").setInputFiles({name:"pilot.ris",mimeType:"text/plain",buffer:Buffer.from(ris)});
    await page.getByText("Impor ke pustaka",{exact:true}).click();
    await page.locator("#papers").getByText("Uji waktu pengukuran").waitFor();
    await page.locator("#libscope").selectOption("full");
    await page.locator("#filter").fill("Participants reported improved writing outcomes");
    await page.locator("#papers").getByText("Uji waktu pengukuran").waitFor();
    await page.getByLabel("Nama filter").fill("Bukti tulisan");
    await page.getByRole("button",{name:"Simpan filter",exact:true}).click();
    await page.locator("#libsaved").getByText("Bukti tulisan").waitFor({state:"attached"});
    await page.reload();
    await page.locator("#libsaved").selectOption({label:"Bukti tulisan"});
    assert.equal(await page.locator("#libscope").inputValue(),"full");
    await page.locator("#papers").getByText("Uji waktu pengukuran").waitFor();
    await page.route("**/api/library/preview",route=>{
      assert.equal(route.request().postDataJSON().provider,"Zotero");
      return route.fulfill({json:{items:[{id:"account-paper",title:"Artikel dari akun Zotero",source:"Zotero",pages:[]}],next:""}});
    });
    await page.getByRole("button",{name:"Impor Zotero atau Mendeley"}).click();
    await page.getByLabel("ID pengguna Zotero").fill("123");
    await page.getByLabel("Kunci baca Zotero").fill("test-token");
    await page.getByRole("button",{name:"Tinjau referensi"}).click();
    await page.getByText("Artikel dari akun Zotero",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Tutup",exact:true}).click();
    const csl=page.waitForEvent("download");
    await page.getByRole("button",{name:"Ekspor CSL-JSON"}).click();
    assert((await csl).suggestedFilename().endsWith(".json"));
    await page.getByRole("button",{name:"Periksa duplikat"}).click();
    await page.getByText("Belum ada kandidat duplikat.").waitFor();
    await page.getByRole("button",{name:"Tutup",exact:true}).click();
    await page.locator('nav [data-a="go:ask"]').click();
    await page.locator("#ask-papers textarea").fill("What writing outcomes were reported?");
    await page.locator("#ask-papers [name=paper]").check();
    await page.getByRole("button",{name:"Cari jawaban"}).click();
    await page.locator("#ask-output blockquote").waitFor();
    await page.reload();
    await page.locator("#ask-output").getByRole("heading",{name:"What writing outcomes were reported?"}).waitFor();
    await page.locator('nav [data-a="go:metrics"]').click();
    await page.getByRole("heading",{name:"Metrik sitasi"}).waitFor();
    await page.locator('nav [data-a="go:explore"]').click();
    await page.getByRole("heading",{name:"Jelajah sitasi"}).waitFor();
    await page.locator('nav [data-a="go:matrix"]').click();
    await page.getByRole("button",{name:"Tambah kolom",exact:true}).click();
    await page.getByLabel("Pertanyaan atau nama kolom").fill("Ukuran sampel");
    await page.getByLabel("Jenis jawaban").selectOption("number");
    await page.getByLabel("Instruksi ekstraksi").fill("Ambil jumlah peserta saat awal.");
    await page.getByRole("button",{name:"Tambahkan",exact:true}).click();
    await page.getByRole("columnheader",{name:/Ukuran sampel/}).getByText("Angka",{exact:true}).waitFor();
    await page.getByLabel("Filter artikel").fill("tidak-ada-artikel");
    await page.locator("#matrix-count").getByText("0 / 1 artikel").waitFor();
    await page.getByLabel("Filter artikel").fill("");
    await page.getByText("Ekstrak temuan",{exact:true}).click();
    await page.getByText("Jalankan",{exact:true}).click();
    await page.locator("dialog").waitFor({state:"hidden"});
    const cell=page.locator("tbody td button").first();
    await cell.click();
    await page.locator("#quote").fill("Participants reported improved writing outcomes four weeks after feedback.");
    await page.locator("#value").fill("Luaran tulisan membaik pada empat minggu.");
    await page.getByText("Simpan koreksi").click();
    await page.locator("dialog").waitFor({state:"hidden"});
    await page.locator('nav [data-a="go:draft"]').click();
    await page.getByText("Usulkan draf").click();
    await page.getByText("Jalankan",{exact:true}).click();
    await page.getByText("Gunakan draf ini").click();
    await page.locator("dialog").waitFor({state:"hidden"});
    assert((await page.locator("#draft").inputValue()).includes("Uji waktu pengukuran"));
    const dl=page.waitForEvent("download");await page.getByRole("button",{name:"Ekspor Word",exact:true}).click();
    assert((await dl).suggestedFilename().endsWith(".docx"));
    await page.getByRole("button",{name:"Ekspor Word dengan gaya sitasi",exact:true}).click();
    const styledWord=page.waitForEvent("download");
    await page.getByRole("button",{name:"Vancouver (bernomor)",exact:true}).click();
    assert((await styledWord).suggestedFilename().endsWith(".docx"));
    await page.getByRole("button",{name:"Ekspor lain",exact:true}).click();
    for(const [label,suffix] of [["PowerPoint",".pptx"],["Manuskrip LaTeX",".tex"],["Poster LaTeX"," - poster.tex"]]){
      const download=page.waitForEvent("download");
      await page.getByRole("button",{name:label,exact:true}).click();
      assert((await download).suggestedFilename().endsWith(suffix));
    }
    await page.getByRole("button",{name:"Tutup",exact:true}).click();
    await page.locator('nav [data-a="go:chart"]').click();
    await page.locator('#data-chart-form [name="title"]').fill("Skor pembelajaran");
    await page.locator('#data-chart-form [name="text"]').fill("Kelompok,Skor\nA,12\nB,-2");
    await page.getByRole("button",{name:"Buat grafik",exact:true}).click();
    await page.locator("#data-chart-output svg").waitFor();
    for(const route of ["screening","appraisal","maps","similarity","ai","journal"]){
      await page.locator('nav [data-a="go:'+route+'"]').click();
      assert((await page.locator("#workspace").innerText()).length>70);
    }
    await page.locator('nav [data-a="go:screening"]').click();
    await page.getByLabel("Cari studi").fill("tidak-ada-artikel");
    await page.getByText("Belum ada artikel untuk tahap ini.").waitFor();
    await page.locator('nav [data-a="go:maps"]').click();
    await page.getByText("Impor map dan network VOSviewer",{exact:true}).click();
    await page.getByLabel("Map TSV",{exact:true}).setInputFiles({name:"map.txt",mimeType:"text/plain",
      buffer:Buffer.from("id\tlabel\tcluster\tweight<Documents>\n1\tA\t1\t3\n2\tB\t1\t2\n")});
    await page.getByLabel("Network TSV",{exact:true}).setInputFiles({name:"network.txt",mimeType:"text/plain",
      buffer:Buffer.from("1\t2\t1.5\n")});
    await page.getByRole("button",{name:"Impor jaringan",exact:true}).click();
    await page.getByText(/2 simpul · 1 hubungan/).waitFor();
    await page.getByLabel("Tampilan peta").selectOption("density");
    assert(await page.locator("#lm-graph svg rect").count()>20);
    const vosDownload=page.waitForEvent("download");
    await page.getByRole("button",{name:"Ekspor network VOSviewer",exact:true}).click();
    const vos=await vosDownload;
    assert.match(fs.readFileSync(await vos.path(),"utf8"),/^1\t2\t1\.5/m);
    await page.locator('nav [data-a="go:similarity"]').click();
    await page.getByLabel("Naskah yang diperiksa").fill("Participants reported improved writing outcomes four weeks after feedback.");
    await page.getByRole("button",{name:"Periksa kemiripan",exact:true}).click();
    await page.getByRole("button",{name:"Ekspor PDF",exact:true}).waitFor();
    await page.evaluate(()=>{
      const append=document.body.append.bind(document.body);
      document.body.append=(...nodes)=>{
        if(nodes[0]?.title==="Laporan PDF Litreva"){
          window.reportHtml=nodes[0].srcdoc;
          return;
        }
        append(...nodes);
      };
    });
    await page.getByRole("button",{name:"Ekspor PDF",exact:true}).click();
    const report=await browser.newPage();
    await report.setContent(await page.evaluate(()=>window.reportHtml));
    await report.getByRole("heading",{name:"Laporan Tes Plagiasi"}).waitFor();
    assert.match(await report.locator("mark").first().innerText(),/Participants reported/);
    assert.equal((await report.pdf()).subarray(0,5).toString(),"%PDF-");
    await report.close();
    await page.locator('nav [data-a="go:prisma"]').click();
    const prismaDownload=page.waitForEvent("download");
    await page.locator("#prisma-svg").click();
    assert.equal((await prismaDownload).suggestedFilename(),"litreva-prisma.svg");
    await page.locator('nav [data-a="go:meta"]').click();
    await page.locator("#meta-form [name=outcome]").fill("Ukuran efek studi");
    await page.locator("#meta-form [name=rows]").fill("Studi A; 0.2; 0.1; A\nStudi B; 0.4; 0.1; B");
    await page.getByRole("button",{name:"Hitung meta-analisis"}).click();
    await page.getByRole("heading",{name:"Funnel plot",exact:true}).waitFor();
    assert.equal(await page.locator("#meta-result svg").count(),6);
    await page.locator('nav [data-a="go:aiappraisal"]').click();
    assert.equal(await page.locator('#appraisal-ai select[name=paper]').getAttribute("multiple"),"");
    assert.equal(await page.locator('#appraisal-ai select[name=framework] option').count(),5);
    await page.locator('nav [data-a="go:journal"]').click();
    await page.reload();
    await page.locator("#crumb").filter({hasText:"Jurnal tujuan"}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.locator("#menu").click();
    await page.locator('nav [data-a="go:home"]').click();
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,"#home");
    await page.reload();
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    await activeCard.getByText("Proyek aktif",{exact:true}).waitFor();
    await page.locator("#menu").click();
    await page.locator('nav [data-a="go:overview"]').click();
    await page.getByRole("heading",{name:"Overview",exact:true}).waitFor();
    assert.match(await page.locator(".heading p").innerText(),/Uji alur riset/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(os.tmpdir(),"litreva-mobile.png")});
    const originalId=new URL(page.url()).hash.split("/")[1];
    await page.setViewportSize({width:1440,height:960});
    await page.locator('nav [data-a="go:home"]').click();
    await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    const originalCard=page.locator("article").filter({has:page.locator('[data-a="open:'+originalId+'"]')});
    await originalCard.getByRole("button",{name:"Kelola",exact:true}).click();
    const backups=[];
    for(const [label,format] of [["Ekspor JSON","json"],["Ekspor Markdown","md"]]){
      const waiting=page.waitForEvent("download");
      await page.getByRole("button",{name:label,exact:true}).click();
      const result=await waiting;
      assert(result.suggestedFilename().endsWith("."+format));
      backups.push({name:"test."+format,mimeType:"application/octet-stream",buffer:fs.readFileSync(await result.path())});
    }
    assert.match(backups[1].buffer.toString(),/# Uji alur riset/);
    await page.getByRole("button",{name:"Hapus proyek",exact:true}).click();
    await page.getByRole("button",{name:"Pindahkan ke sampah",exact:true}).click();
    await originalCard.waitFor({state:"detached"});
    assert.equal((await page.request.get(base+"/api/project/"+originalId)).status(),404);
    await page.getByRole("button",{name:"Sampah Proyek",exact:true}).click();
    await page.getByRole("button",{name:"Pulihkan",exact:true}).click();
    await originalCard.waitFor();
    await page.getByText("Sampah Proyek kosong.",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Tutup",exact:true}).click();
    const copyIds=new Set();
    for(const file of backups){
      await page.getByRole("button",{name:"Impor proyek",exact:true}).click();
      await page.locator("#project-file").setInputFiles(file);
      await page.getByRole("button",{name:"Impor dan buka proyek",exact:true}).click();
      await page.getByRole("heading",{name:"Overview",exact:true}).waitFor();
      const copyId=new URL(page.url()).hash.split("/")[1];
      const copy=await (await page.request.get(base+"/api/project/"+copyId)).json();
      assert.notEqual(copyId,originalId);
      assert(copy.draft.includes("Uji waktu pengukuran"));
      assert(copy.papers.some(paper=>paper.title==="Uji waktu pengukuran"));
      copyIds.add(copyId);
      await page.locator('nav [data-a="go:home"]').click();
      await page.getByRole("heading",{name:"Home",exact:true}).waitFor();
    }
    assert.equal(copyIds.size,2);
    const profilePage=await browser.newPage({viewport:{width:692,height:754}});
    try{
      await profilePage.route("**/api/team/status",route=>route.fulfill({json:{enabled:true,user:{name:"Peneliti uji"}}}));
      await profilePage.route("**/api/orcid/status",route=>route.fulfill({json:{configured:false,profile:{
        name:"Peneliti uji",orcid:"0009-0002-6792-3718",emails:["private@example.test"],
        keywords:["Pendidikan klinis"],works:[{title:"Studi pendidikan terdahulu",year:"2025",doi:"10.1234/test"}]
      }}}));
      await profilePage.goto(base+"/#profile");
      await profilePage.getByRole("heading",{name:"Profil Peneliti",exact:true}).waitFor();
      await profilePage.getByLabel(/Studi pendidikan terdahulu/).check();
      await profilePage.getByRole("button",{name:"Siapkan prompt artikel"}).click();
      await profilePage.locator("#research-prompt").waitFor();
      const prompt=await profilePage.locator("#research-prompt").inputValue();
      assert.match(prompt,/Pendidikan klinis/);
      assert.match(prompt,/Studi pendidikan terdahulu.*10\.1234\/test/);
      assert(!prompt.includes("private@example.test"));
      assert.equal(new URL(profilePage.url()).hash,"#home");
    }finally{await profilePage.close();}
    const aiPage=await browser.newPage();
    try{
      const created=await (await aiPage.request.post(base+"/api/new",{data:{name:"Batch AI uji"}})).json();
      const papers=["paper-a","paper-b"].map((id,i)=>({id,title:"Studi batch "+(i+1),role:"evidence",
        pages:["There were 38 participants in the trial. The effect was 0.38 and the standard error was 0.12."],abstract:"Participants were followed."}));
      const imported=await aiPage.request.post(base+"/api/import",{data:{id:created.id,rev:created.rev,papers}});
      assert.equal(imported.status(),200);
      await aiPage.route("**/api/projects",async route=>{
        const response=await route.fetch();
        await route.fulfill({response,json:{...(await response.json()),ai:true,provider:"model-uji"}});
      });
      await aiPage.route("**/api/appraisal",async route=>{
        const id=route.request().postDataJSON().paper_id;
        assert(papers.some(paper=>paper.id===id));
        await route.fulfill({json:{model:"model-uji",pages_examined:1,pages_total:1,items:[
          {domain:"Randomisasi",verdict:"inconclusive",reason:"Rincian pengacakan belum tersedia.",page:1,quote:papers[0].pages[0]}
        ]}});
      });
      await aiPage.route("**/api/screening-ai",async route=>{
        const task=route.request().postDataJSON();
        const paper=papers.find(item=>item.id===task.paper_id);
        await route.fulfill({json:{paper_id:paper.id,title:paper.title,stage:task.stage,items:[
          {criterion:task.criteria[0],verdict:"meets",reason:"Ada peserta yang diikuti.",page:null,quote:paper.abstract}
        ]}});
      });
      await aiPage.goto(base+"/#project/"+created.id+"/screening");
      await aiPage.getByRole("button",{name:"Asisten screening AI",exact:true}).click();
      await aiPage.getByLabel("Kriteria inklusi",{exact:true}).fill("Peserta diikuti.");
      await aiPage.locator("#screening-ai [name=paper]").first().check();
      await aiPage.locator("#screening-ai [name=consent]").check();
      await aiPage.getByRole("button",{name:"Jalankan screening AI",exact:true}).click();
      await aiPage.getByText("Usulan tersimpan.",{exact:false}).waitFor();
      const screened=await (await aiPage.request.get(base+"/api/project/"+created.id)).json();
      assert.equal(screened.methods.screeningAi.results[0].items[0].verdict,"meets");
      assert.deepEqual(screened.methods.screen,{});
      await aiPage.getByRole("button",{name:"Tutup",exact:true}).click();
      await aiPage.goto(base+"/#project/"+created.id+"/aiappraisal");
      await aiPage.locator('#appraisal-ai select[name=paper]').selectOption(papers.map(paper=>paper.id));
      await aiPage.locator('#appraisal-ai [name=outcome]').fill("Luaran uji");
      await aiPage.locator('#appraisal-ai [name=consent]').check();
      await aiPage.getByRole("button",{name:"Usulkan penilaian",exact:true}).click();
      const reviews=aiPage.locator("#appraisal-ai-output form");
      await reviews.nth(1).waitFor();
      for(let i=0;i<2;i++){
        await reviews.first().getByLabel("Versi instrumen yang kamu pakai").fill("Versi uji");
        await reviews.first().getByRole("button",{name:"Sahkan penilaian",exact:true}).click();
        await aiPage.locator("#appraisal-ai-history summary").filter({hasText:"Studi batch "+(i+1)}).waitFor();
      }
      const saved=await (await aiPage.request.get(base+"/api/project/"+created.id)).json();
      assert.deepEqual(saved.methods.aiAppraisal.map(record=>record.paper_id),papers.map(paper=>paper.id));
      const columns=["Efek","Standard error"];
      const cells=papers.flatMap(paper=>columns.map((column,i)=>({paper_id:paper.id,column,
        value:["0.38","0.12"][i],quote:paper.pages[0],page:1,status:"found"})));
      const matrixSave=await aiPage.request.post(base+"/api/save",{data:{id:saved.id,rev:saved.rev,project:{columns,cells}}});
      assert.equal(matrixSave.status(),200);
      await aiPage.goto(base+"/#project/"+created.id+"/meta");
      await aiPage.reload();
      await aiPage.getByText("Isi dari Matriks Bukti",{exact:true}).click();
      await aiPage.getByLabel("Kolom efek").selectOption("Efek");
      await aiPage.getByLabel("Kolom standard error").selectOption("Standard error");
      await aiPage.getByRole("button",{name:"Ambil angka dari matriks"}).click();
      await aiPage.getByLabel("Luaran",{exact:true}).fill("Luaran meta");
      await aiPage.getByRole("button",{name:"Hitung meta-analisis"}).click();
      await aiPage.getByRole("heading",{name:"Jejak data matriks"}).waitFor();
      const meta=await (await aiPage.request.get(base+"/api/project/"+created.id)).json();
      assert.equal(meta.methods.meta.provenance[0].effect.column,"Efek");
      assert.equal(meta.methods.meta.provenance[1].se.value,"0.12");
      const image="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfkAAAAASUVORK5CYII=";
      const visual=await aiPage.request.post(base+"/api/visual-accept",{data:{
        id:meta.id,rev:meta.rev,paper_id:papers[0].id,column:"Efek",page:1,
        file:image,verified:true,value:"0.4",transcript:"Figure 1 · 0.4"
      }});
      assert.equal(visual.status(),200,await visual.text());
      const evidence=await visual.json();
      const cell=evidence.cells.find(row=>row.paper_id===papers[0].id&&row.column==="Efek");
      assert.equal(evidence.methods.visualEvidence[cell.visual_id].transcript,"Figure 1 · 0.4");

      const clip=new URLSearchParams({title:"Artikel dari klip",doi:"10.1234/clip",year:"2024",
        url:"https://doi.org/10.1234/clip"});
      await aiPage.goto(base+"/#clip?"+clip);
      await aiPage.locator("#clip-article select[name=project]").selectOption(created.id);
      await aiPage.getByRole("button",{name:"Simpan referensi",exact:true}).click();
      await aiPage.getByText("Artikel dari klip",{exact:true}).first().waitFor();
      const clipped=await (await aiPage.request.get(base+"/api/project/"+created.id)).json();
      assert.equal(clipped.papers.find(paper=>paper.doi==="10.1234/clip").source,"Klip browser");
    }finally{await aiPage.close();}
    const dashboardPage=await browser.newPage({viewport:{width:1440,height:960}});
    try{
      dashboardPage.on("pageerror",e=>errors.push(e.message));
      const created=await (await dashboardPage.request.post(base+"/api/new",{data:{name:"Dashboard fixture"}})).json();
      const papers=Array.from({length:25},(_,i)=>({id:"review-"+i,title:"Study "+i,abstract:"Source quote",pages:[]}));
      papers[1].title="<img src=x onerror=alert(1)> Literal title";
      const screen={};
      const vote=(id,stage,a,b=a)=>screen[JSON.stringify([id,stage])]={votes:{A:{vote:a},B:{vote:b}}};
      vote(papers[0].id,"abstract","include","exclude");
      vote(papers[2].id,"abstract","include");vote(papers[3].id,"abstract","include");
      const saved=await dashboardPage.request.post(base+"/api/save",{data:{id:created.id,rev:created.rev,project:{papers,
        methods:{generation:{kind:"systematic"},screen,agentic:{retrieval:{
          [papers[2].id]:{status:"blocked_by_source"},[papers[3].id]:{status:"needs_access"}}}}}}});
      assert.equal(saved.status(),200);
      const overview=base+"/#project/"+created.id+"/overview";
      await dashboardPage.goto(overview);
      const dashboard=dashboardPage.getByRole("region",{name:"Dashboard keputusan reviewer"});
      await dashboard.getByText("20 dari 25 pekerjaan ditampilkan",{exact:true}).waitFor();
      assert.equal(await dashboard.locator("img").count(),0);
      await dashboard.getByRole("button",{name:"Tampilkan 20 berikutnya"}).click();
      await dashboard.getByText("25 dari 25 pekerjaan ditampilkan",{exact:true}).waitFor();
      const download=dashboardPage.waitForEvent("download");
      await dashboard.getByRole("button",{name:"Unduh antrean JSON"}).click();
      const report=JSON.parse(fs.readFileSync(await (await download).path(),"utf8"));
      assert.equal(report.tasks.length,25);
      assert.equal(report.project.id,created.id);
      await dashboard.getByRole("button",{name:"1 Gagal ambil PDF",exact:true}).click();
      await dashboard.getByText("1 dari 1 pekerjaan ditampilkan",{exact:true}).waitFor();
      await dashboard.getByLabel("Cari pekerjaan").fill("no-match");
      await dashboard.getByText("Tidak ada pekerjaan yang cocok. Ubah atau hapus filter.",{exact:true}).waitFor();
      assert.equal(await dashboard.getByRole("button",{name:"Unduh antrean JSON"}).isDisabled(),true);
      await dashboard.getByRole("button",{name:"Hapus filter"}).click();
      await dashboard.getByLabel("Prioritas",{exact:true}).selectOption("block");
      await dashboard.getByText("2 dari 2 pekerjaan ditampilkan",{exact:true}).waitFor();
      await dashboard.getByRole("button",{name:"Detail referensi"}).first().click();
      await dashboardPage.getByRole("dialog").waitFor();
      await dashboardPage.getByRole("button",{name:"Tutup",exact:true}).click();
      await dashboard.getByRole("button",{name:"Buka Seleksi"}).click();
      await dashboardPage.getByRole("heading",{name:"Keputusan per artikel",exact:true}).waitFor();
      await dashboardPage.goto(overview);
      await dashboardPage.setViewportSize({width:390,height:844});
      await dashboard.getByRole("heading",{name:"Dashboard keputusan reviewer"}).waitFor();
      assert(await dashboardPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
      const current=await (await dashboardPage.request.get(base+"/api/project/"+created.id)).json();
      const cleared=await dashboardPage.request.post(base+"/api/save",{data:{id:created.id,rev:current.rev,project:{papers:[],methods:{}}}});
      assert.equal(cleared.status(),200);
      await dashboardPage.reload();
      await dashboard.getByText("Tambahkan referensi sumber bukti untuk mulai meninjau.",{exact:true}).waitFor();
    }finally{await dashboardPage.close();}
    assert.deepEqual(errors,[]);
    console.log("PASS appearance, desktop + mobile, project, import, extract, edit evidence, draft, Word download, six review modules, persistence.");
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
