function citationRows(papers,source) {
  return papers.flatMap(paper=>{
    const record=paper.citation_sources?.[source];
    const count=record?.count ?? (paper.source===source ? paper.citation_count : null);
    return Number.isInteger(count)&&count>=0 ? [{paper,count,source,date:record?.retrieved_at}] : [];
  }).sort((a,b)=>b.count-a.count);
}
function citationMetrics(rows, referenceYear=new Date().getFullYear()) {
  let h=0,g=0,total=0;
  let awcr=0,dated=0,firstYear=null,lastYear=null;
  let authorships=0,fractionalPapers=0,fractionalCitations=0;
  const normalized=[],rates=[];
  const annual={1:0,2:0,5:0,10:0,20:0};
  rows.forEach(({count},i)=>{
    const rank=i+1;
    total+=count;
    if(count>=rank) h=rank;
    if(total>=rank**2) g=rank;
  });
  for(const {paper,count,source} of rows){
    const explicit=paper.citation_sources?.[source]?.author_count;
    const authorCount=explicit??(paper.source===source&&Array.isArray(paper.author_names)?paper.author_names.length:0);
    if(Number.isInteger(authorCount)&&authorCount>0){
      authorships+=authorCount;
      fractionalPapers+=1/authorCount;
      fractionalCitations+=count/authorCount;
      normalized.push(count/authorCount);
    }
    const year=Number(paper.year);
    if(!/^\d{4}$/.test(paper.year)||year<1000||year>referenceYear)continue;
    dated++;
    firstYear=Math.min(firstYear??year,year);
    lastYear=Math.max(lastYear??year,year);
    const rate=count/(referenceYear-year+1);
    rates.push(Math.round(rate));
    awcr+=rate;
    for(const limit of Object.keys(annual))if(rate>=Number(limit))annual[limit]++;
  }
  const index=values=>values.sort((a,b)=>b-a).filter((value,i)=>value>=i+1).length;
  const completeAuthors=rows.length>0&&normalized.length===rows.length;
  const citationYears=firstYear===null?null:referenceYear-firstYear+1;
  const hIndividual=completeAuthors?index(normalized):null;
  return {h,g,total,average:rows.length?total/rows.length:0,awcr,aw:Math.sqrt(awcr),dated,annual,
    firstYear,lastYear,citationYears,citesPerYear:citationYears===null?null:total/citationYears,
    hAverage:dated?index(rates):null,hIndividual,
    hIndividualAnnual:completeAuthors&&dated===rows.length?hIndividual/citationYears:null,
    authorCoverage:normalized.length,authorsPerPaper:completeAuthors?authorships/rows.length:null,
    fractionalPapers:completeAuthors?fractionalPapers:null,fractionalCitations:completeAuthors?fractionalCitations:null};
}
function renderCitationMetrics() {
  const papers=evidencePapers();
  const sources=[...new Set(papers.flatMap(x=>[...Object.keys(x.citation_sources||{}),
    ...(Number.isInteger(x.citation_count)&&x.source?[x.source]:[])]))];
  root.innerHTML=heading("Metrik sitasi","Ukur cakupan dan dampak publikasi dalam pustaka proyek.")
    +'<div class="review-split"><div class="panel stack"><label for="metrics-source">Sumber sitasi</label><select id="metrics-source">'
    +sources.map(s=>'<option>'+esc(s)+'</option>').join("")+'</select><label for="metrics-query">Saring judul, penulis, jurnal, atau DOI</label><input id="metrics-query" type="search"><label for="metrics-from">Tahun terbit mulai</label><input id="metrics-from" type="number" min="1000" max="9999"><label for="metrics-to">Tahun terbit sampai</label><input id="metrics-to" type="number" min="1000" max="9999"><p class="muted thin">Perhitungan memakai satu indeks agar hitungan dari basis data berbeda tidak digabung.</p></div>'
    +'<section class="panel stack" id="metrics-output"></section></div>';
  const select=$("#metrics-source");
  function draw(){
    const out=$("#metrics-output");
    const query=$("#metrics-query").value.trim().toLowerCase();
    const from=Number($("#metrics-from").value), to=Number($("#metrics-to").value);
    const selected=papers.filter(paper=>[paper.title,paper.authors,paper.venue,paper.journal,paper.doi].join(" ").toLowerCase().includes(query)
      && ((!from&&!to)||(/^\d{4}$/.test(paper.year)&&(!from||Number(paper.year)>=from)&&(!to||Number(paper.year)<=to))));
    const rows=citationRows(selected,select.value);
    if(!rows.length){
      out.innerHTML='<p class="muted">Simpan artikel dari Litreva Search untuk mendapatkan metadata sitasi.</p>'+btn("Cari artikel","go:search");
      return;
    }
    const {h,g,total,average,awcr,aw,dated,annual}=citationMetrics(rows);
    const years=new Map();
    for(const {paper} of rows) if(/^\d{4}$/.test(paper.year)) years.set(paper.year,(years.get(paper.year)||0)+1);
    const max=Math.max(1,...years.values());
    out.innerHTML='<div class="grid review-cards"><p><b>'+total+'</b><br>Sitasi</p><p><b>'+h+'</b><br>h-index</p><p><b>'+g+'</b><br>g-index</p><p><b>'+average.toFixed(2)+'</b><br>Sitasi per artikel</p></div>'
      +'<p class="muted">'+rows.length+' dari '+selected.length+' artikel dalam filter memiliki hitungan pada '+esc(select.value)+'.</p>'
      +'<h2>Metrik menurut usia publikasi</h2>'+(dated?'<p>AWCR '+awcr.toFixed(2)+' · AW-index '+aw.toFixed(2)+' · '+dated+' artikel bertahun valid</p>'
      +'<p>Jumlah artikel menurut ambang sitasi per tahun · '+Object.entries(annual).map(([limit,n])=>'≥ '+limit+' ('+n+')').join(' · ')+'</p>':'<p>Tahun terbit belum tersedia.</p>')
      +'<h2>Publikasi menurut tahun</h2><ol class="milestone">'+[...years].sort().map(([year,n])=>'<li><span>'+year+'</span><progress aria-label="Publikasi '+year+'" value="'+n+'" max="'+max+'"></progress><span>'+n+'</span></li>').join("")+'</ol>'
      +'<div class="scroll-table"><table><thead><tr><th>Judul</th><th>Sitasi</th><th>Metadata diambil</th></tr></thead><tbody>'
      +rows.map(({paper,count,date})=>'<tr><td>'+esc(paper.title)+'</td><td>'+count+'</td><td>'+esc(date?new Date(date).toLocaleDateString("id-ID"):"Belum tercatat")+'</td></tr>').join("")+'</tbody></table></div>'
      +'<div><button class="btn" id="metrics-export">Unduh metrik CSV</button></div>';
    $("#metrics-export").onclick=()=>{
      const quote=x=>'"'+String(x??"").replace(/^[=+@\-\t\r\n]/,"'$&").replaceAll('"','""')+'"';
      const data=[["Sumber","Total sitasi","h-index","g-index","Rata-rata","Artikel dengan data","AWCR","AW-index","Artikel bertahun valid",...Object.keys(annual).map(limit=>"ACC ≥ "+limit)],[select.value,total,h,g,average,rows.length,dated?awcr:"",dated?aw:"",dated,...Object.values(annual)],[],["Judul","DOI","Sitasi","Diambil"],
        ...rows.map(({paper,count,date})=>[paper.title,paper.doi,count,date])];
      reviewDownload("litreva-metrik-sitasi.csv","\uFEFF"+data.map(r=>r.map(quote).join(",")).join("\r\n"),"text/csv;charset=utf-8");
    };
  }
  select.onchange=draw;
  for(const id of ["metrics-query","metrics-from","metrics-to"])$("#"+id).oninput=draw;
  draw();
}

