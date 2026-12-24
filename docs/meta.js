function effectText(value,measure) {
  const n=measure.startsWith("log")?Math.exp(value):value;
  return Number.isFinite(n)?Number(n.toPrecision(4)).toString():"Di luar jangkauan";
}
function metaSvg(title, rows, result, kind) {
  const width=900, left=210, right=665;
  const influence=kind==="Pengaruh dan heterogenitas";
  const scatter=kind==="Funnel plot"||influence;
  const ymax=scatter?360:95+rows.length*32;
  const summary=result.summary, measure=result.measure;
  const nullLine=0;
  const values=rows.flatMap(x=>scatter?[x.effect]:[x.lo,x.hi]);
  if(kind==="Funnel plot"){
    const maxSe=Math.max(...rows.map(x=>x.se));
    values.push(summary.effect-1.96*maxSe,summary.effect+1.96*maxSe);
  }
  values.push(nullLine);
  const min=Math.min(...values), max=Math.max(...values);
  const px=x=>left+(x-min)/(max-min||1)*(right-left);
  const scaleY=Math.max(1e-15,...rows.map(r=>r.se));
  const py=y=>59+(y/scaleY)*250;
  const fmt=x=>effectText(x,influence?"generic":measure);
  const text=(x,y,v,attrs="")=>'<text x="'+x+'" y="'+y+'" '+attrs+'>'+esc(v)+'</text>';
  const graph='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+ymax+'" role="img" aria-label="'+esc(title)+'">'
    +'<rect width="'+width+'" height="'+ymax+'" fill="#fff"/><g fill="#20372e" font-family="'+litrevaFontFamily()+'" font-size="14">'
    +text(18,27,title,'font-size="18" font-weight="bold"');
  const line=(x1,y1,x2,y2,stroke="#6c8c82")=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+stroke+'"/>';
  const ticks=Array.from({length:5},(_,i)=>min+(max-min)*i/4);
  const axisY=scatter?309:ymax-36;
  const xAxis=line(left,axisY,right,axisY)+ticks.map(v=>line(px(v),axisY,px(v),axisY+5)+text(px(v),axisY+20,fmt(v),'text-anchor="middle"')).join("");
  if(scatter){
    const funnel=kind==="Funnel plot";
    return graph+xAxis+line(left,59,left,309)+(funnel
      ?line(px(summary.effect),59,px(summary.effect),309)+line(px(summary.effect),59,px(summary.effect-1.96*scaleY),309)+line(px(summary.effect),59,px(summary.effect+1.96*scaleY),309)
      :"")+[0,.5,1].map(t=>text(left-9,py(scaleY*t)+5,Number((scaleY*t).toPrecision(3)),'text-anchor="end"')).join("")
      +text(25,53,funnel?"Standard error":"Δ efek mutlak")
      +rows.map(r=>'<circle cx="'+px(r.effect)+'" cy="'+py(r.se)+'" r="5" fill="#20594b"><title>'+esc(r.label)+'</title></circle>').join("")
      +text((left+right)/2,352,funnel?"Ukuran efek":"Kontribusi terhadap Q",'text-anchor="middle"')+'</g></svg>';
  }
  return graph+xAxis+line(px(0),44,px(0),axisY,"#936844")
    +rows.map((r,i)=>{
      const y=58+i*32;const x=px(r.effect);
      const marker=r.aggregate
        ?'<polygon points="'+px(r.lo)+','+y+' '+x+','+(y-8)+' '+px(r.hi)+','+y+' '+x+','+(y+8)+'" fill="#20594b"/>'
        :'<rect x="'+(x-4)+'" y="'+(y-4)+'" width="8" height="8" fill="#20594b"/>';
      const label=r.label.length>24?r.label.slice(0,23)+"…":r.label;
      return '<g><title>'+esc(r.label)+'</title>'+text(18,y+5,label)+line(px(r.lo),y,px(r.hi),y)+marker
        +text(right+20,y+5,fmt(r.effect)+" ["+fmt(r.lo)+", "+fmt(r.hi)+"]")+'</g>';
    }).join("")+'</g></svg>';
}
function parseStudyRows(value) {
  return value.trim().split(/\r?\n/).filter(x=>x.trim()).map((line,i)=>{
    const [label,effect,se,group,...rest]=line.split(";").map(x=>x.trim());
    if(!label||!effect||!se||rest.length) throw Error("Baris "+(i+1)+" harus berisi Studi; Efek; SE; Subkelompok opsional.");
    return {label,effect:effect.replace(",","."),se:se.replace(",","."),group:group||""};
  });
}
function riskSummarySvg(entries) {
  const domains=new Map();
  for(const item of entries.flatMap(x=>x.items)){
    const counts=domains.get(item.domain)||[0,0,0];
    const index=["reassuring","inconclusive","concern"].indexOf(item.verdict);
    if(index>=0) counts[index]++;
    domains.set(item.domain,counts);
  }
  const height=80+domains.size*30, colors=["#32775f","#ce9d43","#a9464a"];
  const rows=[...domains].map(([domain,counts],i)=>{
    const y=39+i*30,total=counts.reduce((a,b)=>a+b,0);
    let x=290;
    const bars=counts.map((value,j)=>{
      const width=total?420*value/total:0, start=x;x+=width;
      return '<rect x="'+start+'" y="'+y+'" width="'+width+'" height="17" fill="'+colors[j]+'"><title>'+value+'</title></rect>';
    }).join("");
    return '<text x="16" y="'+(y+13)+'">'+esc(domain)+'</text>'+bars+'<text x="726" y="'+(y+13)+'">n='+total+'</text>';
  }).join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 805 '+height+'" role="img" aria-label="Ringkasan penilaian risiko bias"><rect width="805" height="'+height+'" fill="white"/>'
    +'<g fill="#20372e" font-family="'+litrevaFontFamily()+'" font-size="14"><text x="16" y="25" font-weight="bold">Ringkasan penilaian per domain</text>'+rows
    +["Tidak terlihat masalah","Bukti belum cukup","Ada kekhawatiran"].map((label,i)=>'<rect x="'+(16+i*235)+'" y="'+(height-30)+'" width="12" height="12" fill="'+colors[i]+'"/><text x="'+(34+i*235)+'" y="'+(height-19)+'">'+esc(label)+'</text>').join("")+'</g></svg>';
}
function metaExtra(result){
  const extra=result.extra;
  if(!extra)return "";
  const range=row=>effectText(row.lo,result.measure)+" – "+effectText(row.hi,result.measure);
  const rows=[];
  if(extra.hartung_knapp)rows.push("IK 95% Hartung–Knapp: "+range(extra.hartung_knapp));
  if(extra.prediction)rows.push("Interval prediksi 95%: "+range(extra.prediction));
  if(extra.paule_mandel)rows.push("Sensitivitas Paule–Mandel: "+effectText(extra.paule_mandel.effect,result.measure)+" ("+range(extra.paule_mandel)+"), τ² "+extra.paule_mandel.tau2.toPrecision(3));
  if(extra.egger)rows.push("Uji Egger: intersep "+extra.egger.intercept.toFixed(2)+", p = "+extra.egger.p.toPrecision(2)+(extra.egger.k<10?" (kurang dari 10 studi, daya uji rendah)":""));
  return rows.length?'<ul class="thin">'+rows.map(row=>"<li>"+esc(row)+"</li>").join("")+"</ul>":"";
}

