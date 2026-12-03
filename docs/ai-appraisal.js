const appraisalFrameworks = {
  "ROBINS-I":"https://www.riskofbias.info/welcome/home",
  "RoB 2":"https://www.riskofbias.info/welcome/rob-2-0-tool",
  "JBI Potong lintang analitik":"https://jbi.global/critical-appraisal-tools",
  "CASP Kualitatif":"https://casp-uk.net/casp-tools-checklists/",
  "CASP Kohort":"https://casp-uk.net/casp-tools-checklists/"
};
const appraisalVerdicts = {concern:"Ada kekhawatiran",inconclusive:"Bukti belum cukup",reassuring:"Tidak terlihat masalah pada bukti ini"};

function renderAiAppraisal() {
  const papers=evidencePapers();
  root.innerHTML=heading("AI Critical Appraisal","Tinjau usulan per domain dan periksa kutipannya sebelum menyimpannya.",btn("Penilaian manual","go:appraisal"))
    +'<form id="appraisal-ai" class="panel stack"><div class="grid"><label>Pilih satu atau beberapa artikel<select name="paper" required multiple size="6">'
    +papers.map(x=>'<option value="'+esc(x.id)+'" '+(x.pages?.some(Boolean)?"":"disabled")+'>'+esc(x.title)+(x.pages?.some(Boolean)?"":" · teks lengkap belum ada")+'</option>').join("")
    +'</select></label><label>Kerangka<select name="framework">'+Object.keys(appraisalFrameworks).map(x=>'<option>'+esc(x)+'</option>').join("")
    +'</select></label></div><a id="framework-guide" target="_blank" rel="noopener noreferrer">Buka panduan resmi instrumen</a>'
    +'<label>Luaran, pertanyaan penilaian, atau ukuran efek<input name="outcome" maxlength="300" required></label>'
    +'<p class="muted">Usulan AI membantu menilai domain. Keputusan mengikuti panduan dan versi yang dipilih reviewer.</p>'
    +(catalog.ai?'<label class="checkline"><input type="checkbox" name="consent" required> Izinkan pengiriman halaman teks artikel ke '+esc(catalog.provider)+'</label>'
      :'<p class="notice">Aktifkan model di Pengaturan Litreva → Penyedia AI. Penilaian manual tersedia.</p>')
    +'<div><button class="primary" type="submit" '+(catalog.ai&&papers.some(x=>x.pages?.some(Boolean))?"":"disabled")+'>Usulkan penilaian</button></div></form><div id="appraisal-ai-output"></div>'
    +'<section class="panel"><h2>Penilaian yang disimpan</h2><div id="appraisal-ai-history"></div></section>';
  const form=$("#appraisal-ai");
  function guide(){ $("#framework-guide").href=appraisalFrameworks[form.elements.framework.value]; }
  form.elements.framework.onchange=guide;guide();
  function showHistory(){
    const entries=p.methods.aiAppraisal||[];
    $("#appraisal-ai-history").innerHTML=entries.length?entries.slice().reverse().map(x=>'<details><summary>'+esc(x.title)+' · '+esc(x.framework)+' · '+esc(x.version)+'</summary><p>'+esc(x.outcome)+' · '+esc(x.model)+'</p><ul>'+x.items.map(y=>'<li>'+esc(y.domain)+': '+esc(appraisalVerdicts[y.verdict])+' · '+esc(y.reason)+'</li>').join("")+'</ul></details>').join("")+'<button class="btn" id="appraisal-ai-export">Unduh penilaian JSON</button>'
      :'<p class="muted">Belum ada penilaian AI yang disahkan.</p>';
    const download=$("#appraisal-ai-export");
    if(download) download.onclick=()=>reviewDownload("litreva-ai-appraisal.json",JSON.stringify(entries,null,2),"application/json");
    if(entries.length){
      const frameworks=[...new Set(entries.map(x=>x.framework))];
      $("#appraisal-ai-history").insertAdjacentHTML("beforeend",'<div class="withgap"><label>Kerangka grafik risiko bias<select id="appraisal-chart-framework">'+frameworks.map(x=>'<option>'+esc(x)+'</option>').join("")+'</select></label><div class="review-chart" id="appraisal-chart"></div><button class="btn" id="appraisal-chart-svg">Unduh grafik SVG</button></div>');
      const select=$("#appraisal-chart-framework");
      const chart=()=>{
        const latest=new Map();
        for(const record of entries) if(record.framework===select.value) latest.set(JSON.stringify([record.paper_id,record.outcome]),record);
        return riskSummarySvg([...latest.values()]);
      };
      select.onchange=()=>{$("#appraisal-chart").innerHTML=chart();};
      select.onchange();
      $("#appraisal-chart-svg").onclick=()=>reviewDownload("litreva-risiko-bias.svg",chart(),"image/svg+xml");
    }
  }
  function showProposal(output,paper,input,result){
          output.insertAdjacentHTML("beforeend",'<form class="panel stack"><h2>'+esc(paper.title)+'</h2><p>'+esc(result.model)+' · '+result.pages_examined+' dari '+result.pages_total+' halaman dibaca</p>'
        +'<label>Versi instrumen yang kamu pakai<input name="version" required maxlength="120"></label>'
        +result.items.map((x,i)=>'<fieldset><legend>'+esc(x.domain)+'</legend><label>Keputusan reviewer<select name="verdict-'+i+'">'
          +Object.entries(appraisalVerdicts).map(([k,v])=>'<option value="'+k+'" '+(x.verdict===k?"selected":"")+'>'+esc(v)+'</option>').join("")
          +'</select></label><label>Alasan<textarea name="reason-'+i+'" required>'+esc(x.reason)+'</textarea></label>'
          +(x.quote?'<blockquote>'+esc(x.quote)+'</blockquote>'+pdfLink(paper,x.page):'<p class="muted">Tidak ada kutipan terverifikasi.</p>')
          +'</fieldset>').join("")+'<div><button class="primary" type="submit">Sahkan penilaian</button></div></form>');
      const review=output.lastElementChild;
      review.onsubmit=e=>{
        e.preventDefault();
        const fields=new FormData(e.currentTarget);
        run(async()=>{
          const items=result.items.map((item,i)=>({...item,ai_verdict:item.verdict,ai_reason:item.reason,
            verdict:fields.get("verdict-"+i),reason:fields.get("reason-"+i).trim()}));
          if(items.some(x=>!x.reason)||!fields.get("version").trim()) throw Error("Isi versi dan alasan untuk setiap keputusan.");
          p.methods.aiAppraisal??=[];
          p.methods.aiAppraisal.push({paper_id:paper.id,title:paper.title,framework:input.framework,outcome:input.outcome,
            version:fields.get("version").trim(),items,model:result.model,at:new Date().toISOString()});
          p.claims.filter(x=>x.paper_id===paper.id).forEach(x=>x.stale=true);
          if(p.methods.agentic?.appraisal)delete p.methods.agentic.appraisal[paper.id];
          await save();
          review.remove();
          showHistory();
          notify("Penilaian disimpan.");
        },e.submitter);
      };
  }
  const savedProposals=$("#appraisal-ai-output");
  for(const paper of papers){
    const proposal=p.methods.agentic?.appraisal?.[paper.id];
    if(proposal)showProposal(savedProposals,paper,proposal.input,proposal.result);
  }
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const data=new FormData(form), input=Object.fromEntries(data);
      const selected=data.getAll("paper");
      if(!input.outcome.trim()) throw Error("Tentukan luaran atau pertanyaan penilaian.");
      form.elements.consent.checked=false;
      const output=$("#appraisal-ai-output");
      output.innerHTML='<p role="status"></p>';
      const progress=output.firstElementChild;
      for(const [i,id] of selected.entries()){
        const paper=papers.find(x=>x.id===id);
        progress.textContent="Menilai "+(i+1)+" / "+selected.length+" artikel";
        try{
          const result=await json("/api/appraisal",payload({paper_id:id,framework:input.framework,outcome:input.outcome,consent:input.consent==="on"}));
          showProposal(output,paper,input,result);
        }catch(error){output.insertAdjacentHTML("beforeend",'<p class="notice">'+esc(paper.title+" · "+error.message)+'</p>');}
      }
      progress.textContent="Pemrosesan selesai. Tinjau dan sahkan setiap artikel secara terpisah.";
    },event.submitter);
  };
  showHistory();
}
