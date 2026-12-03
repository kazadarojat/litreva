/* Optional accounts and independent screening for the local workspace. */
window.teamUI = (() => {
  "use strict";
  const text = value => String(value ?? "").replace(/[&<>"']/g, ch =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const roles = {owner:"Pemilik",reviewer:"Reviewer",reader:"Pembaca"};
  const decisions = {include:"Sertakan",exclude:"Keluarkan",unavailable:"Laporan tidak diperoleh",pending:"Menunggu keputusan",conflict:"Perlu resolusi"};
  async function request(action, payload={}) {
    const response=await fetch("/api/team/"+action,{method:"POST",credentials:"same-origin",
      headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const data=await response.json();
    if (!response.ok) throw new Error(data.error || "Permintaan tim gagal.");
    return data;
  }
  async function orcidRequest(action,payload={}){
    const response=await fetch("/api/orcid/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||"ORCID belum dapat diakses.");
    return data;
  }
  function orcidForm(body, config, label, ident=""){
    if(!config.configured){
      body.insertAdjacentHTML("beforeend",'<p class="muted">Masuk dengan ORCID tersedia setelah administrator mengatur OAuth ORCID di server.</p>');
      return;
    }
    if(config.origin!==location.origin){
      body.insertAdjacentHTML("beforeend",'<p><a href="'+text(config.origin)+'/#home">Buka alamat Litreva untuk ORCID</a></p>');
      return;
    }
    body.insertAdjacentHTML("beforeend",'<form class="team-form stack" data-orcid><label>ORCID iD (opsional)<input name="orcid" maxlength="19" placeholder="0000-0000-0000-0000" value="'+text(ident)+'"></label>'
      +'<button type="submit" class="btn">'+text(label)+'</button></form>');
    formHandler(body.querySelector("[data-orcid]"),body,async data=>{
      const result=await orcidRequest("start",data);
      location.assign(result.url);
    });
  }
  async function profileRequest(action, payload={}) {
    const response=await fetch("/api/profile/"+action,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(payload)});
    if (!response.ok) {
      const result=await response.json().catch(()=>({}));
      throw Object.assign(Error(result.error||"Profil peneliti belum dapat dibuka."),{status:response.status});
    }
    return action==="export"?response.blob():response.json();
  }
  const profileIds=["Scopus Author ID","Web of Science ID","Google Scholar ID","SINTA ID"];
  const demoAvatarKey="litrevaDemoAvatar";

  function researcherAvatar(profile) {
    const avatar=profile.avatar||{};
    if(avatar.kind==="photo"&&/^[a-z0-9+/=]+$/i.test(avatar.value))return '<img alt="Foto profil" src="data:image/jpeg;base64,'+text(avatar.value)+'">';
    return text(avatar.kind==="emoji"?avatar.value:profile.name.trim().split(/\s+/).slice(-2).map(part=>part[0].toUpperCase()).join(""));
  }

  function researcherField(label,key,value="",multiline=false,max=200) {
    return '<label>'+text(label)+(multiline?'<textarea rows="3" name="'+text(key)+'" maxlength="'+max+'">'+text(value)+'</textarea>'
      :'<input name="'+text(key)+'" maxlength="'+max+'" value="'+text(value)+'">')+'</label>';
  }

  function publicationCharts(works) {
    const years=new Map(), types=new Map();
    for(const {year,type} of works){
      if(/^\d{4}$/.test(year??""))years.set(year,(years.get(year)||0)+1);
      const category=type||"Belum diklasifikasikan";
      types.set(category,(types.get(category)||0)+1);
    }
    function chart(title, entries){
      const maximum=Math.max(1,...entries.map(([,count])=>count));
      return '<section class="profile-section profile-chart"><h3>'+title+'</h3>'
        +(entries.length?'<ul>'+entries.map(([label,count])=>'<li><span>'+text(label)+'</span><span class="profile-bar" aria-hidden="true"><i style="width:'+Math.round(count/maximum*100)+'%"></i></span><strong>'+count+'</strong></li>').join("")+'</ul>'
          :'<p class="muted">Belum ada tahun publikasi yang tersedia.</p>')+'</section>';
    }
    return '<div class="profile-chart-grid">'+chart("Publikasi per tahun",[...years].sort((a,b)=>b[0]-a[0]))
      +chart("Jenis publikasi",[...types].sort((a,b)=>b[1]-a[1]))+'</div>';
  }
  function profileHistory(label,items) {
    const tableSections={"Pendidikan":["Periode","Program","Institusi"],
      "Pengalaman profesional":["Periode","Posisi"],
      "Sertifikasi dan pelatihan":["Tahun","Pelatihan"],
      "Penghargaan":["Tahun","Penghargaan"]};
    const cols=tableSections[label];
    const content=cols?'<div class="profile-table-wrap" tabindex="0" role="region" aria-label="'+text(label)+'"><table class="profile-table"><thead><tr>'
      +cols.map(col=>'<th scope="col">'+col+'</th>').join("")+'</tr></thead><tbody>'
      +items.map(row=>{const parts=row.split(" · ");return '<tr>'+cols.map((_,i)=>'<td>'+text(parts[i]||"—")+'</td>').join("")+'</tr>';}).join("")
      +'</tbody></table></div>':profileList(items,item=>item);
    return '<details class="profile-section"'+(label==="Pendidikan"?" open":"")+'><summary>'+text(label)+' <span class="muted">('+items.length+')</span></summary>'+content+'</details>';
  }

  async function profile(root, startArticle){
    root.innerHTML='<section class="panel stack" id="researcher-details"></section>';
    const body=root.firstElementChild;
    try{
      const data=await profileRequest("status");
      if(!root.isConnected)return;
      const {profile:person,custom={}}=data;
      if(!person){
        body.innerHTML='<h2>Litreva ID</h2><p>Masuk dengan akun Litreva untuk mengelola profil peneliti.</p>'
          +'<div><button class="btn" id="profile-account">Akun dan sesi</button></div>';
        body.querySelector("#profile-account").onclick=account;
        return;
      }
      if(person.demo&&!person.has_avatar){
        try{
          const legacy=JSON.parse(localStorage.getItem(demoAvatarKey)||"null");
          if(legacy){
            const result=await profileRequest("save",{avatar:legacy});
            person.avatar=result.profile.avatar;
            localStorage.removeItem(demoAvatarKey);
          }
        }catch{}
      }
      const workCount=person.works.length;
      const metrics=Object.entries(person.metrics).filter(([label])=>label!=="Proyek aktif");
      if(!metrics.length)metrics.push(["Publikasi tercatat",workCount]);
      metrics.push(["Proyek ruang kerja",catalog.projects.length]);
      const identifiers=Object.entries(person.identifiers);
      const idHtml=identifiers.map(([name,value])=>{
        const id=String(value), old=name==="ORCID"&&/^[\d-]{18}[\dX]$/.test(id)?"https://orcid.org/"+id:
          name==="Scopus Author ID"&&/^\d+$/.test(id)?"https://www.scopus.com/authid/detail.uri?authorId="+id:null;
        return '<div><dt>'+text(name)+'</dt><dd>'+(old?'<a href="'+text(old)+'" target="_blank" rel="noopener noreferrer">'+text(id)+'</a>':text(id))+'</dd></div>';
      }).join("");
      body.classList.add("litreva-id");
      body.innerHTML='<div class="profile-hero"><div class="profile-avatar" aria-label="Avatar profil">'+researcherAvatar(person)+'</div>'
        +'<div class="profile-identity"><small>Litreva ID · '+text(person.id)+'</small><h2>'+text(person.name)+'</h2>'
        +(person.headline?'<p>'+text(person.headline)+'</p>':'')
        +'<p class="muted">'+text([person.institution,person.location].filter(Boolean).join(" · "))+'</p></div></div>'
        +(person.demo?'<p class="notice">Profil simulasi. Identifier, afiliasi, metrik, dan publikasi di halaman ini adalah contoh.</p>':'')
        +'<div class="actions"><button class="btn" data-profile-export="md">Ekspor Litreva ID (MD)</button>'
        +'<button class="btn" data-profile-export="pdf">Ekspor Litreva ID (PDF)</button>'
        +'</div>'
        +'<dl class="profile-metrics">'+metrics.map(([label,value])=>'<div><dt>'+text(label)+'</dt><dd>'+text(value)+'</dd></div>').join("")+'</dl>'
        +(workCount?publicationCharts(person.works):'')
        +'<details class="profile-editor"><summary>Edit profil dan avatar</summary><form class="stack" id="litreva-profile-edit">'
        +'<div class="profile-fields">'+researcherField("Judul profesional","headline",custom.headline??person.headline)
        +researcherField("Institusi","institution",custom.institution??person.institution)+researcherField("Lokasi","location",custom.location??person.location,false,120)
        +researcherField("Kata kunci, pisahkan dengan koma","keywords",(custom.keywords??person.keywords).join(", "),false,6000)
        +profileIds.map(key=>researcherField(key,key,custom.identifiers?.[key]??person.identifiers[key],false,120)).join("")+'</div>'
        +researcherField("Biografi akademik","bio",custom.bio??person.bio,true,4000)+researcherField("Biography","bio_en",custom.bio_en??person.bio_en,true,4000)
        +'<div class="profile-fields"><label>Jenis avatar<select name="kind"><option value="keep">Pertahankan avatar</option><option value="photo">Unggah foto</option>'
        +'<option value="emoji">Gunakan emoji</option><option value="initials">Gunakan inisial</option></select></label>'
        +'<label hidden data-avatar-input="photo">Foto JPG, PNG, atau WebP<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>'
        +'<label hidden data-avatar-input="emoji">Emoji<input name="emoji" maxlength="24" placeholder="🎓" value="'+text(person.avatar?.kind==="emoji"?person.avatar.value:"")+'"></label></div>'
        +'<div><button class="primary" type="submit">Simpan profil</button></div></form></details>'
        +'<div class="profile-layout"><section class="profile-section"><h3>Biografi akademik</h3>'
        +(person.bio?'<p class="profile-bio">'+text(person.bio)+'</p>':'<p class="muted">Biografi belum diisi.</p>')
        +(person.bio_en?'<details><summary>English biography</summary><p class="profile-bio" lang="en">'+text(person.bio_en)+'</p></details>':'')+'</section>'
        +'<div class="profile-side"><section class="profile-section"><h3>Identitas akademik</h3>'
        +(idHtml?'<dl class="profile-identifiers">'+idHtml+'</dl>':'<p class="muted">Belum ada identifier akademik.</p>')+'</section>'
        +'<section class="profile-section"><h3>Kata kunci</h3>'
        +(person.keywords.length?'<ul class="profile-keywords">'+person.keywords.map(term=>'<li>'+text(term)+'</li>').join("")+'</ul>':'<p class="muted">Belum ada kata kunci.</p>')+'</section></div></div>'
        +'<section class="profile-section"><div class="profile-works-head"><h3>Publikasi <span class="muted">('+workCount+')</span></h3>'
        +(workCount?'<label>Cari publikasi<input type="search" id="profile-work-filter" placeholder="Judul, tahun, atau jenis"></label></div>'
          +'<div class="profile-table-wrap" role="region" aria-label="Tabel publikasi" tabindex="0"><table class="profile-table" id="profile-works"><thead><tr>'
          +'<th scope="col">Tahun</th><th scope="col">Judul dan sumber</th><th scope="col">Jenis</th></tr></thead><tbody>'
          +person.works.slice().sort((a,b)=>(Number(b.year)||0)-(Number(a.year)||0)).map(work=>{
            const doi=String(work.doi||"").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,"");
            const link=/^10\.\d{4,9}\/[^\s<>"]+$/.test(doi)?"https://doi.org/"+doi.split("/").map(part=>encodeURIComponent(part.toWellFormed())).join("/"):"";
            return '<tr><td>'+text(work.year||"—")+'</td><td><strong>'+text(work.title||"Judul tidak tersedia")+'</strong>'
              +(work.journal?'<small>'+text(work.journal)+'</small>':'')
              +(link?'<a class="profile-doi" href="'+text(link)+'" target="_blank" rel="noopener noreferrer">'+text("DOI "+doi)+'</a>':'')
              +'</td><td>'+text(work.type||"—")+'</td></tr>';
          }).join("")+'</tbody></table></div><p id="profile-no-works" role="status" hidden>Publikasi tidak ditemukan.</p>'
          :'</div><p class="muted">Belum ada publikasi di profil ini.</p>')+'</section>'
        +Object.entries(person.sections).filter(([,items])=>items.length)
          .map(([label,items])=>profileHistory(label,items)).join("")
        +'<section class="profile-section" id="profile-orcid"><h3>Sinkronisasi ORCID</h3></section>';

      const filter=body.querySelector("#profile-work-filter");
      if(filter)filter.oninput=()=>{
        const query=filter.value.trim().toLocaleLowerCase();
        let matches=0;
        for(const item of body.querySelectorAll("#profile-works tbody tr")){
          item.hidden=!item.textContent.toLocaleLowerCase().includes(query);
          if(!item.hidden)matches++;
        }
        body.querySelector("#profile-no-works").hidden=matches>0;
      };
      const editor=body.querySelector("#litreva-profile-edit");
      const kind=editor.elements.kind;
      kind.onchange=()=>editor.querySelectorAll("[data-avatar-input]").forEach(label=>label.hidden=label.dataset.avatarInput!==kind.value);
      editor.elements.photo.onchange=()=>{kind.value="photo";kind.onchange();};
      formHandler(editor,editor,async fields=>{
        delete fields.photo;
        if(kind.value!=="keep"){
          let value=kind.value==="emoji"?fields.emoji.trim():"";
          if(kind.value==="photo"){
            const file=editor.elements.photo.files[0];
            if(!file||file.size>5*1024*1024)throw Error("Pilih gambar JPG, PNG, atau WebP hingga 5 MB.");
            value=await new Promise((resolve,reject)=>{
              const reader=new FileReader();
              reader.onload=()=>resolve(reader.result.split(",")[1]);
              reader.onerror=()=>reject(Error("Gambar tidak dapat dibaca."));
              reader.readAsDataURL(file);
            });
          }
          fields.avatar={kind:kind.value,value};
        }
        await profileRequest("save",fields);
        await profile(root,startArticle);
        notify("Profil disimpan.");
      });
      for(const button of body.querySelectorAll("[data-profile-export]")){
        button.onclick=async()=>{
          button.disabled=true;
          try{
            const format=button.dataset.profileExport;
            const blob=await profileRequest("export",{format});
            const url=URL.createObjectURL(blob);
            const download=document.createElement("a");
            download.href=url;
            download.download=person.id+"."+format;
            download.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
          }catch(err){error(body,err.message);}
          finally{button.disabled=false;}
        };
      }
      {
        attachDemo();
        const orcid=body.querySelector("#profile-orcid");
        try{
          const config=await orcidRequest("status");
          if(!config.configured&&location.origin==="http://127.0.0.1:8765")
            orcid.insertAdjacentHTML("beforeend",'<p><a href="https://127.0.0.1:8766/#profile">Buka jalur HTTPS untuk ORCID</a></p>');
          orcidForm(orcid,config,config.profile?"Sinkronkan profil dari ORCID":"Hubungkan ORCID",config.profile?.orcid);
        }catch(err){error(orcid,err.message);}
        if(root.isConnected)articleForm(root,person,startArticle);
      }
    }catch(err){error(body,err.message);}
  }

  function articleForm(root,record,startArticle){
    const keywords=record.keywords||[], works=(record.works||[]).filter(item=>item.title);
    if(!keywords.length&&!works.length)return;
    const choices=(items,name,label)=>items.length?'<fieldset class="stack"><legend>'+label+'</legend>'
      +items.map((item,i)=>'<label class="checkline"><input type="checkbox" name="'+name+'" value="'+i+'" '
        +(name==="keyword"&&i<5?"checked":"")+'>'+text(name==="keyword"?item:[item.title,item.year,item.doi].filter(Boolean).join(" · "))+'</label>').join("")
      +'</fieldset>':"";
    root.insertAdjacentHTML("beforeend",'<section class="panel stack"><h2>Buat artikel dari profil</h2>'
      +'<p>Pilih kata kunci atau karya terdahulu untuk membentuk topik. Judul dan DOI memberi konteks. Unggah PDF atau telusuri pustaka untuk mengumpulkan bukti.</p>'
      +'<form id="profile-article" class="stack"><label>Topik atau pertanyaan (opsional)<input name="topic" maxlength="280"></label>'
      +choices(keywords,"keyword","Kata kunci riset")+choices(works,"work","Karya terdahulu")
      +'<div><button class="primary" type="submit">Siapkan prompt artikel</button></div></form></section>');
    const form=root.querySelector("#profile-article");
    formHandler(form,form,async ()=>{
      const fields=new FormData(form);
      const terms=fields.getAll("keyword").map(i=>keywords[Number(i)]);
      const selected=fields.getAll("work").map(i=>works[Number(i)]);
      if(terms.length+selected.length>20)throw Error("Pilih paling banyak 20 kata kunci dan karya.");
      const topic=fields.get("topic").trim()||terms.join(", ")||selected[0]?.title;
      if(!topic)throw Error("Isi topik atau pilih kata kunci maupun karya.");
      const prompt=[
        "Susun draf tinjauan literatur tentang "+topic+".",
        terms.length?"Kata kunci riset: "+terms.join(", ")+".":"",
        selected.length?"Karya terdahulu sebagai konteks topik:\n"+selected.map(item=>"- "+[item.title,item.year,item.doi&&"DOI "+item.doi].filter(Boolean).join(" · ")).join("\n"):"",
        "Usulkan pertanyaan riset lanjutan. Verifikasi referensi dan dukung klaim dengan bukti yang ditemukan dalam sumber."
      ].filter(Boolean).join("\n\n");
      if(prompt.length>4000)throw Error("Prompt melebihi 4.000 karakter. Kurangi pilihan karya.");
      await startArticle(prompt);
    });
  }
  function profileList(items,format){
    return items?.length?'<ul>'+items.map(item=>'<li>'+text(format(item))+'</li>').join("")+'</ul>':'<p class="muted">Belum tersedia.</p>';
  }
  function modal(title) {
    let dlg=document.getElementById("team-dialog");
    if (!dlg) {
      dlg=document.createElement("dialog");
      dlg.id="team-dialog";
      dlg.setAttribute("aria-labelledby","team-title");
      dlg.innerHTML='<form method="dialog" class="dialog-head"><strong id="team-title"></strong><button aria-label="Tutup">✕</button></form><section class="team-body"></section>';
      document.body.append(dlg);
      const style=document.createElement("style");
      style.textContent="#team-dialog{width:min(560px,94vw);max-height:88dvh;overflow:auto} #team-dialog .team-body{padding:20px;display:grid;gap:14px} #team-dialog form.team-form,#team-dialog .team-grid{display:grid;gap:12px} #team-dialog label{display:grid;gap:5px;font-size:14px} #team-dialog label.team-check{display:flex;gap:8px;align-items:flex-start} #team-dialog .team-check input{width:auto} #team-dialog p{margin:0;line-height:1.55} #team-dialog .team-error{color:#a52c1d} #team-dialog .team-actions{display:flex;gap:8px;flex-wrap:wrap} #team-dialog ul{margin:0;padding-left:22px} #team-dialog .team-ballot{display:grid;gap:12px}";
      document.head.append(style);
    }
    dlg.querySelector("#team-title").textContent=title;
    if (!dlg.open) dlg.showModal();
    const body=dlg.querySelector(".team-body");
    body.innerHTML='<p role="status">Memuat…</p>';
    return body;
  }
  function error(body, message) {
    let el=body.querySelector(".team-error");
    if (!el) {
      el=document.createElement("p"); el.className="team-error";
      el.setAttribute("role","alert");body.append(el);
    }
    el.textContent=message;
  }
  function formHandler(form,body,fn) {
    form.onsubmit=async event=>{
      event.preventDefault(); const btn=form.querySelector('button[type="submit"]');
      btn.disabled=true;
      try { await fn(Object.fromEntries(new FormData(form))); }
      catch(e) { error(body,e.message); }
      finally { btn.disabled=false; }
    };
  }
  async function account() {
    const body=modal("Akun ruang kerja");
    try {
      const state=await request("status");
      const config=state.enabled?await orcidRequest("status"):null;
      if (state.enabled && state.user) {
        body.innerHTML='<p>Masuk sebagai <strong>'+text(state.user.name)+'</strong> ('+text(state.user.login)+').</p><div class="team-actions"><button type="button" class="btn" data-action="logout">Keluar dari akun</button></div>';
        body.querySelector("[data-action=logout]").onclick=async()=>{
          try { await request("logout"); location.reload(); } catch(e) {error(body,e.message);}
        };
        return;
      }
      function render(mode) {
        const creating=mode!=="login";
        body.innerHTML=(mode==="enable"?'<p>Mode akun mengunci proyek pada perangkat ini. Akun pertama menjadi pemilik semua proyek lokal yang sudah ada. Simpan ID akun dan kata sandi untuk mengaksesnya kembali.</p>':
          mode==="register"?'<p>Daftarkan akun pada perangkat ini. Pemilik dapat menambahkan akun ini ke proyek melalui ID akun.</p>':'<p>Masuk untuk membuka proyek privat Anda pada perangkat ini.</p>')+
          '<form class="team-form">'+(creating?'<label>Nama tampilan<input name="name" maxlength="100" autocomplete="name" required></label>':'')+
          '<label>ID akun<input name="login" autocomplete="username" minlength="3" maxlength="120" required autocapitalize="none"></label>'+
          '<label>Kata sandi<input type="password" name="password" maxlength="256" autocomplete="'+(creating?'new-password':'current-password')+'" required></label>'+
          (mode==="enable"?'<label class="team-check"><input type="checkbox" name="confirm" required> Saya menyetujui penguncian ruang kerja ini.</label>':'')+
          '<div class="team-actions"><button type="submit" class="btn primary">'+({login:"Masuk",register:"Daftarkan akun",enable:"Aktifkan mode akun"}[mode])+'</button>'+
          (state.enabled?'<button type="button" class="btn" data-switch>'+ (mode==="login"?"Buat akun":"Kembali ke masuk")+'</button>':'')
          +'</div></form>';
        formHandler(body.querySelector("form"),body,async data=>{
          if(mode==="enable")data.confirm=data.confirm==="on";
          await request(mode,data); location.reload();
        });
        const alternate=body.querySelector("[data-switch]");
        if(alternate)alternate.onclick=()=>render(mode==="login"?"register":"login");
        if(mode==="login")orcidForm(body,config,"Masuk dengan ORCID");
      }
      render(state.enabled?"login":"enable");
    } catch(e) {error(body,e.message);}
  }
  async function members(projectId) {
    const body=modal("Anggota proyek");
    try {
      const state=await request("members",{id:projectId});
      body.innerHTML='<ul>'+state.members.map(m=>'<li>'+text(m.name)+' · '+text(m.login)+' · '+roles[m.role]+'</li>').join("")+'</ul>';
      if(state.role==="owner"){
        body.insertAdjacentHTML("beforeend",'<form class="team-form"><label>ID akun yang terdaftar<input name="login" required></label>'+
          '<label>Akses<select name="role"><option value="reviewer">Reviewer · baca dan nilai studi</option><option value="reader">Pembaca · lihat saja</option><option value="remove">Cabut akses</option></select></label>'+
          '<button class="btn primary" type="submit">Simpan akses anggota</button></form>');
        formHandler(body.querySelector("form"),body,async data=>{await request("member",{...data,id:projectId});await members(projectId);});
      }
    } catch(e){error(body,e.message);}
  }
  async function screen(projectId,papers,workspace,project) {
    const body=workspace||modal("Screening independen");
    const evidence=(papers||[]).filter(p=>p.role!=="example");
    if(!evidence.length){body.innerHTML="<p>Tambahkan sumber bukti ke pustaka untuk memulai screening.</p>";return;}
    body.innerHTML='<details><summary>Kriteria seleksi</summary><p class="screening-abstract">'
      +text(project?.methods?.protocols?.at(-1)?.text||"Kriteria seleksi belum tercatat.")+'</p>'
      +(project?.access_role==="owner"?'<form data-protocol class="stack"><label>Kriteria inklusi dan eksklusi<textarea name="criteria" required maxlength="10000">'
        +text(project.methods.protocols?.at(-1)?.text||"")+'</textarea></label><div><button class="btn" type="submit">Simpan versi kriteria</button></div></form>':"")
      +'</details>'
      +'<div class="actions screening-stages"><button type="button" class="btn" data-stage="abstract">Judul dan abstrak</button>'
      +'<button type="button" class="btn" data-stage="full">Teks lengkap</button></div>'
      +'<div class="grid"><label>Cari studi<input type="search" data-filter placeholder="Judul, penulis, abstrak, atau tag"></label>'
      +'<label>Status antrean<select data-queue><option value="all">Semua</option><option value="mine-pending" hidden>Belum saya nilai</option><option value="pending">Dalam peninjauan</option><option value="include">Sertakan</option><option value="exclude">Keluarkan</option><option value="unavailable">Laporan tidak diperoleh</option></select></label></div>'
      +'<label>Urutan<select data-screen-order><option value="">Urutan pustaka</option><option value="priority">Prioritas dari konsensus tim</option></select></label>'
      +'<p role="status" data-screen-order-status></p><label>Artikel<select data-paper></select></label>'
      +'<div class="actions"><button type="button" class="btn" data-screen-prev>Sebelumnya</button><output data-screen-position></output>'
      +'<button type="button" class="btn" data-screen-next>Berikutnya</button></div><section class="team-ballot stack" aria-live="polite"></section>';
    const panel=body.querySelector(".team-ballot"), article=body.querySelector("[data-paper]");
    const search=body.querySelector("[data-filter]"),queue=body.querySelector("[data-queue]");
    const order=body.querySelector("[data-screen-order]");
    const previousButton=body.querySelector("[data-screen-prev]"), nextButton=body.querySelector("[data-screen-next]");
    const position=body.querySelector("[data-screen-position]");
    const mine={abstract:new Set(),full:new Set()};
    try{
      const progress=await request("screening-progress",{id:projectId});
      for(const stage of ["abstract","full"])mine[stage]=new Set(progress.mine[stage]);
      queue.querySelector('[value="mine-pending"]').hidden=false;
    }catch(error){notify(error.message);}
    let seq=0, stage="abstract", decisionsByPaper=project?.official_decisions||{};
    const protocol=body.querySelector("[data-protocol]");
    if(protocol) protocol.onsubmit=event=>{
      event.preventDefault();
      run(async()=>{
        const criteria=new FormData(protocol).get("criteria").trim();
        const previous=project.methods.protocols||[];
        if(!criteria||criteria===previous.at(-1)?.text)return;
        project.methods.protocols=[...previous,{v:(previous.at(-1)?.v||0)+1,text:criteria,at:new Date().toISOString()}];
        try{await save();}catch(error){project.methods.protocols=previous;throw error;}
        body.querySelector(".screening-abstract").textContent=criteria;
        notify("Kriteria seleksi tersimpan.");
      },event.submitter);
    };
    function updateQueue(){
      const previous=article.value, query=search.value.trim().toLocaleLowerCase();
      const eligible=evidence.filter(p=>!project||stage==="abstract"||decisionsByPaper[p.id]?.abstract?.vote==="include");
      const official=paper=>decisionsByPaper[paper.id]?.[stage]?.vote;
      const list=eligible.filter(p=>
          (queue.value==="all"||(queue.value==="mine-pending"? !mine[stage].has(p.id)&&!official(p):(official(p)||"pending")===queue.value)) &&
          [p.title,p.authors,p.abstract,...(p.tags||[])].some(value=>String(value||"").toLocaleLowerCase().includes(query)));
      const scores=order.value==="priority"?window.screeningPriority(eligible,official):null;
      if(scores)list.sort((a,b)=>Number(Boolean(official(a)))-Number(Boolean(official(b)))||scores.get(b.id)-scores.get(a.id));
      body.querySelector("[data-screen-order-status]").textContent=order.value==="priority"
        ?scores?"Prioritas memakai keputusan tim yang sudah final pada tahap ini.":"Prioritas perlu setidaknya satu keputusan tim final sertakan dan satu keluarkan."
        :"";
      for(const button of body.querySelectorAll("[data-stage]")) button.setAttribute("aria-pressed",String(button.dataset.stage===stage));
      article.innerHTML=list.map(p=>'<option value="'+text(p.id)+'">'+text(p.title)+'</option>').join("");
      article.disabled=!list.length;
      if(list.some(p=>p.id===previous)) article.value=previous;
      return load();
    }
    async function load() {
      const rid=++seq;
      const context={id:projectId,paper:article.value,stage};
      const index=article.selectedIndex, total=article.options.length;
      previousButton.disabled=index<=0;
      nextButton.disabled=index<0||index>=total-1;
      position.textContent=index<0?"0 / 0":(index+1)+" / "+total;
      if(!context.paper){panel.textContent="Tidak ada artikel pada antrean ini.";return;}
      panel.innerHTML="<p>Memuat keputusan…</p>";
      try {
        const result=await request("ballot",context);
        if(seq!==rid)return;
        panel.innerHTML='<p><strong>'+decisions[result.final]+'</strong> · '+result.count+'/2 keputusan.</p>'+
          (result.count===1?'<p>Keputusan penilai pertama hanya dapat dilihat oleh penilai tersebut sampai kedua suara masuk.</p>':'')+
          (result.votes.length?'<ul>'+result.votes.map(v=>'<li>'+text(v.name)+' · '+decisions[v.vote]+(v.reason?' · '+text(v.reason):'')+'</li>').join("")+'</ul>':'')+
          (result.resolution?'<p>Resolusi oleh '+text(result.resolution.name)+' · '+text(result.resolution.reason)+'</p>':'');
        const selected=evidence.find(p=>p.id===context.paper);
        if(selected?.abstract) panel.insertAdjacentHTML("afterbegin",'<details open><summary>Baca abstrak</summary><p class="screening-abstract">'+text(selected.abstract)+'</p></details>');
        if(selected?.pages?.some(Boolean)) panel.insertAdjacentHTML("afterbegin",'<p><a target="_blank" rel="noopener" href="/api/project/'
          +encodeURIComponent(projectId)+'/pdf/'+encodeURIComponent(selected.id)+'">Buka PDF asli</a></p>');
        const resolve=result.role==="owner" && result.final==="conflict";
        if((result.role!=="reader" && result.count<2 && !result.mine) || resolve){
          panel.insertAdjacentHTML("beforeend",'<form class="team-form"><label>'+(resolve?"Resolusi konflik":"Keputusan saya")+
            '<select name="vote"><option value="include">Sertakan</option><option value="exclude">Keluarkan</option>'+
            (stage==="full"?'<option value="unavailable">Laporan tidak diperoleh</option>':'')+'</select></label><label>Alasan<textarea name="reason" rows="2" maxlength="2500" '+(resolve?'required':'')+'></textarea></label>'+
            '<button type="submit" class="btn primary">'+(resolve?"Simpan resolusi":"Kirim keputusan saya")+'</button></form>');
          formHandler(panel.querySelector("form"),panel,async data=>{
            await request(resolve?"resolve":"vote",{...context,...data});
            if(!resolve)mine[context.stage].add(context.paper);
            if(project){
              const response=await fetch("/api/project/"+encodeURIComponent(projectId),{cache:"no-store"});
              if(response.ok){
                const latest=await response.json();
                decisionsByPaper=project.official_decisions=latest.official_decisions;
                project.official_exclusions=latest.official_exclusions;
              }
            }
            await updateQueue();
          });
        }
      }catch(e){if(seq===rid)error(panel,e.message);}
    }
    article.onchange=load;
    previousButton.onclick=()=>{article.selectedIndex--;load();};
    nextButton.onclick=()=>{article.selectedIndex++;load();};
    search.oninput=queue.onchange=order.onchange=updateQueue;
    for(const button of body.querySelectorAll("[data-stage]")) button.onclick=()=>{stage=button.dataset.stage;updateQueue();};
    await updateQueue();
  }
  return {status:()=>request("status"), account, members, screen, profile};
})();
