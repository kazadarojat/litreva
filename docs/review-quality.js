"use strict";

const QUALITY_KIND_LABELS={retracted:"Retraksi",withdrawal:"Penarikan",expression_of_concern:"Expression of concern",
  correction:"Koreksi",concern:"Catatan keprihatinan"};
const QUALITY_SERIOUS=["retracted","withdrawal","expression_of_concern"];
const QUALITY_KAPPA_LABELS={undefined:"Tidak terdefinisi",poor:"Buruk",slight:"Sangat lemah",fair:"Cukup",
  moderate:"Sedang",substantial:"Kuat",almost_perfect:"Hampir sempurna"};

function qualityKindLabel(kind){return QUALITY_KIND_LABELS[kind]||kind||"Catatan";}

function qualityDedupeFlags(flags){
  const seen=new Set(),result=[];
  for(const flag of flags||[]){
    if(!flag||!flag.kind)continue;
    const key=[flag.kind,String(flag.source||"").toLowerCase(),String(flag.doi||"").toLowerCase(),
      String(flag.label||"").toLowerCase(),String(flag.url||"")].join("|");
    if(seen.has(key))continue;
    seen.add(key);
    result.push({kind:flag.kind,label:flag.label||qualityKindLabel(flag.kind),source:flag.source||"Metadata",
      doi:flag.doi||"",url:flag.url||"",date:flag.date||"",raw_type:flag.raw_type||""});
  }
  const order=Object.keys(QUALITY_KIND_LABELS);
  return result.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||String(a.source).localeCompare(String(b.source))
    ||String(a.label).localeCompare(String(b.label)));
}

function paperIntegrityFlags(paper){
  if(!paper||paper.role==="example")return [];
  const list=[];
  if(Array.isArray(paper.integrity_flags))for(const flag of paper.integrity_flags){
    if(flag&&flag.kind)list.push(flag);
  }
  if(paper.is_retracted===true)list.push({kind:"retracted",label:"Retracted",source:"OpenAlex",
    doi:paper.doi||"",url:"",raw_type:"is_retracted"});
  const stored=p?.methods?.integrity?.records?.[paper.id]?.flags;
  if(Array.isArray(stored))list.push(...stored);
  return qualityDedupeFlags(list);
}

function paperIntegrityStatus(paper){
  const flags=paperIntegrityFlags(paper);
  if(flags.length)return "flagged";
  const record=p?.methods?.integrity?.records?.[paper.id];
  if(record?.status==="clear")return "clear";
  if(record?.status==="partial")return "partial";
  if(record?.status==="error")return "error";
  return "unchecked";
}

function qualityIntegrityBadge(paper){
  const flags=paperIntegrityFlags(paper);
  if(!flags.length)return "";
  return '<span class="quality-badges">'+flags.map(flag=>'<span class="tag '+(QUALITY_SERIOUS.includes(flag.kind)?"quality-badge-serious":"quality-badge-note")
    +'" title="'+esc([flag.source,flag.doi,flag.date].filter(Boolean).join(" · "))+'">'+esc(qualityKindLabel(flag.kind))+'</span>').join("")+'</span>';
}

function qualityPct(value,digits=1){
  return value===null||value===undefined||Number.isNaN(Number(value))?"—":(Number(value)*100).toFixed(digits)+"%";
}

function qualityNum(value,digits=2){
  return value===null||value===undefined||Number.isNaN(Number(value))?"—":Number(value).toFixed(digits);
}

function qualityKappaSummary(row){
  if(!row||row.kappa===null||row.kappa===undefined)
    return {headline:"κ tidak terdefinisi",detail:"Kesepakatan teramati "+qualityPct(row?.agreement)+" · n="+(row?.n??row?.records??0)};
  const ci=row.ci_low===null||row.ci_low===undefined?"—":Number(row.ci_low).toFixed(2)+"–"+Number(row.ci_high).toFixed(2);
  return {headline:"κ "+Number(row.kappa).toFixed(3),
    detail:"Kesepakatan "+qualityPct(row.agreement)+" · harapan "+qualityPct(row.expected)+" · 95% CI "+ci
      +" · PABAK "+qualityNum(row.pabak)+" · n="+(row.n??row.records??0)};
}