function renderCitationExplore() {
  root.innerHTML=heading("Jelajah sitasi","Telusuri referensi, artikel pengutip, dan karya serupa dari satu artikel awal.")
    +'<div class="review-split"><form id="citation-explore" class="panel stack"><label>Artikel awal dari pustaka<select name="seed"><option value="">Masukkan DOI secara manual</option>'
    +p.papers.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.title)+'</option>').join("")+'</select></label>'
    +'<label>DOI artikel awal<input name="doi" placeholder="10.…"></label><label>Hubungan<select name="relation"><option value="references">Referensi yang dikutip</option>'
    +'<option value="citing">Artikel yang mengutip</option><option value="related">Karya serupa</option></select></label><div><button class="primary">Telusuri OpenAlex</button></div></form>'
    +'<section class="panel stack" id="explore-results"><p class="muted">Pilih artikel untuk melihat hubungan di OpenAlex.</p></section></div>';
  const form=$("#citation-explore"),out=$("#explore-results");
  let items=[],args,page=0;
  async function fetchPage(next) {
    const result=await json("/api/explore",{...args,page:next});
    if(!next)items=[];
    items.push(...result.items.filter(x=>!items.some(y=>y.id===x.id)));
    page=next;
    draw(result.more);
  }
  function draw(more) {
    out.innerHTML='<h2>'+({references:"Referensi yang dikutip",citing:"Artikel yang mengutip",related:"Karya serupa"})[args.relation]+'</h2>'
      +(items.length?'<ol>'+items.map(x=>'<li class="paperrow"><div class="grow"><b>'+esc(x.title)+'</b><small>'+esc(x.year||"—")+' · OpenAlex</small></div>'
        +'<button class="mini" data-add-cite="'+esc(x.id)+'">'+(p.papers.some(y=>y.id===x.id)?"Tersimpan":"Simpan")+'</button></li>').join("")+'</ol>'
        :'<p class="muted">OpenAlex tidak mengembalikan hasil untuk hubungan ini.</p>')
      +(more&&page<20?'<div><button class="btn" id="more-citations">Muat berikutnya</button></div>':"");
    out.querySelectorAll("[data-add-cite]").forEach(b=>b.onclick=()=>run(async()=>{
      p=await json("/api/import",payload({papers:items.filter(x=>x.id===b.dataset.addCite)}));
      draw(more);notify("Artikel disimpan.");
    },b));
    if(more&&page<20) $("#more-citations").onclick=e=>run(()=>fetchPage(page+1),e.currentTarget);
  }
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const data=new FormData(form), seed=p.papers.find(x=>x.id===data.get("seed"));
      const doi=data.get("doi").trim(), alex_id=!doi&&/^https:\/\/openalex\.org\/W\d+$/.test(seed?.url||"")?seed.url:null;
      const next={doi:doi||seed?.doi,alex_id,relation:data.get("relation")};
      const previous=args;
      args=next;
      try{await fetchPage(0);}catch(e){args=previous;throw e;}
    },event.submitter);
  };
}

