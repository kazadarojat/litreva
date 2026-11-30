const sourceOptions = ["Crossref", "OpenAlex", "PubMed", "Europe PMC", "Semantic Scholar", "Scopus"];
let discoveryResult;

function renderDiscovery() {
  if (discoveryResult?.project !== p.id) {
    discoveryResult = {project:p.id, items:[], counts:{}, errors:{}, page:0, submitted:false};
  }
  const state = discoveryResult;
  const sources = state.sources || p.methods.discoverySources || ["Crossref","OpenAlex"];
  root.innerHTML = heading("Pencarian ilmiah","Telusuri beberapa basis data dan bandingkan hasil dalam satu tabel.",btn("Riwayat pencarian","searchlog"))
    + '<div class="discovery"><form id="discovery-form" class="panel stack"><h2>Filter pencarian</h2>'
    + '<fieldset><legend>Basis data ilmiah</legend>'
    + sourceOptions.map(name=>'<label class="checkline"><input type="checkbox" name="source" value="'+esc(name)+'" '+(sources.includes(name)?"checked":"")+'> '+esc(name)+'</label>').join("")
    + '</fieldset><label>Dari tahun<input name="from" type="number" min="1000" max="2999" value="'+esc(state.from||"")+'"></label>'
    + '<label>Sampai tahun<input name="to" type="number" min="1000" max="2999" value="'+esc(state.to||"")+'"></label>'
    + '<label class="checkline"><input id="abstract-only" type="checkbox" '+(state.abstractOnly?"checked":"")+'> Hanya dengan abstrak</label></form>'
    + '<div class="stack"><div class="panel stack"><label>Pertanyaan riset, kata kunci, atau DOI<input name="query" form="discovery-form" required maxlength="2000" value="'+esc(state.query??p.question)+'"></label>'
    + '<div class="actions"><button type="submit" form="discovery-form" class="primary">Cari artikel</button></div></div>'
    + '<div class="panel stack"><div class="section-head"><h2>Hasil pencarian</h2><span id="discovery-count"></span></div>'
    + '<div id="discovery-status" role="status"></div><div id="discovery-table"></div></div></div></div>';
  const form = $("#discovery-form");
  const filters = $("#abstract-only");
  const output = $("#discovery-table");
  const renderRows = () => {
    const items = state.items.filter(x=>!filters.checked||x.abstract);
    $("#discovery-count").textContent = state.submitted ? items.length+" referensi unik" : "";
    $("#discovery-status").innerHTML = Object.entries(state.counts).map(([k,v])=>'<span class="tag">'+esc(k)+' · '+v+'</span> ').join("")
      + Object.entries(state.errors).map(([k,v])=>'<p class="notice">'+esc(k)+" · "+esc(v)+'</p>').join("");
    output.innerHTML = items.length ? '<div class="scroll-table"><table><thead><tr><th><input type="checkbox" id="pick-all" aria-label="Pilih seluruh hasil"></th><th>Publikasi</th><th>Tahun</th><th>Basis data</th><th>Aksi</th></tr></thead><tbody>'
      + items.map(x=>'<tr><td><input type="checkbox" data-id="'+esc(x.id)+'" aria-label="Pilih '+esc(x.title)+'"></td><td><strong>'+esc(x.title)+'</strong><p class="muted thin">'+esc(x.authors)+'</p>'
      +(x.abstract?'<details><summary>Abstrak</summary><p>'+esc(x.abstract)+'</p></details>':'')+'</td><td>'+esc(x.year||"—")+'</td><td>'+esc((x.origins||[x.source]).join(", "))+'</td><td>'
      +(p.papers.some(y=>y.id===x.id)?'<span class="tag">Di pustaka</span>':'<button class="mini" data-discovery-id="'+esc(x.id)+'">Simpan</button>')+'</td></tr>').join("")
      +'</tbody></table></div><button class="btn" id="save-picked">Simpan pilihan</button>' : '<p class="muted">'+(state.submitted?"Belum ada hasil yang cocok.":"Mulai dengan menjalankan pencarian.")+'</p>';
    if (state.more && state.page<49) output.insertAdjacentHTML("beforeend", ' <button class="btn" id="discovery-more">Muat berikutnya</button>');
    const all = $("#pick-all");
    if (all) all.onchange = () => output.querySelectorAll("[data-id]").forEach(input=>input.checked=all.checked);
    const savePicked = $("#save-picked");
    if (savePicked) savePicked.onclick = () => run(()=>saveResults([...output.querySelectorAll("[data-id]:checked")].map(x=>x.dataset.id)),savePicked);
    output.querySelectorAll("[data-discovery-id]").forEach(button=>button.onclick=()=>run(()=>saveResults([button.dataset.discoveryId]),button));
    const more = $("#discovery-more");
    if (more) more.onclick = () => run(()=>searchPage(state.page+1),more);
  };
  async function saveResults(ids) {
    if (!ids.length) return notify("Pilih artikel terlebih dahulu.");
    p=await json("/api/import",payload({papers:state.items.filter(x=>ids.includes(x.id))}));
    renderRows();
    notify("Pilihan disimpan ke pustaka.");
  }
  async function searchPage(page) {
    const result = await json("/api/search",{query:state.query,sources:state.sources,year_from:state.from,year_to:state.to,page});
    if (page===0) {state.items=[];state.counts={};}
    for (const item of result.items) {
      const existing=state.items.find(x=>x.id===item.id);
      if (existing) existing.origins=[...new Set([...existing.origins,...item.origins])];
      else state.items.push(item);
    }
    state.errors=result.errors;
    state.page=page;
    state.more=result.more;
    state.submitted=true;
    for(const [key,count] of Object.entries(result.counts)) state.counts[key]=(state.counts[key]||0)+count;
    p.methods.discoverySources=state.sources;
    p.methods.searches??=[];
    for (const [source,count] of Object.entries(result.counts)) {
      p.methods.searches.push({query:state.query,source,year_from:state.from,year_to:state.to,offset:page*20,date:new Date().toISOString(),count});
    }
    if (p.access_role==="owner" || !teamState.enabled) await save();
    renderRows();
  }
  form.onsubmit = event => {
    event.preventDefault();
    const data=new FormData(form);
    const names=data.getAll("source");
    if(!names.length) return notify("Pilih minimal satu basis data.");
    Object.assign(state,{query:data.get("query").trim(),sources:names,from:data.get("from"),to:data.get("to")});
    run(()=>searchPage(0),event.submitter);
  };
  filters.onchange = () => {state.abstractOnly=filters.checked;renderRows();};
  renderRows();
}
