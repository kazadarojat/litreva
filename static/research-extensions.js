function semanticSearchForm(){
  if(!catalog.embedding)throw Error("Atur model embedding melalui Home → Penyedia AI.");
  modal("Pencarian semantik pustaka",'<div class="stack"><p>Indeks memakai judul dan abstrak dari pustaka proyek ini. Hasil diurutkan menurut kedekatan makna dengan kueri.</p>'
    +'<p id="semantic-index-status" role="status">Memeriksa indeks…</p>'
    +'<form id="semantic-form" class="stack"><label class="checkline"><input name="consent" type="checkbox" required> Izinkan pengiriman judul, abstrak, atau kueri ke '+esc(catalog.provider)+'</label>'
    +'<div class="actions"><button name="mode" value="index" type="submit" class="btn">Indeks pustaka</button><button id="semantic-stop" type="button" class="btn" hidden>Jeda setelah batch ini</button></div>'
    +'<label>Pertanyaan atau konsep<input name="query" maxlength="800"></label>'
    +'<div><button name="mode" value="query" type="submit" class="primary">Cari berdasarkan makna</button></div></form>'
    +'<div id="semantic-results" class="stack"></div></div>');
  const status=$("#semantic-index-status"),form=$("#semantic-form"),stop=$("#semantic-stop");
  const projectId=p.id;
  let paused=false;
  const display=summary=>{status.textContent=summary.indexed+" / "+summary.total+" artikel terindeks.";};
  json("/api/semantic/status",payload()).then(display).catch(error=>{status.textContent=error.message;});
  stop.onclick=()=>{paused=true;stop.disabled=true;};
  form.onsubmit=event=>{
    event.preventDefault();
    const mode=event.submitter.value;
    run(async()=>{
      if(p.id!==projectId)throw Error("Proyek berubah. Buka kembali pencarian semantik.");
      if(mode==="index"){
        paused=false;stop.hidden=false;stop.disabled=false;
        try{
          let summary,previous=-1;
          do{
            summary=await json("/api/semantic/index",payload({consent:true}));
            display(summary);
            if(summary.indexed===previous)break;
            previous=summary.indexed;
          }while(!paused&&summary.indexed<summary.total&&dialog.open);
        }finally{stop.hidden=true;}
      }else{
        const result=await json("/api/semantic/query",payload({query:form.elements.query.value,consent:true}));
        display(result);
        $("#semantic-results").innerHTML=result.items.map(item=>'<article class="paperrow"><div class="grow"><strong>'
          +esc(item.title)+'</strong><p>'+esc(item.abstract)+'</p><small>Kedekatan kosinus '+item.score.toFixed(3)+'</small></div>'
          +btn("Buka referensi","paper:"+p.papers.findIndex(paper=>paper.id===item.paper_id),"mini")+'</article>').join("");
      }
    },event.submitter);
  };
}

function visualRecord(cell){
  const data=p.methods.visualEvidence?.[cell?.visual_id];
  return data?.approved===true?data:null;
}

function visualProof(cell){
  const data=visualRecord(cell);
  if(!data||typeof data.image!=="string"||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.image))return "";
  return '<figure class="review-visual"><img alt="Cuplikan bukti visual yang diperiksa reviewer" src="data:image/jpeg;base64,'
    +data.image+'"><figcaption>Transkripsi visual disahkan reviewer · Halaman PDF '+esc(data.page)+'</figcaption></figure>';
}

function readVisualFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(",")[1]);
    reader.onerror=()=>reject(Error("Gambar tidak terbaca."));
    reader.readAsDataURL(file);
  });
}

