function citationRows(papers,source) {
  return papers.flatMap(paper=>{
    const record=paper.citation_sources?.[source];
    const count=record?.count ?? (paper.source===source ? paper.citation_count : null);
    return Number.isInteger(count)&&count>=0 ? [{paper,count,date:record?.retrieved_at}] : [];
  }).sort((a,b)=>b.count-a.count);
}
function citationMetrics(rows) {
  let h=0,g=0,total=0;
  rows.forEach(({count},i)=>{
    const rank=i+1;
    total+=count;
    if(count>=rank) h=rank;
    if(total>=rank**2) g=rank;
  });
  return {h,g,total,average:rows.length?total/rows.length:0};
}
function renderCitationMetrics() {
  const papers=evidencePapers();
  const sources=[...new Set(papers.flatMap(x=>[...Object.keys(x.citation_sources||{}),
    ...(Number.isInteger(x.citation_count)&&x.source?[x.source]:[])]))];
  root.innerHTML=heading("Metrik sitasi","Ukur cakupan dan dampak publikasi dalam pustaka proyek.")
    +'<div class="review-split"><div class="panel stack"><label for="metrics-source">Sumber sitasi</label><select id="metrics-source">'
    +sources.map(s=>'<option>'+esc(s)+'</option>').join("")+'</select><p class="muted thin">Perhitungan memakai satu indeks agar hitungan dari basis data berbeda tidak digabung.</p></div>'
    +'<section class="panel stack" id="metrics-output"></section></div>';
  const select=$("#metrics-source");
  function draw(){
    const out=$("#metrics-output");
    const rows=citationRows(papers,select.value);
    if(!rows.length){
      out.innerHTML='<p class="muted">Simpan artikel dari Pencarian ilmiah untuk mendapatkan metadata sitasi.</p>'+btn("Cari artikel","go:search");
      return;
    }
    const {h,g,total,average}=citationMetrics(rows);
    const years=new Map();
    for(const paper of papers) if(/^\d{4}$/.test(paper.year)) years.set(paper.year,(years.get(paper.year)||0)+1);
    const max=Math.max(1,...years.values());
    out.innerHTML='<div class="grid review-cards"><p><b>'+total+'</b><br>Sitasi</p><p><b>'+h+'</b><br>h-index</p><p><b>'+g+'</b><br>g-index</p><p><b>'+average.toFixed(2)+'</b><br>Sitasi per artikel</p></div>'
      +'<p class="muted">'+rows.length+' dari '+papers.length+' artikel memiliki hitungan pada '+esc(select.value)+'. Indeks ini berlaku untuk koleksi ini.</p>'
      +'<h2>Publikasi menurut tahun</h2><ol class="milestone">'+[...years].sort().map(([year,n])=>'<li><span>'+year+'</span><progress aria-label="Publikasi '+year+'" value="'+n+'" max="'+max+'"></progress><span>'+n+'</span></li>').join("")+'</ol>'
      +'<div class="scroll-table"><table><thead><tr><th>Judul</th><th>Sitasi</th><th>Metadata diambil</th></tr></thead><tbody>'
      +rows.map(({paper,count,date})=>'<tr><td>'+esc(paper.title)+'</td><td>'+count+'</td><td>'+esc(date?new Date(date).toLocaleDateString("id-ID"):"Belum tercatat")+'</td></tr>').join("")+'</tbody></table></div>'
      +'<div><button class="btn" id="metrics-export">Unduh metrik CSV</button></div>';
    $("#metrics-export").onclick=()=>{
      const quote=x=>'"'+String(x??"").replace(/^[=+@\-\t\r\n]/,"'$&").replaceAll('"','""')+'"';
      const data=[["Sumber","Total sitasi","h-index","g-index","Rata-rata","Artikel dengan data"],[select.value,total,h,g,average,rows.length],[],["Judul","DOI","Sitasi","Diambil"],
        ...rows.map(({paper,count,date})=>[paper.title,paper.doi,count,date])];
      reviewDownload("litreva-metrik-sitasi.csv","\uFEFF"+data.map(r=>r.map(quote).join(",")).join("\r\n"),"text/csv;charset=utf-8");
    };
  }
  select.onchange=draw;draw();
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

function duplicateReview() {
  const groups=new Map();
  for(const paper of p.papers.filter(x=>x.role!=="example")){
    const key=paper.title.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    if(key.length<12)continue;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(paper);
  }
  const candidates=[...groups.values()].filter(group=>group.length>1);
  const marked=p.methods.duplicateRecords||{};
  modal("Periksa kandidat duplikat",'<p>Bandingkan judul, DOI, tahun, dan penulis. Centang rekaman yang ingin dilewati selama analisis. Pilihan dapat dikembalikan.</p>'
    +(candidates.map((group,index)=>'<form class="panel stack" data-duplicate-group="'+index+'"><strong>'+esc(group[0].title)+'</strong>'
      +group.map(x=>'<label class="checkline"><input type="checkbox" name="duplicate" value="'+esc(x.id)+'" '+(Object.hasOwn(marked,x.id)?"checked":"")+'> '
        +esc([x.year,x.doi||"tanpa DOI",x.authors].filter(Boolean).join(" · "))+'</label>').join("")
      +'<div><button class="btn">Simpan keputusan</button></div></form>').join("")||'<p class="muted">Belum ada kandidat dengan judul yang sama.</p>'));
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
  root.innerHTML=heading("Tanya artikel","Ajukan satu pertanyaan ke beberapa artikel dan periksa bagian teks yang mendukung jawaban.")
    +'<form id="ask-papers" class="panel stack"><label>Pertanyaan<textarea name="question" maxlength="600" required></textarea></label>'
    +'<fieldset><legend>Artikel sumber · pilih hingga 5</legend><div class="long">'+papers.map(x=>'<label class="checkline"><input type="checkbox" name="paper" value="'+esc(x.id)+'"> '+esc(x.title)+'</label>').join("")+'</div></fieldset>'
    +(catalog.ai?'<label class="checkline"><input type="checkbox" name="consent"> Izinkan pengiriman kutipan ke '+esc(catalog.provider)+' untuk menyusun jawaban</label>':'<p class="muted">Mode lokal mencari kutipan yang relevan. Sambungkan model untuk menyusun jawaban berbasis kutipan.</p>')
    +'<div><button class="primary" '+(papers.length?"":"disabled")+'>Cari jawaban</button></div></form><div id="ask-output" aria-live="polite"></div>';
  const form=$("#ask-papers"),out=$("#ask-output");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const data=new FormData(form), ids=data.getAll("paper");
      if(!ids.length||ids.length>5) throw Error("Pilih 1–5 artikel.");
      if(form.elements.consent) form.elements.consent.checked=false;
      const response=await json("/api/ask-papers",payload({question:data.get("question"),paper_ids:ids,consent:data.get("consent")==="on"}));
      out.innerHTML=response.evidence.map(x=>'<section class="panel stack"><h2>'+esc(x.title)+'</h2>'
        +(x.status==="found"?'<p>'+esc(x.value)+'</p><blockquote>'+esc(x.quote)+'</blockquote>'
          +(x.page?pdfLink(papers.find(y=>y.id===x.paper_id),x.page):'<p class="muted">Kutipan dari abstrak</p>')
          :'<p class="muted">Bukti yang dapat ditampilkan belum ditemukan.</p>')+'</section>').join("")||'<p>Artikel terpilih tidak tersedia.</p>';
    },event.submitter);
  };
}