function duplicateCandidates(papers){
  const groups=new Map();
  const dois=new Map();
  const tokens=[];
  const postings=new Map();
  const parents=papers.map((_,i)=>i);
  const identifiers=papers.map(paper=>String(paper.doi||"").trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,""));
  const find=index=>{while(parents[index]!==index){parents[index]=parents[parents[index]];index=parents[index];}return index;};
  function merge(left,right){
    left=find(left);
    right=find(right);
    if(left===right||identifiers[left]&&identifiers[right]&&identifiers[left]!==identifiers[right])return;
    parents[left]=right;
    identifiers[right]||=identifiers[left];
  }
  for(const [i,paper] of papers.entries()){
    const doi=identifiers[i];
    if(doi){
      if(dois.has(doi))merge(i,dois.get(doi));
      else dois.set(doi,i);
    }
    const key=paper.title.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    if(key.length<12)continue;
    if(groups.has(key))merge(i,groups.get(key));
    else groups.set(key,i);
    const words=new Set(key.split(" ").filter(word=>word.length>2));
    tokens[i]=words;
    const possible=new Set();
    for(const word of words){
      const prior=postings.get(word)||[];
      if(prior.length<200)for(const j of prior)possible.add(j);
      prior.push(i);
      postings.set(word,prior);
    }
    for(const j of possible){
      const other=papers[j];
      if(paper.doi&&other.doi&&paper.doi.toLowerCase()!==other.doi.toLowerCase())continue;
      if(paper.year&&other.year&&Math.abs(Number(paper.year)-Number(other.year))>1)continue;
      const common=[...words].filter(word=>tokens[j].has(word)).length;
      if(common>=4&&common/(words.size+tokens[j].size-common)>=.78)merge(i,j);
    }
  }
  const buckets=new Map();
  for(const [index,paper] of papers.entries()){
    const root=find(index);
    if(!buckets.has(root))buckets.set(root,[]);
    buckets.get(root).push(paper);
  }
  return [...buckets.values()].filter(group=>group.length>1);
}
function duplicateReview() {
  const candidates=duplicateCandidates(p.papers.filter(x=>x.role!=="example"));
  const marked=p.methods.duplicateRecords||{};
  modal("Periksa kandidat duplikat",'<p>Bandingkan judul, DOI, tahun, dan penulis. Centang rekaman yang ingin dilewati selama analisis. Pilihan dapat dikembalikan.</p>'
    +(candidates.map((group,index)=>'<form class="panel stack" data-duplicate-group="'+index+'"><strong>'+esc(group[0].title)+'</strong>'
      +group.map(x=>'<label class="checkline"><input type="checkbox" name="duplicate" value="'+esc(x.id)+'" '+(Object.hasOwn(marked,x.id)?"checked":"")+'> '
        +'<span><strong>'+esc(x.title)+'</strong><br>'+esc([x.year,x.doi||"tanpa DOI",x.authors].filter(Boolean).join(" · "))+'</span></label>').join("")
      +'<div><button class="btn">Simpan keputusan</button></div></form>').join("")||'<p class="muted">Belum ada kandidat duplikat.</p>'));
  $("#dialogbody").querySelectorAll("[data-duplicate-group]").forEach(form=>form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const group=candidates[Number(form.dataset.duplicateGroup)],selected=new Set(new FormData(form).getAll("duplicate"));
      if(selected.size===group.length)throw Error("Sisakan minimal satu rekaman utama.");
      p.methods.duplicateRecords??={};
      for(const record of group){
        if(selected.has(record.id))p.methods.duplicateRecords[record.id]=true;
        else delete p.methods.duplicateRecords[record.id];
      }
      await save();
      notify("Keputusan duplikat disimpan.");
    },event.submitter);
  });
}

