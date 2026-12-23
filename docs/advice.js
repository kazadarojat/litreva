/* Litreva Advice: project consultation chat with selectable roles. */
const advicePersonas={
  mentor:{label:"Pembimbing",icon:"bulb",summary:"Bimbingan riset, metode, dan langkah berikutnya."},
  peer:{label:"Rekan sejawat",icon:"ask",summary:"Kritik konstruktif dan sudut pandang setara."},
  editor:{label:"Editor jurnal",icon:"journal",summary:"Kesiapan, kejelasan, dan kepatutan untuk publikasi."}
};
const adviceStarters={
  mentor:["Bagaimana cara mempertajam pertanyaan riset proyek ini?",
    "Apa langkah berikutnya yang paling penting untuk proyek ini?",
    "Bagaimana menilai apakah metode saya sudah tepat?"],
  peer:["Bagian mana dari proyek ini yang paling rentan dikritik?",
    "Apakah ada penjelasan alternatif untuk temuan saya?",
    "Bagaimana memperkuat sintesis bukti saya?"],
  editor:["Apakah proyek ini siap dikirim ke jurnal sasaran?",
    "Apa kelemahan utama naskah dari sudut pandang editor?",
    "Apa yang perlu dilengkapi sebelum peer review?"]
};

function adviceStarterHtml(roleKey){
  return adviceStarters[roleKey].map(text=>'<button type="button" class="btn advice-starter" data-advice-suggest="'
    +esc(text)+'">'+esc(text)+'</button>').join("");
}

function adviceTurnHtml(turn,index,canAsk){
  const role=advicePersonas[turn.persona]||advicePersonas.mentor;
  const when=turn.at?new Date(turn.at).toLocaleString("id-ID"):"";
  const replies=Array.isArray(turn.follow_ups)?turn.follow_ups.filter(text=>typeof text==="string"&&text.trim()):[];
  return '<article class="advice-entry" data-advice-entry="'+index+'">'
    +'<div class="advice-question"><span class="advice-speaker">Anda</span><p>'+esc(turn.question)+'</p></div>'
    +'<div class="advice-answer"><header class="advice-answer-head"><span class="advice-avatar">'+icon(role.icon)+'</span>'
    +'<div><strong>'+esc(role.label)+'</strong><small>'+esc([turn.model,when].filter(Boolean).join(" · "))+'</small></div></header>'
    +'<div class="advice-reply">'+esc(turn.reply)+'</div>'
    +(canAsk&&replies.length?'<div class="advice-followups"><span class="muted thin">Lanjutkan bertanya</span><div class="actions">'
      +replies.map(text=>'<button type="button" class="btn advice-followup" data-advice-suggest="'+esc(text)+'">'+esc(text)+'</button>').join("")
      +'</div></div>':"")+'</div></article>';
}

function bindAdviceSuggestions(scope){
  scope.querySelectorAll("[data-advice-suggest]").forEach(button=>button.onclick=()=>{
    const field=$("#advice-question");
    if(!field||field.disabled)return;
    field.value=button.dataset.adviceSuggest||"";
    field.dispatchEvent(new Event("input",{bubbles:true}));
    field.focus();
    field.scrollIntoView({block:"center"});
  });
}

