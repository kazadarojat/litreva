const generationTypes={auto:"Ikuti prompt",narrative:"Review naratif",systematic:"Systematic review",scoping:"Scoping review",meta:"Meta-analisis",empirical:"Artikel empiris"};
const generationGoals={plan:"Rancangan proyek",evidence:"Rancangan dan pustaka bukti",paper:"Draf full paper",publish:"Full paper dengan AI untuk pengajuan jurnal",prospero:"Paket metadata PROSPERO"};
const projectSteps=["Pertanyaan","Pustaka","Ekstraksi","Sintesis","Manuskrip"];
const chatExamples=[
  {label:"Bandingkan temuan",kind:"narrative",goal:"evidence",prompt:"Cari studi tentang umpan balik AI pada penulisan mahasiswa. Bandingkan metode, sampel, dan hasilnya dalam matriks bukti."},
  {label:"Rancang review sistematis",kind:"systematic",goal:"plan",prompt:"Susun rancangan systematic review tentang pembelajaran berbasis proyek di sekolah menengah, termasuk pertanyaan riset dan kriteria seleksi."},
  {label:"Susun draf artikel",kind:"narrative",goal:"paper",prompt:"Susun draf review naratif tentang hubungan antara kualitas tidur dan konsentrasi mahasiswa. Bahas perbedaan temuan dan keterbatasan bukti."}
];