function renderProjectLibrary() {
  const saved=p.methods.smartCollections||[];
  const writable=!teamState.enabled||p.access_role==="owner";
  root.innerHTML=heading("Pustaka","Referensi dan contoh penulisan untuk proyek ini.",btn("Impor referensi","import","primary"))
    +'<div class="panel stack"><div class="actions">'+btn("Koleksi","collections")+btn("Periksa duplikat","duplicates")
    +(writable?btn("Impor Zotero atau Mendeley","library-connector"):"")
    +(writable?'<button type="button" class="btn" id="lib-integrity-run">Periksa integritas</button>':"")
    +btn("Ekspor RIS","export:ris")+btn("Ekspor BibTeX","export:bibtex")+btn("Ekspor CSL-JSON","export:csl")+'</div>'
    +'<div class="grid"><label>Cari di pustaka<input id="filter" aria-label="Saring pustaka" placeholder="Judul, penulis, DOI, atau tag"></label>'
    +'<label>Koleksi<select id="libcollection"><option value="">Semua koleksi</option>'
    +Object.keys(p.methods.collections||{}).map(k=>'<option>'+esc(k)+'</option>').join("")+'</select></label>'
    +'<label>Cakupan pencarian<select id="libscope"><option value="">Metadata dan tag</option><option value="notes">Metadata, abstrak, dan catatan</option><option value="full">Sertakan teks PDF</option></select></label>'
    +'<label>Filter tersimpan<select id="libsaved"><option value="">Pilih filter</option>'
    +saved.map((item,i)=>'<option value="'+i+'">'+esc(item.name)+'</option>').join("")+'</select></label>'
    +'<label>Integritas<select id="libintegrity"><option value="">Semua status</option><option value="flagged">Ditandai</option><option value="serious">Retraksi / penarikan / EoC</option><option value="unchecked">Belum diperiksa</option><option value="clear">Aman</option><option value="error">Gagal diperiksa</option></select></label>'
    +'<label class="checkline"><input type="checkbox" id="libmanual"> Hanya perlu unggah PDF manual (<span id="libmanualcount">0</span>)</label></div>'
    +(writable?'<form id="save-library-filter" class="actions"><label>Nama filter<input name="name" maxlength="80" required></label><button class="btn">Simpan filter</button><button class="btn" type="button" id="remove-library-filter" disabled>Hapus filter tersimpan</button></form>':"")
    +'<p role="status" id="library-results"></p><div id="papers"></div></div>';
  const query=$("#filter"),collection=$("#libcollection"),stored=$("#libsaved"),scope=$("#libscope"),manual=$("#libmanual"),integrityFilter=$("#libintegrity");
  const integrityStatus=paper=>typeof paperIntegrityStatus==="function"?paperIntegrityStatus(paper):"unchecked";
  const integrityFlagsOf=paper=>typeof paperIntegrityFlags==="function"?paperIntegrityFlags(paper):[];
  function draw(){
    const term=query.value.trim().toLowerCase();
    const manualCount=p.papers.filter(paper=>typeof manualPdfRecord==="function"&&manualPdfRecord(paper)).length;
    $("#libmanualcount").textContent=String(manualCount);
    const flaggedCount=p.papers.filter(paper=>paper.role!=="example"&&integrityFlagsOf(paper).length).length;
    const rows=p.papers.filter(paper=>{
      if(manual.checked&&!(typeof manualPdfRecord==="function"&&manualPdfRecord(paper)))return false;
      if(collection.value&&!p.methods.collections?.[collection.value]?.includes(paper.id))return false;
      const status=integrityStatus(paper),flags=integrityFlagsOf(paper);
      const wanted=integrityFilter.value;
      if(wanted){
        if(paper.role==="example")return false;
        if(wanted==="flagged"&&status!=="flagged")return false;
        if(wanted==="serious"&&!flags.some(flag=>typeof QUALITY_SERIOUS!=="undefined"&&QUALITY_SERIOUS.includes(flag.kind)))return false;
        if(wanted==="unchecked"&&status!=="unchecked")return false;
        if(["clear","error"].includes(wanted)&&status!==wanted)return false;
      }
      const metadata=[paper.title,paper.authors,paper.doi,paper.year,paper.journal,paper.venue,...(paper.tags||[])];
      if(scope.value)metadata.push(paper.abstract,paper.notes);
      return metadata.join(" ").toLowerCase().includes(term)
        || (scope.value==="full"&&paper.pages?.some(page=>String(page||"").toLowerCase().includes(term)));
    });
    $("#library-results").textContent=rows.length+" referensi"+(flaggedCount?" · "+flaggedCount+" ditandai integritas":"");
    $("#papers").innerHTML=rows.map(paper=>'<article class="library-reference">'+paperRow(paper)
      +'<p class="muted thin">'+esc(paper.doi?"DOI · "+paper.doi:"DOI belum tersedia")+' · '+(paper.abstract?"Abstrak tersedia":"Abstrak belum tersedia")+'</p>'
      +(typeof qualityIntegrityBadge==="function"?qualityIntegrityBadge(paper):"")
      +(writable&&(!paper.doi||!paper.abstract)?btn("Lengkapi DOI dan abstrak","library-metadata:"+p.papers.indexOf(paper)):"")
      +(writable&&paper.role!=="example"?' <button type="button" class="mini" data-integrity-paper="'+esc(paper.id)+'">Periksa integritas</button>':"")
      +'<details><summary>Abstrak</summary><p class="library-abstract">'+esc(paper.abstract?.trim()||"Abstrak belum tersedia.")+'</p></details>'
      +manualPdfControl(paper)+libraryPdfActions(paper)+'</article>').join("")||'<div class="empty">Belum ada referensi yang cocok.</div>';
  }
  function update(){
    stored.value="";
    if(writable)$("#remove-library-filter").disabled=true;
    draw();
  }
  query.oninput=collection.onchange=scope.onchange=manual.onchange=integrityFilter.onchange=update;
  const checkIntegrity=(values,label)=>run(async()=>{
    if(pending)await save();
    p=await json("/api/integrity-check",payload(values));
    renderProjectLibrary();
    const flagged=Object.values(p.methods.integrity?.records||{}).filter(row=>row?.flags?.length).length;
    notify(label+" selesai · "+flagged+" rekaman ditandai.");
  });
  if(writable&&$("#lib-integrity-run"))$("#lib-integrity-run").onclick=event=>checkIntegrity({},"Pemeriksaan integritas");
  $("#papers").onclick=event=>{
    const button=event.target.closest("[data-integrity-paper]");
    if(button)checkIntegrity({paper_id:button.dataset.integrityPaper,force:true},"Pemeriksaan integritas referensi");
  };
  stored.onchange=()=>{
    const item=stored.value===""?null:saved[Number(stored.value)];
    if(writable){
      $("#remove-library-filter").disabled=!item;
      $("#save-library-filter").elements.name.value=item?.name||"";
    }
    query.value=item?.query||"";
    scope.value=item?.scope||"";
    collection.value=item?.collection||"";
    if(collection.selectedIndex===-1)collection.value="";
    draw();
  };
  if(writable){
    $("#save-library-filter").onsubmit=event=>{
      event.preventDefault();
      run(async()=>{
        const name=event.currentTarget.elements.name.value.trim();
        if(!name||!query.value.trim()&&!collection.value)throw Error("Isi nama dan pilih setidaknya satu kriteria.");
        const next=saved.filter(item=>item.name.toLowerCase()!==name.toLowerCase());
        if(next.length>=40)throw Error("Simpan hingga 40 filter per proyek.");
        const previous=p.methods.smartCollections;
        p.methods.smartCollections=[...next,{name,query:query.value.trim().slice(0,400),collection:collection.value,scope:scope.value}];
        try{await save();}catch(error){p.methods.smartCollections=previous;throw error;}
        renderProjectLibrary();
        $("#libsaved").value=String(next.length);
        $("#libsaved").onchange();
        notify("Filter pustaka disimpan.");
      },event.submitter);
    };
    $("#remove-library-filter").onclick=event=>run(async()=>{
      const index=stored.value;
      if(index==="")return;
      p.methods.smartCollections=saved.filter((_,i)=>i!==Number(index));
      try{await save();}catch(error){p.methods.smartCollections=saved;throw error;}
      renderProjectLibrary();
      notify("Filter pustaka dihapus.");
    },event.currentTarget);
  }
  draw();
}

