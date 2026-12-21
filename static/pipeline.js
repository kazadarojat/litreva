// Panel for the server-side systematic review run (pipeline.py).
let pipelineTimer=null, pipelineWasRunning=null;

function pipelinePanel(editable){
  if(!editable||p.methods.generation?.kind!=="systematic")return "";
  const state=p.methods.pipeline||{}, saved=state.options||{};
  const criteria=(saved.criteria||p.methods.agentic?.criteria||[]).join("\n");
  const outcome=saved.outcome??(p.methods.framework?.outcome||"").slice(0,300);
  const check=(name,label,on)=>'<label class="checkline"><input type="checkbox" name="'+name+'" '+(on?"checked":"")+'> '+label+'</label>';
  return '<section class="panel stack" id="pipeline-panel"><h2>Alur otomatis systematic review</h2>'
    +'<p>Penelusuran, seleksi, teks lengkap, risiko bias, ekstraksi, lalu naskah per bagian. Berjalan di server, '
    +'jadi tab boleh ditutup asalkan aplikasi tetap terbuka. Alur berhenti bila perlu keputusan Anda.</p>'
    +'<div id="pipeline-status" role="status"></div>'
    +'<form id="pipeline-form" class="stack">'
    +'<label>Kriteria inklusi, satu per baris (maksimal 12)<textarea name="criteria" rows="5" required>'+esc(criteria)+'</textarea></label>'
    +'<div class="grid"><label>Instrumen risiko bias<select name="framework"><option value="">Pilih sesuai desain studi</option>'
    +Object.keys(appraisalFrameworks).map(name=>'<option '+(name===saved.framework?"selected":"")+'>'+esc(name)+'</option>').join("")
    +'</select></label><label>Luaran untuk risiko bias<input name="outcome" maxlength="300" value="'+esc(outcome)+'"></label>'
    +'<label>Batas rekaman per basis data<input type="number" name="maxPerSource" min="20" max="1000" value="'+(saved.maxPerSource||200)+'"></label></div>'
    +check("skipFailedSources","Lewati basis data yang gagal dan catat di laporan",saved.skipFailedSources)
    +check("finalizeUnretrieved","Tandai tidak diperoleh hanya setelah pencarian selesai tanpa salinan; gangguan koneksi atau blokir sumber tetap menghentikan alur",saved.finalizeUnretrieved)
    +'<label class="checkline"><input type="checkbox" name="consent" required> Saya sudah meninjau protokol dan mengizinkan pengiriman kueri serta teks sumber ke layanan yang dipilih.</label>'
    +'<div class="actions"><button type="submit" class="primary">'+(state.status?"Lanjutkan alur":"Setujui protokol dan jalankan")+'</button>'
    +'<button type="button" class="btn" id="pipeline-stop" disabled>Jeda</button></div></form></section>';
}

function drawPipeline(state){
  const box=$("#pipeline-status");
  if(!box)return;
  const items=state.items||[], log=state.log||[];
  const route={upload:["Buka Pustaka","go:library"],retrieval:["Buka Pustaka","go:library"],screening:["Buka Seleksi studi","go:screening"],
    eligibility:["Buka Seleksi studi","go:screening"],appraisal:["Buka Appraisal","go:aiappraisal"],
    extraction:["Buka Matriks bukti","go:matrix"],search:["Buka Litreva Search","go:search"],
    done:["Tinjau naskah","go:draft"]}[state.stage];
  box.innerHTML=state.status?'<p class="'+(["blocked","failed","interrupted","selection_report"].includes(state.status)?"warn":"muted")+'">'
      +esc(state.message||"")+'</p>'
    +(state.running?'<p class="muted">Jangan menyunting proyek ini sampai alur berhenti.</p>':"")
    +(items.length?'<ul>'+items.map(item=>'<li>'+esc(item)+'</li>').join("")+'</ul>':"")
    +(!state.running&&route?'<div class="actions">'+btn(route[0],route[1])+'</div>':"")
    +(log.length?'<details><summary>Riwayat alur</summary><ol>'+log.map(row=>'<li>'+esc(row.text)+'</li>').join("")+'</ol></details>':""):"";
  $("#pipeline-form button[type=submit]").disabled=!!state.running;
  $("#pipeline-stop").disabled=!state.running;
}

async function refreshPipeline(){
  clearTimeout(pipelineTimer);
  const id=p?.id;
  if(!id)return;
  let state;
  try{state=await json("/api/pipeline/status",{id});}
  catch(error){
    if(pipelineWasRunning===id)pipelineTimer=setTimeout(refreshPipeline,5000);
    return;
  }
  if(p?.id!==id)return;
  const finished=pipelineWasRunning===id&&!state.running;
  pipelineWasRunning=state.running?id:null;
  if(state.rev!==p.rev&&!pending){
    const fresh=await json("/api/project/"+id);
    if(p?.id!==id)return;
    if(!pending)p=fresh;
  }
  if(finished&&$("#pipeline-panel"))render();
  drawPipeline(state);
  if(state.running)pipelineTimer=setTimeout(refreshPipeline,3000);
}

function bindPipeline(){
  const form=$("#pipeline-form");
  if(!form)return;
  form.onsubmit=event=>{
    event.preventDefault();
    const data=new FormData(form);
    const options={criteria:String(data.get("criteria")).split("\n").map(line=>line.trim()).filter(Boolean),
      framework:data.get("framework"),outcome:data.get("outcome"),maxPerSource:Number(data.get("maxPerSource")),
      skipFailedSources:data.has("skipFailedSources"),finalizeUnretrieved:data.has("finalizeUnretrieved")};
    run(async()=>{
      if(pending)await save();
      p=await json("/api/pipeline/start",payload({options,consent:data.has("consent")}));
      pipelineWasRunning=p.id;
      await refreshPipeline();
    },event.submitter);
  };
  $("#pipeline-stop").onclick=event=>run(async()=>{
    await json("/api/pipeline/stop",{id:p.id});
    await refreshPipeline();
  },event.currentTarget);
  refreshPipeline();
}
