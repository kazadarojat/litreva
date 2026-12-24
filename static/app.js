"use strict";
const $=s=>document.querySelector(s);
const root=$("#workspace"), dialog=$("#dialog");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const icons={
  home:"M3 11 12 4l9 7M6 10v10h12V10",
  profile:"M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2",
  about:"M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  search:"M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  explore:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  ask:"M4 4h16v13H9l-5 4z",
  advice:"M9 18h6m-5 3h4M9 15v-1a6 6 0 1 1 6 0v1",
  assistant:"M3 9l9-5 9 5-9 5z M6 11.5V17c2 1.6 4 2.5 6 2.5s4-.9 6-2.5v-5.5",
  library:"M4 4v16m4-16v16m4-16v16m3-15 5 14",
  matrix:"M3 4h18v16H3z M3 10h18 M10 4v16",
  synthesis:"M12 4l8 4.5-8 4.5-8-4.5z M4 13l8 4.5 8-4.5 M4 17l8 4.5 8-4.5",
  draft:"M5 3h10l4 4v14H5z M15 3v4h4 M8 11h8 M8 15h8 M8 19h5",
  fullpaper:"M5 3h9l4 4v8 M5 3v18h10 M9 9h6 M9 13h5 M15 3v4h4",
  prospero:"M4 4h16v12H4z M8 8h8 M8 11h5",
  studio:"M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0 M21 15l-5-5L5 21",
  overview:"M4 14a8 8 0 0 1 16 0 M7 18h10 M13.5 14a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0",
  screening:"M3 5h18l-7 8v6l-4 2v-8z",
  appraisal:"M4 4h16v16H4z M7 12l3 3 7-8",
  aiappraisal:"M8 4H6v17h12V4h-2 M9 3h6v3H9z M9 9h6 M9 13h4",
  maps:"M5 18l7-13 7 13-14-1",
  prisma:"M4 4h5v4H4z M15 4h5v4h-5z M8 16h8v4H8z M6.5 8v4h11V8 M12 12v4",
  meta:"M4 4v16 M7 8h10 M7 16h10 M17 6v4 M17 14v4",
  metrics:"M4 20h16 M7 20v-6 M12 20V9 M17 20V5",
  chart:"M4 5v14h16",
  quality:"M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  consensus:"M12 4v16 M8 20h8 M6 8h12 M6 8L4 13h5z M18 8l2 5h-5z",
  similarity:"M3 6h12v15H3z M8 3h12v14",
  ai:"M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
  journal:"M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14"
};
icons.bulb=icons.advice;
const iconAccents={search:"M16 16l5 5",library:"M15 5l5 14",matrix:"M10 10h8",draft:"M8 15h8",
  screening:"M10 19l4-2",appraisal:"M7 12l3 3 7-8",maps:"M5 18l14-1",
  explore:"M15.5 8.5l-2 5.5-5 1.5 2-5.5z",ask:"M9.5 8.5a2.5 2.5 0 1 1 4.2 1.8c-.8.7-1.7 1-1.7 2.2 M12 15h.01",
  assistant:"M21 9v6",overview:"M12 14l4-5",synthesis:"M12 4l8 4.5-8 4.5-8-4.5z",
  fullpaper:"M14 20l1-3 4-4 2 2-4 4z",prospero:"M9 16l-1 4 4-2 4 2-1-4",
  studio:"M21 15l-5-5L5 21",prisma:"M8 16h8v4H8z",meta:"M12 9l4 3-4 3-4-3z",
  aiappraisal:"M16 15l.8 2.2 2.2 .8-2.2 .8L16 21l-.8-2.2-2.2-.8 2.2-.8z",
  metrics:"M6 9l4-3 3 2 5-4 M14 4h4v4",chart:"M6 15l4-4 3 2 5-7 3 3",
  quality:"M8.5 12l2.5 2.5 4.5-5",consensus:"M18 8l2 5h-5z"};
