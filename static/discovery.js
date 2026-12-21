const sourceOptions = ["Crossref", "OpenAlex", "PubMed", "Europe PMC", "Semantic Scholar", "Scopus", "Web of Science", "ClinicalTrials.gov"];
let discoveryResult;

function publicationLinks(item) {
  const rawDOI=String(item.doi??"").trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i,"");
  const doi=/^10\.\d{4,9}\/[^\s<>"\\]+$/i.test(rawDOI)
    ? "https://doi.org/"+rawDOI.split("/").map(encodeURIComponent).join("/") : "";
  const article=[item.article_url,item.url,doi].find(value=>{
    if(typeof value!=="string"||!/^https?:\/\//i.test(value))return false;
    try{
      const url=new URL(value);
      return !!url.hostname&&!url.username&&!url.password;
    }catch{return false;}
  });
  const anchor=(url,label)=>url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+label+'</a>':"";
  return anchor(doi,"Buka DOI")+anchor(article,"Buka artikel");
}

function wosForm(){
  modal("API Web of Science",'<form class="stack" id="wos-form"><p>'+(catalog.wos?"Kunci tersedia.":"Kunci belum tersedia.")
    +' Kunci yang tidak disimpan hanya berlaku selama Litreva berjalan.</p><label>Kunci API Clarivate Starter<input name="key" type="password" autocomplete="off"></label>'
    +(catalog.can_save?'<label class="checkline"><input type="checkbox" name="save" checked> Simpan di Windows (terenkripsi) dan aktifkan lagi setelah restart</label>':"")
    +'<div class="actions"><button type="button" class="btn" data-a="wos-test">Uji koneksi</button><button class="primary" name="intent" value="set">Aktifkan API</button><button class="btn" name="intent" value="clear">Hapus kunci</button></div></form>');
  const form=$("#wos-form");
  form.onsubmit=event=>{
    event.preventDefault();
    const clear=event.submitter.value==="clear",key=form.elements.key.value.trim();
    run(async()=>{
      if(!clear&&!await gateTest(form,"/api/wos-test",{key}))return;
      const response=await json("/api/wos-config",clear?{clear:true}:{key,save:form.elements.save?.checked===true});
      catalog.wos=response.configured;
      form.reset();
      dialog.close();
      notify(catalog.wos?"API Web of Science tersedia.":"Kunci dihapus.");
    },event.submitter);
  };
  dialog.addEventListener("close",()=>form.reset(),{once:true});
}

function renderDiscovery() {
  if (discoveryResult?.project !== p.id) {
    discoveryResult = p.methods.discoverySession
      ? {...structuredClone(p.methods.discoverySession),project:p.id}
      : {project:p.id,items:[],counts:{},errors:{},next:{},retry:{},strategies:{},submitted:false};
  }
  const state = discoveryResult;
  state.cursors??={};
  state.totals??={};
  state.executed??={};
  state.strategies??={};
  const canSave = p.access_role==="owner"||!teamState.enabled;
  const sources = state.sources || p.methods.discoverySources || ["Crossref","OpenAlex"];
  root.innerHTML = '<div class="litreva-search">'+heading("Litreva Search","Cari publikasi lintas basis data dan simpan referensi ke proyek.",
    btn("Cari semantik di pustaka","semantic-search")+btn("Riwayat pencarian","searchlog"))
    + '<form id="discovery-form" class="panel search-form"><h2>Kueri dan sumber</h2><div class="search-query-layout">'
    + '<div class="search-query-fields"><div class="generation-edit-field"><label for="discovery-query">Kata kunci, pertanyaan riset, atau DOI</label>'
    + polishButton("search","discovery-query","Kueri Litreva Search")+'<span class="search-query-input">'+icon("search")
    + '<input id="discovery-query" name="query" maxlength="2000" placeholder="Contoh: feedback AND learning outcomes" value="'+esc(state.query??p.methods.protocolRevision?.query??p.question)+'"></span></div>'
    + '<div class="search-year-range"><label>Dari tahun<input name="from" type="number" min="1000" max="2999" placeholder="Contoh 2020" value="'+esc(state.from||"")+'"></label>'
    + '<label>Sampai tahun<input name="to" type="number" min="1000" max="2999" placeholder="Contoh 2025" value="'+esc(state.to||"")+'"></label></div>'
    + '<details class="search-disclosure" '+(Object.keys(state.fields||{}).length?'open':'')+'><summary>Judul, penulis, jurnal, dan ISSN</summary><div class="search-advanced-grid">'
    + Object.entries({title:'Judul',author:'Penulis / ID OpenAlex / ORCID',journal:'Jurnal',issn:'ISSN'}).map(([key,label])=>'<label>'+label+'<input name="'+key+'" maxlength="500" value="'+esc(state.fields?.[key]||'')+'"></label>').join('')+'</div></details></div>'
    + '<div class="search-source-pane"><fieldset class="search-source-grid"><legend>Basis data ilmiah</legend><div class="search-source-options">'
    + sourceOptions.map(name=>'<label class="checkline"><input type="checkbox" name="source" value="'+esc(name)+'" '+(sources.includes(name)?"checked":"")+'><span>'+esc(name)+'</span></label>').join("")
    + '</div></fieldset><div class="search-source-tools"><details class="search-disclosure" '+(Object.values(state.strategies).some(Boolean)?'open':'')+'><summary>Kueri khusus per basis data</summary><div class="search-advanced-grid"><p class="thin muted">Kueri ini menggantikan kata kunci dan bidang pencarian untuk sumber tersebut. Rentang tahun tetap berlaku.</p>'
    +sourceOptions.map((source,index)=>'<label>'+esc(source)+'<input name="query-'+index+'" maxlength="2000" placeholder="Gunakan kueri utama" value="'+esc(state.strategies[source]||"")+'"></label>').join("")
    + '</div></details><button type="button" class="link" id="search-provider-keys">Kunci API basis data</button></div></div></div>'
    + '<div class="actions search-form-actions"><button type="submit" class="primary" id="discovery-submit"><span class="search-spinner" aria-hidden="true" hidden></span><span>Cari artikel</span></button><button type="button" id="scholar-open" class="btn">Buka Google Scholar</button>'
    + '<span class="search-sr-status" role="status" id="discovery-loading"></span></div></form>'
    + '<section class="panel search-results" aria-labelledby="search-results-title"><div class="search-results-head"><div><h2 id="search-results-title">Hasil pencarian</h2><span id="discovery-count" class="thin muted" role="status"></span></div>'
    + '<div class="actions"><button class="btn" id="discovery-saved">Pencarian tersimpan</button>'
    + (canSave?'<button class="btn" id="discovery-save-search">Simpan pencarian</button>':"")+'</div></div>'
    + '<div id="discovery-status"></div><div id="discovery-controls" hidden><div class="search-result-filters">'
    + '<label>Saring hasil<input type="search" id="discovery-filter" placeholder="Judul atau DOI"></label>'
    + '<label>Tampilkan basis data<select id="discovery-result-source"><option value="">Semua sumber</option>'
    +sourceOptions.map(source=>'<option>'+esc(source)+'</option>').join("")+'</select></label>'
    + '<label>Urutkan hasil<select id="discovery-sort"><option value="rank">Relevansi</option><option value="citations">Sitasi terbanyak</option><option value="annual">Sitasi per tahun</option><option value="year">Tahun terbaru</option><option value="title">Judul A–Z</option></select></label>'
    + '<label>Sumber metrik<select id="discovery-metric-source"></select></label></div>'
    + '<label class="checkline search-abstract-filter"><input id="abstract-only" type="checkbox" '+(state.abstractOnly?"checked":"")+'> Hanya dengan abstrak</label>'
    + '<div class="search-metrics"><div id="discovery-metrics" aria-live="polite"></div><details class="search-disclosure"><summary>Metrik sitasi lanjutan</summary><dl id="discovery-advanced-metrics"></dl></details></div></div>'
    + '<div id="discovery-table"></div></section></div>';
  const form = $("#discovery-form");
  bindPolishReview(form.querySelector('[data-polish-field="search"]'),async()=>{
    const field=form.elements.query, before=field.value;
    if(!before.trim())throw Error("Isi kueri sebelum meminta saran AI.");
    const {text:after}=await json("/api/generate/polish",{field:"search",text:before});
    return {before,after,apply:()=>{
      if(field.value!==before)throw Error("Kueri sudah berubah. Minta usulan baru.");
      field.value=after;
      field.focus({preventScroll:true});
      notify("Kueri diterapkan. Klik Cari artikel untuk menjalankan pencarian.");
    }};
  });
  const workspace=form.closest(".litreva-search");
  const results=workspace.querySelector(".search-results");
  const submit=$("#discovery-submit");
  const spinner=submit.querySelector(".search-spinner");
  const submitLabel=submit.lastElementChild;
  const loadingStatus=$("#discovery-loading");
  function setSearching(active){
    workspace.toggleAttribute("data-searching",active);
    results.setAttribute("aria-busy",String(active));
    submit.disabled=active;
    spinner.hidden=!active;
    submitLabel.textContent=active?"Mencari artikel…":"Cari artikel";
    loadingStatus.textContent=active?"Sedang mencari artikel di basis data.":"";
  }
  async function withSearchFeedback(task){
    setSearching(true);
    const agentic=!!p.methods.agentic;
    if(agentic)agenticPoint(submit,"Menelusuri basis data","");
    try{return await task();}
    finally{setSearching(false);if(agentic)clearAgenticPoint();}
  }
  $("#search-provider-keys").onclick=()=>run(async()=>{
    const status=await json("/api/search/credentials",{});
    modal("Kunci API basis data",'<div id="search-key-dialog" class="stack">'
      +["OpenAlex","Semantic Scholar"].map(source=>'<form class="stack" data-search-key="'+source+'"><label>API key '+source+
        '<input name="key" type="password" maxlength="512" autocomplete="off"></label>'
        +(catalog.can_save?'<label class="checkline"><input type="checkbox" name="save" checked> Simpan di Windows (terenkripsi)</label>':"")
        +'<div class="actions"><button class="btn">Simpan kunci</button><button class="btn" type="button" data-clear-key>Hapus kunci</button></div><p class="thin muted" role="status">'
        +(status[source]?"Kunci aktif":"Kunci belum tersedia")+'</p></form>').join("")
      +'<div class="actions">'+btn("API Scopus","scopus-settings")+btn("API Web of Science","wos-settings")+'</div></div>');
    dialog.querySelectorAll("[data-search-key]").forEach(panel=>{
      const update=(key,button)=>run(async()=>{
        const source=panel.dataset.searchKey;
        const result=await json("/api/search/credentials",{source,key,save:panel.elements.save?.checked===true});
        panel.reset();
        panel.querySelector("[role=status]").textContent=result[source]?"Kunci aktif":"Kunci belum tersedia";
      },button);
      panel.onsubmit=event=>{event.preventDefault();update(panel.elements.key.value,event.submitter);};
      panel.querySelector("[data-clear-key]").onclick=event=>update("",event.currentTarget);
    });
  });
  $("#scholar-open").onclick=()=>{
    const query=form.elements.query.value.trim();
    if(!query)return form.elements.query.reportValidity();
    const params=new URLSearchParams({q:query});
    if(form.elements.from.value)params.set("as_ylo",form.elements.from.value);
    if(form.elements.to.value)params.set("as_yhi",form.elements.to.value);
    window.open("https://scholar.google.com/scholar?"+params,"_blank","noopener,noreferrer");
  };
  const filters = $("#abstract-only");
  const output = $("#discovery-table");
  const controls = $("#discovery-controls");
  const metricSource = $("#discovery-metric-source"), sort = $("#discovery-sort");
  const resultFilter = $("#discovery-filter"), resultSource=$("#discovery-result-source");
  const referenceYear = new Date().getFullYear();
  const picked = new Set();
  let loadingAll=false, stopAfterBatch=false;
  const savedSearches=p.methods.savedSearches||[];
  $("#discovery-saved").onclick=()=>{
    modal("Pencarian tersimpan",savedSearches.length
      ? '<div class="scroll-table"><table><thead><tr><th>Nama</th><th>Disimpan</th><th>Artikel</th><th>Sumber metrik</th><th>Sitasi</th><th>h-index</th><th>g-index</th><th>Aksi</th></tr></thead><tbody>'
        + savedSearches.map((item,i)=>'<tr><th scope="row">'+esc(item.name)+'</th><td>'+esc(new Date(item.date).toLocaleString("id-ID"))+'</td>'
          +'<td>'+item.session.items.length+'</td><td>'+esc(item.source)+'</td><td>'+esc(item.metrics.total??"—")+'</td>'
          +'<td>'+esc(item.metrics.h??"—")+'</td><td>'+esc(item.metrics.g??"—")+'</td>'
          +'<td><button class="btn" data-open-search="'+i+'">Buka hasil</button></td></tr>').join("")+'</tbody></table></div>'
      : '<p>Pencarian yang disimpan akan muncul di sini.</p>');
    dialog.querySelectorAll("[data-open-search]").forEach(button=>button.onclick=()=>run(async()=>{
      const item=savedSearches[Number(button.dataset.openSearch)];
      const previous=p.methods.discoverySession;
      p.methods.discoverySession=structuredClone(item.session);
      try{if(canSave)await save();}
      catch(error){p.methods.discoverySession=previous;throw error;}
      discoveryResult={...structuredClone(item.session),project:p.id};
      dialog.close();
      renderDiscovery();
    },button));
  };
  const saveSearch=$("#discovery-save-search");
  if(saveSearch)saveSearch.onclick=()=>{
    modal("Simpan pencarian",'<form id="discovery-save-form" class="stack"><label>Nama pencarian<input name="name" required maxlength="160"></label>'
      +'<button class="primary">Simpan hasil dan kueri</button></form>');
    const saveForm=$("#discovery-save-form");
    saveForm.elements.name.value=(state.query||Object.values(state.fields||{}).join(" · ")).slice(0,160);
    saveForm.onsubmit=event=>{
      event.preventDefault();
      run(async()=>{
        const name=saveForm.elements.name.value.trim();
        if(!name)throw Error("Isi nama pencarian.");
        const source=metricSource.value,rows=citationRows(state.items,source);
        const metrics=rows.length?citationMetrics(rows,referenceYear):{};
        const entry={name,date:new Date().toISOString(),source,metrics,session:structuredClone(state)};
        const previous=p.methods.savedSearches;
        p.methods.savedSearches=[...savedSearches,entry];
        try{await save();}
        catch(error){p.methods.savedSearches=previous;throw error;}
        savedSearches.push(entry);
        dialog.close();
        notify("Pencarian disimpan.");
      },event.submitter);
    };
  };
  const renderRows = () => {
    const doiKey=paper=>String(paper.doi||"").trim().toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/,"");
    const libraryIds=new Map(p.papers.map(paper=>[paper.id,paper]));
    const libraryDOIs=new Map(p.papers.filter(doiKey).map(paper=>[doiKey(paper),paper]));
    const libraryPaper=paper=>libraryIds.get(paper.id)||libraryDOIs.get(doiKey(paper));
    const query=resultFilter.value.trim().toLocaleLowerCase();
    const items = state.items.filter(x=>(!filters.checked||x.abstract)
      && (!resultSource.value||(x.origins||[x.source]).includes(resultSource.value))
      && [x.title,x.authors,x.journal,x.doi].some(value=>String(value||"").toLocaleLowerCase().includes(query)));
    const sources=[...new Set([...(state.sources||[]),...items.flatMap(x=>Object.keys(x.citation_sources||{}))])];
    const previous=metricSource.value;
    metricSource.innerHTML=sources.map(source=>'<option>'+esc(source)+'</option>').join("");
    if(sources.includes(previous))metricSource.value=previous;
    const cited=citationRows(items,metricSource.value);
    const counts=new Map(cited.map(({paper,count})=>[paper.id,count]));
    const annualRate=paper=>{
      const year=Number(paper.year),count=counts.get(paper.id);
      return Number.isInteger(year)&&year>=1000&&year<=referenceYear&&count!==undefined
        ? count/(referenceYear-year+1) : null;
    };
    if(sort.value==="citations")items.sort((a,b)=>(counts.get(b.id)??-1)-(counts.get(a.id)??-1));
    if(sort.value==="annual")items.sort((a,b)=>(annualRate(b)??-1)-(annualRate(a)??-1));
    if(sort.value==="year")items.sort((a,b)=>(Number(b.year)||0)-(Number(a.year)||0));
    if(sort.value==="title")items.sort((a,b)=>a.title.localeCompare(b.title));
    function metricRows(){
      return items.some(item=>picked.has(item.id))?cited.filter(({paper})=>picked.has(paper.id)):cited;
    }
    function updateMetrics(){
      const rows=metricRows();
      const metrics=citationMetrics(rows,referenceYear);
      const format=value=>value===null?"—":value.toLocaleString("id-ID",{maximumFractionDigits:2});
      $("#discovery-metrics").innerHTML=rows.length
        ? '<div class="search-metric-grid"><span><strong>'+format(metrics.total)+'</strong> sitasi</span><span><strong>'+format(metrics.h)
          +'</strong> h-index</span><span><strong>'+format(metrics.g)+'</strong> g-index</span><span><strong>'+format(rows.length)
          +'</strong> artikel dengan data sitasi</span></div>'
        : '<p class="thin muted">Belum ada data sitasi untuk sumber dan pilihan ini.</p>';
      const values=[
        ["Tahun publikasi",metrics.firstYear===null?"—":metrics.firstYear+"–"+metrics.lastYear],
        ["Sitasi per tahun",format(metrics.citesPerYear)],["hA-index",format(metrics.hAverage)],
        ["hI,norm",format(metrics.hIndividual)],["hI,annual",format(metrics.hIndividualAnnual)],
        ["i10-index",rows.length?rows.filter(({count})=>count>=10).length:"—"],
        ["Sitasi per artikel",rows.length?format(metrics.average):"—"],
        ["AWCR",metrics.dated?format(metrics.awcr):"—"],["AW-index",metrics.dated?format(metrics.aw):"—"],
        ["Artikel bertahun valid",metrics.dated],
        ["Rata-rata penulis per artikel",format(metrics.authorsPerPaper)],
        ["Artikel dengan jumlah penulis",metrics.authorCoverage+" / "+rows.length],
        ...Object.entries(metrics.annual).map(([n,count])=>["Artikel dengan ≥ "+n+" sitasi/tahun",count])
      ];
      $("#discovery-advanced-metrics").innerHTML=values.map(([label,value])=>'<div><dt class="muted">'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join("");
    }
    updateMetrics();
    controls.hidden=!state.items.length;
    $("#discovery-count").textContent = state.submitted
      ? items.length===state.items.length ? items.length+" referensi unik" : items.length+" dari "+state.items.length+" referensi unik"
      : "";
    if(saveSearch)saveSearch.disabled=!state.submitted;
    const abstractCount=state.items.filter(item=>item.abstract).length;
    $("#discovery-status").innerHTML = (Object.keys(state.counts).length?'<div class="search-source-summary">'+Object.entries(state.counts).map(([source,loaded])=>
      '<span class="tag">'+esc(source)+' · '+esc(loaded)+' dimuat'
      +(Number.isInteger(state.totals[source])?' / '+esc(state.totals[source])+' total sumber':'')+'</span>').join("")+'</div>':"")
      +(state.items.length?'<p class="muted thin">'+abstractCount+' dari '+state.items.length+' referensi memiliki abstrak atau ringkasan registri.</p>':"")
      + Object.entries(state.errors).map(([k,v])=>'<p class="notice" role="status"><strong>'+esc(k)+'</strong> · '+esc(v)+'</p>').join("")
      + (Object.values(state.executed).some(Boolean)?'<details class="search-disclosure"><summary>Rincian kueri per basis data</summary><dl>'
        +Object.entries(state.executed).filter(([,query])=>query).map(([source,query])=>'<dt>'+esc(source)+'</dt><dd><code>'+esc(query)+'</code></dd>').join("")
        +'</dl></details>':"");
    const emptyMessage=state.items.length ? "Tidak ada hasil yang cocok dengan filter."
      : !state.submitted ? "Masukkan kueri dan pilih basis data untuk mulai mencari."
      : Object.keys(state.errors).length ? "Belum ada artikel yang berhasil dimuat." : "Belum ada artikel untuk kueri ini.";
    output.innerHTML = items.length ? '<div class="actions search-table-actions">'+(canSave?'<button class="primary" id="save-picked">Simpan pilihan</button><button class="btn" id="save-visible">Simpan semua yang tampil ('+items.length+')</button>':'')
      +'<button class="btn" id="discovery-export">Ekspor CSV</button>'
      +'<details class="search-export"><summary>Format lain</summary><div class="search-export-menu">'
      +'<button class="btn" data-search-export="ris">Ekspor RIS</button><button class="btn" data-search-export="bibtex">Ekspor BibTeX</button>'
      +'<button class="btn" id="discovery-export-metrics">Ekspor metrik JSON</button></div></details></div>'
      +'<div class="search-table-wrap"><table class="search-table" role="table" aria-label="Publikasi ditemukan"><thead role="rowgroup"><tr role="row">'
      +'<th scope="col" role="columnheader"><label class="search-select-all"><input type="checkbox" id="pick-all" aria-label="Pilih seluruh hasil"><span aria-hidden="true">Pilih seluruh hasil</span></label></th>'
      +'<th scope="col" role="columnheader">Publikasi</th><th scope="col" role="columnheader">Tahun</th><th scope="col" role="columnheader">Sitasi</th><th scope="col" role="columnheader">Sitasi/tahun</th><th scope="col" role="columnheader">Basis data</th><th scope="col" role="columnheader">Aksi</th></tr></thead><tbody role="rowgroup">'
      +items.map(x=>'<tr role="row"><td role="cell" class="search-select"><input type="checkbox" data-id="'+esc(x.id)+'" aria-label="Pilih '+esc(x.title)+'" '+(picked.has(x.id)?'checked':'')+'></td>'
      +'<td role="cell" class="search-publication"><strong>'+esc(x.title)+'</strong>'+(x.authors?'<p class="muted thin">'+esc(x.authors)+'</p>':'')
      +(x.journal||x.doi||x.registry_id?'<p class="muted thin">'+esc([x.journal,x.doi,x.registry_id,x.registry_status].filter(Boolean).join(" · "))+'</p>':'')
      +(x.abstract?'<details><summary>'+ (x.registry_id?"Ringkasan registri":"Abstrak")
        +(x.abstract_source?' · '+esc(x.abstract_source):"")+'</summary><p>'+esc(x.abstract)+'</p></details>'
        :'<p class="muted thin">Abstrak belum tersedia</p>')+'</td>'
      +'<td role="cell" class="search-number"><span class="search-mobile-label" aria-hidden="true">Tahun</span>'+esc(x.year||"—")+'</td>'
      +'<td role="cell" class="search-number"><span class="search-mobile-label" aria-hidden="true">Sitasi</span>'+(counts.get(x.id)??"—")+'</td>'
      +'<td role="cell" class="search-number"><span class="search-mobile-label" aria-hidden="true">Sitasi/tahun</span>'+(annualRate(x)?.toFixed(2)??"—")+'</td>'
      +'<td role="cell" class="search-result-sources"><span class="search-mobile-label" aria-hidden="true">Basis data</span>'+esc((x.origins||[x.source]).join(", "))+'</td>'
      +'<td role="cell" class="search-row-actions"><div><button class="mini" data-search-detail="'+esc(x.id)+'">Detail</button>'
      +(canSave&&x.abstract&&libraryPaper(x)&&!libraryPaper(x).abstract
        ?'<button class="mini" data-discovery-id="'+esc(x.id)+'">Simpan abstrak</button>'
        :libraryPaper(x)?'<span class="tag">Di pustaka</span>':canSave?'<button class="mini" data-discovery-id="'+esc(x.id)+'">Simpan</button>':'')+'</div>'
      +'<div class="search-publication-links">'+publicationLinks(x)+'</div></td></tr>').join("")
      +'</tbody></table></div>' : '<div class="search-empty">'+icon("search")
      +'<p><span class="search-empty-idle">'+emptyMessage+'</span><span class="search-empty-loading">Mencari artikel di basis data…</span></p></div>';
    const failed=Object.keys(state.errors).filter(source=>state.next[source]!=null);
    const available=Object.keys(state.next).filter(source=>!failed.includes(source));
    const pageActions=loadingAll?'<button class="btn" id="discovery-stop">Jeda setelah halaman ini</button>'
      : available.length?'<button class="btn" id="discovery-more">Muat berikutnya</button><button class="btn" id="discovery-load-all">Muat semua hasil tersedia</button>':"";
    const retryAction=failed.length?'<button class="btn" id="discovery-retry">Ulangi sumber yang gagal</button>':"";
    if(items.length||pageActions||retryAction)output.insertAdjacentHTML("beforeend",'<div class="search-table-footer"><div class="actions">'
      +pageActions+retryAction+'</div><div class="actions">'+(items.length?btn("Buka pustaka","go:library")+btn("Seleksi studi","go:screening")+btn("Bibliometrik","go:maps"):"")+'</div></div>');
    const all = $("#pick-all");
    const checks=[...output.querySelectorAll("[data-id]")];
    const savePicked = $("#save-picked");
    function updateSelection(){
      const count=checks.filter(input=>input.checked).length;
      all.checked=count===checks.length;
      all.indeterminate=count>0&&count<checks.length;
      if(savePicked){
        savePicked.disabled=!count;
        savePicked.textContent=count?"Simpan pilihan ("+count+")":"Simpan pilihan";
      }
      updateMetrics();
    }
    if(all){
      all.onchange=()=>{
        for(const input of checks){
          input.checked=all.checked;
          if(all.checked)picked.add(input.dataset.id);
          else picked.delete(input.dataset.id);
        }
        updateSelection();
      };
      checks.forEach(input=>input.onchange=()=>{
        if(input.checked)picked.add(input.dataset.id);
        else picked.delete(input.dataset.id);
        updateSelection();
      });
      updateSelection();
    }
    const exportButton=$("#discovery-export");
    if(exportButton) exportButton.onclick=()=>{
      const source=metricSource.value;
      const selected=items.filter(x=>picked.has(x.id));
      const rows=selected.length?selected:items;
      const quote=value=>'"'+String(value??"").replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
      const data=[["Judul","Penulis","Tahun","Jurnal","DOI","Basis data","Sumber sitasi","Sitasi","Sitasi/tahun"],
        ...rows.map(x=>[x.title,x.authors,x.year,x.journal,x.doi,(x.origins||[x.source]).join("; "),source,counts.get(x.id),annualRate(x)?.toFixed(2)])];
      reviewDownload("hasil-pencarian.csv","\uFEFF"+data.map(row=>row.map(quote).join(",")).join("\r\n"),"text/csv;charset=utf-8");
    };
    const exportMetrics=$("#discovery-export-metrics");
    if(exportMetrics)exportMetrics.onclick=()=>{
      const source=metricSource.value;
      const rows=metricRows();
      const report={source,query:state.strategies[source]||state.query,referenceYear,
        articlesWithCitationData:rows.length,i10:rows.filter(({count})=>count>=10).length,
        ...citationMetrics(rows,referenceYear)};
      reviewDownload("metrik-pencarian.json",JSON.stringify(report,null,2),"application/json");
    };
    if (savePicked) savePicked.onclick = () => run(()=>saveResults([...output.querySelectorAll("[data-id]:checked")].map(x=>x.dataset.id)),savePicked);
    const saveVisible=$("#save-visible");
    if(saveVisible)saveVisible.onclick=()=>run(()=>saveResults(items.map(item=>item.id)),saveVisible);
    output.querySelectorAll("[data-search-export]").forEach(button=>button.onclick=()=>run(async()=>{
      const format=button.dataset.searchExport;
      const chosen=items.filter(item=>picked.has(item.id));
      const papers=(chosen.length?chosen:items).map(({title,authors,year,journal,doi,url,abstract})=>({title,authors,year,journal,doi,url,abstract}));
      const response=await req("/api/search/export",payload({format,papers}));
      reviewDownload("hasil-pencarian."+(format==="ris"?"ris":"bib"),await response.text(),"text/plain;charset=utf-8");
    },button));
    const byId=new Map(items.map(item=>[item.id,item]));
    output.querySelectorAll("[data-search-detail]").forEach(button=>button.onclick=()=>{
      const item=byId.get(button.dataset.searchDetail);
      modal("Detail publikasi",'<div id="discovery-detail" class="stack"><strong>'+esc(item.title)+'</strong>'
        +'<p>'+esc(item.authors||"")+'</p><p>'+esc([item.journal,item.year,item.doi].filter(Boolean).join(" · "))+'</p>'
        +'<dl>'+Object.entries(item.citation_sources||{}).map(([source,value])=>'<dt>'+esc(source)+'</dt><dd>'
          +esc(value.count)+' sitasi'+(value.retrieved_at?' · '+esc(new Date(value.retrieved_at).toLocaleDateString("id-ID")):"")+'</dd>').join("")+'</dl>'
        +'<p>'+esc(item.abstract||"Abstrak belum tersedia.")+'</p>'
        +'<div class="search-publication-links">'+publicationLinks(item)+'</div></div>');
    });
    output.querySelectorAll("[data-discovery-id]").forEach(button=>button.onclick=()=>run(()=>saveResults([button.dataset.discoveryId]),button));
    const more = $("#discovery-more");
    if(more) more.onclick=()=>run(()=>withSearchFeedback(()=>searchSources(available)),more);
    const stop=$("#discovery-stop");
    if(stop)stop.onclick=()=>{
      stopAfterBatch=true;
      stop.disabled=true;
    };
    const loadAll=$("#discovery-load-all");
    form.runAgenticSearch=(shouldStop=()=>false, retryFailed=false)=>withSearchFeedback(async()=>{
      loadingAll=true;
      stopAfterBatch=false;
      renderRows();
      try{
        let remaining=retryFailed?[...new Set([...available,...failed])]:available;
        while(remaining.length&&!stopAfterBatch&&!shouldStop()&&p?.id===state.project&&view==="search"&&output.isConnected){
          await searchSources(remaining);
          remaining=Object.keys(state.next).filter(source=>!state.errors[source]);
          if(remaining.length&&!stopAfterBatch)await new Promise(resolve=>setTimeout(resolve,750));
        }
      }finally{
        loadingAll=false;
        if(output.isConnected)renderRows();
      }
      return {errors:state.errors,remaining:Object.keys(state.next)};
    });
    if(loadAll)loadAll.onclick=()=>run(()=>form.runAgenticSearch(),loadAll);
    const retry=$("#discovery-retry");
    if(retry) retry.onclick=()=>run(()=>withSearchFeedback(()=>searchSources(failed)),retry);
  };
  async function saveResults(ids) {
    if (!ids.length) return notify("Pilih artikel terlebih dahulu.");
    const selected=new Set(ids), before=p.papers.length;
    const papers=state.items.filter(item=>selected.has(item.id));
    const updated=await json("/api/import",payload({papers,role:"evidence"}));
    p={...p,...updated};
    const summary=catalog.projects.find(project=>project.id===p.id);
    if(summary)summary.count=p.papers.length;
    for(const id of selected)picked.delete(id);
    renderRows();
    const added=p.papers.length-before;
    notify(added?added+" referensi baru masuk ke Pustaka proyek.":"Referensi sudah ada di Pustaka. Metadata telah diperiksa.");
  }
  async function searchSources(names) {
    const runnable=names.filter(source=>!(state.retry[source]>Date.now()));
    if(!runnable.length){
      const seconds=Math.ceil((Math.min(...names.map(source=>state.retry[source]))-Date.now())/1000);
      renderRows();
      return notify("Kuota sementara. Coba kembali dalam "+seconds+" detik.");
    }
    if(p.methods.agentic)agenticPoint(submit,"Mengirim kueri pencarian",runnable.map(source=>source+" · halaman "+(state.next[source]+1)).join(", "));
    const requests=runnable.map(async source=>{
      const query=state.strategies[source]||state.query, page=state.next[source];
      const params={query,sources:[source],year_from:state.from,year_to:state.to,page,fields:state.strategies[source]?{}:state.fields,
        cursor:state.cursors[source],style:state.queryStyle==="source-v2"?(state.strategies[source]?"native":"structured"):""};
      let result;
      try{result=await json("/api/search",params);}
      catch(error){result={errors:{[source]:error.message}};}
      if(view==="search"&&p?.id===state.project){
        const label=source+" · halaman "+(page+1);
        const error=result.errors?.[source];
        const detail=error||((result.counts?.[source]??0)+" rekaman diterima · "+(result.more?"masih ada halaman berikutnya":"halaman terakhir"));
        overrideLog(error?"search.page.error":"search.page.received",label,detail);
      }
      return {source,query,page,cursor:params.cursor,result};
    });
    const replies=await Promise.all(requests);
    if(p?.id!==state.project||view!=="search")return;
    const byId=new Map(state.items.map(item=>[item.id,item]));
    p.methods.searches??=[];
    for(const {source,query,page,cursor,result} of replies){
      const error=result.errors?.[source];
      const count=result.counts?.[source]??0;
      if(result.executed?.[source])state.executed[source]=result.executed[source];
      if(Number.isInteger(result.totals?.[source]))state.totals[source]=result.totals[source];
      p.methods.searches.push({query,source,fields:state.strategies[source]?{}:state.fields,year_from:state.from,year_to:state.to,offset:page*20,
        date:new Date().toISOString(),count,executed:result.executed?.[source]||query,
        total:result.totals?.[source]??null,cursor:cursor||null,...(error?{error}:{})});
      if(error){
        state.errors[source]=error;
        state.retry[source]=Date.now()+(result.retry_after?.[source]||0)*1000;
        continue;
      }
      delete state.errors[source];
      delete state.retry[source];
      if(result.cursors?.[source])state.cursors[source]=result.cursors[source];
      else delete state.cursors[source];
      if(result.more) state.next[source]=page+1;
      else delete state.next[source];
      state.counts[source]=(state.counts[source]||0)+count;
      for(const item of result.items||[]){
        const existing=byId.get(item.id);
        if(!existing){byId.set(item.id,item);continue;}
        if(!existing.abstract&&item.abstract)existing.abstract_source=item.abstract_source;
        for(const [key,value] of Object.entries(item)) if(key!=="abstract_source"&&!existing[key]&&value) existing[key]=value;
        existing.origins=[...new Set([...(existing.origins||[]),...(item.origins||[])])];
        existing.citation_sources={...existing.citation_sources,...item.citation_sources};
      }
    }
    state.items=[...byId.values()];
    state.submitted=true;
    p.methods.discoverySources=state.sources;
    p.methods.discoverySession=structuredClone(state);
    if(p.access_role==="owner"||!teamState.enabled){
      await save();
      if(p.methods.agentic){
        const arrived=[...new Set(replies.flatMap(({result})=>(result.items||[]).map(item=>item.id)))].map(id=>byId.get(id));
        if(arrived.length){
          const before=p.papers.length;
          const updated=await json("/api/import",payload({papers:arrived,role:"evidence"}));
          if(p?.id!==state.project||view!=="search")return;
          p={...p,...updated};
          overrideLog("search.library.saved","Sinkronisasi Pustaka",arrived.length+" rekaman diperiksa · "+(p.papers.length-before)+" referensi baru.");
          const summary=catalog.projects.find(project=>project.id===p.id);
          if(summary)summary.count=p.papers.length;
        }
      }
    }
    renderRows();
  }
  form.onsubmit = event => {
    event.preventDefault();
    if(busy)return;
    const data=new FormData(form);
    const names=data.getAll("source");
    if(!names.length) return notify("Pilih minimal satu basis data.");
    const retry=Object.fromEntries(names.filter(source=>state.retry[source]>Date.now()).map(source=>[source,state.retry[source]]));
    const errors=Object.fromEntries(Object.keys(retry).map(source=>[source,state.errors[source]||"Kuota sumber sedang menunggu."]));
    const fields=Object.fromEntries(["title","author","journal","issn"].map(key=>[key,data.get(key).trim()]).filter(([,value])=>value));
    const strategies=Object.fromEntries(sourceOptions.map((source,index)=>[source,data.get("query-"+index).trim()]));
    if(!data.get("query").trim()&&!Object.keys(fields).length&&!names.every(source=>strategies[source]))return notify("Isi kata kunci atau bidang pencarian.");
    picked.clear();
    resultFilter.value=resultSource.value="";
    const cursorSources=["Crossref","OpenAlex","Europe PMC","Semantic Scholar","ClinicalTrials.gov"];
    Object.assign(state,{fields,queryStyle:"source-v2",query:data.get("query").trim(),sources:names,from:data.get("from"),to:data.get("to"),
      strategies,
      next:Object.fromEntries(names.map(source=>[source,0])),cursors:Object.fromEntries(names.filter(source=>cursorSources.includes(source)).map(source=>[source,"*"])),
      items:[],counts:{},totals:{},executed:{},errors,retry,abstractOnly:filters.checked});
    run(()=>withSearchFeedback(()=>searchSources(names)));
  };
  filters.onchange = () => {state.abstractOnly=filters.checked;renderRows();};
  metricSource.onchange=sort.onchange=resultSource.onchange=renderRows;
  resultFilter.oninput=renderRows;
  renderRows();
}
