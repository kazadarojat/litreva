/* Project preferences, collections, and manuscript revisions. Uses the shared editor session. */
function pdfLink(paper,page=1) {
  if (!paper?.pages?.length) return "";
  return '<a class="btn" target="_blank" rel="noopener" href="'+localPdfUrl(paper,page)+'">Buka PDF asli</a>';
}
function localPdfUrl(paper,page=1){
  return "/api/project/"+encodeURIComponent(p.id)+"/pdf/"+encodeURIComponent(paper.id)+"#page="+Math.max(1,Number(page)||1);
}
function manualPdfRecord(paper){
  if(!paper||paper.role==="example"||paper.pages?.some(text=>String(text||"").trim()))return null;
  const agent=p?.methods?.agentic||{};
  const saved=agent.manualUpload?.[paper.id];
  if(saved&&typeof saved==="object"){
    if(saved.dismissed)return null;
    if(saved.manual)return saved;
    if(saved.auto&&!Object.hasOwn(agent.unavailable||{},paper.id))return saved;
  }
  if(Object.hasOwn(agent.unavailable||{},paper.id))return null;
  const attempt=agent.retrieval?.[paper.id];
  if(attempt&&["needs_access","retry","blocked_by_source"].includes(attempt.status))
    return {auto:true,derived:true,at:attempt.at||"",status:attempt.status,detail:attempt.detail||""};
  return null;
}
function manualPdfEditable(paper){
  return (!teamState.enabled||p.access_role==="owner")&&paper.role!=="example"&&!catalog.staticWeb;
}
function manualPdfControl(paper){
  if(!paper||paper.role==="example"||catalog.staticWeb||paper.pages?.some(text=>String(text||"").trim()))return "";
  const editable=manualPdfEditable(paper),record=manualPdfRecord(paper);
  if(!editable&&!record)return "";
  const title=record?.detail||"Centang bila PDF perlu diunggah manual.";
  return '<label class="checkline library-manual-upload" title="'+esc(title)+'"><input type="checkbox" data-manual-pdf="'
    +p.papers.indexOf(paper)+'" '+(record?"checked":"")+(editable?"":" disabled")+'><span>Perlu unggah PDF manual'
    +(record?.auto?' <small>(otomatis)</small>':"")+'</span></label>';
}
function libraryPdfActions(paper){
  const index=p.papers.indexOf(paper);
  const remote=typeof paper.pdf_url==="string"&&/^https?:\/\//i.test(paper.pdf_url)
    ?'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(paper.pdf_url)+'">PDF di sumber</a>':"";
  const hasPages=paper.pages?.some(text=>String(text||"").trim());
  const editable=manualPdfEditable(paper);
  return '<div class="actions">'+(hasPages
    ?btn("Baca PDF","library-pdf:"+index)+pdfLink(paper)
    :editable?btn("Cari PDF terbuka","library-retrieve:"+index)+btn("Unggah PDF","library-upload:"+index):"")
    +remote+publicationLinks(paper)+'</div>';
}
document.addEventListener("change",event=>{
  const box=event.target.closest?.("[data-manual-pdf]");
  if(!box||!p)return;
  const paper=p.papers[Number(box.dataset.manualPdf)];
  if(!paper||!manualPdfEditable(paper))return;
  const checked=box.checked;
  run(async()=>{
    p.methods.agentic??={};
    const previous=p.methods.agentic.manualUpload;
    p.methods.agentic.manualUpload={...(p.methods.agentic.manualUpload||{})};
    if(checked){
      p.methods.agentic.manualUpload[paper.id]={at:new Date().toISOString(),auto:false,manual:true,
        status:"manual",detail:"Ditandai untuk diunggah manual."};
    }else{
      p.methods.agentic.manualUpload[paper.id]={at:new Date().toISOString(),dismissed:true};
    }
    try{
      await save();
      notify(checked?"Referensi ditandai perlu unggah PDF manual.":"Tanda unggah PDF manual dilepas.");
      render();
    }catch(error){
      if(previous===undefined)delete p.methods.agentic.manualUpload;
      else p.methods.agentic.manualUpload=previous;
      box.checked=!checked;
      throw error;
    }
  },box);
});
function manualPdfForm(paper){
  modal("Unggah PDF manual",'<form id="manual-pdf-form" class="stack"><div><strong>'+esc(paper.title)+'</strong>'
    +'<p class="muted">Berkas dipasang langsung ke referensi ini. Litreva memeriksa teks dan DOI PDF sebelum menyimpannya.</p></div>'
    +'<label>Berkas PDF<input type="file" id="manual-pdf-file" accept=".pdf,application/pdf" required></label>'
    +'<p class="muted thin">Maksimal 30 MB. Gunakan salinan berteks atau hasil OCR.</p>'
    +'<div class="actions"><button class="primary" type="submit">Unggah dan ekstrak teks</button></div>'
    +'<p role="status" id="manual-pdf-status"></p></form>');
  const form=$("#manual-pdf-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const file=$("#manual-pdf-file").files[0];
      if(!file)throw Error("Pilih berkas PDF.");
      if(file.size>30*1024*1024)throw Error("Batas ukuran berkas adalah 30 MB.");
      const status=$("#manual-pdf-status");
      if(status)status.textContent="Membaca dan mengekstrak PDF…";
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(",")[1]||"");
        reader.onerror=()=>reject(Error("Berkas tidak dapat dibaca."));
        reader.readAsDataURL(file);
      });
      if(pending)await save();
      p=await json("/api/upload-pdf",payload({paper_id:paper.id,filename:file.name,file:data}));
      render();
      dialog.close();
      notify("PDF manual terpasang dan teks lengkap diekstrak.");
    },event.submitter);
  };
}
async function openLibraryPdf(paper){
  if(paper&&paper.role!=="example"&&(!teamState.enabled||p.access_role==="owner")
     &&!["read","reading"].includes(paper.reading_status||"unread")){
    const previous=paper.reading_status;
    paper.reading_status="reading";
    try{await save();}
    catch(error){
      if(previous===undefined)delete paper.reading_status;else paper.reading_status=previous;
      throw error;
    }
    if(view==="library"&&typeof libPaintList==="function"){
      libPaintList();
      if(typeof libPaintInspector==="function")libPaintInspector();
    }
  }
  const ask=paper.role!=="example"&&!paper.excluded&&!p.official_exclusions?.includes(paper.id)
    &&!Object.hasOwn(p.methods.duplicateRecords||{},paper.id);
  modal("Pembaca PDF",'<div class="stack"><strong>'+esc(paper.title)+'</strong><div class="actions">'+pdfLink(paper)
    +(ask?btn("Tanya AI tentang artikel","library-ask:"+p.papers.indexOf(paper)):"")+'</div>'
    +'<p id="library-pdf-status" role="status">Membuka PDF asli…</p>'
    +'<details><summary>Teks yang dapat dibaca AI</summary><div class="long">'+paper.pages.map((page,i)=>
      '<h4>Halaman '+(i+1)+'</h4><pre>'+esc(page||"Teks tidak tersedia pada halaman ini.")+'</pre>').join("")+'</div></details></div>');
  const status=$("#library-pdf-status");
  const response=await fetch(localPdfUrl(paper),{method:"HEAD"});
  if(!status.isConnected)return;
  if(!response.ok){
    status.textContent="Berkas PDF asli belum tersedia. Teks hasil ekstraksi tetap bisa dibaca di bawah.";
    return;
  }
  status.outerHTML='<iframe class="library-pdf-frame" title="PDF '+esc(paper.title)+'" src="'+localPdfUrl(paper)+'"></iframe>';
}
async function toolsForm() {
  if(!catalog.projects.length){
    modal("Alat dalam proyek",'<p>Buat proyek untuk memilih alatnya.</p>');
    return;
  }
  modal("Alat dalam proyek",'<div class="stack"><label for="tools-project">Proyek</label><select id="tools-project">'
    +catalog.projects.map(x=>'<option value="'+esc(x.id)+'" '+(p?.id===x.id?"selected":"")+'>'+esc(x.name)+'</option>').join("")
    +'</select><div id="tools-project-options"></div></div>');
  const select=$("#tools-project"), options=$("#tools-project-options");
  let selection=0;
  const read=async()=>{
    const token=++selection;
    options.textContent="Memuat pilihan alat…";
    try{
      const project=await json("/api/project/"+encodeURIComponent(select.value));
      if(token!==selection)return;
      if(project.access_role!=="owner"){
        options.textContent="Pemilik proyek dapat mengubah alat yang tampil.";
        return;
      }
      const enabled=project.methods.tools || Object.keys(labels);
      options.innerHTML='<form class="stack">'+Object.entries(labels).filter(([k])=>k!=="home"&&k!=="overview"&&k!=="advice").map(([k,l])=>
        '<label class="checkline"><input type="checkbox" name="active-tool" value="'+k+'" '+(enabled.includes(k)?"checked":"")+'> '+esc(l)+'</label>').join("")
        +'<div><button class="primary">Simpan pilihan</button></div></form>';
      options.querySelector("form").onsubmit=event=>{
        event.preventDefault();
        const values=new FormData(event.currentTarget);
        run(async()=>{
          project.methods.tools=["overview",...values.getAll("active-tool")];
          const saved=await json("/api/save",{id:project.id,rev:project.rev,project:{methods:project.methods}});
          if(p?.id===project.id){p.rev=saved.rev;p.updated=saved.updated;p.methods=saved.methods;}
          const listed=catalog.projects.find(item=>item.id===project.id);
          if(listed){listed.rev=saved.rev;listed.updated=saved.updated;}
          dialog.close();
          render();
          notify("Alat proyek disimpan.");
        },event.submitter);
      };
    }catch(error){if(token===selection)options.textContent=error.message;}
  };
  select.onchange=read;
  await read();
}
function collectionsForm(){
  const collections=p.methods.collections||{};
  modal("Koleksi pustaka",'<div class="stack">'+input("Nama koleksi","collection-name")+'<label>Koleksi tersimpan<select id="collection-select"><option value="">Koleksi baru</option>'+Object.keys(collections).map(k=>'<option>'+esc(k)+'</option>').join("")+'</select></label><div id="collection-items" class="stack long"></div>'+btn("Simpan koleksi","collection-save","primary")+'</div>');
  function show(){const name=$("#collection-select").value;$("#collection-name").value=name;const ids=collections[name]||[];$("#collection-items").innerHTML=p.papers.map(x=>'<label><span><input type="checkbox" name="collection-paper" value="'+esc(x.id)+'" '+(ids.includes(x.id)?"checked":"")+'> '+esc(x.title)+'</span></label>').join("")}
  $("#collection-select").onchange=show;show();
}
function searchLog(){
  const searches=p.methods.searches||[];
  const entries=searches.slice().reverse();
  const history=entries.map((x,i)=>'<div class="paperrow"><div class="grow"><b>'+esc(x.query)+'</b><small>'+esc(x.source)+' · Halaman '+(Math.floor((x.offset||0)/20)+1)+' · '+esc(x.error||x.count+" hasil")+' · '+esc(x.year_from||"—")+'–'+esc(x.year_to||"—")+' · '+esc(new Date(x.date).toLocaleString("id-ID"))+'</small></div>'
    +($("#discovery-form")&&sourceOptions.includes(x.source)?'<button class="btn" type="button" data-reuse-search="'+i+'">Pakai kueri</button>':'')+'</div>').join("");
  modal("Riwayat pencarian",history?'<button class="btn" id="export-search-log">Unduh log strategi pencarian</button>'+history:'<p>Riwayat terisi saat pencarian dijalankan di proyek ini.</p>');
  if(history) $("#export-search-log").onclick=()=>reviewDownload("litreva-strategi-pencarian.json",JSON.stringify(searches,null,2),"application/json");
  dialog.querySelectorAll("[data-reuse-search]").forEach(button=>button.onclick=()=>{
    const entry=entries[Number(button.dataset.reuseSearch)];
    const form=$("#discovery-form");
    form.elements.query.value=entry.query;
    for(const key of ["title","author","journal","issn"])form.elements[key].value=entry.fields?.[key]||"";
    form.elements.from.value=entry.year_from||"";
    form.elements.to.value=entry.year_to||"";
    for(const field of form.elements.source)field.checked=field.value===entry.source;
    sourceOptions.forEach((_,i)=>{form.elements["query-"+i].value="";});
    dialog.close();
    form.elements.query.focus();
  });
}
function sections(text){
  const custom=Array.isArray(p.outline)?p.outline:String(p.outline||"").split("\n");
  const names=new Set([...custom,...manuscriptParts.flatMap(entry=>entry[3]),"Keterbatasan","Limitations"].map(x=>x.trim().toLowerCase()).filter(Boolean));
  const parts=[];let pos=0;
  for(const line of text.split("\n")){
    const title=line.replace(/^#+\s*/,"").trim();
    if(names.has(title.toLowerCase())||/^#{1,4}\s/.test(line))parts.push({title,start:pos,end:text.length});
    pos+=line.length+1;
  }
  parts.forEach((r,i)=>{if(parts[i+1])r.end=parts[i+1].start});return parts;
}
const fullpaperWordTargets={abstract:180,introduction:650,methods:750,results:750,discussion:1000,conclusion:200};
const manuscriptWords=text=>text.trim().split(/\s+/u).filter(Boolean).length;
const manuscriptParts=[
  ["abstract","Abstrak","Abstract",["abstrak","abstract"]],
  ["introduction","Pendahuluan","Introduction",["pendahuluan","introduction"]],
  ["methods","Metode","Methods",["metode","metode penelusuran","metode penelitian","methods","method","search methods","materials and methods","methodology"]],
  ["results","Hasil","Results",["hasil","hasil penelitian","hasil sintesis","results","result","findings"]],
  ["discussion","Pembahasan","Discussion",["pembahasan","discussion"]],
  ["conclusion","Kesimpulan","Conclusion",["kesimpulan","conclusion","conclusions"]],
  ["other","Bagian tambahan","Additional sections",["bagian tambahan","additional sections"]],
  ["declarations","Deklarasi dan informasi tambahan","Declarations",["deklarasi","declarations","deklarasi dan informasi tambahan"]],
  ["references","Referensi","References",["referensi","daftar pustaka","references","bibliography"]]
];

const authorStatements=[
  ["ethics","Persetujuan etik / Ethics approval","Nomor persetujuan, atau alasan tidak diperlukan."],
  ["contributions","Kontribusi penulis / Author contributions","Peran tiap penulis, misalnya taksonomi CRediT."],
  ["funding","Pendanaan / Funding","Sumber dana dan nomor hibah, atau nyatakan tanpa pendanaan."],
  ["conflicts","Konflik kepentingan / Competing interests","Nyatakan konflik, atau bahwa tidak ada."],
  ["data","Ketersediaan data / Data availability","Lokasi data dan kode, atau syarat aksesnya."],
  ["ai_use","Penggunaan AI / Use of AI tools","Alat AI yang dipakai, untuk apa, dan bagaimana penulis memeriksanya."]
];
function missingStatements(){
  const saved=p.methods.manuscript?.statements||{};
  return authorStatements.filter(([key])=>!String(saved[key]||"").trim()).map(([,label])=>label);
}

function splitManuscript(draft,title){
  const aliases=new Map(manuscriptParts.flatMap(([key,,,names])=>names.map(name=>[name,key])));
  const blocks={};
  let section="other";
  for(const [index,line] of draft.split("\n").entries()){
    const heading=line.trim().replace(/^#{1,6}\s+/,"").replace(/:$/,"").toLowerCase();
    if(index===0&&heading===title.toLowerCase())continue;
    if(aliases.has(heading)){
      section=aliases.get(heading);
      if(blocks[section]?.length)blocks[section].push("");
    }else (blocks[section]??=[]).push(line);
  }
  return Object.fromEntries(Object.entries(blocks).map(([key,lines])=>[key,lines.join("\n").trim()]));
}

function storeManuscriptFigure(id,caption,svg,button){
  return run(()=>saveManuscriptFigure(id,caption,svg),button);
}
async function saveManuscriptFigure(id,caption,svg){
    const project=p;
    if(teamState.enabled&&project.access_role!=="owner")throw Error("Hanya pemilik proyek yang dapat menambahkan figur.");
    const png=await manuscriptFigurePng(svg);
      if(p!==project)throw Error("Proyek sudah berubah. Buka kembali halaman figur.");
      const before=project.methods.manuscriptFigures||{};
      project.methods.manuscriptFigures={...before,[id]:{caption,png,svg}};
      try{await save();}catch(error){project.methods.manuscriptFigures=before;throw error;}
      notify("Figur disimpan untuk ekspor Word dan PDF.");
}

async function manuscriptFigurePng(svg){
    const graphic=new DOMParser().parseFromString(svg,"image/svg+xml").documentElement;
    const [, , width,height]=(graphic.getAttribute("viewBox")||"").split(/\s+/).map(Number);
    if(!(width>0&&height>0))throw Error("Ukuran figur tidak valid.");
    graphic.setAttribute("width",String(width));
    graphic.setAttribute("height",String(height));
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(graphic)],{type:"image/svg+xml"}));
    try{
      const visual=new Image();
      visual.src=url;
      await visual.decode();
      const ratio=Math.min(1400/visual.naturalWidth,1600/visual.naturalHeight);
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(visual.naturalWidth*ratio));
      canvas.height=Math.max(1,Math.round(visual.naturalHeight*ratio));
      const ctx=canvas.getContext("2d");
      ctx.fillStyle="#fff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(visual,0,0,canvas.width,canvas.height);
      const png=canvas.toDataURL("image/png").split(",")[1];
      if(!png||png.length>1000000)throw Error("Gambar melebihi batas ekspor.");
      return png;
    }finally{URL.revokeObjectURL(url);}
}

