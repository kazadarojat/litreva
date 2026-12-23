"use strict";

const reviewerCategories={screening:"Seleksi studi",retrieval:"Gagal ambil PDF",access:"Perlu teks lengkap",
  claims:"Audit klaim",synthesis:"Belum disintesis"};

function reviewerQueue(project,decision,team=false){
  const methods=project.methods||{}, draft=project.draft||"", tasks=[];
  const papers=project.papers.filter(paper=>paper.role!=="example"&&!Object.hasOwn(methods.duplicateRecords||{},paper.id));
  const screening=["systematic","scoping","meta"].includes(methods.generation?.kind)
    ||Object.keys(methods.screen||{}).length>0||Object.keys(project.official_decisions||{}).length>0
    ||Object.keys(methods.agentic?.screening||{}).length>0;
  const included=[];
  const add=(category,level,paper,detail,stage="")=>tasks.push({category,level,paper_id:paper.id,
    title:paper.title,detail,stage,paper_index:project.papers.indexOf(paper)});
  const status=(paper,stage)=>{
    const saved=decision(paper,stage);
    if(saved.vote)return saved.vote;
    if(team)return project.official_decisions?.[paper.id]?.[stage]?.status||"pending";
    const votes=methods.screen?.[JSON.stringify([paper.id,stage])]?.votes||{};
    return votes.A?.vote&&votes.B?.vote&&votes.A.vote!==votes.B.vote?"conflict":"pending";
  };
  const select=(paper,stage,value)=>{
    if(!["pending","conflict"].includes(value))return;
    const label=stage==="abstract"?"Judul/abstrak":"Teks lengkap";
    add("screening",value==="conflict"?"block":"warn",paper,label+": "+(value==="conflict"
      ?"Reviewer berbeda keputusan; perlu rekonsiliasi."
      :"Keputusan belum final; lengkapi penilaian reviewer."),stage);
  };
  for(const paper of papers){
    if(paper.excluded&&!paper.excluded_by_screen)continue;
    const abstract=status(paper,"abstract"),full=status(paper,"full");
    if(abstract==="exclude")continue;
    const readable=paper.pages?.some(page=>String(page||"").trim());
    if(screening){
      select(paper,"abstract",abstract);
      if(abstract!=="include")continue;
      if(["exclude","unavailable"].includes(full))continue;
      if(full==="conflict"||readable)select(paper,"full",full);
    }
    if(project.official_exclusions?.includes(paper.id))continue;
    const retrieval=methods.agentic?.retrieval?.[paper.id];
    if(!readable&&(screening||retrieval)){
      const result=retrieval||{};
      const failed=["retry","blocked_by_source"].includes(result.status);
      const detail=result.status==="retry"?"Sumber mengalami gangguan sementara; coba ulang pengambilan PDF."
        :result.status==="blocked_by_source"?"Sumber memblokir pengambilan PDF; periksa akses resmi atau unggah PDF."
        :result.status==="needs_access"?"PDF terbuka belum ditemukan; cari akses resmi atau unggah teks lengkap."
        :"Teks lengkap yang dapat dibaca belum tersedia; impor atau ambil PDF.";
      add(failed?"retrieval":"access",failed?"block":"warn",paper,detail);
    }
    if(paper.excluded)continue;
    if(full==="include"||!screening&&project.cells.some(cell=>cell.paper_id===paper.id&&cell.quote
      &&(cell.status==="found"||cell.manual)))included.push(paper);
  }
  const groups=new Map();
  project.claims.forEach((claim,index)=>{
    if(!claim.text||!draft.includes(claim.text))return;
    if(!groups.has(claim.text))groups.set(claim.text,{refs:[],index});
    groups.get(claim.text).refs.push(claim);
  });
  for(const [text,{refs,index}] of groups){
    const review=window.claimReviewState(project,text,refs);
    let detail="",level="warn";
    if(review.issues.length){detail=review.issues.join(" ");level="block";}
    else if(review.disagree){detail="Reviewer berbeda penilaian dukungan; bandingkan alasan dan bukti.";level="block";}
    else if(review.latest.length){
      if(review.latest.some(row=>row.status==="unsupported")){detail="Reviewer: klaim tidak didukung sumber.";level="block";}
      else if(review.latest.some(row=>row.status!=="supported"))detail="Reviewer: dukungan belum lengkap atau belum dapat diperiksa.";
    }else{
      const verdicts=refs.map(ref=>ref.support?.verdict);
      detail=verdicts.includes("unsupported")?"AI: klaim tidak didukung; verifikasi terhadap sumber asli."
        :verdicts.includes("partial")?"AI: klaim hanya didukung sebagian; tinjau batas pernyataannya."
        :"Belum ada penilaian reviewer untuk bukti saat ini; periksa dukungan klaim.";
      if(verdicts.includes("unsupported"))level="block";
    }
    if(detail)tasks.push({category:"claims",level,title:text,detail,claim_index:index});
  }
  for(const paper of included){
    const used=[...groups.values()].some(({refs})=>refs.some(ref=>ref.paper_id===paper.id&&!ref.stale
      &&ref.quote&&(ref.page==null?paper.abstract:paper.pages?.[Number(ref.page)-1])?.includes(ref.quote)));
    if(!used)add("synthesis","warn",paper,"Studi yang disertakan belum memiliki klaim bersumber di manuskrip.");
  }
  return tasks.sort((a,b)=>(a.level==="block"?0:1)-(b.level==="block"?0:1));
}