function renderAdvice(){
  if(!p){
    root.innerHTML=heading("Litreva Advice","Mode chat konsultasi proyek.")+'<section class="panel stack"><p>Pilih proyek terlebih dahulu untuk mulai berkonsultasi.</p><div>'+btn("Buka Home","go:home")+'</div></section>';
    return;
  }
  const project=p;
  const methods=p.methods||{};
  const stored=methods.advice&&typeof methods.advice==="object"?methods.advice:{};
  const turns=Array.isArray(stored.turns)?stored.turns.filter(turn=>turn&&typeof turn==="object"&&advicePersonas[turn.persona]
    &&typeof turn.question==="string"&&typeof turn.reply==="string"):[];
  const lastRole=turns.at(-1)?.persona;
  let selectedRole=advicePersonas[lastRole]?lastRole:(advicePersonas[stored.persona]?stored.persona:"mentor");
  const editable=!teamState.enabled||p.access_role==="owner";
  const ready=!!catalog.ai&&editable;
  const words=(String(p.draft||"").trim().match(/\S+/g)||[]).length;
  const evidence=typeof evidencePapers==="function"
    ?evidencePapers().filter(item=>!item.excluded&&!(p.official_exclusions||[]).includes(item.id)):[];
  const themes=Array.isArray(methods.analysis?.themes)?methods.analysis.themes.length:0;
  const selected=advicePersonas[selectedRole];
  const actions=(turns.length?'<button type="button" class="btn" id="advice-export">Unduh percakapan JSON</button>'
    +'<button type="button" class="btn" id="advice-clear">Hapus riwayat</button>':"");
  const roleButtons=Object.entries(advicePersonas).map(([key,role])=>'<button type="button" class="advice-role" data-advice-role="'+key
    +'" aria-pressed="'+(key===selectedRole)+'"><span class="advice-role-icon">'+icon(role.icon)+'</span>'
    +'<span><strong>'+esc(role.label)+'</strong><small>'+esc(role.summary)+'</small></span></button>').join("");
  const unavailable=!editable
    ?'<p class="notice">Hanya pemilik proyek yang dapat menambahkan percakapan baru di mode tim. Riwayat tetap dapat dibaca dan diekspor.</p>'
    :catalog.staticWeb
      ?'<p class="notice">Litreva Advice membutuhkan server Litreva lokal dengan Penyedia AI. Versi web ini tidak menjalankan model.</p><div>'+btn("Buka About","go:about")+'</div>'
      :'<p class="notice">Aktifkan Penyedia AI untuk mulai berkonsultasi. Pertanyaan, riwayat percakapan, dan ringkasan proyek akan dikirim ke penyedia AI saat Anda menekan Kirim pertanyaan.</p><div>'+btn("Atur Penyedia AI","provider")+'</div>';
  const formHtml=ready?'<form id="advice-form" class="stack advice-form">'
    +'<label for="advice-question">Pertanyaan untuk <span id="advice-role-label">'+esc(selected.label)+'</span></label>'
    +'<textarea id="advice-question" name="question" required maxlength="2000" rows="4" placeholder="Tulis pertanyaan tentang proyek ini…"></textarea>'
    +'<p class="muted thin advice-char-count"><span id="advice-count">0</span> / 2000 karakter</p>'
    +'<p class="muted thin advice-send-note">Dengan menekan Kirim pertanyaan, Anda dianggap setuju mengirim pertanyaan, riwayat percakapan, dan ringkasan proyek ke <strong>'+esc(catalog.provider||"penyedia AI")+'</strong>.</p>'
    +'<div class="actions advice-form-actions"><button class="primary" type="submit">Kirim pertanyaan</button></div>'
    +'<p class="muted thin">Konteks yang dikirim: ringkasan proyek, temuan kesiapan, dan naskah hingga 30.000 karakter. PDF lengkap tidak dikirim. Litreva Advice adalah simulasi AI, bukan penilaian resmi pembimbing atau keputusan editor.</p></form>'
    :'<div class="stack">'+unavailable+'<p class="muted thin">Konteks yang dikirim: ringkasan proyek, temuan kesiapan, dan naskah hingga 30.000 karakter. PDF lengkap tidak dikirim.</p></div>';
  const empty=ready
    ?'<div class="advice-empty"><strong>Mulai konsultasi</strong><p>Pilih peran di samping, lalu ajukan pertanyaan tentang pertanyaan riset, metode, bukti, atau naskah proyek ini.</p>'
      +'<div class="advice-starters" id="advice-starters">'+adviceStarterHtml(selectedRole)+'</div></div>'
    :'<div class="advice-empty"><strong>Belum ada percakapan</strong><p>Riwayat konsultasi akan muncul di sini setelah Anda mengirim pertanyaan.</p></div>';
  root.innerHTML=heading("Litreva Advice","Mode chat untuk berkonsultasi tentang proyek sebagai pembimbing, rekan sejawat, atau editor jurnal.",actions)
    +'<div class="advice-layout"><aside class="panel stack advice-roles-panel" aria-labelledby="advice-role-title">'
    +'<div><h2 id="advice-role-title">Peran konsultasi</h2><p class="muted thin">Pilih sudut pandang balasan. Riwayat tetap tersimpan saat Anda berganti peran.</p></div>'
    +'<div class="advice-role-list" role="group" aria-label="Pilih peran konsultasi">'+roleButtons+'</div>'
    +'<div class="advice-context"><h3>Konteks proyek</h3><p class="advice-project-name">'+esc(p.name)+'</p>'
    +'<p class="muted thin">'+esc(p.question||"Pertanyaan riset belum diisi.")+'</p>'
    +'<ul class="advice-facts"><li><strong>'+evidence.length+'</strong> sumber bukti</li><li><strong>'+words+'</strong> kata naskah</li>'
    +'<li><strong>'+themes+'</strong> tema</li></ul></div>'
    +'<p class="muted thin advice-privacy">Litreva Advice tidak mengubah naskah, matriks, atau keputusan seleksi. Periksa saran sebelum memakainya.</p></aside>'
    +'<div class="advice-main stack"><section class="panel stack advice-conversation" aria-labelledby="advice-conversation-title">'
    +'<div class="advice-conversation-head"><div><h2 id="advice-conversation-title">Percakapan</h2><p class="muted thin">'
    +(turns.length?turns.length+' giliran tersimpan':"Belum ada percakapan.")+'</p></div><span class="advice-live-tag'+(catalog.ai?"":" muted")+'">'
    +esc(catalog.ai?"AI siap":"AI belum aktif")+'</span></div>'
    +'<div id="advice-transcript" class="advice-transcript" role="log" aria-live="polite" aria-label="Riwayat percakapan konsultasi">'
    +(turns.length?turns.map((turn,index)=>adviceTurnHtml(turn,index,ready)).join(""):empty)+'</div></section>'
    +'<section class="panel stack advice-composer-panel" aria-label="Tulis pertanyaan">'+formHtml+'</section></div></div>';

  const form=$("#advice-form"), area=$("#advice-question"), count=$("#advice-count");
  const refreshCount=()=>{if(area&&count)count.textContent=String(area.value.length);};
  if(area){area.oninput=refreshCount;refreshCount();}
  bindAdviceSuggestions(root.querySelector("#advice-transcript")||root);
  root.querySelectorAll("[data-advice-role]").forEach(button=>button.onclick=()=>{
    const next=button.dataset.adviceRole;
    if(!advicePersonas[next])return;
    selectedRole=next;
    root.querySelectorAll("[data-advice-role]").forEach(item=>item.setAttribute("aria-pressed",String(item.dataset.adviceRole===next)));
    const label=$("#advice-role-label");
    if(label)label.textContent=advicePersonas[next].label;
    if(area)area.placeholder="Tulis pertanyaan untuk "+advicePersonas[next].label.toLowerCase()+"…";
    const starters=$("#advice-starters");
    if(starters){starters.innerHTML=adviceStarterHtml(next);bindAdviceSuggestions(starters);}
  });
  const exportButton=$("#advice-export");
  if(exportButton)exportButton.onclick=()=>reviewDownload("litreva-advice.json",JSON.stringify({
    project:{id:p.id,name:p.name},exportedAt:new Date().toISOString(),turns
  },null,2),"application/json");
  const clearButton=$("#advice-clear");
  if(clearButton)clearButton.onclick=()=>{
    if(!confirm("Hapus seluruh riwayat Litreva Advice untuk proyek ini?"))return;
    run(async()=>{
      if(pending)await save();
      const previous=p.methods.advice;
      p.methods.advice={persona:selectedRole,turns:[]};
      try{await save();}catch(error){if(previous===undefined)delete p.methods.advice;else p.methods.advice=previous;throw error;}
      render();
      notify("Riwayat Litreva Advice dihapus.");
    },clearButton);
  };
  if(form)form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const question=area.value.trim();
      if(!question)throw Error("Tulis pertanyaan terlebih dahulu.");
      if(question.length>2000)throw Error("Pertanyaan maksimal 2000 karakter.");
      if(!catalog.ai)throw Error("Aktifkan Penyedia AI di Pengaturan ruang kerja.");
      if(pending)await save();
      const result=await json("/api/advice",payload({persona:selectedRole,question,consent:true}));
      if(p!==project)return;
      p=result;
      pending=false;
      render();
      notify("Saran "+advicePersonas[selectedRole].label.toLowerCase()+" tersimpan.");
      requestAnimationFrame(()=>{
        const last=root.querySelector("#advice-transcript .advice-entry:last-child");
        if(last)last.scrollIntoView({block:"nearest"});
      });
    },event.submitter);
  };
}
window.renderAdvice=renderAdvice;