function renderManuscript(){
  const articleKind=p.methods.generation?.kind;
  const editable=!teamState.enabled||p.access_role==="owner";
  const front=p.methods.manuscript||{};
  const meta=[["title","Judul",front.title??p.name,240],["authors","Penulis / Authors",front.authors,2000],
    ["affiliation","Afiliasi",front.affiliation,3000],["keywords","Kata kunci",front.keywords,600]];
  const drafts=splitManuscript(p.draft,p.name);
  const toolbar=btn("Impor naskah","importdraft")+btn("Revisi bagian","section")+btn("Asisten penulisan","edit-excerpt")
    +btn("Usulkan draf","propose")+btn("Terjemahkan manuskrip","translate-manuscript")+btn("AI Visual Studio","go:studio")+btn("Ekspor Word","export:docx","primary")+btn("Ekspor PDF","export:pdf")+btn("Ekspor lain","research-exports");
  root.innerHTML='<div class="manuscript-workspace">'+heading("Manuskrip","Susun, tinjau, dan ekspor artikel dari proyek ini.",toolbar)
    +(editable&&articleKind?'<section class="panel stack" id="agentic-write"><h2>Penulisan fullpaper</h2>'
      +'<p>Agentic memeriksa bukti dan menulis ke kolom satu bagian sekaligus. Bagian yang sudah berisi teks dipertahankan.</p>'
      +'<form class="stack"><label class="checkline"><input type="checkbox" required> Izinkan pengiriman kutipan dan konteks naskah ke '
      +esc(catalog.provider)+'</label>'
      +'<label class="checkline"><input type="checkbox" name="expandShort" checked> Perluas bagian yang masih di bawah target panjang</label>'
      +'<div class="actions"><button class="primary" type="submit">Tulis fullpaper langsung</button>'
      +'<button type="button" class="btn" id="agentic-stop" disabled>Jeda setelah bagian ini</button></div></form>'
      +'<p role="status" id="agentic-write-status"></p><ol id="agentic-write-log"></ol></section>':"")
    +'<div class="panel stack"><h2>Identitas artikel</h2><div class="manuscript-meta">'
    +meta.map(([key,label,value,limit])=>'<label>'+esc(label)
      +(["authors","affiliation"].includes(key)?'<textarea rows="2"':"<input")
      +' data-manuscript-meta="'+key+'" maxlength="'+limit+'" '+(editable?"":"readonly")
      +(["authors","affiliation"].includes(key)?'>'+esc(value)+'</textarea>':' value="'+esc(value)+'">')+'</label>').join("")
    +'</div><p class="muted thin">Pisahkan kata kunci dengan titik koma. Untuk beberapa afiliasi, gunakan satu institusi per baris.</p></div>'
    +'<section class="panel stack"><h2>Deklarasi penulis</h2>'
      +'<p class="muted">Diminta sebagian besar jurnal dan disertakan pada ekspor Word, PDF, dan LaTeX. Tulis dalam bahasa naskah.</p>'
      +authorStatements.map(([key,label,hint])=>'<label>'+esc(label)+'<textarea rows="2" maxlength="3000" data-manuscript-statement="'+key+'" placeholder="'
        +esc(hint)+'" '+(editable?"":"readonly")+'>'+esc(front.statements?.[key])+'</textarea></label>').join("")+'</section>'
    +(articleKind==="empirical"?'<section class="panel stack"><h2>Data penelitian primer</h2>'
      +'<label>Metode yang benar-benar digunakan<textarea data-primary-evidence="methods" maxlength="14000" rows="5" '+(editable?"":"readonly")+'>'+esc(front.primaryEvidence?.methods)+'</textarea></label>'
      +'<label>Hasil analisis dari data penelitian<textarea data-primary-evidence="results" maxlength="18000" rows="6" '+(editable?"":"readonly")+'>'+esc(front.primaryEvidence?.results)+'</textarea></label></section>':"")
    +'<section class="panel stack"><h2>Figur dan tabel ekspor</h2>'
    +'<p class="muted">Tambahkan gambar dari halaman PRISMA, Bibliometrik, atau Meta-analisis. Ambil ulang gambar setelah data berubah.</p>'
    +Object.entries(p.methods.manuscriptFigures||{}).map(([key,item])=>'<div class="actions"><span>'+esc(item.caption)+'</span>'
      +(editable?'<button type="button" class="btn" data-remove-figure="'+esc(key)+'">Hapus figur</button>':'')+'</div>').join("")
    +'<label class="checkline"><input id="manuscript-appraisal-table" type="checkbox" '+(front.includeAppraisal?"checked ":"")+(editable?"":"disabled")
    +'> Sertakan tabel critical appraisal yang tersimpan</label></section>'
    +'<div class="manuscript-sections">'+manuscriptParts.map(([key,idLabel,enLabel])=>{
      const label=idLabel===enLabel?idLabel:idLabel+" / "+enLabel;
      return '<section class="panel stack"><div class="manuscript-field-head"><label for="manuscript-'+key+'">'+esc(label)+'</label>'
        +(editable&&key!=="references"?polishButton("draft","manuscript-"+key,label):"")+'</div>'
        +'<textarea id="manuscript-'+key+'" data-manuscript-part="'+key+'" rows="'+(["abstract","declarations","references"].includes(key)?4:7)+'" '
        +(editable?"":"readonly")+(key==="declarations"?' placeholder="Pendanaan, konflik kepentingan, etik, kontribusi penulis, ketersediaan data, atau ucapan terima kasih."':"")
        +'>'+esc(drafts[key])+'</textarea></section>';
    }).join("")+'</div>'
    +'<details class="panel manuscript-raw"><summary>Editor teks lengkap</summary><label>Naskah proyek<textarea class="editor" id="draft" '
    +(editable?"":"readonly")+' placeholder="Mulai menulis di sini…">'+esc(p.draft)+'</textarea></label></details>'
    +'<div class="panel actions">'+(editable?btn("Simpan naskah","savedraft","primary"):"")+btn("Riwayat revisi","versions")
    +'<span id="savestate" class="muted thin" role="status">Tersimpan</span></div>'
    +'<div class="section-head"><h2>Bukti untuk klaim</h2></div><div class="panel"><p class="muted">Periksa apakah kutipan mendukung arah klaim dan cocok dengan tabel serta narasi sumber.</p>'+(p.claims.map((c,i)=>'<p>'
      +btn(c.text,"claim:"+i,"link")+(c.stale?" · Perlu diperiksa":"")+'</p>').join("")||'<div class="empty">Klaim bersumber akan muncul setelah usulan draf diterima.</div>')
    +'</div>'+manuscriptReadiness()+'</div>';
  const editor=$("#draft");
  $("#manuscript-appraisal-table").onchange=event=>{
    p.methods.manuscript={...p.methods.manuscript,includeAppraisal:event.target.checked};
    flag();
  };
  for(const button of root.querySelectorAll("[data-remove-figure]"))button.onclick=()=>run(async()=>{
    const before=p.methods.manuscriptFigures;
    const figures={...before};
    delete figures[button.dataset.removeFigure];
    p.methods.manuscriptFigures=figures;
    try{await save();}catch(error){p.methods.manuscriptFigures=before;throw error;}
    render();
  },button);
  const inputs=[...root.querySelectorAll("[data-manuscript-part]")];
  const english=["en","en-us","en-gb","english","inggris","bahasa inggris"].includes(String(p.language).trim().toLowerCase());
  const flag=()=>{
    pending=true;
    $("#savestate").textContent="Perubahan belum disimpan";
    $("#manuscript-readiness").outerHTML=manuscriptReadiness();
  };
  const changeDraft=()=>{
    const before=p.draft;
    p.draft=editor.value;
    p.claims.filter(claim=>before.includes(claim.text)&&!p.draft.includes(claim.text)).forEach(claim=>claim.stale=true);
    flag();
  };
  editor.oninput=()=>{
    const parsed=splitManuscript(editor.value,p.name);
    for(const field of inputs)field.value=parsed[field.dataset.manuscriptPart]||"";
    changeDraft();
  };
  for(const field of root.querySelectorAll("[data-primary-evidence]"))field.oninput=()=>{
    const meta=p.methods.manuscript||{};
    p.methods.manuscript={...meta,primaryEvidence:{...meta.primaryEvidence,[field.dataset.primaryEvidence]:field.value}};
    flag();
  };
  for(const field of root.querySelectorAll("[data-manuscript-meta]"))field.oninput=()=>{
    p.methods.manuscript={...p.methods.manuscript,[field.dataset.manuscriptMeta]:field.value};
    flag();
  };
  for(const field of root.querySelectorAll("[data-manuscript-statement]"))field.oninput=()=>{
    const meta=p.methods.manuscript||{};
    p.methods.manuscript={...meta,statements:{...meta.statements,[field.dataset.manuscriptStatement]:field.value}};
    flag();
  };
  for(const field of inputs){
    field.oninput=()=>{
      const values=new Map(inputs.map(item=>[item.dataset.manuscriptPart,item.value.trim()]));
      editor.value=manuscriptParts.filter(([key])=>values.get(key)).map(([key,idLabel,enLabel])=>
        "# "+(english?enLabel:idLabel)+"\n\n"+values.get(key)).join("\n\n");
      changeDraft();
    };
    bindDraftPolish(field,root.querySelector('[data-polish-target="'+field.id+'"]'));
  }
  bindAgenticWriter(english);
}
let agenticAnchor;
function clearAgenticPoint(){
  agenticAnchor?.classList.remove("agentic-active-field");
  agenticAnchor=null;
  $("#agentic-pointer")?.remove();
  const jump=$("#override-jump");
  if(jump)jump.disabled=true;
  const reading=$("#override-reading");
  if(reading)reading.hidden=true;
}
function showAgentReading(label, pages){
  const reading=$("#override-reading");
  if(!reading)return;
  reading.hidden=false;
  reading.querySelector("summary").textContent=label;
  const pick=reading.querySelector("select"), body=reading.querySelector("pre");
  pick.replaceChildren(...pages.map(([name],index)=>new Option(name,String(index))));
  pick.parentElement.hidden=pages.length<2;
  const draw=()=>{body.textContent=pages[Number(pick.value)]?.[1]||"Teks belum tersedia.";body.scrollTop=0;};
  pick.onchange=draw;
  draw();
}
function agenticPoint(target, action, detail){
  if(!target?.isConnected)return;
  clearAgenticPoint();
  agenticAnchor=target.closest(".panel")&&target.matches("textarea")?target.closest(".panel"):target;
  agenticAnchor.classList.add("agentic-active-field");
  const jump=$("#override-jump");
  if(jump)jump.disabled=false;
  const marker=document.createElement("span");
  marker.id="agentic-pointer";
  marker.setAttribute("aria-hidden","true");
  marker.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 2l17 10-8 2-4 7z" fill="currentColor" stroke="white"/></svg>'
    +'<span>'+esc("Litreva · "+action)+'</span>';
  marker.title=detail;
  reportOverrideActivity(action,detail);
  overrideLog("override.activity",action,detail);
  target.insertAdjacentElement(target.matches("textarea")?"beforebegin":"afterend",marker);
}
function bindAgenticWriter(english){
  const panel=$("#agentic-write");
  if(!panel)return;
  const form=panel.querySelector("form"), status=$("#agentic-write-status"), log=$("#agentic-write-log"), stop=$("#agentic-stop");
  const fields=[...root.querySelectorAll("[data-manuscript-part], [data-manuscript-meta], [data-manuscript-statement], [data-primary-evidence], #draft")];
  const order=["introduction","methods","results","discussion","conclusion","abstract"];
  let pause=false;
  stop.onclick=()=>{pause=true;stop.disabled=true;status.textContent="Menjeda setelah bagian ini tersimpan.";};
  form.runAgenticWriter=async(shouldStop=()=>false,expandShort=false)=>{
      if(!catalog.ai)throw Error("Aktifkan penyedia AI di Pengaturan.");
      if(pending)await save();
      const session=p, initial=p.draft, missing=[], short=[], stale=[];
      const fingerprint=agenticSourceKey({pages:[p.question,JSON.stringify(p.methods.searches||[]),
        JSON.stringify(p.methods.agentic?.screening||{}),JSON.stringify(p.methods.agentic?.unavailable||{}),
        JSON.stringify(p.official_decisions||{}),JSON.stringify(p.methods.screen||{}),
        JSON.stringify(p.methods.aiAppraisal||[]),JSON.stringify(p.methods.appraisals||[]),JSON.stringify(p.methods.meta||{}),
        JSON.stringify(p.methods.graph||{}),JSON.stringify(p.methods.manuscript?.primaryEvidence||{}),
        JSON.stringify(p.cells)]},"full");
      pause=false;
      stop.disabled=false;
      log.replaceChildren();
      status.textContent="Memeriksa bagian yang belum ditulis.";
      for(const field of fields)field.readOnly=true;
      try{
        await refreshTeamDecisions();
        if(p!==session||!panel.isConnected)return;
        const kind=p.methods.generation?.kind;
        const flow=["systematic","scoping","meta"].includes(kind)?projectPrismaFlow(p.methods.prisma||{}):null;
        const emptyReview=flow?.screened>0&&!flow.reportsIncluded;
        if(flow&&(flow.awaitingScreen||flow.awaitingFull))
          throw Error("Masih ada "+flow.awaitingScreen+" rekaman dan "+flow.awaitingFull+" laporan yang menunggu keputusan seleksi.");
        let draftChecked=false;
        for(const key of order){
          if(p!==session||!panel.isConnected||pause||shouldStop())break;
          const field=$("#manuscript-"+key);
          const priorWords=manuscriptWords(field.value);
          const minimum=emptyReview?0:fullpaperWordTargets[key];
          const previousKey=p.methods.manuscript?.agenticSections?.[key];
          const changed=!!previousKey&&previousKey!==fingerprint;
          if(priorWords&&(!expandShort||(!emptyReview&&!changed&&priorWords>=minimum))){
            if(changed)stale.push(key);
            if(minimum&&priorWords<minimum)short.push(key);
            const heading=manuscriptParts.find(part=>part[0]===key)[english?2:1];
            overrideLog("manuscript.section.kept",heading,"Menggunakan teks yang sudah tersimpan.");
            continue;
          }
          const [,idHeading,enHeading]=manuscriptParts.find(part=>part[0]===key);
          const heading=english?enHeading:idHeading;
          status.textContent="Membaca bukti untuk "+heading+"…";
          agenticPoint(field,"Membaca bukti",heading);
          const excerpts=p.cells.filter(cell=>cell.quote).slice(0,20).map(cell=>{
            const paper=p.papers.find(item=>item.id===cell.paper_id);
            return [(paper?.title||cell.column)+" · "+(cell.page?"halaman "+cell.page:"abstrak"),cell.quote];
          });
          if(excerpts.length)showAgentReading("Cuplikan matriks untuk "+heading,excerpts);
          field.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
          const proposal=await json("/api/propose",payload({section:heading,agentic_live:true,consent:true}));
          if(p!==session||!panel.isConnected)break;
          draftChecked=true;
          const parsed=splitManuscript(proposal.text,p.name), content=parsed[key]||"";
          if(!content||/^(Evidence needed\.|Perlu bukti tambahan\.)$/i.test(content.trim())){
            missing.push(heading);
            overrideLog("manuscript.section.pending",heading,"Bukti tambahan diperlukan.");
            log.insertAdjacentHTML("beforeend","<li>"+esc(heading)+" · bukti tambahan diperlukan</li>");
            continue;
          }
          const length=manuscriptWords(content);
          if(minimum&&length<minimum){
            short.push(heading);
            overrideLog("manuscript.section.short",heading,length+" kata, target minimum "+minimum+".");
          }
          if(priorWords&&length<=priorWords&&!emptyReview&&!changed){
            log.insertAdjacentHTML("beforeend","<li>"+esc(heading)+" · draf yang lebih panjang tetap disimpan</li>");
            continue;
          }
          const refs=$("#manuscript-references");
          const currentRefs=refs.value.split("\n").filter(Boolean);
          const newRefs=(parsed.references||"").split("\n").filter(Boolean);
          if(newRefs.some(line=>currentRefs.some(old=>old.split("]")[0]===line.split("]")[0]&&old!==line)))
            throw Error("Nomor sitasi bertabrakan dengan daftar referensi yang sudah ada. Rekonsiliasi sitasi sebelum melanjutkan.");
          status.textContent="Menulis "+heading+"…";
          agenticPoint(field,"Menulis",heading);
          const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
          const step=Math.max(6,Math.ceil(content.length/110));
          for(let end=step;!reduced&&end<content.length;end+=step){
            if(p!==session||!panel.isConnected)return;
            field.value=content.slice(0,end);
            field.scrollTop=field.scrollHeight;
            await new Promise(resolve=>setTimeout(resolve,24));
          }
          if(p!==session||!panel.isConnected)return;
          field.value=content;
          refs.value=[...new Set([...currentRefs,...newRefs])].join("\n");
          field.dispatchEvent(new Event("input"));
          const addedHistory=!log.querySelector("[data-written]");
          if(addedHistory)session.history.push({text:initial,at:new Date().toISOString()});
          session.claims.push(...(proposal.claims||[]));
          session.methods.manuscript??={};
          session.methods.manuscript.agenticSections={...session.methods.manuscript.agenticSections,[key]:fingerprint};
          const count=(proposal.claims||[]).length;
          session.ai_history.push({at:new Date().toISOString(),action:"Agentic · "+heading,model:proposal.source});
          await save();
          if(!panel.isConnected)return;
          $("#savestate").textContent="Tersimpan";
          const readiness=$("#manuscript-readiness");
          if(readiness)readiness.outerHTML=manuscriptReadiness();
          overrideLog("manuscript.section.saved",heading,count+" tautan bukti tersimpan.");
          log.insertAdjacentHTML("beforeend",'<li data-written>'+esc(heading)+" · "+length+" kata · tersimpan · "+count+" tautan bukti</li>");
        }
        if(flow&&draftChecked&&!pause&&!shouldStop()&&p===session&&panel.isConnected){
          status.textContent="Menyiapkan figur ekspor…";
          agenticPoint(status,"Menyiapkan figur","PRISMA 2020 dan forest plot jika tersedia");
          await saveManuscriptFigure("prisma","PRISMA 2020 · "+flow.studiesIncluded+" studi disertakan",flowSvg(flow));
          const meta=p.methods.meta, result=meta?.result;
          if(result&&p.methods.generation?.kind==="meta"){
            const rows=[...result.rows,{label:english?"Pooled":"Gabungan",...result.summary,aggregate:true}];
            await saveManuscriptFigure("meta-0",meta.outcome+" · Forest plot",metaSvg("Forest plot",rows,result,"Forest plot"));
          }
          log.insertAdjacentHTML("beforeend","<li>Figur tersedia untuk ekspor Word dan PDF.</li>");
        }
        if(panel.isConnected&&!pause&&!shouldStop()){
          const draftStatus=emptyReview?"selection_report":missing.length||stale.length||short.length?"incomplete_draft":"review_draft";
          session.methods.manuscript={...session.methods.manuscript,overrideStatus:draftStatus};
          await save();
        }
        if(panel.isConnected)status.textContent=(pause||shouldStop())?"Dijeda. Jalankan kembali untuk mengisi bagian yang tersisa.":
          missing.length?"Perlu bukti tambahan untuk "+missing.join(", ")+".":stale.length?
          "Ada bagian yang perlu diperbarui karena bukti berubah. Aktifkan opsi perluas bagian.":short.length?
          short.length+" bagian masih di bawah target panjang. Periksa rincian kata dan ketersediaan bukti.":
          emptyReview?"Laporan seleksi tersimpan. Tidak ada studi yang disertakan dalam sintesis.":
          "Bagian IMRAD terisi. Periksa figur, deklarasi, sitasi, dan checklist jurnal.";
      }catch(error){
        if(panel.isConnected)status.textContent=error.message;
        throw error;
      }finally{
        clearAgenticPoint();
        stop.disabled=true;
        form.querySelector('input[required][type="checkbox"]').checked=false;
        for(const field of fields)field.readOnly=false;
      }
  };
  form.onsubmit=event=>{
    event.preventDefault();
    run(()=>form.runAgenticWriter(undefined,form.elements.expandShort?.checked),event.submitter);
  };
}
let aiSoundContext;
function aiSoundControl(){
  return '<label class="checkline ai-sound-control"><input type="checkbox" data-ai-sound '+
    (localStorage.getItem("litreva-ai-sound")==="off"?"":"checked")+'> Suara saat AI selesai</label>';
}
function unlockAiSound(){
  if(localStorage.getItem("litreva-ai-sound")==="off"||!window.AudioContext)return;
  try{
    aiSoundContext??=new AudioContext();
    if(aiSoundContext.state==="suspended")void aiSoundContext.resume().catch(()=>{});
  }catch{}
}
document.addEventListener("pointerdown",unlockAiSound,{passive:true,capture:true});
document.addEventListener("keydown",unlockAiSound,{capture:true});
document.addEventListener("change",event=>{
  if(!event.target.matches("[data-ai-sound]"))return;
  const enabled=event.target.checked;
  localStorage.setItem("litreva-ai-sound",enabled?"on":"off");
  for(const input of document.querySelectorAll("[data-ai-sound]"))input.checked=enabled;
  if(enabled)unlockAiSound();
});
function playAiCompletion(){
  if(localStorage.getItem("litreva-ai-sound")==="off"||aiSoundContext?.state!=="running")return;
  try{
    const start=aiSoundContext.currentTime;
    [523.25,659.25].forEach((frequency,index)=>{
      const osc=aiSoundContext.createOscillator(), gain=aiSoundContext.createGain();
      const at=start+index*.075;
      osc.frequency.value=frequency;
      gain.gain.setValueAtTime(.0001,at);
      gain.gain.exponentialRampToValueAtTime(.045,at+.012);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.14);
      osc.connect(gain);
      gain.connect(aiSoundContext.destination);
      osc.start(at);
      osc.stop(at+.15);
    });
  }catch{}
}