function projectProgress(progress) {
  const steps=progress?.steps||[];
  const complete=steps.filter(Boolean).length;
  return '<div class="home-progress"><span class="thin">'+complete+' / '+projectSteps.length+' milestone'
    +(progress?' · '+progress.with_evidence+' / '+progress.sources+' artikel dengan bukti':'')+'</span>'
    +'<progress class="sr-only" value="'+complete+'" max="'+projectSteps.length+'" aria-label="Milestone selesai"></progress>'
    +'<div class="home-meter" aria-hidden="true"><span style="width:'+(complete/projectSteps.length*100)+'%"></span></div>'
    +'<ul>'+projectSteps.map((label,i)=>'<li class="tag '+(steps[i]?"step-done":"")+'">'+(steps[i]?"✓ ":"")+label
      +'<span class="sr-only">'+(steps[i]?" selesai":" belum selesai")+'</span></li>').join("")+'</ul></div>';
}
function generationOptions(options, selected) {
  return Object.entries(options).map(([key,label])=>'<option value="'+key+'" '+(key===selected?"selected":"")+'>'+esc(label)+'</option>').join("");
}
function chatApp(key,label) {
  return '<button type="button" class="btn" data-a="app:'+key+'">'+icon(key)+esc(label)+'</button>';
}
function generationComposer() {
  return '<section class="research-chat" aria-labelledby="chat-title"><div class="chat-intro">'
    +'<h2 id="chat-title"><button id="chat-title-focus" type="button" aria-label="Apa yang ingin kamu teliti?">'
    +'<span class="chat-title-part">Apa yang</span> <span class="chat-title-part">ingin kamu</span> '
    +'<span class="chat-title-part chat-title-emphasis" aria-hidden="true"><span class="chat-title-window"><span class="chat-title-track">'
    +["teliti","tulis","publish","kuasai","teliti"].map(word=>'<span class="chat-title-word" data-word="'+word+'">'+word+'?</span>').join("")
    +'</span></span></span></button></h2>'
    +'<p>Mulai dari pertanyaanmu, atau pilih contoh untuk mengisi prompt.</p>'
    +'<div class="chat-examples" role="group" aria-label="Contoh tugas riset">'+chatExamples.map((example,i)=>
      '<button type="button" class="btn" data-chat-example="'+i+'" title="'+esc(example.prompt)+'">'+esc(example.label)+'</button>').join("")+'</div></div>'
    +'<div id="generation-transcript" aria-label="Percakapan perencanaan"></div>'
    +'<form id="generation-form" class="chat-composer"><label class="sr-only" for="research-prompt">Prompt riset</label>'
    +'<textarea id="research-prompt" name="prompt" required minlength="5" maxlength="4000" placeholder="Contoh: Buat tinjauan literatur tentang umpan balik AI pada tulisan mahasiswa."></textarea>'
    +'<div id="generation-files" class="chat-files" aria-live="polite"></div>'
    +'<div class="chat-controls"><input type="file" id="generation-upload" class="sr-only" aria-label="Lampirkan referensi" multiple accept=".pdf,.ris,.bib,.bibtex">'
    +'<label for="generation-upload" class="btn chat-attach">＋ Lampirkan</label>'
    +'<button type="button" class="btn" id="toggle-chat-options" aria-expanded="false" aria-controls="chat-options">Preferensi</button>'
    +'<span class="chat-mode muted thin">'+(catalog.ai?"Model opsional":"Mode lokal")+'</span>'
    +'<button class="primary chat-send" type="submit">Kirim prompt</button></div>'
    +'<p id="chat-planning" role="status" hidden>Menyiapkan rancangan riset…</p>'
    +'<div id="chat-options" class="stack" hidden><div class="grid"><label>Target<select name="goal">'+generationOptions(generationGoals,"paper")+'</select></label>'
    +'<label>Jenis artikel<select name="kind">'+generationOptions(generationTypes,"auto")+'</select></label>'
    +'<label>Bahasa<select name="language">'+generationOptions({Indonesia:"Indonesia",English:"English"},"Indonesia")+'</select></label></div>'
    +'<label id="generation-journal" hidden>Jurnal tujuan (opsional)<input name="journal" maxlength="180"></label>'
    +'<p id="generation-provider-hint" class="muted" hidden><button type="button" class="link" data-a="provider">Pengaturan penyedia AI</button></p>'
    +'<fieldset><legend>Basis data</legend><div class="chat-sources">'+sourceOptions.map(source=>'<label class="checkline"><input type="checkbox" name="source" value="'+esc(source)+'" '+(["Crossref","OpenAlex"].includes(source)?"checked":"")+'> '+esc(source)+'</label>').join("")+'</div></fieldset>'
    +'<label class="checkline" id="generation-consent" '+(catalog.ai?"":"hidden")+'><input type="checkbox" name="ai" '+(catalog.ai?"":"disabled")+'><span>Izinkan pengiriman prompt, kueri, dan kutipan ke <span id="generation-ai-host">'+esc(catalog.provider)+'</span></span></label>'
    +'</div></form><div class="chat-starters" aria-label="Pintasan riset">'
    +'<section><h3>Mulai dari tujuan</h3><div class="chat-shortcuts">'
    +'<button class="btn" type="button" data-chat-template="narrative">'+icon("library")+'Review literatur</button>'
    +'<button class="btn" type="button" data-chat-template="systematic">'+icon("screening")+'Systematic review</button>'
    +'<button class="btn" type="button" data-chat-template="scoping">'+icon("library")+'Scoping review</button>'
    +'<button class="btn" type="button" data-chat-template="meta">'+icon("meta")+'Meta-analisis</button>'
    +'<button class="btn" type="button" data-chat-template="empirical">'+icon("draft")+'Rancang studi empiris</button>'
    +chatApp("ask","Tanya artikel PDF")+chatApp("search","Telusuri literatur")+chatApp("screening","Seleksi studi")+'</div></section>'
    +'<section><h3>Pilih sumber</h3><div class="chat-shortcuts">'
    +'<button class="btn" type="button" id="chat-attach-shortcut">'+icon("draft")+'PDF atau pustaka sendiri</button>'
    +["PubMed","OpenAlex","Crossref","Semantic Scholar","Europe PMC","Scopus"].map(source=>
      '<button class="btn" type="button" data-chat-source="'+esc(source)+'">'+icon("search")+'Cari di '+esc(source)+'</button>').join("")
    +'</div></section>'
    +'<section><h3>Siapkan keluaran</h3><div class="chat-shortcuts">'
    +'<button class="btn" type="button" data-chat-goal="paper">'+icon("draft")+'Draf manuskrip</button>'
    +'<button class="btn" type="button" data-chat-goal="publish">'+icon("draft")+'Full paper dengan AI</button>'
    +'<button class="btn" type="button" data-chat-goal="prospero">'+icon("appraisal")+'Metadata PROSPERO</button>'
    +'<button class="btn" type="button" data-chat-goal="evidence">'+icon("matrix")+'Pustaka bukti</button>'
    +'<button class="btn" type="button" data-chat-goal="plan">'+icon("appraisal")+'Rancangan riset</button>'
    +chatApp("prisma","Buat diagram PRISMA")+chatApp("meta","Hitung meta-analisis")+chatApp("chart","Buat grafik data")+'</div></section></div>'
    +'</section>';
}

