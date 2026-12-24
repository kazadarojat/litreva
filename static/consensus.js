/* Consensus meter and study snapshots. Loaded as a buildless script. */
(() => {
  "use strict";
  const CS_LABELS={supports:"Mendukung",contradicts:"Bertentangan",mixed:"Campuran",unclear:"Belum jelas"};
  const CS_SOURCES={local:"Heuristik lokal",ai:"Draft AI"};
  const CS_SNAPSHOT=[
    ["design","Desain studi"],["population","Populasi"],["sample_size","Ukuran sampel"],
    ["intervention","Intervensi atau paparan"],["comparator","Pembanding"],["outcome","Luaran"],
    ["key_finding","Temuan utama"]
  ];
  const CS_FILTERS=[
    ["all","Semua arah"],["supports","Mendukung"],["mixed","Campuran"],["contradicts","Bertentangan"],
    ["unclear","Belum jelas"],["review","Perlu verifikasi kutipan"],["override","Ditinjau reviewer"]
  ];
  let csFilter="all";

  const csEsc=value=>typeof esc==="function"?esc(value):String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const csDate=value=>{try{return new Date(value).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});}catch(error){return String(value||"");}};
  function csWritable(){
    if(typeof libWritable==="function")return libWritable();
    if(typeof teamState!=="undefined"&&teamState.enabled)return p?.access_role==="owner";
    return true;
  }
  function csEffective(study){
    const override=study?.override;
    if(override&&CS_LABELS[override.direction])return override.direction;
    return CS_LABELS[study?.auto?.direction]?study.auto.direction:"unclear";
  }
  function csSummarize(studies){
    const counts={supports:0,contradicts:0,mixed:0,unclear:0};
    for(const study of studies||[])counts[csEffective(study)]+=1;
    const classified=counts.supports+counts.mixed+counts.contradicts;
    const pct=value=>classified?Math.round(value/classified*100):0;
    const total=(studies||[]).length;
    return {...counts,total,classified,
      supports_pct:pct(counts.supports),mixed_pct:pct(counts.mixed),contradicts_pct:pct(counts.contradicts),
      unclear_pct:total?Math.round(counts.unclear/total*100):0,
      needs_review:(studies||[]).filter(study=>study?.auto?.needs_review).length,
      overrides:(studies||[]).filter(study=>study?.override&&CS_LABELS[study.override.direction]).length};
  }
  function csOptions(map,selected){
    return Object.entries(map).map(([key,label])=>
      '<option value="'+csEsc(key)+'"'+(key===selected?" selected":"")+'>'+csEsc(label)+'</option>').join("");
  }
  function csQuoteHtml(study){
    const auto=study.auto||{};
    if(!auto.quote){
      return auto.needs_review?'<p class="cs-warning">Usulan AI tidak menyertakan kutipan yang cocok dengan teks sumber. Baca abstrak atau PDF sebelum memakai arah temuan ini.</p>':"";
    }
    const where=auto.quote_kind==="page"?"PDF hlm. "+auto.quote_page:auto.quote_kind==="abstract"?"Abstrak":"Judul";
    return '<blockquote class="cs-quote">'+csEsc(auto.quote)+'<cite>'+csEsc(where)+'</cite></blockquote>';
  }
  function csMeterHtml(summary){
    const label=summary.total?summary.supports+" mendukung, "+summary.mixed+" campuran, "+summary.contradicts
      +" bertentangan, "+summary.unclear+" belum jelas dari "+summary.total+" studi.":"Belum ada studi yang dianalisis.";
    let segments="";
    if(summary.classified){
      for(const key of ["supports","mixed","contradicts"]){
        if(summary[key])segments+='<span class="cs-seg cs-'+key+'" style="flex:'+summary[key]+' 1 0" title="'+CS_LABELS[key]+': '+summary[key]+' studi"></span>';
      }
    }else{
      segments='<span class="cs-seg cs-unclear" style="flex:1 1 0" title="Belum jelas"></span>';
    }
    const rows=["supports","mixed","contradicts"].map(key=>
      '<div class="cs-legend-item"><span class="cs-dot cs-'+key+'"></span><strong>'+summary[key]
      +'</strong><span>'+CS_LABELS[key]+' · '+summary[key+"_pct"]+'%</span></div>').join("");
    return '<div class="cs-meter" role="img" aria-label="'+csEsc(label)+'">'
      +'<div class="cs-bar">'+segments+'</div><div class="cs-legend">'+rows
      +'<div class="cs-legend-item cs-muted"><span class="cs-dot cs-unclear"></span><strong>'+summary.unclear
      +'</strong><span>Belum jelas · '+summary.unclear_pct+'%</span></div></div>'
      +(summary.classified?'<p class="cs-meter-note">Persentase dihitung dari '+summary.classified
        +' studi yang dapat dinilai arah temuannya; studi belum jelas tidak dimasukkan ke persentase.</p>':"")
      +'</div>';
  }
  function csSnapshotHtml(study){
    const snapshot=study.auto?.snapshot||{};
    return '<dl class="cs-snap">'+CS_SNAPSHOT.map(([key,label])=>{
      const value=String(snapshot[key]||"").trim();
      return '<div class="cs-snap-item"><dt>'+csEsc(label)+'</dt><dd'+(value?"":" class=\"cs-empty\"")+'>'
        +(value?csEsc(value):"Belum terperinci")+'</dd></div>';
    }).join("")+'</dl>';
  }
  function csStudyHtml(study,index,writable){
    const auto=study.auto||{},effective=csEffective(study),overridden=!!(study.override&&CS_LABELS[study.override.direction]);
    const source=CS_SOURCES[auto.source]||"Heuristik lokal";
    const meta=[study.year,study.journal].filter(Boolean).join(" · ");
    const badges='<span class="cs-badge cs-'+effective+'">'+CS_LABELS[effective]+'</span>'
      +'<span class="cs-badge cs-source">'+csEsc(source)+'</span>'
      +(auto.needs_review?'<span class="cs-badge cs-flag">Kutipan perlu verifikasi</span>':"")
      +(overridden?'<span class="cs-badge cs-override">Tinjauan reviewer</span>':"");
    const total=(p.methods.consensus?.studies||[]).length;
    const controls='<details class="cs-review"'+(overridden?" open":"")+'><summary>Tinjau arah temuan</summary>'
      +'<div class="cs-review-grid"><label for="cs-dir-'+index+'">Arah menurut reviewer'
      +'<select id="cs-dir-'+index+'" data-cs-dir'+(writable?"":" disabled")+'>'
      +'<option value="">Ikuti draft otomatis ('+(CS_LABELS[auto.direction]||"Belum jelas")+')</option>'
      +Object.entries(CS_LABELS).map(([key,label])=>'<option value="'+key+'"'+((study.override?.direction||"")===key?" selected":"")+'>'+label+'</option>').join("")
      +'</select></label>'
      +'<label for="cs-note-'+index+'">Catatan tinjauan<input id="cs-note-'+index+'" data-cs-note maxlength="300" value="'+csEsc(study.override?.note||"")+'" placeholder="Alasan perubahan arah"'+ (writable?"":" disabled") +'></label></div>'
      +'<div class="actions">'+(writable?'<button type="button" class="btn mini" data-cs-review="'+index+'">Simpan tinjauan</button>':"")
      +(overridden&&writable?'<button type="button" class="btn mini" data-cs-reset="'+index+'">Kembalikan ke draft otomatis</button>':"")
      +(study.override?.at?'<span class="muted thin">Ditinjau '+csEsc(csDate(study.override.at))+'</span>':"")
      +'</div>'+(writable?"":'<p class="muted thin">Akses hanya baca: tinjauan tidak dapat disimpan.</p>')+'</details>';
    return '<article class="cs-study'+(overridden?" is-overridden":"")+'" data-cs-dir="'+effective
      +'" data-cs-flag="'+(auto.needs_review?"1":"0")+'" data-cs-override="'+(overridden?"1":"0")+'">'
      +'<div class="cs-study-head"><div class="cs-study-title"><h3>'+csEsc(study.title||"Tanpa judul")+'</h3>'
      +(meta?'<p class="muted thin">'+csEsc(meta)+'</p>':"")+'</div><div class="cs-badges">'+badges+'</div></div>'
      +csSnapshotHtml(study)+csQuoteHtml(study)
      +(study.doi?'<p class="cs-links"><a href="https://doi.org/'+encodeURIComponent(study.doi)+'" target="_blank" rel="noopener noreferrer">Buka DOI</a></p>':"")
      +controls+'</article>';
  }
  function csApplyFilter(){
    if(typeof root==="undefined"||!root)return;
    let visible=0;
    root.querySelectorAll(".cs-study").forEach(card=>{
      let show=true;
      if(csFilter==="review")show=card.dataset.csFlag==="1";
      else if(csFilter==="override")show=card.dataset.csOverride==="1";
      else if(csFilter!=="all")show=card.dataset.csDir===csFilter;
      card.hidden=!show;
      if(show)visible++;
    });
    const count=root.querySelector("#cs-visible-count");
    if(count)count.textContent=visible+" studi ditampilkan";
  }
  window.renderConsensus=function renderConsensus(){
    if(typeof p==="undefined"||!p){
      if(typeof root!=="undefined")root.innerHTML=heading("Konsensus bukti","Pilih atau buat proyek terlebih dahulu.");
      return;
    }
    p.methods=p.methods||{};
    const saved=p.methods.consensus&&Array.isArray(p.methods.consensus.studies)?p.methods.consensus:null;
    const writable=csWritable(),aiReady=!!(typeof catalog!=="undefined"&&catalog&&catalog.ai);
    const question=saved?.question||p.question||"";
    const summary=saved?csSummarize(saved.studies):null;
    const currentIds=new Set((p.papers||[]).filter(paper=>paper.role!=="example"&&!paper.excluded
      &&!Object.hasOwn(p.methods.duplicateRecords||{},paper.id)
      &&!(p.official_exclusions||[]).includes(paper.id)).map(paper=>paper.id));
    const stale=!!saved&&Array.isArray(saved.paper_ids)&&saved.paper_ids.some(id=>!currentIds.has(id));
    if(saved&&!Array.isArray(saved.paper_ids))saved.paper_ids=[];
    const staleNotice=stale?'<p class="notice">Sebagian studi pada analisis ini sudah dikeluarkan atau dihapus dari korpus. Hitung ulang untuk memperbarui.</p>':"";
    const modeNote=saved?'<p class="muted thin">Analisis terakhir '+csEsc(csDate(saved.at))
      +' · '+(saved.mode==="ai"?"AI dengan persetujuan":"heuristik lokal")+' · '+saved.studies.length
      +' studi. Snapshot dan arah temuan adalah draft yang harus ditinjau terhadap kutipan.</p>':"";
    const form='<section class="panel cs-form-panel"><form id="consensus-form" class="cs-form">'
      +'<label for="cs-question">Pertanyaan konsensus<textarea id="cs-question" name="question" rows="2" maxlength="600" required placeholder="Misalnya, apakah terapi X efektif menurunkan luaran Y pada populasi Z?">'+csEsc(question)+'</textarea></label>'
      +'<div class="cs-form-row"><label class="checkline"><input type="checkbox" name="ai" id="cs-ai"'+(aiReady?"":" disabled")+'> Gunakan AI untuk snapshot dan arah temuan</label>'
      +'<span class="muted thin">'+(aiReady?'Mode lokal memakai heuristik kata kunci tanpa mengirim data.':'Penyedia AI belum aktif.')+'</span>'
      +(!aiReady?'<button type="button" class="link" data-a="provider">Atur Penyedia AI</button>':"")+'</div>'
      +'<div id="cs-ai-box" hidden><label class="checkline"><input type="checkbox" name="consent" id="cs-consent"> Izinkan pengiriman judul, abstrak, dan cuplikan PDF ke '
      +csEsc((typeof catalog!=="undefined"&&catalog?.provider)||"penyedia AI")+'</label>'
      +'<p class="muted thin">AI hanya menyusun usulan snapshot dan arah; kutipan diverifikasi terhadap teks sumber dan tetap perlu ditinjau reviewer.</p></div>'
      +'<div class="actions"><button class="primary" type="submit">'+(saved?"Hitung ulang konsensus":"Hitung konsensus")+'</button>'
      +'<span id="cs-status" role="status" class="muted thin"></span></div></form>'
      +(saved?'<p class="muted thin">Korpus yang dipakai: studi yang termasuk review (atau semua sumber bukti bila seleksi belum dicatat).</p>':"")+'</section>';
    const resultHtml=saved?'<section class="panel cs-result"><h2>Meter konsensus</h2>'+staleNotice+csMeterHtml(summary)
      +'<div class="cs-result-notes"><span class="cs-mini-stat"><strong>'+summary.total+'</strong> studi</span>'
      +'<span class="cs-mini-stat"><strong>'+summary.classified+'</strong> dapat dinilai</span>'
      +'<span class="cs-mini-stat"><strong>'+summary.needs_review+'</strong> perlu verifikasi kutipan</span>'
      +'<span class="cs-mini-stat"><strong>'+summary.overrides+'</strong> ditinjau reviewer</span></div>'
      +'<p class="cs-disclaimer">Klasifikasi ini adalah draft otomatis (heuristik lokal atau AI dengan persetujuan), bukan penilaian bukti terverifikasi seperti layanan kurasi berbayar. Periksa kutipan dan ubah arah bila perlu.</p>'
      +'<div class="cs-toolbar"><label for="cs-filter">Filter</label><select id="cs-filter">'
      +CS_FILTERS.map(([key,label])=>'<option value="'+key+'"'+(key===csFilter?" selected":"")+'>'+label+'</option>').join("")
      +'</select><span id="cs-visible-count" class="muted thin" role="status"></span></div>'
      +'<div id="cs-studies" class="cs-studies">'+saved.studies.map((study,index)=>csStudyHtml(study,index,writable)).join("")
      +(saved.studies.length?"":'<p class="muted">Tidak ada studi dalam analisis ini.</p>')+'</div></section>':"";
    root.innerHTML=heading("Konsensus bukti","Ukur arah dukungan antarstudi dan rangkum snapshot setiap studi terhadap pertanyaan riset.",
      (saved?'<button type="button" class="btn" id="cs-export">Ekspor JSON</button>':"")
      +'<button type="button" class="btn" data-a="go:synthesis">Buka Sintesis &amp; klaim</button>')
      +'<div class="cs">'+form+moodNote(modeNote)+resultHtml+'</div>';
    const formEl=root.querySelector("#consensus-form");
    const aiBox=root.querySelector("#cs-ai-box");
    const syncAi=()=>{
      const on=!!formEl.elements.ai?.checked&&!formEl.elements.ai.disabled;
      aiBox.hidden=!on;
      if(formEl.elements.consent)formEl.elements.consent.required=on;
    };
    if(formEl.elements.ai)formEl.elements.ai.onchange=syncAi;
    syncAi();
    formEl.onsubmit=event=>{
      event.preventDefault();
      const value=formEl.elements.question.value.trim();
      if(value.length<5)return notify("Pertanyaan konsensus minimal 5 karakter.");
      const useAi=!!formEl.elements.ai?.checked&&!formEl.elements.ai.disabled;
      if(useAi&&!formEl.elements.consent.checked)return notify("Setujui pengiriman teks studi ke penyedia AI.");
      run(async()=>{
        const status=root.querySelector("#cs-status");
        if(status)status.textContent=useAi?"Menyusun snapshot dengan AI…":"Menghitung heuristik lokal…";
        const result=await json("/api/consensus",payload({question:value,consent:useAi}));
        result.paper_ids=(result.studies||[]).map(study=>study.paper_id);
        const previous=p.methods.consensus;
        if(writable){
          const backup=previous===undefined?null:JSON.stringify(previous);
          p.methods.consensus=result;
          try{await save();}
          catch(error){
            if(backup===null)delete p.methods.consensus;else p.methods.consensus=JSON.parse(backup);
            throw error;
          }
        }else{
          p.methods.consensus=result;
        }
        csFilter="all";
        renderConsensus();
        notify(writable?"Analisis konsensus disimpan.":"Hasil ditampilkan tetapi tidak disimpan karena akses hanya baca.");
      },formEl.querySelector('button[type="submit"]'));
    };
    const filter=root.querySelector("#cs-filter");
    if(filter){
      filter.onchange=()=>{csFilter=filter.value;csApplyFilter();};
      csApplyFilter();
    }
    root.querySelectorAll("[data-cs-review]").forEach(button=>button.onclick=()=>{
      const index=Number(button.dataset.csReview);
      run(async()=>{
        const data=p.methods.consensus,study=data?.studies?.[index];
        if(!study)throw Error("Studi tidak ditemukan. Hitung ulang analisis.");
        const direction=root.querySelector("#cs-dir-"+index)?.value||"";
        const note=(root.querySelector("#cs-note-"+index)?.value||"").trim().slice(0,300);
        if(!CS_LABELS[direction])throw Error("Pilih arah temuan untuk tinjauan.");
        const backup=study.override?JSON.stringify(study.override):null;
        study.override={direction,note,at:new Date().toISOString()};
        data.summary=csSummarize(data.studies);
        try{await save();}
        catch(error){
          if(backup===null)delete study.override;else study.override=JSON.parse(backup);
          data.summary=csSummarize(data.studies);
          throw error;
        }
        renderConsensus();
        notify("Tinjauan arah temuan disimpan.");
      },button);
    });
    root.querySelectorAll("[data-cs-reset]").forEach(button=>button.onclick=()=>{
      const index=Number(button.dataset.csReset);
      run(async()=>{
        const data=p.methods.consensus,study=data?.studies?.[index];
        if(!study||!study.override)return;
        const backup=JSON.stringify(study.override);
        delete study.override;
        data.summary=csSummarize(data.studies);
        try{await save();}
        catch(error){study.override=JSON.parse(backup);data.summary=csSummarize(data.studies);throw error;}
        renderConsensus();
        notify("Arah temuan kembali ke draft otomatis.");
      },button);
    });
    const exportButton=root.querySelector("#cs-export");
    if(exportButton&&saved)exportButton.onclick=()=>{
      const payloadData={...saved,summary:csSummarize(saved.studies),exported_at:new Date().toISOString()};
      if(typeof reviewDownload==="function")reviewDownload("litreva-konsensus-bukti.json",JSON.stringify(payloadData,null,2),"application/json");
      else notify("Ekspor tidak tersedia.");
    };
  };
  function moodNote(markup){return markup?markup:"";}
})();