const visualNames={slides:"AI Slides",figure:"AI Figures",poster:"AI Poster"};
function visualFigureSvg(visual){
  const wrap=(text,max)=>{
    const lines=[];
    for(const word of text.split(/\s+/u)){
      if(lines.length&&lines.at(-1).length+word.length+1<=max)lines[lines.length-1]+=" "+word;
      else lines.push(word);
    }
    return lines;
  };
  const text=(lines,x,y,size,weight)=>lines.map((line,index)=>
    '<text x="'+x+'" y="'+(y+index*23)+'" fill="#1f2937" font-size="'+size+'" font-weight="'+weight+'">'+esc(line)+'</text>').join("");
  const heading=wrap(visual.title,72);
  let y=42+heading.length*23;
  let body=text(heading,44,38,23,700);
  visual.items.forEach((item,index)=>{
    const lines=item.points.flatMap(point=>wrap(point,94));
    if(item.refs.length)lines.push("Referensi: "+item.refs.join(", "));
    const height=65+lines.length*23;
    if(index)body+='<path d="M450 '+(y-22)+'v18m-5 -5 5 5 5 -5" fill="none" stroke="#047a6b" stroke-width="2"/>';
    body+='<rect x="44" y="'+y+'" width="812" height="'+height+'" fill="#f8fafc" stroke="#047a6b"/>'
      +'<rect x="44" y="'+y+'" width="6" height="'+height+'" fill="#10b981"/>'
      +text([item.title],65,y+30,21,700)+text(lines,65,y+57,17,400);
    y+=height+22;
  });
  if(visual.sources.length){
    const lines=visual.sources.flatMap(row=>wrap("["+row.id+"] "+row.title+(row.doi?" · DOI "+row.doi:""),96));
    body+=text(lines,44,y+10,15,400);
    y+=lines.length*23+22;
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 '+y+'" role="img" aria-label="'+esc(visual.title)
    +'" font-family="'+litrevaFontFamily()+'"><rect width="900" height="'+y+'" fill="white"/>'+body+'</svg>';
}
function renderVisualStudio(){
  const owner=!teamState.enabled||p.access_role==="owner";
  root.innerHTML=heading("AI Visual Studio","Buat slide, figur konseptual, atau poster dari manuskrip dan Pustaka proyek.",btn("Manuskrip","go:draft"))
    +'<form id="visual-studio" class="panel stack"><div class="grid"><label>Keluaran<select name="kind">'
    +generationOptions(visualNames,"slides")+'</select></label><label id="studio-slide-count">Slide isi<input name="size" type="number" min="4" max="12" value="6"></label></div>'
    +'<label>Fokus atau audiens (opsional)<textarea name="instruction" maxlength="800" rows="3"></textarea></label>'
    +aiSoundControl()
    +'<label class="checkline"><input type="checkbox" name="consent" required> Izinkan penggunaan naskah dan metadata oleh '+esc(catalog.provider||"penyedia AI")+'</label>'
    +'<div class="actions"><button type="submit" class="primary" '+(owner&&catalog.ai?"":"disabled")+'>Buat dengan AI</button>'
    +(catalog.ai?"":btn("Atur penyedia AI","provider"))+'</div><p id="studio-status" role="status"></p></form><section id="studio-preview" aria-label="Pratinjau keluaran"></section>';
  const form=$("#visual-studio"), preview=$("#studio-preview");
  function draw(){
    const kind=form.elements.kind.value;
    $("#studio-slide-count").hidden=kind!=="slides";
    form.elements.size.disabled=kind!=="slides";
    const visual=p.methods.aiVisuals?.[kind];
    if(!visual){
      preview.replaceChildren();
      return;
    }
    const svg=kind==="figure"?visualFigureSvg(visual):"";
    preview.innerHTML='<section class="panel stack"><h2>'+esc(visual.title)+'</h2>'
      +(visual.authors?'<p>'+esc(visual.authors)+'</p>':"")
      +(svg?'<div class="review-chart">'+svg+'</div>':'<div class="studio-cards">'+visual.items.map(item=>'<article class="panel stack"><h3>'+esc(item.title)+'</h3><ul>'
        +item.points.map(point=>'<li>'+esc(point)+'</li>').join("")+'</ul>'
        +(item.refs.length?'<p class="muted thin">Referensi '+esc(item.refs.join(", "))+'</p>':"")+'</article>').join("")+'</div>')
      +(visual.sources.length?'<details><summary>Referensi</summary><ul>'+visual.sources.map(row=>'<li>'+esc("["+row.id+"] "+row.title+(row.doi?" · DOI "+row.doi:""))+'</li>').join("")+'</ul></details>':"")
      +'<div class="actions"><button type="button" class="primary" id="studio-download">'+(kind==="slides"?"Unduh PowerPoint":kind==="poster"?"Unduh poster PDF":"Unduh SVG")+'</button>'
      +(svg&&owner?'<button type="button" class="btn" id="studio-attach">Tambahkan figur ke manuskrip</button>':"")+'</div></section>';
    const download=$("#studio-download");
    download.onclick=()=>run(async()=>{
      if(svg)return reviewDownload("litreva-figur.svg",svg,"image/svg+xml");
      const response=await req("/api/export/visual",payload({kind}));
      const href=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");
      link.href=href;link.download=kind==="slides"?"litreva-slides.pptx":"litreva-poster.pdf";link.click();
      setTimeout(()=>URL.revokeObjectURL(href),1000);
    },download);
    const attach=$("#studio-attach");
    if(attach)attach.onclick=()=>storeManuscriptFigure("ai-studio",visual.title,svg,attach);
  }
  form.elements.kind.onchange=draw;
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      if(pending)await save();
      const project=p, kind=form.elements.kind.value, status=$("#studio-status");
      status.textContent="Menyusun "+visualNames[kind]+" dari data proyek…";
      try{
        const result=await json("/api/generate/visual",payload({kind,size:form.elements.size.valueAsNumber,
          instruction:form.elements.instruction.value,consent:form.elements.consent.checked}));
        if(p!==project||!form.isConnected)return;
        const previous=p.methods.aiVisuals;
        p.methods.aiVisuals={...previous,[kind]:result};
        try{await save();}catch(error){p.methods.aiVisuals=previous;throw error;}
        form.elements.kind.value=kind;
        draw();
        status.textContent="Tersimpan. Periksa isi dan sitasi sebelum menggunakan hasilnya.";
      }catch(error){status.textContent=error.message;throw error;}
    },event.submitter);
  };
  draw();
}