function libraryConnectorForm(){
  modal("Impor pustaka dari akun",'<form class="stack" id="library-connector"><p>Pilih sumber dan tinjau metadata sebelum menyimpan ke proyek. Lampiran PDF dapat diimpor terpisah.</p>'
    +'<label>Sumber<select name="provider"><option>Zotero</option><option>Mendeley</option></select></label>'
    +'<label id="connector-user">ID pengguna Zotero<input name="user_id" inputmode="numeric" required></label>'
    +'<label><span id="connector-token-label">Kunci baca Zotero</span><input name="token" type="password" autocomplete="off" required></label>'
    +'<div><button class="primary">Tinjau referensi</button></div></form><div id="connector-results" class="stack"></div>');
  const form=$("#library-connector"),out=$("#connector-results");
  const fields=form.elements;
  dialog.addEventListener("close",()=>{fields.token.value="";},{once:true});
  fields.provider.onchange=()=>{
    const zotero=fields.provider.value==="Zotero";
    fields.user_id.required=zotero;
    $("#connector-user").hidden=!zotero;
    $("#connector-token-label").textContent=zotero?"Kunci baca Zotero":"Access token OAuth Mendeley";
    fields.token.value="";
    out.replaceChildren();
  };
  async function load(credentials,cursor=""){
    const result=await json("/api/library/preview",payload({...credentials,token:fields.token.value,cursor}));
    out.innerHTML=(result.items.length?'<p>Pilih metadata yang akan diimpor.</p>'+result.items.map((item,i)=>
      '<label class="checkline"><input type="checkbox" data-item="'+i+'" checked> '+esc(item.title)+'</label>').join("")
      +'<div><button id="connector-import" class="primary">Impor pilihan</button></div>':'<p>Tidak ada referensi pada halaman ini.</p>')
      +(result.next?'<div><button id="connector-next" class="btn">Halaman berikutnya</button></div>':"");
    const importer=$("#connector-import");
    if(importer)importer.onclick=()=>run(async()=>{
      const papers=[...out.querySelectorAll("[data-item]:checked")].map(input=>result.items[Number(input.dataset.item)]);
      if(!papers.length)throw Error("Pilih setidaknya satu referensi.");
      p=await json("/api/import",payload({papers}));
      renderProjectLibrary();
      importer.remove();
      notify("Pilihan disimpan ke pustaka.");
    },importer);
    const next=$("#connector-next");
    if(next)next.onclick=()=>run(()=>load(credentials,result.next),next);
  }
  form.onsubmit=event=>{
    event.preventDefault();
    out.replaceChildren();
    run(()=>load({provider:fields.provider.value,user_id:fields.provider.value==="Zotero"?fields.user_id.value.trim():""}),event.submitter);
  };
}