function qualityAgreementCard(label,row){
  const summary=qualityKappaSummary(row);
  const interpretation=QUALITY_KAPPA_LABELS[row?.interpretation]||row?.interpretation||"";
  const table=row?.table?.length?'<details><summary>Matriks keputusan penilai A × B</summary><div class="scroll-table"><table><thead><tr><th>Penilai A</th><th>Penilai B</th><th>Jumlah</th></tr></thead><tbody>'
    +row.table.map(cell=>'<tr><td>'+esc(cell.a)+'</td><td>'+esc(cell.b)+'</td><td>'+esc(cell.count)+'</td></tr>').join("")+'</tbody></table></div></details>':"";
  return '<div class="quality-card"><span class="eyebrow">'+esc(label)+'</span><strong>'+esc(summary.headline)+'</strong>'
    +'<span class="quality-interpretation">'+esc(interpretation)+'</span><p class="muted thin">'+esc(summary.detail)+'</p>'+table+'</div>';
}

function renderReviewQuality(){
  root.innerHTML=heading("Mutu & pembaruan review","Ukur keandalan seleksi, hasil kuantitatif, integritas referensi, kebaruan, dan pembaruan review.",
    btn("Unduh bundel audit (.zip)","export:audit"))
    +'<div id="quality-root" class="quality stack"><p role="status">Memuat metrik review…</p></div>';
  const project=p;
  (async()=>{
    try{
      if(pending)await save();
      const data=await json("/api/review-metrics",payload({}));
      if(view!=="quality"||!p||p.id!==project.id||!$("#quality-root"))return;
      qualityDraw(data);
    }catch(e){
      const host=$("#quality-root");
      if(host)host.innerHTML='<p class="notice">'+esc(e.message||"Gagal memuat metrik review.")+'</p>';
    }
  })();
}

