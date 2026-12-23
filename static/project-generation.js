const generationTypes={auto:"Ikuti prompt",narrative:"Review naratif",systematic:"Systematic review",scoping:"Scoping review",meta:"Meta-analisis",bibliometric:"Bibliometric research",empirical:"Artikel empiris"};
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
function polishButton(key,id,label){
  return '<button type="button" class="btn generation-polish" data-polish-field="'+key+'" data-polish-target="'+id
    +'" title="Rapikan dengan AI" aria-label="Rapikan dengan AI: '+esc(label)+'">'+icon("bulb")+'</button>';
}

function polishField(key,id,label,value,multiline=false){
  const limit={name:160,question:600,query:350}[key];
  return '<div class="generation-edit-field"><label for="'+id+'">'+esc(label)+'</label>'+polishButton(key,id,label)
    +(multiline?'<textarea id="'+id+'" maxlength="'+limit+'">'+esc(value)+'</textarea>'
      :'<input id="'+id+'" maxlength="'+limit+'" value="'+esc(value)+'">')+'</div>';
}

function bindPolish(container){
  for(const button of container.querySelectorAll("[data-polish-field]")){
    button.onclick=()=>{
      const field=document.getElementById(button.dataset.polishTarget);
      const original=field.value;
      if(!original.trim())return notify("Isi kolom sebelum merapikan dengan AI.");
      if(!catalog.ai)return notify("Atur Penyedia AI di Home → Pengaturan ruang kerja.");
      run(async()=>{
        button.disabled=true;
        button.setAttribute("aria-busy","true");
        try{
          const result=await json("/api/generate/polish",{field:button.dataset.polishField,text:original});
          if(!field.isConnected)return;
          if(field.value!==original)return notify("Kolom sudah diubah saat AI bekerja. Perubahanmu disimpan.");
          field.value=result.text;
          field.dispatchEvent(new Event("input",{bubbles:true}));
          field.focus({preventScroll:true});
          notify(button.dataset.polishField==="prompt"&&$("#generation-preview")
            ?"Prompt dirapikan. Klik Kirim prompt untuk memperbarui rancangan.":"Teks dirapikan. Periksa hasil sebelum melanjutkan.");
        }finally{
          button.removeAttribute("aria-busy");
          button.disabled=false;
        }
      });
    };
  }
}