function paperAnnotations(index) {
  const paper=p.papers[index];
  paper.annotations??=[];
  modal("Anotasi PDF",'<div class="stack"><strong>'+esc(paper.title)+'</strong>'+pdfLink(paper)
    +'<form class="stack" id="annotation-form"><label>Halaman PDF<input name="page" type="number" min="1" max="'+paper.pages.length+'" required></label>'
    +'<label>Kutipan persis dari halaman tersebut<textarea name="quote" maxlength="1200" required></textarea></label>'
    +'<label>Catatan<textarea name="note" maxlength="2000" required></textarea></label>'
    +'<div><button class="primary">Simpan anotasi</button></div></form>'
    +(paper.annotations.map(item=>'<section class="panel"><h3>Halaman '+item.page+'</h3><blockquote>'+esc(item.quote)+'</blockquote><p>'+esc(item.note)+'</p>'+pdfLink(paper,item.page)+'</section>').join("")||'<p class="muted">Belum ada anotasi pada artikel ini.</p>')
    +(paper.annotations.length?'<button class="btn" id="annotation-export">Unduh anotasi JSON</button>':"")+'</div>');
  const form=$("#annotation-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const fields=new FormData(form),page=Number(fields.get("page")),quote=fields.get("quote").trim(),note=fields.get("note").trim();
      if(!note||!quote||!paper.pages[page-1]?.includes(quote)) throw Error("Isi catatan dan salin kutipan persis dari halaman yang dipilih.");
      paper.annotations.push({page,quote,note,date:new Date().toISOString()});
      await save();
      paperAnnotations(index);
      notify("Anotasi disimpan.");
    },event.submitter);
  };
  const download=$("#annotation-export");
  if(download) download.onclick=()=>reviewDownload("litreva-anotasi.json",JSON.stringify({title:paper.title,doi:paper.doi,annotations:paper.annotations},null,2),"application/json");
}

function renderAskPapers() {
  const papers=evidencePapers().filter(x=>!x.excluded&&!(p.official_exclusions||[]).includes(x.id));
  const history=p.methods.paperChat||[];
  const chosen=history.at(-1)?.paper_ids||[];
  root.innerHTML=heading("Tanya artikel","Bandingkan artikel, ajukan pertanyaan lanjutan, dan periksa kutipan di setiap jawaban.",
    history.length?btn("Ekspor riwayat tanya artikel","export-paper-chat"):"")
    +'<form id="ask-papers" class="panel stack"><label>Pertanyaan<textarea name="question" maxlength="600" required></textarea></label>'
    +'<fieldset><legend>Artikel sumber · pilih hingga 5</legend><div class="long">'+papers.map(x=>'<label class="checkline"><input type="checkbox" name="paper" value="'+esc(x.id)+'" '+(chosen.includes(x.id)?"checked":"")+'> '+esc(x.title)+'</label>').join("")+'</div></fieldset>'
    +(catalog.ai?'<label class="checkline"><input type="checkbox" name="consent"> Izinkan pengiriman pertanyaan ini, konteks pertanyaan sebelumnya dari kumpulan artikel yang sama, dan kutipan ke '+esc(catalog.provider)+'</label>':'<p class="muted">Mode lokal mencari kutipan yang relevan. Sambungkan model untuk menyusun jawaban lintas artikel.</p>')
    +'<div><button class="primary" '+(papers.length?"":"disabled")+'>Cari jawaban</button></div></form><div id="ask-output" aria-live="polite"></div>';
  const form=$("#ask-papers"),out=$("#ask-output");
  function draw(){
    out.innerHTML=(p.methods.paperChat||[]).map((turn,index)=>'<section class="panel stack"><h2>'+esc(turn.question)+'</h2>'
      +(turn.answers?.length?'<ul>'+turn.answers.map(item=>'<li>'+esc(item.text)+' '
        +item.evidence_ids.map(id=>'<a href="#ask-citation-'+index+'-'+id+'" data-ask-citation="'+index+'-'+id+'">['+id+']</a>').join(" ")+'</li>').join("")+'</ul>':"")
      +turn.evidence.map((item,i)=>'<details '+(!turn.answers?.length?"open":"")+' id="ask-citation-'+index+'-'+(item.id??i+1)+'">'
        +'<summary>'+esc((item.id?"["+item.id+"] ":"")+item.title)+'</summary>'
        +(item.status==="found"?(item.value?'<p>'+esc(item.value)+'</p>':"")+'<blockquote>'+esc(item.quote)+'</blockquote>'
          +(item.page&&papers.some(paper=>paper.id===item.paper_id)?pdfLink(papers.find(paper=>paper.id===item.paper_id),item.page):'<p class="muted">'+esc(item.page?"Halaman "+item.page:"Abstrak")+'</p>')
          :'<p class="muted">Bukti yang dapat ditampilkan belum ditemukan.</p>')+'</details>').join("")
      +(turn.evidence.length?"":'<p class="muted">Teks sumber belum tersedia.</p>')+'</section>').join("");
    out.querySelectorAll("[data-ask-citation]").forEach(link=>link.onclick=event=>{
      event.preventDefault();
      const target=document.getElementById("ask-citation-"+link.dataset.askCitation);
      if(target){target.open=true;target.scrollIntoView({block:"nearest"});target.querySelector("summary").focus();}
    });
  }
  draw();
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const data=new FormData(form), ids=data.getAll("paper");
      if(!ids.length||ids.length>5) throw Error("Pilih 1–5 artikel.");
      if(form.elements.consent) form.elements.consent.checked=false;
      const question=data.get("question").trim();
      const previous=p.methods.paperChat||[];
      const context=previous.filter(turn=>turn.paper_ids.length===ids.length&&turn.paper_ids.every(id=>ids.includes(id)))
        .slice(-4).map(turn=>turn.question);
      const response=await json("/api/ask-papers",payload({question,paper_ids:ids,consent:data.get("consent")==="on",previous_questions:context}));
      p.methods.paperChat=[...previous,{at:new Date().toISOString(),question,paper_ids:ids,...response}].slice(-20);
      try{await save();}catch(error){p.methods.paperChat=previous;throw error;}
      form.elements.question.value="";
      if(!root.querySelector('[data-a="export-paper-chat"]'))root.querySelector(".heading .actions")
        .insertAdjacentHTML("beforeend",btn("Ekspor riwayat tanya artikel","export-paper-chat"));
      draw();
      out.lastElementChild?.scrollIntoView({block:"nearest"});
    },event.submitter);
  };
}