function visualExtractionForm(paperIndex,columnIndex){
  const paper=p.papers[Number(paperIndex)],column=p.columns[Number(columnIndex)];
  if(!paper?.pages?.length||!column)throw Error("Pilih sel dari artikel berteks lengkap.");
  modal("Ekstraksi gambar atau formula",'<form class="stack" id="visual-extraction"><p>Unggah cuplikan gambar dari halaman PDF yang dirujuk. Periksa simbol, satuan, dan angka sebelum menyimpan.</p>'
    +'<label>Cuplikan PNG atau JPEG<input type="file" name="image" accept="image/png,image/jpeg" required></label>'
    +'<div id="visual-preview" class="review-visual"></div>'
    +'<label>Nomor halaman PDF<input type="number" min="1" max="'+paper.pages.length+'" name="page" required></label>'
    +'<div>'+pdfLink(paper)+'</div>'
    +'<label>Pertanyaan ekstraksi<input name="question" maxlength="1500" value="'+esc(p.methods.matrixColumns?.[column]?.question||column)+'"></label>'
    +(catalog.vision?'<label class="checkline"><input type="checkbox" name="consent"> Izinkan pengiriman cuplikan dan pertanyaan ke '+esc(catalog.provider)+'</label>'
      +'<div><button type="submit" value="propose" class="btn" formnovalidate>Usulkan pembacaan AI</button></div>':'<p class="muted">Isi transkripsi sendiri atau hubungkan model vision melalui Pengaturan AI.</p>')
    +'<label>Nilai untuk matriks<textarea name="value" maxlength="1200" required></textarea></label>'
    +'<label>Transkripsi visual (teks atau LaTeX)<textarea name="transcript" maxlength="2600" required></textarea></label>'
    +'<label class="checkline"><input type="checkbox" name="verified" required> Saya sudah mencocokkan hasil dengan cuplikan dan halaman PDF.</label>'
    +'<div><button type="submit" value="accept" class="primary">Sahkan dan simpan ke matriks</button></div></form>');
  const form=$("#visual-extraction"),preview=$("#visual-preview");
  form.elements.image.onchange=async()=>{
    preview.replaceChildren();
    form.elements.verified.checked=false;
    const file=form.elements.image.files[0];
    if(!file||file.size>5_000_000||!["image/jpeg","image/png"].includes(file.type))return;
    const url=URL.createObjectURL(file);
    const image=new Image();
    image.alt="Cuplikan visual yang akan ditinjau";
    image.onload=image.onerror=()=>URL.revokeObjectURL(url);
    image.src=url;
    preview.append(image);
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const data=new FormData(form),mode=event.submitter.value;
    run(async()=>{
      const file=data.get("image"),page=Number(data.get("page"));
      if(!file?.size||file.size>5_000_000||!Number.isInteger(page)||page<1||page>paper.pages.length)
        throw Error("Pilih cuplikan maksimal 5 MB dan nomor halaman yang valid.");
      if(mode==="propose"&&data.get("consent")!=="on")throw Error("Setujui pengiriman cuplikan ke model vision.");
      const body={paper_id:paper.id,column,page,file:await readVisualFile(file)};
      if(mode==="propose"){
        form.elements.consent.checked=false;
        const response=await json("/api/visual-proposal",payload({...body,consent:true,question:data.get("question")}));
        form.elements.value.value=response.value;
        form.elements.transcript.value=response.transcript;
        form.elements.verified.checked=false;
        notify(response.transcript?"Periksa transkripsi sebelum menyimpan.":"Bagian visual belum terbaca.");
      }else{
        p=await json("/api/visual-accept",payload({...body,verified:data.get("verified")==="on",
          value:data.get("value"),transcript:data.get("transcript")}));
        dialog.close();
        renderEvidenceMatrix();
        notify("Bukti visual disahkan dan disimpan.");
      }
    },event.submitter);
  };
}

function clipArticleForm(params){
  const article={
    title:(params.get("title")||"").slice(0,400),
    doi:(params.get("doi")||"").slice(0,220).toLowerCase(),
    authors:(params.get("authors")||"").slice(0,500),
    year:(params.get("year")||"").slice(0,4),
    url:""
  };
  try{
    const url=new URL(params.get("url")||"");
    if(["https:","http:"].includes(url.protocol)&&!url.username&&!url.password)article.url=url.href.slice(0,2000);
  }catch{}
  modal("Klip artikel dari browser",'<form id="clip-article" class="stack"><p>Periksa metadata sebelum menyimpannya ke pustaka. Impor PDF untuk menambahkan bukti teks lengkap.</p>'
    +'<label>Judul<input name="title" value="'+esc(article.title)+'" maxlength="400" required></label>'
    +'<label>Penulis<input name="authors" value="'+esc(article.authors)+'" maxlength="500"></label>'
    +'<div class="grid"><label>DOI<input name="doi" value="'+esc(article.doi)+'" maxlength="220"></label><label>Tahun<input name="year" value="'+esc(article.year)+'" maxlength="4"></label></div>'
    +(article.url?'<p class="muted">'+esc(article.url)+'</p>':"")
    +'<label>Simpan ke proyek<select name="project"><option value="">Buat proyek baru</option>'
    +catalog.projects.filter(project=>!teamState.enabled||project.access_role==="owner").map(project=>
      '<option value="'+esc(project.id)+'" '+(p?.id===project.id?"selected":"")+'>'+esc(project.name)+'</option>').join("")
    +'</select></label><div><button class="primary" type="submit">Simpan referensi</button></div></form>');
  const form=$("#clip-article");
  form.onsubmit=event=>{
    event.preventDefault();
    const values=new FormData(form);
    run(async()=>{
      const title=values.get("title").trim(),doi=values.get("doi").trim().toLowerCase(),year=values.get("year").trim();
      if(!title||(doi&&!/^10\.\d{4,9}\/[^\s<>"']+$/i.test(doi))||(year&&!/^\d{4}$/.test(year)))
        throw Error("Isi judul, DOI yang valid, dan tahun dengan empat digit.");
      const picked=values.get("project");
      const project=picked?await json("/api/project/"+picked):await json("/api/new",{name:title.slice(0,160)});
      if(!picked&&!catalog.projects.some(item=>item.id===project.id))catalog.projects.unshift({...project,count:0});
      if(!picked)form.elements.project.append(new Option(project.name,project.id,true,true));
      p=await json("/api/import",{id:project.id,rev:project.rev,papers:[{id:crypto.randomUUID(),title,doi,year,
        authors:values.get("authors").trim(),source:"Klip browser",url:article.url,pages:[],abstract:"",role:"evidence"}]});
      localStorage.setItem("litrevaProject",p.id);
      dialog.close();showRoute("library");notify("Referensi disimpan ke pustaka.");
    },event.submitter);
  };
}