function bindPolishReview(button, proposal){
  if(!button)return;
  button.onclick=()=>{
    if(!catalog.ai)return notify("Atur Penyedia AI di Home → Pengaturan ruang kerja.");
    run(async()=>{
      button.disabled=true;
      button.setAttribute("aria-busy","true");
      try{
        const review=await proposal();
        if(!button.isConnected)return;
        modal("Tinjau hasil AI",'<div class="stack ai-polish-review"><p>Gunakan saran ini?</p>'
          +'<div class="grid"><div><strong>Sebelum</strong><pre class="long">'+esc(review.before)+'</pre></div>'
          +'<div><strong>Usulan AI</strong><pre class="long">'+esc(review.after)+'</pre></div></div>'
          +'<div class="actions"><button class="primary" id="apply-polish-review">Gunakan hasil AI</button>'
          +'<button class="btn" id="cancel-polish-review">Batalkan</button></div></div>');
        $("#cancel-polish-review").onclick=()=>dialog.close();
        $("#apply-polish-review").onclick=()=>run(async()=>{
          review.apply();
          dialog.close();
        },$("#apply-polish-review"));
      }finally{
        button.disabled=false;
        button.removeAttribute("aria-busy");
      }
    });
  };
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
      '<button type="button" class="btn" data-chat-example="'+i+'" title="'+esc(example.prompt)+'">'+esc(example.label)+'</button>').join("")
    +'<button type="button" class="btn revelation-launch" data-a="revelation">'+icon("bulb")+'Revelation</button>'
    +'<button type="button" class="btn advice-launch" data-a="app:advice">'+icon("advice")+'Litreva Advice</button></div></div>'
    +'<div id="generation-transcript" aria-label="Percakapan perencanaan"></div>'
    +'<form id="generation-form" class="chat-composer"><label class="sr-only" for="research-prompt">Prompt riset</label>'
    +'<textarea id="research-prompt" name="prompt" required minlength="5" maxlength="4000" placeholder="Contoh: Buat tinjauan literatur tentang umpan balik AI pada tulisan mahasiswa."></textarea>'
    +'<div id="generation-files" class="chat-files" aria-live="polite"></div>'
    +'<div class="chat-controls"><input type="file" id="generation-upload" class="sr-only" aria-label="Lampirkan referensi" multiple accept=".pdf,.ris,.bib,.bibtex,.txt,.doi">'
    +'<label for="generation-upload" class="btn chat-attach">＋ Lampirkan</label>'
    +'<button type="button" class="btn" id="toggle-chat-options" aria-expanded="false" aria-controls="chat-options">'+esc(ui("Preferensi"))+'</button>'
    +polishButton("prompt","research-prompt","Prompt riset")
    +'<button type="button" class="btn" id="chat-agentic" aria-pressed="false">Litreva Agentic</button>'
    +'<span class="chat-mode muted thin">'+(catalog.ai?"Model opsional":"Mode lokal")+'</span>'
    +'<button class="primary chat-send" type="submit">Kirim prompt</button></div>'
    +'<p id="chat-planning" role="status" hidden>Menyiapkan rancangan riset…</p>'
    +'<div id="chat-options" class="stack" hidden><div class="grid"><label>Target<select name="goal">'+generationOptions(generationGoals,"paper")+'</select></label>'
    +'<label>Jenis artikel<select name="kind">'+generationOptions(generationTypes,"auto")+'</select></label>'
    +'<label>Bahasa<select name="language">'+generationOptions({Indonesia:"Indonesia",English:"English"},"Indonesia")+'</select></label></div>'
    +'<label id="generation-journal" hidden>Jurnal tujuan (opsional)<input name="journal" maxlength="180"></label>'
    +'<label>Mode pekerjaan<select name="workMode"><option value="new">Mulai riset baru</option><option value="continue">Lanjutkan riset dari draf</option></select></label>'
    +'<label id="generation-draft-field" hidden>Unggah draf DOCX, TXT, atau Markdown<input type="file" name="draftFile" accept=".docx,.txt,.md"></label>'
    +'<p id="generation-provider-hint" class="muted" hidden><button type="button" class="link" data-a="provider">Pengaturan penyedia AI</button></p>'
    +'<label>Sumber referensi<select name="referenceMode"><option value="search">Cari melalui Litreva Search</option><option value="import">Impor metadata sendiri</option></select></label>'
    +'<fieldset id="generation-databases"><legend>Basis data</legend><div class="chat-sources">'+sourceOptions.map(source=>'<label class="checkline"><input type="checkbox" name="source" value="'+esc(source)+'" '+(["Crossref","OpenAlex"].includes(source)?"checked":"")+'> '+esc(source)+'</label>').join("")+'</div></fieldset>'
    +'<label class="checkline" id="generation-consent" '+(catalog.ai?"":"hidden")+'><input type="checkbox" name="ai" '+(catalog.ai?"checked":"disabled")+'><span>Izinkan pengiriman prompt, kueri, dan kutipan ke <span id="generation-ai-host">'+esc(catalog.provider)+'</span></span></label>'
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
  bindPolish(form);
  const shortcuts=[...root.querySelectorAll(".chat-shortcuts [data-chat-template], .chat-shortcuts [data-chat-goal], .chat-shortcuts [data-chat-source]")];
  const examples=[...root.querySelectorAll("[data-chat-example]")];
  const templates={narrative:"Buat review naratif tentang ",systematic:"Rancang systematic review untuk pertanyaan: ",
    scoping:"Rancang scoping review tentang ",meta:"Rancang meta-analisis untuk pertanyaan: ",empirical:"Rancang artikel penelitian empiris tentang "};
  function syncShortcuts(){
    $("#generation-draft-field").hidden=form.elements.workMode.value!=="continue";
    $("#generation-databases").hidden=form.elements.referenceMode.value==="import";
    const sources=new FormData(form).getAll("source");
    const publish=form.elements.goal.value==="publish";
    const agentic=$("#chat-agentic").getAttribute("aria-pressed")==="true";
    form.querySelector(".chat-send").textContent=agentic?(form.elements.kind.value==="bibliometric"?"Rancang riset bibliometrik":"Rancang SLR"):ui("Kirim prompt");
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
    form.elements.ai.checked=!!catalog.ai;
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
  const agentic=$("#chat-agentic");
  agentic.onclick=()=>{
    const enabled=agentic.getAttribute("aria-pressed")!=="true";
    agentic.setAttribute("aria-pressed",String(enabled));
    form.elements.goal.value=enabled?"publish":"paper";
    if(!enabled)form.elements.kind.value="auto";
    else if(form.elements.kind.value==="auto")form.elements.kind.value="systematic";
    syncShortcuts();
    if(enabled){
      for(const source of form.querySelectorAll('[name="source"]'))
        if(["Crossref","OpenAlex","PubMed","Europe PMC"].includes(source.value)) source.checked=true;
      showOptions(true);
    }
    syncShortcuts();
  };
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
      const {prompt,goal,kind,language,journal,referenceMode,workMode}=Object.fromEntries(values);
      const attachments=[...files.files];
      let draftText="";
      if(workMode==="continue"){
        const draft=form.elements.draftFile.files[0];
        if(!draft||draft.size>16*1024*1024)throw Error("Pilih draf DOCX, TXT, atau Markdown hingga 16 MB.");
        const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(",")[1]);reader.onerror=reject;reader.readAsDataURL(draft);});
        draftText=(await json("/api/generate/read-draft",{filename:draft.name,file:encoded})).text;
      }
      if(referenceMode==="import"&&!attachments.length)throw Error("Lampirkan metadata referensi untuk mode impor.");
      if(attachments.length>6||attachments.reduce((sum,file)=>sum+file.size,0)>24*1024*1024)
        throw Error("Lampirkan maksimal enam dokumen dengan total 24 MB.");
      planning.hidden=false;
      form.setAttribute("aria-busy","true");
      try{
        const plan=await json("/api/generate/plan",{prompt:workMode==="continue"?prompt+"\n\nKonteks draf:\n"+draftText.slice(0,2000):prompt,goal,kind,language,journal,sources:referenceMode==="import"?[]:values.getAll("source"),
          agentic:agentic.getAttribute("aria-pressed")==="true",ai:values.get("ai")==="on",attachment_count:attachments.length});
        plan.referenceMode=referenceMode;
        plan.draftText=draftText;
        const selected=form.revelationIdea;
        if(!plan.agentic&&selected?.prompt===prompt){
          Object.assign(plan,{name:selected.idea.title,question:selected.idea.question,framework:selected.idea.framework,
            query:selected.idea.search_query||plan.query});
        }
        generationPreview(plan,attachments,transcript);
      }finally{
        planning.hidden=true;
        form.removeAttribute("aria-busy");
      }
    },event.submitter);
  };
}