const agentTraceRoutes = new Map([
  ["/api/translate/manuscript","Terjemahan manuskrip"],["/api/generate/visual","AI Visual Studio"],["/api/generate/revelation","Revelation"],["/api/generate/plan","Rancang protokol"],["/api/generate/polish","Rapikan teks"],
  ["/api/generate/project","Siapkan proyek"],["/api/screening-ai","Seleksi studi"],["/api/screening-ai/batch","Seleksi judul dan abstrak per batch"],["/api/appraisal","Risiko bias"],
  ["/api/extract","Ekstraksi bukti"],["/api/propose","Tulis manuskrip"],["/api/revise-excerpt","Revisi manuskrip"],
  ["/api/ask-papers","Tanya artikel"],["/api/visual-proposal","Ekstraksi visual"],["/api/detect","AI Detector"],
  ["/api/semantic/index","Indeks semantik"],["/api/semantic/query","Pencarian semantik"]
]);
const conditionalTraceRoutes = new Set(["/api/generate/plan","/api/generate/project","/api/extract","/api/propose"]);
const agentTraceEvents=[];
let agentRequests=0, agentTraceTotal=0;
function drawAgentTrace(out){
  if(!out)return;
  const available=out.dataset.from===undefined?agentTraceEvents.length:agentTraceTotal-Number(out.dataset.from);
  const top=out.scrollTop;
  const pinned=out.scrollHeight-top-out.clientHeight<24;
  out.textContent=available>0?agentTraceEvents.slice(-available).join("\n"):"";
  out.scrollTop=pinned?out.scrollHeight:top;
}
function overrideLog(code,action,detail=""){
  const monitor=$("#agent-override-monitor");
  if(!monitor||!document.body.classList.contains("agent-override-active"))return;
  const message=(detail?action+" — "+detail:action).replace(/\s+/g," ").slice(0,360);
  if(monitor.dataset.lastEvent===code+message)return;
  monitor.dataset.lastEvent=code+message;
  logAgentEvent(code,message);
}
function logAgentEvent(code,message,at=new Date().toISOString(),tag=""){
  const time=at.slice(11,23);
  agentTraceEvents.push(time+" "+(tag?"["+tag+"] ":"")+code+" · "+message);
  agentTraceTotal++;
  if(agentTraceEvents.length>200)agentTraceEvents.shift();
  drawAgentTrace($("#agent-trace-output"));
  drawAgentTrace($("#override-trace-output"));
}
function initAgentTrace(){
  if($("#agent-trace-bar"))return;
  const bar=document.createElement("div");
  bar.id="agent-trace-bar";
  bar.setAttribute("aria-hidden","true");
  document.body.append(bar);
  const consolePanel=document.createElement("details");
  consolePanel.id="agent-trace-console";
  consolePanel.innerHTML='<summary>Log AI <span id="agent-trace-count"></span></summary>'
    +'<pre id="agent-trace-output" tabindex="0" aria-label="Log proses AI"></pre>'
    +'<small>Waktu UTC · hingga 200 kejadian terakhir dalam tab ini</small>'+aiSoundControl();
  document.body.append(consolePanel);
  consolePanel.ontoggle=()=>drawAgentTrace($("#agent-trace-output"));
}
function beginAgentTrace(url,data){
  const label=agentTraceRoutes.get(url);
  if(!label||!data||conditionalTraceRoutes.has(url)&&data.ai!==true&&data.consent!==true)return null;
  initAgentTrace();
  const token=crypto.randomUUID().replaceAll("-",""), tag=token.slice(0,6), start=performance.now();
  let cursor=0, timer, request;
  function updateActivity(delta){
    agentRequests+=delta;
    document.body.classList.toggle("agent-ai-processing",agentRequests>0);
    $("#agent-trace-count").textContent=agentRequests?"· "+agentRequests+" aktif":"";
  }
  async function pull(){
    if(request)return request;
    request=(async()=>{
      try{
        const result=await fetch("/api/ai-trace",{headers:{"X-Litreva-Trace":token},cache:"no-store",
          signal:AbortSignal.timeout(2800)});
        if(!result.ok)return;
        const body=await result.json();
        for(const event of body.events||[]){
          if(event.seq<=cursor)continue;
          cursor=event.seq;
          logAgentEvent(event.code,event.message,event.at,tag);
        }
      }catch{
        // Browser-only deployments and interrupted polls still retain client request/completion events.
      }finally{request=null;}
    })();
    return request;
  }
  updateActivity(1);
  logAgentEvent("request.start","POST "+url+" · "+label,undefined,tag);
  timer=setInterval(()=>{void pull();},750);
  return {token,async finish(status){
    clearInterval(timer);
    updateActivity(-1);
    const done=performance.now()-start;
    if(request)await request;
    if(status)await pull();
    if(status>=200&&status<300)playAiCompletion();
    logAgentEvent(status>=200&&status<300?"request.done":"request.error",
      (status?"HTTP "+status:"Koneksi gagal")+" · "+Math.round(done)+" ms",undefined,tag);
  }};
}
function reportOverrideActivity(action, detail=""){
  const monitor=$("#agent-override-monitor");
  if(!monitor)return;
  monitor.querySelector("[role=status]").textContent=action;
  monitor.querySelector(".override-detail").textContent=detail;
}
function overrideProviderProblem(error){
  return error.status===429||/penyedia ai (?:belum|tidak dapat|mengembalikan http)|aktifkan penyedia ai|codex (?:cli|gagal|tidak dapat)|batas penggunaan codex/i.test(error.message);
}
function readOverrideCheckpoint(id){
  try{return JSON.parse(localStorage.getItem("litreva-override-checkpoint:"+id)||"null");}catch{return null;}
}
async function startAgentOverride(options, resume=null){
  if(pending)await save();
  const projectId=resume?.projectId||p.id;
  const requester=document.activeElement;
  const checkpointKey="litreva-override-checkpoint:"+projectId;
  catalog=await json("/api/projects");
  const current=await json("/api/project/"+projectId);
  p=current;
  localStorage.setItem("litrevaProject",projectId);
  const shell=$(".shell");
  $("#agent-override-monitor")?.remove();
  const monitor=document.createElement("section");
  monitor.id="agent-override-monitor";
  monitor.setAttribute("aria-label","Monitor Litreva Agent Override");
  monitor.innerHTML='<div class="override-orb" aria-hidden="true"></div><div class="override-copy">'
    +'<strong>Litreva Agent Override</strong><div class="override-display-controls">'
    +'<label>Ukuran monitor <select class="override-size"><option value="compact">Ringkas</option>'
    +'<option value="standard">Standar</option><option value="wide">Lebar</option></select></label>'
    +'<label class="checkline override-transparency"><input type="checkbox"> Panel transparan</label>'
    +'<button type="button" class="override-hide" aria-controls="override-content">Sembunyikan</button></div>'+aiSoundControl()
    +'<div id="override-content"><p class="override-stage"></p><p role="status"></p><p class="override-detail"></p>'
    +'<button type="button" id="override-jump" class="btn" disabled>Ke kursor agen</button>'
    +'<details id="override-reading" open hidden><summary>Bahan bacaan</summary>'
    +'<label>Bagian sumber <select aria-label="Bagian sumber"></select></label><pre tabindex="0"></pre></details>'
    +'<div class="override-recovery" hidden><a class="btn override-fix-link" hidden></a>'
    +'<button type="button" class="btn override-fix-provider" hidden>Buka Pengaturan Penyedia AI</button>'
    +'<button type="button" class="primary override-resume">Lanjutkan</button>'
    +'<button type="button" class="btn override-continue-available" hidden>Lanjutkan dengan laporan yang tersedia</button></div>'
    +'<details class="override-log" open><summary>Log proses real-time</summary><pre id="override-trace-output" tabindex="0" aria-label="Log proses Override, dapat digulir"></pre>'
    +'<div class="override-log-actions"><small>UTC · 200 kejadian terakhir</small><button type="button" class="override-latest">Ke log terbaru ↓</button></div></details>'
    +'<details><summary>Riwayat sesi</summary><ol></ol></details></div></div>'
    +'<button type="button" class="override-stop"><span aria-hidden="true">Ⅱ</span> Jeda agen</button>'
    +'<button type="button" class="override-show" aria-controls="override-content" aria-expanded="false" hidden>'
    +'<span aria-hidden="true">◈</span> Tampilkan Agent Override</button>';
  document.body.append(monitor);
  const terminal=$("#override-trace-output");
  terminal.dataset.from=String(resume?.from??agentTraceTotal);
  $("#override-jump").onclick=()=>{
    if(agenticAnchor?.isConnected)agenticAnchor.scrollIntoView({block:"center",
      behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  };
  drawAgentTrace(terminal);
  monitor.querySelector(".override-latest").onclick=()=>{terminal.scrollTop=terminal.scrollHeight;terminal.focus();};
  const stop=monitor.querySelector(".override-stop"), history=monitor.querySelector("ol");
  const stageLabel=monitor.querySelector(".override-stage");
  const recovery=monitor.querySelector(".override-recovery"), fixLink=monitor.querySelector(".override-fix-link");
  const fixProvider=monitor.querySelector(".override-fix-provider"), continueButton=monitor.querySelector(".override-resume");
  const continueAvailable=monitor.querySelector(".override-continue-available");
  continueAvailable.onclick=()=>run(()=>startAgentOverride({...options,finalizeUnretrieved:"on"},{
    projectId,from:Number(terminal.dataset.from),history:[...history.children].map(item=>item.textContent)
  }),continueAvailable);
  for(const entry of resume?.history||[]){
    const row=document.createElement("li");
    row.textContent=entry;
    history.append(row);
  }
  const size=monitor.querySelector(".override-size");
  const hide=monitor.querySelector(".override-hide"), show=monitor.querySelector(".override-show");
  const transparency=monitor.querySelector(".override-transparency input");
  transparency.checked=localStorage.getItem("litreva-override-transparent")==="1";
  monitor.toggleAttribute("data-transparent",transparency.checked);
  transparency.onchange=()=>{
    monitor.toggleAttribute("data-transparent",transparency.checked);
    localStorage.setItem("litreva-override-transparent",transparency.checked?"1":"0");
  };
  const savedSize=localStorage.getItem("litreva-override-size");
  size.value=["compact","standard","wide"].includes(savedSize)?savedSize:"standard";
  monitor.dataset.size=size.value;
  size.onchange=()=>{
    monitor.dataset.size=size.value;
    localStorage.setItem("litreva-override-size",size.value);
  };
  hide.onclick=()=>{
    monitor.dataset.collapsed="true";
    show.hidden=false;
    show.focus();
  };
  show.onclick=()=>{
    delete monitor.dataset.collapsed;
    show.hidden=true;
    drawAgentTrace(terminal);
    hide.focus();
  };
  let stopped=false, problem=false, editOptions=false, failureRoute="overview";
  function recoveryFor(route,label){
    recovery.hidden=false;
    fixProvider.hidden=route!=="provider";
    fixLink.hidden=route==="provider";
    if(route!=="provider"){
      fixLink.href=workspacePages.includes(route)?"#"+route:"#project/"+encodeURIComponent(projectId)+"/"+route;
      fixLink.textContent=label||"Buka "+(labels[route]||"Overview");
      fixLink.onclick=event=>{
        if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        run(async()=>{
          await loadRoute(fixLink.hash);
          if(route==="overview"){
            const form=$("#agent-override-launch");
            if(form){
              form.elements.framework.value=options.framework||"";
              form.elements.outcome.value=options.outcome||form.elements.outcome.value;
              if(form.elements.narrativeReason)form.elements.narrativeReason.value=options.narrativeReason||form.elements.narrativeReason.value;
              form.elements.expandShort.checked=options.expandShort==="on";
              editOptions=true;
            }
          }
          root.focus({preventScroll:false});
        });
      };
    }
  }
  function block(route, title, detail, label){
    problem=true;
    note(title,detail);
    recoveryFor(route,label);
  }
  fixProvider.onclick=()=>run(providerForm,fixProvider);
  continueButton.onclick=()=>run(async()=>{
    const form=editOptions&&p?.id===projectId?$("#agent-override-launch"):null;
    const updated=form?{...options,...Object.fromEntries(new FormData(form))}:options;
    if(form&&!form.elements.expandShort?.checked)delete updated.expandShort;
    await startAgentOverride(updated,{projectId,from:Number(terminal.dataset.from),
      history:[...history.children].map(item=>item.textContent)});
  },continueButton);
  const shouldStop=()=>stopped||p?.id!==projectId;
  const pause=()=>{
    stopped=true;
    stop.disabled=true;
    stop.textContent="Menjeda…";
    overrideLog("override.pause.requested","Jeda diminta","Langkah aktif diselesaikan terlebih dahulu.");
    reportOverrideActivity("Menjeda setelah langkah aktif","Hasil yang sudah tersimpan tersedia saat mode dilanjutkan.");
  };
  function onEscape(event){
    if(event.key==="Escape"){event.preventDefault();pause();}
  }
  function note(action, detail=""){
    reportOverrideActivity(action,detail);
    const item=document.createElement("li");
    item.textContent=detail?action+" · "+detail:action;
    history.append(item);
    localStorage.setItem(checkpointKey,JSON.stringify({options,last:item.textContent}));
    logAgentEvent("override.stage",detail?action+" — "+detail:action);
  }
  function open(route, action, detail){
    failureRoute=route;
    showRoute(route);
    window.scrollTo(0,0);
    stageLabel.textContent=action;
    note(action,detail);
  }
  async function stage(kind, label, input){
    open("overview",label);
    failureRoute=({abstract:"screening",full:"screening",appraisal:"aiappraisal",extract:"matrix"})[kind]||"overview";
    const result=await $("#agentic-stage").runAgenticStage(kind,shouldStop,input,true);
    if(result?.errors)throw Error(result.errors+" item perlu diperiksa. "+result.firstError);
  }
  const state=()=>projectPrismaFlow(p.methods.prisma||{});
  stop.onclick=pause;
  stop.focus();
  document.body.classList.add("agent-override-active");
  shell.inert=true;
  document.addEventListener("keydown",onEscape);
  try{
    if(resume)note("Override dilanjutkan","Memeriksa kembali pekerjaan yang sudah tersimpan.");
    if(!catalog.ai){
      block("provider","Penyedia AI belum aktif","Pilih penyedia AI, simpan pengaturannya, lalu klik Lanjutkan.");
      return;
    }
    const search=p.methods.discoverySession;
    if(search&&Object.keys(search.next||{}).length){
      open("search","Menelusuri basis data",search.sources.join(", "));
      const result=await $("#discovery-form").runAgenticSearch(shouldStop,true);
      if(shouldStop())return;
      if(Object.keys(result.errors).length||result.remaining.length){
        block("search","Pencarian perlu ditinjau",Object.keys(result.errors).join(", ")||"Masih ada halaman dari basis data.","Buka Litreva Search");
        return;
      }
    }
    if(p.methods.generation?.kind==="bibliometric"){
      open("maps","Menghitung jaringan bibliometrik","Menggunakan korpus Pustaka dan pengaturan jaringan proyek.");
      const form=$("#lm-map-form");
      agenticPoint(form.querySelector('button[type="submit"],button'),"Menghitung jaringan","Menghitung simpul dan hubungan dari metadata");
      const graph=await form.calculateNetwork();
      if(shouldStop())return;
      const svg=$("#lm-graph svg");
      if(!svg)throw Error("Jaringan tidak memiliki simpul pada pengaturan saat ini. Periksa metadata dan ambang simpul.");
      await saveManuscriptFigure("bibliometrics","Bibliometrik · "+graph.corpus.length+" publikasi · "+
        graph.nodes.length+" simpul · "+graph.edges.length+" hubungan",new XMLSerializer().serializeToString(svg));
      overrideLog("bibliometrics.graph.saved","Peta tersimpan",graph.corpus.length+" publikasi · "+graph.nodes.length+" simpul · "+graph.edges.length+" hubungan");
      if(shouldStop())return;
      open("draft","Menulis manuskrip bibliometrik","Menggunakan korpus, riwayat pencarian, dan jaringan yang dihitung.");
      await $("#agentic-write form").runAgenticWriter(shouldStop,options.expandShort==="on");
      if(!shouldStop()){
        const status=$("#agentic-write-status").textContent;
        if(status.startsWith("Bagian IMRAD terisi"))note("Penulisan bibliometrik selesai untuk sesi ini",status);
        else block("draft","Manuskrip bibliometrik masih perlu diperiksa",status);
      }
      return;
    }
    const kind=p.methods.generation?.kind;
    if(["narrative","empirical"].includes(kind)){
      open("draft","Menyusun manuskrip",kind==="empirical"?"Menggunakan metode dan hasil primer yang dicatat penulis.":"Menggunakan bukti yang tersimpan di matriks.");
      await $("#agentic-write form").runAgenticWriter(shouldStop,options.expandShort==="on");
      if(!shouldStop()){
        const status=$("#agentic-write-status").textContent;
        if(status.startsWith("Bagian IMRAD terisi"))note("Draf siap ditinjau",status);
        else block("draft","Manuskrip masih perlu diperiksa",status);
      }
      return;
    }
    await refreshTeamDecisions();
    if(shouldStop())return;
    let flow=state();
    if(!flow.library){
      block("library","Menunggu sumber","Tambahkan referensi atau jalankan kueri protokol terlebih dahulu.");
      return;
    }
    if(flow.awaitingScreen){
      await stage("abstract","Menyeleksi judul dan abstrak");
      if(shouldStop())return;
      flow=state();
      if(flow.awaitingScreen){
        block("screening","Seleksi awal belum lengkap",flow.awaitingScreen+" rekaman memerlukan tinjauan.");
        return;
      }
    }
    if(flow.awaitingFull){
      const pendingReports=evidencePapers().filter(paper=>screeningDecision(paper,"abstract").vote==="include"&&
        !screeningDecision(paper,"full").vote);
      const missing=pendingReports.filter(paper=>!paper.pages?.some(text=>text?.trim()));
      if(missing.length){
        open("library","Mencari teks lengkap","Memeriksa PDF indeks, PMC Cloud, Europe PMC, dan repositori terbuka.");
        let retrievalFailures=0;
        for(const paper of missing){
          if(shouldStop())return;
          const previous=p.methods.agentic.retrieval?.[paper.id];
          if(previous?.status==="needs_access"&&previous.version===3&&options.finalizeUnretrieved!=="on")continue;
          agenticPoint(root.querySelector("h1")||root,"Mencari PDF",paper.title);
          const updated=await json("/api/retrieve-fulltext",payload({paper_id:paper.id,
            finalize_unretrieved:options.finalizeUnretrieved==="on"}));
          if(shouldStop())return;
          p=updated;
          const result=p.methods.agentic.retrieval[paper.id];
          overrideLog("retrieval."+result.status,paper.title,result.detail);
          if(typeof manualPdfRecord==="function"&&manualPdfRecord(paper))
            overrideLog("retrieval.manual_upload_required",paper.title,"Ditandai otomatis: perlu unggah PDF manual di Pustaka.");
          retrievalFailures=["retry","blocked_by_source"].includes(result.status)?retrievalFailures+1:0;
          if(retrievalFailures>=3){
            block("library","Pengambilan teks lengkap gagal berulang kali",result.detail+" Gangguan sumber tidak ditandai sebagai tidak diperoleh. Laporan ditandai otomatis perlu unggah PDF manual di Pustaka. Coba lagi atau unggah PDF.");
            return;
          }
        }
        const problems=missing.filter(paper=>["retry","blocked_by_source"].includes(p.methods.agentic.retrieval?.[paper.id]?.status));
        if(problems.length){
          const flagged=problems.filter(paper=>typeof manualPdfRecord==="function"&&manualPdfRecord(paper)).length;
          block("library","Kegagalan sumber perlu diperiksa",problems.map(paper=>paper.title+" · "+p.methods.agentic.retrieval[paper.id].detail).join("; ")
            +(flagged?" · "+flagged+" laporan ditandai otomatis perlu unggah PDF manual di Pustaka.":""));
          return;
        }
        await refreshTeamDecisions();
      }
      const available=evidencePapers().some(paper=>screeningDecision(paper,"abstract").vote==="include"&&
        !screeningDecision(paper,"full").vote&&paper.pages?.some(text=>text?.trim()));
      if(available)await stage("full","Menetapkan kelayakan berdasarkan teks lengkap");
      if(shouldStop())return;
      flow=state();
      if(flow.awaitingFull){
        const undated=evidencePapers().filter(paper=>publicationYearVerdict(paper)==="unclear"&&
          screeningDecision(paper,"abstract").vote==="include"&&!screeningDecision(paper,"full").vote&&
          paper.pages?.some(text=>text?.trim()));
        if(undated.length){
          block("library","Tahun publikasi perlu diverifikasi",
            undated.length+" laporan memiliki teks lengkap tetapi tahun publikasinya belum diketahui.",
            "Buka Pustaka untuk mengisi tahun");
          return;
        }
        const stillMissing=evidencePapers().filter(paper=>screeningDecision(paper,"abstract").vote==="include"&&
          !screeningDecision(paper,"full").vote&&!paper.pages?.some(Boolean));
        const missing=stillMissing.length>0;
        const flaggedMissing=stillMissing.filter(paper=>typeof manualPdfRecord==="function"&&manualPdfRecord(paper)).length;
        block(missing?"library":"screening",missing?"Teks lengkap masih tertunda":"Sebagian laporan perlu ditinjau",
          missing?flow.awaitingFull+" laporan masih menunggu. Coba lagi, unggah PDF, atau lanjutkan dengan menandai laporan yang sudah dicari sebagai tidak diperoleh."
            +(flaggedMissing?" "+flaggedMissing+" laporan ditandai otomatis perlu unggah PDF manual di Pustaka.":""):
          flow.awaitingFull+" laporan belum memiliki keputusan kelayakan.",
          missing?"Buka Pustaka untuk melengkapi PDF":"Buka Seleksi studi");
        continueAvailable.hidden=!missing;
        return;
      }
    }
    if(!flow.reportsIncluded){
      open("draft","Menulis laporan seleksi",flow.reportsMissing
        ?flow.reportsMissing+" laporan belum diperoleh dan kelayakannya belum dapat ditentukan."
        :"Seleksi selesai dengan nol studi yang memenuhi kriteria. Laporan memuat hasil seleksi tanpa sintesis.");
      await $("#agentic-write form").runAgenticWriter(shouldStop,options.expandShort==="on");
      if(!shouldStop())note("NO REF · Laporan seleksi tersimpan",$("#agentic-write-status").textContent+" Buka Overview untuk meninjau protokol.");
      return;
    }
    const included=evidencePapers().filter(paper=>screeningDecision(paper,"full").vote==="include");
    const assessed=new Set([...(p.methods.appraisals||[]),...(p.methods.aiAppraisal||[])].map(item=>item.paper_id));
    if(kind!=="scoping"&&included.some(paper=>!assessed.has(paper.id))){
      if(options.framework&&options.outcome?.trim()){
        await stage("appraisal","Memeriksa risiko bias",{framework:options.framework,outcome:options.outcome.trim()});
      }
      if(shouldStop())return;
      const updated=new Set([...(p.methods.appraisals||[]),...(p.methods.aiAppraisal||[])].map(item=>item.paper_id));
      if(included.some(paper=>!updated.has(paper.id))){
        block(options.framework&&options.outcome?.trim()?"aiappraisal":"overview","Instrumen risiko bias diperlukan",
          "Pilih instrumen dan luaran di Overview, atau nilai studi secara terpisah jika desainnya beragam.");
        return;
      }
    }
    await stage("extract","Mengisi matriks dari teks lengkap");
    if(shouldStop())return;
    if(kind==="meta"&&!p.methods.meta?.result){
      const reason=options.narrativeReason?.trim();
      if(!reason){
        block("overview","Tentukan cara sintesis","Simpan pooling yang layak di Meta-analisis, atau isi alasan sintesis naratif di Overview.");
        return;
      }
      p.methods.synthesisDecision={mode:"narrative",reason,at:new Date().toISOString()};
      await save();
      overrideLog("synthesis.narrative.approved","Sintesis naratif",reason);
    }
    open("draft","Menyusun fullpaper","Agentic menulis bagian IMRAD yang kosong dan menyiapkan figur.");
    await $("#agentic-write form").runAgenticWriter(shouldStop,options.expandShort==="on");
    if(!shouldStop()){
      const status=$("#agentic-write-status").textContent;
      if(status.startsWith("Bagian IMRAD terisi"))note("Penulisan selesai untuk sesi ini",status);
      else block("draft","Manuskrip masih perlu diperiksa",status);
    }
  }catch(error){
    const destination=overrideProviderProblem(error)?"provider":[401,403].includes(error.status)?"profile":error.status===409?"overview":failureRoute;
    block(destination,"Langkah perlu diperiksa",error.message);
  }finally{
    clearAgenticPoint();
    shell.inert=false;
    document.body.classList.remove("agent-override-active");
    document.removeEventListener("keydown",onEscape);
    if(shouldStop()){
      note("Override dijeda","Klik Lanjutkan untuk memakai hasil yang sudah tersimpan.");
      recovery.hidden=false;
      fixProvider.hidden=true;
      fixLink.hidden=true;
    }
    stageLabel.textContent=shouldStop()?"Sesi dijeda":problem?"Menunggu perbaikan":"Sesi berakhir";
    if(!problem&&!shouldStop())localStorage.removeItem(checkpointKey);
    stop.textContent="Tutup monitor";
    stop.disabled=false;
    stop.onclick=()=>{monitor.remove();if(requester?.isConnected)requester.focus();else root.focus();};
    const focusTarget=monitor.dataset.collapsed==="true"?show:recovery.hidden?stop:continueButton;
    focusTarget.focus();
  }
}
function manuscriptReadiness(){
  const claims=p.claims||[];
  const body=p.draft||"";
  const expected=Array.isArray(p.outline)?p.outline:String(p.outline||"").split("\n");
  const journal=p.methods.journal||{};
  const actual=sections(body), structured=splitManuscript(body,p.name);
  return '<section id="manuscript-readiness" class="panel stack"><h2>Peninjauan sebelum pengajuan</h2>'
    +'<div class="actions">'+btn("Sisipkan sitasi dari pustaka","cite-paper")+btn("Ekspor Word dengan gaya sitasi","word-style")
    +btn("Periksa aturan jurnal","go:journal")+'</div>'
    +(p.methods.manuscript?.overrideStatus?'<p class="notice">'+esc({
      selection_report:"Laporan seleksi · nol studi disertakan",
      incomplete_draft:"Draf belum lengkap · periksa bukti, panjang, dan bagian yang berubah",
      review_draft:"Draf siap ditinjau · periksa bukti, deklarasi, dan aturan jurnal"
    }[p.methods.manuscript.overrideStatus]||"Draf perlu ditinjau")+'</p>':"")
    +'<p class="muted">'+(!journal.at?"Aturan jurnal belum diperiksa untuk proyek ini."
      :journal.checkedDraft!==body?"Jalankan ulang pemeriksaan jurnal untuk versi naskah ini."
      :Object.values(journal.checklist||{}).filter(Boolean).length+" dari 5 butir checklist penulis selesai.")+'</p>'
    +(p.methods.generation?.kind?'<p><strong>'+Object.keys(fullpaperWordTargets).reduce((sum,key)=>
      sum+manuscriptWords(structured[key]||""),0)+' kata</strong> · target draf 3.530–4.650 kata termasuk abstrak. Sesuaikan dengan pedoman jurnal.</p>'
      +'<ul>'+Object.entries(fullpaperWordTargets).map(([key,minimum])=>{
        const words=manuscriptWords(structured[key]||"");
        return '<li>'+esc(manuscriptParts.find(part=>part[0]===key)[1])+" · "+words+" kata · minimum "+minimum+'</li>';
      }).join("")+'</ul>':"")
    +'<ul>'+expected.map(line=>line.replace(/^#+\s*/,"").trim()).filter(Boolean).map(heading=>{
      const part=actual.find(item=>item.title.toLowerCase()===heading.toLowerCase());
      const key=manuscriptParts.find(([, , , aliases])=>aliases.includes(heading.toLowerCase()))?.[0];
      const text=part?body.slice(part.start,part.end).split("\n").slice(1).join("\n").trim():structured[key]||"";
      const found=claims.filter(c=>c.text&&text.includes(c.text));
      const stale=found.filter(c=>c.stale||c.needs_review||c.status==="needs_review"||p.official_exclusions?.includes(c.paper_id)).length;
      const state=!text?"Belum ditulis":stale?"Ada klaim untuk diperiksa":found.length?found.length+" klaim tertaut":"Belum ada klaim tertaut";
      return '<li><strong>'+esc(heading)+'</strong> · '+esc(state)+'</li>';
    }).join("")+'</ul></section>';
}
let sectionOptions=[],sectionDraft;
function sectionForm(){
  sectionOptions=sections(p.draft).filter(x=>!["referensi","daftar pustaka","references","bibliography"].includes(x.title.toLowerCase()));
  if(!sectionOptions.length)throw Error("Gunakan judul bagian dari kerangka atau awali judul dengan #.");
  modal("Revisi satu bagian",'<div class="stack"><label>Bagian<select id="section-choice">'+sectionOptions.map((x,i)=>'<option value="'+i+'">'+esc(x.title)+'</option>').join("")+'</select></label><label>Teks saat ini<textarea id="section-current"></textarea></label>'+(catalog.ai?'<label><span><input type="checkbox" id="section-consent"> Izinkan penggunaan penyedia AI '+esc(catalog.provider)+'</span></label>':'')+'<div class="actions">'+btn("Simpan suntingan","section-manual")+btn("Usulkan isi dari bukti","section-propose","primary")+'</div></div>');
  const update=()=>{let s=sectionOptions[Number($("#section-choice").value)];$("#section-current").value=p.draft.slice(s.start,s.end).trimEnd()};$("#section-choice").onchange=update;update();
}
function openManuscriptTranslation(){
  if(!p.draft.trim())throw Error("Isi atau simpan manuskrip sebelum menerjemahkan.");
  const languages={id:"Indonesia",en:"English",es:"Español",fr:"Français",de:"Deutsch",pt:"Português"};
  modal("Terjemahkan manuskrip",'<form id="translate-manuscript" class="stack"><label>'+esc(ui("Bahasa sasaran"))+'<select name="target">'
    +generationOptions(languages,"en")+'</select></label><label class="checkline"><input type="checkbox" name="consent" required>'
    +' Izinkan pengiriman naskah dan label ke '+esc(catalog.provider||"penyedia AI")+'</label>'
    +'<div><button type="submit" class="primary" '+(catalog.ai?"":"disabled")+'>Buat terjemahan</button></div>'
    +'<p id="translation-status" role="status"></p></form><section id="translation-preview" class="stack"></section>');
  const form=$("#translate-manuscript"), preview=$("#translation-preview"), project=p;
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      if(pending)await save();
      const target=form.elements.target.value,status=$("#translation-status");
      const front=p.methods.manuscript||{};
      const output={target,front:{title:front.title||p.name,affiliation:front.affiliation||"",keywords:front.keywords||""},
        appraisals:structuredClone(p.methods.appraisals||[]),figures:{},labels:{
          figures:"Gambar",figure:"Gambar",appraisal:"Penilaian kritis",references:"Daftar pustaka",
          "Study / Outcome":"Studi / Luaran","Instrument / Domain":"Instrumen / Domain",
          Judgement:"Keputusan","Evidence and rationale":"Bukti dan alasan"}};
      const units=[], assets=[], untranslated=[];
      const queue=(value,set)=>{
        if(typeof value==="string"&&value.trim())units.push({value,set});
      };
      const knownHeadings=new Set(manuscriptParts.flatMap(part=>part[3]));
      const lines=p.draft.split("\n").map(line=>knownHeadings.has(line.trim().toLowerCase())?"# "+line.trim():line);
      let references=false;
      lines.forEach((value,index)=>{
        if(/^\s*#*\s*(?:references|referensi|daftar pustaka|bibliography)\s*$/i.test(value))references=true;
        else if(/^#{1,3}\s/.test(value))references=false;
        else if(references)return;
        if(value.length>8000)throw Error("Pecah paragraf yang melebihi 8.000 karakter di Manuskrip sebelum menerjemahkan.");
        queue(value,text=>{lines[index]=text;});
      });
      for(const object of [output.front,output.labels])for(const key of Object.keys(object))
        queue(object[key],text=>{object[key]=text;});
      for(const row of output.appraisals)for(const key of ["outcome","domain","decision","reason"])
        queue(row[key],text=>{row[key]=text;});
      if(p.methods.manuscriptFigures?.prisma)await refreshTeamDecisions();
      for(const [key,figure] of Object.entries(p.methods.manuscriptFigures||{})){
        const item={caption:figure.caption,png:figure.png};
        output.figures[key]=item;
        queue(item.caption,text=>{item.caption=text;});
        const svg=figure.svg||(key==="prisma"?flowSvg(projectPrismaFlow(p.methods.prisma||{})):"");
        if(!svg){untranslated.push(figure.caption||key);continue;}
        const image=new DOMParser().parseFromString(svg,"image/svg+xml").documentElement;
        if(image.localName!=="svg"){untranslated.push(figure.caption||key);continue;}
        for(const node of image.querySelectorAll("text,title,desc"))
          queue(node.textContent,text=>{node.textContent=text;});
        queue(image.getAttribute("aria-label"),text=>image.setAttribute("aria-label",text));
        assets.push({item,image});
      }
      const batches=[];
      for(const unit of units){
        const batch=batches.at(-1);
        if(!batch||batch.length>=48||batch.reduce((n,x)=>n+x.value.length,0)+unit.value.length>10000)batches.push([unit]);
        else batch.push(unit);
      }
      preview.replaceChildren();
      try{
        for(const [index,batch] of batches.entries()){
          if(p!==project||!form.isConnected)return;
          status.textContent="Menerjemahkan bagian "+(index+1)+" / "+batches.length+"…";
          const result=await json("/api/translate/manuscript",payload({target,items:batch.map(x=>x.value),consent:true}));
          batch.forEach((unit,i)=>unit.set(result.items[i]));
        }
        for(const {item,image} of assets)item.png=await manuscriptFigurePng(new XMLSerializer().serializeToString(image));
      }catch(error){status.textContent=error.message;throw error;}
      if(p!==project||!form.isConnected)return;
      output.draft=lines.join("\n");
      status.textContent="Tinjau terjemahan sebelum mengunduh.";
      preview.innerHTML=(untranslated.length?'<p class="notice">Label gambar raster tetap memakai bahasa asal: '+esc(untranslated.join(", "))+'</p>':"")
        +'<label>Pratinjau naskah<textarea id="translated-body" rows="12">'+esc(output.draft)+'</textarea></label>'
        +Object.values(output.figures).map(item=>'<details><summary>'+esc(item.caption)+'</summary><img class="translated-preview-image" alt="'+esc(item.caption)
          +'" src="data:image/png;base64,'+esc(item.png)+'"></details>').join("")
        +'<div class="actions"><button type="button" class="btn" data-translation-export="docx">Unduh Word</button>'
        +'<button type="button" class="btn" data-translation-export="pdf">Unduh PDF</button></div>';
      preview.querySelectorAll("[data-translation-export]").forEach(button=>button.onclick=()=>run(async()=>{
        if(p!==project)throw Error("Proyek berubah. Buka kembali terjemahan.");
        const format=button.dataset.translationExport;
        const file=await req("/api/translate/export",payload({...output,draft:$("#translated-body").value,format}));
        const url=URL.createObjectURL(await file.blob()),link=document.createElement("a");
        link.href=url;link.download="Litreva - "+target+"."+format;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      },button));
    },event.submitter);
  };
}

async function workflowAction(op,arg){
  if(op==="translate-manuscript"){openManuscriptTranslation();return true;}
  if(op==="cite-paper"){
    const editor=$("#draft");
    if(!editor)return false;
    editor.closest("details").open=true;
    const eligible=matrixPapers();
    modal("Sisipkan sitasi",eligible.length?'<form id="citation-picker" class="stack"><label>Referensi<select name="paper">'
      +eligible.map(paper=>'<option value="'+esc(paper.id)+'">'+esc(paper.title)+'</option>').join("")
      +'</select></label><p class="muted">Word akan menyusun sitasi dan daftar pustaka dari referensi pilihan.</p>'
      +'<div><button class="primary" type="submit">Sisipkan</button></div></form>'
      :'<p>Tambahkan sumber bukti ke pustaka terlebih dahulu.</p>');
    const form=$("#citation-picker");
    if(form)form.onsubmit=event=>{
      event.preventDefault();
      editor.setRangeText("[@"+form.elements.paper.value+"]",editor.selectionStart,editor.selectionEnd,"end");
      editor.dispatchEvent(new Event("input",{bubbles:true}));
      dialog.close();editor.focus();
    };
  }
  else if(op==="word-style"){
    modal("Ekspor Word",'<div class="stack"><p>Pilih gaya sitasi untuk rujukan jurnal. Periksa metadata sumber dan panduan jurnal sebelum pengajuan.</p>'
      +'<div class="actions">'+btn("APA (penulis dan tahun)","export:docx:apa")
      +btn("Vancouver (bernomor)","export:docx:vancouver")+btn("Harvard","export:docx:harvard")+btn("IEEE","export:docx:ieee")+'</div></div>');
  }
  else if(op==="duplicates")duplicateReview();
  else if(op==="edit-excerpt")openExcerptEditor();
  else if(op==="annotations")paperAnnotations(Number(arg));
  else if(op==="tools")await toolsForm();
  else if(op==="collections")collectionsForm();
  else if(op==="collection-save"){const name=$("#collection-name").value.trim();if(!name||["__proto__","constructor","prototype"].includes(name))throw Error("Masukkan nama koleksi yang valid.");p.methods.collections??={};p.methods.collections[name]=Array.from(document.querySelectorAll('[name="collection-paper"]:checked'),x=>x.value);await save();dialog.close();render();notify("Koleksi tersimpan.")}
  else if(op==="searchlog")searchLog();
  else if(op==="importdraft"){modal("Impor naskah",'<div class="stack"><label>Pilih dokumen Word atau teks UTF-8<input type="file" id="upload-draft" accept=".docx,.txt,.md"></label><p class="muted">Teks paragraf akan menjadi revisi baru. Versi saat ini disimpan di riwayat.</p>'+btn("Impor paragraf","importdraft-run","primary")+'</div>')}
  else if(op==="importdraft-run"){const f=$("#upload-draft").files[0];if(!f||f.size>16*1024*1024)throw Error("Pilih satu naskah maksimal 16 MB.");const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(",")[1]);r.onerror=reject;r.readAsDataURL(f)});const result=await json("/api/read-draft",payload({filename:f.name,file:data}));p.history.push({text:p.draft,at:new Date().toISOString()});p.draft=result.text;p.claims=[];p.ai_history.push({at:new Date().toISOString(),action:"Impor "+f.name,model:"Riwayat sebelum impor tidak diketahui"});await save();dialog.close();render()}
  else if(op==="section"){if(pending)await save();sectionForm()}
  else if(op==="section-manual"||op==="section-propose"){const s=sectionOptions[Number($("#section-choice").value)];if(op==="section-propose"){const v=await json("/api/propose",payload({section:s.title,consent:!!$("#section-consent")?.checked}));const lines=v.text.split("\n");const match=lines.indexOf(s.title);const refs=lines.findIndex((x,i)=>i>match&&["References","Daftar pustaka"].includes(x));const content=lines.slice(Math.max(match,0),refs<0?undefined:refs).join("\n").trim();
    sectionDraft={s,content,claims:v.claims,source:v.source};modal("Bandingkan revisi",'<details open><summary>Isi sebelumnya</summary><pre class="long">'+esc(p.draft.slice(s.start,s.end))+'</pre></details><h3>Usulan</h3><pre class="long">'+esc(content)+'</pre>'+btn("Gunakan revisi","section-accept","primary")+' '+btn("Tolak","close"));return true}
    sectionDraft={s,content:$("#section-current").value,claims:[],source:"manual"};return workflowAction("section-accept")}
  else if(op==="section-accept"){const {s,content,claims,source}=sectionDraft;const previous=p.draft.slice(s.start,s.end);p.history.push({text:p.draft,at:new Date().toISOString()});p.draft=p.draft.slice(0,s.start)+content.trim()+"\n\n"+p.draft.slice(s.end);p.claims=p.claims.filter(c=>!previous.includes(c.text)).concat(claims||[]);p.ai_history.push({at:new Date().toISOString(),action:"Revisi "+s.title+" diterima",model:source});await save();dialog.close();render()}
  else if(op==="restore"){const prev=p.history[Number(arg)];if(!prev)throw Error("Revisi tidak ditemukan.");p.history.push({text:p.draft,at:new Date().toISOString()});p.draft=prev.text;p.claims.forEach(c=>c.stale=true);await save();dialog.close();render();notify("Versi dipulihkan. Periksa kembali klaim.")}
  else return false;
  return true;
}