function bindGenerationComposer() {
  const form=$("#generation-form"), prompt=form.elements.prompt, files=$("#generation-upload");
  const toggle=$("#toggle-chat-options"), options=$("#chat-options"), transcript=$("#generation-transcript");
  const planning=$("#chat-planning");
  const shortcuts=[...root.querySelectorAll(".chat-shortcuts [data-chat-template], .chat-shortcuts [data-chat-goal], .chat-shortcuts [data-chat-source]")];
  const examples=[...root.querySelectorAll("[data-chat-example]")];
  const templates={narrative:"Buat review naratif tentang ",systematic:"Rancang systematic review untuk pertanyaan: ",
    scoping:"Rancang scoping review tentang ",meta:"Rancang meta-analisis untuk pertanyaan: ",empirical:"Rancang artikel penelitian empiris tentang "};
  function syncShortcuts(){
    const sources=new FormData(form).getAll("source");
    const publish=form.elements.goal.value==="publish";
    $("#generation-journal").hidden=!publish;
    $("#generation-provider-hint").hidden=!publish||!!catalog.ai;
    form.elements.ai.required=publish&&!!catalog.ai;
    for(const button of shortcuts){
      const {chatTemplate,chatGoal,chatSource}=button.dataset;
      const active=chatTemplate===form.elements.kind.value||
        chatGoal===form.elements.goal.value||(chatSource&&sources.length===1&&sources[0]===chatSource);
      button.setAttribute("aria-pressed",String(!!active));
    }
    for(const button of examples){
      const example=chatExamples[Number(button.dataset.chatExample)];
      button.setAttribute("aria-pressed",String(prompt.value===example.prompt&&
        form.elements.kind.value===example.kind&&form.elements.goal.value===example.goal));
    }
  }
  form.addEventListener("change",syncShortcuts);
  form.addEventListener("providerchange",()=>{
    const consent=$("#generation-consent");
    consent.hidden=!catalog.ai;
    form.elements.ai.disabled=!catalog.ai;
    form.elements.ai.checked=false;
    $("#generation-ai-host").textContent=catalog.provider;
    $(".chat-mode").textContent=catalog.ai?"Model opsional":"Mode lokal";
    syncShortcuts();
  });
  prompt.addEventListener("input",syncShortcuts);
  syncShortcuts();
  $("#chat-title-focus").onclick=()=>prompt.focus();
  function showOptions(show){
    options.hidden=!show;
    toggle.setAttribute("aria-expanded",String(show));
  }
  toggle.onclick=()=>showOptions(options.hidden);
  for(const button of examples) button.onclick=()=>{
    const example=chatExamples[Number(button.dataset.chatExample)];
    prompt.value=example.prompt;
    form.elements.kind.value=example.kind;
    form.elements.goal.value=example.goal;
    syncShortcuts();
    prompt.focus();
  };
  $("#chat-attach-shortcut").onclick=()=>files.click();
  root.querySelectorAll("[data-chat-source]").forEach(button=>button.onclick=()=>{
    for(const source of form.querySelectorAll('[name="source"]')) source.checked=source.value===button.dataset.chatSource;
    if(form.elements.goal.value==="plan") form.elements.goal.value="evidence";
    syncShortcuts();
    showOptions(true);
    prompt.focus();
  });
  root.querySelectorAll("[data-chat-goal]").forEach(button=>button.onclick=()=>{
    form.elements.goal.value=button.dataset.chatGoal;
    if(button.dataset.chatGoal==="prospero"&&!["auto","systematic","meta"].includes(form.elements.kind.value))
      form.elements.kind.value="systematic";
    syncShortcuts();
    showOptions(true);
    prompt.focus();
  });
  files.onchange=()=>{
    $("#generation-files").innerHTML=[...files.files].map(file=>'<span class="tag">'+esc(file.name)+'</span>').join("")
      +(files.files.length?'<button type="button" class="link" id="clear-chat-files">Lepas lampiran</button>':"");
    const clear=$("#clear-chat-files");if(clear)clear.onclick=()=>{files.value="";files.onchange();};
  };
  root.querySelectorAll("[data-chat-template]").forEach(button=>button.onclick=()=>{
    form.elements.kind.value=button.dataset.chatTemplate;
    if(!prompt.value.trim() || Object.values(templates).includes(prompt.value)) prompt.value=templates[button.dataset.chatTemplate];
    syncShortcuts();
    prompt.focus();
  });
  prompt.onkeydown=event=>{
    if((event.ctrlKey||event.metaKey)&&event.key==="Enter"&&!event.isComposing){event.preventDefault();form.requestSubmit();}
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    run(async()=>{
      const {prompt,goal,kind,language,journal}=Object.fromEntries(values);
      const attachments=[...files.files];
      if(attachments.length>6||attachments.reduce((sum,file)=>sum+file.size,0)>24*1024*1024)
        throw Error("Lampirkan maksimal enam dokumen dengan total 24 MB.");
      planning.hidden=false;
      form.setAttribute("aria-busy","true");
      try{
        const plan=await json("/api/generate/plan",{prompt,goal,kind,language,journal,sources:values.getAll("source"),
          ai:values.get("ai")==="on",attachment_count:attachments.length});
        generationPreview(plan,attachments,transcript);
      }finally{
        planning.hidden=true;
        form.removeAttribute("aria-busy");
      }
    },event.submitter);
  };
}
function generationPreview(plan,attachments,transcript) {
  const searching=["paper","publish","evidence"].includes(plan.goal)&&plan.sources.length>0;
  transcript.innerHTML='<div class="chat-turn"><strong>Kamu</strong><p>'+esc(plan.prompt)+'</p></div>'
    +'<section class="chat-reply"><h3>Tinjau rancangan Litreva</h3><form id="generation-preview" class="stack">'
    +'<p>'+esc(generationTypes[plan.kind])+' · '+esc(generationGoals[plan.goal])+' · '+esc(plan.language)+'</p>'
    +(attachments.length?'<p class="muted">'+attachments.length+' lampiran akan masuk ke pustaka proyek.</p>':"")
    +input("Nama proyek","generate-name",plan.name)+input("Pertanyaan riset","generate-question",plan.question,true)
    +input("Kerangka artikel","generate-outline",plan.outline,true)
    +(searching?input("Kueri yang dikirim ke basis data","generate-query",plan.query)
      +'<label class="checkline"><input name="searchConsent" type="checkbox" required> Kirim kueri di atas ke '+esc(plan.sources.join(", "))+'</label>':"")
    +(plan.goal==="publish"?'<p class="notice">Tinjau bukti, metode, dan panduan jurnal sebelum mengirim draf.</p>':"")
    +(plan.journal?'<p>Jurnal tujuan · '+esc(plan.journal)+'</p>':"")
    +(plan.kind!=="narrative"&&["paper","publish"].includes(plan.goal)?
      '<p class="notice">Lihat prasyarat penulisan di Overview setelah proyek dibuat.</p>':"")
    +(plan.goal==="prospero"?'<p>Lengkapi metadata dan periksa kelayakan registrasi di Overview.</p>':"")
    +'<p id="generation-issue" role="status"></p><div class="actions"><button type="submit" class="primary">Buat proyek dari rancangan</button>'
    +'<button type="button" class="btn" id="generation-back">Ubah prompt</button></div></form></section>';
  $("#generate-name").focus();
  $("#generation-back").onclick=()=>{transcript.replaceChildren();$("#research-prompt").focus();};
  $("#generation-preview").onsubmit=event=>{
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    run(async()=>{
      if(!$("#generate-name").value.trim()||!$("#generate-question").value.trim()||!$("#generate-outline").value.trim())
        throw Error("Lengkapi nama, pertanyaan riset, dan kerangka.");
      try{
        const encoded=await Promise.all(attachments.map(file=>new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve({name:file.name,content:reader.result.split(",")[1]});
          reader.onerror=()=>reject(Error("Lampiran gagal dibaca: "+file.name));
          reader.readAsDataURL(file);
        })));
        const task={...plan,name:$("#generate-name").value,question:$("#generate-question").value,outline:$("#generate-outline").value,
          query:$("#generate-query")?.value||"",search_consent:values.get("searchConsent")==="on",attachments:encoded};
        p=await json("/api/generate/project",task);
      }catch(error){$("#generation-issue").textContent=error.message;throw error;}
      localStorage.setItem("litrevaProject",p.id);
      catalog.projects.unshift({...p,count:p.papers.length});
      showRoute("overview");
      notify(p.draft?"Proyek dan draf tersimpan. Tinjau naskah di Overview.":"Proyek tersimpan. Lihat langkah berikutnya di Overview.");
    },event.submitter);
  };
}
