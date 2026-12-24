/* Guided research assistant: ten-stage flow and structured no-prompt tools. */
(() => {
  "use strict";
  const aEsc=value=>typeof esc==="function"?esc(value):String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const arr=value=>Array.isArray(value)?value:[];
  const txt=value=>String(value??"").trim();
  const apDate=value=>{try{return new Date(value).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});}catch(error){return String(value||"");}};
  const AP_LANGUAGES=[["Indonesia","Bahasa Indonesia"],["English","English"]];
  const AP_APPROACHES=[["unspecified","Belum ditentukan"],["kuantitatif","Kuantitatif"],["kualitatif","Kualitatif"],["campuran","Campuran"],["review","Tinjauan literatur"]];
  const AP_TOOL_ORDER=["topic","gap","theory","method","instrument","transcript","stats","interpret","abstract","defense"];
  const AP_TOOLS={
    topic:{label:"Topik & rumusan",tab:"Topik",ai:true,action:"Buat kerangka topik",
      hint:"Dari topik dan konteks menjadi opsi judul, rumusan masalah, pertanyaan riset, tujuan, dan kata kunci.",
      consent:"isian topik, konteks, dan pendekatan",empty:"Isi topik dan konteks, lalu buat kerangka topik untuk melihat draf di sini."},
    gap:{label:"Celah & kebaruan",tab:"Celah",ai:true,action:"Analisis celah dari Pustaka",
      hint:"Petakan jenis celah dan posisi kebaruan berdasarkan referensi Pustaka yang Anda pilih.",
      consent:"pertanyaan lingkup serta judul, tahun, jurnal, dan abstrak maksimal 25 referensi terpilih",empty:"Pilih referensi Pustaka lalu jalankan analisis untuk melihat celah sebagai hipotesis awal."},
    theory:{label:"Teori & hipotesis",tab:"Teori",ai:true,action:"Susun teori & hipotesis",
      hint:"Susun landasan teori, konstruk, indikator, dan hipotesis atau proposisi sebagai draf awal.",
      consent:"isian topik, variabel, konteks, dan pendekatan",empty:"Isi variabel atau konstruk lalu susun kerangka teori dan hipotesis."},
    method:{label:"Metode & desain",tab:"Metode",ai:true,action:"Rekomendasikan desain",
      hint:"Dapatkan pertimbangan desain, unit analisis, sampling, pengumpulan data, analisis, dan etik.",
      consent:"pertanyaan riset, pendekatan, data yang tersedia, dan kendala",empty:"Jelaskan pertanyaan riset dan data yang tersedia untuk melihat pertimbangan desain."},
    instrument:{label:"Instrumen & kuesioner",tab:"Kuesioner",ai:true,action:"Susun butir kuesioner",
      hint:"Buat draf butir kuesioner sesuai variabel dan indikator yang Anda tentukan sendiri.",
      consent:"daftar variabel, indikator, responden, konteks, dan pilihan skala",empty:"Tentukan variabel dan indikator untuk menyusun draf butir kuesioner."},
    transcript:{label:"Analisis transkrip",tab:"Transkrip",ai:false,action:"Analisis lokal",
      hint:"Hitung statistik leksikal secara lokal, lalu opsional minta usulan tema AI yang merujuk segmen.",
      consent:"transkrip yang Anda tempel",empty:"Tempel transkrip untuk melihat statistik leksikal; usulan tema AI bersifat opsional."},
    stats:{label:"Saran uji statistik",tab:"Statistik",ai:false,action:"Dapatkan saran uji",
      hint:"Panduan lokal berbasis aturan untuk memilih kandidat uji, asumsi, ukuran efek, dan visualisasi.",
      consent:"",empty:"Pilih karakteristik pertanyaan dan data untuk melihat kandidat uji statistik."},
    interpret:{label:"Interpretasi hasil",tab:"Interpretasi",ai:true,action:"Interpretasi keluaran",
      hint:"Tempel keluaran statistik; ringkasan hanya boleh memakai kutipan yang cocok persis dengan sumber.",
      consent:"keluaran analisis yang Anda tempel",empty:"Tempel keluaran statistik atau analisis untuk mendapatkan interpretasi hati-hati."},
    abstract:{label:"Abstrak & artikel",tab:"Abstrak",ai:true,action:"Buat draf abstrak",
      hint:"Susun abstrak terstruktur, abstrak naratif, kata kunci, sorotan, dan rencana konversi tesis ke artikel.",
      consent:"naskah proyek atau teks yang Anda tempel",empty:"Simpan naskah atau tempel teks, lalu buat draf abstrak di sini."},
    defense:{label:"Latihan sidang",tab:"Sidang",ai:true,action:"Buat pertanyaan latihan",
      hint:"Hasilkan pertanyaan latihan berbasis naskah, lalu latih jawaban Anda dan periksa cakupan poin secara heuristik.",
      consent:"naskah proyek",empty:"Simpan naskah lalu buat pertanyaan latihan sidang di sini."}
  };
  const AP_STAGES=[
    {key:"topic",title:"Topik & rumusan",desc:"Pilih judul, rumusan masalah, pertanyaan riset, dan tujuan.",tools:[["topic","Topik & rumusan"]]},
    {key:"gap",title:"Celah & kebaruan",desc:"Petakan celah dari referensi Pustaka dan posisi kebaruan.",tools:[["gap","Celah & kebaruan"]]},
    {key:"theory",title:"Teori & hipotesis",desc:"Bangun landasan teori, konstruk, dan hipotesis atau proposisi.",tools:[["theory","Teori & hipotesis"]]},
    {key:"method",title:"Metode & desain",desc:"Pertimbangkan desain, sampling, data, analisis, dan etik.",tools:[["method","Metode & desain"]]},
    {key:"instrument",title:"Instrumen & kuesioner",desc:"Susun draf butir sesuai variabel, indikator, dan skala.",tools:[["instrument","Instrumen & kuesioner"]]},
    {key:"evidence",title:"Bukti & data",desc:"Kumpulkan referensi bukti dan siapkan data untuk analisis.",tools:[],extra:[["go:library","Pustaka"],["go:search","Cari literatur"],["go:chart","Visualisasi data"]]},
    {key:"transcript",title:"Analisis kualitatif",desc:"Ringkas statistik leksikal transkrip dan opsional usulan tema AI.",tools:[["transcript","Analisis transkrip"]]},
    {key:"stats",title:"Analisis kuantitatif",desc:"Pilih kandidat uji statistik dan interpretasikan keluaran dengan hati-hati.",tools:[["stats","Saran statistik"],["interpret","Interpretasi hasil"]]},
    {key:"abstract",title:"Abstrak & artikel",desc:"Susun abstrak, kata kunci, dan rencana tata ulang tesis menjadi artikel.",tools:[["abstract","Abstrak & artikel"]],extra:[["go:fullpaper","Buka Fullpaper"]]},
    {key:"defense",title:"Sidang & publikasi",desc:"Latih pertanyaan sidang dan siapkan langkah publikasi.",tools:[["defense","Latihan sidang"]],extra:[["go:journal","Jurnal tujuan"],["go:fullpaper","Fullpaper"]]}
  ];
  let apActiveTool="topic";
  const apCache={};

  function apResults(){
    const state=p&&p.methods&&p.methods.assistant;
    return state&&typeof state.results==="object"&&!Array.isArray(state.results)?state.results:{};
  }
  function apEnsure(){
    p.methods=p.methods||{};
    let state=p.methods.assistant;
    if(!state||typeof state!=="object"||Array.isArray(state))state={};
    if(!state.results||typeof state.results!=="object"||Array.isArray(state.results))state.results={};
    if(!state.defenseAnswers||typeof state.defenseAnswers!=="object"||Array.isArray(state.defenseAnswers))state.defenseAnswers={};
    p.methods.assistant=state;
    return state;
  }
  function apCanRun(){
    if(!p||typeof catalog==="undefined"||!catalog)return false;
    if(catalog.staticWeb)return false;
    return !(typeof teamState!=="undefined"&&teamState.enabled)||p.access_role==="owner";
  }
  function apAvailable(tool){
    return apCanRun()&&(!AP_TOOLS[tool].ai||!!catalog.ai);
  }
  function apEvidencePapers(){
    const excluded=new Set([...(p?.official_exclusions||[]),...Object.keys(p?.methods?.duplicateRecords||{})]);
    return arr(p?.papers).filter(paper=>paper&&paper.id&&paper.role!=="example"&&!paper.excluded&&!excluded.has(paper.id));
  }
  function apDefaultGapIds(){
    const papers=apEvidencePapers(),withAbstract=papers.filter(paper=>txt(paper.abstract).length>=20);
    const chosen=withAbstract.length?withAbstract:papers;
    return chosen.slice(0,20).map(paper=>paper.id);
  }
  function apCacheKey(tool){return (p?.id||"")+"|"+tool;}
  function apDefaults(tool){
    const language=String(p?.language||"").trim().toLowerCase()==="english"?"English":"Indonesia";
    switch(tool){
      case "topic":return {topic:p?.question||p?.name||"",context:"",approach:"unspecified",language};
      case "gap":return {scope:p?.question||p?.name||"",language,paper_ids:apDefaultGapIds()};
      case "theory":return {topic:p?.question||p?.name||"",variables:"",approach:"kuantitatif",context:"",language};
      case "method":return {question:p?.question||"",approach:"kuantitatif",data_available:"",constraints:"",language};
      case "instrument":return {constructs:"",respondent:"",context:"",scale:"likert5",items_per_indicator:2,language};
      case "transcript":return {transcript:"",question:""};
      case "stats":return {question_type:"compare",outcome_type:"continuous",predictor_type:"none",groups:"two_independent",parametric:"unsure",sample_size:"",context:""};
      case "interpret":return {output:"",context:"",language};
      case "abstract":return {text:"",focus:"",language};
      case "defense":return {count:8,focus:"all",language};
    }
    return {language};
  }
  function apValues(tool){
    const defaults=apDefaults(tool),cached=apCache[apCacheKey(tool)];
    if(!cached)return defaults;
    if(tool==="gap"){
      const valid=new Set(apEvidencePapers().map(paper=>paper.id));
      return {...defaults,...cached,paper_ids:arr(cached.paper_ids).filter(id=>valid.has(id))};
    }
    return {...defaults,...cached};
  }
  function apOptions(options,value){
    return options.map(([key,label])=>'<option value="'+aEsc(key)+'"'+(String(key)===String(value)?" selected":"")+'>'+aEsc(label)+'</option>').join("");
  }
  function apField(label,name,value,opts={}){
    const attrs='name="'+name+'" id="ap-'+name+'"'+(opts.required?" aria-required=\"true\"":"")
      +(opts.maxlength?' maxlength="'+opts.maxlength+'"':"")+(opts.rows?' rows="'+opts.rows+'"':"")
      +(opts.placeholder?' placeholder="'+aEsc(opts.placeholder)+'"':"")
      +(opts.min!==undefined?' min="'+opts.min+'"':"")+(opts.max!==undefined?' max="'+opts.max+'"':"");
    const control=opts.options?'<select '+attrs+'>'+apOptions(opts.options,value)+'</select>'
      :opts.area?'<textarea '+attrs+'>'+aEsc(value)+'</textarea>'
      :'<input type="'+(opts.type||"text")+'" '+attrs+' value="'+aEsc(value)+'">';
    return '<label for="ap-'+name+'">'+aEsc(label)+control
      +(opts.hint?'<small class="muted thin">'+aEsc(opts.hint)+'</small>':"")+'</label>';
  }
  function apAiNote(what){
    return '<p class="ap-consent">Dengan menjalankan alat ini, Anda setuju mengirim '+aEsc(what)+' ke <strong>'
      +aEsc((typeof catalog!=="undefined"&&catalog?.provider)||"penyedia AI")+'</strong>. Hasilnya adalah draf yang wajib diperiksa.</p>';
  }
  function apHasAbstractHeading(draft){
    return /(^|\n)[ \t]*(?:#{1,6}[ \t]*)?(?:abstrak|abstract)[ \t]*:?[ \t]*(?:\r?\n|$)/i.test(String(draft||""));
  }
  function apFormContent(tool,v){
    const can=apAvailable(tool),aiReady=!!(typeof catalog!=="undefined"&&catalog?.ai);
    const lang=apField("Bahasa keluaran","language",v.language,{options:AP_LANGUAGES});
    let inner="",note="";
    if(tool==="topic"){
      inner=apField("Topik atau fokus penelitian","topic",v.topic,{area:true,rows:3,maxlength:600,required:true,placeholder:"Misalnya: pengaruh literasi digital terhadap hasil belajar mahasiswa"})
        +'<div class="ap-grid-2">'+apField("Konteks atau populasi (opsional)","context",v.context,{maxlength:600,placeholder:"Misalnya: mahasiswa tahun pertama di satu universitas"})
        +apField("Pendekatan","approach",v.approach,{options:AP_APPROACHES})+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.topic.action)+'</button></div>'
        +apAiNote(AP_TOOLS.topic.consent);
    }else if(tool==="gap"){
      const papers=apEvidencePapers(),selected=new Set(v.paper_ids||[]),shown=papers.slice(0,300);
      const list=shown.length?'<div class="ap-paper-list">'+shown.map(paper=>'<label class="ap-paper-option"><input type="checkbox" name="paper_ids" value="'+aEsc(paper.id)+'"'+(selected.has(paper.id)?" checked":"")+'>'
        +'<span><strong>'+aEsc(txt(paper.title)||"Tanpa judul")+'</strong><small>'+aEsc([paper.year,txt(paper.abstract)?'ada abstrak':'tanpa abstrak'].filter(Boolean).join(" · "))+'</small></span></label>').join("")+'</div>'
        +'<p class="muted thin" id="ap-pick-count"></p>'
        :'<p class="notice">Pustaka proyek belum memiliki referensi sumber bukti. Impor referensi terlebih dahulu.</p>';
      inner=apField("Topik atau pertanyaan celah riset","scope",v.scope,{area:true,rows:2,maxlength:700,required:true,placeholder:"Apa celah atau pertanyaan yang ingin dipetakan?"})
        +'<fieldset class="ap-paper-picker"><legend>Referensi Pustaka yang dipakai <span class="muted thin">(1–25)</span></legend>'
        +'<div class="actions ap-pick-actions"><button type="button" class="mini" data-ap-pick="abstract">Pilih 20 berabstrak</button>'
        +'<button type="button" class="mini" data-ap-pick="clear">Kosongkan</button>'
        +(papers.length>300?'<span class="muted thin">Menampilkan 300 referensi pertama dari '+papers.length+'.</span>':"")+'</div>'
        +list+'</fieldset>'
        +'<div class="ap-grid-2">'+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.gap.action)+'</button></div>'
        +'<p class="muted thin">Hanya metadata dan abstrak (hingga 700 karakter per referensi) dari referensi yang dicentang yang dikirim. Referensi tanpa abstrak tetap dikirim judul, tahun, dan jurnalnya.</p>'
        +apAiNote(AP_TOOLS.gap.consent);
    }else if(tool==="theory"){
      inner=apField("Topik penelitian","topic",v.topic,{area:true,rows:2,maxlength:500,required:true})
        +apField("Variabel atau konstruk","variables",v.variables,{area:true,rows:4,maxlength:2000,required:true,placeholder:"Satu variabel atau konstruk per baris, misalnya:\nKualitas layanan\nKepuasan pelanggan\nLoyalitas pelanggan"})
        +'<div class="ap-grid-2">'+apField("Pendekatan","approach",v.approach,{options:[["kuantitatif","Kuantitatif"],["kualitatif","Kualitatif"],["campuran","Campuran"]]})
        +apField("Konteks atau populasi (opsional)","context",v.context,{maxlength:500})+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.theory.action)+'</button></div>'
        +apAiNote(AP_TOOLS.theory.consent);
    }else if(tool==="method"){
      inner=apField("Pertanyaan riset","question",v.question,{area:true,rows:2,maxlength:700,required:true})
        +apField("Data atau sumber yang tersedia","data_available",v.data_available,{area:true,rows:3,maxlength:900,required:true,placeholder:"Misalnya: kuesioner calon responden, data sekunder, arsip, atau rencana wawancara"})
        +apField("Kendala penelitian (opsional)","constraints",v.constraints,{area:true,rows:2,maxlength:600,placeholder:"Waktu, izin, akses, anggaran, atau keterbatasan lain"})
        +'<div class="ap-grid-2">'+apField("Pendekatan","approach",v.approach,{options:[["kuantitatif","Kuantitatif"],["kualitatif","Kualitatif"],["campuran","Campuran"],["review","Tinjauan literatur"]]})+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.method.action)+'</button></div>'
        +apAiNote(AP_TOOLS.method.consent);
    }else if(tool==="instrument"){
      inner=apField("Variabel dan indikator","constructs",v.constructs,{area:true,rows:5,maxlength:2500,required:true,placeholder:"Format: Variabel | indikator 1; indikator 2\nContoh:\nKepuasan kerja | gaji; rekan kerja; beban kerja\nKinerja karyawan | kualitas; kuantitas",hint:"Satu variabel per baris. Gunakan tanda | setelah nama variabel dan titik koma di antara indikator (1–8 variabel, 1–6 indikator per variabel)."})
        +'<div class="ap-grid-2">'+apField("Responden yang dituju (opsional)","respondent",v.respondent,{maxlength:240,placeholder:"Misalnya: karyawan tetap"})
        +apField("Konteks kuesioner (opsional)","context",v.context,{maxlength:600,placeholder:"Misalnya: perusahaan manufaktur di satu kota"})
        +apField("Skala jawaban","scale",v.scale,{options:[["likert5","Likert 1–5 (persetujuan)"],["likert4","Likert 1–4 (tanpa netral)"],["frequency5","Frekuensi 1–5"],["binary","Ya / Tidak"]]})
        +apField("Target butir per indikator","items_per_indicator",v.items_per_indicator,{options:[[1,"1 butir"],[2,"2 butir"],[3,"3 butir"],[4,"4 butir"]]})+'</div>'
        +'<div class="ap-grid-2">'+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.instrument.action)+'</button></div>'
        +'<p class="muted thin">Skala jawaban ditetapkan oleh Litreva dan tidak dikarang AI. Butir yang tidak cocok dengan variabel/indikator Anda akan diabaikan dan cakupan dilaporkan.</p>'
        +apAiNote(AP_TOOLS.instrument.consent);
    }else if(tool==="transcript"){
      inner=apField("Transkrip wawancara, FGD, atau catatan lapangan","transcript",v.transcript,{area:true,rows:10,maxlength:60000,required:true,placeholder:"Tempel transkrip di sini (40–60.000 karakter). Gunakan baris baru untuk memisahkan pembicara atau bagian."})
        +'<p class="muted thin ap-counter" id="ap-transcript-count"></p>'
        +apField("Pertanyaan atau fokus analisis (opsional)","question",v.question,{maxlength:600,placeholder:"Misalnya: bagaimana pengalaman peserta menghadapi hambatan layanan?"})
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.transcript.action)+'</button>'
        +'<button class="btn" type="button" data-ap-run-ai="1"'+(aiReady?"":" disabled")+'>Analisis lokal + usulan tema AI</button></div>'
        +'<p class="muted thin">Analisis lokal berjalan tanpa AI dan hanya menghitung statistik leksikal. Tombol AI mengirim transkrip ke '
        +aEsc((typeof catalog!=="undefined"&&catalog?.provider)||"penyedia AI")+' untuk usulan tema yang wajib ditinjau; maksimal 60 segmen (±600 karakter tiap segmen).</p>';
      note=aiReady?"":'<p class="notice">Penyedia AI belum aktif; tombol usulan tema AI dinonaktifkan, analisis lokal tetap tersedia.</p>';
    }else if(tool==="stats"){
      inner='<div class="ap-grid-2">'
        +apField("Tujuan analisis","question_type",v.question_type,{options:[["compare","Membandingkan kelompok atau pengukuran"],["association","Menguji asosiasi atau korelasi"],["prediction","Memprediksi atau memodelkan luaran"],["diagnostic","Menilai akurasi diagnostik"],["reliability","Menilai reliabilitas atau kesepakatan"]]})
        +apField("Jenis luaran atau data","outcome_type",v.outcome_type,{options:[["continuous","Kontinu (rata-rata/skor)"],["ordinal","Ordinal atau peringkat"],["binary","Biner (ya/tidak)"],["categorical","Nominal lebih dari 2 kategori"],["time_to_event","Waktu hingga kejadian"]]})
        +apField("Jenis prediktor","predictor_type",v.predictor_type,{options:[["none","Tidak ada prediktor"],["continuous","Kontinu"],["categorical_2","Kategori 2 kelompok"],["categorical_multi","Kategori lebih dari 2 kelompok"],["mixed","Campuran"]]})
        +apField("Struktur kelompok atau pengukuran","groups",v.groups,{options:[["none","Tidak berkelompok"],["two_independent","Dua kelompok independen"],["more_than_two_independent","Lebih dari 2 kelompok independen"],["paired","Dua pengukuran berpasangan"],["repeated","Lebih dari 2 pengukuran berulang"]]})
        +apField("Asumsi parametrik terpenuhi?","parametric",v.parametric,{options:[["unsure","Belum yakin — minta saran"],["yes","Ya, kira-kira terpenuhi"],["no","Tidak atau belum diperiksa"]]})
        +apField("Jumlah sampel (opsional)","sample_size",v.sample_size,{type:"number",min:1,max:10000000,placeholder:"Misalnya: 120"})
        +'</div>'
        +apField("Konteks tambahan (opsional)","context",v.context,{area:true,rows:2,maxlength:600,placeholder:"Misalnya: desain kuasi-eksperimen dua kelompok, atau data berpasangan sebelum–sesudah"})
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.stats.action)+'</button></div>'
        +'<p class="muted thin">Panduan lokal berbasis aturan, tanpa AI. Untuk data berpasangan pilih tujuan "Membandingkan…" dan struktur "Dua pengukuran berpasangan". Saran bukan pengganti konsultasi statistik.</p>';
    }else if(tool==="interpret"){
      inner=apField("Keluaran statistik atau analisis","output",v.output,{area:true,rows:8,maxlength:12000,required:true,placeholder:"Tempel keluaran SPSS, R, Python, JASP, atau ringkasan tabel hasil di sini (10–12.000 karakter)."})
        +'<p class="muted thin ap-counter" id="ap-interpret-count"></p>'
        +apField("Konteks analisis (opsional)","context",v.context,{maxlength:700,placeholder:"Misalnya: uji perbedaan skor kepuasan antara kelompok kontrol dan perlakuan"})
        +'<div class="ap-grid-2">'+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.interpret.action)+'</button></div>'
        +'<p class="muted thin">AI tidak boleh mengarang angka. Usulan temuan yang kutipannya tidak cocok persis dengan teks sumber akan dibuang otomatis dan jumlahnya dilaporkan.</p>'
        +apAiNote(AP_TOOLS.interpret.consent);
    }else if(tool==="abstract"){
      const draftChars=String(p?.draft||"").trim().length;
      inner='<p class="muted thin ap-counter" id="ap-abstract-count"></p>'
        +apField("Teks naskah pengganti (opsional)","text",v.text,{area:true,rows:6,maxlength:40000,placeholder:"Kosongkan untuk memakai naskah proyek yang tersimpan. Tempel naskah lain di sini bila ingin menganalisis versi berbeda."})
        +apField("Fokus abstrak (opsional)","focus",v.focus,{maxlength:300,placeholder:"Misalnya: abstrak untuk jurnal internasional bidang pendidikan"})
        +'<div class="ap-grid-2">'+lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit">'+aEsc(AP_TOOLS.abstract.action)+'</button></div>'
        +'<p class="muted thin">Sumber kosong di abstrak akan dibiarkan kosong, bukan dikarang. Penyisipan ke naskah hanya dilakukan bila belum ada bagian Abstrak/Abstract. Naskah proyek saat ini: '+draftChars+' karakter (minimal 200).</p>'
        +apAiNote(AP_TOOLS.abstract.consent);
    }else if(tool==="defense"){
      const draftChars=String(p?.draft||"").trim().length;
      inner='<div class="ap-grid-2">'
        +apField("Jumlah pertanyaan","count",v.count,{options:[[5,"5"],[6,"6"],[7,"7"],[8,"8"],[9,"9"],[10,"10"],[11,"11"],[12,"12"]]})
        +apField("Fokus latihan","focus",v.focus,{options:[["all","Semua bagian"],["background","Latar belakang & rumusan masalah"],["methods","Metode, sampling, dan analisis"],["results","Temuan dan interpretasi"],["discussion","Pembahasan, keterbatasan, dan implikasi"],["contribution","Kebaruan dan kontribusi"]]})
        +lang+'</div>'
        +'<div class="actions"><button class="primary" type="submit"'+(draftChars>=200?"":" disabled")+'>'+aEsc(AP_TOOLS.defense.action)+'</button></div>'
        +'<p class="muted thin">Naskah proyek saat ini: '+draftChars+' karakter (minimal 200). Pertanyaan adalah simulasi latihan, bukan pertanyaan resmi penguji.</p>'
        +apAiNote(AP_TOOLS.defense.consent);
    }
    return '<fieldset class="ap-fieldset"'+(can?"":" disabled")+'>'+inner+'</fieldset>'+(note||"");
  }
  function apAccessNotice(){
    if(!p)return "";
    if(typeof catalog!=="undefined"&&catalog?.staticWeb)return '<p class="notice">Asisten riset memerlukan server Litreva lokal dengan Penyedia AI. Versi web ini tidak menjalankan model atau analisis server. <button type="button" class="link" data-a="go:about">Buka About</button></p>';
    if(!apCanRun())return '<p class="notice">Hanya pemilik proyek yang dapat menjalankan alat dan menyimpan perubahan di mode tim. Hasil tersimpan tetap dapat dibaca dan diekspor.</p>';
    if(!catalog.ai)return '<p class="notice">Penyedia AI belum aktif. Alat bertanda AI memerlukan Penyedia AI; panduan statistik dan ringkasan leksikal transkrip tetap berjalan lokal tanpa model. <button type="button" class="link" data-a="provider">Atur Penyedia AI</button></p>';
    return "";
  }
  function apStageState(stage){
    if(stage.key==="evidence"){
      const count=apEvidencePapers().length;
      return count?{status:"base",label:count+" referensi bukti"}:{status:"todo",label:"Belum ada bukti"};
    }
    const results=apResults(),saved=(stage.tools||[]).map(([key])=>key).filter(key=>results[key]?.result);
    if(saved.length)return {status:"done",label:saved.length===1?"Draf tersimpan":saved.length+" draf tersimpan"};
    if(stage.key==="topic"&&(txt(p.question)||txt(p.draft)))return {status:"base",label:"Data proyek tersedia"};
    return {status:"todo",label:"Belum"};
  }
  function apFlowHtml(){
    const states=AP_STAGES.map(apStageState),filled=states.filter(state=>state.status!=="todo").length;
    const cards=AP_STAGES.map((stage,index)=>{
      const state=states[index];
      const buttons=(stage.tools||[]).map(([key,label])=>'<button type="button" class="mini" data-ap-open-tool="'+aEsc(key)+'">'+aEsc(label)+'</button>').join("")
        +(stage.extra||[]).map(([action,label])=>'<button type="button" class="mini" data-a="'+aEsc(action)+'">'+aEsc(label)+'</button>').join("");
      return '<li class="ap-stage ap-stage-'+state.status+'"><div class="ap-stage-top"><span class="ap-stage-num">'+(index+1)+'</span><span class="ap-stage-status">'+aEsc(state.label)+'</span></div>'
        +'<h3>'+aEsc(stage.title)+'</h3><p class="muted thin">'+aEsc(stage.desc)+'</p><div class="actions ap-stage-actions">'+buttons+'</div></li>';
    }).join("");
    return '<section class="panel ap-flow-panel" aria-labelledby="ap-flow-title"><div class="ap-panel-head"><div><h2 id="ap-flow-title">Alur riset 10 tahap</h2>'
      +'<p class="muted thin">'+filled+' dari 10 tahap memiliki draf atau data. Status hanya menandai ada/tidaknya draf, bukan jaminan mutu.</p></div>'
      +'<span class="ap-chip">Terpandu</span></div><ol class="ap-flow">'+cards+'</ol></section>';
  }
  function apTabsHtml(){
    const results=apResults();
    return '<div class="ap-tabs" role="group" aria-label="Pilih alat asisten riset">'+AP_TOOL_ORDER.map(key=>{
      const tool=AP_TOOLS[key];
      return '<button type="button" class="ap-tab'+(key===apActiveTool?" on":"")+'" data-ap-tool="'+aEsc(key)+'" aria-pressed="'+(key===apActiveTool)+'">'
        +aEsc(tool.tab)+(results[key]?.result?'<span class="ap-dot" aria-label="Ada hasil tersimpan"></span>':"")+'</button>';
    }).join("")+'</div>';
  }
  function apEmptyResult(tool){
    return '<p class="muted">'+aEsc(AP_TOOLS[tool].empty)+'</p><p class="muted thin">Hasil yang berhasil dibuat akan tersimpan di proyek ini dan dapat dibaca kembali.</p>';
  }
  function apModeChip(mode){
    return mode==="local"?'<span class="ap-chip ap-chip-local">Lokal, tanpa AI</span>'
      :'<span class="ap-chip ap-chip-ai">Draf AI</span>';
  }
  function apList(items){
    const rows=arr(items).map(item=>txt(item)).filter(Boolean);
    return rows.length?'<ul class="ap-list">'+rows.map(item=>'<li>'+aEsc(item)+'</li>').join("")+'</ul>':'<p class="muted thin">Tidak ada butir.</p>';
  }
  function apTags(items){
    const rows=arr(items).map(item=>txt(item)).filter(Boolean);
    return rows.length?'<div class="ap-tags">'+rows.map(item=>'<span class="ap-tag">'+aEsc(item)+'</span>').join("")+'</div>':"";
  }
  function apCard(title,body,cls=""){
    return '<section class="ap-card'+(cls?" "+cls:"")+'">'+(title?'<h3>'+aEsc(title)+'</h3>':"")+body+'</section>';
  }
  function apNote(text){
    return '<p class="muted thin">'+aEsc(text)+'</p>';
  }
  function apResultBody(tool,r){
    r=r&&typeof r==="object"?r:{};
    const can=apCanRun();
    if(tool==="topic"){
      return '<section class="ap-card"><h3>Opsi judul</h3><ol class="ap-numbered">'+arr(r.titles).map((title,index)=>'<li><span>'+aEsc(title)+'</span>'
        +(can?'<div class="actions"><button type="button" class="mini" data-ap-title="'+index+'">Pakai sebagai nama proyek</button></div>':"")+'</li>').join("")+'</ol></section>'
        +'<section class="ap-card"><h3>Rumusan masalah</h3><p>'+aEsc(r.problem_statement)+'</p>'
        +(can?'<div class="actions"><button type="button" class="mini" data-ap-question="1">Pakai sebagai pertanyaan riset</button></div>':"")+'</section>'
        +'<div class="ap-two-col">'+apCard("Pertanyaan riset",apList(r.research_questions))+apCard("Tujuan penelitian",apList(r.objectives))+'</div>'
        +(txt(r.gap_summary)?apCard("Celah awal (perlu diverifikasi)",'<p>'+aEsc(r.gap_summary)+'</p>'):"")
        +(txt(r.novelty)?apCard("Usulan kebaruan tentatif",'<p>'+aEsc(r.novelty)+'</p>'):"")
        +apCard("Kata kunci",apTags(r.keywords));
    }
    if(tool==="gap"){
      const evidence=new Map(arr(r.evidence).map(item=>[item.id,item]));
      const profile=r.library_profile||{};
      const types=arr(r.gap_types).map(item=>apCard(item.type,'<p>'+aEsc(item.explanation)+'</p>')).join("");
      const gaps=arr(r.gaps).map((gap,index)=>{
        const support=arr(gap.supporting_ids).map(id=>{
          const item=evidence.get(id);
          return item?'<li>'+aEsc(item.title||id)+(item.year?' <span class="muted thin">('+aEsc(item.year)+')</span>':"")+'</li>':'<li>'+aEsc(id)+'</li>';
        }).join("");
        return '<article class="ap-card ap-gap-card"><h3>Celah '+(index+1)+'</h3><p>'+aEsc(gap.statement)+'</p>'
          +(support?'<p class="thin"><strong>Referensi pendukung yang dipetakan</strong></p><ul class="ap-list">'+support+'</ul>':apNote("Tidak ada referensi pendukung yang dipetakan untuk celah ini."))
          +(txt(gap.verification)?'<p class="muted thin"><strong>Verifikasi yang diperlukan:</strong> '+aEsc(gap.verification)+'</p>':"")+'</article>';
      }).join("");
      return '<p class="ap-warning">Celah di bawah adalah hipotesis awal dari '+aEsc(profile.papers_used??arr(r.evidence).length)+' referensi terpilih'
        +(profile.with_abstract!==undefined?' ('+aEsc(profile.with_abstract)+' berabstrak)':"")+'. Ini bukan bukti kebaruan final; lakukan penelusuran lebih luas sebelum mengklaim kebaruan.</p>'
        +apCard("Jenis celah",types)
        +gaps
        +apCard("Pernyataan kebaruan tentatif",'<p>'+aEsc(r.novelty_statement)+'</p>')
        +(txt(r.positioning)?apCard("Posisi terhadap literatur terpilih",'<p>'+aEsc(r.positioning)+'</p>'):"")
        +(arr(r.cautions).length?apCard("Catatan keterbatasan analisis",apList(r.cautions)):"");
    }
    if(tool==="theory"){
      const theories=arr(r.theories).map(item=>'<article class="ap-card"><h3>'+aEsc(item.name)+'</h3><p>'+aEsc(item.core_idea)+'</p>'
        +'<p><strong>Relevansi:</strong> '+aEsc(item.relevance)+'</p>'+(txt(item.use)?'<p class="muted thin"><strong>Pemakaian:</strong> '+aEsc(item.use)+'</p>':"")+'</article>').join("");
      const constructs=arr(r.constructs).map(item=>'<article class="ap-card"><h3>'+aEsc(item.variable)+'</h3><p>'+aEsc(item.definition)+'</p>'
        +(arr(item.indicators).length?'<p class="thin"><strong>Indikator</strong></p>'+apTags(item.indicators):"")+'</article>').join("");
      const hypotheses=arr(r.hypotheses).map(item=>'<article class="ap-card"><h3>'+aEsc(item.code||"H")+'</h3><p>'+aEsc(item.statement)+'</p>'
        +(txt(item.direction)?'<p class="muted thin"><strong>Arah:</strong> '+aEsc(item.direction)+'</p>':"")
        +(txt(item.rationale)?'<p class="muted thin"><strong>Dasar:</strong> '+aEsc(item.rationale)+'</p>':"")+'</article>').join("");
      return '<p class="ap-warning">Nama teori dan konsep di bawah tidak disertai sitasi. Verifikasi sumber primer dan jangan mengutip nama teori tanpa membaca rujukannya.</p>'
        +'<h3 class="ap-subhead">Landasan teori</h3><div class="ap-card-grid">'+theories+'</div>'
        +'<h3 class="ap-subhead">Konstruk dan indikator</h3><div class="ap-card-grid">'+constructs+'</div>'
        +'<h3 class="ap-subhead">Hipotesis atau proposisi</h3><div class="ap-card-grid">'+hypotheses+'</div>'
        +apCard("Narasi kerangka berpikir",'<p>'+aEsc(r.framework_narrative)+'</p>')
        +(txt(r.caution)?apCard("Catatan verifikasi",'<p>'+aEsc(r.caution)+'</p>'):"");
    }
    if(tool==="method"){
      const rec=r.recommendation||{};
      const rows=[["Desain yang dipertimbangkan","design"],["Alasan","rationale"],["Unit analisis","unit_of_analysis"],["Populasi atau sumber data","population_or_sources"],["Sampling atau seleksi","sampling_or_selection"],["Pengumpulan data","data_collection"],["Rencana analisis","analysis_plan"],["Jaminan mutu","quality"],["Pertimbangan etik","ethics"]];
      const html='<dl class="ap-kv">'+rows.map(([label,key])=>'<div><dt>'+aEsc(label)+'</dt><dd>'+(txt(rec[key])?aEsc(rec[key]):'<span class="muted">Belum ditentukan — perlu diputuskan peneliti.</span>')+'</dd></div>').join("")+'</dl>';
      const alternatives=arr(r.alternatives).map(item=>'<article class="ap-card"><h3>'+aEsc(item.design)+'</h3><p>'+aEsc(item.fit)+'</p>'
        +(txt(item.tradeoff)?'<p class="muted thin"><strong>Kompromi:</strong> '+aEsc(item.tradeoff)+'</p>':"")+'</article>').join("");
      return '<p class="ap-warning">Rekomendasi ini adalah bahan pertimbangan desain. Tidak ada ukuran sampel, hasil, atau izin yang dikarang; putuskan dan verifikasi sendiri sebelum pengumpulan data.</p>'
        +apCard("Rekomendasi desain",html)
        +(arr(r.limitations).length?apCard("Keterbatasan yang perlu diantisipasi",apList(r.limitations)):"")
        +(alternatives?'<h3 class="ap-subhead">Alternatif desain</h3><div class="ap-card-grid">'+alternatives+'</div>':"")
        +(arr(r.preparation_checks).length?apCard("Periksa sebelum pengumpulan data",apList(r.preparation_checks)):"");
    }
    if(tool==="instrument"){
      const scale=r.scale||{},coverage=r.coverage||{missing:[]};
      const missing=arr(coverage.missing);
      const coverageHtml=missing.length
        ?'<p class="notice">Cakupan belum lengkap: '+aEsc(coverage.generated??arr(r.items).length)+' dari target '+aEsc(coverage.expected??"?")+' butir. Indikator berikut belum mencapai target: '+aEsc(missing.map(item=>item.variable+" — "+item.indicator+" ("+item.generated+"/"+item.expected+")").join("; "))+'</p>'
        :'<p class="ap-ok">Cakupan butir memenuhi target: '+aEsc(coverage.generated??arr(r.items).length)+' butir untuk '+aEsc(arr(r.blueprint).length)+' variabel. Ini hanya kelengkapan administratif, bukan bukti validitas.</p>';
      const scaleRows=arr(scale.options).map(option=>'<li><strong>'+aEsc(option.value)+'</strong> = '+aEsc(option.label)+'</li>').join("");
      const itemsTable='<div class="ap-table-wrap"><table class="ap-table"><thead><tr><th>No</th><th>Variabel</th><th>Indikator</th><th>Butir</th></tr></thead><tbody>'
        +arr(r.items).map(item=>'<tr><td>'+aEsc(item.number)+'</td><td>'+aEsc(item.variable)+'</td><td>'+aEsc(item.indicator)+'</td><td>'+aEsc(item.text)+(item.reversed?' <span class="ap-chip ap-chip-warn">Skor terbalik</span>':"")+'</td></tr>').join("")
        +'</tbody></table></div>';
      const blueprint=arr(r.blueprint).map(item=>'<li><strong>'+aEsc(item.variable)+'</strong> — '+aEsc(item.items)+' butir: '+aEsc(arr(item.indicators).join("; "))+'</li>').join("");
      return '<p class="ap-warning">Butir kuesioner adalah draf awal. Wajib diuji validitas isi oleh ahli, keterbacaan, dan reliabilitas pada data pilot sebelum disebut tervalidasi.</p>'
        +'<p class="muted thin">'+aEsc([r.respondent?"Responden: "+r.respondent:"",scale.label?"Skala: "+scale.label:""].filter(Boolean).join(" · "))+'</p>'
        +apCard("Pengantar",'<p>'+aEsc(r.introduction)+'</p>')
        +apCard("Petunjuk pengisian",'<p>'+aEsc(r.instructions)+'</p>')
        +'<div class="ap-two-col">'+apCard("Skala jawaban",'<ul class="ap-list">'+scaleRows+'</ul>')+apCard("Cakupan butir",coverageHtml+(blueprint?'<ul class="ap-list">'+blueprint+'</ul>':""))+'</div>'
        +apCard("Butir kuesioner",itemsTable)
        +apCard("Catatan validasi",apList(r.validation_notes));
    }
    if(tool==="stats"){
      const primary=r.primary||{};
      return apCard("Kandidat uji utama",'<p class="ap-primary-test">'+aEsc(primary.test)+'</p>'
          +'<dl class="ap-kv"><div><dt>Alasan</dt><dd>'+aEsc(primary.why)+'</dd></div>'
          +'<div><dt>Ukuran efek</dt><dd>'+aEsc(primary.effect_size)+'</dd></div>'
          +'<div><dt>Pelaporan</dt><dd>'+aEsc(primary.reporting)+'</dd></div></dl>')
        +apCard("Asumsi yang harus diperiksa",apList(primary.assumptions))
        +(arr(r.alternatives).length?apCard("Alternatif",'<ul class="ap-list">'+arr(r.alternatives).map(item=>'<li><strong>'+aEsc(item.test)+'</strong> — '+aEsc(item.when)+'</li>').join("")+'</ul>'):"")
        +'<div class="ap-two-col">'+apCard("Visualisasi yang disarankan",apList(r.visualizations))+apCard("Pemeriksaan data",apList(r.data_checks))+'</div>'
        +apCard("Catatan sampel",'<p>'+aEsc(r.sample_note)+'</p>')
        +apCard("Peringatan",apList(r.cautions));
    }
    if(tool==="interpret"){
      const findings=arr(r.key_findings).map(item=>'<article class="ap-finding"><blockquote class="ap-quote">'+aEsc(item.quote)+'<cite>Kutipan dari keluaran sumber</cite></blockquote><p>'+aEsc(item.meaning)+'</p></article>').join("");
      return apCard("Ringkasan hati-hati",'<p>'+aEsc(r.summary)+'</p>')
        +(arr(r.key_findings).length?'<section class="ap-card"><h3>Temuan yang dikutip</h3>'+findings+'</section>':'<p class="notice">Tidak ada usulan temuan dengan kutipan yang cocok persis dengan keluaran sumber. Baca keluaran asli dan jangan mengandalkan interpretasi ini.</p>')
        +(Number(r.unverified_omitted)>0?'<p class="notice">'+aEsc(r.unverified_omitted)+' usulan temuan dibuang karena kutipannya tidak cocok persis dengan keluaran sumber.</p>':"")
        +apCard("Kalimat pelaporan usulan",apList(r.reporting_sentences))
        +'<div class="ap-two-col">'+apCard("Peringatan",apList(r.cautions))+apCard("Pemeriksaan berikutnya",apList(r.next_checks))+'</div>';
    }
    if(tool==="transcript"){
      const stats=r.stats||{};
      const statCells=[["Karakter",stats.characters],["Kata",stats.words],["Kalimat",stats.sentences],["Segmen",stats.segments],["Giliran pembicara",stats.speaker_turns],["Istilah unik",stats.unique_terms]]
        .map(([label,value])=>'<div><dt>'+aEsc(label)+'</dt><dd>'+aEsc(value??0)+'</dd></div>').join("");
      const terms=arr(r.top_terms).map(item=>'<span class="ap-tag">'+aEsc(item.term)+' <b>'+aEsc(item.count)+'</b></span>').join("");
      const speakers=arr(stats.speakers).map(item=>'<span class="ap-tag">'+aEsc(item.name)+' <b>'+aEsc(item.turns)+'</b></span>').join("");
      const themes=arr(r.themes).map(theme=>'<article class="ap-card"><h3>'+aEsc(theme.label)+'</h3><p>'+aEsc(theme.definition)+'</p>'
        +arr(theme.quotes).map(quote=>'<blockquote class="ap-quote">'+aEsc(quote.text)+'<cite>Segmen #'+aEsc(quote.segment)+'</cite></blockquote>').join("")+'</article>').join("");
      return '<p class="ap-warning">'+aEsc(r.local_note||"Statistik leksikal ini hanya bantuan awal, bukan analisis tematik tervalidasi.")+'</p>'
        +apCard("Statistik transkrip",'<dl class="ap-kv ap-kv-compact">'+statCells+'</dl>')
        +'<div class="ap-two-col">'+apCard("Istilah paling sering",terms?'<div class="ap-tags">'+terms+'</div>':apNote("Tidak cukup istilah isi."))+apCard("Pembicara terdeteksi",speakers?'<div class="ap-tags">'+speakers+'</div>':apNote("Tidak ada label pembicara bergaya 'Nama: …' yang terdeteksi."))+'</div>'
        +(r.mode==="ai"?'<h3 class="ap-subhead">Usulan tema (draf AI, wajib ditinjau)</h3>'+(themes||apNote("AI tidak mengembalikan tema yang valid.")):'<p class="muted thin">Mode lokal tidak membentuk tema. Untuk usulan tema berbasis segmen, gunakan tombol "Analisis lokal + usulan tema AI" di formulir.</p>')
        +apNote("Segmen yang dianalisis: "+(r.segments_analyzed??0)+".");
    }
    if(tool==="abstract"){
      const structured=r.abstract_structured||{};
      const labels=[["background","Latar belakang"],["objective","Tujuan"],["methods","Metode"],["results","Hasil"],["conclusions","Kesimpulan"]];
      const structuredHtml='<div class="ap-two-col">'+labels.map(([key,label])=>apCard(label,txt(structured[key])?'<p>'+aEsc(structured[key])+'</p>':apNote("Tidak tersedia di sumber; dibiarkan kosong agar tidak mengarang."))).join("")+'</div>';
      const conversion=arr(r.conversion).length?'<div class="ap-table-wrap"><table class="ap-table"><thead><tr><th>Bagian tesis</th><th>Bagian artikel</th><th>Tindakan</th><th>Catatan</th></tr></thead><tbody>'
        +arr(r.conversion).map(item=>'<tr><td>'+aEsc(item.thesis_section)+'</td><td>'+aEsc(item.article_section)+'</td><td>'+aEsc(item.action)+'</td><td>'+aEsc(item.note)+'</td></tr>').join("")+'</tbody></table></div>':apNote("Tidak ada rencana konversi yang dikembalikan.");
      const existing=apHasAbstractHeading(p?.draft);
      let insert=apNote("Akses hanya baca atau mode web: abstrak dapat disalin, tetapi tidak disisipkan ke naskah.");
      if(can){
        insert=existing
          ?'<p class="notice">Naskah sudah memiliki bagian Abstrak/Abstract. Litreva tidak menimpanya; salin teks di atas secara manual bila perlu.</p>'
          :'<div class="actions"><button type="button" class="btn primary" data-ap-insert-abstract="1">Sisipkan abstrak ke naskah</button></div><p class="muted thin">Abstrak dan kata kunci disisipkan setelah baris judul (atau di awal naskah) tanpa menghapus isi lama. Draf sebelumnya disimpan ke riwayat revisi.</p>';
      }
      return '<section class="ap-card"><div class="ap-title-row"><div><h3>'+aEsc(r.title||p?.name||"Judul belum tersedia")+'</h3><p class="muted thin">Sumber: '+aEsc((r.source_stats?.characters??0)+" karakter · "+(r.source_stats?.words??0)+" kata")+'</p></div>'
        +(can&&txt(r.title)?'<button type="button" class="mini" data-ap-abstract-title="1">Pakai judul ini</button>':"")+'</div></section>'
        +'<h3 class="ap-subhead">Abstrak terstruktur</h3>'+structuredHtml
        +apCard("Abstrak naratif",'<p>'+aEsc(r.abstract_unstructured)+'</p>')
        +'<div class="ap-two-col">'+apCard("Kata kunci",apTags(r.keywords))+apCard("Sorotan",apList(r.highlights))+'</div>'
        +'<h3 class="ap-subhead">Konversi tesis menjadi artikel</h3>'+apCard("",conversion)
        +(arr(r.integrity_notes).length?apCard("Catatan integritas dan kelengkapan",apList(r.integrity_notes)):"")
        +'<section class="ap-card"><h3>Gunakan abstrak ini</h3>'+insert+'</section>';
    }
    if(tool==="defense"){
      const answers=(p?.methods?.assistant?.defenseAnswers&&typeof p.methods.assistant.defenseAnswers==="object")?p.methods.assistant.defenseAnswers:{};
      const questions=arr(r.questions).map((question,index)=>{
        const answer=String(answers[String(index)]??"");
        const input=can
          ?'<label for="ap-defense-'+index+'">Jawaban latihan Anda</label><textarea id="ap-defense-'+index+'" data-ap-defense-answer="'+index+'" rows="4" maxlength="2500" placeholder="Tulis jawaban lisan Anda dalam bentuk poin atau paragraf…">'+aEsc(answer)+'</textarea>'
            +'<div class="actions"><button type="button" class="btn" data-ap-defense-check="'+index+'">Simpan &amp; periksa cakupan poin</button></div>'
          :(answer?'<p><strong>Jawaban tersimpan:</strong> '+aEsc(answer)+'</p>':"");
        return '<article class="ap-card ap-defense-q" data-ap-defense-card="'+index+'"><div class="ap-q-head"><span class="ap-qnum">'+aEsc(question.number??index+1)+'</span><div><span class="ap-chip">'+aEsc(question.category||"umum")+'</span><h3>'+aEsc(question.question)+'</h3></div></div>'
          +(txt(question.why)?'<p class="muted thin"><strong>Mengapa ditanyakan:</strong> '+aEsc(question.why)+'</p>':"")
          +'<div class="ap-keypoints"><strong>Poin jawaban yang diharapkan</strong>'+apList(question.key_points)+'</div>'
          +(txt(question.follow_up)?'<p class="muted thin"><strong>Tindak lanjut:</strong> '+aEsc(question.follow_up)+'</p>':"")
          +input+'<div class="ap-defense-feedback" data-ap-defense-feedback="'+index+'">'+(answer?apCoverageHtml(question.key_points,answer):"")+'</div></article>';
      }).join("");
      return '<p class="ap-warning">Pertanyaan ini adalah simulasi latihan, bukan pertanyaan resmi penguji. Poin jawaban adalah kerangka yang harus Anda sesuaikan dengan naskah dan data Anda.</p>'
        +(arr(r.preparation_notes).length?apCard("Pengingat persiapan",apList(r.preparation_notes)):"")
        +questions;
    }
    return apNote("Tidak ada tampilan untuk alat ini.");
  }
  function apPlain(tool,r){
    r=r&&typeof r==="object"?r:{};
    const lines=[],push=(...items)=>items.forEach(item=>{if(item!==undefined&&item!==null&&String(item).trim()!=="")lines.push(String(item));});
    push("Draf ini memerlukan verifikasi peneliti.", "");
    if(tool==="topic"){
      push("OPSI JUDUL");arr(r.titles).forEach(title=>push("- "+title));push("");
      push("RUMUSAN MASALAH",r.problem_statement,"","PERTANYAAN RISET");arr(r.research_questions).forEach(item=>push("- "+item));
      push("","TUJUAN");arr(r.objectives).forEach(item=>push("- "+item));
      push("","CELAH AWAL",r.gap_summary,"","USULAN KEBARUAN",r.novelty,"","KATA KUNCI",arr(r.keywords).join(", "));
    }else if(tool==="gap"){
      push("JENIS CELAH");arr(r.gap_types).forEach(item=>push("- "+item.type+": "+item.explanation));
      push("","CELAH");arr(r.gaps).forEach((gap,index)=>{push((index+1)+". "+gap.statement);arr(gap.supporting_ids).forEach(id=>push("   Bukti: "+id));if(txt(gap.verification))push("   Verifikasi: "+gap.verification);});
      push("","KEBARUAN",r.novelty_statement,"","POSISI",r.positioning);
      if(arr(r.cautions).length)push("","CATATAN");arr(r.cautions).forEach(item=>push("- "+item));
    }else if(tool==="theory"){
      push("TEORI");arr(r.theories).forEach(item=>push("- "+item.name+": "+item.core_idea+" Relevansi: "+item.relevance));
      push("","KONSTRUK");arr(r.constructs).forEach(item=>push("- "+item.variable+": "+item.definition+" Indikator: "+arr(item.indicators).join("; ")));
      push("","HIPOTESIS");arr(r.hypotheses).forEach(item=>push("- "+(item.code||"H")+": "+item.statement));
      push("","KERANGKA",r.framework_narrative,"",r.caution);
    }else if(tool==="method"){
      const rec=r.recommendation||{};
      [["Desain","design"],["Alasan","rationale"],["Unit analisis","unit_of_analysis"],["Populasi/sumber","population_or_sources"],["Sampling/seleksi","sampling_or_selection"],["Pengumpulan data","data_collection"],["Rencana analisis","analysis_plan"],["Jaminan mutu","quality"],["Etik","ethics"]].forEach(([label,key])=>push(label+": "+(txt(rec[key])||"—")));
      push("","KETERBATASAN");arr(r.limitations).forEach(item=>push("- "+item));
      push("","ALTERNATIF");arr(r.alternatives).forEach(item=>push("- "+item.design+": "+item.fit+" Kompromi: "+item.tradeoff));
      push("","PERIKSA SEBELUM PENGUMPULAN DATA");arr(r.preparation_checks).forEach(item=>push("- "+item));
    }else if(tool==="instrument"){
      push("PENGANTAR",r.introduction,"","PETUNJUK",r.instructions,"","SKALA",(r.scale?.label||""));
      arr(r.scale?.options).forEach(option=>push("- "+option.value+" = "+option.label));
      push("","BUTIR");arr(r.items).forEach(item=>push(item.number+". ["+item.variable+" | "+item.indicator+"] "+item.text+(item.reversed?" (skor terbalik)":"")));
      push("","CATATAN VALIDASI");arr(r.validation_notes).forEach(item=>push("- "+item));
    }else if(tool==="stats"){
      const primary=r.primary||{};
      push("KANDIDAT UJI UTAMA",primary.test,"","ALASAN",primary.why,"","UKURAN EFEK",primary.effect_size,"","ASUMSI");arr(primary.assumptions).forEach(item=>push("- "+item));
      push("","ALTERNATIF");arr(r.alternatives).forEach(item=>push("- "+item.test+": "+item.when));
      push("","VISUALISASI");arr(r.visualizations).forEach(item=>push("- "+item));
      push("","PEMERIKSAAN DATA");arr(r.data_checks).forEach(item=>push("- "+item));
      push("","CATATAN SAMPEL",r.sample_note,"","PERINGATAN");arr(r.cautions).forEach(item=>push("- "+item));
    }else if(tool==="interpret"){
      push("RINGKASAN",r.summary,"","TEMUAN");arr(r.key_findings).forEach(item=>push("- \""+item.quote+"\" → "+item.meaning));
      push("","KALIMAT PELAPORAN");arr(r.reporting_sentences).forEach(item=>push("- "+item));
      push("","PERINGATAN");arr(r.cautions).forEach(item=>push("- "+item));
      push("","PEMERIKSAAN BERIKUTNYA");arr(r.next_checks).forEach(item=>push("- "+item));
    }else if(tool==="transcript"){
      const stats=r.stats||{};
      push("STATISTIK LEKSIKAL",Object.entries(stats).filter(([key])=>!Array.isArray(stats[key])).map(([key,value])=>key+": "+value).join(" · "));
      push("ISTILAH SERING: "+arr(r.top_terms).map(item=>item.term+" ("+item.count+")").join(", "));
      if(arr(r.themes).length){push("","USULAN TEMA (DRAF AI)");arr(r.themes).forEach((theme,index)=>{push((index+1)+". "+theme.label+": "+theme.definition);arr(theme.quotes).forEach(quote=>push("   Segmen #"+quote.segment+": "+quote.text));});}
      push("",r.local_note||"");
    }else if(tool==="abstract"){
      push("JUDUL",r.title,"");
      const structured=r.abstract_structured||{};
      push("ABSTRAK TERSTRUKTUR");[["Latar belakang","background"],["Tujuan","objective"],["Metode","methods"],["Hasil","results"],["Kesimpulan","conclusions"]].forEach(([label,key])=>{if(txt(structured[key]))push(label+": "+structured[key]);});
      push("","ABSTRAK NARATIF",r.abstract_unstructured,"","KATA KUNCI",arr(r.keywords).join(", "));
      if(arr(r.highlights).length){push("","SOROTAN");arr(r.highlights).forEach(item=>push("- "+item));}
      if(arr(r.conversion).length){push("","KONVERSI TESIS KE ARTIKEL");arr(r.conversion).forEach(item=>push("- "+item.thesis_section+" → "+item.article_section+" ("+item.action+"): "+item.note));}
      if(arr(r.integrity_notes).length){push("","CATATAN INTEGRITAS");arr(r.integrity_notes).forEach(item=>push("- "+item));}
    }else if(tool==="defense"){
      push("PERSIAPAN");arr(r.preparation_notes).forEach(item=>push("- "+item));
      push("","PERTANYAAN LATIHAN");arr(r.questions).forEach(item=>{push(item.number+". ["+(item.category||"umum")+"] "+item.question);push("   Poin jawaban: "+arr(item.key_points).join("; "));if(txt(item.follow_up))push("   Tindak lanjut: "+item.follow_up);});
    }
    return lines.join("\n").trim();
  }
  const AP_STOP=new Set("yang dengan untuk dari dalam pada adalah akan atau karena oleh sebagai bahwa ini itu tidak juga saya kami kita mereka dia anda bisa dapat sudah belum lebih sangat kalau jika ketika saat agar supaya tentang seperti secara memang hanya saja maka jadi ada bagi para suatu sebuah tersebut lagi harus ingin mau banyak semua setiap antara tanpa sampai hingga sehingga namun tetapi tapi sedang masih pernah mungkin pasti biasa terus lalu kemudian begitu gitu kayak sekarang hari orang hal cara buat bikin ambil kasih bilang ngomong mikir lihat tahu paham mengerti merasa rasa sama that this with have from they were their there which would could should about what when where also into than then them these those been being because while after before very just like more most some such only over under your yours ours myself really think know going want make made does did doing".split(" "));
  function apTokens(value){
    return (String(value||"").toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(word=>word.length>=4&&!AP_STOP.has(word));
  }
  function apCoverage(keyPoints,answer){
    const answerTokens=new Set(apTokens(answer));
    const points=arr(keyPoints).map(point=>{
      const words=[...new Set(apTokens(point))];
      const matched=words.filter(word=>answerTokens.has(word));
      return {point:String(point||""),matched,covered:words.length?matched.length>0:false};
    });
    const covered=points.filter(point=>point.covered).length;
    return {total:points.length,covered,percent:points.length?Math.round(covered/points.length*100):0,points};
  }
  function apCoverageHtml(keyPoints,answer){
    if(!txt(answer))return "";
    const coverage=apCoverage(keyPoints,answer);
    const items=coverage.points.map(point=>'<li class="'+(point.covered?"ap-covered":"ap-missed")+'">'+(point.covered?"Terlihat: ":"Belum terlihat: ")+aEsc(point.point)+'</li>').join("");
    return '<div class="ap-coverage"><div class="ap-coverage-head"><strong>Cakupan poin kata kunci: '+coverage.percent+'%</strong><span>'+coverage.covered+' / '+coverage.total+' poin</span></div>'
      +'<div class="ap-meter" role="img" aria-label="Cakupan poin '+coverage.percent+'%"><span style="width:'+coverage.percent+'%"></span></div>'
      +'<p class="muted thin">Estimasi heuristik dari kecocokan kata pada poin jawaban; bukan skor resmi dan bukan penilaian kualitas jawaban.</p>'
      +(items?'<ul class="ap-list ap-coverage-list">'+items+'</ul>':"")+'</div>';
  }
  function apResultPanel(tool){
    const entry=apResults()[tool],result=entry?.result;
    const head='<div class="ap-result-head"><div><h2>Hasil</h2><p class="muted thin">'+(result?'Tersimpan '+aEsc(apDate(entry.at)):'Belum ada hasil tersimpan')+'</p></div>'
      +(result?'<div class="actions">'+apModeChip(result.mode)+'<button type="button" class="btn mini" id="ap-copy-result">Salin teks</button></div>':"")+'</div>';
    const body=result
      ?(txt(result.disclaimer)?'<p class="ap-disclaimer">'+aEsc(result.disclaimer)+'</p>':"")+apResultBody(tool,result)
      :apEmptyResult(tool);
    return '<section id="ap-result" class="panel ap-result-panel" aria-live="polite">'+head+body+'</section>';
  }
  function apFormPanel(tool){
    const values=apValues(tool),toolCfg=AP_TOOLS[tool];
    return '<section class="panel ap-form-panel"><div class="ap-panel-head"><div><h2>'+aEsc(toolCfg.label)+'</h2><p class="muted thin">'+aEsc(toolCfg.hint)+'</p></div><span class="ap-chip">'+(toolCfg.ai?"AI":"Lokal")+'</span></div>'
      +'<form id="assistant-form" class="stack ap-form" data-ap-form="'+aEsc(tool)+'" novalidate>'+apFormContent(tool,values)+'</form></section>';
  }
  function apRefreshHints(tool,form){
    if(!form)return;
    if(tool==="gap"){
      const count=form.querySelectorAll('input[name="paper_ids"]:checked').length,label=form.querySelector("#ap-pick-count");
      if(label)label.textContent=count+" referensi dipilih"+(count>25?" — maksimal 25, kurangi pilihan.":"");
    }else if(tool==="transcript"){
      const value=form.querySelector('[name="transcript"]')?.value||"",label=form.querySelector("#ap-transcript-count");
      if(label)label.textContent=value.length+" karakter · "+((value.trim().match(/\S+/g)||[]).length)+" kata (40–60.000 karakter)";
    }else if(tool==="interpret"){
      const value=form.querySelector('[name="output"]')?.value||"",label=form.querySelector("#ap-interpret-count");
      if(label)label.textContent=value.length+" / 12.000 karakter";
    }else if(tool==="abstract"){
      const override=form.querySelector('[name="text"]')?.value||"",draft=String(p?.draft||"").trim().length;
      const source=override.trim()?override.trim().length:draft,label=form.querySelector("#ap-abstract-count");
      if(label)label.textContent="Naskah proyek: "+draft+" karakter · teks tempelan: "+override.trim().length+" karakter · sumber terpilih: "+source+" karakter"+(source<200?" (kurang dari 200)":"");
    }
  }
  function apGatherForm(form){
    const data={};
    for(const element of [...form.elements]){
      if(!element.name||element.disabled)continue;
      if(element.type==="checkbox"){
        if(element.name==="paper_ids"){(data.paper_ids=data.paper_ids||[]);if(element.checked)data.paper_ids.push(element.value);}
        else data[element.name]=element.checked;
      }else data[element.name]=element.value;
    }
    return data;
  }
  async function apRunTool(tool,overrides={}){
    const form=document.querySelector("#assistant-form"),toolCfg=AP_TOOLS[tool];
    if(!apCanRun())throw Error(typeof catalog!=="undefined"&&catalog?.staticWeb?"Asisten riset memerlukan server Litreva lokal.":"Hanya pemilik proyek yang dapat menjalankan alat ini.");
    if(toolCfg.ai&&!catalog.ai)throw Error("Aktifkan Penyedia AI terlebih dahulu.");
    let input=form&&form.dataset.apForm===tool?apGatherForm(form):{...(apCache[apCacheKey(tool)]||apDefaults(tool))};
    apCache[apCacheKey(tool)]=input;
    const payload={...input,...overrides};
    if(tool==="transcript")payload.consent=payload.ai===true;
    else if(toolCfg.ai)payload.consent=true;
    else delete payload.consent;
    if(tool==="gap"&&(!Array.isArray(payload.paper_ids)||!payload.paper_ids.length))throw Error("Pilih setidaknya satu referensi dari Pustaka proyek.");
    if(tool==="gap"&&payload.paper_ids.length>25)throw Error("Pilih maksimal 25 referensi.");
    if(tool==="transcript"&&payload.ai===true&&!catalog.ai)throw Error("Penyedia AI belum aktif.");
    const draftLen=String(p?.draft||"").trim().length;
    if(tool==="abstract"&&!txt(payload.text)&&draftLen<200)throw Error("Sediakan naskah minimal 200 karakter: simpan naskah proyek atau tempel teks pengganti.");
    if(tool==="defense"&&draftLen<200)throw Error("Simpan naskah minimal 200 karakter sebelum membuat latihan sidang.");
    if(pending)await save();
    const result=await json("/api/assistant",{project_id:p.id,tool,payload});
    if(!result||typeof result!=="object")throw Error("Jawaban asisten tidak valid.");
    const hadAssistant=Object.hasOwn(p.methods||{},"assistant");
    const state=apEnsure(),previousResults={...state.results},previousAnswers={...state.defenseAnswers},previousUpdated=state.updatedAt;
    const at=new Date().toISOString();
    state.results[tool]={at,result};
    if(tool==="defense")state.defenseAnswers={};
    state.updatedAt=at;
    try{await save();}catch(error){
      if(!hadAssistant)delete p.methods.assistant;
      else {state.results=previousResults;state.defenseAnswers=previousAnswers;state.updatedAt=previousUpdated;}
      throw error;
    }
    render();
    notify(toolCfg.ai||payload.ai===true?toolCfg.label+" tersimpan sebagai draf.":"Hasil "+toolCfg.label.toLowerCase()+" tersimpan.");
    if(typeof matchMedia==="function"&&matchMedia("(max-width: 980px)").matches){
      requestAnimationFrame(()=>{const panel=document.querySelector("#ap-result");if(panel)panel.scrollIntoView({block:"nearest"});});
    }
  }
  async function apApplyField(changes,message){
    if(!apCanRun())throw Error("Hanya pemilik proyek yang dapat mengubah data proyek.");
    const before={};for(const key of Object.keys(changes))before[key]=p[key];
    Object.assign(p,changes);
    try{await save();}catch(error){Object.assign(p,before);throw error;}
    render();notify(message);
  }
  async function apInsertAbstract(result){
    if(!apCanRun())throw Error("Hanya pemilik proyek yang dapat mengubah naskah.");
    const draft=String(p.draft||"");
    if(apHasAbstractHeading(draft))throw Error("Naskah sudah memiliki bagian Abstrak/Abstract. Salin abstrak secara manual agar tidak menimpa tulisan Anda.");
    const abstractText=txt(result.abstract_unstructured)||Object.values(result.abstract_structured||{}).map(txt).filter(Boolean).join(" ");
    if(!abstractText)throw Error("Abstrak belum tersedia.");
    const english=String(result.language||"").toLowerCase()==="english";
    const heading=english?"Abstract":"Abstrak",keywordLabel=english?"Keywords":"Kata kunci";
    const keywords=arr(result.keywords).map(txt).filter(Boolean);
    const block="## "+heading+"\n\n"+abstractText+(keywords.length?"\n\n**"+keywordLabel+":** "+keywords.join(", "):"");
    const normalized=draft.replace(/\r\n/g,"\n").trim();
    let nextDraft;
    if(!normalized)nextDraft="# "+txt(result.title||p.name||"Manuskrip")+"\n\n"+block;
    else if(/^#\s+/.test(normalized.split("\n")[0].trim())){
      const lines=normalized.split("\n"),titleLine=lines.shift();
      nextDraft=titleLine+"\n\n"+block+(lines.join("\n").trim()?"\n\n"+lines.join("\n").trim():"");
    }else nextDraft="# "+txt(result.title||p.name||"Manuskrip")+"\n\n"+block+"\n\n"+normalized;
    const beforeDraft=p.draft,beforeHistory=p.history,beforeAi=p.ai_history,at=new Date().toISOString();
    const history=Array.isArray(p.history)?[...p.history]:[];
    const aiHistory=Array.isArray(p.ai_history)?[...p.ai_history]:[];
    if(normalized)history.push({text:beforeDraft||"",at,action:"Sebelum menyisipkan abstrak asisten"});
    aiHistory.push({at,action:"Menyisipkan abstrak dari Asisten riset",model:typeof catalog!=="undefined"&&catalog?.provider?catalog.provider:"ai"});
    p.history=history;p.ai_history=aiHistory;p.draft=nextDraft;
    try{await save();}catch(error){
      p.draft=beforeDraft;
      if(beforeHistory===undefined)delete p.history;else p.history=beforeHistory;
      if(beforeAi===undefined)delete p.ai_history;else p.ai_history=beforeAi;
      throw error;
    }
    render();notify("Abstrak disisipkan setelah judul. Periksa dan sunting sebelum dipakai.");
  }
  async function apCopyText(text){
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return;}
    const area=document.createElement("textarea");area.value=text;area.style.position="fixed";area.style.opacity="0";document.body.append(area);area.select();
    try{if(!document.execCommand("copy"))throw Error("clipboard");}finally{area.remove();}
  }
  function apDefenseAnswers(){
    const answers={};
    for(const area of root.querySelectorAll("[data-ap-defense-answer]"))answers[area.dataset.apDefenseAnswer]=area.value;
    return answers;
  }
  async function apCheckDefense(index){
    if(!apCanRun())throw Error("Hanya pemilik proyek yang dapat menyimpan jawaban latihan.");
    const answers=apDefenseAnswers();
    if(!txt(answers[String(index)]))throw Error("Tulis jawaban terlebih dahulu sebelum memeriksa cakupan poin.");
    const hadAssistant=Object.hasOwn(p.methods||{},"assistant");
    const state=apEnsure(),previous={...state.defenseAnswers},previousUpdated=state.updatedAt;
    state.defenseAnswers=answers;state.updatedAt=new Date().toISOString();
    try{await save();}catch(error){
      if(!hadAssistant)delete p.methods.assistant;
      else {state.defenseAnswers=previous;state.updatedAt=previousUpdated;}
      throw error;
    }
    const result=apResults().defense?.result||{},questions=arr(result.questions);
    for(const element of root.querySelectorAll("[data-ap-defense-feedback]")){
      const position=Number(element.dataset.apDefenseFeedback),question=questions[position];
      if(question)element.innerHTML=apCoverageHtml(question.key_points,answers[String(position)]||"");
    }
    notify("Jawaban latihan disimpan. Cakupan poin dihitung secara heuristik, bukan skor resmi.");
  }
  function apExportAll(){
    const state=p.methods?.assistant||{},results=apResults();
    const entries=Object.fromEntries(Object.entries(results).map(([key,entry])=>[key,{savedAt:entry?.at||"",result:entry?.result||null}]));
    const payload={project:{id:p.id,name:p.name,question:p.question},exportedAt:new Date().toISOString(),notice:"Semua keluaran adalah draf yang wajib diverifikasi peneliti.",results:entries,defenseAnswers:state.defenseAnswers||{}};
    if(typeof reviewDownload==="function")reviewDownload("litreva-asisten-riset.json",JSON.stringify(payload,null,2),"application/json");
  }
  function bindAssistant(){
    const tool=apActiveTool,form=root.querySelector("#assistant-form");
    const sync=()=>{
      if(!form)return;
      apCache[apCacheKey(tool)]=apGatherForm(form);
      apRefreshHints(tool,form);
    };
    if(form){
      form.addEventListener("input",sync);
      form.addEventListener("change",sync);
      form.onsubmit=event=>{
        event.preventDefault();
        run(()=>apRunTool(tool,{}),event.submitter||form.querySelector('button[type="submit"]'));
      };
      form.querySelectorAll("[data-ap-run-ai]").forEach(button=>button.onclick=()=>run(()=>apRunTool(tool,{ai:true,consent:true}),button));
      form.querySelectorAll("[data-ap-pick]").forEach(button=>button.onclick=()=>{
        const boxes=[...form.querySelectorAll('input[name="paper_ids"]')],mode=button.dataset.apPick;
        if(mode==="clear")boxes.forEach(box=>box.checked=false);
        else {
          const papers=apEvidencePapers(),withAbstract=new Map(papers.filter(paper=>txt(paper.abstract).length>=20).slice(0,20).map(paper=>[paper.id,true]));
          if(!withAbstract.size){notify("Tidak ada referensi berabstrak di Pustaka proyek.");return;}
          boxes.forEach(box=>{box.checked=withAbstract.has(box.value);});
        }
        sync();
      });
      sync();
    }
    root.querySelectorAll("[data-ap-tool],[data-ap-open-tool]").forEach(button=>button.onclick=()=>{
      const next=button.dataset.apTool||button.dataset.apOpenTool;
      if(!AP_TOOLS[next])return;
      apActiveTool=next;render();
    });
    const exportButton=root.querySelector("#ap-export-all");
    if(exportButton)exportButton.onclick=apExportAll;
    const copyButton=root.querySelector("#ap-copy-result");
    if(copyButton)copyButton.onclick=async()=>{
      try{
        const entry=apResults()[tool],result=entry?.result;
        if(!result)throw Error("Belum ada hasil untuk disalin.");
        await apCopyText(apPlain(tool,result));notify("Teks hasil disalin.");
      }catch(error){notify("Gagal menyalin: "+error.message);}
    };
    root.querySelectorAll("[data-ap-title]").forEach(button=>button.onclick=()=>run(async()=>{
      const result=apResults().topic?.result||{},title=arr(result.titles)[Number(button.dataset.apTitle)];
      if(!txt(title))throw Error("Judul tidak ditemukan.");
      await apApplyField({name:txt(title).slice(0,160)},"Nama proyek diperbarui dari opsi judul.");
    },button));
    root.querySelectorAll("[data-ap-question]").forEach(button=>button.onclick=()=>run(async()=>{
      const result=apResults().topic?.result||{};
      if(!txt(result.problem_statement))throw Error("Rumusan masalah tidak ditemukan.");
      await apApplyField({question:txt(result.problem_statement).slice(0,600)},"Pertanyaan riset proyek diperbarui. Periksa kembali di Overview.");
    },button));
    root.querySelectorAll("[data-ap-abstract-title]").forEach(button=>button.onclick=()=>run(async()=>{
      const result=apResults().abstract?.result||{};
      if(!txt(result.title))throw Error("Judul tidak ditemukan.");
      await apApplyField({name:txt(result.title).slice(0,160)},"Nama proyek diperbarui dari judul abstrak.");
    },button));
    root.querySelectorAll("[data-ap-insert-abstract]").forEach(button=>button.onclick=()=>run(async()=>{
      const result=apResults().abstract?.result;
      if(!result)throw Error("Abstrak belum tersedia.");
      await apInsertAbstract(result);
    },button));
    root.querySelectorAll("[data-ap-defense-check]").forEach(button=>button.onclick=()=>run(()=>apCheckDefense(Number(button.dataset.apDefenseCheck)),button));
  }
  window.renderAssistant=function renderAssistant(){
    if(typeof p==="undefined"||!p){
      if(typeof root!=="undefined")root.innerHTML=heading("Asisten riset","Pilih atau buat proyek terlebih dahulu untuk menggunakan alur riset terpandu.");
      return;
    }
    if(!AP_TOOLS[apActiveTool])apActiveTool="topic";
    const results=apResults(),hasAny=Object.values(results).some(entry=>entry?.result);
    const actions=hasAny?'<button type="button" class="btn" id="ap-export-all">Ekspor semua hasil JSON</button>':"";
    root.innerHTML=heading("Asisten riset terpandu","Alur 10 tahap dan alat tanpa prompt untuk merancang riset, menganalisis data, dan menyiapkan publikasi.",actions)
      +apAccessNotice()
      +apFlowHtml()
      +'<div class="ap-workspace"><div class="ap-tabs-row">'+apTabsHtml()+'</div>'
      +'<div class="ap-layout">'+apFormPanel(apActiveTool)+apResultPanel(apActiveTool)+'</div></div>';
    bindAssistant();
  };
})();
