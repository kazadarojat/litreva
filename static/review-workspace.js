function evidencePapers() {return p.papers.filter(x=>x.role!=="example"&&!Object.hasOwn(p.methods.duplicateRecords||{},x.id));}
const matrixTypes={text:"Teks",number:"Angka",boolean:"Ya / Tidak"};
const matrixStatuses={not_found:"Tidak ditemukan",needs_review:"Perlu diperiksa",source_unavailable:"Teks belum tersedia"};
function matrixPapers(){
  return evidencePapers().filter(paper=>!paper.excluded&&!p.official_exclusions?.includes(paper.id));
}
function renderEvidenceMatrix(){
  const papers=matrixPapers();
  const queue=p.methods.matrixRun?.jobs||[];
  const unresolved=queue.filter(job=>job.status!=="done").length;
  root.innerHTML=heading("Matriks bukti","Ekstrak data per artikel dan periksa kutipan dari PDF atau abstrak.",btn("Tambah kolom","column")
    +btn("Preset PICO","matrix-preset")+btn("Ekspor CSV","export:csv")+btn("Ekstrak temuan","extract")+btn("Isi matriks dengan AI","matrix-ai","primary"))
    +'<section class="panel stack"><label>Filter artikel<input id="matrix-filter" type="search"></label><p id="matrix-count" class="muted" aria-live="polite"></p>'
    +(queue.length?'<p class="muted">Ekstraksi terakhir · '+(queue.length-unresolved)+' / '+queue.length+' sel diproses</p>':"")
    +(unresolved?'<div>'+btn("Lanjutkan atau ulangi sel yang gagal","matrix-ai:resume")+'</div>':"")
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
const MATRIX_PRESETS=[
  {name:"Desain studi",type:"text",question:"Apa desain atau rancangan studi yang digunakan? Misalnya RCT, kohort, kasus-kontrol, potong lintang, atau studi kualitatif."},
  {name:"Populasi",type:"text",question:"Siapa populasi atau peserta studi? Sertakan karakteristik klinis atau demografis utama yang dilaporkan."},
  {name:"Intervensi atau paparan",type:"text",question:"Apa intervensi, paparan, atau faktor risiko utama yang diteliti?"},
  {name:"Pembanding",type:"text",question:"Apa pembanding atau kontrol yang digunakan (plasebo, perawatan standar, atau tanpa paparan)?"},
  {name:"Ukuran sampel",type:"text",question:"Berapa jumlah sampel atau peserta yang dianalisis? Catat jumlah per kelompok bila dilaporkan."},
  {name:"Luaran",type:"text",question:"Apa luaran utama dan luaran sekunder yang diukur?"},
  {name:"Temuan utama",type:"text",question:"Apa temuan utama yang dilaporkan, termasuk arah efek dan ukuran statistik bila ada?"},
  {name:"Arah temuan",type:"text",question:"Apakah temuan mendukung, bertentangan, campuran, atau belum jelas terhadap pertanyaan review?"}
];
function matrixPresetForm(){
  const existing=new Set(p.columns||[]);
  const missing=MATRIX_PRESETS.filter(preset=>!existing.has(preset.name));
  if(!missing.length){notify("Semua kolom preset PICO sudah ada di matriks.");return;}
  modal("Preset kolom PICO",'<form id="matrix-preset-form" class="stack">'
    +'<p class="muted thin">Tambahkan kolom ekstraksi standar seperti Elicit atau Consensus. Kolom yang sudah ada tidak ditimpa; instruksi tiap kolom dapat diubah setelah ditambahkan.</p>'
    +'<div class="stack">'+missing.map((preset,index)=>'<label class="checkline"><input type="checkbox" name="preset" value="'+index+'" checked> '
      +esc(preset.name)+'</label>').join("")+'</div>'
    +'<div class="actions"><button class="primary" type="submit">Tambahkan kolom terpilih</button>'+btn("Batal","close")+'</div></form>');
  $("#matrix-preset-form").onsubmit=event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const selected=[...form.querySelectorAll('input[name="preset"]:checked')]
      .map(input=>missing[Number(input.value)]).filter(Boolean);
    if(!selected.length){notify("Pilih minimal satu kolom preset.");return;}
    run(async()=>{
      const previousColumns=[...(p.columns||[])];
      const previousDefs=p.methods.matrixColumns;
      const nextDefs={...(p.methods.matrixColumns||{})};
      p.columns=[...previousColumns];
      for(const preset of selected){
        if(p.columns.includes(preset.name))continue;
        p.columns.push(preset.name);
        nextDefs[preset.name]={type:preset.type,question:preset.question};
      }
      p.methods.matrixColumns=nextDefs;
      try{await save();}
      catch(error){p.columns=previousColumns;p.methods.matrixColumns=previousDefs;throw error;}
      dialog.close();
      notify(selected.length+" kolom preset ditambahkan ke matriks.");
      renderEvidenceMatrix();
    },form.querySelector('button[type="submit"]'));
  };
}
function matrixAiForm(paperIndex,columnIndex){
  if(!catalog.ai)throw Error("Hubungkan penyedia AI di Home → Pengaturan ruang kerja → Penyedia AI.");
  const resume=paperIndex==="resume";
  const papers=paperIndex!==undefined&&paperIndex!=="all"&&!resume?matrixPapers().filter(paper=>paper===p.papers[Number(paperIndex)]):matrixPapers();
  const columns=columnIndex===undefined?p.columns:[p.columns[Number(columnIndex)]];
  if(!papers.length||!columns.length)throw Error("Pilih artikel dan kolom yang tersedia.");
  modal("Isi dengan AI",'<form id="matrix-ai-form" class="stack"><p>'+papers.length+' artikel · '+columns.length+' kolom</p>'
    +(!resume?'<label class="checkline"><input type="checkbox" name="empty" '+(paperIndex===undefined||paperIndex==="all"?"checked":"")+'> Isi hanya sel yang belum memiliki hasil</label>':'<p>Jalankan kembali sel yang belum selesai dari ekstraksi sebelumnya.</p>')
    +'<label class="checkline"><input type="checkbox" required> Izinkan pengiriman cuplikan artikel dan instruksi kolom ke '+esc(catalog.provider)+'</label>'
    +'<p role="status" id="matrix-ai-progress"></p><div><button class="primary" type="submit">Jalankan ekstraksi AI</button></div></form>');
  $("#matrix-ai-form").onsubmit=event=>{
    event.preventDefault();
    const form=event.currentTarget;
    run(async()=>{
      if(!resume){
        const requested=papers.flatMap(paper=>columns.filter(name=>!form.elements.empty.checked||
          !p.cells.some(cell=>cell.paper_id===paper.id&&cell.column===name&&(cell.value||cell.manual))).map(column=>({
            paper_id:paper.id,column,status:"pending"
          })));
        if(!requested.length)throw Error("Tidak ada sel yang perlu diisi.");
        p.methods.matrixRun={id:crypto.randomUUID(),jobs:requested};
        await save();
      }
      const batch=p.methods.matrixRun.id;
      const jobs=p.methods.matrixRun.jobs.filter(job=>job.status!=="done"&&
        papers.some(paper=>paper.id===job.paper_id)&&p.columns.includes(job.column));
      if(!jobs.length)throw Error("Tidak ada sel yang perlu diisi.");
      const issues=[];
      for(const [i,{paper_id,column:name}] of jobs.entries()){
        const paper=papers.find(item=>item.id===paper_id);
        $("#matrix-ai-progress").textContent=(i+1)+" / "+jobs.length+" · "+name;
        try{
          p=await json("/api/extract",payload({paper_id,column:name,consent:true,batch}));
          const failed=p.methods.matrixRun.jobs.find(job=>job.paper_id===paper_id&&job.column===name&&job.status==="failed");
          if(failed)issues.push(paper.title+" · "+name+" · "+failed.error);
        }
        catch(error){issues.push(paper.title+" · "+name+" · "+error.message);if(/revisi|tab lain/i.test(error.message))break;}
      }
      if(view==="matrix")renderEvidenceMatrix();
      if(issues.length){
        modal("Ekstraksi sebagian",'<ul>'+issues.map(issue=>'<li>'+esc(issue)+'</li>').join("")+'</ul>'+btn("Tutup","close"));
      }else{dialog.close();notify("Ekstraksi selesai. Periksa hasil dan kutipan pada setiap sel.");}
    },event.submitter);
  };
}
async function teamMatrixForm(paperIndex,columnIndex){
  const paper=p.papers[Number(paperIndex)], column=p.columns[Number(columnIndex)];
  const scope={id:p.id,paper:paper.id,column};
  const result=await json("/api/team/matrix-ballot",scope);
  const accepted=p.cells.find(cell=>cell.paper_id===paper.id&&cell.column===column)?.review;
  modal("Rekonsiliasi ekstraksi",'<div class="stack"><h3>'+esc(paper.title)+'</h3><p>'+esc(column)+' · '+result.count+' / 2 penilaian</p>'
    +pdfLink(paper)+(paper.abstract?'<details><summary>Abstrak</summary><pre class="long">'+esc(paper.abstract)+'</pre></details>':"")
    +(result.count<2?'<p class="muted">Usulan reviewer lain dibuka setelah kedua penilaian masuk.</p>':"")
    +result.votes.map(vote=>'<section class="panel"><strong>'+esc(vote.reviewer_name)+' · '+esc(vote.value)+'</strong>'
      +'<p>'+esc(vote.page?"Halaman "+vote.page:"Abstrak")+'</p><blockquote>'+esc(vote.quote)+'</blockquote>'+pdfLink(paper,vote.page)+'</section>').join("")
    +(accepted?'<p>Hasil disepakati · '+esc(accepted.reason)+'</p>':"")
    +(result.role!=="reader"&&!result.mine&&result.count<2?'<form id="matrix-vote" class="stack">'
      +'<label>Nilai <input name="value" maxlength="1200" required></label>'
      +'<label>Kutipan persis <textarea name="quote" maxlength="2600" required></textarea></label>'
      +'<label>Halaman PDF (kosong untuk abstrak)<input name="page" type="number" min="1"></label>'
      +'<div><button class="primary" type="submit">Kirim penilaian</button></div></form>':"")
    +(result.role==="owner"&&result.count===2?'<form id="matrix-resolve" class="stack"><label>Nilai akhir<select name="reviewer">'
      +result.votes.map(vote=>'<option value="'+esc(vote.reviewer)+'">'+esc(vote.reviewer_name+" · "+vote.value)+'</option>').join("")
      +'</select></label><label>Alasan rekonsiliasi<textarea maxlength="1200" name="reason" required></textarea></label>'
      +'<div><button class="primary" type="submit">Sahkan nilai akhir</button></div></form>':"")+'</div>');
  const vote=$("#matrix-vote");
  if(vote)vote.onsubmit=event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(vote));
    run(async()=>{
      await json("/api/team/matrix-vote",{...scope,value:data.value,quote:data.quote,page:data.page?Number(data.page):null});
      await teamMatrixForm(paperIndex,columnIndex);
    },event.submitter);
  };
  const resolve=$("#matrix-resolve");
  if(resolve)resolve.onsubmit=event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(resolve));
    run(async()=>{
      await json("/api/team/matrix-resolve",{...scope,rev:p.rev,...data});
      p=await json("/api/project/"+p.id);
      renderEvidenceMatrix();
      await teamMatrixForm(paperIndex,columnIndex);
    },event.submitter);
  };
}
function publicationYearFields(years){
  return '<fieldset class="stack publication-year-fields"><legend>Tahun publikasi untuk inklusi</legend>'
    +'<label>Periode publikasi<select name="publicationPeriod"><option value="">Semua tahun</option>'
    +'<option value="5">5 tahun terakhir</option><option value="10">10 tahun terakhir</option>'
    +'<option value="custom" '+(years?"selected":"")+'>Rentang khusus</option></select></label>'
    +'<div class="grid" data-year-range '+(years?"":"hidden")+'><label>Dari tahun<input type="number" name="publicationFrom" min="1400" max="2199" value="'+esc(years?.from)+'"></label>'
    +'<label>Sampai tahun<input type="number" name="publicationTo" min="1400" max="2199" value="'+esc(years?.to)+'"></label></div>'
    +'<p class="muted thin">Kedua tahun batas dihitung. Tahun kosong perlu diverifikasi sebelum inklusi akhir.</p></fieldset>';
}
function bindPublicationYearFields(form){
  const {publicationPeriod:period,publicationFrom:from,publicationTo:to}=form.elements;
  const draw=()=>{
    const preset=Number(period.value);
    if(preset){
      const current=new Date().getFullYear();
      from.value=current-preset+1;
      to.value=current;
    }
    form.querySelector("[data-year-range]").hidden=!period.value;
    from.required=to.required=!!period.value;
    from.readOnly=to.readOnly=!!preset;
  };
  period.onchange=draw;
  draw();
}
function selectedPublicationYears(form){
  if(!form.elements.publicationPeriod.value)return null;
  const from=form.elements.publicationFrom.valueAsNumber,to=form.elements.publicationTo.valueAsNumber;
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<1400||to>2199||from>to)
    throw Error("Isi tahun awal dan akhir yang valid.");
  return {from,to};
}
function publicationYearSummary(years){
  return years?years.from+"–"+years.to:"Semua tahun";
}
function openPublicationYears(){
  modal("Tahun publikasi untuk inklusi",'<form class="stack" id="publication-years-form">'
    +publicationYearFields(p.methods.publicationYears)
    +'<p>Aturan berlaku untuk proyek ini dan diperhitungkan pada seleksi serta PRISMA.</p>'
    +'<button type="submit" class="primary">Simpan kriteria tahun</button></form>');
  const form=$("#publication-years-form");
  bindPublicationYearFields(form);
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const years=selectedPublicationYears(form);
      if(pending)await save();
      p={...p,...await json("/api/screening-years",payload({publicationYears:years}))};
      dialog.close();
      render();
      notify("Kriteria tahun publikasi tersimpan.");
    },event.submitter);
  };
}
function publicationYearVerdict(paper){
  const range=p.methods.publicationYears;
  if(!range)return "";
  const year=Number(String(paper.year??"").match(/\b(?:1[4-9]\d{2}|20\d{2}|21\d{2})\b/)?.[0]);
  return !year?"unclear":year>=range.from&&year<=range.to?"meets":"fails";
}
function agenticPanel(editable){
  const job=p.methods.agentic;
  if(!job||!editable)return "";
  const manualNeeded=evidencePapers().filter(paper=>typeof manualPdfRecord==="function"&&manualPdfRecord(paper));
  return '<section class="panel stack"><h2>Litreva Agentic</h2>'
    +'<form id="agent-override-launch" class="agent-override-launch stack"><h3>Litreva Agent Override</h3>'
    +'<p>Pantau agen saat membuka alat, membaca sumber, dan menulis naskah.</p>'
    +'<div class="actions"><span>Tahun inklusi · '+esc(publicationYearSummary(p.methods.publicationYears))+'</span>'
    +'<button type="button" class="btn" data-a="publication-years">Atur tahun publikasi</button></div>'
    +'<div class="grid"><label>Instrumen risiko bias<select name="framework"><option value="">Pilih sesuai desain studi</option>'
    +Object.keys(appraisalFrameworks).map(name=>'<option>'+esc(name)+'</option>').join("")
    +'</select></label><label>Luaran untuk risiko bias<input name="outcome" maxlength="300" value="'+esc((p.methods.framework?.outcome||"").slice(0,300))+'"></label></div>'
    +'<label class="checkline"><input type="checkbox" name="expandShort" checked> Perluas bagian yang masih di bawah target panjang</label>'
    +'<label class="checkline"><input required type="checkbox"> Saya telah meninjau protokol dan mengizinkan pengiriman kueri serta cuplikan bukti ke layanan yang dipilih.</label>'
    +(p.methods.generation?.kind==="meta"?'<label>Alasan memakai sintesis naratif bila pooling tidak layak (opsional)<input name="narrativeReason" maxlength="600" value="'+esc(p.methods.synthesisDecision?.reason)+'"></label>':"")
    +'<label class="checkline"><input type="checkbox" name="finalizeUnretrieved"> Tetapkan sebagai tidak diperoleh jika pencarian salinan terbuka selesai tanpa PDF</label>'
    +'<div><button class="primary" type="submit">Aktifkan Agent Override</button></div></form>'
    +(manualNeeded.length?'<div class="notice"><strong>'+manualNeeded.length+' laporan ditandai otomatis perlu unggah PDF manual.</strong> Buka Pustaka untuk mengunggah berkas. '+btn("Buka Pustaka","go:library")+'</div>':"")
    +(Object.keys(job.retrieval||{}).length?'<details><summary>Riwayat upaya memperoleh teks lengkap</summary><ul>'
      +evidencePapers().filter(paper=>Object.hasOwn(job.retrieval,paper.id)).map(paper=>{
        const row=job.retrieval[paper.id];
        const status={retrieved:"Diperoleh",needs_access:"Perlu akses",retry:"Perlu dicoba ulang",blocked_by_source:"Diblokir sumber"}[row.status]||row.status;
        const url=typeof row.url==="string"&&/^https:\/\/[^/?#]+\//.test(row.url)?row.url:"";
        return '<li>'+esc(paper.title+" · "+status+" · "+row.detail+" · "+row.at)
          +(url?' <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Buka sumber</a>':"")+'</li>';
      }).join("")+'</ul></details>':"")
    +'<details><summary>Keputusan Override</summary><ul>'+evidencePapers().flatMap(paper=>["abstract","full"].map(stage=>{
      const result=screeningDecision(paper,stage);
      return (result.source==="agent_override"||(stage==="abstract"&&result.source==="publication_year"))?'<li>'+esc(paper.title+" · "+(stage==="full"?"Teks lengkap":"Judul dan abstrak")
        +" · "+({exclude:"Eksklusi",unavailable:"Eksklusi · teks lengkap tidak tersedia",include:"Lolos"}[result.vote])+" · "+result.reason)+'</li>':"";
    })).join("")+'</ul></details>'
    +'<p>Tinjau protokol dan selesaikan penelusuran sebelum seleksi. Usulan AI menunggu keputusan reviewer.</p>'
    +'<ol><li>'+btn("Tinjau draf PROSPERO","go:prospero")+btn("Periksa pencarian dan muat sisa hasil","go:search")+'</li>'
    +'<li>'+btn("Validasi keputusan dan konflik","go:screening")+'</li>'
    +'<li>'+btn("Sahkan penilaian risiko bias","go:aiappraisal")+btn("Periksa matriks ekstraksi","go:matrix")+'</li>'
    +'<li>'+btn("Diagram PRISMA","go:prisma")+btn("Forest plot dan pooling","go:meta")+btn("Bibliometrik","go:maps")+'</li>'
    +'<li>'+btn("Tinjau dan ekspor manuskrip","go:draft")+btn("Tulis fullpaper langsung","go:draft")+'</li></ol>'
    +'<form id="agentic-stage" class="stack"><label>Jalankan tahap AI<select name="stage">'
    +'<option value="abstract">Usulkan seleksi judul dan abstrak</option><option value="full">Usulkan seleksi teks lengkap</option>'
    +'<option value="appraisal">Usulkan penilaian risiko bias</option>'
    +'<option value="extract">Ekstrak data studi yang disertakan</option></select></label>'
    +'<div id="agentic-rob" class="grid" hidden><label>Instrumen sesuai desain<select name="framework">'
    +Object.keys(appraisalFrameworks).map(name=>'<option>'+esc(name)+'</option>').join("")
    +'</select></label><label>Luaran yang dinilai<input name="outcome" maxlength="300" value="'+esc((p.methods.framework?.outcome||"").slice(0,300))+'"></label></div>'
    +'<label class="checkline"><input type="checkbox" required> Izinkan penggunaan cuplikan sumber oleh '+esc(catalog.provider)+'</label>'
    +'<div><button type="submit" class="primary">Jalankan tahap</button> '+btn("Baca usulan seleksi terakhir","screening-ai")+'</div>'
    +'<p role="status" id="agentic-status"></p></form></section>';
}
function agenticSourceKey(paper,stage){
  const text=JSON.stringify(stage==="abstract"?[paper.title||"",paper.abstract||""]:paper.pages||[]);
  let hash=2166136261;
  for(let index=0;index<text.length;index++)hash=Math.imul(hash^text.charCodeAt(index),16777619);
  return text.length+":"+(hash>>>0).toString(16);
}
function savedAgenticScreening(record,criteria,paper,stage,sourceKey){
  if(record?.error||record?.items?.length!==criteria.length||!criteria.length||
      !record.items.every((item,index)=>item.criterion===criteria[index]))return false;
  if(record.sourceKey)return record.sourceKey===sourceKey;
  return record.items.every(item=>{
    if(!item.quote)return item.verdict==="unclear";
    const sources=stage==="abstract"?[paper.title,paper.abstract]:[paper.pages?.[item.page-1]];
    return sources.some(text=>text?.includes(item.quote));
  });
}
function bindAgentic(){
  const form=$("#agentic-stage");
  if(!form)return;
  form.elements.stage.onchange=()=>{$("#agentic-rob").hidden=form.elements.stage.value!=="appraisal";};
  const launch=$("#agent-override-launch");
  const checkpoint=readOverrideCheckpoint(p.id);
  if(checkpoint){
    const resume=document.createElement("button");
    resume.type="button";
    resume.className="btn";
    resume.textContent="Lanjutkan Override tersimpan";
    launch.append(resume);
    resume.onclick=()=>run(()=>{
      if(!launch.reportValidity())return;
      const updated={...checkpoint.options,...Object.fromEntries(new FormData(launch))};
      if(!launch.elements.finalizeUnretrieved.checked)delete updated.finalizeUnretrieved;
      return startAgentOverride(updated,{projectId:p.id,history:[checkpoint.last]});
    },resume);
    for(const name of ["framework","outcome"])launch.elements[name].value=checkpoint.options[name]||launch.elements[name].value;
    launch.elements.finalizeUnretrieved.checked=checkpoint.options.finalizeUnretrieved==="on";
    launch.elements.expandShort.checked=checkpoint.options.expandShort==="on";
  }
  launch.onsubmit=event=>{
    event.preventDefault();
    const options=Object.fromEntries(new FormData(launch));
    run(()=>startAgentOverride(options),event.submitter);
  };
  form.runAgenticStage=async(stage, shouldStop=()=>false, appraisalInput=null, applyDecisions=false)=>{
      if(!catalog.ai)throw Error("Aktifkan penyedia AI melalui Pengaturan.");
      const id=p.id, status=$("#agentic-status");
      const criteria=p.methods.agentic.criteria;
      const appraisal=stage==="appraisal";
      const input=appraisalInput||{framework:form.elements.framework.value,outcome:form.elements.outcome.value.trim()};
      if(appraisal&&!input.outcome)throw Error("Isi luaran dan pilih instrumen yang sesuai dengan desain studi.");
      const papers=evidencePapers().filter(paper=>{
        if(paper.excluded||(p.official_exclusions||[]).includes(paper.id))return false;
        const year=publicationYearVerdict(paper);
        if(year==="fails"||(year==="unclear"&&stage==="full"))return false;
        if(applyDecisions&&["abstract","full"].includes(stage)&&screeningDecision(paper,stage).vote)return false;
        if(stage==="abstract")return paper.title||paper.abstract;
        if(!paper.pages?.some(Boolean))return false;
        return screeningDecision(paper,stage==="full"?"abstract":"full").vote==="include";
      });
      if(!papers.length){
        if(applyDecisions)return {errors:0};
        throw Error("Belum ada studi yang memenuhi prasyarat tahap ini. Periksa seleksi dan ketersediaan PDF.");
      }
      const jobs=stage==="extract"?papers.flatMap(paper=>p.columns.filter(column=>!p.cells.some(cell=>
        cell.paper_id===paper.id&&cell.column===column&&(cell.manual||(cell.status==="found"&&cell.page&&cell.quote))))
        .map(column=>({paper,column}))):papers.map(paper=>({paper}));
      const cached=new Map();
      for(const saved of [p.methods.screeningAi,p.methods.agentic.screening?.[stage]]){
        if(saved?.stage===stage&&JSON.stringify(saved.criteria)===JSON.stringify(criteria))
          for(const item of saved.results||[])cached.set(item.paper_id,item);
      }
      const results=[...cached.values()];
      const byPaper=new Map(results.map(item=>[item.paper_id,item]));
      const keys=new Map(papers.map(paper=>[paper.id,agenticSourceKey(paper,stage)]));
      const reusable=paper=>savedAgenticScreening(byPaper.get(paper.id),criteria,paper,stage,keys.get(paper.id));
      let reused=0;
      if(applyDecisions&&["abstract","full"].includes(stage)){
        for(const paper of papers){
          if(!reusable(paper))continue;
          const record=byPaper.get(paper.id);
          if(record.appliedBy!=="agent_override"||!record.sourceKey){
            record.appliedBy="agent_override";
            record.appliedAt??=new Date().toISOString();
            record.sourceKey=keys.get(paper.id);
            reused++;
          }
        }
        if(reused){
          const record={criteria,stage,results,at:new Date().toISOString()};
          p.methods.agentic.screening[stage]=record;
          p.methods.screeningAi=record;
          await save();
        }
      }
      const queue=jobs.filter(({paper})=>{
        if(appraisal){
          const existing=p.methods.agentic.appraisal?.[paper.id]?.input;
          return ![existing,...(p.methods.aiAppraisal||[]).filter(item=>item.paper_id===paper.id)]
            .some(item=>item?.framework===input.framework&&item?.outcome===input.outcome);
        }
        return stage==="extract"||!reusable(paper);
      });
      if(jobs.length>queue.length)overrideLog("screening.checkpoint.reused","Memakai hasil tersimpan",
        (jobs.length-queue.length)+" pekerjaan dilewati · "+queue.length+" menunggu pemeriksaan.");
      if(stage==="abstract"){
        const batchSize=25, waveSize=4*batchSize;
        let errors=0, firstError="";
        try{
          for(let offset=0;offset<queue.length;offset+=waveSize){
            if(p?.id!==id||!form.isConnected||shouldStop())break;
            const wave=queue.slice(offset,offset+waveSize).map(job=>job.paper);
            const label=(offset+1)+"–"+(offset+wave.length)+" / "+queue.length;
            let completed=0, fatal, saveError, checkpoint=Promise.resolve();
            status.textContent="Menyeleksi "+label+" secara paralel";
            agenticPoint(status,"Membaca judul dan abstrak",label);
            showAgentReading("Artikel dalam gelombang "+label,wave.map(paper=>
              [paper.title,paper.title+"\n\n"+(paper.abstract||"Abstrak belum tersedia.")]));
            overrideLog("screening.wave.start","Gelombang "+label,wave.length+" artikel dalam "+Math.ceil(wave.length/batchSize)+" grup paralel.");
            const requests=[];
            for(let start=0;start<wave.length;start+=batchSize){
              const ids=wave.slice(start,start+batchSize).map(paper=>paper.id);
              const group=(offset+start+1)+"–"+(offset+start+ids.length);
              requests.push((async()=>{
                let reply;
                try{
                  reply=await json("/api/screening-ai/batch",payload({paper_ids:ids,criteria,stage,consent:true}));
                }catch(error){
                  errors+=ids.length;
                  firstError ||= error.message;
                  if(error.status===409||overrideProviderProblem(error))fatal??=error;
                  overrideLog("screening.batch.error","Grup "+group,error.message);
                  return;
                }
                checkpoint=checkpoint.then(async()=>{
                  if(saveError||p?.id!==id||!form.isConnected)return;
                  const returned=new Set();
                  const applied=applyDecisions?{appliedBy:"agent_override",appliedAt:new Date().toISOString()}:{};
                  for(const row of reply.results||[]){
                    if(!ids.includes(row.paper_id)||returned.has(row.paper_id))continue;
                    returned.add(row.paper_id);
                    byPaper.set(row.paper_id,{...row,sourceKey:keys.get(row.paper_id),...applied});
                  }
                  if(returned.size){
                    const record={criteria,stage,results:[...byPaper.values()],at:new Date().toISOString()};
                    p.methods.agentic.screening??={};
                    p.methods.agentic.screening[stage]=record;
                    p.methods.screeningAi=record;
                    await save();
                  }
                  completed+=returned.size;
                  errors+=ids.length-returned.size;
                  status.textContent=completed+" / "+wave.length+" tersimpan · gelombang "+label;
                  overrideLog("screening.batch.saved","Grup "+group,returned.size+" hasil tersimpan · "+
                    (ids.length-returned.size)+" perlu dicoba ulang.");
                }).catch(error=>{saveError=error;});
              })());
            }
            await Promise.all(requests);
            await checkpoint;
            if(saveError)throw saveError;
            if(fatal)throw fatal;
          }
          return {errors,firstError:firstError||(errors?"Beberapa artikel tidak dikembalikan oleh model. Klik Lanjutkan untuk memproses sisanya.":"")};
        }finally{clearAgenticPoint();}
      }
      let errors=0, firstError="";
      try{for(const [i,{paper,column}] of queue.entries()){
        if(p?.id!==id||!form.isConnected||shouldStop())return;
        const action=stage==="abstract"?"Membaca judul dan abstrak":stage==="full"?"Memeriksa cuplikan teks lengkap":
          appraisal?"Menilai risiko bias":"Mengekstrak "+column;
        status.textContent=action+" · "+(i+1)+" / "+queue.length+" · "+paper.title;
        const detail=(i+1)+"/"+queue.length+" · "+paper.title+(appraisal?" · "+input.framework:"");
        agenticPoint(status,action,detail);
        const reading=stage==="abstract"?[["Judul dan abstrak",paper.title+"\n\n"+(paper.abstract||"Abstrak belum tersedia.")]]:
          paper.pages.flatMap((text,index)=>text?.trim()?[["Halaman "+(index+1),text]]:[]);
        showAgentReading(stage==="abstract"?"Judul dan abstrak yang diperiksa":"Teks sumber · "+paper.title,reading);
        try{
          if (stage==="extract"){
            const updated=await json("/api/extract",payload({paper_id:paper.id,column,consent:true,full_text:true}));
            if(p?.id!==id||!form.isConnected)return;
            p=updated;
            const cell=p.cells.find(cell=>cell.paper_id===paper.id&&cell.column===column);
            if(!cell?.page||!cell.quote)throw Error("Nilai dan kutipan teks lengkap perlu diperiksa.");
            overrideLog("extraction.cell.saved",column,detail+" · bukti di halaman "+cell.page);
          }else if(appraisal){
            const result=await json("/api/appraisal",payload({...input,paper_id:paper.id,consent:true}));
            if(p?.id!==id||!form.isConnected)return;
            p.methods.agentic.appraisal??={};
            p.methods.agentic.appraisal[paper.id]={input,result};
            if(applyDecisions){
              p.methods.aiAppraisal??=[];
              p.methods.aiAppraisal.push({paper_id:paper.id,title:paper.title,...input,items:result.items,
                model:result.model,version:"Telaah domain AI · Override",source:"agent_override",at:new Date().toISOString()});
              delete p.methods.agentic.appraisal[paper.id];
            }
            await save();
            overrideLog("appraisal.domains.saved",input.framework,detail+" · "+result.items.length+" domain diperiksa, "+
              result.items.filter(item=>item.verdict==="inconclusive").length+" belum konklusif.");
          }else{
            const result=await json("/api/screening-ai",payload({paper_id:paper.id,criteria,stage,consent:true}));
            if(p?.id!==id||!form.isConnected)return;
            const existing=results.findIndex(item=>item.paper_id===paper.id);
            result.sourceKey=keys.get(paper.id);
            if(applyDecisions){
              result.appliedBy="agent_override";
              result.appliedAt=new Date().toISOString();
            }
            if(existing===-1)results.push(result);
            else results[existing]=result;
            const record={criteria,stage,results,at:new Date().toISOString()};
            p.methods.agentic.screening??={};
            p.methods.agentic.screening[stage]=record;
            p.methods.screeningAi=record;
            await save();
            const verdict=screeningDecision(paper,stage).vote;
            overrideLog("screening.decision.saved",verdict==="include"?"Lolos":verdict==="exclude"?"Eksklusi":"Perlu tinjauan",
              detail+" · "+criteria.length+" kriteria diperiksa.");
          }
        }catch(error){
          errors++;
          firstError ||= error.message;
          overrideLog("override.item.error",action,detail+" · "+error.message);
          if(error.status===409||/409|revisi/i.test(error.message)||overrideProviderProblem(error))throw error;
        }
      }}finally{clearAgenticPoint();}
      if(!form.isConnected)return;
      status.textContent=queue.length?(errors?errors+" perlu diperiksa · "+firstError:"Tahap selesai. Hasil tersimpan untuk ditinjau.")
        :"Semua item yang tersedia telah diproses.";
      return {errors,firstError};
  };
  form.onsubmit=event=>{
    event.preventDefault();
    run(()=>form.runAgenticStage(form.elements.stage.value),event.submitter);
  };
}
function overrideScreeningDecision(paper,stage){
  const job=p.methods.agentic, run=job?.screening?.[stage];
  if(stage==="full"&&Object.hasOwn(job?.unavailable||{},paper.id)&&Object.hasOwn(job?.retrieval||{},paper.id)&&!paper.pages?.some(text=>text?.trim()))
    return {vote:"unavailable",reason:"Teks lengkap tidak tersedia di Pustaka saat seleksi.",source:"agent_override"};
  if(!run?.criteria?.length||JSON.stringify(run.criteria)!==JSON.stringify(job.criteria))return {};
  const record=run.results?.find(item=>item.paper_id===paper.id&&item.appliedBy==="agent_override");
  if(!record||record.items?.length!==run.criteria.length||
      (record.sourceKey&&record.sourceKey!==agenticSourceKey(paper,stage)))return {};
  const verified=(item,index)=>{
    const source=stage==="full"?(Number.isInteger(item.page)&&paper.pages?.[item.page-1]):[paper.title,paper.abstract].filter(Boolean);
    return item.criterion===run.criteria[index]&&item.quote?.trim().length>=8&&
      (Array.isArray(source)?source.some(text=>text.includes(item.quote)):source?.includes?.(item.quote));
  };
  if(stage==="full"&&!paper.pages?.some(Boolean))return {};
  const failure=record.items.find((item,index)=>item.verdict==="fails"&&verified(item,index));
  if(failure)return {vote:"exclude",reason:failure.criterion+" · "+failure.reason,source:"agent_override"};
  if(stage==="abstract"||record.items.every((item,index)=>item.verdict==="meets"&&verified(item,index)))
    return {vote:"include",reason:stage==="abstract"?"Diteruskan ke pemeriksaan teks lengkap.":"Syarat inklusi didukung kutipan.",
      source:"agent_override"};
  return {};
}
function screeningDecision(paper,stage) {
  const year=publicationYearVerdict(paper);
  if(year==="fails")return {vote:"exclude",source:"publication_year",
    reason:"Tahun publikasi "+paper.year+" di luar rentang "+publicationYearSummary(p.methods.publicationYears)+"."};
  const decision=savedScreeningDecision(paper,stage);
  return stage==="full"&&year==="unclear"&&decision.vote==="include"?{}:decision;
}
function savedScreeningDecision(paper,stage) {
  if(teamState.enabled){
    const official=p.official_decisions?.[paper.id]?.[stage];
    if(["pending","conflict"].includes(official?.status))return {};
    return official?.vote?official:overrideScreeningDecision(paper,stage);
  }
  const row=p.methods.screen?.[JSON.stringify([paper.id,stage])];
  if(row?.resolution?.vote)return row.resolution;
  const {A,B}=row?.votes||{};
  if(A?.vote||B?.vote)return A?.vote===B?.vote?
    {vote:A.vote,reason:[...new Set([A.reason,B.reason].filter(Boolean))].join(" / ")}:{};
  return overrideScreeningDecision(paper,stage);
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
  return '<section class="panel stack"><div class="row"><h2>Kerangka pertanyaan riset</h2>'
    +(editable?polishButton("framework","framework-form","Kerangka pertanyaan riset"):"")+'</div><form id="framework-form" class="stack">'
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
  bindPolishReview(root.querySelector('[data-polish-field="framework"]'),async()=>{
    const snapshot=Object.fromEntries(new FormData(form));
    const result=await json("/api/generate/polish",{field:"framework",framework:snapshot,question:p.question});
    const labels=questionFrameworks[snapshot.type];
    const display=data=>Object.entries(labels).map(([key,label])=>label+" · "+(data[key]||"—")).join("\n");
    return {before:display(snapshot),after:display(result.framework),apply:()=>{
      if(JSON.stringify(Object.fromEntries(new FormData(form)))!==JSON.stringify(snapshot))throw Error("Kerangka sudah berubah. Minta usulan baru.");
      for(const key of Object.keys(labels))form.elements[key].value=result.framework[key]??snapshot[key];
      notify("Usulan diterapkan. Klik Simpan kerangka untuk menyimpan.");
    }};
  });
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
function registrationForm(editable, initial) {
  if(!p.methods.prospero) return "";
  const data={...initial,...p.methods.prospero};
  const filled=Object.keys(registrationFields).filter(key=>String(data[key]||"").trim()).length;
  return '<section class="panel stack"><h2>Metadata PROSPERO</h2>'
    +'<p>Isi paket persiapan registrasi untuk systematic review dengan luaran yang relevan langsung bagi kesehatan manusia. Periksa persyaratan jenis review dan tahap ekstraksi data di portal resmi. '
    +'<a href="https://www.crd.york.ac.uk/PROSPERO/" target="_blank" rel="noopener noreferrer">Buka PROSPERO</a></p>'
    +'<div>'+btn("Buka Daftar PROSPERO","go:prospero")+'</div>'
    +'<p class="muted" id="prospero-completion" aria-live="polite">'+filled+' / '+Object.keys(registrationFields).length+' bidang terisi</p>'
    +'<form id="prospero-form" class="stack"><div class="grid">'
    +Object.entries(registrationFields).map(([key,label])=>'<label>'+esc(label)
      +'<textarea name="'+key+'" rows="2" maxlength="2400" '+(editable?"":"readonly")+'>'+esc(data[key]||"")+'</textarea></label>').join("")
    +'</div>'+(editable?'<div><button type="submit" class="btn">Simpan metadata PROSPERO</button></div>':"")
    +'</form></section>';
}
function openNoRefReview(){
  const project=p;
  modal("Tinjau protokol · NO REF",'<div class="stack"><p>AI memakai pertanyaan, protokol, riwayat pencarian, dan alasan seleksi yang tersimpan. '
    +'Pertimbangkan pemulihan PDF dan perbaikan kueri sebelum mengubah kriteria.</p>'
    +'<button type="button" class="primary" id="no-ref-suggest">Kirim ringkasan ke AI dan buat usulan</button>'
    +'<div id="no-ref-proposal" aria-live="polite"></div></div>');
  $("#no-ref-suggest").onclick=event=>run(async()=>{
    const container=$("#no-ref-proposal");
    if(pending)await save();
    const proposal=await json("/api/no-ref/suggest",payload({consent:true}));
    if(p.id!==project.id||!container.isConnected||!dialog.open)return;
    container.innerHTML='<form class="stack"><p>Periksa usulan. Proyek revisi memulai seleksi baru dengan pustaka dan PDF yang sama.</p>'
      +input("Alasan revisi","no-ref-rationale",proposal.rationale,true)
      +input("Pertanyaan riset","no-ref-question",proposal.question,true)
      +'<label>Kerangka<select name="framework">'+generationOptions({PICO:"PICO",PECO:"PECO",PEO:"PEO"},proposal.framework.type)
      +'</select></label><div class="grid" id="no-ref-framework"></div>'
      +input("Inklusi · satu syarat per baris","no-ref-criteria",proposal.criteria.join("\n"),true)
      +input("Eksklusi","no-ref-exclusion",proposal.exclusion,true)
      +input("Kueri Boolean untuk Litreva Search","no-ref-query",proposal.query,true)
      +'<fieldset><legend>Basis data untuk pencarian revisi</legend><div class="grid">'
      +sourceOptions.map(source=>'<label class="checkline"><input type="checkbox" name="source" value="'+esc(source)+'" '
        +(proposal.sources.includes(source)?"checked":"")+'>'+esc(source)+'</label>').join("")+'</div></fieldset>'
      +'<button type="submit" class="primary">Setujui dan buat proyek revisi</button></form>';
    const form=container.querySelector("form"), fields=$("#no-ref-framework"), values={...proposal.framework};
    const draw=()=>{
      fields.innerHTML=Object.entries(questionFrameworks[form.elements.framework.value]).map(([key,label])=>
        '<label>'+esc(label)+'<input name="'+key+'" maxlength="600" value="'+esc(values[key]||"")+'"></label>').join("");
    };
    const collect=()=>{for(const field of fields.querySelectorAll("input"))values[field.name]=field.value;};
    draw();
    form.elements.framework.onchange=()=>{collect();draw();};
    form.onsubmit=event=>{
      event.preventDefault();
      run(async()=>{
        if(p.id!==project.id)throw Error("Proyek aktif berubah. Buka kembali usulan NO REF.");
        collect();
        const revision=Object.fromEntries(["question","rationale","exclusion","query"].map(key=>[key,$("#no-ref-"+key).value]));
        revision.framework={...values,type:form.elements.framework.value};
        revision.criteria=$("#no-ref-criteria").value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
        revision.sources=new FormData(form).getAll("source");
        if(!revision.sources.length)throw Error("Pilih setidaknya satu basis data untuk pencarian revisi.");
        p=await json("/api/no-ref/revise",payload({proposal:revision}));
        catalog.projects.unshift({...p,count:p.papers.length});
        localStorage.setItem("litrevaProject",p.id);
        dialog.close();
        showRoute("search");
        notify("Proyek revisi dibuat. Tinjau kueri lalu jalankan pencarian baru.");
      },event.submitter);
    };
  },event.currentTarget);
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
  const generated=p.methods.generation, linked=p.methods.prospero?linkedProsperoData(p):{};
  const editable=!teamState.enabled||p.access_role==="owner";
  const flow=projectPrismaFlow(p.methods.prisma||{});
  const noRef=flow.screened>0&&!flow.awaitingScreen&&!flow.awaitingFull&&!flow.reportsIncluded;
  const reviewerTasks=reviewerQueue(p,screeningDecision,teamState.enabled);
  root.innerHTML=heading("Overview",p.name,editable?
    btn("Ekspor Markdown","project-export:"+p.id+":md")+btn("Ekspor JSON","project-export:"+p.id+":json"):"")
    +reviewerDashboard(reviewerTasks,papers.length)
    +(generated?'<section class="panel stack"><h2>Proyek dari prompt</h2><p>'+esc(generationTypes[generated.kind])+' · '+esc(generationGoals[generated.goal])+'</p>'
      +(generated.journal?'<p>Jurnal tujuan · '+esc(generated.journal)+'</p>':"")
      +(generated.warnings?.length?'<ul>'+generated.warnings.map(message=>'<li>'+esc(message)+'</li>').join("")+'</ul>':"")
      +'<div class="actions">'+btn(p.draft?"Tinjau manuskrip":"Lanjut ke manuskrip","go:draft")+btn("Periksa pustaka","go:library")
      +(generated.goal==="publish"?btn("Periksa aturan jurnal","go:journal"):"")
      +(generated.kind==="bibliometric"?btn("Buka Bibliometrik","go:maps"):"")
      +(generated.kind==="meta"?btn("Buka alat meta-analisis","go:meta"):"")+'</div></section>':"")
    +(noRef?'<section class="panel stack"><h2>NO REF</h2><p>0 studi masuk seleksi akhir. '
      +(flow.reportsMissing?flow.reportsMissing+' laporan belum diperoleh dan kelayakannya belum diketahui.':'Seleksi pada korpus ini sudah selesai.')
      +'</p><div class="actions">'+btn("Buka Seleksi studi","go:screening")+btn("Buka Pustaka","go:library")
      +(editable?btn("Tinjau protokol dengan AI","no-ref","primary"):"")+'</div></section>':"")
    +pipelinePanel(editable)+agenticPanel(editable)+frameworkForm(editable)+registrationForm(editable,linked)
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
  bindReviewerDashboard(reviewerTasks);
  bindPipeline();
  bindAgentic();
  bindFramework(editable);
  const registration=$("#prospero-form");
  if(registration&&editable) registration.onsubmit=event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(registration));
    run(async()=>{
      const previous=p.methods.prospero;
      p.methods.prospero=prosperoOverrides(previous,data,linked);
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

const prosperoSections=[
  ["Review title and basic details",[
    ["title","Review title","Tulis judul review dalam bahasa Inggris."],
    ["original_title","Original language title","Isi jika judul asli memakai bahasa lain."],
    ["health","Condition or domain being studied","Jelaskan kondisi atau topik dan relevansinya terhadap kesehatan."],
    ["rationale","Rationale for the review","Jelaskan gap bukti dan alasan review diperlukan."],
    ["question","Review objectives","Tuliskan tujuan dan pertanyaan utama."],
    ["registration_keywords","Keywords","Masukkan istilah yang dapat dipakai untuk menemukan review."],
    ["country","Country","Isi negara pelaksanaan review."],
    ["similar_reviews","Similar reviews","Catat hasil pengecekan review serupa dan perbedaannya."]
  ]],
  ["Eligibility criteria",[
    ["population","Population","Nyatakan peserta yang disertakan dan dikecualikan."],
    ["intervention","Intervention(s) or exposure(s)","Jelaskan intervensi, paparan, atau fenomena yang dinilai."],
    ["comparison","Comparator(s) or control(s)","Nyatakan pembanding jika relevan."],
    ["design","Study design","Sebutkan desain studi yang diterima dan ditolak."],
    ["eligibility","Context and other eligibility criteria","Isi setting, batasan, serta kriteria inklusi dan eksklusi lain."]
  ]],
  ["Timeline and protocol",[
    ["timeline","Review timeline","Catat tanggal mulai, perkiraan selesai, dan tahap yang sebenarnya."],
    ["protocol","Availability of full protocol","Sebutkan status protokol, tautan, atau berkas yang akan diunggah."]
  ]],
  ["Searching and screening",[
    ["databases","Main sources that will be searched","Daftarkan basis data utama dan platformnya."],
    ["unpublished","Search for unpublished studies","Jelaskan apakah studi tidak terbit atau literatur abu-abu akan dicari."],
    ["language_limits","Search language restrictions","Sebutkan bahasa yang diterima atau nyatakan tanpa batasan."],
    ["date_limits","Search date restrictions","Sebutkan tanggal atau tahun cakupan yang direncanakan."],
    ["other_sources","Other sources and identification methods","Catat registri, penelusuran sitasi, atau sumber tambahan."],
    ["search","Link to search strategy","Siapkan strategi reproduktif per basis data serta tautan atau lampiran strategi lengkap."],
    ["screening","Selection process","Jelaskan seleksi judul/abstrak, teks lengkap, dan penyelesaian perbedaan penilai."]
  ]],
  ["Data collection and outcomes",[
    ["extraction","Data extraction","Jelaskan data yang diambil, jumlah reviewer, verifikasi, dan data yang hilang."],
    ["bias","Study risk of bias assessment","Isi instrumen untuk setiap desain studi dan prosedur penilaian."],
    ["reporting_bias","Reporting bias assessment","Jelaskan cara menilai potensi bias pelaporan."],
    ["certainty","Certainty assessment","Isi cara menilai kepastian bukti, misalnya GRADE jika memang digunakan."],
    ["outcomes","Main outcomes","Tuliskan definisi, ukuran efek, instrumen, dan waktu pengukuran luaran utama."],
    ["additional_outcomes","Additional outcomes","Tuliskan luaran tambahan beserta definisi dan cara ukurnya."],
    ["synthesis","Planned data synthesis","Jelaskan metode sintesis, heterogenitas, analisis subkelompok, dan sensitivitas bila direncanakan."]
  ]],
  ["Review team and declarations",[
    ["team","Review team members","Catat nama, peran, dan afiliasi anggota tim."],
    ["contact","Named contact","Siapkan nama dan detail kontak penanggung jawab yang disetujui."],
    ["funding","Funding source","Catat sumber pendanaan, peran sponsor, atau status pendanaan mandiri."],
    ["conflicts","Conflicts of interest","Catat deklarasi konflik kepentingan tim."],
    ["dissemination","Publication of review results","Sebutkan rencana publikasi atau diseminasi hasil."],
    ["progress","Current review stage","Siapkan status aktual tiap tahap untuk pilihan tahapan di portal."]
  ]]
];

function linkedProsperoData(project){
  const methods=project.methods, framework=methods.framework||{}, session=methods.discoverySession;
  const latest=new Map();
  for(const entry of methods.searches||[])if(entry.source&&entry.query&&!entry.error)latest.set(entry.source,entry);
  const sources=new Set([...latest.keys(),...(session?.submitted?session.sources||[]:[])]);
  const criteria=methods.protocols?.at(-1)?.text;
  const assessments=[...(methods.appraisals||[]),...(methods.aiAppraisal||[])];
  const instruments=[...new Set(assessments.map(item=>item.instrument||item.framework).filter(Boolean))];
  const evidence=evidencePapers(), stageCounts=["abstract","full"].map(stage=>evidence.filter(paper=>screeningDecision(paper,stage).vote).length);
  const meta=methods.meta, journal=methods.journal?.rule?.name||methods.generation?.journal;
  const initial={
    title:project.name,question:project.question,population:framework.population,
    original_title:project.language==="Indonesia"?project.name:"",
    intervention:framework.intervention||framework.exposure,comparison:framework.comparison,
    outcomes:framework.outcome||meta?.outcome,
    eligibility:[criteria&&!criteria.startsWith("Draf protokol —")?criteria:"",
      methods.publicationYears?"Tahun publikasi yang disertakan: "+publicationYearSummary(methods.publicationYears)+".":""]
      .filter(Boolean).join("\n\n"),
    extraction:project.columns.length?"Kolom ekstraksi di Matriks Bukti: "+project.columns.join(", "):"",
    bias:instruments.length?"Instrumen tercatat di Critical Appraisal: "+instruments.join(", "):"",
    synthesis:meta?.result?["Model meta-analisis di proyek: "+(meta.model==="fixed"?"efek tetap":"efek acak"),
      meta.measure&&"Ukuran efek: "+meta.measure,meta.outcome&&"Luaran: "+meta.outcome].filter(Boolean).join(". ")+".":"",
    dissemination:journal?"Jurnal tujuan tercatat: "+journal:"",
    progress:[evidence.length&&"Referensi sumber bukti di Pustaka: "+evidence.length,
      stageCounts[0]&&"Ada keputusan seleksi awal: "+stageCounts[0]+" referensi",
      stageCounts[1]&&"Ada keputusan teks lengkap: "+stageCounts[1]+" referensi",
      project.cells.some(cell=>cell.status==="found"||cell.manual)&&"Ekstraksi tercatat di Matriks Bukti",
      assessments.length&&"Penilaian studi tercatat",
      meta?.result&&"Hasil meta-analisis tersimpan",
      project.draft?.trim()&&"Draf manuskrip tersedia"].filter(Boolean).join("\n")
  };
  initial.databases=[...sources].join(", ");
  initial.search=[...sources].map(source=>{
    const selected=session?.submitted&&session.sources?.includes(source);
    const query=selected&&(session.executed?.[source]||session.strategies?.[source]||session.query)||latest.get(source)?.query;
    return query?source+" · "+query:"";
  }).filter(Boolean).join("\n");
  if(session?.submitted&&(session.from||session.to)){
    initial.date_limits=["Dari tahun "+(session.from||"tanpa batas awal"),"sampai "+(session.to||"tanpa batas akhir")].join(" ");
  }
  return initial;
}

function renderProspero(){
  const editable=!teamState.enabled||p.access_role==="owner";
  const project=p, initial=linkedProsperoData(project);
  const data={...initial,...p.methods.prospero};
  const fields=prosperoSections.flatMap(([,rows])=>rows);
  root.innerHTML='<div class="prospero-workspace">'+heading("Daftar PROSPERO",p.name,
    '<a class="btn prospero-portal" href="https://www.crd.york.ac.uk/PROSPERO/" target="_blank" rel="noopener noreferrer">Buka PROSPERO</a>')
    +'<section class="panel stack"><h2>Siapkan isian registrasi</h2><p>Isian tertaut mengikuti data proyek saat halaman dibuka. Draf manual dipertahankan. '
    +'Tinjau metode dan tahap review sebelum menyalin, lalu pilih jawaban yang sesuai di portal.</p>'
    +'<p id="prospero-ready" class="muted" role="status"></p><div class="actions"><button type="button" class="btn" id="prospero-copy-all">Salin seluruh isian</button>'
    +(editable?'<button type="submit" form="prospero-workbench" class="primary">Simpan draf registrasi</button>':"")+'</div></section>'
    +'<form id="prospero-workbench">'+prosperoSections.map(([title,rows],index)=>'<section class="panel prospero-section" data-reg-section="'+index+'">'
      +(editable?polishButton("prospero","prospero-section-"+index,title):"")
      +'<details '+(index===0?'open':'')+'><summary><strong>'+esc(title)+'</strong></summary><div class="prospero-grid">'
      +rows.map(([key,label,hint])=>'<div class="prospero-field"><div class="prospero-field-head"><label for="prep-'+key+'">'+esc(label)+'</label>'
        +'<button type="button" class="mini" data-reg-copy="'+key+'" aria-label="Salin '+esc(label)+'">Salin</button></div>'
        +'<textarea id="prep-'+key+'" name="'+key+'" rows="3" aria-describedby="help-'+key+'" '+(editable?"":"readonly")+'>'+esc(data[key]??"")+'</textarea>'
        +'<small id="help-'+key+'" class="muted">'+esc(hint)+'</small>'
        +(editable?'<div><button type="button" class="link thin" data-reg-sync="'+key+'" hidden>Ambil data proyek</button></div>':"")+'</div>').join("")
      +'</div></details></section>').join("")+'</form></div>';
  const form=$("#prospero-workbench"), copyAll=$("#prospero-copy-all");
  const copies=[...form.querySelectorAll("[data-reg-copy]")];
  const syncs=[...form.querySelectorAll("[data-reg-sync]")];
  const current=key=>form.elements[key].value.trim();
  const update=()=>{
    const count=fields.filter(([key])=>current(key)).length;
    $("#prospero-ready").textContent=count+" dari "+fields.length+" bidang berisi draf";
    copyAll.disabled=!count;
    for(const button of copies)button.disabled=!current(button.dataset.regCopy);
    for(const button of syncs){
      const key=button.dataset.regSync;
      button.hidden=!initial[key]||current(key)===initial[key].trim();
    }
  };
  async function copyText(value,field){
    try{await navigator.clipboard.writeText(value);notify("Isian disalin.");}
    catch{
      if(!field){
        modal("Salin draf PROSPERO",'<textarea readonly id="prospero-copy-fallback" rows="12">'+esc(value)+'</textarea>');
        field=$("#prospero-copy-fallback");
      }
      field.focus();
      field.select();
      notify("Teks dipilih. Tekan Ctrl+C untuk menyalin.");
    }
  }
  form.addEventListener("input",update);
  for(const button of syncs)button.onclick=()=>{
    const key=button.dataset.regSync;
    form.elements[key].value=initial[key];
    update();
  };
  for(const button of form.querySelectorAll('[data-polish-field="prospero"]'))bindPolishReview(button,async()=>{
    const section=button.closest(".prospero-section"), index=Number(section.dataset.regSection), rows=prosperoSections[index][1];
    const values=Object.fromEntries(rows.map(([key])=>[key,current(key)]));
    const result=await json("/api/generate/polish",{field:"prospero",section:index,values,question:project.question});
    const changed=rows.filter(([key])=>result.values?.[key]&&result.values[key]!==values[key]);
    if(!changed.length)throw Error("AI tidak mengusulkan perubahan untuk bagian ini.");
    const display=data=>changed.map(([key,label])=>label+"\n"+(data[key]||"—")).join("\n\n");
    return {before:display(values),after:display(result.values),apply:()=>{
      if(rows.some(([key])=>current(key)!==values[key]))throw Error("Isian sudah berubah. Minta saran baru.");
      for(const [key] of changed)form.elements[key].value=result.values[key];
      section.querySelector("details").open=true;
      update();
      notify("Usulan diterapkan. Klik Simpan draf registrasi untuk menyimpan.");
    }};
  });
  for(const button of copies)button.onclick=()=>copyText(current(button.dataset.regCopy),form.elements[button.dataset.regCopy]);
  copyAll.onclick=()=>copyText(prosperoSections.map(([section,rows])=>{
    const filled=rows.filter(([key])=>current(key));
    return filled.length?section+"\n"+filled.map(([key,label])=>label+"\n"+current(key)).join("\n\n"):"";
  }).filter(Boolean).join("\n\n"));
  if(editable)form.onsubmit=event=>{
    event.preventDefault();
    const values=Object.fromEntries(fields.map(([key])=>[key,current(key)]));
    run(async()=>{
      const previous=p.methods.prospero;
      p.methods.prospero=prosperoOverrides(previous,values,initial);
      try{await save();}catch(error){p.methods.prospero=previous;throw error;}
      notify("Draf registrasi PROSPERO tersimpan.");
    },event.submitter);
  };
  update();
  if(editable&&teamState.enabled)json("/api/team/members",{id:project.id}).then(({members})=>{
    if(!form.isConnected||p!==project||!members?.length)return;
    initial.team="Anggota proyek di Litreva (tinjau peran sebelum registrasi):\n"+members.map(member=>member.name).join("\n");
    if(!Object.hasOwn(data,"team")&&!current("team"))form.elements.team.value=initial.team;
    update();
  }).catch(()=>{});
}

function prosperoOverrides(previous, values, linked){
  const result={...previous};
  for(const [key,value] of Object.entries(values)){
    if(value.trim()===(linked[key]||"").trim())delete result[key];
    else result[key]=value;
  }
  return result;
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
  const box=(x,y,w,h,lines)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="#f8fafc" stroke="#047a6b"/>'
    +lines.map((line,i)=>'<text x="'+(x+12)+'" y="'+(y+22+i*19)+'">'+esc(line)+'</text>').join("");
  const down=(x,a,b)=>'<path d="M'+x+' '+a+' V'+b+' m-4 -6 4 6 4 -6" stroke="#047a6b" fill="none"/>';
  const across=(a,b,y)=>'<path d="M'+a+' '+y+' H'+b+' m-6 -4 6 4 -6 4" stroke="#047a6b" fill="none"/>';
  const extra=flow.otherSources||{}, value=x=>x===undefined||x===null?"—":String(x);
  const reasons=Object.entries(flow.reasons).slice(0,3).map(([reason,count])=>reason.slice(0,28)+": "+count);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 760" role="img" aria-label="Diagram alur PRISMA 2020">'
    +'<rect width="1280" height="760" fill="white"/><g fill="#1f2937" font-family="'+litrevaFontFamily()+'" font-size="14">'
    +'<text x="90" y="26" font-size="18" font-weight="bold">Identifikasi melalui basis data dan registri</text>'
    +'<text x="690" y="26" font-size="18" font-weight="bold">Identifikasi melalui metode lain</text>'
    +'<rect x="10" y="42" width="60" height="170" fill="#d1fae5"/><text transform="translate(45 180) rotate(-90)" font-weight="bold">Identifikasi</text>'
    +'<rect x="10" y="220" width="60" height="400" fill="#d1fae5"/><text transform="translate(45 470) rotate(-90)" font-weight="bold">Skrining</text>'
    +'<rect x="10" y="630" width="60" height="100" fill="#d1fae5"/><text transform="translate(45 720) rotate(-90)" font-weight="bold">Disertakan</text>'
    +box(85,50,260,122,["Rekaman teridentifikasi","Basis data: "+value(flow.databases),"Registri: "+value(flow.registers),"Total: "+flow.identified])
    +box(380,50,270,122,["Dihapus sebelum skrining","Duplikat: "+flow.duplicates,"Otomatis: "+value(flow.automation),"Alasan lain: "+flow.other])
    +box(690,50,275,122,["Rekaman dari metode lain","Situs web: "+value(extra.websites),"Organisasi: "+value(extra.organizations),"Penelusuran sitasi: "+value(extra.citations)])
    +across(345,380,112)+down(215,172,224)
    +box(85,224,260,62,["Rekaman disaring","n = "+flow.screened])+box(380,224,270,62,["Rekaman dikeluarkan","n = "+flow.titleExcluded])+across(345,380,255)+down(215,286,305)
    +box(85,305,260,62,["Laporan dicari","n = "+flow.reportsSought])+box(380,305,270,62,["Laporan tidak diperoleh","n = "+flow.reportsMissing])+across(345,380,336)+down(215,367,386)
    +box(85,386,260,62,["Laporan dinilai kelayakannya","n = "+flow.reportsAssessed])+box(380,386,270,110,["Laporan dikeluarkan: "+flow.reportsExcluded,...reasons])+across(345,380,417)
    +down(827,172,305)+box(690,305,275,62,["Laporan dicari","n = "+value(extra.sought)])+down(827,367,386)
    +box(995,305,265,62,["Laporan tidak diperoleh","n = "+value(extra.missing)])+across(965,995,336)
    +box(690,386,275,62,["Laporan dinilai kelayakannya","n = "+value(extra.assessed)])
    +box(995,386,265,62,["Laporan dikeluarkan","n = "+value(extra.excluded)])+across(965,995,417)
    +down(827,448,644)+box(690,644,570,76,["Laporan metode lain yang memenuhi kriteria","n = "+value(extra.assessed==null||extra.excluded==null||extra.excluded>extra.assessed?null:extra.assessed-extra.excluded)])
    +down(215,448,644)+box(85,644,565,76,["Studi disertakan: "+flow.studiesIncluded,"Laporan studi disertakan: "+flow.reportsIncluded])
    +'<text x="85" y="746" font-size="12" fill="#526a72">Menunggu keputusan: '+(flow.awaitingScreen+flow.awaitingFull)+' · — belum diisi</text></g></svg>';
}
async function refreshTeamDecisions() {
  if(!teamState.enabled) return;
  const current=p.id;
  const remote=await json("/api/project/"+current);
  if(p.id===current){
    p.official_decisions=remote.official_decisions;
    p.official_exclusions=remote.official_exclusions;
  }
}
function projectPrismaFlow(values) {
  const flow=buildPrisma(evidencePapers(),values.duplicates??Object.keys(p.methods.duplicateRecords||{}).length,values.other||0);
  flow.automation=values.automation??null;
  flow.identified+=flow.automation||0;
  flow.registers=Number.isInteger(values.registers)&&values.registers>=0&&values.registers<=flow.identified?values.registers:null;
  flow.databases=flow.registers===null?null:flow.identified-flow.registers;
  flow.otherSources=values.otherSources||{};
  return flow;
}
function renderPrisma() {
  root.innerHTML=heading("Diagram PRISMA","Alur seleksi dari keputusan yang sudah disimpan.",btn("Buka seleksi","go:screening"))
    +'<section class="panel stack"><div class="grid"><label>Duplikat dihapus<input type="number" id="prisma-duplicates" min="0" max="10000000" value="0"></label>'
    +'<label>Dihapus karena alasan lain<input type="number" id="prisma-other" min="0" max="10000000" value="0"></label></div>'
    +'<details><summary>Penghapusan otomatis dan metode lain</summary><div class="grid">'
    +'<label>Rekaman dari registri<input type="number" id="prisma-registers" min="0" max="10000000" placeholder="Belum diisi"></label>'
    +'<label>Dihapus oleh alat otomatis<input type="number" id="prisma-automation" min="0" max="10000000" placeholder="Belum diisi"></label>'
    +["websites","organizations","citations","sought","missing","assessed","excluded"].map((key,i)=>'<label>'+["Situs web","Organisasi","Penelusuran sitasi","Laporan dicari","Laporan tidak diperoleh","Laporan dinilai","Laporan dikeluarkan"][i]+'<input type="number" data-prisma-extra="'+key+'" min="0" max="10000000" placeholder="Belum diisi"></label>').join("")
    +'</div><p class="muted thin">Angka metode lain ditampilkan terpisah dan perlu direkonsiliasi sebelum digabung dengan hitungan studi.</p></details>'
    +'<p class="muted thin">Isi jumlah penghapusan dari log yang terverifikasi. Di Pustaka, gunakan ID studi yang sama untuk beberapa laporan dari penelitian yang sama.</p>'
    +'<div class="review-chart" id="prisma-image"></div><div id="prisma-details"></div>'
    +'<div class="actions"><button class="btn" id="prisma-svg">Unduh SVG</button><button class="btn" id="prisma-json">Unduh data JSON</button>'
    +'<button class="btn" id="prisma-manuscript">Tambahkan PRISMA ke manuskrip</button></div></section>';
  const values=p.methods.prisma||{};
  $("#prisma-duplicates").value=values.duplicates??Object.keys(p.methods.duplicateRecords||{}).length;$("#prisma-other").value=values.other||0;
  $("#prisma-automation").value=values.automation??"";
  $("#prisma-registers").value=values.registers??"";
  for(const field of root.querySelectorAll("[data-prisma-extra]"))field.value=values.otherSources?.[field.dataset.prismaExtra]??"";
  let flow;
  function draw() {
    flow=projectPrismaFlow({
      duplicates:$("#prisma-duplicates").valueAsNumber||0,other:$("#prisma-other").valueAsNumber||0,
      automation:$("#prisma-automation").value===""?null:$("#prisma-automation").valueAsNumber,
      registers:$("#prisma-registers").valueAsNumber,
      otherSources:Object.fromEntries([...root.querySelectorAll("[data-prisma-extra]")].map(field=>
        [field.dataset.prismaExtra,field.value===""?null:field.valueAsNumber]))
    });
    $("#prisma-registers").max=flow.identified;
    $("#prisma-image").innerHTML=flowSvg(flow);
    $("#prisma-details").innerHTML='<p>Seleksi awal tertunda: '+flow.awaitingScreen+' · Teks lengkap tertunda: '+flow.awaitingFull+'</p>'
      +'<details><summary>Alasan eksklusi teks lengkap</summary><ul>'+Object.entries(flow.reasons).map(([reason,count])=>'<li>'+esc(reason)+' ('+count+')</li>').join("")+'</ul></details>'
      +'<details><summary>Laporan disertakan</summary><ul>'+flow.includedTitles.map(name=>'<li>'+esc(name)+'</li>').join("")+'</ul></details>';
  }
  for (const field of root.querySelectorAll("#prisma-duplicates,#prisma-other,#prisma-automation,#prisma-registers,[data-prisma-extra]")) {
    field.onchange=event=>{
      if(!event.target.checkValidity()) return event.target.reportValidity();
      draw();
      if(!$("#prisma-registers").reportValidity())return;
      p.methods.prisma={...p.methods.prisma,duplicates:flow.duplicates,other:flow.other,automation:flow.automation,registers:flow.registers,otherSources:flow.otherSources};
      run(save);
    };
  }
  $("#prisma-svg").onclick=()=>reviewDownload("litreva-prisma.svg",flowSvg(flow),"image/svg+xml");
  $("#prisma-json").onclick=()=>reviewDownload("litreva-prisma.json",JSON.stringify(flow,null,2),"application/json");
  $("#prisma-manuscript").onclick=event=>storeManuscriptFigure("prisma",
    "PRISMA 2020 · "+flow.identified+" rekaman teridentifikasi · "+flow.studiesIncluded+" studi disertakan",
    flowSvg(flow),event.currentTarget);
  draw();
  refreshTeamDecisions().then(()=>{if(view==="prisma"&&$("#prisma-image")) draw();}).catch(e=>notify(e.message));
}