function icon(k){
  const accent=iconAccents[k];
  return '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="'+icons[k]+'"/>'
    +(accent?'<path class="icon-accent" d="'+accent+'"/>':"")+'</svg>';
}
const groups=[["Proyek aktif",[["overview","Overview"],["search","Litreva Search"],["library","Pustaka"],["matrix","Matriks bukti"],["draft","Manuskrip"]]],["Analisis",[["screening","Seleksi studi"],["appraisal","Critical appraisal"],["maps","Bibliometrik"]]],["Pemeriksaan",[["similarity","Tes Plagiasi"],["ai","AI Detector"],["journal","Jurnal tujuan"]]]];
groups[0][1].splice(4,0,["synthesis","Sintesis & klaim"]);
groups[1][1].push(["prisma","Diagram PRISMA"],["meta","Meta-analisis"],["aiappraisal","AI Critical Appraisal"]);
groups[0][1].splice(2,0,["explore","Jelajah sitasi"],["ask","Tanya artikel"]);groups[1][1].push(["metrics","Metrik sitasi"]);
groups[0][1].splice(4,0,["advice","Litreva Advice"]);
groups[1][1].push(["chart","Visualisasi data"]);
groups[1][1].push(["quality","Mutu & pembaruan review"]);
groups[1][1].push(["consensus","Konsensus bukti"]);
groups[0][1].splice(groups[0][1].findIndex(x=>x[0]==="draft")+1,0,["fullpaper","Fullpaper"]);
groups[0][1].push(["prospero","Daftar PROSPERO"]);
groups[0][1].push(["studio","AI Visual Studio"]);
groups[0][1].splice(1,0,["assistant","Asisten riset"]);
const labels={home:"Home",profile:"Profil Peneliti",about:"About Litreva",...Object.fromEntries(groups.flatMap(g=>g[1]))};
const appEnglish={
  "Ruang kerja":"Workspace","Ruang kerja lokal":"Local workspace","Pengaturan Litreva":"Litreva settings",
  "Buka navigasi":"Open navigation","Tutup navigasi":"Close navigation","Sembunyikan navigasi":"Hide navigation",
  "Tampilkan navigasi":"Show navigation","Bahasa aplikasi":"App language","Bahasa tampilan":"Display language",
  "Proyek aktif":"Active project","Riset proyek":"Research workspace","Analisis":"Analysis","Pemeriksaan":"Checks",
  "Jelajah sitasi":"Citation explorer","Tanya artikel":"Ask papers","Litreva Advice":"Litreva Advice","Pustaka":"Library","Matriks bukti":"Evidence matrix",
  "Konsensus bukti":"Evidence consensus",
  "Sintesis & klaim":"Synthesis & claims","Manuskrip":"Manuscript","Daftar PROSPERO":"PROSPERO registration",
  "Asisten riset":"Research assistant","Asisten riset terpandu":"Guided research assistant",
  "Seleksi studi":"Study screening","Mutu & pembaruan review":"Review quality & updates","Bibliometrik":"Bibliometrics","Diagram PRISMA":"PRISMA diagram",
  "Meta-analisis":"Meta-analysis","Metrik sitasi":"Citation metrics","Visualisasi data":"Data visualization",
  "Tes Plagiasi":"Similarity check","Jurnal tujuan":"Target journal","Profil Peneliti":"Researcher profile",
  "Pengaturan proyek":"Project settings","Anggota proyek":"Project members","Profil":"Profile","Akun dan sesi":"Account and session",
  "Aktifkan akun tim":"Enable team accounts","Penyedia AI":"AI provider","Tampilan aplikasi":"Appearance",
  "Aplikasi riset":"Research tools","Baca & tulis":"Read & write","Cari aplikasi":"Find a tool","Proyek baru":"New project",
  "Impor proyek":"Import project","Ekspor Markdown":"Export Markdown","Ekspor JSON":"Export JSON",
  "Ekspor Word":"Export Word","Ekspor PDF":"Export PDF","Impor naskah":"Import manuscript","Revisi bagian":"Revise section",
  "Asisten penulisan":"Writing assistant","Usulkan draf":"Suggest draft","Ekspor lain":"More exports",
  "Terjemahkan manuskrip":"Translate manuscript","Bahasa sasaran":"Target language",
  "Simpan bahasa":"Save language","Kirim prompt":"Send prompt","Preferensi":"Preferences","Manuskrip tersimpan":"Manuscript saved",
  "Simpan":"Save","Tutup":"Close","Sembunyikan":"Hide","Lanjutkan":"Continue","Pilih proyek":"Select project",
  "Susun, tinjau, dan ekspor artikel dari proyek ini.":"Write, review, and export this project's manuscript.",
  "Mode lokal":"Local mode","Ganti":"Change","Atur":"Set up","Model opsional":"Optional model","Lihat semua aplikasi":"Show all tools"
};
let appLanguage=localStorage.getItem("litreva-app-language")==="en"?"en":"id";
const ui=text=>appLanguage==="en"?(appEnglish[text]||text):text;
function openAppLanguage(){
  modal("Bahasa aplikasi",'<form id="app-language-form" class="stack"><label>'+esc(ui("Bahasa tampilan"))
    +'<select name="language">'+generationOptions({id:"Bahasa Indonesia",en:"English"},appLanguage)+'</select></label>'
    +'<div><button class="primary" type="submit">'+esc(ui("Simpan bahasa"))+'</button></div></form>');
  $("#app-language-form").onsubmit=event=>{
    event.preventDefault();
    if(busy)return;
    appLanguage=event.currentTarget.elements.language.value;
    localStorage.setItem("litreva-app-language",appLanguage);
    document.documentElement.lang=appLanguage;
    dialog.close();
    if(view==="draft"&&pending){
      run(async()=>{await save();render();});
    }else render();
  };
}
document.documentElement.lang=appLanguage;
const workspacePages=["home","profile","about"];
let teamState={enabled:false},p, catalog, view="home", busy=false, pending=false, progressObserver;
function notify(msg){const t=$("#toast");t.textContent=msg;t.style.display="block";clearTimeout(t.timer);t.timer=setTimeout(()=>t.style.display="none",4800)}
async function req(url,data){
 const trace=beginAgentTrace(url,data);
 const options=data===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)};
 if(trace)options.headers["X-Litreva-Trace"]=trace.token;
 let r;
 try{
   r=await fetch(url,options);
   if(!r.ok){const detail=await r.json().catch(()=>({}));throw Object.assign(Error(detail.error||"Permintaan gagal."),{status:r.status})}
   return r;
 }finally{await trace?.finish(r?.status);}
}
async function json(url,data){return (await req(url,data)).json()}
function payload(obj={}){return {id:p.id,rev:p.rev,...obj}}
let saveQueue=Promise.resolve();
function save(){
  const task=saveQueue.catch(()=>{}).then(async()=>{
    const result=await json("/api/save",payload({project:p}));p.rev=result.rev;p.updated=result.updated;pending=false;
  });
  saveQueue=task;
  return task;
}
function modal(title,html){$("#dialogtitle").textContent=ui(title);$("#dialogbody").innerHTML=html;if(!dialog.open)dialog.showModal()}
function btn(label,action,kind="btn"){return '<button class="'+kind+'" data-a="'+action+'">'+esc(ui(label))+'</button>'}
function input(label,id,value="",area=false){return '<label>'+esc(label)+(area?'<textarea id="'+id+'">'+esc(value)+'</textarea>':'<input id="'+id+'" value="'+esc(value)+'">')+'</label>'}
function heading(title,sub,extra=""){return '<div class="heading"><div><h1>'+esc(ui(title))+'</h1><p>'+esc(ui(sub))+'</p></div><div class="actions">'+extra+'</div></div>'}
function routeHash(){return workspacePages.includes(view)?"#"+view:"#project/"+encodeURIComponent(p.id)+"/"+view}
function showRoute(next,mode="pushState"){
  view=next;
  if(location.hash!==routeHash())history[mode](null,"",routeHash());
  render();
  $("#sidebar").classList.remove("open");
  syncSidebarToggle();
}
async function loadRoute(hash,mode){
  if(pending)await save();
  if(hash.startsWith("#clip?")){
    const clip=new URLSearchParams(hash.slice(6));
    await loadRoute("#home","replaceState");
    return clipArticleForm(clip);
  }
  const target=hash.slice(1);
  const projectRoute=/^project\/([a-f0-9]{32})\/([a-z]+)$/.exec(target);
  const next=projectRoute?.[2]||target;
  const listed=catalog.projects.find(x=>x.id===(projectRoute?.[1]||localStorage.getItem("litrevaProject")));
  if(!workspacePages.includes(next)&&Object.hasOwn(labels,next)&&(listed||(!projectRoute&&catalog.projects.length))){
    const id=(listed||catalog.projects[0]).id;
    if(p?.id!==id||next==="prospero")p=await json("/api/project/"+id);
    else if(next==="overview")await refreshTeamDecisions();
    localStorage.setItem("litrevaProject",id);
    showRoute(next,mode);
  }else{
    catalog=await json("/api/projects");
    const active=catalog.projects.find(x=>x.id===(p?.id||localStorage.getItem("litrevaProject")));
    if(!active)p=null;
    else if(p?.id!==active.id)p=await json("/api/project/"+active.id);
    showRoute(workspacePages.includes(target)?target:"home",mode);
  }
}
function navButton(key,label){
  return '<button class="navitem '+(view===key?"on":"")+'" data-a="go:'+key+'"'+(view===key?' aria-current="page"':'')+'>'+icon(key)+esc(ui(label))+'</button>';
}
const appDescriptions={
  overview:"Progres dan milestone",assistant:"Alur 10 tahap dan alat terstruktur untuk merancang riset, analisis, dan publikasi",search:"Cari paper lintas basis data",explore:"Referensi, pengutip, dan karya serupa",
  ask:"Tanya PDF dan periksa kutipan",advice:"Konsultasi proyek sebagai pembimbing, rekan, atau editor",library:"Impor PDF, RIS, dan BibTeX",matrix:"Bandingkan temuan antarartikel",
  synthesis:"Ringkas temuan dan audit klaim",consensus:"Meter dukungan antarstudi dan snapshot tiap studi",draft:"Tulis dan ekspor naskah",fullpaper:"Tulis artikel seperti Word atau Google Docs dengan pemeriksaan data",prospero:"Siapkan dan salin isian registrasi review",
  screening:"Catat seleksi dan alasan eksklusi",appraisal:"Nilai studi secara manual",
  maps:"Peta kata kunci dan sitasi",prisma:"Buat diagram alur seleksi",meta:"Hitung efek dan buat forest plot",
  aiappraisal:"Usulan penilaian per domain",metrics:"Sitasi, h-index, dan g-index",chart:"Buat grafik dari CSV atau TSV",
  quality:"Kappa, metrik review, integritas, living update, dan bundel audit",
  studio:"Buat slide, figur, dan poster dari proyek",
  similarity:"Periksa kemiripan dengan pustaka",ai:"Lihat penggunaan AI dalam naskah",journal:"Periksa struktur dan batas kata"
};
function homeGallery(){
  const collapsed=localStorage.getItem("litrevaHomeAppsCollapsed")==="1";
  return '<section class="panel home-apps" aria-labelledby="home-apps-title"><div class="home-apps-heading">'
    +'<div><h2 id="home-apps-title">Aplikasi riset</h2><p class="muted thin">'
    +(p?'Dibuka di proyek aktif: '+esc(p.name):"Pilih aplikasi, lalu tentukan proyek tempat kamu bekerja.")+'</p></div>'
    +'<div class="actions"><label class="sr-only" for="home-app-search">Cari aplikasi</label><input id="home-app-search" type="search" placeholder="Cari aplikasi…"'+(collapsed?' hidden':'')+'>'
    +'<button type="button" class="btn" id="home-app-toggle" aria-controls="home-app-search home-app-content" aria-expanded="'+(!collapsed)+'">'
    +(collapsed?'Tampilkan aplikasi riset':'Sembunyikan aplikasi riset')+'</button></div></div>'
    +'<div id="home-app-content"'+(collapsed?' hidden':'')+'><div class="home-app-rows">'+groups.map(([,items],index)=>'<section class="home-app-group"><h3>'
      +["Baca & tulis","Analisis","Pemeriksaan"][index]+'</h3><div class="home-app-grid">'
      +items.map(([key,label])=>'<button type="button" class="btn home-app" data-a="app:'+key+'">'+icon(key)
        +'<span><strong>'+esc(label)+'</strong><small>'+esc(appDescriptions[key])+'</small></span></button>').join("")
      +'</div></section>').join("")+'</div><p class="muted" id="home-app-empty" role="status" hidden>Tidak ada aplikasi yang cocok.</p></div></section>';
}
function updateModelChip(){
  const chip=$("#model-chip");
  if(!chip||!catalog)return;
  chip.classList.toggle("off",!catalog.ai);
  chip.innerHTML=catalog.ai?'<i></i><span class="model-chip-text">Model AI: <b>'+esc(catalog.model||"—")+'</b> · '+esc(catalog.provider)+'</span>'
    :'<i></i><span class="model-chip-text">Model AI: <b>belum aktif</b></span>';
  chip.onclick=()=>providerForm();
}
function renderHome(){
  root.innerHTML=generationComposer()
    +homeGallery()
    +'<section class="panel home-settings"><h2>Pengaturan ruang kerja</h2><div class="actions">'+btn("Tampilan aplikasi","appearance")
    +btn("Pilih alat proyek","tools")+btn("Penyedia AI","provider")+btn("API Scopus","scopus-settings")
    +btn("API Web of Science","wos-settings")+'</div></section>'
    +heading("Home","Buka proyek yang sudah ada atau mulai proyek baru.",btn("Impor proyek","project-import")
      +btn("Sampah Proyek","project-trash")+btn("＋ Proyek baru","new"))
    +'<section class="panel"><h2>Proyek riset</h2>'
    +(catalog.projects.map(x=>'<article class="paperrow"><div class="grow"><b>'+esc(x.name)+'</b>'
      +(x.id===p?.id?' <span class="tag">Proyek aktif</span>':"")
      +(x.question?'<p class="project-question">'+esc(x.question)+'</p>':"")
      +'<small>'+x.count+' referensi · Diperbarui '+esc(new Date(x.updated).toLocaleDateString("id-ID"))+'</small>'
      +projectProgress(x.progress)+'</div>'
      +'<div class="actions">'+btn("Buka proyek","open:"+x.id)+(x.access_role==="owner"?btn("Kelola","project-manage:"+x.id):"")+'</div></article>').join("")||'<p class="empty">Belum ada proyek. Buat proyek baru untuk memulai.</p>')
    +'</section>';
  bindGenerationComposer();
  const toggle=$("#home-app-toggle"), search=$("#home-app-search"), content=$("#home-app-content");
  toggle.onclick=()=>{
    const collapsed=!content.hidden;
    content.hidden=search.hidden=collapsed;
    toggle.setAttribute("aria-expanded",String(!collapsed));
    toggle.textContent=collapsed?"Tampilkan aplikasi riset":"Sembunyikan aplikasi riset";
    localStorage.setItem("litrevaHomeAppsCollapsed",collapsed?"1":"0");
  };
  if("IntersectionObserver" in window && matchMedia("(prefers-reduced-motion: no-preference)").matches){
    progressObserver=new IntersectionObserver((entries,observer)=>{
      for(const entry of entries) if(entry.isIntersecting){
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    },{threshold:.25});
    root.querySelectorAll(".home-meter").forEach(meter=>progressObserver.observe(meter));
  }
  search.oninput=event=>{
    const terms=event.target.value.toLocaleLowerCase().trim().split(/\s+/);
    let count=0;
    for(const group of root.querySelectorAll(".home-app-group")){
      let visible=0;
      for(const app of group.querySelectorAll(".home-app")){
        const text=app.textContent.toLocaleLowerCase();
        app.hidden=!terms.every(term=>text.includes(term));
        if(!app.hidden)visible++;
      }
      group.hidden=!visible;
      count+=visible;
    }
    $("#home-app-empty").hidden=count!==0;
  };
}
function paperRow(x){const i=p.papers.indexOf(x);return '<div class="paperrow"><span class="reficon">'+icon("draft")+'</span><div class="grow"><b>'+esc(x.title||"Tanpa judul")+'</b><small>'+esc([x.authors,x.year].filter(Boolean).join(" · ").slice(0,160)||"Metadata belum lengkap")+'</small></div>'+btn(x.role==="example"?"Contoh penulisan":"Sumber bukti","paper:"+i,"mini")+'</div>'}


function closeProjectPicker(){
  $("#project-picker").hidden=true;
  $("#switch").setAttribute("aria-expanded","false");
}
async function toggleProjectPicker(){
  const picker=$("#project-picker");
  if(!picker.hidden)return closeProjectPicker();
  catalog=await json("/api/projects");
  picker.innerHTML='<div class="project-picker-list" tabindex="0" aria-label="Daftar proyek">'
    +catalog.projects.map(item=>'<button type="button" class="navitem" data-a="open:'+item.id+'" '
      +(item.id===p?.id?'aria-current="true"':'')+'><span>'+esc(item.name)
      +'<small>'+item.count+' referensi</small></span></button>').join("")
    +'</div>'+btn("Proyek baru","new","mini");
  picker.hidden=false;
  $("#switch").setAttribute("aria-expanded","true");
}
function renderAbout(){
 root.innerHTML='<div class="about-litreva">'+heading("About Litreva","Ruang kerja riset untuk mencari literatur, mengelola bukti, dan menyusun manuskrip.",btn("Buka Home","go:home"))
   +'<section class="panel"><h2>Cara kerja</h2><p>Setiap proyek menyimpan pertanyaan riset, referensi, keputusan seleksi, matriks bukti, dan manuskrip. Overview menampilkan progres proyek.</p>'
   +'<p>Litreva Search mengirim kueri ke basis data yang dipilih. Simpan hasil yang relevan ke Pustaka untuk diteruskan ke Seleksi Studi dan Matriks Bukti. Jika penyedia AI sudah diatur, Litreva dapat membantu ekstraksi, penilaian artikel, penulisan draf, dan konsultasi proyek melalui <strong>Litreva Advice</strong> sebagai pembimbing, rekan sejawat, atau editor jurnal. Periksa hasil AI terhadap sumber aslinya sebelum digunakan.</p></section>'
   +'<section class="panel"><h2>Cara menggunakan</h2><ol>'
   +'<li>Buka <strong>Home</strong>, lalu buat proyek baru atau mulai dari prompt.</li>'
   +'<li>Di <strong>Overview</strong>, lengkapi pertanyaan riset dan kerangka seperti PICO, PECO, atau PEO bila sesuai.</li>'
   +'<li>Cari artikel di <strong>Litreva Search</strong> atau impor referensi dan PDF ke <strong>Pustaka</strong>.</li>'
   +'<li>Untuk tinjauan sistematis, catat keputusan di <strong>Seleksi Studi</strong>, rangkum data di <strong>Matriks Bukti</strong>, dan nilai studi melalui <strong>Critical appraisal</strong>.</li>'
   +'<li>Susun naskah di <strong>Manuskrip</strong>. Gunakan menu ekspor proyek untuk menyimpan salinan JSON atau Markdown.</li>'
   +'</ol></section><section class="panel"><h2>Bagaimana Litreva dibuat</h2>'
   +'<p>Antarmukanya dibuat dengan HTML, CSS, dan JavaScript. Layanan Python menangani pencarian ilmiah, pengolahan dokumen, dan koneksi penyedia AI. Pada versi lokal, proyek disimpan dalam basis data SQLite.</p>'
   +'<p>Di Windows, jalankan peluncur Litreva dan buka <a href="http://127.0.0.1:8765">Litreva di localhost</a>. Pencarian basis data daring membutuhkan internet. Sumber tertentu juga membutuhkan kunci API atau langganan.</p></section>'
   +'<section class="panel"><h2>Pengembang</h2><h3>Fahmi Achmad Darojat</h3>'
   +'<p>Memiliki minat pada bidang medis, inovasi, dan penelitian. Eksplorasi risetnya mencakup bioteknologi, akustik, dan agrikultur inovatif.</p>'
   +'<div class="actions"><a class="btn" href="https://kazadarojat.github.io/cv/#about" target="_blank" rel="noopener noreferrer">Profil pengembang</a>'
   +'<a class="btn" href="https://wa.me/6285135336002" target="_blank" rel="noopener noreferrer">WhatsApp · +62 851-3533-6002</a></div></section></div>';
}
function render(){
 updateModelChip();
 if(view!=="fullpaper"&&typeof fpCleanupZen==="function")fpCleanupZen();
 progressObserver?.disconnect();
 closeProjectPicker();
 closeWorkspaceMenu();
 $("#switch").hidden=!p;
 $("#switch").innerHTML=p?'<span>'+esc(p.name)+'</span> ⌄':"";
 $("#crumb").textContent=ui(labels[view]);
 $("#settings").setAttribute("aria-label",ui("Pengaturan Litreva"));
 $("#menu").setAttribute("aria-label",ui("Buka navigasi"));
 $("#nav").innerHTML=navButton("home","Home")+groups.map(([group,items])=>'<div class="navlabel">'+ui(group==="Proyek aktif"&&!p?"Riset proyek":group)+'</div>'+items
   .filter(([key])=>["assistant","overview","prospero","advice","quality","fullpaper","consensus"].includes(key)||!p?.methods.tools||p.methods.tools.includes(key)).map(([key,label])=>navButton(key,label)).join("")).join("")
   +navButton("profile","Profil Peneliti")+navButton("about","About Litreva");
 if(view==="home"){renderHome()}
 else if(view==="about"){renderAbout()}
 else if(view==="profile"){
   root.innerHTML=heading("Profil Peneliti","Kelola profil ORCID dan mulai proyek dari rekam jejak riset.",btn("Home","go:home"))
     +'<div id="researcher-profile" class="stack"><p role="status">Memuat profil…</p></div>';
   teamUI.profile($("#researcher-profile"),async prompt=>{
     await loadRoute("#home");
     const field=$("#research-prompt");
     field.value=prompt;
     field.dispatchEvent(new Event("input",{bubbles:true}));
     field.scrollIntoView({block:"center"});
     field.focus({preventScroll:true});
   });
 }
 else if(view==="overview"){renderOverview()}
 else if(view==="prospero"){renderProspero()}
 else if(view==="search"){renderDiscovery()}
 else if(view==="explore"){renderCitationExplore()}
 else if(view==="metrics"){renderCitationMetrics()}
 else if(view==="consensus"){renderConsensus()}
 else if(view==="ask"){renderAskPapers()}
 else if(view==="advice"){renderAdvice()}
 else if(view==="assistant"){renderAssistant()}
 else if(view==="prisma"){renderPrisma()}
 else if(view==="meta"){renderMeta()}
 else if(view==="chart"){renderDataChart()}
 else if(view==="quality"){renderReviewQuality()}
 else if(view==="aiappraisal"){renderAiAppraisal()}
 else if(view==="library"){renderProjectLibrary()}
 else if(view==="matrix"){renderEvidenceMatrix()}
 else if(view==="draft"){renderManuscript();renderSubmissionPanel()}
 else if(view==="fullpaper"){renderFullpaper()}
 else if(view==="studio"){renderVisualStudio()}
 else if(view==="screening" && teamState.enabled){root.innerHTML=heading("Seleksi studi","Keputusan disimpan dengan identitas akun masing-masing.")+'<section id="screening-workspace" class="panel stack"></section>';teamUI.screen(p.id,evidencePapers(),$("#screening-workspace"),p);} else if(view==="synthesis"){root.innerHTML=heading("Sintesis dan klaim","Bandingkan bukti dan tinjau kesimpulan manuskrip.",btn("Ekspor laporan bukti","export-research-report"));const section=document.createElement("section");root.append(section);window.renderAnalysis({p,root:section,save,esc,notify,verify:button=>run(async()=>{await save();p=await json("/api/claims/verify",payload({consent:true}));render();notify("Pemeriksaan klaim tersimpan.")},button)});} else {root.innerHTML="";window.renderMethods(view,{p,root,save,esc,notify})}
 if(view==="screening"&&(!teamState.enabled||p.access_role==="owner"))root.insertAdjacentHTML("afterbegin",'<div class="actions withgap">'
   +btn("Asisten screening AI","screening-ai")+btn("Tahun inklusi · "+publicationYearSummary(p.methods.publicationYears),"publication-years")+'</div>');
}

async function run(fn,el){if(busy)return;busy=true;let old;if(el?.tagName==="BUTTON"){old=el.textContent;el.disabled=true;el.textContent="Memproses…"}try{await fn()}catch(e){notify(e.message);if(dialog.open){let n=$("#modalerror");if(!n){n=document.createElement("p");n.id="modalerror";n.className="notice";$("#dialogbody").append(n)}n.textContent=e.message}}finally{busy=false;if(old!==undefined){el.disabled=false;el.textContent=old}}}
function testBox(host){let b=host.querySelector(".test-box");if(!b){b=document.createElement("p");b.className="test-box";host.append(b)}return b}
async function runTest(host,path,body){
  const box=testBox(host);box.className="test-box";box.textContent="Menguji koneksi…";
  let r;try{r=await json(path,body)}catch(e){r={ok:false,error:e.message}}
  box.className="test-box "+(r.ok?"ok":"bad");
  box.textContent=r.ok?"✓ Berhasil terhubung ("+r.ms+" ms). Kunci dan layanan bisa dipakai.":"✗ Gagal: "+r.error;
  return r;
}
// Test before saving. If it fails, the next click saves anyway (for services that block the test request).
async function gateTest(host,path,body){
  if(host.dataset.skipTest==="1")return true;
  const r=await runTest(host,path,body);
  if(r.ok)return true;
  host.dataset.skipTest="1";
  testBox(host).textContent+=" — Perbaiki datanya, atau klik tombol yang sama sekali lagi untuk tetap menyimpan tanpa lulus uji.";
  host.addEventListener("input",()=>{delete host.dataset.skipTest},{once:true});
  return false;
}
const PROVIDER_TEMPLATES={
  google:{url:"https://generativelanguage.googleapis.com/v1beta/openai",model:"gemini-3.5-flash-lite",embedding:"gemini-embedding-001",
    keyhint:"Tempel kunci dari Google AI Studio",
    hint:"Google AI Studio: buat kunci di aistudio.google.com/apikey, lalu tekan Uji koneksi. Model lama (mis. gemini-2.5-flash) bisa ditolak untuk akun baru; jika model ditolak, ganti dengan model Gemini yang masih tersedia."}
};
document.addEventListener("change",e=>{
  if(e.target.id!=="provider-template")return;
  const t=PROVIDER_TEMPLATES[e.target.value],hint=$("#template-hint");
  if(!t){hint.hidden=true;return}
  $("#endpoint").value=t.url;$("#model").value=t.model;$("#embedding-model").value=t.embedding;
  const key=$("#key");if(key.value===KEY_MASK)key.value="";key.placeholder=t.keyhint||"Tempel kunci API";key.focus();
  hint.textContent=t.hint;hint.hidden=false;
});
// Tidy a pasted Base URL: add https://, drop spaces, ?key=..., #fragment and a trailing /chat/completions.
function cleanEndpoint(){
  const f=$("#endpoint");let v=f.value.trim().replace(/\s+/g,"");
  if(v&&!/^[a-z]+:\/\//i.test(v))v=(/^(localhost|127\.0\.0\.1)/.test(v)?"http://":"https://")+v;
  try{
    const u=new URL(v),k=u.searchParams.get("key"),key=$("#key");
    if(k&&key&&(!key.value||key.value===KEY_MASK))key.value=k;
    u.search="";u.hash="";u.username="";u.password="";
    v=u.toString().replace(/\/+$/,"").replace(/\/chat\/completions$/,"");
  }catch(e){}
  f.value=v;return v;
}PROVIDER_TEMPLATES.nvidia={url:"https://integrate.api.nvidia.com/v1",model:"nvidia/nemotron-3.5-lightning-30b-a3b",embedding:"",keyhint:"Tempel kunci nvapi-... dari build.nvidia.com",
  hint:"NVIDIA NIM: buat kunci (nvapi-...) di build.nvidia.com. Chat teruji berjalan; model embedding NVIDIA belum tersedia untuk semua akun, jadi biarkan kosong dan pakai pencarian lokal."};
const KEY_MASK="••••••••••••••••";
function keyValue(){const v=$("#key").value;return v===KEY_MASK?"":v}
async function providerForm(){
  const saved=await json("/api/provider");
  const presets=saved.can_save?(await json("/api/provider-presets")).items:[];
  const presetList=saved.can_save?'<section class="preset-list"><h3>Preset tersimpan</h3>'
    +(presets.length?presets.map(x=>'<div class="preset-row"><div><b>'+esc(x.name)+'</b>'+(x.active?' <span class="tag">Aktif</span>':'')
      +'<small>'+esc(x.model)+' · '+esc(x.host)+(x.has_key?'':' · tanpa kunci')+'</small></div>'
      +'<button class="mini" data-a="preset-use" data-name="'+esc(x.name)+'">Pakai</button>'
      +'<button class="mini" data-a="preset-fill" data-name="'+esc(x.name)+'" data-url="'+esc(x.url)+'" data-model="'+esc(x.model)+'">Edit</button>'
      +'<button class="mini" data-a="preset-delete" data-name="'+esc(x.name)+'">Hapus</button></div>').join(""):'<p class="muted thin">Belum ada preset. Isi formulir di bawah, beri nama, lalu simpan sebagai preset.</p>')
    +'</section><hr>':"";
  modal("Penyedia AI",'<div class="stack provider-settings">'+presetList+'<p>Pilih Codex atau penyedia API.</p>'
    +btn("Gunakan akun Codex","setcodex","primary")+'<p>Codex memakai limit akun yang masuk.</p><hr>'
    +'<label>Templat penyedia<select id="provider-template"><option value="">Kustom / isi sendiri</option><option value="google">Google AI Studio (Gemini)</option><option value="nvidia">NVIDIA NIM</option></select></label><p class="muted thin" id="template-hint" hidden></p>'
    +input("Base URL API","endpoint",saved.url)+input("Nama model chat","model",saved.model)
    +input("Model embedding (opsional)","embedding-model",saved.embedding||catalog.embedding||"")
    +input("Model vision (opsional)","vision-model",saved.vision||catalog.vision||"")
    +'<label>Kunci API (opsional untuk model lokal)<input type="password" autocomplete="new-password" id="key" value="'+(saved.has_key?KEY_MASK:"")+'" placeholder="'+(saved.has_key?"●●●●●●●● tersimpan — kosongkan untuk tetap memakainya":"")+'"></label><div class="actions"><button type="button" class="mini" data-a="key-show">Tampilkan</button><button type="button" class="mini" data-a="key-copy">Salin</button></div>'
    +(saved.has_key?'<p class="muted thin">✓ Kunci API untuk Base URL ini sudah tersimpan di Windows (tidak ditampilkan demi keamanan). Kosongkan kolom kunci untuk tetap memakainya; kunci tidak dihapus saat Anda berganti penyedia.</p>':'')
    +(saved.can_save?'<label class="checkline"><input type="checkbox" id="provider-save" checked> Simpan di Windows dan aktifkan kembali setelah restart</label>':'')
    +btn("Uji koneksi","provider-test")+btn("Aktifkan penyedia API","setprovider","primary")
    +(saved.can_save?input("Nama preset (mis. Agnes cepat)","preset-name","")+btn("Simpan sebagai preset","preset-save"):"")+'</div>');
}
function scopusForm(){
  modal("API Scopus",'<form id="scopus-config" class="stack"><p>Status · '+(catalog.scopus?"Kredensial tersedia":"Kredensial belum tersedia")+'</p>'
    +'<p>Kunci Elsevier memerlukan akses Scopus. Kunci yang tidak disimpan hanya ada di memori server sampai server ditutup.</p>'
    +'<label>API key Elsevier<input type="password" name="key" autocomplete="off" maxlength="512" required></label>'
    +'<label>Token institusi (opsional)<input type="password" name="token" autocomplete="off" maxlength="512"></label>'
    +(catalog.can_save?'<label class="checkline"><input type="checkbox" name="save" checked> Simpan di Windows (terenkripsi untuk akun Windows ini) dan aktifkan lagi setelah restart</label>':"")
    +'<div class="actions"><button type="button" class="btn" data-a="scopus-test">Uji koneksi</button><button class="primary" type="submit">Simpan API Scopus</button>'
    +'<button type="button" class="btn" data-a="scopus-clear">Hapus kredensial</button></div></form>');
  $("#scopus-config").onsubmit=event=>{
    event.preventDefault();
    const form=event.currentTarget;
    run(async()=>{
      if(!await gateTest(form,"/api/scopus-test",{key:form.elements.key.value,token:form.elements.token.value}))return;
      const result=await json("/api/scopus-config",{key:form.elements.key.value,token:form.elements.token.value,save:form.elements.save?.checked===true});
      catalog.scopus=result.configured;
      dialog.close();
      notify("Kredensial disimpan. Pilih Scopus pada basis data pencarian.");
    },event.submitter);
  };
}
function projectForm(fresh,destination="overview"){modal(fresh?"Proyek baru":"Pengaturan proyek",'<div class="stack">'+input("Nama proyek","name",fresh?"":p.name)+input("Pertanyaan riset","question",fresh?"":p.question,true)+input("Kerangka awal · satu bagian per baris","outline",fresh?"":p.outline,true)+'<label>Bahasa manuskrip<select id="lang"><option>Indonesia</option><option>English</option></select></label>'+btn(fresh?"Buat proyek":"Simpan pengaturan",fresh?"create:"+destination:"update","primary")+"</div>");$("#lang").value=fresh?"Indonesia":p.language}
function consent(action){modal(action==="extract"?"Ekstraksi bukti":"Usulan manuskrip",'<div class="stack"><p>Mode lokal menggunakan teks sumber yang ada di perangkat. '+(catalog.ai?"Penyedia AI yang terkonfigurasi: "+esc(catalog.provider):"Mode generatif tersedia setelah penyedia AI dikonfigurasi.")+'</p>'+(catalog.ai?'<label><span><input type="checkbox" id="consent"> Izinkan pengiriman kutipan dan, untuk penulisan, prompt proyek serta log pencarian ke penyedia untuk tindakan ini.</span></label>':'')+btn("Jalankan",action==="extract"?"doextract":"doproposal","primary")+'</div>')}
let proposal;
async function action(a,el){const [op,arg,sub]=a.split(":");if(await manageProjects(op,arg,sub)||await workflowAction(op,arg))return;if(op==="go"){
  if(!p&&!workspacePages.includes(arg))return action("app:"+arg,el);
  await loadRoute(workspacePages.includes(arg)?"#"+arg:"#project/"+p.id+"/"+arg);return
 }
 if(op==="revelation")return openRevelation();
 if(op==="profile"){dialog.close();return loadRoute("#profile");}
 if(op==="scopus-settings")return scopusForm();
 if(op==="wos-settings")return wosForm();
 if(op==="key-show"||op==="key-copy"){
   const field=$("#key");
   if(op==="key-show"&&field.type==="text"){field.type="password";setTimeout(()=>el.textContent="Tampilkan",50);return}
   let value=field.value;
   if(value===KEY_MASK||!value){value=(await json("/api/provider-key",{url:cleanEndpoint()})).key||"";if(!value)return notify("Belum ada kunci tersimpan untuk Base URL ini.")}
   if(op==="key-copy"){await navigator.clipboard.writeText(value);return notify("Kunci disalin ke clipboard.")}
   field.value=value;field.type="text";setTimeout(()=>el.textContent="Sembunyikan",50);return;
 }
 if(op==="provider-test"){
   await runTest($("#dialogbody"),"/api/provider-test",{url:cleanEndpoint(),model:$("#model").value,key:keyValue()});
   return;
 }
 if(op==="scopus-test"){
   const f=$("#scopus-config").elements;
   await runTest($("#scopus-config"),"/api/scopus-test",{key:f.key.value,token:f.token.value});
   return;
 }
 if(op==="wos-test"){
   await runTest($("#wos-form"),"/api/wos-test",{key:$("#wos-form").elements.key.value});
   return;
 }
 if(op==="preset-use"){
   await json("/api/provider-preset/use",{name:el.dataset.name});
   catalog=await json("/api/projects");updateModelChip();
   $("#generation-form")?.dispatchEvent(new Event("providerchange"));
   notify("Preset \""+el.dataset.name+"\" aktif.");
   return providerForm();
 }
 if(op==="preset-delete"){
   if(!confirm("Hapus preset \""+el.dataset.name+"\"? Kunci API di preset ini ikut terhapus."))return;
   await json("/api/provider-preset/delete",{name:el.dataset.name});
   return providerForm();
 }
 if(op==="preset-fill"){
   $("#endpoint").value=el.dataset.url;$("#model").value=el.dataset.model;$("#preset-name").value=el.dataset.name;
   $("#key").value="";$("#key").placeholder="Kosongkan untuk memakai kunci yang tersimpan";$("#key").focus();
   return;
 }
 if(op==="preset-save"){
   const name=$("#preset-name").value.trim();
   await json("/api/provider-preset",{name,url:cleanEndpoint(),model:$("#model").value,key:keyValue(),
     embedding:$("#embedding-model").value,vision:$("#vision-model").value});
   notify("Preset \""+name+"\" disimpan.");
   return providerForm();
 }
 if(op==="setcodex"){
   await json("/api/provider",{kind:"codex"});
   catalog=await json("/api/projects");
   updateModelChip();
   $("#generation-form")?.dispatchEvent(new Event("providerchange"));
   dialog.close();
   notify("Codex aktif untuk sesi ini.");
   return;
 }
 if(op==="setprovider"){
   if(!await gateTest($("#dialogbody"),"/api/provider-test",{url:cleanEndpoint(),model:$("#model").value,key:keyValue()}))return;
   const save=$("#provider-save")?.checked===true;
   await json("/api/provider",{save,reuse_key:$("#provider-reuse")?.checked===true,url:cleanEndpoint(),model:$("#model").value,key:keyValue(),
     embedding:$("#embedding-model").value,vision:$("#vision-model").value});
   catalog=await json("/api/projects");
   updateModelChip();
   $("#generation-form")?.dispatchEvent(new Event("providerchange"));
   dialog.close();
   notify(save?"Penyedia AI disimpan dan aktif.":"Penyedia AI aktif untuk sesi ini.");
   return;
 }
 if(op==="scopus-clear"){
   const result=await json("/api/scopus-config",{clear:true});
   catalog.scopus=result.configured;dialog.close();
   notify(result.configured?"Kredensial sesi dihapus. Konfigurasi server masih aktif.":"Kredensial sesi dihapus.");
   return;
 }
 if(op==="appearance")return openAppearance();
 if(op==="app-language")return openAppLanguage();
 if(op==="research-exports"){modal("Ekspor hasil riset",'<div class="stack">'+btn("PowerPoint","export:pptx")+btn("Manuskrip LaTeX","export:latex")+btn("Poster LaTeX","export:poster")+'</div>');return}

 if(op==="app"&&arg!=="home"&&Object.hasOwn(labels,arg)){
   if(p){await loadRoute("#project/"+p.id+"/"+arg);return}
   if(!catalog.projects.length)return projectForm(true,arg);
   modal("Pilih proyek · "+labels[arg],'<div class="stack">'+catalog.projects.map(project=>
     btn(project.name,"open:"+project.id+":"+arg)).join("")+btn("Proyek baru","new:"+arg,"primary")+'</div>');
   return;
 }
 if(op==="new"||op==="settings")return projectForm(op==="new",arg);
 if(op==="create"||op==="update"){const fields={name:$("#name").value.trim(),question:$("#question").value.trim(),outline:$("#outline").value,language:$("#lang").value};if(!fields.name)throw Error("Isi nama proyek.");if(op==="create"){if(pending)await save();p=await json("/api/new",fields);localStorage.setItem("litrevaProject",p.id);catalog.projects.unshift({...p,count:0});dialog.close();showRoute(arg||"overview");}else{Object.assign(p,fields);await save();dialog.close();render()}return}
 if(op==="teamreview")return teamUI.screen(p.id,evidencePapers());if(op==="account"){dialog.close();return teamUI.account()}if(op==="members"){dialog.close();return teamUI.members(p.id)}if(op==="provider")return providerForm();if(op==="switch")return toggleProjectPicker();
 if(op==="open"){await loadRoute("#project/"+arg+"/"+(sub||"overview"));dialog.close();return}
 if(op==="import"){modal("Impor referensi",'<div class="stack"><label>Berkas PDF, RIS, BibTeX, atau daftar DOI<input type="file" id="files" multiple accept=".pdf,.ris,.bib,.bibtex,.doi,.txt"></label><label>Atau impor folder PDF<input type="file" id="pdf-folder" webkitdirectory multiple></label>'+input("Atau masukkan DOI","doi")+'<label>Peran<select id="role"><option value="evidence">Sumber bukti</option><option value="example">Contoh penulisan</option></select></label>'+btn("Impor ke pustaka","doimport","primary")+'</div>');return}
 if(op==="doimport"){const files=[...$("#files").files,...Array.from($("#pdf-folder").files).filter(file=>/\.pdf$/i.test(file.name))],doi=$("#doi").value.trim(),role=$("#role").value;if(doi)files.push(new File([doi],"references.doi"));if(!files.length)throw Error("Pilih berkas atau masukkan DOI.");const errors=[];for(const f of files){try{if(f.size>30*1024*1024)throw Error("Batas 30 MB per berkas.");const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result.split(",")[1]);r.onerror=rej;r.readAsDataURL(f)});p=await json("/api/import",payload({filename:f.name,file:data,role}))}catch(e){errors.push(f.name+" — "+e.message)}}render();if(errors.length)throw Error(errors.join(" · "));dialog.close();notify("Impor selesai.");return}

 if(["library-pdf","library-retrieve","library-ask","library-metadata","library-upload"].includes(op)){
   const paper=p.papers[Number(arg)];
   if(!paper)throw Error("Referensi tidak ditemukan.");
   if(op==="library-upload")return manualPdfForm(paper);
   if(op==="library-metadata"){
     if(pending)await save();
     p={...p,...await json("/api/library/complete-metadata",payload({paper_id:paper.id}))};
     const updated=p.papers.find(item=>item.id===paper.id);
     render();
     notify(updated.doi&&updated.abstract?"DOI dan abstrak tersedia.":"Metadata belum lengkap. Periksa sumber atau lengkapi secara manual.");
     return;
   }
   if(op==="library-ask"){
     dialog.close();
     showRoute("ask");
     const form=$("#ask-papers");
     for(const checkbox of form.querySelectorAll('[name="paper"]'))checkbox.checked=checkbox.value===paper.id;
     form.elements.question.focus();
     return;
   }
   if(op==="library-pdf")return openLibraryPdf(paper);
   if(pending)await save();
   p=await json("/api/retrieve-fulltext",payload({paper_id:paper.id}));
   const result=p.methods.agentic.retrieval[paper.id];
   render();
   notify(result.detail);
   const updated=p.papers.find(item=>item.id===paper.id);
   if(updated?.pages?.length)await openLibraryPdf(updated);
   return;
 }
 if(op==="paper"){const x=p.papers[+arg];modal("Detail referensi",'<div class="stack">'+input("Judul","ptitle",x.title)+input("Penulis","pauthors",x.authors)+input("DOI","paperdoi",x.doi||"")+input("Abstrak","paperabstract",x.abstract||"",true)+'<label>Tahun publikasi<input id="pyear" type="number" min="1400" max="2199" value="'+esc(x.year)+'"></label>'+'<p class="muted">'+esc([x.year,x.doi].filter(Boolean).join(" · "))+' · '+(x.pages?.length||0)+' halaman</p><label>Peran<select id="prole"><option value="evidence">Sumber bukti</option><option value="example">Contoh penulisan</option></select></label><label><span><input id="excluded" type="checkbox" '+(x.excluded?"checked":"")+'> Keluarkan dari korpus analisis</span></label>'+input("ID studi (sama untuk laporan dari studi yang sama)","studyid",x.study_id||"")+input("Tag (pisahkan dengan koma)","tags",(x.tags||[]).join(", "))+input("Catatan","notes",x.notes||"",true)+libraryPdfActions(x)+(x.pages?.length?btn("Anotasi PDF","annotations:"+arg):"")+'<details><summary>Baca teks sumber</summary><div class="long">'+(x.pages?.length?x.pages.map((t,i)=>'<h4>Halaman '+(i+1)+'</h4><pre>'+esc(t)+'</pre>').join(""):'<pre>'+esc(x.abstract||"Teks belum tersedia.")+'</pre>')+'</div></details>'+btn("Simpan referensi","paperupdate:"+arg,"primary")+'</div>');$("#prole").value=x.role||"evidence";return}
 if(op==="no-ref")return openNoRefReview();
 if(op==="paperupdate"){const x=p.papers[+arg],year=$("#pyear");if(!year.reportValidity())return;Object.assign(x,{title:$("#ptitle").value,authors:$("#pauthors").value,doi:$("#paperdoi").value.trim(),abstract:$("#paperabstract").value.trim(),year:year.value,role:$("#prole").value,notes:$("#notes").value,study_id:$("#studyid").value.trim(),tags:$("#tags").value.split(",").map(t=>t.trim()).filter(Boolean),excluded:$("#excluded").checked});if(x.excluded||x.role==="example")p.claims.filter(c=>c.paper_id===x.id||c.paper_ids?.includes(x.id)).forEach(c=>c.stale=true);await save();dialog.close();render();return}
 if(op==="citation-ai-run"){
   const paper=libFindPaper(arg);
   if(!paper)throw Error("Referensi tidak ditemukan.");
   const data=libCitationData(paper);
   if(!data?.statements?.length)throw Error("Ambil pernyataan sitasi terlebih dahulu.");
   if(!$("#lib-cite-ai-consent")?.checked)throw Error("Setujui pengiriman cuplikan sitasi ke penyedia AI.");
   if(pending)await save();
   const contexts=data.statements.map(statement=>statement.context);
   const response=await json("/api/citation-statements",payload({classify:contexts,consent:true}));
   const items=Array.isArray(response.items)?response.items:[];
   const byId=new Map(items.map(item=>[Number(item.id),item]));
   let aiCount=0;
   const next=JSON.parse(JSON.stringify(data));
   next.statements=next.statements.map((statement,index)=>{
     const label=byId.get(index);
     if(!label||!Object.hasOwn(LIB_CITATION_STANCES,label.stance))return statement;
     if(label.classification==="ai")aiCount+=1;
     return {...statement,stance:label.stance,classification:label.classification};
   });
   next.summary=libCitationSummary(next.statements);
   next.mode=aiCount?"ai":"heuristic";
   await libStoreCitation(paper,next);
   dialog.close();
   libState.tab="citations";
   libPaintInspector();
   notify(aiCount?"Klasifikasi AI diterapkan pada "+aiCount+" pernyataan.":"AI tidak mengembalikan label; heuristik dipertahankan.");
   return;
 }
 if(op==="column")return matrixColumnForm(arg);
 if(op==="matrix-preset")return matrixPresetForm();
 if(op==="matrix-ai")return matrixAiForm(arg,sub);
 if(op==="screening-ai")return screeningAiForm();
 if(op==="publication-years")return openPublicationYears();
 if(op==="semantic-search")return semanticSearchForm();
 if(op==="library-connector")return libraryConnectorForm();
 if(op==="visual-extraction")return visualExtractionForm(arg,sub);
 if(op==="export-research-report")return exportResearchReport();
 if(op==="export-paper-chat")return reviewDownload("litreva-tanya-artikel.json",JSON.stringify(p.methods.paperChat||[],null,2),"application/json");
 if(op==="team-matrix")return teamMatrixForm(arg,sub);
 if(op==="extract"||op==="propose"){if(pending)await save();return consent(op)}
 if(op==="doextract"){const approved=!!$("#consent")?.checked;const papers=evidencePapers().filter(x=>!x.excluded&&!(p.official_exclusions||[]).includes(x.id));if(!papers.length)throw Error("Tambahkan sumber bukti terlebih dahulu.");for(const x of papers){for(const c of p.columns){$("#dialogtitle").textContent="Mengekstrak · "+c;p=await json("/api/extract",payload({paper_id:x.id,column:c,consent:approved}))}}dialog.close();render();return}
 if(op==="cell"){const x=p.papers[+arg],c=p.columns[+sub],z=p.cells.find(v=>v.paper_id===x.id&&v.column===c)||{};modal(c,'<div class="stack"><b>'+esc(x.title)+'</b>'+input("Nilai","value",z.value,true)+input("Kutipan sumber","quote",z.quote,true)+input("Halaman PDF (kosong untuk abstrak)","page",z.page??"")+pdfLink(x,z.page)+(z.proposal?.quote?'<p>Usulan AI · '+esc(z.proposal.value)+'</p><blockquote>'+esc(z.proposal.quote)+'</blockquote>'+pdfLink(x,z.proposal.page):"")+btn("Isi sel dengan AI","matrix-ai:"+arg+":"+sub)+((!teamState.enabled||p.access_role==="owner")&&x.pages?.length?btn("Ekstraksi gambar atau formula","visual-extraction:"+arg+":"+sub):"")+visualProof(z)+'<details><summary>Baca sumber</summary><pre class="long">'+esc(x.pages?.map((t,i)=>'Halaman '+(i+1)+'\n'+t).join("\n")||x.abstract||"Teks tidak tersedia.")+'</pre></details>'+(teamState.enabled?btn("Rekonsiliasi reviewer","team-matrix:"+arg+":"+sub):"")+(p.access_role==="owner"||!teamState.enabled?btn("Simpan koreksi","fix:"+arg+":"+sub,"primary"):"")+'</div>');return}
 if(op==="fix"){const x=p.papers[+arg],c=p.columns[+sub],v=$("#value").value.trim(),quote=$("#quote").value.trim(),page=Number($("#page").value)||null,source=(page?x.pages?.[page-1]:x.abstract)||"";if(quote&&!source.includes(quote)&&!x.table_blocks?.[page]?.some(block=>block.includes(quote)))throw Error("Kutipan harus sama dengan teks atau cuplikan tabel pada lokasi sumber.");p.cells=p.cells.filter(z=>!(z.paper_id===x.id&&z.column===c));p.cells.push({paper_id:x.id,column:c,value:v,quote,page,manual:true,status:quote?"found":"needs_review"});p.claims.filter(z=>z.paper_id===x.id).forEach(z=>z.stale=true);await save();dialog.close();render();return}
 if(op==="doproposal"){proposal=await json("/api/propose",payload({consent:!!$("#consent")?.checked}));modal("Tinjau usulan draf",'<pre class="long">'+esc(proposal.text)+'</pre>'+btn("Gunakan draf ini","accept","primary")+' '+btn("Tolak","close"));return}
 if(op==="accept"){p.history.push({text:p.draft,at:new Date().toISOString()});p.draft=proposal.text;p.claims=proposal.claims||[];p.ai_history.push({at:new Date().toISOString(),action:"Usulan draf diterima",model:proposal.source});await save();proposal=null;dialog.close();render();return}
 if(op==="savedraft"){const old=await json("/api/project/"+p.id);if(old.draft!==p.draft)p.history.push({text:old.draft,at:new Date().toISOString()});await save();render();notify("Naskah tersimpan.");return}
 if(op==="claim"){const z=p.claims[+arg],x=p.papers.find(v=>v.id===z.paper_id);modal("Jejak bukti",'<p>'+esc(z.text)+'</p><b>'+esc(x?.title)+'</b><p>'+esc(z.page?"Halaman "+z.page:"Abstrak")+'</p><blockquote>'+esc(z.quote)+'</blockquote>'+pdfLink(x,z.page)+visualProof(z));return}
 if(op==="versions"){modal("Riwayat revisi",p.history.slice().reverse().map((x,i)=>'<details><summary>'+esc(x.at)+'</summary><pre>'+esc(x.text)+'</pre>'+btn("Pulihkan","restore:"+(p.history.length-1-i),"mini")+'</details>').join("")||"Belum ada revisi sebelumnya.");return}
 if(op==="close"){dialog.close();return}
 if(op==="export"){if(["docx","pdf","latex"].includes(arg)){const missing=missingStatements();if(missing.length&&!confirm("Deklarasi penulis belum lengkap:\n- "+missing.join("\n- ")+"\n\nEkspor sebagai draf yang belum siap submit?"))return;const weak=new Set(p.claims.filter(c=>c.support&&c.support.verdict!=="supported"&&p.draft.includes(c.text)).map(c=>c.text)).size;if(weak&&!confirm(weak+" kalimat dinilai AI belum didukung penuh oleh kutipannya (lihat Sintesis & klaim). Tetap ekspor?"))return}if(pending)await save();const r=await req("/api/export",payload({format:arg,...(sub?{citation_style:sub}:{})}));if(sub&&dialog.open)dialog.close();const href=URL.createObjectURL(await r.blob()),link=document.createElement("a");link.href=href;const title=["docx","pdf"].includes(arg)?p.methods.manuscript?.title||p.name:p.name;link.download="Litreva - "+title.replace(/[<>:"/\\|?*]/g," ").trim()+(arg==="poster"?" - poster":arg==="audit"?" - bundel audit":["docx","pdf"].includes(arg)&&p.methods.manuscript?.overrideStatus==="selection_report"?" - laporan seleksi":"")+"."+(arg==="bibtex"?"bib":["package","audit"].includes(arg)?"zip":arg==="csl"?"json":["latex","poster"].includes(arg)?"tex":arg);link.click();setTimeout(()=>URL.revokeObjectURL(href),1000);return}
}
document.addEventListener("click",e=>{const el=e.target.closest("[data-a]");if(el)run(()=>action(el.dataset.a,el),el)});
document.addEventListener("click",e=>{
  if(!e.target.closest("#switch, #project-picker")||e.target.closest("#project-picker [data-a='new']"))closeProjectPicker();
  if(!e.target.closest("#settings, #workspace-menu")||e.target.closest("#workspace-menu [data-a]"))closeWorkspaceMenu();
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&!$("#workspace-menu").hidden){
    closeWorkspaceMenu();
    $("#settings").focus();
  }
  if(e.key==="Escape"&&!$("#project-picker").hidden){
    closeProjectPicker();
    $("#switch").focus();
  }
});
function closeWorkspaceMenu(){
  $("#workspace-menu").hidden=true;
  $("#settings").setAttribute("aria-expanded","false");
}
$("#settings").onclick=()=>{
  const panel=$("#workspace-menu");
  if(!panel.hidden)return closeWorkspaceMenu();
  panel.innerHTML='<strong>'+esc(ui("Ruang kerja"))+'</strong><div class="stack">'
    +btn("Bahasa aplikasi","app-language","navitem")
    +(p&&view!=="home"?btn("Pengaturan proyek","settings","navitem")+(teamState.enabled?btn("Anggota proyek","members","navitem"):""):"")
    +btn("Profil","profile","navitem")
    +btn(teamState.enabled?"Akun dan sesi":"Aktifkan akun tim","account","navitem")+'</div>';
  panel.hidden=false;
  $("#settings").setAttribute("aria-expanded","true");
};
function syncSidebarToggle(){
  const menu=$("#menu"), hide=$("#sidebar-hide"), mobile=window.matchMedia("(max-width:760px)").matches;
  if(hide){const label=ui("Sembunyikan navigasi");hide.setAttribute("aria-label",label);hide.title=label;}
  if(!menu)return;
  if(mobile){
    const open=$("#sidebar").classList.contains("open");
    const label=ui(open?"Tutup navigasi":"Buka navigasi");
    menu.setAttribute("aria-label",label);menu.title=label;menu.setAttribute("aria-expanded",String(open));
    return;
  }
  const hidden=document.documentElement.dataset.sidebar==="hidden";
  const label=ui(hidden?"Tampilkan navigasi":"Sembunyikan navigasi");
  menu.setAttribute("aria-label",label);menu.title=label;menu.setAttribute("aria-expanded",String(!hidden));
}
function setSidebarHidden(hidden){
  if(hidden)document.documentElement.dataset.sidebar="hidden";
  else delete document.documentElement.dataset.sidebar;
  try{localStorage.setItem("litreva.sidebar",hidden?"hidden":"visible");}catch{}
  syncSidebarToggle();
}
function toggleSidebar(){
  if(window.matchMedia("(max-width:760px)").matches){
    $("#sidebar").classList.toggle("open");
    syncSidebarToggle();
  }else setSidebarHidden(document.documentElement.dataset.sidebar!=="hidden");
}
$("#menu").onclick=toggleSidebar;
$("#sidebar-hide").onclick=()=>{
  if(window.matchMedia("(max-width:760px)").matches){$("#sidebar").classList.remove("open");syncSidebarToggle();}
  else setSidebarHidden(true);
};
window.addEventListener("resize",syncSidebarToggle);
syncSidebarToggle();
$("#switch").onclick=()=>run(()=>teamState.enabled&&!teamState.user?teamUI.account():action("switch"));
window.onhashchange=()=>{if(!catalog||routeHash()===location.hash)return;run(async()=>{
  try{await loadRoute(location.hash,"replaceState");}catch(error){history.replaceState(null,"",routeHash());throw error;}
})};
window.onbeforeunload=e=>{if(pending){e.preventDefault();e.returnValue=""}};
(async()=>{
  const url=new URL(location.href), outcome=url.searchParams.get("orcid");
  if(outcome){url.searchParams.delete("orcid");history.replaceState(null,"",url);}
  const outcomes={
    gagal:"Otorisasi ORCID gagal atau kedaluwarsa. Coba kembali.",
    "id-berbeda":"ORCID yang diotorisasi berbeda dari ORCID iD yang dimasukkan.",
    "sudah-terhubung":"Hubungan ORCID bertentangan dengan tautan akun yang sudah ada.",
    "profil-terbatas":"Rekaman publik ORCID belum berhasil disinkronkan."
  };
  teamState=await teamUI.status();
  if(teamState.enabled&&!teamState.user){
    root.innerHTML=heading("Masuk ke Litreva","Buka proyek dengan akun tim Anda.",btn("Masuk","account","primary"));
    await teamUI.account();
  }else{
    catalog=await json("/api/projects");
    await loadRoute(outcome==="profil"||outcome==="profil-terbatas"?"#profile":location.hash||"#home","replaceState");
  }
  if(Object.hasOwn(outcomes,outcome))notify(outcomes[outcome]);
})().catch(e=>{root.textContent=e.message});
