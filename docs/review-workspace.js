function evidencePapers() {return p.papers.filter(x=>x.role!=="example"&&!Object.hasOwn(p.methods.duplicateRecords||{},x.id));}
const matrixTypes={text:"Teks",number:"Angka",boolean:"Ya / Tidak"};
const matrixStatuses={not_found:"Tidak ditemukan",needs_review:"Perlu diperiksa",source_unavailable:"Teks belum tersedia"};
function matrixPapers(){
  return evidencePapers().filter(paper=>!paper.excluded&&!p.official_exclusions?.includes(paper.id));
}
function renderEvidenceMatrix(){
  const papers=matrixPapers();
  root.innerHTML=heading("Matriks bukti","Ekstrak data per artikel dan periksa kutipan dari PDF atau abstrak.",btn("Tambah kolom","column")
    +btn("Ekspor CSV","export:csv")+btn("Ekstrak temuan","extract")+btn("Isi matriks dengan AI","matrix-ai","primary"))
    +'<section class="panel stack"><label>Filter artikel<input id="matrix-filter" type="search"></label><p id="matrix-count" class="muted" aria-live="polite"></p>'
    +(papers.length?'<div class="scroll-table matrix-table"><table><thead><tr><th scope="col">Artikel</th>'+p.columns.map((name,i)=>
        '<th scope="col">'+esc(name)+'<small>'+esc(matrixTypes[p.methods.matrixColumns?.[name]?.type]||matrixTypes.text)+'</small><div class="actions">'
        +btn("Atur","column:"+i,"mini")+btn("Isi kolom dengan AI","matrix-ai:all:"+i,"mini")+'</div></th>').join("")
      +'</tr></thead><tbody>'+papers.map(paper=>'<tr><th scope="row">'+esc(paper.title)+'<small>'
        +esc([paper.year,paper.pages?.some(Boolean)?"Teks lengkap":paper.abstract?"Abstrak":"Tanpa teks"].filter(Boolean).join(" · "))+'</small></th>'
        +p.columns.map((name,j)=>{
          const cell=p.cells.find(item=>item.paper_id===paper.id&&item.column===name);
          return '<td>'+btn(cell?.value||matrixStatuses[cell?.status]||"Isi sel","cell:"+p.papers.indexOf(paper)+":"+j,"link")
            +(cell?.quote?'<small>'+esc((cell.manual?"Manual":cell.source==="ai"?"AI":"Lokal")+" · "+(cell.page?"Hal. "+cell.page:"Abstrak"))+'</small>':"")+'</td>';
        }).join("")+'</tr>').join("")+'</tbody></table></div>'
      :'<p class="muted">Tambahkan sumber bukti di pustaka untuk memulai ekstraksi.</p>'+btn("Buka pustaka","go:library"))+'</section>';
  const rows=[...root.querySelectorAll(".matrix-table tbody tr")];
  const filter=$("#matrix-filter");
  filter.oninput=()=>{
    const term=filter.value.trim().toLocaleLowerCase();
    rows.forEach(row=>row.hidden=!row.firstElementChild.textContent.toLocaleLowerCase().includes(term));
    $("#matrix-count").textContent=rows.filter(row=>!row.hidden).length+" / "+papers.length+" artikel";
  };
  filter.oninput();
}
function matrixColumnForm(index){
  const name=index===undefined?"":p.columns[Number(index)];
  const definition=Object.hasOwn(p.methods.matrixColumns||{},name)?p.methods.matrixColumns[name]:{};
  modal(name?"Pengaturan kolom":"Kolom ekstraksi",'<form id="matrix-column-form" class="stack">'
    +(name?'<strong>'+esc(name)+'</strong>':'<label>Pertanyaan atau nama kolom<input name="name" required maxlength="140"></label>')
    +'<label>Jenis jawaban<select name="type">'+generationOptions(matrixTypes,definition.type||"text")+'</select></label>'
    +'<label>Instruksi ekstraksi<textarea name="question" maxlength="1500">'+esc(definition.question||"")+'</textarea></label>'
    +'<div><button class="primary" type="submit">'+(name?"Simpan pengaturan":"Tambahkan")+'</button></div></form>');
  $("#matrix-column-form").onsubmit=event=>{
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    run(async()=>{
      const title=name||fields.get("name").trim();
      if(!title||(!name&&p.columns.includes(title)))throw Error("Gunakan nama kolom baru.");
      const previous=p.methods.matrixColumns;
      p.methods.matrixColumns={...previous,[title]:{type:fields.get("type"),question:fields.get("question").trim()}};
      if(!name)p.columns.push(title);
      try {await save();}catch(error){p.methods.matrixColumns=previous;if(!name)p.columns.pop();throw error;}
      dialog.close();renderEvidenceMatrix();
    },event.submitter);
  };
}
function matrixAiForm(paperIndex,columnIndex){
  if(!catalog.ai)throw Error("Hubungkan penyedia AI di Home → Pengaturan ruang kerja → Penyedia AI.");
  const papers=paperIndex!==undefined&&paperIndex!=="all"?matrixPapers().filter(paper=>paper===p.papers[Number(paperIndex)]):matrixPapers();
  const columns=columnIndex===undefined?p.columns:[p.columns[Number(columnIndex)]];
  if(!papers.length||!columns.length)throw Error("Pilih artikel dan kolom yang tersedia.");
  modal("Isi dengan AI",'<form id="matrix-ai-form" class="stack"><p>'+papers.length+' artikel · '+columns.length+' kolom</p>'
    +'<label class="checkline"><input type="checkbox" name="empty" '+(paperIndex===undefined||paperIndex==="all"?"checked":"")+'> Isi hanya sel yang belum memiliki hasil</label>'
    +'<label class="checkline"><input type="checkbox" required> Izinkan pengiriman cuplikan artikel dan instruksi kolom ke '+esc(catalog.provider)+'</label>'
    +'<p role="status" id="matrix-ai-progress"></p><div><button class="primary" type="submit">Jalankan ekstraksi AI</button></div></form>');
  $("#matrix-ai-form").onsubmit=event=>{
    event.preventDefault();
    const form=event.currentTarget;
    run(async()=>{
      const jobs=papers.flatMap(paper=>columns.filter(name=>!form.elements.empty.checked||
        !p.cells.some(cell=>cell.paper_id===paper.id&&cell.column===name&&(cell.value||cell.manual))).map(name=>[paper,name]));
      if(!jobs.length)throw Error("Tidak ada sel yang perlu diisi.");
      const issues=[];
      for(const [i,[paper,name]] of jobs.entries()){
        $("#matrix-ai-progress").textContent=(i+1)+" / "+jobs.length+" · "+name;
        try{p=await json("/api/extract",payload({paper_id:paper.id,column:name,consent:true}));}
        catch(error){issues.push(paper.title+" · "+name+" · "+error.message);if(/revisi|tab lain/i.test(error.message))break;}
      }
      if(view==="matrix")renderEvidenceMatrix();
      if(issues.length){
        modal("Ekstraksi sebagian",'<ul>'+issues.map(issue=>'<li>'+esc(issue)+'</li>').join("")+'</ul>'+btn("Tutup","close"));
      }else{dialog.close();notify("Ekstraksi selesai. Periksa hasil dan kutipan pada setiap sel.");}
    },event.submitter);
  };
}
function screeningDecision(paper,stage) {
  if(teamState.enabled) return p.official_decisions?.[paper.id]?.[stage] || {};
  const row=p.methods.screen?.[JSON.stringify([paper.id,stage])];
  if(!row) return {};
  if(row.resolution) return row.resolution;
  const {A,B}=row.votes||{};
  return A?.vote && A.vote===B?.vote ? {vote:A.vote,reason:[...new Set([A.reason,B.reason].filter(Boolean))].join(" / ")} : {};
}
const questionFrameworks={
  PICO:{population:"Populasi",intervention:"Intervensi",comparison:"Pembanding",outcome:"Luaran"},
  PECO:{population:"Populasi",exposure:"Paparan",comparison:"Pembanding",outcome:"Luaran"},
  PEO:{population:"Populasi",exposure:"Paparan atau pengalaman",outcome:"Luaran"}
};
const registrationFields={
  title:"Judul review",question:"Pertanyaan review",rationale:"Latar belakang dan alasan review",
  health:"Relevansi luaran bagi kesehatan manusia",eligibility:"Kriteria inklusi dan eksklusi",
  outcomes:"Luaran utama dan tambahan",search:"Basis data dan strategi pencarian",
  screening:"Seleksi studi dan ekstraksi data",bias:"Penilaian risiko bias studi",
  reporting_bias:"Penilaian bias karena hasil yang tidak dilaporkan",certainty:"Penilaian kepastian bukti",
  synthesis:"Rencana sintesis",timeline:"Jadwal dan tahap review",protocol:"Tautan atau status protokol lengkap",
  similar_reviews:"Tinjauan serupa dan alasan melakukan review ini",team:"Tim, afiliasi, dan kontak penanggung jawab",funding:"Pendanaan dan konflik kepentingan"
};
function frameworkForm(editable) {
  const current=p.methods.framework||{};
  const type=Object.hasOwn(questionFrameworks,current.type)?current.type:"PICO";
  return '<section class="panel stack"><h2>Kerangka pertanyaan riset</h2><form id="framework-form" class="stack">'
    +'<label>Kerangka<select name="type" '+(editable?"":"disabled")+'>'
    +generationOptions({PICO:"PICO",PECO:"PECO",PEO:"PEO"},type)+'</select></label><div class="grid" id="framework-fields"></div>'
    +(editable?'<div><button class="btn" type="submit">Simpan kerangka</button></div>':"")+'</form></section>';
}
function bindFramework(editable) {
  const form=$("#framework-form"), fields=$("#framework-fields"), unsaved={...p.methods.framework};
  function draw() {
    fields.innerHTML=Object.entries(questionFrameworks[form.elements.type.value]).map(([key,label])=>
      '<label>'+esc(label)+'<input name="'+key+'" maxlength="600" placeholder="Belum diisi" value="'+esc(unsaved[key]||"")+'" '+(editable?"":"readonly")+'></label>').join("");
  }
  draw();
  form.elements.type.onchange=()=>{
    for(const field of fields.querySelectorAll("input")) unsaved[field.name]=field.value;
    draw();
  };
  if(editable) form.onsubmit=event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(form));
    run(async()=>{
      const previous=p.methods.framework;
      p.methods.framework=data;
      try {await save();} catch(error){p.methods.framework=previous;throw error;}
      notify("Kerangka "+data.type+" tersimpan.");
    },event.submitter);
  };
}
function registrationForm(editable) {
  const data=p.methods.prospero;
  if(!data) return "";
  const filled=Object.keys(registrationFields).filter(key=>String(data[key]||"").trim()).length;
  return '<section class="panel stack"><h2>Metadata PROSPERO</h2>'
    +'<p>Isi paket persiapan registrasi untuk systematic review dengan luaran yang relevan langsung bagi kesehatan manusia. Periksa persyaratan jenis review dan tahap ekstraksi data di portal resmi. '
    +'<a href="https://www.crd.york.ac.uk/PROSPERO/" target="_blank" rel="noopener noreferrer">Buka PROSPERO</a></p>'
    +'<p class="muted" id="prospero-completion" aria-live="polite">'+filled+' / '+Object.keys(registrationFields).length+' bidang terisi</p>'
    +'<form id="prospero-form" class="stack"><div class="grid">'
    +Object.entries(registrationFields).map(([key,label])=>'<label>'+esc(label)
      +'<textarea name="'+key+'" rows="2" maxlength="2400" '+(editable?"":"readonly")+'>'+esc(data[key]||"")+'</textarea></label>').join("")
    +'</div>'+(editable?'<div><button type="submit" class="btn">Simpan metadata PROSPERO</button></div>':"")
    +'</form></section>';
}
function renderOverview() {
  const papers=evidencePapers();
  const stages=[
    ["Seleksi awal","screening",x=>!!screeningDecision(x,"abstract").vote],
    ["Teks lengkap","screening",x=>!!x.pages?.some(Boolean)],
    ["Ekstraksi","matrix",x=>p.columns.length>0&&p.columns.every(column=>p.cells.some(c=>c.paper_id===x.id&&c.column===column&&(c.status==="found"||c.manual)&&c.quote))],
    ["Appraisal","appraisal",x=>(p.methods.appraisals||[]).some(a=>a.paper_id===x.id)||(p.methods.aiAppraisal||[]).some(a=>a.paper_id===x.id)],
    ["Dipakai dalam draf","draft",x=>p.claims.some(c=>c.paper_id===x.id&&!c.stale&&p.draft.includes(c.text))]
  ];
  const generated=p.methods.generation;
  const editable=!teamState.enabled||p.access_role==="owner";
  root.innerHTML=heading("Overview",p.name,editable?
    btn("Ekspor Markdown","project-export:"+p.id+":md")+btn("Ekspor JSON","project-export:"+p.id+":json"):"")
    +(generated?'<section class="panel stack"><h2>Proyek dari prompt</h2><p>'+esc(generationTypes[generated.kind])+' · '+esc(generationGoals[generated.goal])+'</p>'
      +(generated.journal?'<p>Jurnal tujuan · '+esc(generated.journal)+'</p>':"")
      +(generated.warnings?.length?'<ul>'+generated.warnings.map(message=>'<li>'+esc(message)+'</li>').join("")+'</ul>':"")
      +'<div class="actions">'+btn(p.draft?"Tinjau manuskrip":"Lanjut ke manuskrip","go:draft")+btn("Periksa pustaka","go:library")
      +(generated.goal==="publish"?btn("Periksa aturan jurnal","go:journal"):"")
      +(generated.kind==="meta"?btn("Buka alat meta-analisis","go:meta"):"")+'</div></section>':"")
    +frameworkForm(editable)+registrationForm(editable)
    +'<div class="review-split"><section class="panel review-cards stack"><h2>Milestone proyek</h2>'
    +[['Pertanyaan riset',!!p.question,'settings'],['Pustaka berisi sumber',papers.length>0,'go:library'],['Matriks berisi bukti',p.cells.some(x=>!!x.quote),'go:matrix'],
      ['Sintesis tematik',!!p.methods.analysis?.themes?.length,'go:synthesis'],['Manuskrip tersimpan',!!p.draft.trim(),'go:draft']]
      .map(([name,done,action])=>'<div>'+btn(name,action,"link")+'<p class="review-status">'+(done?"Selesai":"Belum selesai")+'</p></div>').join("")
    +'</section><div class="stack"><section class="panel stack"><h2>Progres artikel</h2><p class="muted">'+papers.length+' sumber bukti · '+(p.papers.length-papers.length)+' contoh penulisan</p>'
    +'<ol class="milestone">'+stages.map(([label,route,check])=>{const count=papers.filter(check).length;return '<li><span>'+esc(label)+'</span><progress aria-label="'+esc(label)+'" value="'+count+'" max="'+Math.max(1,papers.length)+'"></progress><span>'+count+' / '+papers.length+'</span></li>';}).join("")+'</ol></section>'
    +'<section class="panel stack"><h2>Status per artikel</h2>'+ (papers.length?'<div class="scroll-table"><table><thead><tr><th>Publikasi</th>'
    +stages.map(([label])=>'<th>'+esc(label)+'</th>').join("")+'</tr></thead><tbody>'+papers.map(x=>'<tr><th scope="row">'+esc(x.title)+'</th>'
    +stages.map(([,route,check])=>'<td>'+btn(check(x)?"Selesai":"Belum","go:"+route,"link")+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'
    :'<p class="muted">Impor artikel sumber untuk melihat progres per publikasi.</p>'+btn("Impor referensi","import"))+'</section></div></div>';
  bindFramework(editable);
  const registration=$("#prospero-form");
  if(registration&&editable) registration.onsubmit=event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(registration));
    run(async()=>{
      const previous=p.methods.prospero;
      p.methods.prospero=data;
      try {await save();} catch(error){p.methods.prospero=previous;throw error;}
      $("#prospero-completion").textContent=Object.values(data).filter(value=>value.trim()).length
        +" / "+Object.keys(registrationFields).length+" bidang terisi";
      notify("Metadata PROSPERO tersimpan.");
    },event.submitter);
  };
}