function reviewerDashboard(tasks,paperCount){
  const counts=Object.fromEntries(Object.keys(reviewerCategories).map(key=>[key,tasks.filter(row=>row.category===key).length]));
  return '<section class="panel stack reviewer-dashboard" aria-labelledby="reviewer-title">'
    +'<div class="reviewer-head"><div><h2 id="reviewer-title">Dashboard keputusan reviewer</h2>'
    +'<p>'+tasks.length+' pekerjaan · '+tasks.filter(row=>row.level==="block").length+' prioritas tinggi</p></div>'
    +'<button type="button" class="btn" data-review-export'+(!tasks.length?' disabled':'')+'>Unduh antrean JSON</button></div>'
    +'<p class="muted">Antrean dari data proyek saat ini, bukan sertifikasi kesiapan submit. Kegagalan akses bukan eksklusi; keputusan tetap pada reviewer.</p>'
    +'<div class="reviewer-metrics" role="group" aria-label="Filter kategori pekerjaan">'
    +Object.entries({all:"Semua pekerjaan",...reviewerCategories}).map(([key,label])=>'<button type="button" class="btn" data-review-category="'+key+'" aria-pressed="'+(key==="all")+'">'
      +'<strong>'+ (key==="all"?tasks.length:counts[key])+'</strong><span>'+label+'</span></button>').join("")+'</div>'
    +'<div class="reviewer-filters"><label>Cari pekerjaan<input type="search" id="reviewer-search" placeholder="Judul, klaim, atau masalah"></label>'
    +'<label>Prioritas<select id="reviewer-priority"><option value="all">Semua prioritas</option><option value="block">Prioritas tinggi</option><option value="warn">Perlu ditinjau</option></select></label>'
    +'<button type="button" class="btn" id="reviewer-reset">Hapus filter</button></div>'
    +'<p id="reviewer-count" role="status"></p><ol id="reviewer-tasks" class="reviewer-tasks"></ol>'
    +'<p id="reviewer-empty" class="muted" hidden>'+(!paperCount?"Tambahkan referensi sumber bukti untuk mulai meninjau."
      :!tasks.length?"Tidak ada pekerjaan reviewer terdeteksi. Tetap periksa kesiapan submit di halaman Manuskrip."
      :"Tidak ada pekerjaan yang cocok. Ubah atau hapus filter.")+'</p>'
    +'<div><button type="button" class="btn" id="reviewer-more" hidden>Tampilkan 20 berikutnya</button></div></section>';
}

