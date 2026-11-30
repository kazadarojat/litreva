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
    +'<rect width="'+width+'" height="'+ymax+'" fill="#fff"/><g fill="#20372e" font-family="Arial" font-size="14">'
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
    +'<g fill="#20372e" font-family="Arial" font-size="14"><text x="16" y="25" font-weight="bold">Ringkasan penilaian per domain</text>'+rows
    +["Tidak terlihat masalah","Bukti belum cukup","Ada kekhawatiran"].map((label,i)=>'<rect x="'+(16+i*235)+'" y="'+(height-30)+'" width="12" height="12" fill="'+colors[i]+'"/><text x="'+(34+i*235)+'" y="'+(height-19)+'">'+esc(label)+'</text>').join("")+'</g></svg>';
}
function renderMeta() {
  const saved=p.methods.meta||{};
  root.innerHTML=heading("Meta-analisis","Gabungkan ukuran efek studi untuk satu luaran dan unduh diagramnya.")
    +'<form id="meta-form" class="panel stack"><label>Luaran<input name="outcome" required maxlength="180" value="'+esc(saved.outcome||"")+'"></label>'
    +'<div class="grid"><label>Model<select name="model"><option value="random">Efek acak (DerSimonian–Laird)</option><option value="fixed">Efek tetap (inverse variance)</option></select></label>'
    +'<label>Ukuran efek<select name="measure"><option value="MD">MD</option><option value="SMD">SMD</option><option value="logOR">ln(OR)</option><option value="logRR">ln(RR)</option><option value="logHR">ln(HR)</option><option value="generic">Lainnya (skala aditif)</option></select></label></div>'
    +'<label>Studi; Efek; Standard error; Subkelompok opsional<textarea name="rows" spellcheck="false" required placeholder="Studi A; 0.45; 0.18; Kelompok 1&#10;Studi B; 0.32; 0.14; Kelompok 2">'+esc(saved.rows||"")+'</textarea></label>'
    +'<p class="muted thin">Gunakan satu efek independen per studi pada skala yang sama. Untuk rasio, masukkan log natural rasio dan SE pada skala log. Diagram menampilkan kembali rasio asli.</p><div><button class="primary" type="submit">Hitung meta-analisis</button></div></form><div id="meta-result"></div>';
  const form=$("#meta-form");
  form.elements.model.value=saved.model||"random";
  form.elements.measure.value=saved.measure||"MD";
  function show(result,outcome){
    const s=result.summary;
    const overall={label:"Gabungan",...s,aggregate:true};
    const charts=[
      ["Forest plot",[...result.rows,overall]],
      ["Funnel plot",result.rows],
      ["Sensitivitas leave-one-out",result.sensitivity.map(x=>({...x,label:"Tanpa "+x.label}))],
      ["Pengaruh dan heterogenitas",result.rows.map((x,i)=>({label:x.label,effect:s.contributions[i],se:Math.abs(s.effect-result.sensitivity[i].effect)}))]
    ];
    if(Object.keys(result.groups).length) charts.push(["Forest plot subkelompok",Object.entries(result.groups).map(([label,x])=>({label,...x,aggregate:true}))]);
    if(result.cumulative) charts.push(["Forest plot kumulatif",result.cumulative]);
    $("#meta-result").innerHTML='<section class="panel stack"><h2>'+esc(outcome)+'</h2><p>Efek gabungan <strong>'+effectText(s.effect,result.measure)
      +'</strong> · IK 95% '+effectText(s.lo,result.measure)+' – '+effectText(s.hi,result.measure)+' · I² '+s.i2.toFixed(1)+'% · τ² '+s.tau2.toPrecision(3)
      +' · Q '+s.q.toFixed(2)+' (df '+s.df+')</p><p class="muted">'+(result.rows.length<10?"Funnel plot bersifat deskriptif. Jumlah studi kecil membatasi interpretasi asimetri. ":"")
      +'Grafik pengaruh menunjukkan perubahan absolut estimasi gabungan ketika satu studi dihapus. Hasil subkelompok bersifat deskriptif.</p><div><button class="btn" id="meta-json">Unduh hasil JSON</button></div></section>'
      +charts.map(([title,rows],i)=>'<section class="panel stack"><div class="section-head"><h2>'+esc(title)+'</h2><button class="btn" data-chart="'+i+'">Unduh SVG</button></div>'
        +'<div class="review-chart">'+metaSvg(title,rows,result,title)+'</div></section>').join("");
    $("#meta-json").onclick=()=>reviewDownload("litreva-meta.json",JSON.stringify({outcome,...result},null,2),"application/json");
    root.querySelectorAll("[data-chart]").forEach(b=>b.onclick=()=>{
      const [name,rows]=charts[Number(b.dataset.chart)];
      reviewDownload(name.toLowerCase().replaceAll(" ","-")+".svg",metaSvg(name,rows,result,name),"image/svg+xml");
    });
  }
  if(saved.result) show(saved.result,saved.outcome);
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const input=Object.fromEntries(new FormData(form));
      if(!input.outcome.trim()) throw Error("Isi nama luaran.");
      const result=await json("/api/meta",{studies:parseStudyRows(input.rows),model:input.model,measure:input.measure});
      p.methods.meta={...input,result};
      if(p.access_role==="owner"||!teamState.enabled) await save();
      show(result,input.outcome);
    },event.submitter);
  };
}