function bindDraftPolish(editor,button){
  bindPolishReview(button,async()=>{
    const original=editor.value;
    const originalDraft=p.draft;
    const selected=editor.selectionStart!==editor.selectionEnd;
    const start=selected?editor.selectionStart:0;
    const end=selected?editor.selectionEnd:original.length;
    const before=original.slice(start,end);
    if(before.trim().length<5)throw Error("Isi naskah atau pilih potongan teks minimal 5 karakter.");
    if(before.trim().length>4000)throw Error("Pilih potongan naskah hingga 4.000 karakter.");
    const {text:after}=await json("/api/revise-excerpt",payload({text:before,operation:"polish",language:p.language,consent:true}));
    return {before,after,apply:()=>{
      if(editor.value!==original)throw Error("Naskah sudah berubah. Minta usulan baru.");
      const updated=original.slice(0,start)+after+original.slice(end);
      const at=new Date().toISOString();
      p.history.push({text:originalDraft,at});
      p.ai_history.push({at,action:"Rapikan manuskrip dengan AI",model:catalog.provider});
      editor.value=updated;
      editor.dispatchEvent(new Event("input",{bubbles:true}));
      notify("Usulan diterapkan. Klik Simpan naskah untuk menyimpan.");
    }};
  });
}

function openExcerptEditor(){
  if(!catalog.ai){
    modal("Asisten penulisan",'<p>Hubungkan model di Home → Penyedia AI untuk menyunting teks.</p>');
    return;
  }
  const editor=$("#draft");
  editor.closest("details").open=true;
  const selection={start:editor.selectionStart,end:editor.selectionEnd};
  const excerpt=editor.value.slice(selection.start,selection.end);
  modal("Asisten penulisan",'<form class="stack" id="excerpt-form"><label>Potongan naskah<textarea name="text" required minlength="5" maxlength="4000">'
    +esc(excerpt)+'</textarea></label><div class="grid"><label>Aksi<select name="operation">'
    +'<option value="polish">Perjelas bahasa akademik</option><option value="paraphrase">Parafrase</option>'
    +'<option value="summarize">Ringkas</option><option value="translate">Terjemahkan</option></select></label>'
    +'<label>Target terjemahan<select name="language"><option>Indonesia</option><option>English</option></select></label></div>'
    +'<label class="checkline"><input type="checkbox" name="consent" required> Kirim potongan ke '+esc(catalog.provider)+'</label>'
    +'<div><button class="primary">Usulkan revisi</button></div></form>');
  $("#excerpt-form").onsubmit=event=>{
    event.preventDefault();
    const task=Object.fromEntries(new FormData(event.currentTarget));
    run(async()=>{
      const result=await json("/api/revise-excerpt",payload({...task,consent:task.consent==="on"}));
      const replace=!!excerpt&&excerpt===task.text;
      modal("Tinjau usulan penulisan",'<p class="muted">Periksa makna dan sitasi sebelum memakai usulan.</p>'
        +'<div class="grid"><div><strong>Asli</strong><pre class="long">'+esc(task.text)+'</pre></div>'
        +'<div><strong>Usulan</strong><pre class="long">'+esc(result.text)+'</pre></div></div>'
        +'<div class="actions"><button class="primary" id="apply-excerpt">'+(replace?"Ganti pilihan di editor":"Tambahkan ke akhir naskah")+'</button>'
        +btn("Tolak","close")+'</div>');
      $("#apply-excerpt").onclick=()=>run(async()=>{
        const before=p.draft;
        const next=replace?before.slice(0,selection.start)+result.text+before.slice(selection.end):[before,result.text].filter(Boolean).join("\n\n");
        p.history.push({text:before,at:new Date().toISOString()});
        p.ai_history.push({at:new Date().toISOString(),action:"Terima revisi potongan",model:catalog.provider});
        p.draft=next;
        pending=true;
        p.claims.filter(claim=>before.includes(claim.text)&&!next.includes(claim.text)).forEach(claim=>claim.stale=true);
        await save();dialog.close();render();
      },$("#apply-excerpt"));
    },event.submitter);
  };
}