function bindReviewerDashboard(tasks){
  const panel=root.querySelector(".reviewer-dashboard"),search=panel.querySelector("#reviewer-search"),priority=panel.querySelector("#reviewer-priority");
  let category="all",limit=20,filtered=[];
  const redraw=()=>{
    const query=search.value.trim().toLocaleLowerCase();
    filtered=tasks.filter(row=>(category==="all"||row.category===category)&&(priority.value==="all"||row.level===priority.value)
      &&[row.title,row.detail,reviewerCategories[row.category]].some(value=>value.toLocaleLowerCase().includes(query)));
    panel.querySelector("#reviewer-count").textContent=Math.min(limit,filtered.length)+" dari "+filtered.length+" pekerjaan ditampilkan";
    panel.querySelector("#reviewer-tasks").innerHTML=filtered.slice(0,limit).map(row=>{
      const route=row.category==="screening"?"screening":["claims","synthesis"].includes(row.category)?"synthesis":"library";
      const label=route==="screening"?"Buka Seleksi":route==="synthesis"?"Buka Sintesis":"Buka Pustaka";
      return '<li class="reviewer-task"><div><p class="reviewer-meta"><strong>'+(row.level==="block"?"Prioritas tinggi":"Perlu ditinjau")+'</strong> · '+reviewerCategories[row.category]+'</p>'
        +'<h3>'+esc(row.title)+'</h3><p>'+esc(row.detail)+'</p></div><div class="actions">'+btn(label,"go:"+route)
        +(row.claim_index!=null?btn("Jejak bukti","claim:"+row.claim_index):btn("Detail referensi","paper:"+row.paper_index))+'</div></li>';
    }).join("");
    panel.querySelector("#reviewer-empty").hidden=filtered.length>0;
    panel.querySelector("#reviewer-more").hidden=filtered.length<=limit;
    panel.querySelector("[data-review-export]").disabled=!filtered.length;
    panel.querySelectorAll("[data-review-category]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.reviewCategory===category)));
  };
  const resetLimit=()=>{limit=20;redraw();};
  search.oninput=resetLimit;priority.onchange=resetLimit;
  panel.querySelectorAll("[data-review-category]").forEach(button=>button.onclick=()=>{category=button.dataset.reviewCategory;resetLimit();});
  panel.querySelector("#reviewer-reset").onclick=()=>{category="all";search.value="";priority.value="all";resetLimit();};
  panel.querySelector("#reviewer-more").onclick=()=>{limit+=20;redraw();};
  panel.querySelector("[data-review-export]").onclick=()=>reviewDownload("litreva-dashboard-reviewer.json",JSON.stringify({
    project:{id:p.id,name:p.name,rev:p.rev},generatedAt:new Date().toISOString(),category,priority:priority.value,query:search.value,
    tasks:filtered.map(({paper_index,claim_index,...task})=>task)
  },null,2),"application/json");
  redraw();
}

const gradeDomains=[["risk","Risiko bias"],["inconsistency","Inkonsistensi"],["indirectness","Ketidaklangsungan"],
  ["imprecision","Ketidaktepatan"],["publication","Bias publikasi"]];

function renderSubmissionPanel(){
  const container=root.querySelector(".manuscript-workspace");
  if(!container)return;
  const project=p;
  const editable=!teamState.enabled||p.access_role==="owner";
  const front=p.methods.manuscript||{};
  const profile=front.journalProfile||{};
  const grade=p.methods.grade||{};
  const review=p.methods.peerReview;
  const prior=p.methods.priorReviews;
  const overlap=p.methods.overlapCheck;
  const kind=p.methods.generation?.kind;
  const locked=editable?"":"disabled ";
  const number=(key,label)=>'<label>'+esc(label)+'<input type="number" min="0" max="100000" data-journal="'+key+'" value="'+esc(profile[key]||"")+'" '+locked+'></label>';
  const downgrade=(key,label)=>'<label>'+esc(label)+'<select data-grade="'+key+'" '+locked+'>'
    +[[0,"Tidak diturunkan"],[1,"Turun 1 tingkat"],[2,"Turun 2 tingkat"]].map(([value,text])=>'<option value="'+value+'"'
      +((grade.downgrade?.[key]||0)===value?" selected":"")+'>'+text+'</option>').join("")+'</select></label>';

  const section=document.createElement("section");
  section.className="panel stack";
  section.id="submission-panel";
  section.innerHTML='<h2>Kesiapan submit</h2>'
    +'<p class="muted">Pemeriksaan otomatis hanya menemukan kekurangan yang bisa dihitung. Lolos pemeriksaan bukan jaminan diterima jurnal.</p>'
    +'<div class="actions">'+(editable?'<button type="button" class="primary" id="readiness-check">Periksa kesiapan</button>':"")
    +btn("Unduh paket submit (.zip)","export:package")+btn("Unduh bundel audit (.zip)","export:audit")+'</div><div id="readiness-result" role="status"></div>'
    +'<details><summary>Profil jurnal sasaran</summary><div class="stack withgap"><div class="grid">'
    +number("wordLimit","Batas kata teks utama")+number("abstractLimit","Batas kata abstrak")+number("referenceLimit","Batas jumlah referensi")+'</div>'
    +'<label>Penulis korespondensi (nama, alamat, email)<textarea rows="2" maxlength="600" data-front="corresponding" '+locked+'>'+esc(front.corresponding||"")+'</textarea></label>'
    +'<label class="checkline"><input type="checkbox" data-front="includeTables" '+locked
    +((front.includeTables??["systematic","scoping","meta"].includes(kind))?"checked ":"")+'> Sertakan tabel karakteristik studi dan risiko bias pada ekspor</label></div></details>'
    +(["systematic","meta"].includes(kind)?'<details><summary>Kepastian bukti (GRADE), dinilai penulis</summary><div class="stack withgap">'
      +'<label>Tingkat awal<select data-grade="start" '+locked+'><option value="">Belum dinilai</option><option value="high"'+(grade.start==="high"?" selected":"")
      +'>Tinggi (mayoritas uji acak)</option><option value="low"'+(grade.start==="low"?" selected":"")+'>Rendah (mayoritas observasional)</option></select></label>'
      +'<div class="grid">'+gradeDomains.map(([key,label])=>downgrade(key,label)).join("")+'</div>'
      +'<label>Alasan penilaian<textarea rows="3" maxlength="2000" data-grade="reason" '+locked+'>'+esc(grade.reason||"")+'</textarea></label></div></details>':"")
    +(editable?'<details><summary>Catat penelusuran manual (Embase, Cochrane, dan lainnya)</summary><form class="stack withgap" id="manual-search">'
      +'<p class="muted">Catat apa yang benar-benar Anda jalankan di situs basis data, lalu impor hasilnya (RIS) lewat Pustaka.</p>'
      +'<div class="grid"><label>Basis data<input name="source" required maxlength="80"></label><label>Tanggal<input type="date" name="date" required></label>'
      +'<label>Jumlah rekaman<input type="number" name="count" required min="0" max="1000000"></label></div>'
      +'<label>Kueri persis<textarea name="query" required rows="3" maxlength="4000"></textarea></label>'
      +'<div><button class="btn" type="submit">Simpan catatan</button></div></form></details>':"")
    +'<details'+(review?" open":"")+'><summary>Telaah mandiri oleh AI</summary><div class="stack withgap">'
    +(editable?'<label class="checkline"><input type="checkbox" id="peer-consent"> Izinkan pengiriman naskah ke '+esc(catalog.provider)+'</label>'
      +'<div><button type="button" class="btn" id="peer-run">Minta telaah</button></div>':"")
    +(review?'<p class="muted thin">'+esc(review.model)+' · '+esc(review.at)+'. Komentar AI bisa keliru; nilai sendiri sebelum mengubah naskah.</p><p>'+esc(review.summary)+'</p><ol>'
      +review.comments.map(item=>'<li><strong>'+(item.severity==="major"?"Mayor":"Minor")+(item.section?" · "+esc(item.section):"")+'</strong><br>'+esc(item.issue)
        +(item.suggestion?'<br><span class="muted">Saran: '+esc(item.suggestion)+'</span>':"")+'</li>').join("")+'</ol>':"")+'</div></details>'
    +'<details'+(overlap?" open":"")+'><summary>Kebaruan review · overlap check</summary><div class="stack withgap">'
    +'<p class="muted">Bandingkan topik proyek dengan review sistematis, meta-analisis, dan scoping review yang sudah terbit. Pemeriksaan ini bukan pengganti pencarian PROSPERO atau Cochrane.</p>'
    +(editable?'<div><button type="button" class="btn" id="overlap-run">Periksa review serupa</button></div>':"")
    +(overlap?'<div class="notice"><strong>'+esc(overlap.message||"")+'</strong>'
      +'<p class="muted thin">Kueri: '+esc(overlap.query||"")+' · '+esc(overlap.at||"")+' · tinggi '+esc(overlap.counts?.high??0)
      +' · sedang '+esc(overlap.counts?.moderate??0)+' · rendah '+esc(overlap.counts?.low??0)+'</p>'
      +(overlap.results?.length?'<ul>'+overlap.results.slice(0,5).map(row=>'<li>'+esc(row.title)+' ('+esc(row.year||"n.d.")+')'
        +' · kemiripan '+Math.round((typeof row.similarity==="number"?row.similarity:(row.similarity?.score||0))*100)+'%'+(row.doi?' <a target="_blank" rel="noreferrer" href="https://doi.org/'+encodeURI(row.doi)+'">DOI</a>':"")+'</li>').join("")+'</ul>':"")
      +(overlap.errors||[]).map(message=>'<p class="muted thin">'+esc(message)+'</p>').join("")+'</div>':"")+'</div></details>'
    +'<details'+(prior?" open":"")+'><summary>Review serupa yang sudah terbit (cek kebaruan)</summary><div class="stack withgap">'
    +'<p class="muted">Mengirim pertanyaan penelitian ke Europe PMC, OpenAlex, dan Crossref. Daftar ini tidak lengkap; cek juga PROSPERO.</p>'
    +(editable?'<div><button type="button" class="btn" id="prior-run">Cari review serupa</button></div>':"")
    +(prior?'<p class="muted thin">Kueri: '+esc(prior.query)+' · '+esc(prior.at)+'</p>'
      +(prior.results.length?'<ul>'+prior.results.map(row=>'<li>'+esc(row.title)+' ('+esc(row.year||"n.d.")+')'
        +(row.doi?' <a target="_blank" rel="noreferrer" href="https://doi.org/'+encodeURI(row.doi)+'">DOI</a>':"")+'</li>').join("")+'</ul>'
        :'<p>Tidak ada judul review yang cocok.</p>')
      +prior.errors.map(message=>'<p class="muted thin">'+esc(message)+'</p>').join(""):"")+'</div></details>';
  container.append(section);

  const changed=()=>{pending=true;const state=$("#savestate");if(state)state.textContent="Perubahan belum disimpan";};
  const setFront=values=>{p.methods.manuscript={...p.methods.manuscript,...values};changed();};
  for(const field of section.querySelectorAll("[data-journal]"))field.oninput=()=>{
    const value=Math.max(0,Math.floor(Number(field.value)||0));
    setFront({journalProfile:{...p.methods.manuscript?.journalProfile,[field.dataset.journal]:value}});
  };
  for(const field of section.querySelectorAll("[data-front]"))field.onchange=()=>
    setFront({[field.dataset.front]:field.type==="checkbox"?field.checked:field.value});
  for(const field of section.querySelectorAll("[data-grade]"))field.onchange=()=>{
    const key=field.dataset.grade, saved=p.methods.grade||{};
    p.methods.grade=["start","reason"].includes(key)?{...saved,[key]:field.value}
      :{...saved,downgrade:{...saved.downgrade,[key]:Number(field.value)}};
    changed();
  };

  const manual=section.querySelector("#manual-search");
  if(manual)manual.onsubmit=event=>{
    event.preventDefault();
    const input=Object.fromEntries(new FormData(manual));
    run(async()=>{
      const source=input.source.trim(), query=input.query.trim(), count=Number(input.count);
      if(!source||!query||!input.date||!Number.isInteger(count)||count<0)throw Error("Lengkapi basis data, tanggal, jumlah, dan kueri.");
      const before=p.methods.searches;
      p.methods.searches=[...(before||[]),{source,date:input.date,query,executed:query,count,total:count,manual:true}];
      try{await save();}catch(error){p.methods.searches=before;throw error;}
      manual.reset();
      notify("Penelusuran "+source+" dicatat.");
    },event.submitter);
  };

  const post=(path,values)=>json(path,payload(values));
  const call=async(path,values,done)=>{
    if(pending)await save();
    const result=await post(path,values);
    if(p!==project)return;
    p=result;
    render();
    notify(done);
  };
  if($("#peer-run"))$("#peer-run").onclick=event=>run(async()=>{
    if(!$("#peer-consent").checked)throw Error("Centang persetujuan pengiriman naskah.");
    await call("/api/peer-review",{consent:true},"Telaah tersimpan.");
  },event.currentTarget);
  if($("#prior-run"))$("#prior-run").onclick=event=>run(()=>call("/api/prior-reviews",{},"Pencarian review serupa tersimpan."),event.currentTarget);
  if($("#overlap-run"))$("#overlap-run").onclick=event=>run(()=>call("/api/overlap-check",{},"Pemeriksaan kebaruan tersimpan."),event.currentTarget);
  if($("#readiness-check"))$("#readiness-check").onclick=event=>run(async()=>{
    if(pending)await save();
    const result=await post("/api/readiness",{});
    const names={block:"Harus diperbaiki",warn:"Perlu dicek",ok:"Aman"};
    const stages={abstract:"judul/abstrak",full:"teks lengkap"};
    const labels=result.labels||{undefined:"Tidak terdefinisi"};
    const agreed=Object.entries(result.agreement).map(([stage,row])=>{
      const interval=row.ci_low==null?"":" · 95% CI "+Number(row.ci_low).toFixed(2)+"–"+Number(row.ci_high).toFixed(2);
      return "Kesepakatan "+stages[stage]+": "+Math.round(row.agreement*100)+"% dari "+row.records+" rekaman, κ "
        +(row.kappa===null?"tidak terdefinisi":row.kappa.toFixed(3))+" ("+Math.round(row.agreement*100)+"% teramati, "
        +Math.round(row.expected*100)+"% harapan"+interval+", PABAK "+row.pabak.toFixed(2)+", "+labels[row.interpretation]+")";
    });
    const integrity=result.integrity||{};
    const integrityLine="Integritas referensi: "+integrity.checked+" diperiksa, "+integrity.flagged+" ditandai, "
      +integrity.unchecked+" belum diperiksa, "+integrity.without_doi+" tanpa DOI.";
    $("#readiness-result").innerHTML='<ul>'+result.checks.map(row=>'<li><strong>'+names[row.level]+'</strong> · '+esc(row.area)+': '+esc(row.message)+'</li>').join("")+'</ul>'
      +agreed.map(line=>'<p class="muted">'+esc(line)+'</p>').join("")
      +'<p class="muted">'+esc(integrityLine)+'</p>'
      +(["systematic","meta"].includes(kind)?'<p class="muted">Kepastian GRADE: '+esc(result.certainty)+'</p>':"")
      +'<div class="actions">'+btn("Buka Mutu & pembaruan review","go:quality")+'</div>';
  },event.currentTarget);
}