function reviewDownload(name, text, type) {
  const url=URL.createObjectURL(new Blob([text],{type}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function buildPrisma(papers, removed, other) {
  const screened=papers.filter(x=>["include","exclude"].includes(screeningDecision(x,"abstract").vote));
  const no=screened.filter(x=>screeningDecision(x,"abstract").vote==="exclude");
  const sought=screened.filter(x=>screeningDecision(x,"abstract").vote==="include");
  const missing=sought.filter(x=>screeningDecision(x,"full").vote==="unavailable");
  const rejected=sought.filter(x=>screeningDecision(x,"full").vote==="exclude");
  const included=sought.filter(x=>screeningDecision(x,"full").vote==="include");
  const reasons=Object.create(null);
  for(const paper of rejected){
    const reason=screeningDecision(paper,"full").reason||"Alasan belum tercatat";
    reasons[reason]=(reasons[reason]||0)+1;
  }
  return {library:papers.length,duplicates:removed,other,identified:papers.length+removed+other,
    screened:screened.length,awaitingScreen:papers.length-screened.length,titleExcluded:no.length,reportsSought:sought.length,
    reportsMissing:missing.length,awaitingFull:sought.length-missing.length-rejected.length-included.length,
    reportsAssessed:rejected.length+included.length,reportsExcluded:rejected.length,reasons,reportsIncluded:included.length,
    studiesIncluded:new Set(included.map(x=>x.study_id?.trim().toLowerCase()||"publication:"+x.id)).size,
    includedTitles:included.map(x=>x.title)};
}
function flowSvg(flow) {
  const title="Alur seleksi PRISMA 2020 · proyek Litreva";
  const rows=[
    ["Rekaman teridentifikasi",flow.identified,"Dihapus sebelum seleksi",flow.duplicates+flow.other],
    ["Rekaman disaring",flow.screened,"Eksklusi judul / abstrak",flow.titleExcluded],
    ["Laporan dicari",flow.reportsSought,"Laporan tidak diperoleh",flow.reportsMissing],
    ["Teks lengkap dinilai",flow.reportsAssessed,"Eksklusi teks lengkap",flow.reportsExcluded],
    ["Laporan disertakan",flow.reportsIncluded,"Keputusan masih tertunda",flow.awaitingScreen+flow.awaitingFull]
  ];
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 477" role="img" aria-label="'+esc(title)+'">'
    +'<rect width="760" height="477" fill="#fff"/><g fill="#193e35" font-family="Arial,sans-serif"><text x="23" y="30" font-size="18" font-weight="bold">'+esc(title)+'</text>'
    +rows.map(([a,n,b,m],i)=>{const y=50+i*79;return [a,b].map((title,k)=>{const x=25+k*380,v=k?m:n;return '<rect x="'+x+'" y="'+y+'" width="330" height="56" rx="6" fill="#eef5ef" stroke="#698a7b"/><text x="'+(x+12)+'" y="'+(y+23)+'" font-size="15">'+esc(title)+'</text><text x="'+(x+12)+'" y="'+(y+43)+'" font-size="14">n = '+v+'</text>';}).join("")
      +(i<4?'<path d="M190 '+(y+56)+'v21m-4 -5 4 5 4 -5" fill="none" stroke="#427468"/>':"")
      +(i<4?'<path d="M355 '+(y+28)+'h48m-5 -4 5 4 -5 4" fill="none" stroke="#427468"/>':"");}).join("")
    +'<text x="37" y="453" font-size="15">Studi unik disertakan: '+flow.studiesIncluded+'</text></g></svg>';
}
async function refreshTeamDecisions() {
  if(!teamState.enabled) return;
  const current=p.id;
  const remote=await json("/api/project/"+current);
  if(p.id===current) p.official_decisions=remote.official_decisions;
}
function renderPrisma() {
  root.innerHTML=heading("Diagram PRISMA","Alur seleksi dari keputusan yang sudah disimpan.",btn("Buka seleksi","go:screening"))
    +'<section class="panel stack"><div class="grid"><label>Duplikat dihapus<input type="number" id="prisma-duplicates" min="0" max="10000000" value="0"></label>'
    +'<label>Dihapus karena alasan lain<input type="number" id="prisma-other" min="0" max="10000000" value="0"></label></div>'
    +'<p class="muted thin">Isi jumlah penghapusan dari log yang terverifikasi. Di Pustaka, gunakan ID studi yang sama untuk beberapa laporan dari penelitian yang sama.</p>'
    +'<div class="review-chart" id="prisma-image"></div><div id="prisma-details"></div>'
    +'<div class="actions"><button class="btn" id="prisma-svg">Unduh SVG</button><button class="btn" id="prisma-json">Unduh data JSON</button></div></section>';
  const values=p.methods.prisma||{};
  $("#prisma-duplicates").value=values.duplicates??Object.keys(p.methods.duplicateRecords||{}).length;$("#prisma-other").value=values.other||0;
  let flow;
  function draw() {
    flow=buildPrisma(evidencePapers(),$("#prisma-duplicates").valueAsNumber||0,$("#prisma-other").valueAsNumber||0);
    $("#prisma-image").innerHTML=flowSvg(flow);
    $("#prisma-details").innerHTML='<p>Seleksi awal tertunda: '+flow.awaitingScreen+' · Teks lengkap tertunda: '+flow.awaitingFull+'</p>'
      +'<details><summary>Alasan eksklusi teks lengkap</summary><ul>'+Object.entries(flow.reasons).map(([reason,count])=>'<li>'+esc(reason)+' ('+count+')</li>').join("")+'</ul></details>'
      +'<details><summary>Laporan disertakan</summary><ul>'+flow.includedTitles.map(name=>'<li>'+esc(name)+'</li>').join("")+'</ul></details>';
  }
  for (const id of ["#prisma-duplicates","#prisma-other"]) {
    $(id).onchange=event=>{
      if(!event.target.checkValidity()) return event.target.reportValidity();
      draw();
      p.methods.prisma={duplicates:flow.duplicates,other:flow.other};
      run(save);
    };
  }
  $("#prisma-svg").onclick=()=>reviewDownload("litreva-prisma.svg",flowSvg(flow),"image/svg+xml");
  $("#prisma-json").onclick=()=>reviewDownload("litreva-prisma.json",JSON.stringify(flow,null,2),"application/json");
  draw();
  refreshTeamDecisions().then(()=>{if(view==="prisma"&&$("#prisma-image")) draw();}).catch(e=>notify(e.message));
}
