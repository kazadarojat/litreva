"use strict";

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
    +btn("Unduh paket submit (.zip)","export:package")+'</div><div id="readiness-result" role="status"></div>'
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
  if($("#readiness-check"))$("#readiness-check").onclick=event=>run(async()=>{
    if(pending)await save();
    const result=await post("/api/readiness",{});
    const names={block:"Harus diperbaiki",warn:"Perlu dicek",ok:"Aman"};
    const stages={abstract:"judul/abstrak",full:"teks lengkap"};
    const agreed=Object.entries(result.agreement).map(([stage,row])=>"Kesepakatan "+stages[stage]+": "+Math.round(row.agreement*100)
      +"% dari "+row.records+" rekaman, κ "+(row.kappa===null?"tidak terdefinisi":row.kappa.toFixed(2)));
    $("#readiness-result").innerHTML='<ul>'+result.checks.map(row=>'<li><strong>'+names[row.level]+'</strong> · '+esc(row.area)+': '+esc(row.message)+'</li>').join("")+'</ul>'
      +agreed.map(line=>'<p class="muted">'+esc(line)+'</p>').join("")
      +(["systematic","meta"].includes(kind)?'<p class="muted">Kepastian GRADE: '+esc(result.certainty)+'</p>':"");
  },event.currentTarget);
}