function qualityDraw(data){
  const host=$("#quality-root");
  if(!host)return;
  const metrics=data.metrics||{},records=metrics.records||{},yieldRows=metrics.yield||{},
    extraction=metrics.extraction||{},appraisal=metrics.appraisal||{},searches=metrics.searches||{},
    integrity=metrics.integrity||{},agreement=data.agreement||{};
  const labels=data.labels||QUALITY_KAPPA_LABELS;
  const pct=qualityPct,num=qualityNum;

  const metricCards=[
    ["Rekaman disaring",records.screened??0,"Dari "+(records.raw??0)+" rekaman · "+(records.duplicates_removed??0)+" duplikat dibuang"],
    ["Studi disertakan",records.studies_included??0,(records.full_include??0)+" laporan lolos teks lengkap"],
    ["Inclusion rate",pct(yieldRows.inclusion_rate),"dari "+(records.screened??0)+" rekaman disaring"],
    ["Number needed to read",num(yieldRows.nnr),"≈"+num(yieldRows.nnr_abstract)+" rekaman per studi (tahap abstrak)"],
    ["Cakupan ekstraksi",pct(extraction.coverage),(extraction.cells_filled??0)+" / "+(extraction.cells_possible??0)+" sel terisi · "+(extraction.missing_cells??0)+" belum"],
    ["Cakupan appraisal",pct(appraisal.coverage),(appraisal.appraised_reports??0)+" / "+(appraisal.included_reports??0)+" laporan dinilai"],
  ].map(([label,value,detail])=>'<div class="quality-card"><span class="eyebrow">'+esc(label)+'</span><strong>'
    +esc(value)+'</strong><p class="muted thin">'+esc(detail)+'</p></div>').join("");

  const flowRows=[
    ["Rekaman mentah di pustaka",records.raw??0],["Duplikat dibuang",records.duplicates_removed??0],
    ["Rekaman disaring",records.screened??0],["Judul/abstrak · disertakan",records.abstract_include??0],
    ["Judul/abstrak · dikeluarkan",records.abstract_exclude??0],["Judul/abstrak · menunggu",records.abstract_pending??0],
    ["Laporan dicari",records.reports_sought??0],["Laporan dinilai teks lengkap",records.reports_assessed??0],
    ["Teks lengkap · disertakan",records.full_include??0],["Teks lengkap · dikeluarkan",records.full_exclude??0],
    ["Teks lengkap · tidak diperoleh",records.full_unavailable??0],["Teks lengkap · menunggu",records.full_pending??0],
    ["Teks lengkap terbaca",records.full_text_readable??0],["Keputusan otomatis / override",records.automated_decisions??0],
    ["Studi unik disertakan",records.studies_included??0],
  ].map(([label,value])=>'<tr><td>'+esc(label)+'</td><td>'+esc(value)+'</td></tr>').join("");

  const yieldTable=[["Abstract include rate",pct(yieldRows.abstract_include_rate)],
    ["Exclusion rate (judul/abstrak)",pct(yieldRows.exclusion_rate)],
    ["Full-text assessed",yieldRows.full_text_assessed??0],
    ["Full-text inclusion rate",pct(yieldRows.full_text_inclusion_rate)],
    ["Number needed to read",num(yieldRows.nnr)],["NNR tahap abstrak",num(yieldRows.nnr_abstract)]]
    .map(([label,value])=>'<tr><td>'+esc(label)+'</td><td>'+esc(value)+'</td></tr>').join("");

  const reasons=(metrics.exclusion_reasons||[]).length
    ?'<ul class="quality-list">'+(metrics.exclusion_reasons||[]).map(row=>'<li><strong>'+esc(row.count)+'</strong> · '+esc(row.reason)+'</li>').join("")+'</ul>'
    :'<p class="muted thin">Belum ada alasan eksklusi teks lengkap yang tercatat.</p>';

  const retrieval=Object.entries(metrics.retrieval||{});
  const retrievalHtml=retrieval.length
    ?'<div class="actions">'+retrieval.map(([status,count])=>'<span class="tag">'+esc(status)+' · '+esc(count)+'</span>').join("")+'</div>'
    :'<p class="muted thin">Belum ada catatan pengambilan PDF otomatis.</p>';

  const autoKappa=["abstract","full"].map(stage=>{
    const row=agreement[stage]||metrics.kappa?.[stage];
    return row?qualityAgreementCard(stage==="abstract"?"Cohen's kappa · judul/abstrak":"Cohen's kappa · teks lengkap",row):"";
  }).join("")||'<p class="muted thin">Belum ada dua penilai lokal yang menilai rekaman yang sama. Gunakan Seleksi studi atau kalkulator manual di bawah.</p>';

  const flaggedPapers=p.papers.filter(paper=>paper.role!=="example"&&paperIntegrityFlags(paper).length);
  const flaggedRows=flaggedPapers.length
    ?'<div class="scroll-table"><table><thead><tr><th>Studi</th><th>Tanda integritas</th><th>Aksi</th></tr></thead><tbody>'
      +flaggedPapers.map(paper=>'<tr><td><strong>'+esc(paper.title||"Tanpa judul")+'</strong><br><small class="muted">'
        +esc([paper.year,paper.doi].filter(Boolean).join(" · "))+'</small></td><td>'+qualityIntegrityBadge(paper)+'</td><td>'
        +'<button type="button" class="mini" data-quality-integrity="paper" data-paper="'+esc(paper.id)+'">Periksa ulang</button></td></tr>').join("")
      +'</tbody></table></div>'
    :'<p class="muted thin">Belum ada tanda retraksi, penarikan, expression of concern, koreksi, atau catatan keprihatinan pada rekaman.</p>';
  const kindTags=Object.entries(integrity.counts||{}).map(([kind,count])=>'<span class="tag'+(count&&QUALITY_SERIOUS.includes(kind)?" quality-badge-serious":"")
    +'">'+esc(qualityKindLabel(kind))+' · '+esc(count)+'</span>').join("");

  const overlap=p.methods.overlapCheck;
  const overlapRows=overlap?.results?.length
    ?'<div class="scroll-table"><table><thead><tr><th>Review terbit</th><th>Kemiripan</th><th>Kata kunci bersama</th></tr></thead><tbody>'
      +overlap.results.slice(0,10).map(row=>'<tr><td>'+esc(row.title)+' <small class="muted">('+esc(row.year||"n.d.")+' · '+esc(row.source||"")+')</small>'
        +(!row.doi?"":' <a target="_blank" rel="noreferrer" href="https://doi.org/'+encodeURI(row.doi)+'">DOI</a>')+'</td><td>'
        +Math.round((typeof row.similarity==="number"?row.similarity:(row.similarity?.score||0))*100)+'% <small class="muted">'+esc(row.level||"")+'</small></td><td>'
        +esc((row.shared||[]).join(", ")||"—")+'</td></tr>').join("")+'</tbody></table></div>'
    :'<p class="muted thin">Review serupa belum ditemukan atau belum dijalankan.</p>';
  const overlapLinks=(overlap?.registry_links||[]).map(item=>'<a class="btn" target="_blank" rel="noreferrer" href="'+esc(item.url)+'">'+esc(item.label||item.name)+'</a>').join("");

  const savedSearches=p.methods.savedSearches||[];
  const searchOptions=savedSearches.length
    ?'<option value="">Semua pencarian tersimpan ('+savedSearches.length+')</option>'+savedSearches.map((item,i)=>'<option value="'+i+'">'+esc(item.name)+'</option>').join("")
    :'<option value="">Riwayat penelusuran basis data</option>';
  const updates=(p.methods.livingReviews||[]).slice().reverse();
  const livingHistory=updates.length
    ?updates.slice(0,8).map(entry=>'<details><summary>Cutoff '+esc(entry.cutoff)+' · '+esc(entry.added?.length??0)+' baru · '+esc(entry.matched??0)
        +' sudah ada · '+esc((entry.at||"").replace("T"," "))+'</summary><div class="stack withgap">'
        +'<p class="muted thin">Pencarian: '+esc((entry.saved_searches||[]).join(", ")||"—")+' · sumber: '
        +esc((entry.sources||[]).map(list=>list.join("/")).join("; "))+'</p>'
        +(entry.queries||[]).map(row=>'<p class="muted thin">'+esc(row.source)+' · '+esc(row.query||"(kosong)")+' → '
          +esc(row.count??0)+' rekaman'+(row.error?' · galat: '+esc(row.error):"")+'</p>').join("")
        +(entry.added_records||[]).length?'<ul class="quality-list">'+entry.added_records.map(row=>'<li>'+esc(row.title||"Tanpa judul")
          +' <small class="muted">'+esc([row.year,row.doi].filter(Boolean).join(" · "))+'</small></li>').join("")+'</ul>':""
        +(entry.errors||[]).map(message=>'<p class="notice">'+esc(message)+'</p>').join("")+'</div></details>').join("")
    :'<p class="muted thin">Belum ada pembaruan living review. Simpan pencarian di Litreva Search terlebih dahulu, lalu jalankan ulang dari cutoff baru.</p>';
  const history=(p.methods.protocolHistory||[]).slice().reverse();
  const protocolHistory=history.length
    ?'<ul class="quality-list">'+history.slice(0,10).map(row=>'<li><strong>v'+esc(row.v??"—")+'</strong> · '+esc(row.event||"")+' · '
      +esc((row.at||"").replace("T"," "))+'<br><span class="muted thin">'+esc(row.note||"")+'</span></li>').join("")+'</ul>'
    :"";

  host.innerHTML=
    '<style id="review-quality-css">'
    +'.quality{display:grid;gap:16px}.quality-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:12px}'
    +'.quality-card{border:1px solid var(--edge);border-radius:10px;padding:15px;background:white;display:grid;gap:5px;min-width:0}'
    +'.quality-card strong{font-size:1.55rem;line-height:1.15;font-family:var(--reading-font);overflow-wrap:anywhere}'
    +'.quality-card .eyebrow{font-size:10px}.quality-interpretation{font-size:13px;font-weight:650;color:#155e63}'
    +'.quality-panel{border:1px solid var(--edge);border-radius:10px;padding:20px;background:white;display:grid;gap:12px;min-width:0}'
    +'.quality-panel h2{font-family:var(--reading-font);font-weight:normal;font-size:23px;letter-spacing:-.5px;margin:0}.quality-panel h3{font-size:15px;margin:0}'
    +'.quality-badges{display:inline-flex;flex-wrap:wrap;gap:4px}.quality-badge-serious{background:#fde8e6;border-color:#d99a93;color:#7c2218;font-weight:650}'
    +'.quality-badge-note{background:#f8f1df;border-color:#dcc38d;color:#6a5120}'
    +'.quality-list{margin:0;padding-left:18px;display:grid;gap:5px;font-size:14px}.quality-matrix{overflow:auto}'
    +'.quality-matrix table{width:auto;min-width:280px}.quality-matrix th{white-space:normal}.quality-matrix td{padding:5px;min-width:92px}'
    +'.quality-matrix td input{min-width:74px}.quality-split{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:14px}'
    +'.quality-panel :is(button,select,input,textarea):focus-visible{outline:3px solid #28746b;outline-offset:2px}'
    +'</style>'
    +'<section class="quality-cards" aria-label="Ringkasan metrik">'+metricCards+'</section>'

    +'<section class="quality-panel"><div class="section-head"><h2>Reliabilitas seleksi · Cohen\'s kappa</h2>'
    +'<button type="button" class="btn" data-a="export:audit">Unduh bundel audit</button></div>'
    +'<p class="muted thin">Kappa dihitung dari penilaian Reviewer A dan B pada Seleksi studi. CI 95% memakai perkiraan Wald; PABAK menunjukkan kesepakatan terkoreksi peluang tanpa menyalahartikan distribusi kategori.</p>'
    +'<div class="quality-split">'+autoKappa+'</div></section>'

    +'<section class="quality-panel" id="quality-manual-kappa"><h2>Kalkulator Cohen\'s kappa manual</h2>'
    +'<p class="muted thin">Masukkan matriks NxN (baris = penilai A, kolom = penilai B) atau daftar pasangan keputusan. Semua perhitungan dilakukan di server lokal.</p>'
    +'<div class="grid"><label>Mode input<select id="qk-mode"><option value="matrix">Matriks NxN</option><option value="pairs">Daftar pasangan</option></select></label>'
    +'<label>Jumlah kategori<select id="qk-size">'+[2,3,4,5,6].map(n=>'<option value="'+n+'">'+n+' kategori</option>').join("")+'</select></label></div>'
    +'<div id="qk-matrix-fields" class="stack"><div id="qk-labels" class="grid"></div><div id="qk-matrix" class="quality-matrix"></div>'
    +'<p class="muted thin">Isi jumlah pasangan keputusan. Angka awal hanyalah contoh; ganti dengan data Anda.</p></div>'
    +'<div id="qk-pairs-fields" class="stack" hidden><label>Pasangan keputusan (satu per baris: penilai A, penilai B)'
    +'<textarea id="qk-pairs" rows="5">include,include\ninclude,exclude\nexclude,include\ninclude,include</textarea></label>'
    +'<p class="muted thin">Pisahkan dua keputusan dengan koma, titik koma, atau tab. Pasangan kosong diabaikan.</p></div>'
    +'<div class="actions"><button type="button" class="primary" id="qk-run">Hitung kappa</button></div>'
    +'<div id="qk-result" role="status"></div></section>'

    +'<section class="quality-panel" id="quality-integrity"><div class="section-head"><h2>Penjaga integritas referensi</h2>'
    +'<div class="actions"><button type="button" class="mini" data-quality-integrity="all">Periksa rekaman belum dicek</button>'
    +'<button type="button" class="mini" data-quality-integrity="force">Periksa ulang semua</button></div></div>'
    +'<p class="muted thin">Crossref dan OpenAlex diperiksa per DOI. Hasil gagal atau tidak lengkap tidak pernah dianggap aman. Artikel retraksi, penarikan, dan expression of concern yang disertakan memblokir ekstraksi serta sintesis.</p>'
    +'<div class="quality-split"><div class="stack"><div class="actions"><span class="tag">Diperiksa · '+esc(integrity.checked??0)+'</span>'
    +'<span class="tag">Belum diperiksa · '+esc(integrity.unchecked??0)+'</span><span class="tag">Tanpa DOI · '+esc(integrity.without_doi??0)+'</span>'
    +'<span class="tag">Ditandai · '+esc(integrity.flagged??0)+'</span><span class="tag">Galat · '+esc(integrity.errors??0)+'</span></div>'
    +'<div class="actions">'+kindTags+'</div></div></div>'+flaggedRows+'</section>'

    +'<section class="quality-panel" id="quality-overlap"><div class="section-head"><h2>Kebaruan review · overlap check</h2>'
    +'<button type="button" class="btn" id="quality-overlap-run">Periksa review serupa</button></div>'
    +'<p class="muted thin">Membandingkan topik proyek dengan review sistematis, meta-analisis, scoping review, dan umbrella review yang sudah terbit. Pemeriksaan ini bukan pengganti pencarian PROSPERO atau Cochrane.</p>'
    +(overlap?'<div class="notice"><strong>'+esc(overlap.message||"")+'</strong>'
      +'<p class="muted thin">Kueri: '+esc(overlap.query||"")+' · '+esc((overlap.at||"").replace("T"," "))+'</p>'
      +'<div class="actions"><span class="tag">Tinggi · '+esc(overlap.counts?.high??0)+'</span><span class="tag">Sedang · '+esc(overlap.counts?.moderate??0)+'</span>'
      +'<span class="tag">Rendah · '+esc(overlap.counts?.low??0)+'</span></div></div>'+overlapRows
      +(overlap.errors||[]).map(message=>'<p class="notice">'+esc(message)+'</p>').join("")
      +(overlapLinks?'<div class="actions">'+overlapLinks+'</div>':"")
      :'<p class="muted thin">Belum ada hasil overlap check untuk proyek ini.</p>')+'</section>'

    +'<section class="quality-panel" id="quality-living"><h2>Living review · jalankan ulang pencarian tersimpan</h2>'
    +'<p class="muted thin">Menjalankan ulang pencarian dari cutoff baru. Rekaman baru ditambahkan ke pustaka; keputusan seleksi, sel ekstraksi, appraisal, dan klaim pada rekaman lama tidak diubah. Jumlah PRISMA dan riwayat protokol diperbarui.</p>'
    +'<form id="quality-living-form" class="stack"><div class="grid">'
    +'<label>Pencarian<select name="search">'+searchOptions+'</select></label>'
    +'<label>Cutoff (YYYY atau YYYY-MM-DD)<input name="cutoff" required pattern="\\d{4}(-\\d{2}-\\d{2})?" placeholder="Contoh: 2025 atau 2025-01-01" maxlength="10"></label>'
    +'<label>Tahun akhir (opsional)<input name="year_to" type="number" min="1000" max="2999" placeholder="Otomatis"></label></div>'
    +'<div class="actions"><button class="primary" type="submit">Jalankan pembaruan living review</button></div></form>'
    +'<h3>Riwayat pembaruan ('+updates.length+')</h3>'+livingHistory
    +(protocolHistory?'<h3>Riwayat protokol</h3>'+protocolHistory:"")+'</section>'

    +'<section class="quality-panel"><h2>Data kuantitatif review</h2>'
    +'<div class="quality-split"><div class="scroll-table"><table><thead><tr><th>Alur seleksi (PRISMA)</th><th>Jumlah</th></tr></thead><tbody>'+flowRows+'</tbody></table></div>'
    +'<div class="stack"><div class="scroll-table"><table><thead><tr><th>Yield</th><th>Nilai</th></tr></thead><tbody>'+yieldTable+'</tbody></table></div>'
    +'<p class="muted thin">Pencarian tercatat: '+esc(searches.records??0)+' · berhasil '+esc(searches.successful??0)+' · galat '+esc(searches.with_errors??0)
    +' · manual '+esc(searches.manual??0)+' · sumber: '+esc((searches.sources||[]).join(", ")||"—")+'</p>'+retrievalHtml+'</div></div>'
    +'<h3>Alasan eksklusi teks lengkap</h3>'+reasons+'</section>'

    +'<section class="quality-panel"><h2>Bundel audit yang dapat direproduksi</h2>'
    +'<p class="muted thin">Satu arsip ZIP berisi protokol dan riwayatnya, strategi pencarian, keputusan duplikat, seleksi, ekstraksi beserta kutipan, appraisal, spesifikasi analisis, diagram PRISMA, metrik, kappa, integritas, rekaman RIS, serta README dan manifest SHA-256 untuk verifikasi keutuhan.</p>'
    +'<div class="actions">'+btn("Unduh bundel audit (.zip)","export:audit","primary")+'</div></section>';

  qualityBind(host,agreement,labels);
}