function screeningAiForm(){
  if(!catalog.ai)throw Error("Hubungkan penyedia AI sebelum meminta usulan screening.");
  const papers=evidencePapers();
  if(!papers.length)throw Error("Tambahkan artikel sumber di pustaka terlebih dahulu.");
  const previous=p.methods.screeningAi;
  const suggestedCriteria=p.methods.agentic?.criteria||previous?.criteria||[];
  const descriptions={meets:"Memenuhi",fails:"Tidak memenuhi",unclear:"Bukti belum cukup"};
  modal("Asisten screening per kriteria",'<form id="screening-ai" class="stack"><p>Masukkan satu syarat inklusi per baris. Gunakan usulan ini untuk memandu pemeriksaan reviewer.</p>'
    +'<p>Tahun inklusi · '+esc(publicationYearSummary(p.methods.publicationYears))+'</p>'
    +'<label>Tahap<select name="stage"><option value="abstract">Judul dan abstrak</option><option value="full">Teks lengkap</option></select></label>'
    +'<label>Kriteria inklusi dan eksklusi<textarea name="criteria" rows="5" required>'+esc(suggestedCriteria.join("\n"))+'</textarea></label>'
    +'<p class="muted thin">Kriteria tersimpan pada proyek dan dipakai Agentic. Tulis eksklusi sebagai syarat yang harus dipenuhi.</p>'
    +'<fieldset><legend>Pilih artikel</legend><label class="checkline"><input type="checkbox" id="screen-all"> Pilih semua artikel</label><div class="long">'+papers.map(paper=>'<label class="checkline"><input type="checkbox" name="paper" value="'+esc(paper.id)+'"> '+esc(paper.title)+'</label>').join("")+'</div></fieldset>'
    +'<label class="checkline"><input type="checkbox" name="consent" required> Izinkan pengiriman kriteria dan cuplikan artikel ke '+esc(catalog.provider)+'</label>'
    +'<p id="screen-ai-progress" role="status"></p><div><button class="primary" type="submit">Jalankan screening AI</button></div></form>'
    +'<div class="stack" id="screen-ai-results"></div>');
  const form=$("#screening-ai"),out=$("#screen-ai-results");
  $("#screen-all").onchange=event=>{for(const box of form.querySelectorAll('[name="paper"]'))box.checked=event.target.checked;};
  function draw(run){
    if(!run)return;
    out.innerHTML='<h3>Usulan terakhir</h3><p>'+esc(run.stage==="full"?"Teks lengkap":"Judul dan abstrak")+" · "+run.results.length+' artikel</p>'
      +run.results.map(result=>'<details><summary>'+esc(result.title+(result.appliedBy==="agent_override"?" · Keputusan Override":""))+'</summary>'
        +(result.publicationYear?'<p>'+esc(descriptions[result.publicationYear.verdict])+' · '+esc(result.publicationYear.reason)+'</p>':"")
        +(result.error?'<p class="notice">'+esc(result.error)+'</p>':result.items.map(item=>'<div class="panel"><strong>'+esc(item.criterion)+'</strong>'
          +'<p>'+esc(descriptions[item.verdict])+' · '+esc(item.reason)+'</p>'
          +(item.quote?'<blockquote>'+esc(item.quote)+'</blockquote>':"")
          +(item.page?pdfLink(papers.find(paper=>paper.id===result.paper_id),item.page):"")+'</div>').join(""))+'</details>').join("")
      +'<div><button type="button" class="btn" id="screen-ai-export">Ekspor usulan JSON</button></div>';
    $("#screen-ai-export").onclick=()=>reviewDownload("litreva-screening-ai.json",JSON.stringify(run,null,2),"application/json");
  }
  if(previous)form.elements.stage.value=previous.stage;
  draw(previous);
  form.onsubmit=event=>{
    event.preventDefault();
    const data=new FormData(form);
    run(async()=>{
      const criteria=[...new Set(data.get("criteria").split(/\r?\n/).map(line=>line.trim()).filter(Boolean))];
      const selected=data.getAll("paper"),stage=data.get("stage");
      if(criteria.length<1||criteria.length>12||criteria.some(line=>line.length>240)||!selected.length)
        throw Error("Pilih artikel dan isi 1–12 kriteria hingga 240 karakter per baris.");
      p.methods.agentic??={screening:{}};
      p.methods.agentic.criteria=criteria;
      await save();
      form.elements.consent.checked=false;
      const results=[];
      const size=stage==="abstract"?25:1;
      for(let i=0;i<selected.length;i+=size){
        const ids=selected.slice(i,i+size);
        $("#screen-ai-progress").textContent="Memeriksa "+(i+1)+"–"+(i+ids.length)+" / "+selected.length+" artikel";
        try{
          if(stage==="abstract")results.push(...(await json("/api/screening-ai/batch",payload({criteria,stage,paper_ids:ids,consent:true}))).results);
          else results.push(await json("/api/screening-ai",payload({criteria,stage,paper_id:ids[0],consent:true})));
        }catch(error){results.push(...ids.map(id=>({paper_id:id,title:papers.find(paper=>paper.id===id).title,error:error.message})));}
        p.methods.screeningAi={criteria,stage,results:[...results],at:new Date().toISOString()};
        await save();
      }
      const record={criteria,stage,results,at:new Date().toISOString()};
      const old=p.methods.screeningAi;
      p.methods.screeningAi=record;
      try{await save();}catch(error){p.methods.screeningAi=old;draw(record);throw error;}
      $("#screen-ai-progress").textContent="Usulan tersimpan. Tinjau kutipan sebelum mencatat keputusan.";
      draw(record);
    },event.submitter);
  };
}

