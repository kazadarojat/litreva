function renderDataChart() {
  root.innerHTML=heading("Visualisasi data","Buat diagram batang dari dua kolom data dan unduh sebagai SVG.")
    +'<div class="review-split"><form class="panel stack" id="data-chart-form"><label>Judul grafik<input name="title" required maxlength="120"></label>'
    +'<label>Pemisah<select name="separator"><option value=",">Koma</option><option value=";">Titik koma</option><option value="tab">Tab</option></select></label>'
    +'<label>Data<textarea name="text" required maxlength="100000" placeholder="Kelompok,Skor&#10;A,12&#10;B,18"></textarea></label>'
    +'<div><button class="primary">Buat grafik</button></div></form><section id="data-chart-output" class="panel stack"><p class="muted">Masukkan header, label, dan nilai numerik.</p></section></div>';
  $("#data-chart-form").onsubmit=event=>{
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    run(async()=>{
      const title=fields.get("title").trim();
      if(!title)throw Error("Isi judul grafik.");
      const result=await json("/api/chart-data",{text:fields.get("text"),separator:fields.get("separator")==="tab"?"\t":fields.get("separator")});
      const bound=Math.min(0,...result.data.map(x=>x.value)), ceiling=Math.max(0,...result.data.map(x=>x.value));
      const x=value=>230+(value-bound)*425/(ceiling-bound||1), base=x(0);
      const height=103+result.data.length*30;
      const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 '+height+'" role="img" aria-label="'+esc(title)+'">'
        +'<rect width="780" height="'+height+'" fill="#fff"/><g font-family="'+litrevaFontFamily()+'" fill="#193d34"><text x="18" y="27" font-size="18" font-weight="bold">'+esc(title.slice(0,70))+'</text>'
        +'<line x1="'+base+'" x2="'+base+'" y1="40" y2="'+(height-35)+'" stroke="#809b93"/>'
        +result.data.map((item,i)=>{const y=46+i*30;return '<g><title>'+esc(item.label+" · "+item.value)+'</title>'
          +'<text x="18" y="'+(y+13)+'" font-size="14">'+esc(item.label.slice(0,25))+'</text>'
          +'<rect x="'+Math.min(base,x(item.value))+'" y="'+y+'" width="'+Math.abs(x(item.value)-base)+'" height="17" fill="#226957"/>'
          +'<text x="673" y="'+(y+13)+'" font-size="14">'+esc(Number(item.value.toPrecision(6)))+'</text></g>';}).join("")
        +'<text x="673" y="'+(height-22)+'" font-size="12">'+esc(result.columns[1].slice(0,15))+'</text></g></svg>';
      $("#data-chart-output").innerHTML='<div class="review-chart">'+svg+'</div><div><button id="chart-save" class="btn">Unduh SVG</button></div>'
        +'<details><summary>Data grafik</summary><table><thead><tr><th>'+esc(result.columns[0])+'</th><th>'+esc(result.columns[1])+'</th></tr></thead><tbody>'
        +result.data.map(item=>'<tr><td>'+esc(item.label)+'</td><td>'+esc(item.value)+'</td></tr>').join("")+'</tbody></table></details>';
      $("#chart-save").onclick=()=>reviewDownload("litreva-visualisasi.svg",svg,"image/svg+xml");
    },event.submitter);
  };
}
