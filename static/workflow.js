/* Project preferences, collections, and manuscript revisions. Uses the shared editor session. */
function pdfLink(paper,page=1) {
  if (!paper?.pages?.length) return "";
  return '<a class="btn" target="_blank" rel="noopener" href="/api/project/'+encodeURIComponent(p.id)+'/pdf/'+encodeURIComponent(paper.id)+'#page='+Math.max(1,Number(page)||1)+'">Buka PDF asli</a>';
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
      options.innerHTML='<form class="stack">'+Object.entries(labels).filter(([k])=>k!=="home"&&k!=="overview").map(([k,l])=>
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
  const history=searches.slice().reverse().map(x=>'<div class="paperrow"><div><b>'+esc(x.query)+'</b><small>'+esc(x.source)+' · '+esc(x.count)+' hasil · '+esc(x.year_from||"—")+'–'+esc(x.year_to||"—")+' · '+esc(new Date(x.date).toLocaleString("id-ID"))+'</small></div></div>').join("");
  modal("Riwayat pencarian",history?'<button class="btn" id="export-search-log">Unduh log strategi pencarian</button>'+history:'<p>Riwayat terisi saat pencarian dijalankan di proyek ini.</p>');
  if(history) $("#export-search-log").onclick=()=>reviewDownload("litreva-strategi-pencarian.json",JSON.stringify(searches,null,2),"application/json");
}
function sections(text){
  const custom=String(p.outline||"").split("\n");
  const names=new Set([...custom,"Abstrak","Pendahuluan","Metode penelusuran","Hasil sintesis","Pembahasan","Keterbatasan","Kesimpulan","Daftar pustaka","Abstract","Introduction","Search methods","Findings","Discussion","Limitations","Conclusion","References"].map(x=>x.trim().toLowerCase()).filter(Boolean));
  const parts=[];let pos=0;
  for(const line of text.split("\n")){
    const title=line.replace(/^#+\s*/,"").trim();
    if(names.has(title.toLowerCase())||/^#{1,4}\s/.test(line))parts.push({title,start:pos,end:text.length});
    pos+=line.length+1;
  }
  parts.forEach((r,i)=>{if(parts[i+1])r.end=parts[i+1].start});return parts;
}
let sectionOptions=[],sectionDraft;
function sectionForm(){
  sectionOptions=sections(p.draft).filter(x=>!["daftar pustaka","references"].includes(x.title.toLowerCase()));
  if(!sectionOptions.length)throw Error("Gunakan judul bagian dari kerangka atau awali judul dengan #.");
  modal("Revisi satu bagian",'<div class="stack"><label>Bagian<select id="section-choice">'+sectionOptions.map((x,i)=>'<option value="'+i+'">'+esc(x.title)+'</option>').join("")+'</select></label><label>Teks saat ini<textarea id="section-current"></textarea></label>'+(catalog.ai?'<label><span><input type="checkbox" id="section-consent"> Izinkan penggunaan penyedia AI '+esc(catalog.provider)+'</span></label>':'')+'<div class="actions">'+btn("Simpan suntingan","section-manual")+btn("Usulkan isi dari bukti","section-propose","primary")+'</div></div>');
  const update=()=>{let s=sectionOptions[Number($("#section-choice").value)];$("#section-current").value=p.draft.slice(s.start,s.end).trimEnd()};$("#section-choice").onchange=update;update();
}
async function workflowAction(op,arg){
  if(op==="duplicates")duplicateReview();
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

function openExcerptEditor(){
  if(!catalog.ai){
    modal("Asisten penulisan",'<p>Hubungkan model di Home → Penyedia AI untuk menyunting teks.</p>');
    return;
  }
  const editor=$("#draft");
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