function exportResearchReport(){
  const candidates=matrixPapers();
  const screeningRequired=["systematic","scoping","meta"].includes(p.methods.generation?.kind);
  const included=screeningRequired?candidates.filter(paper=>screeningDecision(paper,"full").vote==="include"):candidates;
  const grounded=p.cells.filter(cell=>{
    if(!cell.value||!cell.quote||cell.status!=="found")return false;
    const paper=included.find(item=>item.id===cell.paper_id);
    if(!paper)return false;
    const source=cell.page?paper.pages?.[cell.page-1]:paper.abstract;
    return source?.includes(cell.quote)||paper.table_blocks?.[cell.page]?.some(block=>block.includes(cell.quote));
  });
  if(!grounded.length)throw Error(screeningRequired?"Konfirmasikan inklusi teks lengkap dan isi matriks dengan kutipan terverifikasi."
    :"Isi matriks dengan kutipan terverifikasi sebelum membuat laporan.");
  const searches=p.methods.searches||[];
  const sections=[
    "# Laporan bukti · "+p.name,
    "## Pertanyaan riset\n\n"+(p.question||"Belum diisi."),
    "## Strategi pencarian\n\n"+(searches.length?searches.map(row=>
      "- "+row.source+" · "+row.query+" · "+row.date+" · "+(row.error||row.count+" hasil")).join("\n"):"Riwayat pencarian belum tercatat."),
    "## Cakupan dan status seleksi\n\nLaporan mencakup "+new Set(grounded.map(cell=>cell.paper_id)).size
      +" artikel dengan bukti dalam matriks. "+included.filter(paper=>screeningDecision(paper,"full").vote==="include").length
      +" artikel memiliki keputusan inklusi teks lengkap.",
    ...p.columns.flatMap(column=>{
      const rows=grounded.filter(cell=>cell.column===column);
      if(!rows.length)return [];
      return ["## "+column+"\n\n"+rows.map(cell=>{
        const paper=included.find(item=>item.id===cell.paper_id);
        return "### "+paper.title+"\n\n"+cell.value+"\n\n"
          +cell.quote.split("\n").map(line=>"> "+line).join("\n")
          +"\n\n"+(cell.page?"Halaman "+cell.page:"Abstrak")+(paper.doi?" · DOI "+paper.doi:"");
      }).join("\n\n")];
    })
  ];
  reviewDownload("litreva-laporan-bukti.md",sections.join("\n\n")+"\n","text/markdown;charset=utf-8");
}
