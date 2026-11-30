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
  async function profile(root, startArticle){
    root.innerHTML='<section class="panel stack" id="researcher-details"></section>';
    const body=root.firstElementChild;
    try{
      const {user}=await request("status");
      if(!user)return account();
      const config=await orcidRequest("status");
      if(!root.isConnected)return;
      const record=config.profile;
      body.innerHTML='<h2>'+text(record?.name||user.name)+'</h2>';
      if(record){
        const sandbox=config.sandbox?"sandbox.orcid.org":"orcid.org";
        body.insertAdjacentHTML("beforeend",'<p><a target="_blank" rel="noopener noreferrer" href="https://'+sandbox+'/'+text(record.orcid)+'">'+text(record.orcid)+'</a></p>'
          +(record.unavailable?'<p class="notice">ORCID terhubung. Rekaman publik belum berhasil disinkronkan.</p>':"")
          +'<dl class="stack">'+[["Email",record.emails],["Scopus ID",record.scopus],["Kata kunci",record.keywords],["Negara / wilayah",record.countries]]
            .map(([label,values])=>'<div><dt><strong>'+label+'</strong></dt><dd>'+text(values?.join(", ")||"Tidak tersedia di rekaman publik")+'</dd></div>').join("")+'</dl>'
          +'<details open><summary>Afiliasi pekerjaan ('+(record.employment?.length||0)+')</summary>'
          +profileList(record.employment,entry=>[entry.organization,entry.role,entry.department,entry.country,
              [entry.start,entry.end].filter(Boolean).join("–")].filter(Boolean).join(" · "))+'</details>'
          +'<details><summary>Karya ('+(record.works?.length||0)+')</summary>'
          +profileList(record.works,entry=>[entry.title,entry.journal,entry.year,entry.type,entry.doi&&"DOI "+entry.doi].filter(Boolean).join(" · "))+'</details>');
      }else{
        body.insertAdjacentHTML("beforeend",'<p>Hubungkan ORCID ke akun Litreva ini untuk mengisi profil peneliti.</p>');
        if(!config.configured&&location.origin==="http://127.0.0.1:8765")
          body.insertAdjacentHTML("beforeend",'<p>Untuk akun yang memakai ORCID, <a href="https://127.0.0.1:8766/#profile">buka Profil Peneliti di Litreva HTTPS</a>.</p>');
      }
      orcidForm(body,config,record?"Sinkronkan profil dari ORCID":"Hubungkan ORCID",record?.orcid);
      if(record) articleForm(root,record,startArticle);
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
        body.innerHTML='<p>Masuk sebagai <strong>'+text(state.user.name)+'</strong> ('+text(state.user.login)+').</p><button type="button" class="btn" data-action="logout">Keluar dari akun</button>';
        body.querySelector("button").onclick=async()=>{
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
          '<label>Kata sandi<input type="password" name="password" maxlength="256" autocomplete="'+(creating?'new-password':'current-password')+'" '+(creating?'minlength="10"':'')+' required></label>'+
          (mode==="enable"?'<label class="team-check"><input type="checkbox" name="confirm" required> Saya menyetujui penguncian ruang kerja ini.</label>':'')+
          '<div class="team-actions"><button type="submit" class="btn primary">'+({login:"Masuk",register:"Daftarkan akun",enable:"Aktifkan mode akun"}[mode])+'</button>'+
          (state.enabled?'<button type="button" class="btn" data-switch>'+ (mode==="login"?"Buat akun":"Kembali ke masuk")+'</button>':'')+'</div></form>';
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
      +'<label>Status antrean<select data-queue><option value="all">Semua</option><option value="pending">Dalam peninjauan</option><option value="include">Sertakan</option><option value="exclude">Keluarkan</option><option value="unavailable">Laporan tidak diperoleh</option></select></label></div>'
      +'<label>Artikel<select data-paper></select></label><section class="team-ballot stack" aria-live="polite"></section>';
    const panel=body.querySelector(".team-ballot"), article=body.querySelector("[data-paper]");
    const search=body.querySelector("[data-filter]"),queue=body.querySelector("[data-queue]");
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
      const list=evidence.filter(p=>{
        const record=decisionsByPaper[p.id];
        return (!project||stage==="abstract"||record?.abstract?.vote==="include") &&
          (queue.value==="all"||(record?.[stage]?.vote||"pending")===queue.value) &&
          [p.title,p.authors,p.abstract,...(p.tags||[])].some(value=>String(value||"").toLocaleLowerCase().includes(query));
      });
      for(const button of body.querySelectorAll("[data-stage]")) button.setAttribute("aria-pressed",String(button.dataset.stage===stage));
      article.innerHTML=list.map(p=>'<option value="'+text(p.id)+'">'+text(p.title)+'</option>').join("");
      article.disabled=!list.length;
      if(list.some(p=>p.id===previous)) article.value=previous;
      return load();
    }
    async function load() {
      const rid=++seq;
      const context={id:projectId,paper:article.value,stage};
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
            '<button type="submit" class="btn primary">'+(resolve?"Simpan resolusi":"Kirim keputusan final")+'</button></form>');
          formHandler(panel.querySelector("form"),panel,async data=>{
            await request(resolve?"resolve":"vote",{...context,...data});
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
    search.oninput=queue.onchange=updateQueue;
    for(const button of body.querySelectorAll("[data-stage]")) button.onclick=()=>{stage=button.dataset.stage;updateQueue();};
    await updateQueue();
  }
  return {status:()=>request("status"), account, members, screen, profile};
})();