function renderMeta() {
  const saved=p.methods.meta||{};
  const separate=p.methods.studyForest||{};
  let provenance=saved.provenance||[];
  const options='<option value="">Pilih kolom</option>'+p.columns.map(column=>'<option>'+esc(column)+'</option>').join("");
  root.innerHTML=heading("Meta-analisis","Gabungkan ukuran efek studi untuk satu luaran dan unduh diagramnya.")
    +'<form id="meta-form" class="panel stack"><label>Luaran<input name="outcome" required maxlength="180" value="'+esc(saved.outcome||"")+'"></label>'
    +'<div class="grid"><label>Model<select name="model"><option value="random">Efek acak (DerSimonian–Laird)</option><option value="fixed">Efek tetap (inverse variance)</option></select></label>'
    +'<label>Ukuran efek<select name="measure"><option value="MD">MD</option><option value="SMD">SMD</option><option value="logOR">ln(OR)</option><option value="logRR">ln(RR)</option><option value="logHR">ln(HR)</option><option value="generic">Lainnya (skala aditif)</option></select></label></div>'
    +'<details><summary>Isi dari Matriks Bukti</summary><div class="stack withgap"><div class="grid">'
    +'<label>Kolom efek<select id="meta-effect">'+options+'</select></label><label>Kolom standard error<select id="meta-se">'+options+'</select></label></div>'
    +'<p class="muted">Pilih kolom yang sudah memakai ukuran efek, satuan, dan skala yang sama. Setiap angka harus memiliki kutipan sumber.</p>'
    +'<button id="meta-from-matrix" class="btn" type="button">Ambil angka dari matriks</button></div></details>'
    +'<label>Studi; Efek; Standard error; Subkelompok opsional<textarea name="rows" spellcheck="false" required placeholder="Studi A; 0.45; 0.18; Kelompok 1&#10;Studi B; 0.32; 0.14; Kelompok 2">'+esc(saved.rows||"")+'</textarea></label>'
    +'<p class="muted thin">Gunakan satu efek independen per studi pada skala yang sama. Untuk rasio, masukkan log natural rasio dan SE pada skala log. Diagram menampilkan kembali rasio asli.</p>'
    +'<label class="checkline"><input type="checkbox" name="compatible" required> Saya telah memeriksa kesesuaian luaran, estimand, satuan, waktu tindak lanjut, laporan ganda, multi-arm dan klaster.</label>'
    +'<div><button class="primary" type="submit">Hitung meta-analisis</button></div></form><div id="meta-result"></div>'
    +'<form id="study-forest-form" class="panel stack"><h2>Forest plot tanpa penggabungan</h2>'
    +'<label>Luaran dan satuan<input name="outcome" required maxlength="170" value="'+esc(separate.outcome||"")+'"></label>'
    +'<label>Studi; Estimasi; Batas bawah IK 95%; Batas atas IK 95%<textarea name="rows" maxlength="12000" required placeholder="Studi A; 0.21; -5.26; 5.68">'+esc(separate.rows||"")+'</textarea></label>'
    +'<label>Alasan hasil ditampilkan terpisah<input name="reason" required maxlength="350" value="'+esc(separate.reason||"")+'"></label>'
    +'<p class="muted">Gunakan satuan aditif yang sama dengan titik nol sebagai acuan.</p>'
    +'<div><button class="primary">Buat forest plot per studi</button></div></form><div id="study-forest-result"></div>';
  function showSeparate(record){
    const container=$("#study-forest-result");
    const chart=metaSvg("Forest plot per studi",record.studies,{measure:"generic"},"Forest plot");
    container.innerHTML='<section class="panel stack"><h2>'+esc(record.outcome)+'</h2><p>'+esc(record.reason)+'</p><div class="review-chart">'+chart+'</div>'
      +'<div class="actions"><button class="btn" id="study-forest-svg">Unduh SVG</button>'
      +'<button class="btn" id="study-forest-manuscript">Tambahkan forest plot ke manuskrip</button></div></section>';
    $("#study-forest-svg").onclick=()=>reviewDownload("litreva-forest-per-studi.svg",chart,"image/svg+xml");
    $("#study-forest-manuscript").onclick=event=>storeManuscriptFigure("forest-separate",
      record.outcome+" · IK 95% per studi. "+record.reason,chart,event.currentTarget);
  }
  if(separate.studies?.length)showSeparate(separate);
  $("#study-forest-form").onsubmit=event=>{
    event.preventDefault();
    const input=Object.fromEntries(new FormData(event.currentTarget));
    run(async()=>{
      const rows=input.rows.trim().split(/\r?\n/).filter(line=>line.trim());
      if(!input.outcome.trim()||!input.reason.trim()||rows.length<1||rows.length>25)throw Error("Isi luaran, alasan, dan 1–25 studi.");
      const studies=rows.map((line,index)=>{
        const [label,...values]=line.split(";").map(value=>value.trim());
        const [effect,lo,hi]=values.map(value=>value?Number(value.replace(",",".")):NaN);
        if(!label||values.length!==3||![effect,lo,hi].every(Number.isFinite)||!(lo<=effect&&effect<=hi&&lo<hi)||!Number.isFinite(hi-lo))
          throw Error("Periksa label, estimasi, dan interval pada baris "+(index+1)+".");
        return {label,effect,lo,hi};
      });
      const record={...input,studies};
      if(p.access_role==="owner"||!teamState.enabled){
        const before=p.methods.studyForest;
        p.methods.studyForest=record;
        try{await save();}catch(error){p.methods.studyForest=before;throw error;}
      }
      showSeparate(record);
    },event.submitter);
  };
  const form=$("#meta-form");
  form.elements.rows.oninput=()=>{provenance=[];};
  $("#meta-from-matrix").onclick=()=>run(async()=>{
    const effectColumn=$("#meta-effect").value, errorColumn=$("#meta-se").value;
    if(!effectColumn||!errorColumn||effectColumn===errorColumn)throw Error("Pilih dua kolom berbeda untuk efek dan standard error.");
    const measured=Number.isFinite;
    const number=value=>{
      const text=String(value??"").trim().replace(",",".");
      return /^[-+]?\d+(?:\.\d+)?$/.test(text)?Number(text):NaN;
    };
    const read=(paper,column)=>{
      const cell=p.cells.find(item=>item.paper_id===paper.id&&item.column===column&&item.quote&&item.status==="found");
      if(!cell)return;
      const source=cell.page?paper.pages?.[cell.page-1]:paper.abstract;
      if(!source?.includes(cell.quote)&&!paper.table_blocks?.[cell.page]?.some(block=>block.includes(cell.quote)))return;
      return {column,value:cell.value,quote:cell.quote,page:cell.page??null};
    };
    const used=new Set(), entries=[];
    for(const paper of matrixPapers()){
      if(["systematic","meta"].includes(p.methods.generation?.kind)&&screeningDecision(paper,"full").vote!=="include")continue;
      const effect=read(paper,effectColumn), se=read(paper,errorColumn);
      if(!effect||!se||!measured(number(effect.value))||!measured(number(se.value))||number(se.value)<=0)continue;
      const study=paper.study_id?.trim().toLowerCase()||paper.id;
      if(used.has(study))throw Error("Beberapa publikasi memakai ID studi "+study+". Sisakan satu rekaman dengan angka yang akan dipakai.");
      used.add(study);
      entries.push({paper_id:paper.id,title:paper.title,effect,se});
    }
    if(entries.length<2)throw Error("Perlu setidaknya dua studi dengan efek dan standard error numerik yang didukung kutipan.");
    provenance=entries;
    form.elements.rows.value=entries.map(item=>[
      item.title.replace(/[\r\n;]+/g," "),number(item.effect.value),number(item.se.value)
    ].join("; ")).join("\n");
    notify(entries.length+" studi dimuat. Periksa skala dan luaran sebelum menghitung.");
  },$("#meta-from-matrix"));
  form.elements.model.value=saved.model||"random";
  form.elements.measure.value=saved.measure||"MD";
  function show(result,outcome,sources){
    const s=result.summary;
    const eligibleIds=new Set(matrixPapers().map(paper=>paper.id));
    const changed=sources.some(item=>!eligibleIds.has(item.paper_id)||[item.effect,item.se].some(source=>
      !p.cells.some(cell=>cell.paper_id===item.paper_id&&cell.column===source.column&&cell.value===source.value
        &&cell.quote===source.quote&&(cell.page??null)===source.page)));
    const overall={label:"Gabungan",...s,aggregate:true};
    const charts=[
      ["Forest plot",[...result.rows,overall]],
      ["Funnel plot",result.rows],
      ["Sensitivitas leave-one-out",result.sensitivity.map(x=>({...x,label:"Tanpa "+x.label}))],
      ["Pengaruh dan heterogenitas",result.rows.map((x,i)=>({label:x.label,effect:s.contributions[i],se:Math.abs(s.effect-result.sensitivity[i].effect)}))]
    ];
    if(Object.keys(result.groups).length) charts.push(["Forest plot subkelompok",Object.entries(result.groups).map(([label,x])=>({label,...x,aggregate:true}))]);
    if(result.cumulative) charts.push(["Forest plot kumulatif",result.cumulative]);
    $("#meta-result").innerHTML='<section class="panel stack"><h2>'+esc(outcome)+'</h2>'
      +(changed?'<p class="notice">Matriks berubah sejak perhitungan ini. Muat dan hitung ulang sebelum memakai hasil.</p>':"")
      +'<p>Efek gabungan <strong>'+effectText(s.effect,result.measure)
      +'</strong> · IK 95% '+effectText(s.lo,result.measure)+' – '+effectText(s.hi,result.measure)+' · I² '+s.i2.toFixed(1)+'% · τ² '+s.tau2.toPrecision(3)
      +' · Q '+s.q.toFixed(2)+' (df '+s.df+')</p><p class="muted">'+(result.rows.length<10?"Funnel plot bersifat deskriptif. Jumlah studi kecil membatasi interpretasi asimetri. ":"")
      +'Grafik pengaruh menunjukkan perubahan absolut estimasi gabungan ketika satu studi dihapus. Hasil subkelompok bersifat deskriptif.</p>'+metaExtra(result)+'<div><button class="btn" id="meta-json">Unduh hasil JSON</button></div></section>'
      +charts.map(([title,rows],i)=>'<section class="panel stack"><div class="section-head"><h2>'+esc(title)+'</h2><div class="actions"><button class="btn" data-chart="'+i+'">Unduh SVG</button>'
        +'<button class="btn" data-meta-manuscript="'+i+'">Tambahkan ke manuskrip</button></div></div>'
      +'<div class="review-chart">'+metaSvg(title,rows,result,title)+'</div></section>').join("")
      +(sources.length?'<section class="panel stack"><h2>Jejak data matriks</h2>'+sources.map(item=>{
        const paper=p.papers.find(row=>row.id===item.paper_id);
        return '<details><summary>'+esc(item.title)+'</summary>'+[item.effect,item.se].map(cell=>
          '<p>'+esc(cell.column)+' · '+esc(cell.value)+' · '+esc(cell.page?"Halaman "+cell.page:"Abstrak")+'</p><blockquote>'+esc(cell.quote)+'</blockquote>'
          +(paper?pdfLink(paper,cell.page):"")).join("")+'</details>';
      }).join("")+'</section>':"");
    $("#meta-json").onclick=()=>reviewDownload("litreva-meta.json",JSON.stringify({outcome,...result,provenance:sources},null,2),"application/json");
    root.querySelectorAll("[data-chart]").forEach(b=>b.onclick=()=>{
      const [name,rows]=charts[Number(b.dataset.chart)];
      reviewDownload(name.toLowerCase().replaceAll(" ","-")+".svg",metaSvg(name,rows,result,name),"image/svg+xml");
    });
    root.querySelectorAll("[data-meta-manuscript]").forEach(button=>button.onclick=()=>{
      if(changed)return notify("Hitung kembali hasil dari matriks terbaru.");
      const index=Number(button.dataset.metaManuscript),[name,rows]=charts[index];
      storeManuscriptFigure("meta-"+index,outcome+" · "+name,metaSvg(name,rows,result,name),button);
    });
  }
  if(saved.result) show(saved.result,saved.outcome,saved.provenance||[]);
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const input=Object.fromEntries(new FormData(form));
      if(!input.outcome.trim()) throw Error("Isi nama luaran.");
      const result=await json("/api/meta",{studies:parseStudyRows(input.rows),model:input.model,measure:input.measure});
      p.methods.meta={...input,result,provenance,compatibilityCheckedAt:new Date().toISOString()};
      if(p.access_role==="owner"||!teamState.enabled) await save();
      show(result,input.outcome,provenance);
    },event.submitter);
  };
}