const revelationAspects={
  relevance:"Relevansi",novelty:"Indikasi kebaruan",significance:"Signifikansi",
  interest:"Daya tarik",feasibility:"Kelayakan",readiness:"Kesiapan pengajuan jurnal"
};

function openRevelation(){
  modal("Revelation",'<div id="revelation" class="stack"><p class="muted">AI memilih topik jika kolom topik dikosongkan.</p>'
    +'<form id="revelation-form" class="stack">'
    +'<label>Topik (opsional)<textarea name="topic" rows="2" maxlength="500" placeholder="Contoh: umpan balik AI pada penulisan akademik"></textarea></label>'
    +'<label>Jenis tinjauan<select name="kind">'+generationOptions({systematic:"Systematic review",scoping:"Scoping review",narrative:"Review naratif"},"systematic")+'</select></label>'
    +'<label class="checkline"><input type="checkbox" name="lookup" checked> Telusuri Crossref dan OpenAlex untuk konteks awal</label>'
    +'<div class="actions"><button type="submit" class="primary">Temukan ide</button>'
    +(!catalog.ai?'<button type="button" class="btn" data-a="provider">Atur Penyedia AI</button>':"")+'</div>'
    +'<p class="muted thin">Revelation memakai penyedia AI aktif. Jika penelusuran dipilih, topik atau kueri otomatis dikirim ke basis data tersebut.</p>'
    +'</form><div class="revelation-working" role="status" hidden><span class="revelation-sparks" aria-hidden="true"><span>✦</span><span>✦</span><span>✧</span><span>✦</span><span>✧</span></span>'
    +'<strong>AI sedang merangkai ide review…</strong></div><div id="revelation-results" aria-live="polite"></div></div>');
  const form=$("#revelation-form"), output=$("#revelation-results"), working=$(".revelation-working");
  form.onsubmit=event=>{
    event.preventDefault();
    const fields=new FormData(form);
    run(async()=>{
      if(!catalog.ai)throw Error("Aktifkan Penyedia AI terlebih dahulu.");
      $("#modalerror")?.remove();
      working.hidden=false;
      output.setAttribute("aria-busy","true");
      try{
        const kind=fields.get("kind");
        const result=await json("/api/generate/revelation",{topic:fields.get("topic").trim(),kind,lookup:fields.has("lookup")});
        if(output.isConnected)renderRevelation(result,kind,output);
      }finally{
        working.hidden=true;
        output.removeAttribute("aria-busy");
      }
    },event.submitter);
  };
}