function qualityBind(host,agreement,labels){
  const postProject=async(path,body,done,button)=>{
    if(pending)await save();
    const result=await json(path,payload(body));
    if(!result?.id)return;
    p=result;
    render();
    notify(typeof done==="function"?done(result):done);
  };

  host.querySelectorAll("[data-quality-integrity]").forEach(button=>{
    button.onclick=event=>run(async()=>{
      const mode=button.dataset.qualityIntegrity;
      const body=mode==="paper"?{paper_id:button.dataset.paper,force:true}:mode==="force"?{force:true}:{};
      await postProject("/api/integrity-check",body,"Pemeriksaan integritas selesai.");
    },event.currentTarget);
  });

  const overlapRun=host.querySelector("#quality-overlap-run");
  if(overlapRun)overlapRun.onclick=event=>run(()=>postProject("/api/overlap-check",{},"Pemeriksaan kebaruan selesai."),event.currentTarget);

  const livingForm=host.querySelector("#quality-living-form");
  if(livingForm)livingForm.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const data=new FormData(livingForm);
      const cutoff=String(data.get("cutoff")||"").trim();
      if(!cutoff)throw Error("Isi cutoff terlebih dahulu.");
      const yearTo=String(data.get("year_to")||"").trim();
      await postProject("/api/living-update",{cutoff,search:data.get("search")||"",...(yearTo?{year_to:yearTo}:{})},
        result=>{
          const entry=(result.methods?.livingReviews||[]).at(-1)||{};
          return "Pembaruan living review selesai: "+(entry.added?.length??0)+" rekaman baru, "+(entry.matched??0)+" sudah ada.";
        });
    },event.submitter);
  };

  const mode=host.querySelector("#qk-mode"),size=host.querySelector("#qk-size"),
    labelsHost=host.querySelector("#qk-labels"),matrixHost=host.querySelector("#qk-matrix"),
    matrixFields=host.querySelector("#qk-matrix-fields"),pairsFields=host.querySelector("#qk-pairs-fields"),
    resultHost=host.querySelector("#qk-result"),runButton=host.querySelector("#qk-run");
  if(!mode||!runButton)return;
  let qkSize=2,qkLabels=["Include","Exclude"],qkValues=[[20,5],[5,20]];
  const resize=(next)=>{
    const labels=[...qkLabels],values=[];
    for(let r=0;r<next;r++){
      if(!labels[r])labels[r]="Kategori "+(r+1);
      values.push([]);
      for(let c=0;c<next;c++)values[r].push(qkValues[r]?.[c]??0);
    }
    qkLabels=labels.slice(0,next);qkValues=values;qkSize=next;
  };
  function drawMatrix(){
    labelsHost.innerHTML=qkLabels.map((label,i)=>'<label>Kategori '+(i+1)+'<input data-qk-label="'+i+'" maxlength="80" value="'+esc(label)+'"></label>').join("");
    matrixHost.innerHTML='<table><thead><tr><th>Penilai A ↓ / Penilai B →</th>'
      +qkLabels.map(label=>'<th>'+esc(label)+'</th>').join("")+'</tr></thead><tbody>'
      +qkLabels.map((label,row)=>'<tr><th>'+esc(label)+'</th>'+qkLabels.map((_,column)=>'<td><input type="number" min="0" step="1" inputmode="numeric" data-qk-cell="'+row+','+column+'" value="'+esc(qkValues[row]?.[column]??0)+'" aria-label="Baris '+esc(label)+', kolom '+esc(qkLabels[column])+'"></td>').join("")+'</tr>').join("")
      +'</tbody></table>';
    labelsHost.querySelectorAll("[data-qk-label]").forEach(input=>input.oninput=()=>{
      const index=Number(input.dataset.qkLabel);
      qkLabels[index]=input.value;
      const rows=[...matrixHost.querySelectorAll("tbody tr")];
      if(rows[index])rows[index].querySelector("th").textContent=qkLabels[index];
      const headCells=[...matrixHost.querySelectorAll("thead th")];
      if(headCells[index+1])headCells[index+1].textContent=qkLabels[index];
    });
    matrixHost.querySelectorAll("[data-qk-cell]").forEach(input=>input.oninput=()=>{
      const [row,column]=input.dataset.qkCell.split(",").map(Number);
      qkValues[row]??=[];
      qkValues[row][column]=input.value===""?0:Number(input.value);
    });
  }
  size.onchange=()=>{resize(Number(size.value));drawMatrix();resultHost.innerHTML="";};
  mode.onchange=()=>{
    const matrixMode=mode.value==="matrix";
    matrixFields.hidden=!matrixMode;pairsFields.hidden=matrixMode;size.parentElement.hidden=!matrixMode;
  };
  drawMatrix();
  runButton.onclick=event=>run(async()=>{
    let payloadBody;
    if(mode.value==="matrix"){
      const labels=qkLabels.map(label=>String(label||"").trim());
      const matrix=qkValues.map(row=>row.map(value=>Number(value)));
      payloadBody={matrix,labels};
    }else{
      const lines=String(host.querySelector("#qk-pairs").value||"").split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
      const pairs=lines.map(line=>{
        const parts=line.split(/\s*[,;\t]\s*/);
        return {a:parts[0]??"",b:parts[1]??""};
      });
      payloadBody={pairs};
    }
    const stats=await json("/api/kappa",payloadBody);
    const summary=qualityKappaSummary(stats);
    const interpretation=labels?.[stats.interpretation]||QUALITY_KAPPA_LABELS[stats.interpretation]||stats.interpretation||"";
    resultHost.innerHTML='<div class="notice"><strong>'+esc(summary.headline)+'</strong> — '+esc(interpretation)
      +'<p class="muted thin">'+esc(summary.detail)+' · kategori: '+esc((stats.categories||[]).join(", "))+'</p>'
      +(stats.table?.length?'<div class="scroll-table"><table><thead><tr><th>Penilai A</th><th>Penilai B</th><th>Jumlah</th></tr></thead><tbody>'
        +stats.table.map(cell=>'<tr><td>'+esc(cell.a)+'</td><td>'+esc(cell.b)+'</td><td>'+esc(cell.count)+'</td></tr>').join("")+'</tbody></table></div>':"")
      +'</div>';
  },event.currentTarget);
}
