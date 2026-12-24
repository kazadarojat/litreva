/* Research tools for the local project workspace. */
(function () {
  "use strict";
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const field = (label, control) => '<label class="lm-field">' + escape(label) + control + '</label>';
  const option = (value, label, current) => '<option value="' + escape(value) + '"' + (value === current ? ' selected' : '') + '>' + escape(label) + '</option>';
  const empty = text => '<p class="lm-empty">' + escape(text) + '</p>';
  const stamp = () => new Date().toISOString();
  const dateLabel = value => value ? new Date(value).toLocaleString("id-ID") : "—";
  const arr = value => Array.isArray(value) ? value : [];
  const papersOf = p => arr(p.papers).filter(row => row && row.role !== "example" && !Object.hasOwn(p.methods.duplicateRecords||{},row.id));
  const due = row => row?.resolution?.vote || (row?.votes?.A && row?.votes?.B
    ? (row.votes.A.vote === row.votes.B.vote ? row.votes.A.vote : "conflict") : "pending");
  const humanDecision = {include: "Sertakan", exclude: "Keluarkan", unavailable: "Laporan tidak diperoleh", pending: "Menunggu", conflict: "Konflik"};
  const papersOptions = papers => papers.map(s => option(s.id, s.title, null)).join("");
  function safeURL(value) {
    try { const parsed = new URL(value); return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : ""; } catch { return ""; }
  }
  function download(name, content, type = "application/json") {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function printReport(title, project, body) {
    const frame=document.createElement("iframe");
    frame.title="Laporan PDF Litreva";
    frame.style.cssText="position:fixed;width:1px;height:1px;opacity:0;border:0;pointer-events:none";
    frame.onload=()=>{
      const report=frame.contentWindow;
      report.addEventListener("afterprint",()=>frame.remove(),{once:true});
      report.focus();
      report.print();
    };
    frame.srcdoc='<!doctype html><html lang="id"><meta charset="utf-8"><title>'+escape(title+" · "+project)+'</title>'
      +'<link rel="stylesheet" href="fonts/families.css"><style>@page{margin:17mm}body{font-family:'+litrevaFontFamily()+';font-size:11pt;line-height:1.5;color:#1f2937;overflow-wrap:anywhere}'
      +'header{border-bottom:3px solid #047a6b;margin-bottom:20px}h1,h2,h3{break-after:avoid;color:#14544c}h1{font-size:24pt}'
      +'.score{font-weight:bold;font-size:23pt;color:#047a6b}table{width:100%;border-collapse:collapse;table-layout:fixed}'
      +'thead{display:table-header-group}th,td{padding:7px;border:1px solid #cbd5d4;text-align:left;vertical-align:top}'
      +'tr{break-inside:avoid}.verbatim{white-space:pre-wrap}mark{background:#fde69a;print-color-adjust:exact}</style>'
      +'<header><strong>LITREVA</strong><h1>'+escape(title)+'</h1><p>'+escape(project)+'</p></header>'+body+'</html>';
    document.body.append(frame);
  }
  function table(columns, rows) {
    return '<div class="lm-scroll"><table class="lm-table"><thead><tr>' +
      columns.map(label => "<th scope=col>" + escape(label) + "</th>").join("") +
      "</tr></thead><tbody>" + rows.map(cells => "<tr>" + cells.map(html => "<td>" + html + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
  }
  function style() {
    if (document.getElementById("litreva-methods-css")) return;
    const tag = document.createElement("style");
    tag.id = "litreva-methods-css";
    tag.textContent = `
    .lm{display:grid;gap:18px;color:inherit;min-width:0}.lm *{box-sizing:border-box}.lm h2,.lm h3,.lm p{margin:0}.lm h2{font-size:1.3rem;letter-spacing:-.025em}.lm h3{font-size:1rem}.lm a{color:#155e63}.lm .panel{border:1px solid #d9e1df;padding:22px;border-radius:14px;background:#fff;display:grid;gap:14px;min-width:0}
    .lm .btn{cursor:pointer;border:1px solid #cdd8d4;background:white;border-radius:8px;padding:9px 13px;font:inherit;line-height:1.3;text-align:center}.lm .primary{background:#155e63;border-color:#155e63;color:white}.lm .btn:disabled{opacity:.6;cursor:wait}.lm .muted,.lm-empty{line-height:1.55;color:#51655f}
    .lm-field{display:grid;gap:5px;font-size:.88rem;font-weight:600}.lm-field :is(input,textarea,select){min-width:0;width:100%;border:1px solid #bdcbc6;border-radius:7px;padding:9px;color:inherit;background:white;font:400 .93rem/1.5 inherit;font-family:inherit}
    .lm .lm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr));gap:14px}.lm .lm-form{display:grid;gap:13px}.lm .lm-actions,.lm .lm-tabs{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.lm .lm-tabs .btn[aria-current=true]{background:#e9f4f0;border-color:#87aaa3}
    .lm .lm-scroll{overflow:auto;max-height:450px}.lm .lm-table{width:100%;border-collapse:collapse;font-size:.88rem}.lm .lm-table :is(th,td){padding:9px 12px;text-align:left;vertical-align:top;border-bottom:1px solid #e5ebe8}.lm .lm-table th{color:#51655f;font-weight:600;background:#f7faf8;position:sticky;top:0}.lm .lm-quote{white-space:pre-wrap;padding:12px;background:#f5f8f7;border-radius:8px;max-height:240px;overflow:auto}.lm .lm-empty{padding:12px;background:#f5f8f7;border-radius:8px}.lm .lm-score{font-size:2rem;font-weight:650;color:#155e63}.lm svg{display:block;width:100%;height:auto;max-height:370px}.lm details summary{cursor:pointer}.lm mark{background:#fbe6a7}.lm .lm-check{display:flex;gap:8px;align-items:center}.lm .lm-check input{width:auto}.lm button:focus-visible,.lm a:focus-visible,.lm input:focus-visible,.lm select:focus-visible,.lm textarea:focus-visible{outline:3px solid #28746b;outline-offset:2px}
    `;
    document.head.insertBefore(tag, document.querySelector('link[href$="/appearance.css"]'));
  }
  const pagesOf = paper => arr(paper?.pages).map((text, i) => ({label: "PDF hlm. " + (i + 1), text: String(text || "")})).filter(page => page.text.trim());
  function sourcesOf(paper) {
    const pages = pagesOf(paper);
    if (paper?.abstract) pages.unshift({label: "Abstrak", text: String(paper.abstract)});
    return pages;
  }
  const normal = value => String(value).normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, " ").trim();
  const words = text => [...String(text).matchAll(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)].map(m => ({s:m.index, e:m.index + m[0].length, word:normal(m[0])}));
  function screeningPriority(papers, decision) {
    const samples={include:0,exclude:0}, vocabulary=new Map();
    const records=papers.map(paper=>({paper,vote:decision(paper),
      terms:new Set(words([paper.title,paper.abstract].join(" ")).map(item=>item.word).filter(word=>word.length>=4))}));
    for(const {terms,vote} of records){
      if(!Object.hasOwn(samples,vote))continue;
      samples[vote]++;
      for(const term of terms){
        if(!vocabulary.has(term))vocabulary.set(term,{include:0,exclude:0});
        vocabulary.get(term)[vote]++;
      }
    }
    if(!samples.include||!samples.exclude)return null;
    return new Map(records.map(({paper,terms})=>{
      let score=0, matched=0;
      for(const term of terms){
        const frequencies=vocabulary.get(term);
        if(!frequencies)continue;
        score+=frequencies.include/samples.include-frequencies.exclude/samples.exclude;
        matched++;
      }
      return [paper.id,matched?score/matched:0];
    }));
  }
  function screening(api) {
    const {root, methods, papers, persist} = api;
    methods.protocols ||= [];
    methods.screen ||= {};
    const active = methods.protocols.at(-1) || {v:1,text:""};
    const overlap = methods.overlapCheck;
    const history = arr(methods.protocolHistory);
    const protocolLog = history.length ? '<details><summary>Riwayat perubahan protokol (' + history.length + ')</summary><div class="lm-scroll"><table class="lm-table"><thead><tr><th>Versi</th><th>Waktu</th><th>Kejadian</th><th>Catatan</th></tr></thead><tbody>'
      + history.slice().reverse().map(row => '<tr><td>' + escape("v" + (row.v ?? "—")) + '</td><td>' + escape(dateLabel(row.at)) + '</td><td>' + escape(row.event || "") + '</td><td>' + escape(row.note || "") + '</td></tr>').join("")
      + '</tbody></table></div></details>' : "";
    const overlapRows = overlap?.results?.length ? '<div class="lm-scroll"><table class="lm-table"><thead><tr><th>Review terbit</th><th>Kemiripan</th><th>Kata kunci bersama</th></tr></thead><tbody>'
      + overlap.results.slice(0, 8).map(row => '<tr><td>' + escape(row.title) + ' (' + escape(row.year || "n.d.") + ' · ' + escape(row.source || "") + ')'
        + (row.doi ? ' <a target="_blank" rel="noreferrer" href="https://doi.org/' + encodeURI(row.doi) + '">DOI</a>' : '') + '</td><td>'
        + Math.round((typeof row.similarity === "number" ? row.similarity : (row.similarity?.score || 0)) * 100) + '% · ' + escape(row.level || "") + '</td><td>' + escape(arr(row.shared).join(", ") || "—") + '</td></tr>').join("")
      + '</tbody></table></div>' : "";
    root.innerHTML = '<section class="panel"><h2>Protokol seleksi</h2><p class="muted">Dua penilai bergantian memakai proyek lokal ini. Setiap orang memilih identitasnya sendiri. Pemisahan akun diperlukan untuk penilaian tersamar oleh tim.</p><form id="lm-protocol" class="lm-form">' +
      field("Kriteria inklusi dan eksklusi · versi " + active.v,'<textarea name="criteria" required rows="3">' + escape(active.text) + '</textarea>') +
      '<div><button class="btn" type="submit">Simpan protokol</button></div></form>' + protocolLog + '</section><section class="panel"><h2>Keputusan per artikel</h2><div class="lm-grid">' +
      field("Tahap",'<select id="lm-stage"><option value="abstract">Judul dan abstrak</option><option value="full">Teks lengkap</option></select>') +
      field("Identitas lokal",'<select id="lm-reviewer"><option value="A">Reviewer A</option><option value="B">Reviewer B</option><option value="R">Penyelesai konflik</option></select>') +
      field("Cari studi",'<input type="search" id="lm-screen-search" placeholder="Judul, penulis, abstrak, atau tag">')+
      field("Status antrean",'<select id="lm-screen-queue"><option value="all">Semua</option>'+Object.entries(humanDecision).map(([v,label])=>option(v,label,null)).join("")+'</select>')+
      field("Urutan",'<select id="lm-screen-order"><option value="">Urutan pustaka</option><option value="priority">Prioritas dari keputusan saya</option></select>')+
      '</div><p id="lm-priority-note" role="status"></p><div id="lm-worklist"></div></section>'
      + '<section class="panel"><h2>Kebaruan review</h2><p class="muted">Bandingkan topik proyek dengan review sistematis, meta-analisis, dan scoping review yang sudah terbit. Hasil ini bukan pengganti pencarian PROSPERO atau Cochrane.</p>'
      + '<div class="lm-actions"><button type="button" class="btn" id="lm-overlap-run">Periksa review serupa</button></div>'
      + (overlap ? '<div class="notice"><strong>' + escape(overlap.message || "") + '</strong><p class="muted thin">Kueri: ' + escape(overlap.query || "") + ' · ' + escape(dateLabel(overlap.at)) + ' · tinggi ' + escape(overlap.counts?.high ?? 0) + ' · sedang ' + escape(overlap.counts?.moderate ?? 0) + ' · rendah ' + escape(overlap.counts?.low ?? 0) + '</p></div>'
        + overlapRows + arr(overlap.errors).map(message => '<p class="notice">' + escape(message) + '</p>').join("") : '<p class="muted thin">Belum ada hasil overlap check.</p>')
      + '</section><section class="panel"><h2>Alur seleksi</h2><div id="lm-flow"></div><div><button class="btn" id="lm-screen-report">Cetak laporan seleksi</button></div></section>';
    const q = selector => root.querySelector(selector);
    q("#lm-overlap-run").onclick = event => run(async () => {
      if (pending) await save();
      const result = await json("/api/overlap-check", payload({}));
      p.rev = result.rev; p.updated = result.updated;
      p.methods.overlapCheck = result.methods.overlapCheck;
      methods.overlapCheck = result.methods.overlapCheck;
      screening(api);
      notify("Pemeriksaan kebaruan selesai.");
    }, event.currentTarget);
    q("#lm-protocol").onsubmit = async event => {
      event.preventDefault();
      const text = event.target.criteria.value.trim();
      if (!text || text === active.text) return;
      methods.protocols.push({v:methods.protocols.length ? active.v + 1 : 1, text, at:stamp()});
      if(await persist()) screening(api);
    };
    function get(paper, stage) { return methods.screen[JSON.stringify([paper.id,stage])]; }
    q("#lm-screen-report").onclick=()=>{
      const rows=papers.flatMap(paper=>["abstract","full"].flatMap(stage=>{
        const record=get(paper,stage);
        if(!record)return [];
        const status=due(record);
        const reasons=[record.resolution,...Object.values(record.votes||{})].filter(entry=>entry?.reason)
          .map(entry=>entry.reviewer+": "+entry.reason).join(" · ");
        return [[paper.title,stage==="abstract"?"Judul dan abstrak":"Teks lengkap",humanDecision[status],reasons].map(escape)];
      }));
      printReport("Laporan seleksi studi",api.p.name,table(["Artikel","Tahap","Status","Alasan"],rows));
    };
    function redraw() {
      const stage = q("#lm-stage").value, reviewer = q("#lm-reviewer").value;
      const eligible = papers.filter(p => stage === "abstract" || due(get(p,"abstract")) === "include");
      const query=q("#lm-screen-search").value.trim().toLocaleLowerCase();
      const status=q("#lm-screen-queue").value;
      const queue=eligible.filter(p=>{
        const decision=due(get(p,stage));
        return (reviewer!=="R"||decision==="conflict")&&(status==="all"||decision===status)
          &&[p.title,p.abstract,p.authors,...arr(p.tags)].some(value=>String(value||"").toLocaleLowerCase().includes(query));
      });
      const priority=q("#lm-screen-order").value==="priority"&&reviewer!=="R";
      const votes=paper=>get(paper,stage)?.votes?.[reviewer]?.vote;
      const scores=priority?screeningPriority(eligible,votes):null;
      if(scores)queue.sort((a,b)=>Number(Boolean(votes(a)))-Number(Boolean(votes(b)))||scores.get(b.id)-scores.get(a.id));
      q("#lm-priority-note").textContent=priority?(scores?"Artikel tanpa keputusan diurutkan dengan membandingkan istilah judul dan abstrak dari keputusan Anda.":"Simpan minimal satu keputusan sertakan dan satu keluarkan untuk menyusun prioritas."):"";
      q("#lm-worklist").innerHTML = !queue.length ? empty(reviewer === "R" ? "Belum ada konflik terbuka pada tahap ini." : "Belum ada artikel untuk tahap ini.") :
        '<form id="lm-vote" class="lm-form">'+field("Publikasi",'<select name="paper">'+papersOptions(queue)+'</select>')+'<div id="lm-vote-detail"></div></form>';
      const form = q("#lm-vote");
      if (form) {
        const details = () => {
          const paper = queue.find(p => String(p.id) === form.paper.value);
          const row = get(paper,stage) || {votes:{}};
          const prior = reviewer === "R" ? row.resolution : row.votes[reviewer];
          const compare = row.votes.A && row.votes.B ? table(["Penilai","Keputusan","Alasan"],["A","B"].map(id => [id,escape(humanDecision[row.votes[id].vote]),escape(row.votes[id].reason)])) : "";
          q("#lm-vote-detail").innerHTML = '<div class="lm-form"><h3>'+escape(paper.title)+'</h3>' + (paper.abstract ? '<details open><summary>Baca abstrak</summary><p class="lm-quote">'+escape(paper.abstract)+'</p></details>' : '')
            +(stage==="full"&&paper.pages?.some(Boolean)?'<div><a target="_blank" rel="noopener" href="/api/project/'+encodeURIComponent(api.p.id)+'/pdf/'+encodeURIComponent(paper.id)+'">Buka PDF asli</a></div>':"") + compare +
            field("Keputusan",'<select name="vote">'+["include","exclude",...(stage === "full" ? ["unavailable"] : [])].map(v => option(v,humanDecision[v],prior?.vote)).join("")+'</select>')+
            field("Alasan (wajib untuk eksklusi atau konflik)",'<textarea rows="2" name="reason">'+escape(prior?.reason)+'</textarea>')+
            '<div><button type="submit" class="btn primary">Simpan keputusan</button></div></div>';
        };
        form.paper.onchange = details; details();
        form.onsubmit = async event => {
          event.preventDefault();
          if (!active.text) return api.note("Simpan kriteria protokol terlebih dahulu.");
          const paper = queue.find(p => String(p.id) === form.paper.value);
          const key = JSON.stringify([paper.id,stage]), vote = form.vote.value, reason = form.reason.value.trim();
          if ((reviewer === "R" || vote !== "include") && !reason) return api.note("Masukkan alasan keputusan.");
          const row = methods.screen[key] ||= {votes:{},history:[]};
          const record = {reviewer,vote,reason,protocol_version:active.v,at:stamp()};
          row.history.push(record);
          if (reviewer === "R") row.resolution = record;
          else { row.votes[reviewer] = record; delete row.resolution; }
          const titleDecision=due(get(paper,"abstract")), fullDecision=due(get(paper,"full"));
          const rejected=titleDecision==="exclude" || (titleDecision==="include" && ["exclude","unavailable"].includes(fullDecision));
          if(rejected){
            if(!paper.excluded) paper.excluded_by_screen=true;
            paper.excluded=true;
            arr(api.p.claims).filter(claim=>claim.paper_id===paper.id||arr(claim.paper_ids).includes(paper.id)).forEach(claim=>claim.stale=true);
          }else if(paper.excluded_by_screen){paper.excluded=false;delete paper.excluded_by_screen;}
          if(await persist()) redraw();
        };
      }
      const titlePassed = papers.filter(p => due(get(p,"abstract")) === "include");
      const flows = [["Rekaman dalam pustaka", papers], ["Lolos judul dan abstrak", titlePassed],["Eksklusi judul dan abstrak",papers.filter(p => due(get(p,"abstract")) === "exclude")],...["unavailable","exclude","include"].map(v => ["Teks lengkap · "+humanDecision[v],titlePassed.filter(p => due(get(p,"full")) === v)])];
      q("#lm-flow").innerHTML = flows.map(([label,items])=>'<details><summary>'+escape(label)+' ('+items.length+')</summary><ul>'+items.map(p=>'<li>'+escape(p.title)+'</li>').join("")+'</ul></details>').join("");
    }
    q("#lm-stage").onchange = q("#lm-reviewer").onchange = q("#lm-screen-queue").onchange = q("#lm-screen-order").onchange = q("#lm-screen-search").oninput = redraw; redraw();
  }
  const tools = {
    "RoB 2":"https://www.riskofbias.info/welcome/rob-2-0-tool",
    "ROBINS-I":"https://www.riskofbias.info/welcome/home",
    "CASP":"https://casp-uk.net/casp-tools-checklists/",
    "JBI":"https://jbi.global/critical-appraisal-tools", "Lainnya":""
  };
  function appraisal(api) {
    const {root,papers,methods,persist} = api; methods.appraisals ||= [];
    root.innerHTML = '<section class="panel"><h2>Lembar critical appraisal</h2><p class="muted">Catat hasil penilaian menggunakan instrumen dan versi yang Anda pilih. Buka pedoman resminya saat menilai setiap domain.</p>' +
      (papers.length ? '<form class="lm-form" id="lm-appraise">'+field("Publikasi",'<select name="paper">'+papersOptions(papers)+'</select>')+
      '<div class="lm-grid">'+field("Instrumen",'<select name="instrument">'+Object.keys(tools).map(name=>option(name,name,null)).join("")+'</select>')+
      field("Versi atau tanggal instrumen",'<input required name="version" placeholder="Mis. versi 2019">')+'</div><div id="lm-official"></div>'+
      '<div class="lm-grid">'+field("Luaran atau fokus penilaian",'<input required name="outcome" placeholder="Mis. kualitas revisi langsung">')+
      field("Domain atau butir",'<input required name="domain" placeholder="Nama domain pada instrumen">')+'</div>'+
      field("Lokasi bukti",'<select name="source"></select>')+'<details><summary>Lihat teks sumber</summary><p id="lm-source" class="lm-quote"></p></details>'+
      field("Kutipan persis dari sumber",'<textarea rows="2" name="quote"></textarea>')+
      field("Keputusan menurut instrumen",'<input name="decision" required>')+
      field("Alasan dan keterbatasan bukti",'<textarea rows="2" name="reason" required></textarea>')+
      '<div><button class="btn primary">Simpan penilaian</button></div></form>' : empty("Tambahkan artikel sebagai sumber bukti di pustaka.")) +
      '</section><section class="panel"><h2>Riwayat penilaian</h2><div id="lm-history"></div></section>';
    const form=root.querySelector("#lm-appraise");
    function history() {
      root.querySelector("#lm-history").innerHTML = methods.appraisals.length ? table(["Artikel dan luaran","Domain","Keputusan","Bukti dan alasan"],[...methods.appraisals].reverse().map(a=>[
        escape(a.title)+"<br><small>"+escape(a.outcome)+"</small>",escape(a.instrument+" · "+a.version)+"<br>"+escape(a.domain),escape(a.decision),
        escape(a.source)+"<br>"+escape(a.quote)+"<br>"+escape(a.reason)+"<br><small>"+escape(dateLabel(a.at))+"</small>"])) +
        '<button class="btn" id="lm-export-appraisal">Ekspor penilaian JSON</button>' : empty("Penilaian yang disimpan muncul di sini.");
      const exp = root.querySelector("#lm-export-appraisal"); if(exp) exp.onclick=()=>download("litreva-appraisal.json", JSON.stringify(methods.appraisals,null,2));
    }
    if (form) {
      const current=()=>papers.find(p=>String(p.id)===form.paper.value);
      const locations=()=>sourcesOf(current());
      form.instrument.onchange=()=>{const u=tools[form.instrument.value]; root.querySelector("#lm-official").innerHTML=u?'<a href="'+u+'" target="_blank" rel="noreferrer">Buka pedoman '+escape(form.instrument.value)+'</a>':"";};
      form.source.onchange=()=>{root.querySelector("#lm-source").textContent=locations()[Number(form.source.value)]?.text || "Bukti belum ditemukan dalam dokumen.";};
      form.paper.onchange=()=>{form.source.innerHTML=option("-1","Informasi belum ditemukan",null)+locations().map((s,i)=>option(String(i),s.label,null)).join("");form.quote.value="";form.source.onchange();};
      form.instrument.onchange();form.paper.onchange();
      form.onsubmit=async event=>{
        event.preventDefault(); const src=locations()[Number(form.source.value)], quote=form.quote.value.trim();
        if(src && (!quote || !normal(src.text).includes(normal(quote)))) return api.note("Kutipan harus cocok dengan teks pada lokasi yang dipilih.");
        if(!src && quote) return api.note("Pilih lokasi untuk kutipan tersebut.");
        methods.appraisals.push({paper_id:current().id,title:current().title,instrument:form.instrument.value,version:form.version.value.trim(),domain:form.domain.value.trim(),outcome:form.outcome.value.trim(),source:src?.label||"Informasi belum ditemukan",quote,decision:form.decision.value.trim(),reason:form.reason.value.trim(),at:stamp()});
        arr(api.p.claims).filter(claim=>claim.paper_id===current().id||arr(claim.paper_ids).includes(current().id)).forEach(claim=>claim.stale=true);
        if(await persist()) history();
      };
    }
    history();
  }
  const stop = new Set(("a an the or to as is for with by and on its in at are from of this using study studies systematic review analysis meta research effect effects results during among between dan dari pada untuk atau yang dengan dalam terhadap sebagai penelitian studi hasil pengaruh sebuah suatu tinjauan menggunakan analisis").split(" "));
  const citationModes=["citation","cocitation","coupling"];
  const refID=v=>normal(v).replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/u,"");
  function paperRefs(paper,settings) {
    const raw=settings.refOverrides?.[paper.id];
    const list=typeof raw==="string"&&raw.trim()?raw.split(/[;\n]+/u):arr(paper.references);
    return [...new Set(list.map(item=>refID(typeof item==="string"?item:item?.DOI||item?.doi||"")).filter(Boolean))];
  }
  function referenceNetwork(papers,settings) {
    const keys=new Map(papers.map(p=>[p.id,p.doi?refID(p.doi):p.id])), lists=new Map(), nodeIds=new Map(), links=new Map(), owners=new Map();
    function node(label,id){if(!nodeIds.has(label))nodeIds.set(label,new Set());nodeIds.get(label).add(id);}
    function link(a,b,from,detail){
      if(a===b)return;
      let pair=[a,b]; if(settings.mode!=="citation") pair.sort();
      const key=JSON.stringify(pair); if(!links.has(key))links.set(key,{a:pair[0],b:pair[1],weight:0,papers:new Set(),details:[]});
      const e=links.get(key);e.weight++;from.forEach(id=>e.papers.add(id));if(detail)e.details.push(detail);
    }
    for(const p of papers){
      const refs=paperRefs(p,settings);lists.set(p.id,refs);
      if(refs.length>500 && settings.mode==="cocitation")throw Error("Daftar referensi satu artikel melampaui kapasitas pemetaan co-citation lokal (500 referensi). Pilih koleksi lebih kecil atau bangun peta sitasi langsung.");
      for(const r of refs){if(!owners.has(r))owners.set(r,[]);owners.get(r).push(p.id);}
      const source=keys.get(p.id);
      if(settings.mode==="citation"&&refs.length) node(source,p.id);
      for(let i=0;i<refs.length;i++){
        const r=refs[i];
        if(settings.mode==="coupling")continue;
        node(r,p.id);
        if(settings.mode==="citation")link(source,r,[p.id]);
        else for(let j=i+1;j<refs.length;j++)link(r,refs[j],[p.id]);
      }
    }
    if(settings.mode==="coupling")for(const [ref,ids] of owners){
      for(let i=0;i<ids.length;i++){
        const a=keys.get(ids[i]);
        for(let j=i+1;j<ids.length;j++){
          const b=keys.get(ids[j]);node(a,ids[j]);node(b,ids[i]);link(a,b,[ids[i],ids[j]],ref);
        }
      }
    }
    const nodes=[...nodeIds].filter(([,ids])=>ids.size>=settings.minimum).map(([label,ids])=>({label,count:ids.size,papers:[...ids]})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
    const valid=new Set(nodes.map(n=>n.label));
    return {source:"Litreva",version:1,created:stamp(),settings,corpus:papers.map(p=>({id:p.id,title:p.title,year:p.year})),members:Object.fromEntries(lists),coverage:[...lists.values()].filter(items=>items.length).length,nodes,
      edges:[...links.values()].filter(e=>valid.has(e.a)&&valid.has(e.b)).map(e=>({...e,papers:[...e.papers]})).sort((a,b)=>b.weight-a.weight||a.a.localeCompare(b.a)||a.b.localeCompare(b.b))};
  }
  function network(papers,settings) {
    if(citationModes.includes(settings.mode))return referenceNetwork(papers,settings);
    const aliases=new Map();
    for(const line of String(settings.aliases||"").split(/\n/u)) {
      const [left,right]=line.split("=").map(normal); if(left && right) aliases.set(left,right);
    }
    const nodes=new Map(), edges=new Map(), members={};
    for(const paper of papers) {
      let raw;
      if(settings.mode==="authors") raw=String(paper.authors||"").split(/\s*;\s*|\s+and\s+|\s+dan\s+/u);
      else {
        const custom=settings.terms?.[paper.id];
        const metadata=Array.isArray(paper.keywords)?paper.keywords:String(paper.keywords||"").split(/[,;]/u).filter(Boolean);
        raw=typeof custom==="string"&&custom.trim()?custom.split(";"):metadata.length?metadata:words(paper.title).map(x=>x.word).filter(x=>!stop.has(x));
      }
      const list=[...new Set(raw.map(normal).filter(Boolean).map(x=>aliases.get(x)||x))].sort();
      members[paper.id]=list;
      for(const t of list) {if(!nodes.has(t)) nodes.set(t,[]); nodes.get(t).push(paper.id);}
      for(let a=0;a<list.length;a++) for(let b=a+1;b<list.length;b++) {
        const id=JSON.stringify([list[a],list[b]]);
        if(!edges.has(id)) edges.set(id,[]); edges.get(id).push(paper.id);
      }
    }
    const keep=[...nodes.keys()].filter(term=>nodes.get(term).length>=settings.minimum).sort((a,b)=>nodes.get(b).length-nodes.get(a).length||a.localeCompare(b));
    const valid=new Set(keep);
    return {source:"Litreva",version:1,created:stamp(),settings,corpus:papers.map(p=>({id:p.id,title:p.title,year:p.year})),members,
      nodes:keep.map(label=>({label,count:nodes.get(label).length,papers:nodes.get(label)})),
      edges:[...edges].map(([key,ids])=>{const [a,b]=JSON.parse(key);
        const weight=settings.counting==="fractional"?ids.reduce((sum,id)=>sum+1/(members[id].length-1),0):ids.length;
        return {a,b,weight,papers:ids};}).filter(e=>valid.has(e.a)&&valid.has(e.b)).sort((a,b)=>b.weight-a.weight||a.a.localeCompare(b.a)||a.b.localeCompare(b.b))};
  }
  function normalizeNetwork(graph,method) {
    if(!["association","cosine"].includes(method))return graph;
    const degree=new Map();
    for(const {a,b,weight} of graph.edges){
      degree.set(a,(degree.get(a)||0)+weight);
      degree.set(b,(degree.get(b)||0)+weight);
    }
    const gross=[...degree.values()].reduce((sum,value)=>sum+value,0);
    return {...graph,edges:graph.edges.map(edge=>{
      const a=degree.get(edge.a),b=degree.get(edge.b);
      const weight=method==="association"?edge.weight*gross/(a*b):edge.weight/Math.sqrt(a*b);
      return {...edge,weight:Number.isFinite(weight)&&weight>0?weight:edge.weight};
    })};
  }
  function clusterNetwork(graph,resolution=1) {
    const neighbors=new Map(graph.nodes.map(node=>[node.label,new Map()]));
    for(const {a,b,weight} of graph.edges){
      if(!neighbors.has(a)||!neighbors.has(b)||!Number.isFinite(weight)||weight<=0)continue;
      for(const [from,to] of [[a,b],[b,a]]){
        const adjacent=neighbors.get(from);
        adjacent.set(to,(adjacent.get(to)||0)+weight);
      }
    }
    const degree=new Map([...neighbors].map(([name,adjacent])=>[name,[...adjacent.values()].reduce((a,b)=>a+b,0)]));
    const fullWeight=[...degree.values()].reduce((a,b)=>a+b,0);
    const assignment=new Map(graph.nodes.map((node,index)=>[node.label,index]));
    const totals=graph.nodes.map(node=>degree.get(node.label));
    if(fullWeight)for(let pass=0;pass<12;pass++){
      let moved=false;
      for(const node of graph.nodes){
        const source=assignment.get(node.label),d=degree.get(node.label);
        if(!d)continue;
        totals[source]-=d;
        const strengths=new Map();
        for(const [neighbor,weight] of neighbors.get(node.label)){
          const group=assignment.get(neighbor);
          strengths.set(group,(strengths.get(group)||0)+weight);
        }
        const score=group=>(strengths.get(group)||0)-resolution*d*totals[group]/fullWeight;
        let target=source;
        for(const group of strengths.keys())if(score(group)>score(target)+1e-9)target=group;
        totals[target]+=d;
        if(target!==source){assignment.set(node.label,target);moved=true;}
      }
      if(!moved)break;
    }
    const ordered=new Map();
    return new Map([...assignment].map(([label,group])=>{
      if(!ordered.has(group))ordered.set(group,ordered.size+1);
      return [label,ordered.get(group)];
    }));
  }
  function vosFiles(graph,groups){
    const ids=new Map(graph.nodes.map((node,index)=>[node.label,index+1]));
    const clusters=new Set(groups.values()).size<=1000;
    const map=[["id","label",...(clusters?["cluster"]:[]),"weight<Documents>"].join("\t")];
    for(const node of graph.nodes){
      const label=String(node.label).replace(/[\r\n\t]+/g," ").replace(/"/g,'""');
      map.push([ids.get(node.label),'"'+label+'"',...(clusters?[groups.get(node.label)]:[]),node.count].join("\t"));
    }
    const links=new Map();
    for(const edge of graph.edges){
      const a=ids.get(edge.a),b=ids.get(edge.b);
      if(!a||!b||a===b||!Number.isFinite(edge.weight)||edge.weight<=0)continue;
      const link=[Math.min(a,b),Math.max(a,b)].join("\t");
      links.set(link,(links.get(link)||0)+edge.weight);
    }
    return {map:map.join("\n")+"\n",network:[...links].map(([link,value])=>link+"\t"+value).join("\n")+"\n"};
  }
  function vosViewerData(graph){
    const ids=new Map(graph.nodes.map((node,index)=>[node.label,index+1]));
    const years=new Map(graph.corpus.map(record=>[record.id,Number(record.year)]));
    const items=graph.nodes.map(node=>{
      const dates=node.papers.map(id=>years.get(id)).filter(year=>Number.isFinite(year)&&year>0);
      return {id:ids.get(node.label),label:node.label,weights:{Documents:node.count},
        ...(dates.length?{scores:{"Avg. pub. year":dates.reduce((a,b)=>a+b,0)/dates.length}}:{})};
    });
    const links=new Map();
    for(const edge of graph.edges){
      const a=ids.get(edge.a),b=ids.get(edge.b);
      if(!a||!b||a===b||!Number.isFinite(edge.weight)||edge.weight<=0)continue;
      const source_id=Math.min(a,b),target_id=Math.max(a,b),key=source_id+":"+target_id;
      links.set(key,{source_id,target_id,strength:(links.get(key)?.strength||0)+edge.weight});
    }
    return {network:{items,links:[...links.values()]}};
  }
  function readVosFiles(mapText,networkText){
    const lines=value=>String(value||"").replace(/^\uFEFF/,"").split(/\r?\n/).filter(line=>line.trim());
    const map=lines(mapText), links=lines(networkText);
    const split=line=>line.split("\t").map(value=>value.trim().replace(/^"(.*)"$/,"$1").replace(/""/g,'"'));
    const heading=split(map.shift()||"").map(value=>value.toLowerCase());
    const columns=["id","label","weight<documents>","cluster"].map(value=>heading.indexOf(value));
    if(columns[0]<0||columns[1]<0||!map.length||map.length>10000||links.length>150000)
      throw Error("Gunakan map TSV berkolom id dan label, maksimal 10.000 simpul dan 150.000 hubungan.");
    const names=new Map(), seen=new Set();
    const nodes=map.map(line=>{
      const parts=split(line),id=parts[columns[0]],label=parts[columns[1]];
      if(!id||!label||names.has(id)||seen.has(label))throw Error("ID dan label simpul harus terisi dan unik.");
      names.set(id,label);seen.add(label);
      const count=Number(parts[columns[2]]??1),cluster=Number(parts[columns[3]]);
      return {label,count:Number.isFinite(count)&&count>=0?count:1,papers:[],
        cluster:Number.isInteger(cluster)&&cluster>=1&&cluster<=1000?cluster:undefined};
    });
    const edges=links.map(line=>{
      const [source,target,value]=split(line),a=names.get(source),b=names.get(target),weight=Number(value??1);
      if(!a||!b||a===b||!Number.isFinite(weight)||weight<=0)throw Error("ID atau bobot hubungan VOSviewer tidak valid.");
      return {a,b,weight,papers:[]};
    });
    return {source:"VOSviewer TSV",version:1,created:stamp(),settings:{mode:"imported"},corpus:[],nodes,edges};
  }
  function networkPositions(nodes,edges){
    const target=new Map(nodes.map((node,index)=>{
      const angle=index*2.399963229728653,r=20+125*Math.sqrt(index/Math.max(1,nodes.length));
      return [node.label,{x:240+r*Math.cos(angle),y:155+r*.7*Math.sin(angle)}];
    }));
    const points=[...target.values()];
    for(let i=0;i<64;i++){
      const movement=new Map(points.map(point=>[point,{x:(240-point.x)*.018,y:(155-point.y)*.018}]));
      function move(a,b,strength,dist){
        const dx=(b.x-a.x)/dist*strength,dy=(b.y-a.y)/dist*strength;
        movement.get(a).x+=dx;movement.get(a).y+=dy;
        movement.get(b).x-=dx;movement.get(b).y-=dy;
      }
      for(let a=0;a<points.length;a++)for(let b=a+1;b<points.length;b++){
        const dist=Math.max(2,Math.hypot(points[b].x-points[a].x,points[b].y-points[a].y));
        move(points[a],points[b],-Math.min(12,900/(dist*dist)),dist);
      }
      for(const edge of edges){
        const a=target.get(edge.a),b=target.get(edge.b);
        const dist=Math.max(2,Math.hypot(b.x-a.x,b.y-a.y));
        move(a,b,(dist-46)*.018*Math.min(3,Math.log2(1+edge.weight)),dist);
      }
      for(const point of points){
        const change=movement.get(point);
        point.x=Math.max(30,Math.min(450,point.x+Math.max(-12,Math.min(12,change.x))));
        point.y=Math.max(28,Math.min(290,point.y+Math.max(-12,Math.min(12,change.y))));
      }
    }
    return target;
  }
  function spatialDensity(nodes,points){
    const grid=[];
    for(let y=0;y<310;y+=10)for(let x=0;x<480;x+=10){
      const weight=nodes.reduce((sum,node)=>{
        const center=points.get(node.label);
        return sum+node.count*Math.exp(-((center.x-x-5)**2+(center.y-y-5)**2)/1250);
      },0);
      grid.push({x,y,weight});
    }
    const peak=Math.max(1,...grid.map(cell=>cell.weight));
    return grid.filter(cell=>cell.weight/peak>.025).map(({x,y,weight})=>{
      const ratio=Math.sqrt(weight/peak);
      return '<rect x="'+x+'" y="'+y+'" width="10" height="10" fill="hsl('+Math.round(205-155*ratio)
        +' 75% '+Math.round(87-22*ratio)+'%)" opacity="'+ratio.toFixed(3)+'"/>';
    }).join("");
  }
  function maps(api) {
    const {root,papers,methods,persist}=api;
    const config=methods.mapConfig||{mode:"keywords",minimum:1,aliases:"",terms:{}};
    root.innerHTML='<section class="panel"><h2>Jaringan koleksi</h2><p class="muted">Setiap artikel menyumbang satu hitungan per istilah dan per pasangan. Jika kata kunci kosong, istilah diambil dari judul.</p><form class="lm-form" id="lm-map-form"><div class="lm-grid">'+
      field("Jenis hubungan",'<select name="mode">'+Object.entries({keywords:"Kemunculan istilah bersama",authors:"Penulis bersama",citation:"Sitasi langsung",cocitation:"Karya yang dikutip bersama",coupling:"Karya yang berbagi referensi"}).map(([k,l])=>option(k,l,config.mode)).join("")+'</select>')+
      field("Minimum artikel per simpul",'<input type="number" min="1" step="1" name="minimum" required value="'+escape(config.minimum)+'">')
      +field("Pembobotan istilah dan penulis",'<select name="counting">'+option("full","Penuh · 1 per pasangan",config.counting||"full")+option("fractional","Fraksional · 1/(jumlah anggota − 1)",config.counting)+'</select>')+'</div>'+
      '<div class="lm-grid">'+field("Normalisasi tata letak dan klaster",'<select name="normalization">'
        +Object.entries({raw:"Bobot asli",association:"Association strength",cosine:"Kosinus"}).map(([key,label])=>option(key,label,config.normalization||"raw")).join("")+'</select>')
      +field("Resolusi klaster",'<input name="resolution" type="number" min="0.1" max="4" step="0.1" value="'+escape(config.resolution||1)+'" required>')+'</div>'+
      '<details><summary>Bersihkan istilah</summary>'+field("Satu sinonim per baris · istilah lama = istilah baku",'<textarea rows="3" name="aliases">'+escape(config.aliases)+'</textarea>')+
      papers.map((p,i)=>field(p.title,'<input name="terms'+i+'" value="'+escape(config.terms?.[p.id])+'" placeholder="Kata kunci dipisahkan titik koma">')).join("")+
      '</details><details><summary>Daftar DOI yang dikutip per artikel</summary><p class="muted">Data referensi diperlukan untuk peta sitasi. Isi DOI dipisah titik koma untuk melengkapi data dari sumber.</p>'+
      papers.map((p,i)=>field(p.title,'<textarea rows="2" name="refs'+i+'">'+escape(config.refOverrides?.[p.id]||paperRefs(p,{}).join("; "))+'</textarea>')).join("")+
      '</details><div class="lm-actions"><button class="btn primary">Hitung jaringan</button><button class="btn" name="vos" value="open">Hitung dan buka VOSviewer Online</button></div></form></section>'
      +'<section class="panel"><details><summary>Impor map dan network VOSviewer</summary><form id="lm-vos-import" class="lm-form">'
      +field("Map TSV",'<input type="file" name="map" accept=".txt,.tsv" required>')
      +field("Network TSV",'<input type="file" name="network" accept=".txt,.tsv" required>')
      +'<div><button class="btn" type="submit">Impor jaringan</button></div></form></details></section><section class="panel" id="lm-graph"></section>';
    const form=root.querySelector("#lm-map-form");
    function draw(graph, display="network",focus="") {
      const area=root.querySelector("#lm-graph");
      if(!graph){area.innerHTML=empty("Hitung jaringan dari pustaka proyek untuk melihat hubungan antarartikel.");return;}
      const savedIds=new Set(graph.corpus.map(record=>record.id));
      const corpusChanged=graph.source==="Litreva"&&(savedIds.size!==papers.length||papers.some(paper=>!savedIds.has(paper.id)));
      const neighborhood=new Set([focus]);
      if(focus)for(const edge of graph.edges){
        if(edge.a===focus)neighborhood.add(edge.b);
        if(edge.b===focus)neighborhood.add(edge.a);
      }
      const shown=graph.nodes.filter(node=>!focus||neighborhood.has(node.label)).slice(0,60);
      const focused=focus&&graph.nodes.find(node=>node.label===focus);
      if(focused&&!shown.includes(focused)){if(shown.length===60)shown.pop();shown.unshift(focused);}
      const visible=new Set(shown.map(node=>node.label));
      const normalized=normalizeNetwork(graph,graph.settings.normalization);
      const shownEdges=normalized.edges.filter(edge=>visible.has(edge.a)&&visible.has(edge.b));
      const xy=networkPositions(shown,shownEdges);
      const groups=graph.nodes.every(node=>node.cluster)
        ?new Map(graph.nodes.map(node=>[node.label,node.cluster])):clusterNetwork(normalized,graph.settings.resolution||1);
      const directed=graph.settings.mode==="citation";
      const years=new Map(graph.corpus.map(record=>[record.id,Number(record.year)||null]));
      const yearValues=[...years.values()].filter(Boolean);
      const earliest=Math.min(...yearValues),latest=Math.max(...yearValues);
      const maxCount=Math.max(1,...shown.map(n=>n.count));
      function appearance(node) {
        if(display==="density") return {color:"#374151",size:3+4*Math.sqrt(node.count/maxCount),opacity:.9};
        if(display==="year") {
          const known=node.papers.map(id=>years.get(id)).filter(Boolean);
          const avg=known.length?known.reduce((a,b)=>a+b)/known.length:null;
          const fraction=avg===null?0:(avg-earliest)/(latest-earliest||1);
          return {color:avg===null?"#7c8580":"hsl("+Math.round(218-165*fraction)+" 58% 44%)",size:8,opacity:1,avg};
        }
        return {color:"hsl("+Math.round((groups.get(node.label)*137.5)%360)+" 64% 43%)",size:Math.min(12,4+Math.sqrt(node.count)*2),opacity:1};
      }
      const svg=shown.length?'<svg viewBox="0 0 480 310" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Peta bibliometrik" font-family="'+litrevaFontFamily()+'">'+(directed?'<defs><marker id="lm-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8" fill="#779b91"/></marker></defs>':'')+
        (display==="density"?spatialDensity(shown,xy):shownEdges.map(e=>{const a=xy.get(e.a),b=xy.get(e.b),d=Math.hypot(b.x-a.x,b.y-a.y)||1;const x=directed?b.x-12*(b.x-a.x)/d:b.x,y=directed?b.y-12*(b.y-a.y)/d:b.y;return '<line x1="'+a.x+'" y1="'+a.y+'" x2="'+x+'" y2="'+y+'" stroke="#a4bfb5" '+(directed?'marker-end="url(#lm-arrow)" ':'')+'stroke-width="'+Math.min(5,0.65+Math.log2(1+e.weight))+'"/>';}).join(""))+
        shown.map(n=>{const {x,y}=xy.get(n.label),a=appearance(n);return '<g><title>'+escape(n.label+" · "+n.count+" artikel"+(a.avg?" · "+a.avg.toFixed(1):""))+'</title><circle cx="'+x+'" cy="'+y+'" r="'+a.size+'" fill="'+a.color+'" opacity="'+a.opacity+'"/><text x="'+x+'" y="'+(y-a.size-3)+'" fill="currentColor" font-size="10" text-anchor="middle">'+escape(n.label.slice(0,20))+'</text></g>';}).join("")+'</svg>':"";
      const titles=new Map(graph.corpus.map(p=>[p.id,p.title]));
      const list=ids=>'<details><summary>'+ids.length+' artikel</summary><ul>'+ids.map(id=>'<li>'+escape(titles.get(id))+'</li>').join("")+'</ul></details>';
      area.innerHTML='<h2>Hasil pemetaan</h2><p class="muted">'+graph.nodes.length+' simpul · '+graph.edges.length+' hubungan · '+graph.corpus.length+' artikel · '+escape(dateLabel(graph.created))+'</p>'
        +'<p class="muted">Korpus ini terdiri dari '+graph.corpus.length+' rekaman yang digunakan saat peta dihitung. Periksa daftar korpus dan kelengkapan metadata sebelum menafsirkan jaringan.</p>'
        +(graph.settings.aliases?'<details><summary>Thesaurus yang diterapkan</summary><pre>'+escape(graph.settings.aliases)+'</pre></details>':'')
        +(corpusChanged?'<p class="notice">Koleksi proyek berubah. Klik Hitung dan buka VOSviewer Online untuk memakai referensi terbaru.</p>':'')
        +(graph.nodes.length?'<div class="lm-actions"><button class="btn" id="lm-vos-open" aria-controls="lm-vos-view">Buka VOSviewer Online</button><button class="btn" id="lm-vos-json">Ekspor JSON VOSviewer</button></div><div id="lm-vos-view"></div>':'')
        +'<div class="lm-grid">'+field("Tampilan peta",'<select id="lm-map-display">'+Object.entries({network:"Jaringan dan klaster",year:"Overlay tahun rata-rata",density:"Kepadatan spasial"}).map(([k,v])=>option(k,v,display)).join("")+'</select>')
        +field("Fokus simpul",'<select id="lm-map-focus"><option value="">Semua simpul</option>'+graph.nodes.map(node=>option(node.label,node.label,focus)).join("")+'</select>')+'</div>'
        +(display==="year"?'<p class="muted">Biru lebih lama, kuning lebih baru, abu-abu tanpa tahun.</p>':display==="density"?'<p class="muted">Warna menghangat di area yang memiliki lebih banyak simpul atau artikel.</p>':'<p class="muted">Warna menunjukkan kelompok berdasarkan kekuatan hubungan.</p>')+svg+
        (graph.coverage!==undefined?'<p class="muted">'+graph.coverage+' dari '+graph.corpus.length+' artikel memiliki daftar referensi. '+escape({citation:"Pasangan dibaca dari artikel sumber ke karya yang dikutip.",cocitation:"Bobot menghitung jumlah artikel yang mengutip kedua karya.",coupling:"Bobot menghitung jumlah referensi bersama dua artikel."}[graph.settings.mode])+'</p>':'')+
        (graph.nodes.length?'<h3>Simpul</h3>'+table(["Simpul","Klaster","Kontribusi"],graph.nodes.map(n=>[escape(n.label),groups.get(n.label),list(n.papers)])):empty("Tidak ada simpul yang memenuhi ambang."))+
        (graph.edges.length?'<h3>Hubungan</h3>'+table(["Pasangan","Bobot","Sumber"],graph.edges.slice(0,250).map(e=>[escape(e.a+(graph.settings.mode==="citation"?" → ":" / ")+e.b),Number(e.weight.toFixed(5)).toString(),list(e.papers)+(e.details?.length?'<details><summary>Referensi bersama</summary>'+escape(e.details.join(", "))+'</details>':"")])):"")+
        '<p class="muted">Gambar menampilkan hingga 60 simpul dan tabel memuat hingga 250 hubungan. Berkas VOSviewer memuat seluruh jaringan dengan bobot pasangan dua arah.</p><div class="lm-actions"><button class="btn" id="lm-graph-json">Ekspor jaringan JSON</button>'
        +(svg?'<button class="btn" id="lm-graph-svg">Unduh gambar SVG</button><button class="btn" id="lm-vos-map">Ekspor map VOSviewer</button><button class="btn" id="lm-vos-network">Ekspor network VOSviewer</button>'
          +'<button class="btn" id="lm-graph-manuscript">Tambahkan peta ke manuskrip</button>':'')+'</div>';
      area.querySelector("#lm-map-display").onchange=event=>draw(graph,event.target.value,focus);
      area.querySelector("#lm-map-focus").onchange=event=>draw(graph,display,event.target.value);
      area.querySelector("#lm-graph-json").onclick=()=>download("litreva-jaringan.json",JSON.stringify({...graph,display,clusters:Object.fromEntries(groups)},null,2));
      if(graph.nodes.length){
        area.querySelector("#lm-vos-open").onclick=()=>{
          const outlet=area.querySelector("#lm-vos-view");
          const frame=document.createElement("iframe");
          frame.title="VOSviewer Online";
          frame.className="lm-vos-frame";
          frame.allowFullscreen=true;
          frame.addEventListener("load",()=>frame.contentWindow.postMessage({type:"litreva-vos-network",corpus:vosViewerData(graph)},location.origin),{once:true});
          frame.src="./vosviewer.html";
          outlet.replaceChildren(frame);
          outlet.scrollIntoView({block:"nearest"});
        };
        area.querySelector("#lm-vos-json").onclick=()=>download("litreva-vosviewer.json",JSON.stringify(vosViewerData(graph),null,2));
      }
      if(svg) area.querySelector("#lm-graph-svg").onclick=()=>download("litreva-jaringan.svg",svg,"image/svg+xml");
      if(svg){
        area.querySelector("#lm-graph-manuscript").onclick=event=>{
          if(corpusChanged)return notify("Hitung kembali peta dengan pustaka terbaru.");
          const caption="Bibliometrik · "+graph.settings.mode+" · "+graph.corpus.length+" publikasi · "+graph.nodes.length+" simpul · "+graph.edges.length+" hubungan";
          storeManuscriptFigure("bibliometrics",caption,svg,event.currentTarget);
        };
        area.querySelector("#lm-vos-map").onclick=()=>download("litreva-vos-map.txt",vosFiles(graph,groups).map,"text/plain");
        area.querySelector("#lm-vos-network").onclick=()=>download("litreva-vos-network.txt",vosFiles(graph,groups).network,"text/plain");
      }
    }
    form.calculateNetwork=async()=>{
      if(!papers.length)throw Error("Tambahkan publikasi ke Pustaka sebelum menghitung jaringan.");
      const settings={mode:form.mode.value,counting:citationModes.includes(form.mode.value)?"full":form.counting.value,minimum:Number(form.minimum.value),
        normalization:form.normalization.value,resolution:Number(form.resolution.value),
        aliases:form.aliases.value,terms:Object.fromEntries(papers.map((p,i)=>[p.id,form.elements.namedItem("terms"+i).value])),refOverrides:Object.fromEntries(papers.map((p,i)=>[p.id,form.elements.namedItem("refs"+i).value]))};
      for(const line of settings.aliases.split("\n").filter(x=>x.trim())) if(line.split("=").length!==2 || line.split("=").some(x=>!x.trim())) throw Error("Gunakan format sinonim: istilah lama = istilah baku.");
      const result=network(papers,settings);
      const previousGraph=methods.graph, previousConfig=methods.mapConfig;
      methods.mapConfig=settings; methods.graph=result;
      if(!await persist()){
        methods.graph=previousGraph;methods.mapConfig=previousConfig;
        throw Error("Jaringan bibliometrik belum tersimpan.");
      }
      draw(result);
      return result;
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      try{
        await form.calculateNetwork();
        if(event.submitter?.name==="vos")root.querySelector("#lm-vos-open")?.click();
      }catch(error){api.note(error.message);}
    };
    root.querySelector("#lm-vos-import").onsubmit=async event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget),map=data.get("map"),links=data.get("network");
      const button=event.submitter;
      button.disabled=true;
      try{
        if(map.size+links.size>16*1024*1024)throw Error("Kedua berkas TSV bersama-sama dibatasi 16 MB.");
        const imported=readVosFiles(await map.text(),await links.text());
        const old=methods.graph;
        methods.graph=imported;
        if(await persist())draw(imported);
        else methods.graph=old;
      }catch(error){api.note(error.message);}
      finally{button.disabled=false;}
    };
    const toggleCounting=()=>{form.counting.disabled=citationModes.includes(form.mode.value);};
    form.mode.onchange=toggleCounting;
    toggleCounting();
    draw(methods.graph);
  }
  function inspectSimilarity(text,corpus,width,skipQuotes,skipRefs,excludedPhrases=[]) {
    // Position markers are kept in the original draft. Ignored ranges split passages.
    const ref=skipRefs?text.search(/^\s*(?:#{1,6}\s*)?(?:daftar pustaka|referensi|references|bibliography)\s*:?\s*$/imu):-1;
    const content=ref<0?text:text.slice(0,ref), all=words(content), ranges=skipQuotes?[...content.matchAll(/"[^"]*"|“[^”]*”|‘[^’]*’/gu)].map(m=>[m.index,m.index+m[0].length]):[];
    let rangeIndex=0;
    const ignored=all.map(token=>{while(ranges[rangeIndex]&&ranges[rangeIndex][1]<=token.s) rangeIndex++; const r=ranges[rangeIndex];return !!r&&token.s<r[1]&&token.e>r[0];});
    for(const phrase of excludedPhrases){
      const tokens=words(phrase).map(t=>t.word);
      if(!tokens.length)continue;
      for(let i=0;i<=all.length-tokens.length;i++)if(tokens.every((t,k)=>all[i+k].word===t)){
        for(let k=i;k<i+tokens.length;k++)ignored[k]=true;
      }
    }
    const target=new Map();
    const gram=(tokens,i)=>tokens.slice(i,i+width).map(t=>t.word).join(" ");
    for(let i=0;i<=all.length-width;i++){
      if(ignored.slice(i,i+width).some(Boolean))continue;
      const key=gram(all,i);if(!target.has(key))target.set(key,[]);target.get(key).push(i);
    }
    const marked=new Set(), matches=[], coverage=[];
    for(const paper of corpus){
      const sources=sourcesOf(paper);
      if(!sources.length)continue;
      coverage.push({id:paper.id,title:paper.title});
      for(const source of sources){
        const tokens=words(source.text), found=new Map(), visited=new Set();
        for(let i=0;i<=tokens.length-width;i++){
          const phrase=gram(tokens,i), hits=target.get(phrase);if(!hits||visited.has(phrase))continue;
          visited.add(phrase);
          for(const at of hits){
            for(let k=at;k<at+width;k++)marked.add(k);
            if(!found.has(at))found.set(at,i);
          }
        }
        const starts=[...found.keys()].sort((a,b)=>a-b);
        for(let j=0;j<starts.length;j++){
          const start=starts[j], original=found.get(start);let last=start;
          while(j+1<starts.length&&starts[j+1]===last+1&&found.get(starts[j+1])===original+(starts[j+1]-start))last=starts[++j];
          matches.push({paper_id:paper.id,title:paper.title,location:source.label,excerpt:content.slice(all[start].s,all[last+width-1].e),source:source.text.slice(tokens[original].s,tokens[original+(last-start)+width-1].e),start:all[start].s,end:all[last+width-1].e});
        }
      }
    }
    const total=ignored.filter(x=>!x).length;
    return {total,matched:marked.size,percentage:total&&coverage.length?100*marked.size/total:null,matches,coverage,width,skipQuotes,skipRefs,excludedPhrases,created:stamp()};
  }
  function similarity(api) {
    const {root,p,papers,methods,persist}=api;
    root.innerHTML='<section class="panel"><h2>Tes Plagiasi</h2><p class="muted">Bandingkan naskah dengan abstrak dan halaman PDF dari pustaka proyek. Periksa kutipan dan atribusi sebelum menilai setiap kecocokan.</p><form class="lm-form" id="lm-sim">'+
      field("Naskah yang diperiksa",'<textarea required rows="6" name="draft" placeholder="Tempel naskah atau gunakan teks dari editor">'+escape(p.draft)+'</textarea>')+
      field("Panjang frasa identik minimum (kata)",'<input type="number" min="3" max="30" required name="width" value="8">')+
      '<label class="lm-check"><input type="checkbox" name="quotes">Kecualikan kutipan berpetik ganda atau petik melengkung</label><label class="lm-check"><input type="checkbox" name="refs" checked>Kecualikan bagian daftar pustaka</label>'+
      field("Frasa yang dikecualikan, satu per baris",'<textarea name="phrases" rows="2" placeholder="Misalnya nama institusi"></textarea>')+
      '<div><button class="btn primary">Periksa kemiripan</button></div></form></section><section class="panel" id="lm-matches"></section>'
      +'<section class="panel"><h2>PlagCheck</h2><p class="muted">Periksa naskah yang sama terhadap korpus PlagCheck melalui Litreva. Pemuatan pertama dapat memerlukan beberapa menit.</p>'
      +'<form id="lm-plagcheck" class="lm-form"><label class="lm-check"><input type="checkbox" name="semantic">Aktifkan mode semantik dengan model embedding Litreva</label>'
      +'<label class="lm-check" id="lm-plag-provider" hidden><input type="checkbox" name="providerConsent">Izinkan pengiriman teks naskah dan cuplikan korpus ke penyedia embedding yang dikonfigurasi di Home. Indeks korpus pertama dapat memerlukan kuota tambahan.</label>'
      +'<label class="lm-check"><input type="checkbox" name="citations" checked>Keluarkan sitasi dan kutipan dengan filter PlagCheck</label>'
      +'<label class="lm-check"><input type="checkbox" required>Izinkan pemeriksaan naskah dengan PlagCheck</label>'
      +'<div><button class="btn primary">Jalankan PlagCheck</button></div></form><div class="lm-form" id="lm-plagcheck-output" aria-live="polite"></div></section>';
    const form=root.querySelector("#lm-sim");
    const plagForm=root.querySelector("#lm-plagcheck"), plagOutput=root.querySelector("#lm-plagcheck-output");
    const mode=plagForm.elements.semantic, providerConsent=plagForm.elements.providerConsent;
    const providerLabel=root.querySelector("#lm-plag-provider");
    mode.onchange=()=>{
      providerLabel.hidden=!mode.checked;
      providerLabel.style.display=mode.checked?"":"none";
      providerConsent.required=mode.checked;
      providerConsent.checked=false;
    };
    mode.onchange();
    plagForm.onsubmit=event=>{
      event.preventDefault();
      run(async()=>{
        plagOutput.textContent="PlagCheck sedang memeriksa naskah…";
        try {
          const result=await json("/api/plagcheck",{id:p.id,rev:p.rev,text:form.draft.value,consent:true,
            semantic:mode.checked,provider_consent:providerConsent.checked,strip_citations:plagForm.elements.citations.checked});
          const rows=result.matches.map(match=>{
            const url=safeURL(match.source_url);
            const source=escape(match.source_title||"Sumber tanpa judul");
            return ["<mark>"+escape(match.query_text)+"</mark>",escape(match.matched_text),
              (url?'<a href="'+escape(url)+'" target="_blank" rel="noreferrer">'+source+'</a>':source)+" · "+escape(match.source_type)];
          });
          const report='<h3>Hasil PlagCheck</h3><p>Skor mesin '+escape((result.score*100).toLocaleString("id-ID",{maximumFractionDigits:1}))+'%</p>'
            +'<p>'+result.flagged_paragraphs+' / '+result.total_paragraphs+' paragraf ditandai · '+result.corpus_size+' dokumen pembanding · '
            +(result.semantic?"Mode semantik":"Mode cepat")+'</p><p>'+rows.length+' / '+result.match_count+' kecocokan ditampilkan. Periksa sumber dan atribusi untuk setiap temuan.</p>'
            +'<p class="muted">Diperiksa '+escape(dateLabel(result.checked_at))+' · cakupan korpus lokal PlagCheck.</p>'
            +(rows.length?table(["Bagian naskah","Teks pembanding","Sumber"],rows):empty("PlagCheck tidak mengembalikan kecocokan."));
          plagOutput.innerHTML=report+'<div class="actions"><button id="plag-json" class="btn">Ekspor hasil JSON</button><button id="plag-pdf" class="btn">Ekspor hasil PDF</button></div>';
          plagOutput.querySelector("#plag-json").onclick=()=>download("litreva-plagcheck.json",JSON.stringify(result,null,2));
          plagOutput.querySelector("#plag-pdf").onclick=()=>printReport("Laporan PlagCheck",p.name,report);
        }catch(error){plagOutput.textContent=error.message;}
      },event.submitter);
    };
    function draw(r){
      const area=root.querySelector("#lm-matches");
      if(!r){area.innerHTML=empty("Hasil kecocokan akan menampilkan kutipan dan lokasi sumber.");return;}
      area.innerHTML='<h2>Laporan kemiripan lokal</h2>'+(r.percentage===null?empty(r.total?"Tidak ada teks sumber pembanding yang dapat diperiksa.":"Tidak ada teks naskah yang dapat diperiksa."):'<p class="lm-score">'+r.percentage.toLocaleString("id-ID",{maximumFractionDigits:1})+'%</p>')+
        '<p class="muted">'+r.matched+' dari '+r.total+' kata · '+r.coverage.length+' publikasi pembanding · minimum '+r.width+' kata · '+escape(dateLabel(r.created))+'</p>'+
        (r.matches.length?table(["Bagian naskah","Teks sumber","Lokasi"],r.matches.slice(0,120).map(m=>[escape(m.excerpt),escape(m.source),escape(m.title)+"<br>"+escape(m.location)])):empty("Tidak ditemukan frasa cocok dalam teks yang diperiksa."))+
        '<details><summary>Cakupan dan filter</summary><p>'+escape(r.coverage.map(x=>x.title).join(" · "))+'</p><p>Kutipan dikecualikan: '+(r.skipQuotes?"ya":"tidak")+'. Daftar pustaka dikecualikan: '+(r.skipRefs?"ya":"tidak")+'.</p><p>Frasa yang dikecualikan: '+escape(arr(r.excludedPhrases).join(" / ")||"—")+'</p></details><div class="actions"><button id="lm-report" class="btn">Ekspor laporan JSON</button><button id="lm-sim-pdf" class="btn primary">Ekspor PDF</button></div>';
      area.querySelector("#lm-report").onclick=()=>download("litreva-kemiripan.json",JSON.stringify(r,null,2));
      area.querySelector("#lm-sim-pdf").onclick=()=>printReport("Laporan Tes Plagiasi",p.name,
        '<div class="score">'+(r.percentage===null?"Tidak dapat dinilai":escape(r.percentage.toLocaleString("id-ID",{maximumFractionDigits:1})+"%"))+'</div>'
        +'<p>'+escape(dateLabel(r.created))+' · '+r.matched+' dari '+r.total+' kata cocok · '+r.coverage.length+' publikasi pembanding. Persentase menunjukkan kecocokan dalam pustaka proyek, sehingga atribusi perlu ditinjau.</p>'
        +'<h2>Filter dan cakupan</h2><p>Minimum '+r.width+' kata. Kecualikan kutipan: '+(r.skipQuotes?"ya":"tidak")
        +'. Kecualikan daftar pustaka: '+(r.skipRefs?"ya":"tidak")+'. Frasa: '+escape(arr(r.excludedPhrases).join(" / ")||"—")+'</p><p>'
        +escape(r.coverage.map(x=>x.title).join(" · ")||"—")+'</p><h2>Kecocokan sumber</h2>'
        +(r.matches.length?table(["Bagian naskah","Teks sumber","Lokasi"],r.matches.map(m=>["<mark>"+escape(m.excerpt)+"</mark>",escape(m.source),escape(m.title)+"<br>"+escape(m.location)])):empty("Tidak ditemukan frasa cocok.")));
    }
    form.onsubmit=async event=>{event.preventDefault();const phrases=form.phrases.value.split(/\r?\n/u).map(x=>x.trim()).filter(Boolean);const r=inspectSimilarity(form.draft.value,papers,Number(form.width.value),form.quotes.checked,form.refs.checked,phrases); methods.similarity=r;if(await persist())draw(r);};
    draw(methods.similarity);
  }
  function journal(api) {
    const {root,p,methods,persist}=api;
    const rule=methods.journal?.rule||{};
    const checks={citations:"Sitasi dan daftar pustaka sudah diperiksa",figures:"Tabel, gambar, dan lampiran sudah diperiksa",
      declarations:"Deklarasi etika, pendanaan, dan konflik kepentingan sudah diperiksa",
      reporting:"Pedoman pelaporan yang diminta jurnal sudah diperiksa",authors:"Identitas, afiliasi, dan kontribusi penulis sudah diperiksa"};
    root.innerHTML='<section class="panel"><h2>Aturan jurnal tujuan</h2><p class="muted">Masukkan aturan dari panduan penulis jurnal yang dituju. Hasil membandingkan naskah dengan aturan yang Anda catat.</p><form class="lm-form" id="lm-journal">'+
      '<div class="lm-grid">'+field("Nama jurnal",'<input required name="journal" value="'+escape(rule.name||methods.generation?.journal)+'">')+
      field("Jenis artikel",'<input required name="article" value="'+escape(rule.article||generationTypes[methods.generation?.kind]||"Review")+'">')+'</div>'+
      field("Tautan panduan penulis",'<input type="url" name="url" placeholder="https://…" value="'+escape(rule.url)+'">')+
      '<div class="lm-grid">'+field("Tanggal panduan diperiksa",'<input type="date" name="date" value="'+escape(rule.date)+'">')+
      field("Batas kata abstrak",'<input type="number" min="1" max="100000" required step="1" name="limit" value="'+escape(rule.limit||250)+'">')+'</div>'+
      field("Judul bagian wajib (pisahkan dengan titik koma)",'<input name="sections" value="'+escape(rule.sections)+'" placeholder="Pendahuluan; Metode; Hasil">')+
      field("Abstrak untuk dihitung",'<textarea name="abstract" rows="4" required>'+escape(rule.abstract)+'</textarea>')+
      field("Naskah untuk pemeriksaan judul bagian",'<textarea name="draft" rows="5">'+escape(p.draft||"")+'</textarea>')+
      '<fieldset class="lm-form"><legend>Checklist penulis</legend>'+Object.entries(checks).map(([key,label])=>
        '<label class="lm-check"><input type="checkbox" name="check-'+key+'" '+(methods.journal?.checklist?.[key]?"checked":"")+'>'+escape(label)+'</label>').join("")+'</fieldset>'+
      '<div><button class="btn primary">Periksa persyaratan</button></div></form></section><section class="panel" id="lm-jresult"></section>';
    const form=root.querySelector("#lm-journal");
    function draw(result) {
      const area=root.querySelector("#lm-jresult");
      if(!result){area.innerHTML=empty("Isi aturan dan abstrak untuk memeriksa naskah.");return;}
      const {rule:r,count,missing,at}=result, url=safeURL(r.url);
      area.innerHTML='<h2>'+escape(r.name)+'</h2><p class="muted">'+escape(r.article)+' · '+escape(dateLabel(at))+'</p>'+
        table(["Pemeriksaan","Temuan"],[["Panduan",url&&r.date?'<a target="_blank" rel="noreferrer" href="'+escape(url)+'">Panduan dari pengguna</a> · '+escape(r.date):"Aturan belum terverifikasi"],["Panjang abstrak",count+" / "+r.limit+" kata · "+(count>r.limit?"kelebihan "+(count-r.limit)+" kata":"sesuai batas")],["Struktur",!r.sections.trim()?"Belum ada syarat bagian":missing.length?"Bagian belum ditemukan: "+escape(missing.join(", ")):"Seluruh judul bagian ditemukan"]])+
        '<p class="muted">Judul bagian dicocokkan terhadap baris judul. Kata berhubung tanda hubung dihitung sebagai satu kata.</p>';
    }
    form.onsubmit=async event=>{
      event.preventDefault(); if(form.url.value&&!safeURL(form.url.value))return api.note("Gunakan URL panduan HTTP atau HTTPS.");
      const r={name:form.journal.value.trim(),article:form.article.value.trim(),url:form.url.value.trim(),date:form.date.value,limit:Number(form.limit.value),sections:form.sections.value,abstract:form.abstract.value};
      const headings=new Set(form.draft.value.split("\n").map(s=>normal(s.replace(/^\s*#{1,6}\s*/u,"").replace(/^\s*\d+[.)]\s*/u,"").replace(/:\s*$/u,""))));
      const checklist=Object.fromEntries(Object.keys(checks).map(key=>[key,form.elements.namedItem("check-"+key).checked]));
      const result={rule:r,count:words(r.abstract).length,missing:r.sections.split(";").map(x=>x.trim()).filter(x=>x&&!headings.has(normal(x))),
        at:stamp(),checklist,checkedDraft:form.draft.value};
      methods.journal=result;if(await persist()) draw(result);
    };
    draw(methods.journal);
  }
  function ai(api) {
    const {root,p}=api;
    const audit=arr(p.ai_history);
    root.innerHTML='<section class="panel"><h2>AI Detector</h2><div id="lm-detector" aria-live="polite">'+empty("Memeriksa ketersediaan layanan deteksi…")+'</div></section>'+
      '<section class="panel"><h2>Riwayat kontribusi AI</h2>'+(audit.length?table(["Waktu","Aktivitas","Model"],audit.map(e=>[escape(dateLabel(e.at)),escape(e.action||""),escape(e.model||"—")])):empty("Belum ada aktivitas AI yang tercatat."))+
      '<p class="muted">Riwayat sebelumnya pada teks yang diimpor tidak diketahui.</p>'+
      '<button class="btn" id="lm-provenance">Ekspor riwayat JSON</button></section>';
    root.querySelector("#lm-provenance").onclick=()=>download("litreva-kontribusi-ai.json",JSON.stringify(audit,null,2));
    const area=root.querySelector("#lm-detector");
    async function start(){
      let info;
      try{
        const response=await fetch("/api/detector",{cache:"no-store"});
        if(!response.ok) throw Error();
        info=await response.json();
      }catch{
        area.innerHTML=empty("Belum dapat dinilai. Informasi penyedia deteksi gagal dimuat.")+'<button class="btn" type="button">Coba lagi</button>';
        area.querySelector("button").onclick=start;return;
      }
      if(!info.configured || !arr(info.languages).length){
        area.innerHTML=empty("Belum dapat dinilai. "+(info.reason||"Profil validasi penyedia belum tersedia."));return;
      }
      const aliases={"bahasa indonesia":"id",indonesia:"id",indonesian:"id","bahasa inggris":"en",inggris:"en",english:"en"};
      const projectLang=normal(p.language||"id"), current=aliases[projectLang]||projectLang;
      const languages=[...new Set([current,...info.languages])], names={id:"Bahasa Indonesia",en:"Bahasa Inggris"};
      area.innerHTML='<form class="lm-form"><div>'+table(["Pengiriman","Keterangan"],[
        ["Penyedia",escape(info.provider)],["Alamat tujuan",escape(info.host)],["Model dan versi",escape([info.model,info.version].join(" · "))],
        ["Data yang dikirim","Seluruh teks pada kolom pemeriksaan dan bahasa yang dipilih"],["Retensi dan pengindeksan",escape(info.retention)]
      ])+'</div>'+field("Bahasa naskah",'<select name="language">'+languages.map(code=>option(code,names[code]||code,current)).join("")+'</select>')+
      '<div class="lm-validation"></div>'+field("Teks yang akan diperiksa",'<textarea name="text" rows="6" required>'+escape(p.draft||"")+'</textarea>')+
      '<p class="muted lm-range"></p><label class="lm-check"><input type="checkbox" name="consent">Saya menyetujui pengiriman teks ini ke '+escape(info.provider)+' dengan ketentuan di atas.</label>'+
      '<div><button type="submit" class="btn primary" disabled>Kirim untuk diperiksa</button></div></form><div class="lm-result"></div>';
      const form=area.querySelector("form"), valid=area.querySelector(".lm-validation"), range=area.querySelector(".lm-range"), out=area.querySelector(".lm-result"), submit=form.querySelector("button");
      let sending=false;
      function support(){
        const profile=info.validation?.[form.language.value];
        if(!profile){valid.innerHTML=empty("Belum dapat dinilai. Bahasa ini belum memiliki profil validasi.");range.textContent="";submit.disabled=true;return;}
        const pct=rate=>(100*rate).toLocaleString("id-ID",{maximumFractionDigits:2})+"%";
        valid.innerHTML='<details><summary>Hasil validasi operator · '+escape(form.language.value)+'</summary>'+table(["Indikator","Hasil"],[
          ["Salah positif pada teks manusia",pct(profile.false_positive_rate)+" · "+Number(profile.human_samples)+" sampel"],
          ["Salah negatif pada teks AI",pct(profile.false_negative_rate)+" · "+Number(profile.ai_samples)+" sampel"],
          ["Validasi",escape(profile.validated_on)+" · "+escape(profile.reference)]
        ])+'</details>';
        const count=words(form.text.value).length, good=count>=profile.min_words&&count<=profile.max_words&&[...form.text.value].length<=250000;
        range.textContent=count.toLocaleString("id-ID")+" kata · cakupan model "+profile.min_words+"–"+profile.max_words+" kata."+(good?"":" Belum dapat dinilai untuk panjang teks ini.");
        submit.disabled=sending||!good||!form.consent.checked;
      }
      form.text.oninput=form.language.onchange=()=>{form.consent.checked=false;out.replaceChildren();support();};
      form.consent.onchange=support;support();
      form.onsubmit=async event=>{
        event.preventDefault();support();if(submit.disabled)return;
        const text=form.text.value, language=form.language.value;
        sending=true;form.text.readOnly=true;form.language.disabled=true;form.consent.disabled=true;support();
        out.innerHTML=empty("Memproses teks melalui layanan deteksi…");
        try{
          const response=await fetch("/api/detect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:p.id,rev:p.rev,consent:true,language,text,provider:info.provider,model:info.model,version:info.version,host:info.host,retention:info.retention})});
          const r=await response.json();
          if(!response.ok)throw Error(r.error||"Layanan deteksi gagal memproses teks.");
          if(r.status!=="analyzed"){out.innerHTML=empty("Belum dapat dinilai. "+String(r.reason||"Cakupan pemeriksaan kosong."));return;}
          let cursor=0, html="";
          for(const seg of arr(r.segments)){
            const a=seg.start_utf16,b=seg.end_utf16;
            if(!Number.isInteger(a)||!Number.isInteger(b)||a<cursor||b>text.length||a>=b||text.slice(a,b)!==seg.quote)throw Error("Rentang sorotan penyedia tidak dapat dicocokkan dengan naskah.");
            html+=escape(text.slice(cursor,a))+"<mark>"+escape(text.slice(a,b))+"</mark>";cursor=b;
          }
          html+=escape(text.slice(cursor));
          out.innerHTML='<h3>Laporan indikasi AI</h3><p class="lm-score">'+escape(Number(r.flagged_percent).toLocaleString("id-ID"))+'%</p><p class="muted">'+Number(r.flagged_chars)+' dari '+Number(r.eligible_chars)+' karakter yang dapat dinilai ditandai oleh model. Tinjau konteks teks dan riwayat penulisan ketika menafsirkan hasil.</p>'+
            '<details open><summary>Teks yang diperiksa</summary><div class="lm-quote">'+html+'</div></details><p class="muted">'+escape(r.provider+" · "+r.model+" · "+r.version+" · "+dateLabel(r.checked_at))+'</p><div class="actions"><button class="btn" type="button" data-json>Ekspor laporan JSON</button><button class="btn primary" type="button" data-pdf>Ekspor PDF</button></div>';
          out.querySelector("[data-json]").onclick=()=>download("litreva-indikasi-ai.json",JSON.stringify(r,null,2));
          out.querySelector("[data-pdf]").onclick=()=>printReport("Laporan AI Detector",p.name,
            '<div class="score">'+escape(Number(r.flagged_percent).toLocaleString("id-ID"))+'%</div><p>'
            +escape([r.provider,r.model,r.version,language,dateLabel(r.checked_at)].join(" · "))
            +'</p><p>'+Number(r.flagged_chars)+' dari '+Number(r.eligible_chars)+' karakter dapat dinilai ditandai. Skor adalah perkiraan model. Tinjau konteks dan riwayat penulisan.</p>'
            +'<h2>Teks yang diperiksa</h2><div class="verbatim">'+html+'</div>');
        }catch(error){out.innerHTML=empty(error.message||"Koneksi penyedia gagal.");}
        finally{sending=false;form.text.readOnly=false;form.language.disabled=false;form.consent.disabled=false;form.consent.checked=false;support();}
      };
    }
    start();
  }
  const modules={screening,appraisal,maps,similarity,journal,ai};
  const aliases={screen:"screening","critical-appraisal":"appraisal",bibliometrics:"maps",bibliometrik:"maps",map:"maps",graph:"maps",plagiarism:"similarity",plagiasi:"similarity","checks/similarity":"similarity","checks/journal":"journal","checks/ai":"ai",detector:"ai","ai-detector":"ai"};
  function renderMethods(view,ctx) {
    style();
    const {p,root,save}=ctx, methods=p.methods ||= {};
    const note=ctx.notify || (msg => window.alert(msg));
    root.innerHTML='<div class="lm"><nav class="lm-tabs" aria-label="Pemeriksaan" hidden></nav><div class="lm" data-lm-content></div></div>';
    const nav=root.querySelector("nav"), content=root.querySelector("[data-lm-content]");
    const api={p,root:content,methods,papers:papersOf(p),note,persist:async()=>{
      p.methods=methods;
      const localPapers=p.papers;
      try{
        await save();
        // A parent save may replace plain records with their JSON response.
        p.methods=methods; p.papers=localPapers;
        return true;
      }catch(error){note(error.message||"Penyimpanan gagal. Periksa koneksi dan ulangi.");return false;}
    }};
    const raw=String(view).replace(/^\/+|\/+$/gu,"");
    const checks=["checks","integrity"].includes(raw);
    const initial=aliases[raw]||raw;
    function open(name) {
      if(checks){
        nav.hidden=false;
        nav.innerHTML=[["similarity","Tes Plagiasi"],["journal","Jurnal tujuan"],["ai","AI Detector"]].map(([key,label])=>'<button type="button" class="btn" data-method="'+key+'" aria-current="'+(key===name)+'">'+label+'</button>').join("");
        nav.querySelectorAll("button").forEach(b=>b.onclick=()=>open(b.dataset.method));
      }else{nav.hidden=true;nav.style.display="none";}
      (modules[name]||screening)(api);
    }
    open(initial==="checks"||initial==="integrity"?"similarity":initial);
  }
  if(typeof window!=="undefined") window.renderMethods=renderMethods;
  if(typeof window!=="undefined") window.screeningPriority=screeningPriority;
  if(typeof module!=="undefined" && module.exports) module.exports={network,normalizeNetwork,clusterNetwork,vosFiles,readVosFiles,inspectSimilarity,words,due,screeningPriority,renderMethods};
})();