function renderRevelation(result,kind,output){
  const lookup=result.lookup?(result.references.length?result.references.length+" publikasi ditemukan untuk konteks awal.":"Penelusuran awal belum menemukan publikasi untuk konteks.")
    :"Penelusuran basis data dilewati.";
  const refs=new Map(result.references.map(paper=>[paper.id,paper]));
  const errors=Object.entries(result.errors||{});
  output.innerHTML='<div class="revelation-results-head"><h3>'+result.ideas.length+' ide review</h3>'
    +'<label>Urutkan menurut<select id="revelation-sort"><option value="">Urutan usulan</option>'
    +Object.entries(revelationAspects).map(([key,label])=>'<option value="'+key+'">'+esc(label)+'</option>').join("")+'</select></label></div>'
    +'<p class="muted thin">'+esc(lookup)+' AI menggunakan hingga 16 publikasi awal. Skor 1–5 adalah penilaian awal. Periksa review terdahulu dan kuartil jurnal berdasarkan kategori serta tahun sebelum menindaklanjuti.</p>'
    +(errors.length?'<ul class="muted thin">'+errors.map(([source,error])=>'<li>'+esc(source)+' · '+esc(error)+'</li>').join("")+'</ul>':"")
    +'<div id="revelation-ideas"></div>';
  const list=output.querySelector("#revelation-ideas"), sort=output.querySelector("#revelation-sort");
  const frameworkLabels={population:"Populasi",intervention:"Intervensi",exposure:"Paparan",comparison:"Pembanding",outcome:"Luaran"};
  const frameworkLetters={population:"P",intervention:"I",exposure:"E",comparison:"C",outcome:"O"};
  function renderIdeas(){
    const order=sort.value, ideas=result.ideas.map((idea,i)=>({idea,i}));
    if(order)ideas.sort((a,b)=>(b.idea.ratings[order]?.score||0)-(a.idea.ratings[order]?.score||0));
    list.innerHTML=ideas.map(({idea,i})=>{
      const target=idea.journal_target;
      const quartiles=target&&(target.highest===target.lowest?"Q"+target.highest:"Q"+target.highest+"–Q"+target.lowest);
      return '<article class="revelation-card stack"><h4>'+esc(idea.title)+'</h4>'
      +'<p>'+esc(idea.summary||idea.question)+'</p><p><strong>Pertanyaan riset</strong><br>'+esc(idea.question)+'</p>'
      +'<figure class="revelation-diagram"><figcaption>Diagram '+esc(idea.framework.type)+'</figcaption><dl class="revelation-framework">'
      +Object.entries(frameworkLabels).filter(([key])=>key!==(idea.framework.type==="PECO"?"intervention":"exposure"))
        .map(([key,label])=>'<div><dt><b aria-hidden="true">'+frameworkLetters[key]+'</b> '+label+'</dt><dd>'+esc(idea.framework[key]||"Perlu ditentukan")+'</dd></div>').join("")+'</dl></figure>'
      +'<section class="revelation-journal"><strong>Target awal Scopus (CiteScore) · '+esc(quartiles||"Belum dapat diperkirakan")+'</strong>'
      +(target?'<p>'+esc(target.reason)+'</p><p class="muted thin">Estimasi target pengajuan oleh AI. Penerimaan bergantung pada jurnal dan penelaah. Cek kuartil jurnal untuk kategori dan tahun yang sesuai.</p>':'')+'</section>'
      +'<div class="revelation-ratings">'+Object.entries(revelationAspects).map(([key,label])=>{
        const rating=idea.ratings[key];
        return '<div><strong>'+label+'</strong>'+(rating?'<span class="revelation-score">'+rating.score+' / 5</span>'
          +'<meter min="0" max="5" value="'+rating.score+'" aria-label="'+label+'"></meter>'
          +(rating.reason?'<p class="muted thin">'+esc(rating.reason)+'</p>':""):'<p class="muted thin">Belum dinilai</p>')+'</div>';
      }).join("")+'</div>'
      +'<div class="revelation-notes">'+[["Dugaan celah riset",idea.gap],["Langkah verifikasi kebaruan",idea.next_step],["Cakupan jurnal yang sesuai",idea.journal_scope]]
        .filter(([,value])=>value).map(([label,value])=>'<p><strong>'+label+'</strong><br>'+esc(value)+'</p>').join("")+'</div>'
      +(idea.reference_ids.length?'<details><summary>Publikasi terkait ('+idea.reference_ids.length+')</summary><ul>'
        +idea.reference_ids.map(id=>{
          const paper=refs.get(id);
          if(!paper)return "";
          const meta=esc([paper.year,paper.source].filter(Boolean).join(" · "));
          const title=esc(paper.title), doi=String(paper.doi??"");
          return '<li>'+(/^10\.\d{4,9}\/\S+$/.test(doi)?'<a href="https://doi.org/'+doi.split("/").map(part=>encodeURIComponent(part.toWellFormed())).join("/")+'" target="_blank" rel="noopener noreferrer">'+title+'</a>':title)
            +(meta?' <small class="muted">'+meta+'</small>':"")+'</li>';
        }).join("")+'</ul></details>':'')
      +'<div class="actions"><button type="button" class="primary" data-revelation-idea="'+i+'">Pakai ide ini</button>'
      +'<button type="button" class="btn" data-revelation-idea="'+i+'" data-agentic="true">Lanjut ke Litreva Agentic</button></div></article>';
    }).join("");
    for(const button of list.querySelectorAll("[data-revelation-idea]"))button.onclick=()=>{
      const form=$("#generation-form"), idea=result.ideas[Number(button.dataset.revelationIdea)];
      const prompt=form.elements.prompt;
      prompt.value="Rancang "+generationTypes[kind]+" dengan judul “"+idea.title+"”.\n\n"+idea.question;
      form.revelationIdea={idea,prompt:prompt.value};
      form.elements.kind.value=kind;
      if(button.dataset.agentic==="true"&&$("#chat-agentic").getAttribute("aria-pressed")!=="true")$("#chat-agentic").click();
      prompt.dispatchEvent(new Event("input",{bubbles:true}));
      dialog.close();
      prompt.focus();
      notify("Ide dipindahkan ke prompt. Klik Kirim prompt untuk meninjau rancangan.");
    };
  }
  sort.onchange=renderIdeas;
  renderIdeas();
}
function generationPreview(plan,attachments,transcript) {
  const searching=["paper","publish","evidence"].includes(plan.goal)&&plan.sources.length>0;
  transcript.innerHTML='<div class="chat-turn"><strong>Kamu</strong><p>'+esc(plan.prompt)+'</p></div>'
    +'<section class="chat-reply"><h3>Tinjau rancangan Litreva</h3><form id="generation-preview" class="stack">'
    +'<p>'+esc(generationTypes[plan.kind])+' · '+esc(generationGoals[plan.goal])+' · '+esc(plan.language)+'</p>'
    +(attachments.length?'<p class="muted">'+attachments.length+' lampiran akan masuk ke pustaka proyek.</p>':"")
    +(plan.draftText?'<p>Draf yang diunggah akan disimpan sebagai manuskrip awal proyek.</p>':"")
    +(plan.referenceMode==="import"?'<fieldset class="stack"><legend>Asal metadata setiap berkas</legend>'
      +attachments.map((file,index)=>'<label>'+esc(file.name)+'<input name="attachmentSource" maxlength="120" required placeholder="Contoh: PubMed, Scopus, atau basis data lain"></label>').join("")
      +'<p class="muted thin">TXT dan DOI berisi satu DOI per baris. RIS dan BibTeX menyimpan metadata referensi.</p></fieldset>':"")
    +polishField("name","generate-name","Nama proyek",plan.name)+polishField("question","generate-question","Pertanyaan riset",plan.question,true)
    +input("Kerangka artikel","generate-outline",plan.outline,true)
    +(searching?polishField("query","generate-query","Kueri pencarian",plan.query)
      +'<p class="muted thin">Saat proyek dibuat, kueri ini dikirim ke '+esc(plan.sources.join(", ")) +'.</p>':"")
    +(plan.goal==="publish"?'<p class="notice">Tinjau bukti, metode, dan panduan jurnal sebelum mengirim draf.</p>':"")
    +(plan.agentic&&plan.kind==="bibliometric"?'<p>Setelah proyek dibuat, buka Bibliometrik untuk menghitung jaringan dari korpus Pustaka.</p>':"")
    +(plan.agentic&&["systematic","meta","scoping"].includes(plan.kind)?'<details open><summary>Protokol dan draf PROSPERO</summary>'
      +Object.entries(plan.prospero).map(([field,text])=>'<h4>'+esc(({rationale:"Rasional",eligibility:"Kelayakan",outcomes:"Luaran",search:"Pencarian",screening:"Seleksi dan ekstraksi",bias:"Risiko bias",synthesis:"Sintesis",certainty:"Kepastian bukti",similar_reviews:"Tinjauan serupa"})[field]||field)+'</h4><p>'+esc(text)+'</p>').join("")
      +'</details>'+input("Syarat inklusi (satu per baris)","agentic-criteria",plan.criteria.join("\n"),true):"")
    +(plan.journal?'<p>Jurnal tujuan · '+esc(plan.journal)+'</p>':"")
    +publicationYearFields(plan.publicationYears)
    +(plan.kind!=="narrative"&&["paper","publish"].includes(plan.goal)?
      '<p class="notice">Lihat prasyarat penulisan di Overview setelah proyek dibuat.</p>':"")
    +(plan.goal==="prospero"?'<p>Lengkapi metadata dan periksa kelayakan registrasi di Overview.</p>':"")
    +'<p id="generation-issue" role="status"></p><div class="actions"><button type="submit" class="primary">Buat proyek dari rancangan</button>'
    +'<button type="button" class="btn" id="generation-back">Ubah prompt</button></div></form></section>';
  $("#generate-name").focus();
  bindPublicationYearFields($("#generation-preview"));
  bindPolish(transcript);
  $("#generation-back").onclick=()=>{transcript.replaceChildren();$("#research-prompt").focus();};
  $("#generation-preview").onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      if(!$("#generate-name").value.trim()||!$("#generate-question").value.trim()||!$("#generate-outline").value.trim())
        throw Error("Lengkapi nama, pertanyaan riset, dan kerangka.");
      try{
        const sourceNames=[...$("#generation-preview").querySelectorAll('[name="attachmentSource"]')].map(field=>field.value.trim());
        const encoded=await Promise.all(attachments.map((file,index)=>new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve({name:file.name,content:reader.result.split(",")[1],source:sourceNames[index]||""});
          reader.onerror=()=>reject(Error("Lampiran gagal dibaca: "+file.name));
          reader.readAsDataURL(file);
        })));
        const task={...plan,name:$("#generate-name").value,question:$("#generate-question").value,outline:$("#generate-outline").value,
          query:$("#generate-query")?.value||"",search_consent:searching,attachments:encoded,
          publicationYears:selectedPublicationYears($("#generation-preview"))};
        if(plan.agentic&&["systematic","meta","scoping"].includes(plan.kind)){
          task.criteria=$("#agentic-criteria").value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
          if(task.criteria.length<1||task.criteria.length>12||task.criteria.some(line=>line.length>240))
            throw Error("Isi 1–12 syarat inklusi, maksimal 240 karakter per baris.");
        }
        p=await json("/api/generate/project",task);
        if(plan.draftText){
          p.draft=plan.draftText;
          p.ai_history.push({at:new Date().toISOString(),action:"Impor draf untuk melanjutkan riset",model:"Naskah pengguna"});
          await save();
        }
      }catch(error){$("#generation-issue").textContent=error.message;throw error;}
      localStorage.setItem("litrevaProject",p.id);
      catalog.projects.unshift({...p,count:p.papers.length});
      showRoute("overview");
      notify(p.draft?"Proyek dan draf tersimpan. Tinjau naskah di Overview.":"Proyek tersimpan. Lihat langkah berikutnya di Overview.");
    },event.submitter);
  };
}
