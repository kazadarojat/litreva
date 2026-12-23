/* Thematic synthesis and human claim audit. Loaded as a buildless script. */
(() => {
  "use strict";
  const labels = {
    supported: "Didukung", partial: "Didukung sebagian",
    unsupported: "Tidak didukung", unverifiable: "Belum dapat diperiksa"
  };
  const relations = {aligned: "Sejalan", different: "Luaran berbeda", conflict: "Bertentangan", unclear: "Belum jelas"};
  const esc = v => String(v ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const date = stamp => new Date(stamp).toLocaleString("id-ID");
  const options = (values, selected) => Object.entries(values).map(([key,val]) =>
    '<option value="'+esc(key)+'"'+(key===selected?' selected':'')+'>'+esc(val)+'</option>').join("");
  const who = () => '<select name="reviewer" aria-label="Penilai lokal"><option>Reviewer A</option><option>Reviewer B</option></select>';

  function installedStyle() {
    if (document.getElementById("analysis-css")) return;
    const style=document.createElement("style");
    style.id="analysis-css";
    style.textContent=".la{display:grid;gap:18px}.la h2,.la h3,.la p{margin:0}.la h3{font-size:1rem}.la .panel,.la form,.la details[open]>div{display:grid;gap:12px}.la .panel{padding:20px}.la summary{cursor:pointer;padding:6px 0;font-weight:600}.la label{display:grid;gap:6px}.la :is(input,select,textarea){width:100%;min-width:0;font:inherit;padding:8px;border:1px solid #bdccc8;border-radius:7px}.la .gridopts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:12px}.la blockquote{margin:2px 0;border-inline-start:3px solid #8cafa6;padding:.7rem .9rem;background:#f2f7f5;white-space:pre-wrap;overflow-wrap:anywhere}.la .pick{display:flex;gap:8px;align-items:start}.la .pick input{width:auto}.la .la-item{display:grid;gap:6px;border-top:1px solid #d8e3df;padding:12px 0}.la .warn{color:#804918;font-size:.9rem}.la .la-meta{font-size:.88rem;color:#536661}.la .btn{justify-self:start}.la .la-title{font-size:1.8rem}.la .la-log{max-height:230px;overflow:auto}";
    document.head.insertBefore(style, document.querySelector('link[href$="/appearance.css"]'));
  }

  function eligible(p,paper) {
    if (!paper || paper.role==="example" || paper.excluded || p.official_exclusions?.includes(paper.id) || Object.hasOwn(p.methods.duplicateRecords||{},paper.id)) return false;
    return !["abstract","full"].some(stage => {
      const official=p.official_decisions?.[paper.id]?.[stage];
      if(official)return ["exclude","unavailable"].includes(official.vote);
      const dec=p.methods?.screen?.[JSON.stringify([paper.id,stage])];
      const a=dec?.votes?.A?.vote,b=dec?.votes?.B?.vote;
      return ["exclude","unavailable"].includes(dec?.resolution?.vote || (a===b ? a : ""));
    });
  }
  function location(paper,page) {
    return (page==null ? paper?.abstract : paper?.pages?.[Number(page)-1]) || "";
  }
  function factIssues(p,c,claim) {
    const paper=p.papers.find(x=>x.id===c.paper_id), problems=[];
    if (!eligible(p,paper)) problems.push("Sumber keluar dari korpus atau berubah menjadi contoh penulisan.");
    if (!c.quote || !location(paper,c.page).includes(c.quote)) problems.push("Kutipan tidak ditemukan pada lokasi sumber saat ini.");
    if (claim && !p.draft?.includes(c.text)) problems.push("Teks klaim telah disunting atau dihapus pada manuskrip.");
    if (claim && c.stale) problems.push("Data pendukung ditandai berubah.");
    if (!claim && c.status!=="found" && !c.manual) problems.push("Sel belum berisi hasil ekstraksi yang dapat digunakan.");
    return problems;
  }
  function cite(p,item) {
    const paper=p.papers.find(v=>v.id===item.paper_id);
    return '<p class="la-meta">'+esc(paper?.title||"Publikasi tidak tersedia")+' · '+esc(item.page==null?"Abstrak":"PDF hlm. "+item.page)+'</p>'+
      '<blockquote>'+esc(item.quote||"Kutipan belum tersedia.")+'</blockquote>';
  }
  function claimKey(text) {return JSON.stringify(["claim",text]);}
  function referenceSnapshot(p,item) {
    const paper=p.papers.find(v=>v.id===item.paper_id);
    return [item.paper_id,item.page,item.quote,eligible(p,paper),
      p.cells.filter(c=>c.paper_id===item.paper_id && c.quote===item.quote).map(c=>[c.column,c.value,c.status])];
  }

  window.claimReviewState=function(p,text,refs){
    const key=claimKey(text), snapshot=JSON.stringify(refs.map(c=>referenceSnapshot(p,c)));
    const revisions=(p.methods.analysis?.reviews||[]).filter(r=>r.key===key);
    const current=revisions.filter(r=>r.snapshot===snapshot);
    const latest=Object.values(Object.fromEntries(current.map(r=>[r.reviewer,r])));
    const issues=[...new Set(refs.flatMap(c=>factIssues(p,c,true)))];
    if(revisions.length && !current.length) issues.push("Revisi bukti berbeda dari saat penilaian terakhir.");
    return {key,snapshot,revisions,latest,issues,disagree:new Set(latest.map(r=>r.status)).size>1};
  };

  window.renderAnalysis=function renderAnalysis({p,root,save,notify,verify}) {
    installedStyle();
    p.methods ||= {};
    const data=p.methods.analysis ||= {themes:[],reviews:[]};
    const groups=new Map();
    (p.claims||[]).forEach(c=>{if(c.text){if (!groups.has(c.text)) groups.set(c.text,[]);groups.get(c.text).push(c);}});
    const claimRows=[...groups], cells=(p.cells||[]).filter(c=>c.quote && !factIssues(p,c,false).length);
    const warnings = list => list.map(m=>'<p class="warn">'+esc(m)+'</p>').join("");
    root.innerHTML='<div class="la"><h1 class="la-title">Sintesis dan audit klaim</h1>'+
      '<section class="panel"><h2>Bandingkan temuan</h2><form id="la-theme"><div class="gridopts"><label>Tema<input required name="title" maxlength="160" placeholder="Misalnya, retensi hasil belajar"></label>'+
      '<label>Hubungan antartemuan<select name="relation">'+options(relations,"unclear")+'</select></label></div>'+
      '<label>Kolom matriks<select name="column">'+options({"":"Semua kolom",...Object.fromEntries([...new Set(cells.map(c=>c.column))].map(c=>[c,c]))},"")+'</select></label>'+
      '<div id="la-picks"></div><label>Ringkasan tematik<textarea required rows="3" name="summary" placeholder="Bandingkan hasil, populasi, waktu ukur, dan batas perbandingannya."></textarea></label>'+
      '<label>Alasan atau catatan perbedaan<textarea name="note" rows="2"></textarea></label>'+
      '<label>Penulis ringkasan'+who()+'</label><button class="btn primary" type="submit">Simpan ringkasan untuk ditinjau</button></form></section>'+
      '<section class="panel"><h2>Ringkasan tersimpan</h2><label>Tampilkan hubungan<select id="la-relation">'+options({"":"Semua hubungan",...relations},"")+'</select></label><div id="la-themes"></div></section>'+
      '<section class="panel"><h2>Audit klaim manuskrip</h2><p class="la-meta">Pilih status setelah membaca kutipan. Identitas reviewer dipilih secara lokal.</p><p class="la-meta">Pemeriksaan AI menilai apakah kalimat bersitasi didukung kutipannya. Hasilnya saran; kalimat tanpa sitasi tidak diperiksa.</p><button type="button" class="btn" id="la-verify">Periksa dukungan dengan AI</button><label>Saring klaim<select id="la-claims-filter">'+
      options({"":"Semua klaim",pending:"Belum dinilai",stale:"Bukti atau teks berubah",disagree:"Penilaian berbeda",ai:"Ditandai AI",...labels},"")+'</select></label><div id="la-claims"></div></section></div>';
    const query=s=>root.querySelector(s), form=query("#la-theme");
    const chosen=new Set();
    function redrawChecks(){
      const field=form.elements.column.value;
      const shown=cells.map((c,i)=>({c,i})).filter(({c})=>!field || field===c.column);
      query("#la-picks").innerHTML=shown.map(({c,i})=>'<div class="la-item"><label class="pick"><input type="checkbox" value="'+i+'" '+(chosen.has(i)?"checked":"")+'><span>'+esc(c.column)+' · '+esc(c.value)+'</span></label><details><summary>Lihat sumber</summary><div>'+cite(p,c)+'</div></details></div>').join("")||'<p class="la-meta">Isi matriks dengan kutipan sumber terlebih dahulu.</p>';
      query("#la-picks").querySelectorAll("input").forEach(el=>el.onchange=()=>{
        if(el.checked) chosen.add(Number(el.value));else chosen.delete(Number(el.value));
      });
    }
    async function commit(change,undo,finish){
      const controls=[...root.querySelectorAll("button")],disabled=controls.map(x=>x.disabled);
      controls.forEach(x=>x.disabled=true);
      try { change();await save();finish(); }
      catch (error){undo();notify(error?.message||"Penyimpanan gagal.");}
      finally{controls.forEach((x,i)=>x.disabled=disabled[i]);}
    }
    form.elements.column.onchange=redrawChecks;
    form.onsubmit=e=>{
      e.preventDefault();
      if(!chosen.size) return notify("Pilih setidaknya satu temuan yang memiliki bukti.");
      const summary=form.elements.summary.value.trim(),title=form.elements.title.value.trim();
      if (!summary || !title) return notify("Masukkan tema dan ringkasan.");
      const relation=form.elements.relation.value,note=form.elements.note.value.trim();
      if(["different","conflict"].includes(relation) && !note) return notify("Jelaskan letak perbedaan luaran atau konflik hasil.");
      const item={title,summary,note,relation,reviewer:form.elements.reviewer.value,at:new Date().toISOString(),
        cells:[...chosen].map(i=>{const c=cells[i];return {paper_id:c.paper_id,column:c.column,value:c.value,page:c.page??null,quote:c.quote};})};
      commit(()=>data.themes.push(item),()=>data.themes.pop(),()=>{form.reset();chosen.clear();redrawChecks();renderThemes();notify("Ringkasan disimpan untuk ditinjau.");});
    };
    function themeChanged(theme) {
      return theme.cells.some(s=>!eligible(p,p.papers.find(v=>v.id===s.paper_id)) || !p.cells.some(c=>c.paper_id===s.paper_id && c.column===s.column && c.value===s.value && c.page===s.page && c.quote===s.quote && !factIssues(p,c,false).length));
    }
    function renderThemes(){
      const filter=query("#la-relation").value,container=query("#la-themes");
      container.innerHTML=data.themes.map((theme,i)=>{
        if(filter&&theme.relation!==filter) return "";
        const changed=themeChanged(theme);
        return '<details class="la-item"><summary>'+esc(theme.title)+' · '+esc(relations[theme.relation])+'</summary><div><p>'+esc(theme.summary)+'</p><p class="la-meta">'+esc(theme.note)+' · '+esc(theme.reviewer)+' · '+esc(date(theme.at))+'</p>'+
          theme.cells.map(c=>cite(p,c)).join("")+(changed?warnings(["Bukti sudah berubah. Simpan ringkasan baru dari matriks terkini."]):"")+
          (theme.imported_at?'<p class="la-meta">Disetujui ke manuskrip pada '+esc(date(theme.imported_at))+'</p>':
          '<button type="button" class="btn primary" data-theme="'+i+'" '+(changed?"disabled":"")+'>Setujui dan tambahkan ke akhir manuskrip</button>')+'</div></details>';
      }).join("")||'<p class="la-meta">Belum ada ringkasan dengan filter ini.</p>';
      container.querySelectorAll("[data-theme]").forEach(b=>b.onclick=()=>{
        const theme=data.themes[Number(b.dataset.theme)];
        if(theme.imported_at || themeChanged(theme)) return notify("Periksa kembali bukti untuk ringkasan ini.");
        const before=p.draft||"",claims=[...(p.claims||[])],history=[...(p.history||[])],at=new Date().toISOString();
        const paperIds=[...new Set(theme.cells.map(c=>c.paper_id))];
        const refs=paperIds.map(id=>{const x=p.papers.find(o=>o.id===id);return (x?.title||id)+(x?.year?" ("+x.year+")":"");});
        const text=theme.summary+" ["+refs.join(" · ")+"]";
        commit(()=>{
          theme.imported_at=at;p.history=[...history,{at,text:before,action:"Ringkasan tematik disetujui",reviewer:theme.reviewer}];
          p.draft=[before,theme.title+"\n"+text].filter(Boolean).join("\n\n");
          p.claims=[...claims,...theme.cells.map(c=>({text,paper_id:c.paper_id,page:c.page,quote:c.quote}))];
        },()=>{delete theme.imported_at;p.draft=before;p.claims=claims;p.history=history;},()=>{
          notify("Ringkasan dan tautan bukti tersimpan di manuskrip.");renderAnalysis({p,root,save,notify,verify});
        });
      });
    }
    function renderClaims(){
      const filter=query("#la-claims-filter").value,container=query("#la-claims");
      container.innerHTML=claimRows.map(([text,refs],i)=>{
        const s=window.claimReviewState(p,text,refs);
        const ai=refs.every(c=>c.support)?refs[0].support:null;
        if(filter==="ai" && (!ai || ai.verdict==="supported")) return "";
        if(filter==="pending" && s.latest.length || filter==="stale" && !s.issues.length || filter==="disagree"&&!s.disagree || filter!=="ai"&&labels[filter]&&!s.latest.some(r=>r.status===filter)) return "";
        return '<details class="la-item"><summary>'+esc(text)+(ai&&ai.verdict!=="supported"?' <strong class="warn">AI: '+esc(labels[ai.verdict])+'</strong>':"")+'</summary><div>'+(ai?'<p class="la-meta">Pemeriksaan AI: '+esc(labels[ai.verdict])+'. '+esc(ai.reason)+'</p>':"")+warnings(s.issues)+(s.disagree?warnings(["Reviewer memberi penilaian berbeda. Bandingkan alasan dalam riwayat."]):"")+
          refs.map(c=>cite(p,c)).join("")+'<form data-review="'+i+'"><div class="gridopts"><label>Penilai lokal'+who()+'</label><label>Status dukungan<select required name="status"><option value="">Pilih status</option>'+options(labels,"")+'</select></label></div>'+
          '<label>Alasan berdasarkan bukti<textarea required name="reason" rows="2"></textarea></label><button class="btn" type="submit">Catat penilaian</button></form>'+
          '<div class="la-log">'+s.revisions.slice().reverse().map(r=>'<p><strong>'+esc(r.reviewer)+' · '+esc(labels[r.status])+'</strong> '+esc(r.reason)+' <span class="la-meta">('+esc(date(r.at))+')</span></p>').join("")+'</div></div></details>';
      }).join("")||'<p class="la-meta">Belum ada klaim untuk filter ini. Terima draf bersumber atau setujui ringkasan tematik terlebih dahulu.</p>';
      container.querySelectorAll("[data-review]").forEach(f=>f.onsubmit=e=>{
        e.preventDefault();
        const [text,refs]=claimRows[Number(f.dataset.review)],s=window.claimReviewState(p,text,refs);
        const reason=f.elements.reason.value.trim();if(!reason)return notify("Tuliskan alasan penilaian.");
        const r={key:s.key,text,snapshot:s.snapshot,status:f.elements.status.value,reviewer:f.elements.reviewer.value,reason,at:new Date().toISOString()};
        commit(()=>data.reviews.push(r),()=>data.reviews.pop(),()=>{renderClaims();notify("Penilaian disimpan.");});
      });
    }
    query("#la-verify").onclick=e=>{
      if(confirm("Kirim kalimat klaim dan kutipan sumbernya ke penyedia AI untuk diperiksa?")) verify(e.currentTarget);
    };
    query("#la-claims-filter").onchange=renderClaims;
    query("#la-relation").onchange=renderThemes;
    redrawChecks();renderThemes();renderClaims();
  };
})();
