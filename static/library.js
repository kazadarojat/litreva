/* Zotero-style library workspace and its integration with the rest of the project. */
const LIB_COLORS=[
  {key:"red",label:"Merah",hex:"#c94545"},
  {key:"orange",label:"Oranye",hex:"#d97a2b"},
  {key:"yellow",label:"Kuning",hex:"#c9a227"},
  {key:"green",label:"Hijau",hex:"#3f8a55"},
  {key:"teal",label:"Teal",hex:"#2f8f8a"},
  {key:"blue",label:"Biru",hex:"#3b6fb5"},
  {key:"purple",label:"Ungu",hex:"#7a56b3"},
  {key:"magenta",label:"Magenta",hex:"#b84a84"},
  {key:"gray",label:"Abu-abu",hex:"#7b8580"}
];
const LIB_READING={unread:"Belum dibaca",reading:"Sedang dibaca",read:"Sudah dibaca"};
const LIB_KINDS={article:"Artikel jurnal",book:"Buku",incollection:"Bab buku",inproceedings:"Prosiding",proceedings:"Prosiding",
  techreport:"Laporan teknis",phdthesis:"Disertasi atau tesis",dataset:"Dataset",online:"Sumber daring",misc:"Lainnya"};
const LIB_SERIOUS=["retracted","withdrawal","expression_of_concern"];
const LIB_SORTS=[["added","Urutan pustaka"],["title","Judul"],["author","Penulis pertama"],["year","Tahun"],
  ["journal","Jurnal"],["rating","Rating"],["reading","Status baca"]];
const LIB_FILTER_DEFAULTS={titleAuthor:"",journal:"",yearFrom:"",yearTo:"",tag:"",kind:"",reading:"","minRating":"",
  integrity:"",hasPdf:"",hasNotes:"",hasAnnotations:"",favorite:false,manualPdf:false,collection:""};
const LIB_STYLES=[["existing","Litreva (gaya bawaan)"],["apa","APA 7"],["vancouver","Vancouver"],["harvard","Harvard"],["ieee","IEEE"],["mla","MLA 9"],["chicago","Chicago (author-date)"]];
const LIB_CITATION_STANCES={supporting:"Mendukung",contrasting:"Bertentangan",mentioning:"Menyebut"};

const libState={projectId:null,selected:null,checked:new Set(),view:{kind:"all",value:""},query:"",scope:"metadata",
  filters:{...LIB_FILTER_DEFAULTS},sort:"added",dir:1,advanced:false,tab:"info",citeStyle:null,
  citationFilter:"all",citationTemp:{}};

function libColor(key){return LIB_COLORS.find(item=>item.key===key)||null;}
function libColorOptions(selected,emptyLabel="Tanpa label"){
  return '<option value="">'+esc(emptyLabel)+'</option>'+LIB_COLORS.map(item=>
    '<option value="'+item.key+'"'+(selected===item.key?" selected":"")+'>'+esc(item.label)+'</option>').join("");
}
function libColorStyle(prop,key){
  const color=libColor(key);
  return color?' style="'+prop+':'+color.hex+'"':"";
}
function libOptions(options,current){
  const value=String(current??"");
  return options.map(([key,label])=>'<option value="'+esc(key)+'"'+(String(key)===value?" selected":"")+'>'+esc(label)+'</option>').join("");
}
function libNewId(){
  if(window.crypto?.randomUUID)return crypto.randomUUID();
  return "id-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);
}
function libWritable(){return !teamState.enabled||p.access_role==="owner";}
function libFindPaper(id){return (p?.papers||[]).find(paper=>paper.id===id)||null;}
function libChildNotes(paper){return Array.isArray(paper?.child_notes)?paper.child_notes:[];}
function libAnnotations(paper){return Array.isArray(paper?.annotations)?paper.annotations:[];}
function libHasPdfText(paper){return !!paper?.pages?.some(text=>String(text||"").trim());}
function libReading(paper){return ["unread","reading","read"].includes(paper?.reading_status)?paper.reading_status:"unread";}
function libIntegrityFlags(paper){
  if(typeof paperIntegrityFlags==="function")return paperIntegrityFlags(paper);
  return Array.isArray(paper?.integrity_flags)?paper.integrity_flags:(paper?.is_retracted?[{kind:"retracted",label:"Retracted"}]:[]);
}
function libIntegrityStatus(paper){
  if(typeof paperIntegrityStatus==="function")return paperIntegrityStatus(paper);
  return libIntegrityFlags(paper).length?"flagged":"unchecked";
}
function libIntegrityLabel(status){
  return {flagged:"Ditandai",serious:"Retraksi atau perhatian",unchecked:"Belum diperiksa",clear:"Aman",error:"Gagal diperiksa",partial:"Sebagian diperiksa"}[status]||"Belum diperiksa";
}
function libFormatDate(value){
  if(!value)return "";
  try{return new Date(value).toLocaleDateString("id-ID",{day:"numeric",month:"short",year:"numeric"});}
  catch(error){return String(value);}
}
function libParseTags(value){
  const seen=new Set();
  return String(value||"").split(",").map(tag=>tag.trim()).filter(Boolean).filter(tag=>{
    const key=tag.toLowerCase();
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}
function libWordsCompare(a,b){
  const left=String(a??"").trim(),right=String(b??"").trim();
  if(!left&&!right)return 0;
  if(!left)return 1;
  if(!right)return -1;
  return left.localeCompare(right,"id",{sensitivity:"base",numeric:true});
}
function libNamesText(paper){
  const parts=[paper.authors];
  for(const entry of paper.author_names||[]){
    if(entry&&typeof entry==="object")parts.push(entry.family,entry.given,entry.name,entry.literal);
  }
  return parts.filter(Boolean).join(" ");
}
function libTagCounts(){
  const counts=new Map();
  for(const paper of p.papers||[])for(const tag of paper.tags||[]){
    if(!tag)continue;
    counts.set(tag,(counts.get(tag)||0)+1);
  }
  return counts;
}
function libCollectionDescendantsIn(collections,name){
  const result=new Set(),meta=p.methods?.library?.collectionMeta||{};
  const visit=target=>{
    for(const child of Object.keys(collections||{})){
      if(child===name||result.has(child))continue;
      if((meta[child]?.parent||"")===target){result.add(child);visit(child);}
    }
  };
  visit(name);
  return result;
}
function libCollectionDescendants(name){return libCollectionDescendantsIn(p.methods.collections||{},name);}
function libCollectionPaperIds(name){
  const collections=p.methods.collections||{},result=new Set(),seen=new Set();
  const visit=current=>{
    if(seen.has(current)||!Object.hasOwn(collections,current))return;
    seen.add(current);
    for(const id of collections[current]||[])result.add(id);
    for(const child of libCollectionDescendantsIn(collections,current))visit(child);
  };
  visit(name);
  return result;
}
function libCollectionOrder(){
  const collections=p.methods.collections||{},meta=p.methods.library?.collectionMeta||{};
  const names=Object.keys(collections).sort(libWordsCompare);
  const byParent=new Map();
  for(const name of names){
    const parent=meta[name]?.parent||"";
    const key=parent&&Object.hasOwn(collections,parent)&&parent!==name?parent:"";
    if(!byParent.has(key))byParent.set(key,[]);
    byParent.get(key).push(name);
  }
  const out=[],seen=new Set();
  const walk=(name,depth)=>{
    if(seen.has(name))return;
    seen.add(name);
    out.push({name,depth});
    for(const child of byParent.get(name)||[])walk(child,depth+1);
  };
  for(const name of byParent.get("")||[])walk(name,0);
  for(const name of names)if(!seen.has(name))walk(name,0);
  return out;
}

function libResetIfNeeded(){
  if(!p)return;
  if(libState.projectId===p.id)return;
  Object.assign(libState,{projectId:p.id,selected:null,checked:new Set(),view:{kind:"all",value:""},query:"",
    scope:"metadata",filters:{...LIB_FILTER_DEFAULTS},sort:"added",dir:1,advanced:false,tab:"info",
    citationFilter:"all",citationTemp:{}});
}
function libCleanFilters(filters){
  const out={};
  for(const [key,value] of Object.entries(filters||{})){
    if(value===""||value===false||value===null||value===undefined)continue;
    out[key]=value;
  }
  return out;
}
function libActiveFilterCount(){return Object.keys(libCleanFilters(libState.filters)).length;}
function libEffectiveSaveFilters(){
  const filters={...libState.filters};
  const view=libState.view||{kind:"all"};
  if(!filters.collection&&view.kind==="collection")filters.collection=view.value;
  if(!filters.tag&&view.kind==="tag")filters.tag=view.value;
  if(view.kind==="favorite")filters.favorite=true;
  if(view.kind==="reading"&&!filters.reading)filters.reading=view.value;
  if(view.kind==="manual")filters.manualPdf=true;
  if(view.kind==="no-pdf")filters.hasPdf="no";
  if(view.kind==="flagged")filters.integrity="flagged";
  return libCleanFilters(filters);
}
function libBaseViewMatch(paper,view){
  switch(view.kind){
    case "favorite":return paper.favorite===true;
    case "reading":return libReading(paper)===view.value;
    case "manual":return !!(typeof manualPdfRecord==="function"&&manualPdfRecord(paper));
    case "no-pdf":return paper.role!=="example"&&!libHasPdfText(paper);
    case "flagged":return libIntegrityFlags(paper).length>0;
    case "collection":return libCollectionPaperIds(view.value).has(paper.id);
    case "tag":return (paper.tags||[]).includes(view.value);
    case "saved":case "all":default:return true;
  }
}
function libSearchText(paper,scope){
  const parts=[paper.title,paper.authors,paper.doi,paper.year,paper.journal,paper.venue,paper.study_id,paper.kind,
    ...(paper.tags||[]),...(paper.keywords||[]),libNamesText(paper)];
  if(scope==="notes"||scope==="full"){
    parts.push(paper.abstract,paper.notes);
    for(const note of libChildNotes(paper))parts.push(note.title,note.body);
    for(const ann of libAnnotations(paper))parts.push(ann.quote,ann.note,...(ann.tags||[]));
  }
  if(scope==="full")parts.push(...(paper.pages||[]));
  return parts.filter(Boolean).join(" ").toLowerCase();
}
function libFilterMatch(paper,filters){
  if(filters.titleAuthor){
    const hay=[paper.title,libNamesText(paper)].filter(Boolean).join(" ").toLowerCase();
    if(!hay.includes(String(filters.titleAuthor).trim().toLowerCase()))return false;
  }
  if(filters.journal){
    const hay=[paper.journal,paper.venue].filter(Boolean).join(" ").toLowerCase();
    if(!hay.includes(String(filters.journal).trim().toLowerCase()))return false;
  }
  if(filters.yearFrom){const year=Number(paper.year);if(!year||year<Number(filters.yearFrom))return false;}
  if(filters.yearTo){const year=Number(paper.year);if(!year||year>Number(filters.yearTo))return false;}
  if(filters.tag&&!(paper.tags||[]).includes(filters.tag))return false;
  if(filters.kind&&(paper.kind||"")!==filters.kind)return false;
  if(filters.reading&&libReading(paper)!==filters.reading)return false;
  if(filters.minRating&&(Number(paper.rating)||0)<Number(filters.minRating))return false;
  if(filters.integrity){
    if(paper.role==="example")return false;
    const flags=libIntegrityFlags(paper),status=libIntegrityStatus(paper);
    if(filters.integrity==="flagged"&&!flags.length)return false;
    if(filters.integrity==="serious"&&!flags.some(flag=>LIB_SERIOUS.includes(flag.kind)))return false;
    if(["unchecked","clear","error","partial"].includes(filters.integrity)&&status!==filters.integrity)return false;
  }
  if(filters.hasPdf){
    const has=libHasPdfText(paper);
    if(filters.hasPdf==="yes"&&!has)return false;
    if(filters.hasPdf==="no"&&has)return false;
  }
  if(filters.hasNotes){
    const has=!!String(paper.notes||"").trim()||libChildNotes(paper).length>0;
    if(filters.hasNotes==="yes"&&!has)return false;
    if(filters.hasNotes==="no"&&has)return false;
  }
  if(filters.hasAnnotations){
    const has=libAnnotations(paper).length>0;
    if(filters.hasAnnotations==="yes"&&!has)return false;
    if(filters.hasAnnotations==="no"&&has)return false;
  }
  if(filters.favorite&&paper.favorite!==true)return false;
  if(filters.manualPdf&&!(typeof manualPdfRecord==="function"&&manualPdfRecord(paper)))return false;
  if(filters.collection&&!libCollectionPaperIds(filters.collection).has(paper.id))return false;
  return true;
}
function libPaperMatches(paper){
  if(!libBaseViewMatch(paper,libState.view))return false;
  if(!libFilterMatch(paper,libState.filters))return false;
  const term=String(libState.query||"").trim().toLowerCase();
  if(term&&!libSearchText(paper,libState.scope).includes(term))return false;
  return true;
}
function libVisiblePapers(){
  const papers=(p.papers||[]).filter(libPaperMatches);
  const order=new Map((p.papers||[]).map((paper,index)=>[paper.id,index]));
  const sort=libState.sort||"added",dir=libState.dir<0?-1:1;
  const key=(paper,field)=>{
    if(field==="title")return paper.title||"";
    if(field==="author")return libNamesText(paper);
    if(field==="journal")return paper.journal||paper.venue||"";
    if(field==="year")return Number(paper.year)||0;
    if(field==="rating")return Number(paper.rating)||0;
    if(field==="reading"){const values={unread:0,reading:1,read:2};return values[libReading(paper)];}
    return order.get(paper.id)||0;
  };
  return papers.slice().sort((left,right)=>{
    let result;
    if(sort==="added"||sort==="rating"||sort==="reading"||sort==="year"){
      result=key(left,sort)-key(right,sort);
    }else{
      result=libWordsCompare(key(left,sort),key(right,sort));
    }
    if(result===0)result=(order.get(left.id)||0)-(order.get(right.id)||0);
    return result*dir;
  });
}
function libViewTitle(){
  const view=libState.view||{kind:"all"};
  switch(view.kind){
    case "favorite":return "Favorit";
    case "reading":return LIB_READING[view.value]||"Status baca";
    case "manual":return "Perlu unggah PDF manual";
    case "no-pdf":return "Tanpa teks PDF";
    case "flagged":return "Ditandai integritas";
    case "collection":return "Koleksi · "+view.value;
    case "tag":return "Tag · "+view.value;
    case "saved":return "Pencarian · "+view.value;
    default:return "Semua referensi";
  }
}

/* ---------- Sidebar, toolbar, and result list ---------- */

function libNavButton(kind,value,label,count,extraClass="",style=""){
  const active=libState.view.kind===kind&&String(libState.view.value||"")===String(value||"");
  return '<button type="button" class="lib-nav'+(active?" is-active":"")+(extraClass?" "+extraClass:"")
    +'" data-lib-action="view" data-lib-kind="'+esc(kind)+'" data-lib-value="'+esc(value||"")+'"'
    +(active?' aria-current="true"':"")+(style?' style="'+esc(style)+'"':"")
    +'><span>'+label+'</span><span class="lib-count">'+esc(String(count))+'</span></button>';
}
function libPaintSide(){
  const host=$("#lib-side");
  if(!host||!p)return;
  const papers=p.papers||[],writable=libWritable();
  const favoriteCount=papers.filter(paper=>paper.favorite===true).length;
  const readingCounts={unread:0,reading:0,read:0};
  for(const paper of papers)readingCounts[libReading(paper)]++;
  const manualCount=papers.filter(paper=>typeof manualPdfRecord==="function"&&manualPdfRecord(paper)).length;
  const noPdfCount=papers.filter(paper=>paper.role!=="example"&&!libHasPdfText(paper)).length;
  const flaggedCount=papers.filter(paper=>libIntegrityFlags(paper).length>0).length;
  const collections=p.methods.collections||{},meta=p.methods.library?.collectionMeta||{};
  const tags=[...libTagCounts().entries()].sort((a,b)=>libWordsCompare(a[0],b[0]));
  const saved=Array.isArray(p.methods.smartCollections)?p.methods.smartCollections:[];
  let html='<div class="lib-side-group"><h3 class="lib-side-head">Pustaka</h3>'
    +libNavButton("all","","Semua referensi",papers.length)
    +libNavButton("favorite","","Favorit",favoriteCount)
    +libNavButton("reading","unread",LIB_READING.unread,readingCounts.unread)
    +libNavButton("reading","reading",LIB_READING.reading,readingCounts.reading)
    +libNavButton("reading","read",LIB_READING.read,readingCounts.read)
    +libNavButton("manual","","Perlu PDF manual",manualCount)
    +libNavButton("no-pdf","","Tanpa teks PDF",noPdfCount)
    +libNavButton("flagged","","Ditandai integritas",flaggedCount)
    +'</div>';
  const order=libCollectionOrder();
  html+='<div class="lib-side-group"><div class="lib-side-head"><h3>Koleksi</h3>'
    +(writable?'<button type="button" class="lib-iconbtn lib-side-add" data-lib-action="manage-collections" title="Kelola koleksi" aria-label="Kelola koleksi">+</button>':"")
    +'</div>'
    +(order.length?order.map(({name,depth})=>{
      const color=libColor(meta[name]?.color);
      const count=libCollectionPaperIds(name).size;
      return libNavButton("collection",name,(color?'<span class="lib-dot" style="background:'+color.hex+'"></span>':"")
        +'<span>'+esc(name)+'</span>',count,depth?"lib-nav-child":"","--depth:"+depth);
    }).join(""):'<p class="lib-side-empty">Belum ada koleksi.</p>')
    +'</div>';
  html+='<div class="lib-side-group"><div class="lib-side-head"><h3>Tag</h3>'
    +(writable?'<button type="button" class="lib-iconbtn lib-side-add" data-lib-action="manage-tags" title="Kelola tag" aria-label="Kelola tag">+</button>':"")
    +'</div>'
    +(tags.length?tags.map(([tag,count])=>{
      const metaTags=p.methods.library?.tagColors||{};
      const color=libColor(metaTags[tag]);
      const active=libState.view.kind==="tag"&&libState.view.value===tag;
      return '<button type="button" class="lib-nav'+(active?" is-active":"")+'" data-lib-action="view" data-lib-kind="tag" data-lib-value="'+esc(tag)+'"'
        +(active?' aria-current="true"':"")+'>'+(color?'<span class="lib-dot" style="background:'+color.hex+'"></span>':"")
        +'<span>'+esc(tag)+'</span><span class="lib-count">'+count+'</span></button>';
    }).join(""):'<p class="lib-side-empty">Belum ada tag.</p>')
    +'</div>';
  html+='<div class="lib-side-group"><div class="lib-side-head"><h3>Pencarian tersimpan</h3>'
    +(writable?'<button type="button" class="lib-iconbtn lib-side-add" data-lib-action="save-search" title="Simpan pencarian saat ini" aria-label="Simpan pencarian saat ini">+</button>':"")
    +'</div>'
    +(saved.length?saved.map(item=>{
      const active=libState.view.kind==="saved"&&libState.view.value===item.name;
      return '<div class="lib-saved-row"><button type="button" class="lib-nav'+(active?" is-active":"")+'" data-lib-action="saved-load" data-lib-value="'+esc(item.name)+'"'
        +(active?' aria-current="true"':"")+'><span>'+esc(item.name)+'</span></button>'
        +(writable?'<button type="button" class="lib-iconbtn" data-lib-action="saved-delete" data-lib-value="'+esc(item.name)+'" title="Hapus pencarian tersimpan" aria-label="Hapus pencarian '+esc(item.name)+'">×</button>':"")
        +'</div>';
    }).join(""):'<p class="lib-side-empty">Belum ada pencarian tersimpan.</p>')
    +'</div>';
  host.innerHTML=html;
}
function libPaintToolbar(){
  const host=$("#lib-toolbar");
  if(!host||!p)return;
  const tags=[...libTagCounts().keys()].sort(libWordsCompare);
  const kinds=[...new Set((p.papers||[]).map(paper=>paper.kind||"article").filter(Boolean))].sort(libWordsCompare);
  const collections=Object.keys(p.methods.collections||{}).sort(libWordsCompare);
  const filters=libState.filters;
  const filterCount=libActiveFilterCount();
  const scopeOptions=[["metadata","Metadata dan tag"],["notes","Metadata, abstrak, catatan, anotasi"],["full","Sertakan teks PDF"]];
  const sortOptions=LIB_SORTS;
  let html='<div class="lib-toolbar-main">'
    +'<div class="lib-searchbox">'+icon("search")
    +'<input id="lib-search" type="search" autocomplete="off" placeholder="Cari di pustaka…" aria-label="Cari di pustaka" value="'+esc(libState.query)+'"></div>'
    +'<select id="lib-scope" aria-label="Cakupan pencarian">'+libOptions(scopeOptions,libState.scope)+'</select>'
    +'<select id="lib-sort" aria-label="Urutkan pustaka">'+libOptions(sortOptions,libState.sort)+'</select>'
    +'<button type="button" class="btn lib-arrowbtn" data-lib-action="sort-dir" title="Balik arah urutan" aria-label="Balik arah urutan">'+(libState.dir>0?"↑":"↓")+'</button>'
    +'<button type="button" class="btn" data-lib-action="toggle-advanced" aria-expanded="'+(libState.advanced?"true":"false")+'">Filter lanjutan'+(filterCount?' · '+filterCount:'')+'</button>'
    +'</div>';
  if(libState.advanced){
    const tagOptions=[["","Semua tag"],...tags.map(tag=>[tag,tag])];
    const kindOptions=[["","Semua jenis"],...kinds.map(kind=>[kind,LIB_KINDS[kind]||kind])];
    const readingOptions=[["","Semua status"],["unread",LIB_READING.unread],["reading",LIB_READING.reading],["read",LIB_READING.read]];
    const ratingOptions=[["","Semua rating"],["1","★ 1 ke atas"],["2","★ 2 ke atas"],["3","★ 3 ke atas"],["4","★ 4 ke atas"],["5","★ 5"]];
    const integrityOptions=[["","Semua integritas"],["flagged","Ditandai"],["serious","Retraksi, penarikan, EoC"],["unchecked","Belum diperiksa"],["clear","Aman"],["partial","Sebagian"],["error","Gagal diperiksa"]];
    const pdfOptions=[["","PDF: semua"],["yes","Ada teks PDF"],["no","Tanpa teks PDF"]];
    const notesOptions=[["","Catatan: semua"],["yes","Punya catatan"],["no","Tanpa catatan"]];
    const annotationOptions=[["","Anotasi: semua"],["yes","Punya anotasi"],["no","Tanpa anotasi"]];
    const collectionOptions=[["","Semua koleksi"],...collections.map(name=>[name,name])];
    html+='<div class="lib-advanced"><div class="lib-advanced-grid">'
      +'<label>Judul atau penulis<input data-lib-filter="titleAuthor" type="search" value="'+esc(filters.titleAuthor||"")+'"></label>'
      +'<label>Jurnal<input data-lib-filter="journal" type="search" value="'+esc(filters.journal||"")+'"></label>'
      +'<label>Tahun dari<input data-lib-filter="yearFrom" inputmode="numeric" maxlength="4" value="'+esc(filters.yearFrom||"")+'"></label>'
      +'<label>Tahun sampai<input data-lib-filter="yearTo" inputmode="numeric" maxlength="4" value="'+esc(filters.yearTo||"")+'"></label>'
      +'<label>Koleksi<select data-lib-filter="collection">'+libOptions(collectionOptions,filters.collection||"")+'</select></label>'
      +'<label>Tag<select data-lib-filter="tag">'+libOptions(tagOptions,filters.tag||"")+'</select></label>'
      +'<label>Jenis<select data-lib-filter="kind">'+libOptions(kindOptions,filters.kind||"")+'</select></label>'
      +'<label>Status baca<select data-lib-filter="reading">'+libOptions(readingOptions,filters.reading||"")+'</select></label>'
      +'<label>Rating minimal<select data-lib-filter="minRating">'+libOptions(ratingOptions,filters.minRating||"")+'</select></label>'
      +'<label>Integritas<select data-lib-filter="integrity">'+libOptions(integrityOptions,filters.integrity||"")+'</select></label>'
      +'<label>Teks PDF<select data-lib-filter="hasPdf">'+libOptions(pdfOptions,filters.hasPdf||"")+'</select></label>'
      +'<label>Catatan<select data-lib-filter="hasNotes">'+libOptions(notesOptions,filters.hasNotes||"")+'</select></label>'
      +'<label>Anotasi<select data-lib-filter="hasAnnotations">'+libOptions(annotationOptions,filters.hasAnnotations||"")+'</select></label>'
      +'<label class="checkline"><input data-lib-filter="favorite" type="checkbox" '+(filters.favorite?"checked":"")+'> Hanya favorit</label>'
      +'<label class="checkline"><input data-lib-filter="manualPdf" type="checkbox" '+(filters.manualPdf?"checked":"")+'> Perlu unggah PDF manual</label>'
      +'</div><div class="lib-advanced-foot"><span class="muted thin">Filter digabungkan dengan tampilan, pencarian, dan cakupan pencarian.</span>'
      +'<button type="button" class="btn mini" data-lib-action="clear-filters">Bersihkan filter</button></div></div>';
  }
  host.innerHTML=html;
  const search=$("#lib-search");
  if(search)search.oninput=()=>{libState.query=search.value;libPaintList();};
  const scope=$("#lib-scope");
  if(scope)scope.onchange=()=>{libState.scope=scope.value;libPaintList();};
  const sort=$("#lib-sort");
  if(sort)sort.onchange=()=>{libState.sort=sort.value;libPaintList();};
  host.querySelectorAll("[data-lib-filter]").forEach(input=>{
    const update=()=>{
      const key=input.dataset.libFilter;
      libState.filters={...libState.filters,[key]:input.type==="checkbox"?input.checked:input.value};
      libPaintList();
    };
    input.addEventListener(input.type==="checkbox"?"change":"input",update);
    if(input.tagName==="SELECT")input.addEventListener("change",update);
  });
}
function libRowHtml(paper){
  const id=paper.id,index=p.papers.indexOf(paper);
  const selected=libState.selected===id,checked=libState.checked.has(id),writable=libWritable();
  const color=libColor(paper.color_label);
  const tags=(paper.tags||[]).slice(0,4);
  const extraTags=Math.max(0,(paper.tags||[]).length-tags.length);
  const flags=libIntegrityFlags(paper),rating=Number(paper.rating)||0,reading=libReading(paper);
  const notes=libChildNotes(paper).length,annotations=libAnnotations(paper).length;
  const hasPdf=libHasPdfText(paper);
  const tagMeta=p.methods.library?.tagColors||{};
  return '<div class="lib-item'+(selected?" is-selected":"")+(checked?" is-checked":"")+'" role="listitem" data-lib-item="'+esc(id)+'"'
    +(color?' style="--lib-color:'+color.hex+'"':"")+'>'
    +'<label class="lib-check"><input type="checkbox" data-lib-check="'+esc(id)+'" '+(checked?"checked":"")+' aria-label="Pilih '+esc(paper.title||"referensi")+'"></label>'
    +'<button type="button" class="lib-item-open" data-lib-open="'+esc(id)+'"'+(selected?' aria-current="true"':"")+'>'
      +'<span class="lib-item-title">'+esc(paper.title||"Tanpa judul")+'</span>'
      +'<span class="lib-item-meta">'+esc([libNamesText(paper),paper.year,paper.journal||paper.venue].filter(Boolean).join(" · ")||"Metadata belum lengkap")+'</span>'
      +'<span class="lib-item-foot">'
        +tags.map(tag=>{const tc=libColor(tagMeta[tag]);return '<span class="lib-tag"'+(tc?' style="border-color:'+tc.hex+'55;background:'+tc.hex+'14"':"")+'>'+esc(tag)+'</span>';}).join("")
        +(extraTags?'<span class="lib-tag">+'+extraTags+'</span>':"")
        +(reading==="read"?'<span class="lib-pill lib-pill-read">Dibaca</span>':reading==="reading"?'<span class="lib-pill lib-pill-reading">Sedang dibaca</span>':"")
        +(rating?'<span class="lib-rating" aria-label="Rating '+rating+' dari 5">'+'★'.repeat(rating)+'</span>':"")
        +(flags.length?'<span class="lib-pill lib-pill-flag" title="'+esc(flags.map(flag=>flag.label||flag.kind).join(", "))+'">'+esc(flags[0].label||"Ditandai")+(flags.length>1?" +"+(flags.length-1):"")+'</span>':"")
        +(annotations?'<span class="lib-pill" title="Anotasi">Anotasi '+annotations+'</span>':"")
        +(notes?'<span class="lib-pill" title="Catatan">Catatan '+notes+'</span>':"")
        +(hasPdf?'<span class="lib-pill lib-pill-pdf">Teks PDF</span>':"")
      +'</span>'
    +'</button>'
    +'<div class="lib-item-tools">'
      +(writable?'<button type="button" class="lib-iconbtn lib-fav'+(paper.favorite?" is-on":"")+'" data-lib-action="fav" data-lib-id="'+esc(id)+'" aria-pressed="'+(paper.favorite?"true":"false")+'" aria-label="Favorit" title="Favorit">'+(paper.favorite?"★":"☆")+'</button>':"")
      +(hasPdf?'<button type="button" class="lib-iconbtn" data-lib-action="open-pdf" data-lib-id="'+esc(id)+'" title="Buka PDF" aria-label="Buka PDF">PDF</button>':"")
    +'</div></div>';
}
function libBulkHtml(){
  const count=libState.checked.size;
  if(!count)return "";
  const checkedPapers=(p.papers||[]).filter(paper=>libState.checked.has(paper.id));
  const allFav=checkedPapers.length>0&&checkedPapers.every(paper=>paper.favorite===true);
  return '<div class="lib-bulkbar" role="region" aria-label="Aksi referensi terpilih"><strong>'+count+' dipilih</strong>'
    +'<button type="button" class="btn" data-lib-action="cite-checked">Sitasi / ekspor</button>'
    +(libWritable()?'<button type="button" class="btn" data-lib-action="checked-collections">Koleksi</button>'
      +'<button type="button" class="btn" data-lib-action="checked-tags">Tag</button>'
      +'<button type="button" class="btn" data-lib-action="checked-fav">'+(allFav?"Lepas favorit":"Favorit")+'</button>'
      +'<label>Status baca<select data-lib-bulk-status aria-label="Ubah status baca referensi terpilih"><option value="">Pilih…</option>'
      +libOptions([["unread",LIB_READING.unread],["reading",LIB_READING.reading],["read",LIB_READING.read]],"")+'</select></label>'
      +'<button type="button" class="btn lib-danger" data-lib-action="checked-delete">Hapus</button>':"")
    +'<button type="button" class="btn mini" data-lib-action="checked-clear">Kosongkan</button></div>';
}
function libRenderListChrome(rows){
  const head=$("#lib-list-head"),bulk=$("#lib-bulk");
  if(head){
    const visibleIds=rows.map(paper=>paper.id);
    const visibleChecked=visibleIds.filter(id=>libState.checked.has(id));
    const all=visibleIds.length>0&&visibleChecked.length===visibleIds.length;
    const some=visibleChecked.length>0&&!all;
    const flagged=(p.papers||[]).filter(paper=>libIntegrityFlags(paper).length>0).length;
    head.innerHTML='<label class="lib-check lib-check-all"><input type="checkbox" id="lib-check-all" aria-label="Pilih semua referensi yang tampil"> <span>Pilih semua</span></label>'
      +'<span role="status" id="library-results">'+rows.length+' referensi'+(flagged?' · '+flagged+' ditandai integritas':'')+'</span>';
    const box=$("#lib-check-all");
    if(box){box.checked=all;box.indeterminate=some;}
  }
  if(bulk)bulk.innerHTML=libBulkHtml();
}
function libPaintList(){
  const host=$("#lib-list");
  if(!host||!p)return;
  libRenderListChrome(libVisiblePapers());
  const rows=libVisiblePapers();
  host.innerHTML=rows.map(libRowHtml).join("")
    ||'<div class="lib-empty"><strong>Belum ada referensi yang cocok.</strong><p>Ubah filter, cari istilah lain, atau tambahkan referensi ke pustaka.</p></div>';
}

/* ---------- Inspector tabs ---------- */

function libNoteCard(note,index,writable,paperId){
  const color=libColor(note.color);
  return '<div class="lib-note"'+(color?' style="--lib-note-color:'+color.hex+'"':"")+'>'
    +'<div class="lib-note-head"><span class="lib-note-title">'+esc(note.title||"Catatan")+'</span>'
    +(writable?'<span class="lib-note-tools"><button type="button" class="btn mini" data-lib-action="note-edit" data-lib-id="'+esc(paperId)+'" data-lib-index="'+index+'">Edit</button>'
      +'<button type="button" class="btn mini lib-danger" data-lib-action="note-delete" data-lib-id="'+esc(paperId)+'" data-lib-index="'+index+'">Hapus</button></span>':"")
    +'</div>'
    +'<p class="lib-note-body">'+esc(note.body||"")+'</p>'
    +'<span class="lib-note-meta">Diperbarui '+esc(libFormatDate(note.updated||note.created))+'</span></div>';
}
function libNotesTabHtml(paper,writable){
  const notes=libChildNotes(paper),main=String(paper.notes||"").trim();
  return '<div class="lib-section"><h3><span>Catatan</span><span class="lib-section-tools">'
    +(writable?'<button type="button" class="btn mini" data-lib-action="notes-add" data-lib-id="'+esc(paper.id)+'">Tambah catatan</button>':"")
    +'</span></h3>'
    +(main?'<div class="lib-note" style="--lib-note-color:#8aa893"><div class="lib-note-head"><span class="lib-note-title">Catatan utama</span>'
      +(writable?'<span class="lib-note-tools"><button type="button" class="btn mini" data-lib-action="tab" data-lib-value="info">Edit di Info</button></span>':"")
      +'</div><p class="lib-note-body">'+esc(main)+'</p></div>':"")
    +notes.map((note,index)=>libNoteCard(note,index,writable,paper.id)).join("")
    +(!main&&!notes.length?'<div class="lib-empty"><strong>Belum ada catatan</strong><p>Tambahkan catatan berwarna untuk menyimpan ide, ringkasan, atau tindak lanjut.</p></div>':"")
    +'</div>';
}
function libAnnotationCard(paper,ann,index,writable){
  const color=libColor(ann.color);
  const tags=(ann.tags||[]).slice(0,6);
  const hasPages=libHasPdfText(paper);
  const pdfHref=hasPages&&typeof localPdfUrl==="function"?localPdfUrl(paper,ann.page||1):(paper.pdf_url||"");
  return '<article class="lib-annotation"'+(color?' style="--lib-ann-color:'+color.hex+'"':"")+'>'
    +'<div class="lib-annotation-head"><span class="lib-annotation-page">Halaman '+esc(String(ann.page||1))+'</span>'
      +(color?'<span class="lib-dot" style="background:'+color.hex+'"></span>':"")
      +'<span>'+esc(libFormatDate(ann.updated||ann.date||ann.created))+'</span>'
      +(tags.length?'<span class="lib-chiprow">'+tags.map(tag=>'<span class="lib-tag">'+esc(tag)+'</span>').join("")+'</span>':"")
    +'</div>'
    +'<blockquote>'+esc(ann.quote||"")+'</blockquote>'
    +(ann.note?'<p class="lib-ann-note">'+esc(ann.note)+'</p>':"")
    +'<div class="lib-annotation-foot"><div class="actions">'
      +(pdfHref?'<a class="btn mini" target="_blank" rel="noopener" href="'+esc(pdfHref)+'">Buka halaman</a>':"")
      +'<button type="button" class="btn mini" data-lib-action="annotation-copy" data-lib-id="'+esc(paper.id)+'" data-lib-index="'+index+'">Salin kutipan</button>'
      +(writable?'<button type="button" class="btn mini" data-lib-action="annotation-fullpaper" data-lib-id="'+esc(paper.id)+'" data-lib-index="'+index+'">Sisipkan ke Fullpaper</button>'
        +'<button type="button" class="btn mini" data-lib-action="annotation-edit" data-lib-id="'+esc(paper.id)+'" data-lib-index="'+index+'">Edit</button>'
        +'<button type="button" class="btn mini lib-danger" data-lib-action="annotation-delete" data-lib-id="'+esc(paper.id)+'" data-lib-index="'+index+'">Hapus</button>':"")
    +'</div></div></article>';
}
function libAnnotationsTabHtml(paper,writable){
  const annotations=libAnnotations(paper);
  return '<div class="lib-section"><h3><span>Anotasi ('+annotations.length+')</span><span class="lib-section-tools">'
    +(writable?'<button type="button" class="btn mini" data-lib-action="annotation-add" data-lib-id="'+esc(paper.id)+'">Tambah anotasi</button>':"")
    +(annotations.length?'<button type="button" class="btn mini" data-lib-action="export-annotations" data-lib-id="'+esc(paper.id)+'">Unduh JSON</button>':"")
    +'</span></h3>'
    +(annotations.map((ann,index)=>libAnnotationCard(paper,ann,index,writable)).join("")
      ||'<div class="lib-empty"><strong>Belum ada anotasi</strong><p>Simpan kutipan halaman, komentar, warna, dan tag untuk dipakai di naskah.</p></div>')
    +'</div>';
}
function libRelatedTabHtml(paper,writable){
  const related=(paper.related_ids||[]).map(id=>(p.papers||[]).find(item=>item.id===id)).filter(Boolean);
  return '<div class="lib-section"><h3><span>Relasi referensi ('+related.length+')</span><span class="lib-section-tools">'
    +(writable?'<button type="button" class="btn mini" data-lib-action="related-add" data-lib-id="'+esc(paper.id)+'">Tambah relasi</button>':"")
    +'</span></h3>'
    +(related.length?related.map(item=>'<div class="lib-related-row"><div class="lib-related-main"><strong>'+esc(item.title||"Tanpa judul")+'</strong>'
      +'<small>'+esc([libNamesText(item),item.year,item.journal||item.venue].filter(Boolean).join(" · ")||"Metadata belum lengkap")+'</small></div>'
      +'<div class="actions"><button type="button" class="btn mini" data-lib-open="'+esc(item.id)+'">Buka</button>'
      +(writable?'<button type="button" class="btn mini lib-danger" data-lib-action="related-remove" data-lib-id="'+esc(paper.id)+'" data-lib-other="'+esc(item.id)+'">Lepas</button>':"")
      +'</div></div>').join(""):'<div class="lib-empty"><strong>Belum ada relasi</strong><p>Hubungkan artikel yang saling terkait atau melaporkan studi yang sama.</p></div>')
    +'</div>';
}
function libDraftCitations(paperId){
  const draft=String(p.draft||""),matches=[];
  const pattern=/\[@([A-Za-z0-9_-]+(?:;[A-Za-z0-9_-]+)*)\]/g;
  let match;
  while((match=pattern.exec(draft))){
    if(!match[1].split(";").includes(paperId))continue;
    matches.push({raw:match[0],excerpt:draft.slice(Math.max(0,match.index-55),Math.min(draft.length,match.index+match[0].length+55)).replace(/\s+/g," ")});
  }
  return matches;
}
function libUsageCount(paper){
  const claims=(p.claims||[]).filter(claim=>claim.paper_id===paper.id||claim.paper_ids?.includes(paper.id)).length;
  const cells=(p.cells||[]).filter(cell=>cell.paper_id===paper.id).length;
  return claims+cells+libDraftCitations(paper.id).length;
}
function libUsageTabHtml(paper){
  const id=paper.id;
  const claims=(p.claims||[]).filter(claim=>claim.paper_id===id||claim.paper_ids?.includes(id));
  const cells=(p.cells||[]).filter(cell=>cell.paper_id===id);
  const citations=libDraftCitations(id);
  const collections=Object.keys(p.methods.collections||{}).filter(name=>libCollectionPaperIds(name).has(id));
  const tags=paper.tags||[];
  let screening=[];
  if(typeof screeningDecision==="function"){
    for(const stage of ["abstract","full"]){
      try{
        const decision=screeningDecision(paper,stage)||{};
        if(decision.vote||decision.reason)screening.push({stage,decision});
      }catch(error){}
    }
  }
  const voteLabels={include:"Diinklusi",exclude:"Dieksklusi",unavailable:"Laporan tidak diperoleh",pending:"Menunggu",conflict:"Konflik"};
  const stageLabels={abstract:"Judul dan abstrak",full:"Teks lengkap"};
  const flags=libIntegrityFlags(paper);
  return '<div class="lib-section"><h3><span>Sitasi di naskah</span>'
    +(citations.length?'<span class="lib-section-tools"><button type="button" class="btn mini" data-a="go:fullpaper">Buka Fullpaper</button></span>':"")
    +'</h3>'
    +(citations.length?'<div class="lib-usage-list">'+citations.slice(0,5).map(item=>'<div class="lib-usage-item"><q>'+esc(item.excerpt)+'</q><small>'+esc(item.raw)+'</small></div>').join("")
      +(citations.length>5?'<p class="muted thin">+'+(citations.length-5)+' sitasi lain di naskah.</p>':"")+'</div>'
      :'<p class="muted thin">Referensi ini belum disitasi sebagai [@'+esc(id)+'] di naskah.</p>')
    +'</div>'
    +'<div class="lib-section"><h3><span>Klaim bukti ('+claims.length+')</span>'
    +(claims.length?'<span class="lib-section-tools"><button type="button" class="btn mini" data-a="go:synthesis">Buka Sintesis</button></span>':"")
    +'</h3>'
    +(claims.length?'<div class="lib-usage-list">'+claims.slice(0,5).map(claim=>'<div class="lib-usage-item"><q>'+esc(claim.text||"")+'</q>'
      +'<small>'+esc(claim.stale?"Perlu ditinjau ulang setelah perubahan referensi":"Tertaut ke bukti")+'</small></div>').join("")+'</div>'
      :'<p class="muted thin">Belum ada klaim yang memakai referensi ini.</p>')
    +'</div>'
    +'<div class="lib-section"><h3><span>Matriks bukti ('+cells.length+')</span>'
    +(cells.length?'<span class="lib-section-tools"><button type="button" class="btn mini" data-a="go:matrix">Buka Matriks</button></span>':"")
    +'</h3>'
    +(cells.length?'<div class="lib-usage-list">'+cells.slice(0,8).map(cell=>'<div class="lib-usage-item"><q>'+esc(String(cell.column||"Kolom"))+'</q>'
      +'<small>'+esc(String(cell.value||"—").slice(0,220))+'</small></div>').join("")+'</div>'
      :'<p class="muted thin">Belum ada ekstraksi matriks untuk referensi ini.</p>')
    +'</div>'
    +'<div class="lib-section"><h3><span>Seleksi studi</span>'
    +(screening.length&&teamState.enabled?'<span class="lib-section-tools"><button type="button" class="btn mini" data-a="go:screening">Buka Seleksi</button></span>':"")
    +'</h3>'
    +(screening.length?'<div class="lib-usage-list">'+screening.map(row=>'<div class="lib-usage-item"><q>'+esc(stageLabels[row.stage])
      +'</q><small>'+esc(voteLabels[row.decision.vote]||row.decision.vote||"Belum diputuskan")+(row.decision.reason?' · '+esc(row.decision.reason):"")+'</small></div>').join("")+'</div>'
      :'<p class="muted thin">Belum ada keputusan seleksi tersimpan.</p>')
    +'</div>'
    +'<div class="lib-section"><h3><span>Koleksi dan tag</span></h3>'
    +'<div class="lib-chiprow">'
      +(collections.map(name=>'<button type="button" class="lib-chip" data-lib-action="view" data-lib-kind="collection" data-lib-value="'+esc(name)+'">Koleksi · '+esc(name)+'</button>').join("")
        +tags.map(tag=>'<button type="button" class="lib-chip" data-lib-action="view" data-lib-kind="tag" data-lib-value="'+esc(tag)+'">#'+esc(tag)+'</button>').join(""))
      +(!collections.length&&!tags.length?'<span class="muted thin">Belum ada koleksi atau tag.</span>':"")
    +'</div></div>'
    +'<div class="lib-section"><h3><span>Integritas</span>'
    +(flags.length?'<span class="lib-section-tools"><button type="button" class="btn mini" data-a="go:quality">Buka Mutu</button></span>':"")
    +'</h3>'
    +(flags.length?'<div class="lib-usage-list">'+flags.map(flag=>'<div class="lib-usage-item"><q>'+esc(flag.label||flag.kind||"Catatan")+'</q><small>'
      +esc([flag.source,flag.doi,flag.date].filter(Boolean).join(" · ")||"Ditandai oleh pemeriksaan integritas")+'</small></div>').join("")+'</div>'
      :'<p class="muted thin">Tidak ada tanda integritas pada referensi ini.</p>')
    +'</div>';
}
function libCitationData(paper){
  if(!paper)return null;
  return libState.citationTemp?.[paper.id]||p?.methods?.citationStatements?.[paper.id]||null;
}
function libCitationStance(statement){
  if(statement?.override&&Object.hasOwn(LIB_CITATION_STANCES,statement.override))return statement.override;
  return Object.hasOwn(LIB_CITATION_STANCES,statement?.stance)?statement.stance:"mentioning";
}
function libCitationSummary(statements){
  const counts={supporting:0,contrasting:0,mentioning:0,overrides:0};
  const works=new Set();
  for(const statement of statements||[]){
    counts[libCitationStance(statement)]+=1;
    if(statement?.override&&Object.hasOwn(LIB_CITATION_STANCES,statement.override))counts.overrides+=1;
    const work=statement?.citing_id||statement?.citing_title;
    if(work)works.add(work);
  }
  return {...counts,total:(statements||[]).length,citing_works:works.size};
}
async function libStoreCitation(paper,result){
  if(!libWritable()){
    libState.citationTemp=libState.citationTemp||{};
    libState.citationTemp[paper.id]=result;
    return;
  }
  if(libState.citationTemp)delete libState.citationTemp[paper.id];
  p.methods=p.methods||{};
  const map=p.methods.citationStatements&&typeof p.methods.citationStatements==="object"?p.methods.citationStatements:{};
  const had=Object.hasOwn(map,paper.id);
  const backup=had?JSON.stringify(map[paper.id]):null;
  p.methods.citationStatements=map;
  map[paper.id]=result;
  try{await save();}
  catch(error){
    if(had)map[paper.id]=JSON.parse(backup);else delete map[paper.id];
    throw error;
  }
}
function libCitationCardHtml(paper,statement,index,writable){
  const effective=libCitationStance(statement);
  const override=statement.override&&Object.hasOwn(LIB_CITATION_STANCES,statement.override)?statement.override:"";
  const classification=statement.classification==="ai"?"AI":"Heuristik";
  const meta=[statement.citing_authors,statement.citing_year,statement.venue].filter(Boolean).join(" · ");
  const links=[];
  if(statement.doi)links.push('<a class="btn mini" target="_blank" rel="noopener noreferrer" href="https://doi.org/'+encodeURIComponent(statement.doi)+'">DOI</a>');
  if(/^https?:\/\//i.test(String(statement.url||"")))links.push('<a class="btn mini" target="_blank" rel="noopener noreferrer" href="'+esc(statement.url)+'">Sumber</a>');
  const intents=(statement.intents||[]).map(intent=>({background:"Latar",methodology:"Metode",result:"Hasil"}[intent]||intent));
  const options='<option value="">Ikuti draft ('+(LIB_CITATION_STANCES[statement.stance]||"Menyebut")+')</option>'
    +Object.entries(LIB_CITATION_STANCES).map(([key,label])=>
      '<option value="'+esc(key)+'"'+(override===key?" selected":"")+'>'+esc(label)+'</option>').join("");
  return '<article class="lib-cite-stmt">'
    +'<div class="lib-cite-stmt-head"><span class="lib-pill lib-stance-'+effective+'">'+LIB_CITATION_STANCES[effective]+'</span>'
      +(override?'<span class="lib-pill lib-stance-manual">Tinjauan reviewer</span>':'<span class="lib-pill">'+classification+'</span>')
      +(statement.influential?'<span class="lib-pill">Berpengaruh</span>':"")
      +intents.map(intent=>'<span class="lib-pill">'+esc(intent)+'</span>').join("")
    +'</div>'
    +'<blockquote class="lib-cite-context">'+esc(statement.context||"")+'</blockquote>'
    +'<strong class="lib-cite-title">'+esc(statement.citing_title||"Tanpa judul")+'</strong>'
    +(meta?'<small class="lib-cite-meta">'+esc(meta)+'</small>':"")
    +'<div class="lib-cite-foot"><div class="actions">'+links.join("")+'</div>'
      +(writable?'<div class="lib-cite-override"><label class="sr-only" for="lib-cite-ov-'+index+'">Stance menurut reviewer</label>'
        +'<select id="lib-cite-ov-'+index+'" data-lib-cite-select="'+index+'">'+options+'</select>'
        +'<button type="button" class="btn mini" data-lib-action="citation-override" data-lib-id="'+esc(paper.id)+'" data-lib-index="'+index+'">Simpan stance</button></div>':"")
    +'</div></article>';
}
function libCitationsTabHtml(paper,writable){
  const data=libCitationData(paper);
  if(!data){
    const hasIdentifier=!!paper.doi||/semanticscholar\.org\/paper\//i.test(String(paper.url||paper.article_url||""))
      ||/^[0-9a-f]{40}$/i.test(String(paper.semantic_id||paper.s2_id||""));
    return '<div class="lib-section"><h3><span>Sitasi pengutip</span></h3>'
      +'<p class="muted thin">Ambil konteks sitasi dari Semantic Scholar untuk melihat bagaimana artikel lain mengutip referensi ini. Stance (mendukung, bertentangan, menyebut) adalah draft heuristik atau AI yang perlu ditinjau.</p>'
      +'<div class="actions" style="margin-top:8px"><button type="button" class="btn mini" data-lib-action="citation-fetch" data-lib-id="'+esc(paper.id)+'">Ambil pernyataan sitasi</button></div>'
      +(hasIdentifier?'':'<p class="muted thin" style="margin-top:8px">Referensi ini belum memiliki DOI atau tautan Semantic Scholar. Lengkapi metadata terlebih dahulu.</p>')
      +'</div>';
  }
  const statements=Array.isArray(data.statements)?data.statements:[];
  const summary=libCitationSummary(statements);
  const filter=["all",...Object.keys(LIB_CITATION_STANCES)].includes(libState.citationFilter)?libState.citationFilter:"all";
  const filtered=statements.map((statement,index)=>({statement,index}))
    .filter(row=>filter==="all"||libCitationStance(row.statement)===filter);
  const aiReady=!!(typeof catalog!=="undefined"&&catalog&&catalog.ai);
  const summaryHtml='<div class="lib-citation-summary">'
    +["supporting","contrasting","mentioning"].map(key=>
      '<span class="lib-cite-summary-pill"><span class="lib-dot lib-dot-'+key+'"></span><strong>'+summary[key]
      +'</strong> '+LIB_CITATION_STANCES[key]+'</span>').join("")
    +'<span class="lib-cite-summary-pill"><strong>'+summary.total+'</strong> pernyataan</span>'
    +'<span class="lib-cite-summary-pill"><strong>'+summary.citing_works+'</strong> artikel pengutip</span>'
    +(summary.overrides?'<span class="lib-cite-summary-pill"><strong>'+summary.overrides+'</strong> ditinjau reviewer</span>':"")
    +'</div>';
  const meta=[data.source||"Semantic Scholar",data.identifier,data.fetched_at?libFormatDate(data.fetched_at):"",
    data.mode==="ai"?"mode AI":"mode heuristik",data.truncated?"daftar dipotong":""].filter(Boolean).join(" · ");
  return '<div class="lib-section"><h3><span>Ringkasan sitasi</span><span class="lib-section-tools">'
    +(statements.length?'<button type="button" class="btn mini" data-lib-action="citation-export" data-lib-id="'+esc(paper.id)+'">Unduh JSON</button>':"")
    +'<button type="button" class="btn mini" data-lib-action="citation-fetch" data-lib-id="'+esc(paper.id)+'">Perbarui</button>'
    +(statements.length?'<button type="button" class="btn mini" data-lib-action="citation-ai" data-lib-id="'+esc(paper.id)+'"'+(aiReady?"":" disabled title=\"Penyedia AI belum aktif\"")+'>Klasifikasi ulang dengan AI</button>':"")
    +'</span></h3>'
    +summaryHtml
    +'<p class="muted thin">'+esc(meta)+'</p>'
    +(data.status==="no_contexts"?'<div class="lib-empty"><strong>Belum ada cuplikan sitasi</strong><p>'+esc(data.note||"Semantic Scholar tidak menyediakan konteks untuk artikel ini.")+'</p></div>':"")
    +(data.status==="no_contexts"&&(data.returned_works||data.without_context)?'<p class="muted thin">Ditemukan '+esc(String(data.returned_works||0))+' artikel pengutip; '+esc(String(data.without_context||0))+' tanpa cuplikan teks.</p>':"")
    +'<p class="muted thin">Klasifikasi stance adalah draft otomatis (heuristik lokal atau AI dengan persetujuan), bukan data terkurasi seperti Scite. Periksa konteks sumber sebelum mengutip.</p>'
    +'</div>'
    +(statements.length?'<div class="lib-section"><h3><span>Konteks sitasi ('+filtered.length+' dari '+statements.length+')</span>'
      +'<span class="lib-section-tools"><label class="sr-only" for="lib-citation-filter">Filter stance</label><select id="lib-citation-filter">'
      +'<option value="all"'+(filter==="all"?" selected":"")+'>Semua stance</option>'
      +Object.entries(LIB_CITATION_STANCES).map(([key,label])=>
        '<option value="'+esc(key)+'"'+(filter===key?" selected":"")+'>'+esc(label)+'</option>').join("")
      +'</select></span></h3>'
      +(filtered.map(row=>libCitationCardHtml(paper,row.statement,row.index,writable)).join("")
        ||'<div class="lib-empty"><strong>Tidak ada pernyataan</strong><p>Ubah filter stance untuk melihat pernyataan lain.</p></div>')
      +'</div>':"");
}
function libInfoTabHtml(paper,writable){
  const id=paper.id,index=p.papers.indexOf(paper);
  const kindOptions=Object.entries(LIB_KINDS);
  if(paper.kind&&!Object.hasOwn(LIB_KINDS,paper.kind))kindOptions.push([paper.kind,paper.kind]);
  const keywords=Array.isArray(paper.keywords)?paper.keywords.join(", "):String(paper.keywords||"");
  const pdfActions=typeof libraryPdfActions==="function"?libraryPdfActions(paper):"";
  const manual=typeof manualPdfControl==="function"?manualPdfControl(paper):"";
  const links=typeof publicationLinks==="function"?publicationLinks(paper):"";
  const incomplete=writable&&(!paper.doi||!paper.abstract)
    ?'<button type="button" class="btn mini" data-a="library-metadata:'+index+'">Lengkapi DOI dan abstrak</button>':"";
  const badge=typeof qualityIntegrityBadge==="function"?qualityIntegrityBadge(paper):"";
  const record=p.methods.integrity?.records?.[id];
  const status=libIntegrityStatus(paper);
  return '<form id="lib-info-form" class="lib-form" aria-label="Metadata referensi">'
    +'<fieldset class="lib-fieldset"'+(writable?"":" disabled")+'><div class="lib-form">'
    +'<label>Judul<input name="title" maxlength="500" required value="'+esc(paper.title||"")+'"></label>'
    +'<label>Penulis (pisahkan dengan ;)<input name="authors" value="'+esc(paper.authors||"")+'" placeholder="Doe, Jane; Smith, Bob"></label>'
    +'<div class="lib-form-grid">'
      +'<label>Jurnal atau wadah<input name="journal" value="'+esc(paper.journal||paper.venue||"")+'"></label>'
      +'<label>Tahun<input name="year" inputmode="numeric" maxlength="4" value="'+esc(paper.year||"")+'"></label>'
      +'<label>Volume<input name="volume" value="'+esc(paper.volume||"")+'"></label>'
      +'<label>Nomor atau issue<input name="issue" value="'+esc(paper.issue||"")+'"></label>'
      +'<label>Halaman<input name="pagination" value="'+esc(paper.pagination||"")+'" placeholder="mis. 101-118"></label>'
      +'<label>Jenis<select name="kind">'+libOptions(kindOptions,paper.kind||"article")+'</select></label>'
    +'</div>'
    +'<label>DOI<input name="doi" value="'+esc(paper.doi||"")+'" placeholder="10.xxxx/..."></label>'
    +'<label>Tautan artikel<input name="url" value="'+esc(paper.url||paper.article_url||"")+'" placeholder="https://..."></label>'
    +'<label>Kata kunci (pisahkan dengan koma)<input name="keywords" value="'+esc(keywords)+'"></label>'
    +'<label>Abstrak<textarea name="abstract" rows="4">'+esc(paper.abstract||"")+'</textarea></label>'
    +'<div class="lib-form-grid">'
      +'<label>Status baca<select name="reading_status">'+libOptions([["unread",LIB_READING.unread],["reading",LIB_READING.reading],["read",LIB_READING.read]],libReading(paper))+'</select></label>'
      +'<label>Label warna<select name="color_label">'+libColorOptions(paper.color_label)+'</select></label>'
      +'<label>Peran<select name="role">'+libOptions([["evidence","Sumber bukti"],["example","Contoh penulisan"]],paper.role||"evidence")+'</select></label>'
      +'<label>ID studi<input name="study_id" value="'+esc(paper.study_id||"")+'"></label>'
    +'</div>'
    +'<label>Tag (pisahkan dengan koma)<input name="tags" value="'+esc((paper.tags||[]).join(", "))+'"></label>'
    +'<label class="checkline"><input type="checkbox" name="favorite" '+(paper.favorite?"checked":"")+'> Tandai sebagai favorit</label>'
    +'<label class="checkline"><input type="checkbox" name="excluded" '+(paper.excluded?"checked":"")+'> Keluarkan dari korpus analisis</label>'
    +'<label>Catatan utama<textarea name="notes" rows="4" placeholder="Ringkasan, alasan seleksi, atau tautan penting">'+esc(paper.notes||"")+'</textarea></label>'
    +'<div class="lib-form-actions">'
      +(writable?'<button class="primary" type="submit">Simpan metadata</button>':"")
      +incomplete+'</div>'
    +'</div></fieldset></form>'
    +'<div class="lib-section"><h3>PDF dan sumber</h3><div class="lib-pdf-block">'
      +'<div class="actions">'+pdfActions+links+'</div>'
      +manual
      +(libHasPdfText(paper)?'<p class="muted thin" style="margin:0">'+paper.pages.length+' halaman teks tersedia untuk pencarian dan anotasi.</p>'
        :'<p class="muted thin" style="margin:0">Teks PDF belum tersedia. Gunakan pencarian PDF terbuka atau unggah PDF manual.</p>')
    +'</div></div>'
    +'<div class="lib-section"><h3>Integritas riset</h3>'
      +'<div class="lib-status-line">'+(badge||'<span class="lib-pill">'+esc(libIntegrityLabel(status))+'</span>')
      +(record?.checked_at?'<span class="muted thin">Diperiksa '+esc(libFormatDate(record.checked_at))+'</span>':"")+'</div>'
      +(writable?'<div class="actions" style="margin-top:8px"><button type="button" class="btn mini" data-lib-action="integrity-paper" data-lib-id="'+esc(id)+'">Periksa integritas referensi</button></div>':"")
    +'</div>';
}
function libPaintInspector(){
  const host=$("#lib-inspector");
  if(!host||!p)return;
  const paper=libState.selected?libFindPaper(libState.selected):null;
  if(!paper){
    host.innerHTML='<div class="lib-empty-inspector"><h2>Pilih referensi</h2>'
      +'<p>Pilih referensi di daftar untuk melihat metadata, catatan, anotasi, relasi, dan pemakaiannya di proyek.</p>'
      +'<div class="lib-tips"><strong>Alur cepat</strong><ul>'
      +'<li>Centang beberapa referensi untuk sitasi gabungan atau ekspor.</li>'
      +'<li>Simpan koleksi, tag berwarna, catatan bertingkat, dan anotasi halaman.</li>'
      +'<li>Gunakan <em>Sitasi di Fullpaper</em> untuk menyisipkan [@id] langsung ke naskah.</li>'
      +'<li>Tab Penggunaan melacak klaim, matriks, seleksi studi, dan sitasi.</li>'
      +'</ul></div></div>';
    return;
  }
  const writable=libWritable(),id=paper.id;
  const color=libColor(paper.color_label);
  const favorite=paper.favorite===true,rating=Math.max(0,Math.min(5,Number(paper.rating)||0));
  const tabs=[
    ["info","Info",0],["notes","Catatan",libChildNotes(paper).length+(String(paper.notes||"").trim()?1:0)],
    ["annotations","Anotasi",libAnnotations(paper).length],["related","Terkait",(paper.related_ids||[]).length],
    ["citations","Sitasi",(libCitationData(paper)?.statements||[]).length],
    ["usage","Penggunaan",libUsageCount(paper)]
  ];
  if(!tabs.some(([key])=>key===libState.tab))libState.tab="info";
  const tabHtml=libState.tab==="info"?libInfoTabHtml(paper,writable)
    :libState.tab==="notes"?libNotesTabHtml(paper,writable)
    :libState.tab==="annotations"?libAnnotationsTabHtml(paper,writable)
    :libState.tab==="related"?libRelatedTabHtml(paper,writable)
    :libState.tab==="citations"?libCitationsTabHtml(paper,writable)
    :libUsageTabHtml(paper);
  host.innerHTML='<div class="lib-insp-head">'
    +'<div class="lib-insp-kicker">'+(color?'<span class="lib-dot" style="background:'+color.hex+'" title="'+esc(color.label)+'"></span>':"")
      +esc(LIB_KINDS[paper.kind]||paper.kind||"Referensi")+'</div>'
    +'<h2>'+esc(paper.title||"Tanpa judul")+'</h2>'
    +'<p class="lib-insp-meta">'+esc([libNamesText(paper),paper.year,paper.journal||paper.venue].filter(Boolean).join(" · ")||"Metadata belum lengkap")+'</p>'
    +'<div class="lib-insp-actions">'
      +(writable?'<button type="button" class="btn mini'+(favorite?" is-on":"")+'" data-lib-action="fav" data-lib-id="'+esc(id)+'" aria-pressed="'+(favorite?"true":"false")+'">'+(favorite?"★ Favorit":"☆ Favorit")+'</button>':"")
      +'<span class="lib-stars" role="group" aria-label="Rating referensi">'
        +[1,2,3,4,5].map(value=>'<button type="button" class="'+(value<=rating?"is-on":"")+'" data-lib-action="rate" data-lib-id="'+esc(id)+'" data-lib-value="'+value+'" aria-label="Beri rating '+value+' dari 5" title="Rating '+value+'"'+(writable?"":" disabled")+'>'+(value<=rating?"★":"☆")+'</button>').join("")
      +'</span>'
      +'<button type="button" class="btn mini" data-lib-action="cite" data-lib-id="'+esc(id)+'">Sitasi / ekspor</button>'
      +(writable?'<button type="button" class="btn mini" data-lib-action="cite-fullpaper" data-lib-id="'+esc(id)+'">Sitasi di Fullpaper</button>':"")
    +'</div></div>'
    +'<div class="lib-tabs" role="tablist" aria-label="Detail referensi">'
      +tabs.map(([key,label,count])=>'<button type="button" class="lib-tab'+(libState.tab===key?" is-active":"")+'" role="tab" aria-selected="'+(libState.tab===key?"true":"false")+'" data-lib-action="tab" data-lib-value="'+key+'">'
        +esc(label)+(count?'<span class="lib-tab-count">'+count+'</span>':"")+'</button>').join("")
    +'</div><div class="lib-tab-body" role="tabpanel">'+tabHtml+'</div>';
  const infoForm=$("#lib-info-form");
  if(infoForm)infoForm.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      await libSaveInfoForm(id,infoForm);
    },event.submitter);
  };
  const citationFilter=$("#lib-citation-filter");
  if(citationFilter)citationFilter.onchange=()=>{
    libState.citationFilter=citationFilter.value;
    libPaintInspector();
  };
}
function renderProjectLibrary(){
  if(typeof p==="undefined"||!p){
    if(typeof root!=="undefined")root.innerHTML=heading("Pustaka","Pilih atau buat proyek terlebih dahulu.");
    return;
  }
  libResetIfNeeded();
  const ids=new Set((p.papers||[]).map(paper=>paper.id));
  for(const id of [...libState.checked])if(!ids.has(id))libState.checked.delete(id);
  if(libState.selected&&!ids.has(libState.selected)){libState.selected=null;libState.tab="info";}
  if(!libState.selected&&(p.papers||[]).length){libState.selected=p.papers[0].id;libState.tab="info";}
  const writable=libWritable();
  const exportMenu='<details class="lib-menu"><summary class="btn">Ekspor</summary><div class="lib-menu-pop" role="menu">'
    +btn("Ekspor RIS","export:ris")+btn("Ekspor BibTeX","export:bibtex")+btn("Ekspor CSL","export:csl")+'</div></details>';
  const toolMenu=writable?'<details class="lib-menu"><summary class="btn">Lainnya</summary><div class="lib-menu-pop" role="menu">'
    +btn("Impor Zotero atau Mendeley","library-connector")
    +'<button type="button" class="btn" data-lib-action="integrity-all">Periksa integritas</button>'
    +btn("Duplikat","duplicates")+'</div></details>':"";
  const actions=(writable?btn("Impor referensi","import","primary")
      +'<button type="button" class="btn" data-lib-action="new-paper">Tambah manual</button>'
      +'<button type="button" class="btn" data-lib-action="manage-collections">Koleksi</button>'
      +'<button type="button" class="btn" data-lib-action="manage-tags">Tag</button>':"")
    +'<button type="button" class="btn" data-lib-action="cite-all">Sitasi / bibliografi</button>'
    +exportMenu+toolMenu;
  root.innerHTML=heading("Pustaka","Kelola referensi, koleksi, tag, catatan, anotasi, dan sitasi proyek.",actions)
    +'<div class="lib-shell">'
      +'<aside class="lib-side" id="lib-side" aria-label="Navigasi pustaka"></aside>'
      +'<section class="lib-main" aria-label="Daftar referensi">'
        +'<div class="lib-toolbar" id="lib-toolbar"></div>'
        +'<div class="lib-list-head" id="lib-list-head"></div>'
        +'<div id="lib-bulk"></div>'
        +'<div class="lib-list" id="lib-list" role="list"></div>'
      +'</section>'
      +'<aside class="lib-inspector" id="lib-inspector" aria-label="Detail referensi"></aside>'
    +'</div>';
  libPaintSide();
  libPaintToolbar();
  libPaintList();
  libPaintInspector();
  root.querySelectorAll(".lib-menu").forEach(menu=>{
    menu.addEventListener("click",event=>{
      if(event.target.closest("[data-a],[data-lib-action]"))menu.removeAttribute("open");
    });
    menu.addEventListener("toggle",()=>{
      if(!menu.open)return;
      root.querySelectorAll(".lib-menu[open]").forEach(other=>{if(other!==menu)other.removeAttribute("open");});
    });
  });
}

/* ---------- Metadata, notes, annotations, relations ---------- */

async function libSaveInfoForm(paperId,form){
  if(!libWritable())throw Error("Hanya pemilik proyek yang dapat mengubah metadata.");
  const paper=libFindPaper(paperId);
  if(!paper)throw Error("Referensi tidak ditemukan.");
  const title=form.elements.title.value.trim();
  if(!title)throw Error("Judul referensi wajib diisi.");
  const year=form.elements.year.value.trim();
  if(year&&(!/^\d{4}$/.test(year)||Number(year)<1400||Number(year)>2199))throw Error("Tahun publikasi harus empat digit yang valid.");
  const authors=form.elements.authors.value.trim();
  const backup=JSON.stringify(paper);
  const previousAuthors=paper.authors||"";
  try{
    Object.assign(paper,{
      title,authors,year,
      journal:form.elements.journal.value.trim(),
      volume:form.elements.volume.value.trim(),
      issue:form.elements.issue.value.trim(),
      pagination:form.elements.pagination.value.trim(),
      kind:form.elements.kind.value,
      doi:form.elements.doi.value.trim(),
      url:form.elements.url.value.trim(),
      keywords:libParseTags(form.elements.keywords.value),
      abstract:form.elements.abstract.value.trim(),
      reading_status:["unread","reading","read"].includes(form.elements.reading_status.value)?form.elements.reading_status.value:"unread",
      color_label:libColor(form.elements.color_label.value)?form.elements.color_label.value:"",
      role:["evidence","example"].includes(form.elements.role.value)?form.elements.role.value:"evidence",
      study_id:form.elements.study_id.value.trim(),
      tags:libParseTags(form.elements.tags.value),
      favorite:form.elements.favorite.checked,
      excluded:form.elements.excluded.checked,
      notes:form.elements.notes.value
    });
    if(authors!==previousAuthors)delete paper.author_names;
    if(paper.excluded||paper.role==="example"){
      for(const claim of p.claims||[])if(claim.paper_id===paper.id||claim.paper_ids?.includes(paper.id))claim.stale=true;
    }
    await save();
  }catch(error){
    const data=JSON.parse(backup);
    for(const key of Object.keys(paper))delete paper[key];
    Object.assign(paper,data);
    throw error;
  }
  renderProjectLibrary();
  notify("Metadata referensi disimpan.");
}
async function libPaperMutation(paper,mutate,message){
  const backup=JSON.stringify(paper);
  try{
    await mutate();
    await save();
  }catch(error){
    const data=JSON.parse(backup);
    for(const key of Object.keys(paper))delete paper[key];
    Object.assign(paper,data);
    throw error;
  }
  if(message)notify(message);
}
function libCopyText(text,label="Disalin ke clipboard."){
  const value=String(text??"");
  const fallback=()=>{
    const area=document.createElement("textarea");
    area.value=value;
    area.setAttribute("readonly","");
    area.style.position="fixed";area.style.opacity="0";
    document.body.appendChild(area);
    area.select();
    const ok=document.execCommand("copy");
    area.remove();
    if(!ok)throw Error("Tidak dapat menyalin ke clipboard.");
  };
  if(navigator.clipboard?.writeText)return navigator.clipboard.writeText(value).then(()=>notify(label),()=>{fallback();notify(label);});
  try{fallback();notify(label);return Promise.resolve();}catch(error){return Promise.reject(error);}
}

async function libCheckIntegrity(values,label){
  if(!libWritable())throw Error("Hanya pemilik proyek yang dapat memeriksa integritas.");
  if(pending)await save();
  const selected=libState.selected;
  const result=await json("/api/integrity-check",payload(values));
  p=result;
  libState.projectId=p.id;
  if(selected&&libFindPaper(selected))libState.selected=selected;
  renderProjectLibrary();
  const flagged=Object.values(p.methods.integrity?.records||{}).filter(row=>row?.flags?.length).length;
  notify(label+" selesai · "+flagged+" rekaman ditandai.");
}
async function libDeletePapers(ids){
  if(!libWritable())throw Error("Hanya pemilik proyek yang dapat menghapus referensi.");
  const set=new Set(ids);
  if(!set.size)throw Error("Pilih referensi yang akan dihapus.");
  const names=(p.papers||[]).filter(paper=>set.has(paper.id)).map(paper=>paper.title||"Tanpa judul");
  const confirmText=set.size===1?'Hapus referensi "'+(names[0]||"")+'" dari proyek? Tindakan ini mengeluarkan referensi dari pustaka, koleksi, matriks, dan menandai klaim terkait untuk ditinjau.'
    :'Hapus '+set.size+' referensi dari proyek? Tindakan ini mengeluarkan referensi dari pustaka, koleksi, matriks, dan menandai klaim terkait untuk ditinjau.';
  if(!confirm(confirmText))return;
  const backup=JSON.stringify({
    papers:p.papers,cells:p.cells,claims:p.claims,official_exclusions:p.official_exclusions,
    collections:p.methods.collections,duplicateRecords:p.methods.duplicateRecords,screen:p.methods.screen
  });
  try{
    p.papers=(p.papers||[]).filter(paper=>!set.has(paper.id));
    for(const paper of p.papers){
      if(Array.isArray(paper.related_ids))paper.related_ids=paper.related_ids.filter(id=>!set.has(id));
    }
    if(p.methods.collections)for(const name of Object.keys(p.methods.collections)){
      p.methods.collections[name]=(p.methods.collections[name]||[]).filter(id=>!set.has(id));
    }
    if(p.methods.duplicateRecords)for(const id of set)delete p.methods.duplicateRecords[id];
    if(Array.isArray(p.official_exclusions))p.official_exclusions=p.official_exclusions.filter(id=>!set.has(id));
    if(Array.isArray(p.cells))p.cells=p.cells.filter(cell=>!set.has(cell.paper_id));
    for(const claim of p.claims||[]){
      if((claim.paper_id&&set.has(claim.paper_id))||(claim.paper_ids||[]).some(id=>set.has(id)))claim.stale=true;
    }
    if(p.methods.screen)for(const key of Object.keys(p.methods.screen)){
      try{
        const parsed=JSON.parse(key);
        if(Array.isArray(parsed)&&set.has(parsed[0]))delete p.methods.screen[key];
      }catch(error){}
    }
    await save();
  }catch(error){
    const data=JSON.parse(backup);
    p.papers=data.papers;p.cells=data.cells;p.claims=data.claims;
    if(data.official_exclusions===undefined)delete p.official_exclusions;else p.official_exclusions=data.official_exclusions;
    if(data.collections===undefined)delete p.methods.collections;else p.methods.collections=data.collections;
    if(data.duplicateRecords===undefined)delete p.methods.duplicateRecords;else p.methods.duplicateRecords=data.duplicateRecords;
    if(data.screen===undefined)delete p.methods.screen;else p.methods.screen=data.screen;
    throw error;
  }
  for(const id of set)libState.checked.delete(id);
  if(libState.selected&&set.has(libState.selected)){libState.selected=(p.papers||[])[0]?.id||null;libState.tab="info";}
  renderProjectLibrary();
  notify((set.size===1?"Referensi dihapus.":set.size+" referensi dihapus."));
}

/* ---------- Modals ---------- */

function libNewPaperModal(){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat menambah referensi.");
  modal("Tambah referensi manual",'<form id="lib-new-form" class="stack lib-form">'
    +'<label>Judul<input name="title" maxlength="500" required></label>'
    +'<label>Penulis (pisahkan dengan ;)<input name="authors" placeholder="Doe, Jane; Smith, Bob"></label>'
    +'<div class="lib-form-grid">'
      +'<label>Jurnal atau wadah<input name="journal"></label>'
      +'<label>Tahun<input name="year" inputmode="numeric" maxlength="4"></label>'
      +'<label>Volume<input name="volume"></label>'
      +'<label>Nomor atau issue<input name="issue"></label>'
      +'<label>Halaman<input name="pagination"></label>'
      +'<label>Jenis<select name="kind">'+libOptions(Object.entries(LIB_KINDS),"article")+'</select></label>'
    +'</div>'
    +'<label>DOI<input name="doi" placeholder="10.xxxx/..."></label>'
    +'<label>Tautan artikel<input name="url" placeholder="https://..."></label>'
    +'<label>Tag (pisahkan dengan koma)<input name="tags"></label>'
    +'<label>Abstrak<textarea name="abstract" rows="3"></textarea></label>'
    +'<label>Catatan<textarea name="notes" rows="3"></textarea></label>'
    +'<label>Peran<select name="role">'+libOptions([["evidence","Sumber bukti"],["example","Contoh penulisan"]],"evidence")+'</select></label>'
    +'<div class="actions"><button class="primary" type="submit">Tambah ke pustaka</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-new-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const fields=form.elements;
      const title=fields.title.value.trim();
      if(!title)throw Error("Judul referensi wajib diisi.");
      const year=fields.year.value.trim();
      if(year&&(!/^\d{4}$/.test(year)||Number(year)<1400||Number(year)>2199))throw Error("Tahun publikasi harus empat digit yang valid.");
      let id=libNewId();
      while(libFindPaper(id))id=libNewId();
      const paper={
        id,title,authors:fields.authors.value.trim(),year,journal:fields.journal.value.trim(),
        volume:fields.volume.value.trim(),issue:fields.issue.value.trim(),pagination:fields.pagination.value.trim(),
        kind:fields.kind.value,doi:fields.doi.value.trim(),url:fields.url.value.trim(),tags:libParseTags(fields.tags.value),
        abstract:fields.abstract.value.trim(),notes:fields.notes.value,role:fields.role.value,source:"Manual",
        pages:[],keywords:[],favorite:false,reading_status:"unread",rating:0,color_label:"",
        child_notes:[],annotations:[],related_ids:[]
      };
      p.papers??=[];
      p.papers.push(paper);
      try{await save();}catch(error){p.papers=p.papers.filter(item=>item!==paper);throw error;}
      dialog.close();
      libState.selected=paper.id;libState.tab="info";
      renderProjectLibrary();
      notify("Referensi manual ditambahkan ke pustaka.");
    },event.submitter);
  };
  form.elements.title.focus();
}
function libOpenNoteModal(paperId,index=null){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengubah catatan.");
  const paper=libFindPaper(paperId);
  if(!paper)throw Error("Referensi tidak ditemukan.");
  const notes=libChildNotes(paper);
  const editing=index!==null&&index!==""?notes[Number(index)]:null;
  modal(editing?"Edit catatan":"Catatan baru",'<form id="lib-note-form" class="stack lib-form">'
    +'<label>Judul<input name="title" maxlength="160" required value="'+esc(editing?.title||"")+'"></label>'
    +'<label>Isi catatan<textarea name="body" rows="8" required>'+esc(editing?.body||"")+'</textarea></label>'
    +'<label>Warna<select name="color">'+libColorOptions(editing?.color||"","Tanpa warna")+'</select></label>'
    +'<div class="actions"><button class="primary" type="submit">Simpan catatan</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-note-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const title=form.elements.title.value.trim(),body=form.elements.body.value.trim();
      if(!title||!body)throw Error("Judul dan isi catatan wajib diisi.");
      const color=libColor(form.elements.color.value)?form.elements.color.value:"";
      const now=new Date().toISOString();
      await libPaperMutation(paper,()=>{
        paper.child_notes=Array.isArray(paper.child_notes)?paper.child_notes:[];
        if(editing)Object.assign(editing,{title,body,color,updated:now});
        else paper.child_notes.push({id:libNewId(),title,body,color,created:now,updated:now});
      });
      dialog.close();
      libState.tab="notes";
      renderProjectLibrary();
      notify(editing?"Catatan diperbarui.":"Catatan ditambahkan.");
    },event.submitter);
  };
  form.elements.title.focus();
}
function libOpenAnnotationModal(paperId,index=null){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengubah anotasi.");
  const paper=libFindPaper(paperId);
  if(!paper)throw Error("Referensi tidak ditemukan.");
  const annotations=libAnnotations(paper);
  const editing=index!==null&&index!==""?annotations[Number(index)]:null;
  const hasPages=libHasPdfText(paper);
  const maxPage=Math.max(1,paper.pages?.length||1);
  modal(editing?"Edit anotasi":"Anotasi baru",'<form id="lib-annotation-form" class="stack lib-form">'
    +'<div><strong>'+esc(paper.title||"Tanpa judul")+'</strong><p class="muted thin" style="margin:4px 0 0">'
      +(hasPages?"Kutipan harus sama persis dengan teks pada halaman yang dipilih.":"Teks PDF belum tersedia; kutipan tetap disimpan sebagai catatan sumber.")+'</p></div>'
    +'<div class="lib-form-grid">'
      +'<label>Halaman<input name="page" type="number" min="1" max="'+maxPage+'" value="'+esc(String(editing?.page||1))+'" required></label>'
      +'<label>Warna<select name="color">'+libColorOptions(editing?.color||"","Tanpa warna")+'</select></label>'
    +'</div>'
    +'<label>Kutipan dari sumber<textarea name="quote" rows="3" maxlength="4000" required>'+esc(editing?.quote||"")+'</textarea></label>'
    +'<label>Komentar atau catatan<textarea name="note" rows="3" maxlength="4000">'+esc(editing?.note||"")+'</textarea></label>'
    +'<label>Tag anotasi (pisahkan dengan koma)<input name="tags" value="'+esc((editing?.tags||[]).join(", "))+'"></label>'
    +'<div class="actions"><button class="primary" type="submit">Simpan anotasi</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-annotation-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const page=Number(form.elements.page.value);
      if(!Number.isInteger(page)||page<1||page>maxPage)throw Error("Halaman anotasi tidak valid.");
      const quote=form.elements.quote.value.trim();
      if(!quote)throw Error("Isi kutipan dari sumber.");
      if(hasPages&&!String(paper.pages[page-1]||"").includes(quote))throw Error("Kutipan harus sama persis dengan teks pada halaman yang dipilih.");
      const note=form.elements.note.value.trim(),tags=libParseTags(form.elements.tags.value);
      const color=libColor(form.elements.color.value)?form.elements.color.value:"";
      const now=new Date().toISOString();
      await libPaperMutation(paper,()=>{
        if(!Array.isArray(paper.annotations))paper.annotations=[];
        if(editing){
          Object.assign(editing,{page,quote,note,tags,color,updated:now,id:editing.id||libNewId(),
            date:editing.date||editing.created||now,created:editing.created||editing.date||now});
        }else{
          paper.annotations.push({id:libNewId(),page,quote,note,tags,color,date:now,created:now,updated:now});
        }
      });
      dialog.close();
      libState.tab="annotations";
      renderProjectLibrary();
      notify(editing?"Anotasi diperbarui.":"Anotasi disimpan.");
    },event.submitter);
  };
}
function libOpenRelatedModal(paperId){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengubah relasi.");
  const paper=libFindPaper(paperId);
  if(!paper)throw Error("Referensi tidak ditemukan.");
  const related=new Set(paper.related_ids||[]);
  const candidates=(p.papers||[]).filter(item=>item.id!==paper.id&&!related.has(item.id));
  if(!candidates.length){notify("Semua referensi lain sudah terhubung.");return;}
  const selected=new Set();
  modal("Tambah relasi referensi",'<form id="lib-related-form" class="stack">'
    +'<p class="muted thin" style="margin:0">Relasi bersifat dua arah dan ditampilkan pada kedua referensi.</p>'
    +'<label>Cari referensi<input id="lib-related-search" type="search" placeholder="Judul, penulis, atau tahun"></label>'
    +'<div id="lib-related-list" class="lib-modal-papers long"></div>'
    +'<div class="actions"><button class="primary" type="submit">Tambahkan relasi</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const search=$("#lib-related-search"),list=$("#lib-related-list"),form=$("#lib-related-form");
  const draw=()=>{
    const query=search.value.trim().toLowerCase();
    const matches=candidates.filter(item=>!query||[item.title,libNamesText(item),item.year].some(value=>String(value||"").toLowerCase().includes(query)));
    list.innerHTML=matches.map(item=>'<label class="lib-checkrow"><input type="checkbox" value="'+esc(item.id)+'" '+(selected.has(item.id)?"checked":"")+'>'
      +'<span><strong>'+esc(item.title||"Tanpa judul")+'</strong><small>'+esc([libNamesText(item),item.year].filter(Boolean).join(" · "))+'</small></span></label>').join("")
      ||'<p class="muted thin" style="margin:4px">Tidak ada referensi yang cocok.</p>';
    list.querySelectorAll('input[type="checkbox"]').forEach(box=>box.onchange=()=>{
      if(box.checked)selected.add(box.value);else selected.delete(box.value);
    });
  };
  search.oninput=draw;
  draw();
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      if(!selected.size)throw Error("Pilih setidaknya satu referensi.");
      const backup=JSON.stringify({a:paper.related_ids||[],others:(p.papers||[]).map(item=>[item.id,item.related_ids||[]])});
      try{
        const current=new Set(paper.related_ids||[]);
        for(const id of selected)current.add(id);
        paper.related_ids=[...current];
        for(const item of p.papers||[]){
          if(!selected.has(item.id)||item.id===paper.id)continue;
          const next=new Set(item.related_ids||[]);next.add(paper.id);item.related_ids=[...next];
        }
        await save();
      }catch(error){
        const data=JSON.parse(backup);
        paper.related_ids=data.a;
        for(const item of p.papers||[]){
          const entry=data.others.find(([id])=>id===item.id);
          if(entry){if(entry[1].length)item.related_ids=entry[1];else delete item.related_ids;}
        }
        throw error;
      }
      dialog.close();
      libState.tab="related";
      renderProjectLibrary();
      notify(selected.size+" relasi ditambahkan.");
    },event.submitter);
  };
  search.focus();
}
function libOpenSaveSearchModal(){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat menyimpan pencarian.");
  const filters=libEffectiveSaveFilters();
  if(!String(libState.query||"").trim()&&!Object.keys(filters).length)throw Error("Isi pencarian atau filter terlebih dahulu sebelum menyimpan.");
  const scopeLabels={metadata:"Metadata dan tag",notes:"Metadata, abstrak, catatan, anotasi",full:"Sertakan teks PDF"};
  const summary=[libState.query.trim()?'kueri "'+libState.query.trim()+'"':"",Object.keys(filters).length?Object.keys(filters).length+" filter":"",scopeLabels[libState.scope]||libState.scope]
    .filter(Boolean).join(" · ");
  modal("Simpan pencarian",'<form id="lib-save-search-form" class="stack lib-form">'
    +'<p class="muted thin" style="margin:0">Kriteria: '+esc(summary)+'</p>'
    +'<label>Nama pencarian<input name="name" maxlength="80" required placeholder="mis. Review terbaru tentang literasi"></label>'
    +'<div class="actions"><button class="primary" type="submit">Simpan pencarian</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-save-search-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const name=form.elements.name.value.trim();
      if(!name)throw Error("Masukkan nama pencarian.");
      const saved=Array.isArray(p.methods.smartCollections)?p.methods.smartCollections:[];
      const next=saved.filter(item=>String(item.name||"").toLowerCase()!==name.toLowerCase());
      if(next.length>=40)throw Error("Simpan hingga 40 pencarian per proyek.");
      const entry={name,query:String(libState.query||"").trim().slice(0,400),scope:libState.scope,
        collection:filters.collection||"",filters,sort:libState.sort,dir:libState.dir};
      p.methods.smartCollections=[...next,entry];
      try{await save();}catch(error){p.methods.smartCollections=saved;throw error;}
      dialog.close();
      libState.view={kind:"saved",value:name};
      renderProjectLibrary();
      notify("Pencarian tersimpan.");
    },event.submitter);
  };
  form.elements.name.focus();
}
function libOpenCollectionModal(editName=""){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengelola koleksi.");
  const names=libCollectionOrder().map(item=>item.name);
  let selectedName=editName&&Object.hasOwn(p.methods.collections||{},editName)?editName:"";
  modal("Koleksi pustaka",'<form id="lib-collection-form" class="stack lib-form">'
    +'<label>Koleksi yang diedit<select id="lib-collection-select" name="selected"><option value="">+ Koleksi baru</option>'
    +names.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join("")+'</select></label>'
    +'<div class="lib-form-grid">'
      +'<label>Nama koleksi<input name="name" maxlength="120" required></label>'
      +'<label>Induk<select name="parent"></select></label>'
      +'<label>Warna<select name="color">'+libColorOptions("","Tanpa warna")+'</select></label>'
      +'<label>Deskripsi<input name="description" maxlength="400"></label>'
    +'</div>'
    +'<fieldset class="lib-fieldset"><legend class="muted thin">Referensi dalam koleksi</legend>'
      +'<div id="lib-collection-papers" class="lib-modal-papers long"></div></fieldset>'
    +'<div class="actions"><button class="primary" type="submit">Simpan koleksi</button>'
    +'<button type="button" class="btn lib-danger" id="lib-collection-delete">Hapus koleksi</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-collection-form"),select=$("#lib-collection-select");
  const fill=()=>{
    const collections=p.methods.collections||{},meta=p.methods.library?.collectionMeta||{};
    select.value=selectedName;
    const current=selectedName?collections[selectedName]||[]:[];
    form.elements.name.value=selectedName||"";
    form.elements.description.value=selectedName?(meta[selectedName]?.description||""):"";
    form.elements.color.value=selectedName?(meta[selectedName]?.color||""):"";
    const excluded=new Set();
    if(selectedName){excluded.add(selectedName);for(const child of libCollectionDescendants(selectedName))excluded.add(child);}
    const currentParent=selectedName?(meta[selectedName]?.parent||""):"";
    form.elements.parent.innerHTML='<option value="">Tanpa induk</option>'+names.filter(name=>!excluded.has(name))
      .map(name=>'<option value="'+esc(name)+'"'+(name===currentParent?" selected":"")+'>'+esc(name)+'</option>').join("");
    const members=new Set(current);
    const papers=p.papers||[];
    $("#lib-collection-papers").innerHTML=papers.length?papers.map(paper=>'<label class="lib-checkrow"><input type="checkbox" name="paper" value="'+esc(paper.id)+'" '+(members.has(paper.id)?"checked":"")+'>'
      +'<span><strong>'+esc(paper.title||"Tanpa judul")+'</strong><small>'+esc([libNamesText(paper),paper.year].filter(Boolean).join(" · "))+'</small></span></label>').join("")
      :'<p class="muted thin" style="margin:4px">Belum ada referensi.</p>';
    $("#lib-collection-delete").disabled=!selectedName;
  };
  select.onchange=()=>{selectedName=select.value;fill();};
  fill();
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const name=form.elements.name.value.trim();
      if(!name||["__proto__","constructor","prototype"].includes(name))throw Error("Masukkan nama koleksi yang valid.");
      const collections=p.methods.collections||{};
      const duplicate=Object.keys(collections).some(key=>key!==selectedName&&key.toLowerCase()===name.toLowerCase());
      if(duplicate)throw Error("Nama koleksi sudah dipakai.");
      if(selectedName&&selectedName!==name&&Object.hasOwn(collections,name))throw Error("Nama koleksi sudah dipakai.");
      const parent=form.elements.parent.value;
      if(parent&&(parent===name||libCollectionDescendants(selectedName||name).has(parent)))throw Error("Induk koleksi tidak valid.");
      const ids=[...form.querySelectorAll('input[name="paper"]:checked')].map(input=>input.value);
      const backup=JSON.stringify({collections:p.methods.collections,library:p.methods.library,smart:p.methods.smartCollections,
        view:libState.view,filters:libState.filters});
      try{
        const next={...(p.methods.collections||{})};
        const journalEntry=p.methods.library&&typeof p.methods.library==="object"?{...p.methods.library}:{};
        const collectionMeta={...(journalEntry.collectionMeta||{})};
        if(selectedName&&selectedName!==name){
          for(const [key,meta] of Object.entries(collectionMeta)){
            if(key!==selectedName&&meta&&meta.parent===selectedName)collectionMeta[key]={...meta,parent:name};
          }
          delete next[selectedName];
          delete collectionMeta[selectedName];
          if(Array.isArray(p.methods.smartCollections)){
            p.methods.smartCollections=p.methods.smartCollections.map(item=>{
              if(!item||(item.collection!==selectedName&&item.filters?.collection!==selectedName))return item;
              return {...item,
                collection:item.collection===selectedName?name:item.collection,
                filters:item.filters?{...item.filters,...(item.filters.collection===selectedName?{collection:name}:{})}:item.filters};
            });
          }
          if(libState.view.kind==="collection"&&libState.view.value===selectedName)libState.view={kind:"collection",value:name};
          if(libState.filters.collection===selectedName)libState.filters={...libState.filters,collection:name};
        }
        next[name]=ids;
        collectionMeta[name]={color:libColor(form.elements.color.value)?form.elements.color.value:"",parent,description:form.elements.description.value.trim()};
        p.methods.collections=next;
        p.methods.library={...journalEntry,collectionMeta};
        await save();
      }catch(error){
        const data=JSON.parse(backup);
        if(data.collections===undefined)delete p.methods.collections;else p.methods.collections=data.collections;
        if(data.library===undefined)delete p.methods.library;else p.methods.library=data.library;
        if(data.smart===undefined)delete p.methods.smartCollections;else p.methods.smartCollections=data.smart;
        libState.view=data.view;libState.filters=data.filters;
        throw error;
      }
      dialog.close();
      libState.selected=libState.selected||null;
      renderProjectLibrary();
      notify(selectedName?"Koleksi diperbarui.":"Koleksi dibuat.");
    },event.submitter);
  };
  $("#lib-collection-delete").onclick=event=>run(async()=>{
    if(!selectedName)return;
    if(!confirm('Hapus koleksi "'+selectedName+'"? Referensi tidak ikut dihapus.'))return;
    const backup=JSON.stringify({collections:p.methods.collections,library:p.methods.library,smart:p.methods.smartCollections,
      view:libState.view,filters:libState.filters});
    try{
      const next={...(p.methods.collections||{})};
      delete next[selectedName];
      const journalEntry=p.methods.library&&typeof p.methods.library==="object"?{...p.methods.library}:{};
      const collectionMeta={...(journalEntry.collectionMeta||{})};
      for(const [key,meta] of Object.entries(collectionMeta)){
        if(key!==selectedName&&meta&&meta.parent===selectedName)collectionMeta[key]={...meta,parent:""};
      }
      delete collectionMeta[selectedName];
      p.methods.collections=next;
      p.methods.library={...journalEntry,collectionMeta};
      if(Array.isArray(p.methods.smartCollections)){
        p.methods.smartCollections=p.methods.smartCollections.map(item=>{
          if(!item||(item.collection!==selectedName&&item.filters?.collection!==selectedName))return item;
          return {...item,
            collection:item.collection===selectedName?"":item.collection,
            filters:item.filters?{...item.filters,...(item.filters.collection===selectedName?{collection:""}:{})}:item.filters};
        });
      }
      if(libState.view.kind==="collection"&&libState.view.value===selectedName)libState.view={kind:"all",value:""};
      if(libState.filters.collection===selectedName)libState.filters={...libState.filters,collection:""};
      await save();
    }catch(error){
      const data=JSON.parse(backup);
      if(data.collections===undefined)delete p.methods.collections;else p.methods.collections=data.collections;
      if(data.library===undefined)delete p.methods.library;else p.methods.library=data.library;
      if(data.smart===undefined)delete p.methods.smartCollections;else p.methods.smartCollections=data.smart;
      libState.view=data.view;libState.filters=data.filters;
      throw error;
    }
    dialog.close();
    renderProjectLibrary();
    notify("Koleksi dihapus. Referensi tetap ada di pustaka.");
  },event.currentTarget);
}
function libOpenTagManager(){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengelola tag.");
  const tags=[...libTagCounts().entries()].sort((a,b)=>libWordsCompare(a[0],b[0]));
  const tagColors=p.methods.library?.tagColors||{};
  modal("Kelola tag",'<div class="stack"><p class="muted thin" style="margin:0">Ganti nama tag akan memperbarui semua referensi dan anotasi. Menghapus tag tidak menghapus referensi.</p>'
    +(tags.length?'<div class="long">'+tags.map(([tag,count])=>'<form class="lib-tag-row" data-lib-tag-form="'+esc(tag)+'">'
      +'<input name="tag" value="'+esc(tag)+'" maxlength="60" aria-label="Nama tag">'
      +'<span class="lib-count">'+count+'</span>'
      +'<select name="color" aria-label="Warna tag '+esc(tag)+'">'+libColorOptions(tagColors[tag]||"","Tanpa warna")+'</select>'
      +'<button class="btn mini" type="submit">Simpan</button>'
      +'<button class="btn mini lib-danger" type="button" data-lib-tag-delete="'+esc(tag)+'">Hapus</button></form>').join("")+'</div>'
      :'<div class="lib-empty"><strong>Belum ada tag</strong><p>Tambahkan tag lewat metadata referensi atau anotasi.</p></div>')
    +'<div><button type="button" class="btn" data-a="close">Tutup</button></div></div>');
  $("#dialogbody").querySelectorAll("[data-lib-tag-form]").forEach(form=>{
    form.onsubmit=event=>{
      event.preventDefault();
      run(async()=>{
        const oldTag=form.dataset.libTagForm;
        const newTag=form.elements.tag.value.trim();
        if(!newTag||["__proto__","constructor","prototype"].includes(newTag))throw Error("Nama tag tidak valid.");
        const color=libColor(form.elements.color.value)?form.elements.color.value:"";
        const backup=JSON.stringify({papers:p.papers,library:p.methods.library,smart:p.methods.smartCollections,
          view:libState.view,filters:libState.filters});
        try{
          for(const paper of p.papers||[]){
            if(Array.isArray(paper.tags)&&paper.tags.includes(oldTag)){
              paper.tags=libParseTags([...paper.tags.filter(tag=>tag!==oldTag),...(newTag===oldTag?[]:[newTag])].join(", "));
            }
            for(const ann of libAnnotations(paper)){
              if(Array.isArray(ann.tags)&&ann.tags.includes(oldTag)){
                ann.tags=libParseTags([...ann.tags.filter(tag=>tag!==oldTag),...(newTag===oldTag?[]:[newTag])].join(", "));
              }
            }
          }
          const journalEntry=p.methods.library&&typeof p.methods.library==="object"?{...p.methods.library}:{};
          const tagMap={...(journalEntry.tagColors||{})};
          if(oldTag!==newTag)delete tagMap[oldTag];
          if(color)tagMap[newTag]=color;else delete tagMap[newTag];
          p.methods.library={...journalEntry,tagColors:tagMap};
          if(oldTag!==newTag){
            if(Array.isArray(p.methods.smartCollections)){
              p.methods.smartCollections=p.methods.smartCollections.map(item=>item.filters?.tag===oldTag?{...item,filters:{...item.filters,tag:newTag}}:item);
            }
            if(libState.view.kind==="tag"&&libState.view.value===oldTag)libState.view={kind:"tag",value:newTag};
            if(libState.filters.tag===oldTag)libState.filters={...libState.filters,tag:newTag};
          }
          await save();
        }catch(error){
          const data=JSON.parse(backup);
          p.papers=data.papers;
          if(data.library===undefined)delete p.methods.library;else p.methods.library=data.library;
          if(data.smart===undefined)delete p.methods.smartCollections;else p.methods.smartCollections=data.smart;
          libState.view=data.view;libState.filters=data.filters;
          throw error;
        }
        renderProjectLibrary();
        libOpenTagManager();
        notify(oldTag!==newTag?"Tag diganti nama.":"Tag diperbarui.");
      },event.submitter);
    };
  });
  $("#dialogbody").querySelectorAll("[data-lib-tag-delete]").forEach(button=>{
    button.onclick=()=>{
      const tag=button.dataset.libTagDelete;
      if(!confirm('Hapus tag "'+tag+'"? Referensi tidak ikut dihapus.'))return;
      run(async()=>{
        const backup=JSON.stringify({papers:p.papers,library:p.methods.library,smart:p.methods.smartCollections,
          view:libState.view,filters:libState.filters});
        try{
          for(const paper of p.papers||[]){
            if(Array.isArray(paper.tags))paper.tags=paper.tags.filter(value=>value!==tag);
            for(const ann of libAnnotations(paper)){
              if(Array.isArray(ann.tags))ann.tags=ann.tags.filter(value=>value!==tag);
            }
          }
          const journalEntry=p.methods.library&&typeof p.methods.library==="object"?{...p.methods.library}:{};
          const tagMap={...(journalEntry.tagColors||{})};
          delete tagMap[tag];
          p.methods.library={...journalEntry,tagColors:tagMap};
          if(Array.isArray(p.methods.smartCollections)){
            p.methods.smartCollections=p.methods.smartCollections.map(item=>item.filters?.tag===tag?{...item,filters:{...item.filters,tag:""}}:item);
          }
          if(libState.view.kind==="tag"&&libState.view.value===tag)libState.view={kind:"all",value:""};
          if(libState.filters.tag===tag)libState.filters={...libState.filters,tag:""};
          await save();
        }catch(error){
          const data=JSON.parse(backup);
          p.papers=data.papers;
          if(data.library===undefined)delete p.methods.library;else p.methods.library=data.library;
          if(data.smart===undefined)delete p.methods.smartCollections;else p.methods.smartCollections=data.smart;
          libState.view=data.view;libState.filters=data.filters;
          throw error;
        }
        renderProjectLibrary();
        libOpenTagManager();
        notify("Tag dihapus.");
      },button);
    };
  });
}
function libCheckedPaperIds(){
  return (p.papers||[]).filter(paper=>libState.checked.has(paper.id)).map(paper=>paper.id);
}
function libOpenBulkCollectionModal(){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengelola koleksi.");
  const ids=libCheckedPaperIds();
  if(!ids.length)return notify("Pilih referensi terlebih dahulu.");
  const names=Object.keys(p.methods.collections||{}).sort(libWordsCompare);
  if(!names.length){notify("Buat koleksi terlebih dahulu.");return libOpenCollectionModal();}
  modal("Masukkan ke koleksi",'<form id="lib-bulk-collection-form" class="stack lib-form">'
    +'<p class="muted thin" style="margin:0">'+ids.length+' referensi terpilih.</p>'
    +'<label>Koleksi<select name="collection">'+libOptions(names.map(name=>[name,name]),names[0])+'</select></label>'
    +'<label class="checkline"><input type="radio" name="mode" value="add" checked> Tambahkan ke koleksi</label>'
    +'<label class="checkline"><input type="radio" name="mode" value="remove"> Keluarkan dari koleksi</label>'
    +'<div class="actions"><button class="primary" type="submit">Terapkan</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-bulk-collection-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const name=form.elements.collection.value,mode=form.elements.mode.value;
      if(!Object.hasOwn(p.methods.collections||{},name))throw Error("Koleksi tidak ditemukan.");
      const previous=p.methods.collections[name]||[];
      const set=new Set(previous);
      if(mode==="add")ids.forEach(id=>set.add(id));else ids.forEach(id=>set.delete(id));
      p.methods.collections={...p.methods.collections,[name]:[...set]};
      try{await save();}catch(error){p.methods.collections={...p.methods.collections,[name]:previous};throw error;}
      dialog.close();
      renderProjectLibrary();
      notify(mode==="add"?ids.length+" referensi ditambahkan ke koleksi.":"Referensi dikeluarkan dari koleksi.");
    },event.submitter);
  };
}
function libOpenBulkTagModal(){
  if(!libWritable())return notify("Hanya pemilik proyek yang dapat mengelola tag.");
  const ids=libCheckedPaperIds();
  if(!ids.length)return notify("Pilih referensi terlebih dahulu.");
  modal("Tag untuk referensi terpilih",'<form id="lib-bulk-tag-form" class="stack lib-form">'
    +'<p class="muted thin" style="margin:0">'+ids.length+' referensi terpilih.</p>'
    +'<label>Tag (pisahkan dengan koma)<input name="tags" required placeholder="mis. prioritas, kualitas tinggi"></label>'
    +'<label class="checkline"><input type="radio" name="mode" value="add" checked> Tambahkan tag</label>'
    +'<label class="checkline"><input type="radio" name="mode" value="remove"> Keluarkan tag</label>'
    +'<div class="actions"><button class="primary" type="submit">Terapkan</button>'
    +'<button type="button" class="btn" data-a="close">Tutup</button></div></form>');
  const form=$("#lib-bulk-tag-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const tags=libParseTags(form.elements.tags.value),mode=form.elements.mode.value;
      if(!tags.length)throw Error("Masukkan setidaknya satu tag.");
      const backup=JSON.stringify(p.papers);
      const lower=new Set(tags.map(tag=>tag.toLowerCase()));
      try{
        for(const paper of p.papers||[]){
          if(!libState.checked.has(paper.id))continue;
          const current=Array.isArray(paper.tags)?paper.tags:[];
          paper.tags=mode==="add"?libParseTags([...current,...tags].join(", ")):current.filter(tag=>!lower.has(tag.toLowerCase()));
        }
        await save();
      }catch(error){p.papers=JSON.parse(backup);throw error;}
      dialog.close();
      renderProjectLibrary();
      notify(mode==="add"?"Tag ditambahkan ke referensi terpilih.":"Tag dikeluarkan dari referensi terpilih.");
    },event.submitter);
  };
}

function libCiteFetch(ids,mode,style,orderedIds){
  const request=payload({paper_ids:ids,style,mode,ordered_ids:orderedIds||ids});
  return json("/api/library/cite",request);
}
async function libOpenCiteModal(ids,options={}){
  const papers=[];const seen=new Set();
  for(const id of ids||[]){
    if(seen.has(id))continue;
    seen.add(id);
    const paper=libFindPaper(id);
    if(paper)papers.push(paper);
  }
  if(!papers.length)return notify("Pilih setidaknya satu referensi.");
  const paperIds=papers.map(paper=>paper.id);
  const meta=p.methods.library||{};
  const preferred=[libState.citeStyle,options.style,meta.preferredStyle,p.citation_style,"apa"].find(style=>LIB_STYLES.some(([key])=>key===style))||"apa";
  modal("Sitasi dan bibliografi",'<div class="stack lib-cite-modal">'
    +'<p class="lib-cite-summary">'+papers.length+' referensi · '+esc(papers.slice(0,3).map(paper=>paper.title||"Tanpa judul").join("; "))+(papers.length>3?"; dan "+(papers.length-3)+" lainnya":"")+'</p>'
    +'<label>Gaya sitasi<select id="lib-cite-style">'+libOptions(LIB_STYLES,preferred)+'</select></label>'
    +'<div class="lib-cite-grid">'
      +'<div><strong class="thin">Sitasi dalam teks</strong><pre id="lib-cite-intext" class="lib-cite-box" aria-live="polite">Memuat…</pre></div>'
      +'<div><strong class="thin">Daftar pustaka</strong><pre id="lib-cite-bib" class="lib-cite-box" aria-live="polite">Memuat…</pre></div>'
    +'</div>'
    +'<div class="lib-cite-tools">'
      +'<button type="button" class="btn" id="lib-copy-intext">Salin sitasi</button>'
      +'<button type="button" class="btn" id="lib-copy-bib">Salin daftar pustaka</button>'
      +'<button type="button" class="btn" id="lib-download-bib">Unduh daftar pustaka</button>'
      +(libWritable()?'<button type="button" class="btn" id="lib-cite-to-fp">Sitasi di Fullpaper</button>':"")
    +'</div>'
    +'<div class="lib-cite-tools"><label class="lib-check" for="lib-cite-format">Format ekspor'
      +'<select id="lib-cite-format" style="width:auto">'+libOptions([["bibtex","BibTeX"],["ris","RIS"],["csl","CSL-JSON"]],"bibtex")+'</select></label>'
      +'<button type="button" class="btn" id="lib-copy-format">Salin format</button>'
      +'<button type="button" class="btn" id="lib-download-format">Unduh format</button>'
    +'</div>'
    +'<p class="muted thin" style="margin:0">Sitasi di dalam naskah Fullpaper memakai tautan [@id]; gaya dipilih saat ekspor Word atau PDF.</p>'
    +'</div>');
  const styleSelect=$("#lib-cite-style"),inText=$("#lib-cite-intext"),bib=$("#lib-cite-bib");
  let token=0;
  const loadTexts=async()=>{
    const current=++token,style=styleSelect.value;
    libState.citeStyle=style;
    inText.textContent="Memuat…";bib.textContent="Memuat…";
    try{
      if(pending)await save();
      const [citation,references]=await Promise.all([libCiteFetch(paperIds,"citation",style,paperIds),libCiteFetch(paperIds,"bibliography",style,paperIds)]);
      if(current!==token||!inText.isConnected)return;
      inText.textContent=citation.text||"—";
      bib.textContent=references.text||"—";
    }catch(error){
      if(current!==token||!inText.isConnected)return;
      inText.textContent="Gagal memuat: "+error.message;
      bib.textContent="Gagal memuat: "+error.message;
    }
  };
  const loadFormat=async()=>{
    if(pending)await save();
    const format=$("#lib-cite-format").value;
    return libCiteFetch(paperIds,format,styleSelect.value,paperIds);
  };
  styleSelect.onchange=loadTexts;
  $("#lib-copy-intext").onclick=event=>run(async()=>{
    const value=inText.textContent;
    if(!value||value.startsWith("Memuat"))throw Error("Pratinjau sitasi belum siap.");
    await libCopyText(value,"Sitasi disalin ke clipboard.");
  },event.currentTarget);
  $("#lib-copy-bib").onclick=event=>run(async()=>{
    const value=bib.textContent;
    if(!value||value.startsWith("Memuat"))throw Error("Pratinjau daftar pustaka belum siap.");
    await libCopyText(value,"Daftar pustaka disalin ke clipboard.");
  },event.currentTarget);
  $("#lib-download-bib").onclick=event=>run(async()=>{
    let value=bib.textContent;
    if(!value||value.startsWith("Memuat")){
      if(pending)await save();
      value=(await libCiteFetch(paperIds,"bibliography",styleSelect.value,paperIds)).text;
    }
    reviewDownload("litreva-daftar-pustaka.txt",value,"text/plain;charset=utf-8");
    notify("Daftar pustaka diunduh.");
  },event.currentTarget);
  $("#lib-copy-format").onclick=event=>run(async()=>{
    const result=await loadFormat();
    await libCopyText(result.text,"Format "+$("#lib-cite-format").selectedOptions[0].textContent+" disalin.");
  },event.currentTarget);
  $("#lib-download-format").onclick=event=>run(async()=>{
    const result=await loadFormat(),format=$("#lib-cite-format").value;
    const suffix=format==="bibtex"?"bib":format==="ris"?"ris":"json";
    const type=format==="csl"?"application/json":"text/plain;charset=utf-8";
    reviewDownload("litreva-referensi."+suffix,result.text,type);
    notify("Berkas referensi diunduh.");
  },event.currentTarget);
  const toFullpaper=$("#lib-cite-to-fp");
  if(toFullpaper)toFullpaper.onclick=event=>run(async()=>{
    await libSendCitationToFullpaper(paperIds);
  },event.currentTarget);
  loadTexts();
}

/* ---------- Fullpaper integration ---------- */

async function libSendCitationToFullpaper(ids){
  if(!libWritable())throw Error("Hanya pemilik proyek yang dapat menulis di Fullpaper.");
  const valid=(ids||[]).filter(id=>libFindPaper(id));
  if(!valid.length)throw Error("Referensi tidak ditemukan.");
  if(pending)await save();
  if(dialog.open)dialog.close();
  showRoute("fullpaper");
  if(typeof fpState==="undefined"||!fpState)throw Error("Fullpaper belum siap.");
  if(!fpState.editable)throw Error("Fullpaper hanya dapat diubah oleh pemilik proyek.");
  if(typeof fpInsertAtActive!=="function")throw Error("Fitur sisip sitasi Fullpaper tidak tersedia.");
  fpInsertAtActive("["+valid.map(id=>"@"+id).join(";")+"]");
  if(typeof fpSaveNow==="function")await fpSaveNow(false);
  notify("Sitasi disisipkan ke Fullpaper.");
}
async function libSendQuoteToFullpaper(paperId,index){
  if(!libWritable())throw Error("Hanya pemilik proyek yang dapat menulis di Fullpaper.");
  const paper=libFindPaper(paperId);
  const annotation=paper?libAnnotations(paper)[Number(index)]:null;
  if(!paper||!annotation)throw Error("Anotasi tidak ditemukan.");
  if(pending)await save();
  if(dialog.open)dialog.close();
  showRoute("fullpaper");
  if(typeof fpState==="undefined"||!fpState)throw Error("Fullpaper belum siap.");
  if(!fpState.editable)throw Error("Fullpaper hanya dapat diubah oleh pemilik proyek.");
  if(typeof fpInsertLibraryQuote!=="function")throw Error("Fitur kutipan Fullpaper tidak tersedia.");
  if(!fpInsertLibraryQuote(paper.id,Number(index)))throw Error("Kutipan tidak dapat disisipkan ke Fullpaper.");
  if(typeof fpSaveNow==="function")await fpSaveNow(false);
  notify("Kutipan dari anotasi disisipkan ke Fullpaper.");
}

/* ---------- Action dispatch ---------- */

async function libAction(op,arg,el){
  if(!p)return;
  const id=el?.dataset.libId||arg;
  const paper=libFindPaper(id);
  const dataset=el?.dataset||{};
  switch(op){
    case "view":{
      libState.view={kind:dataset.libKind||"all",value:dataset.libValue||""};
      const visible=libVisiblePapers();
      if(libState.selected&&!visible.some(item=>item.id===libState.selected)){
        libState.selected=visible[0]?.id||null;
        libState.tab="info";
      }
      renderProjectLibrary();
      return;
    }
    case "tab":
      libState.tab=dataset.libValue||"info";
      libPaintInspector();
      return;
    case "sort-dir":
      libState.dir=libState.dir>0?-1:1;
      libPaintToolbar();
      libPaintList();
      return;
    case "toggle-advanced":
      libState.advanced=!libState.advanced;
      libPaintToolbar();
      return;
    case "clear-filters":
      libState.filters={...LIB_FILTER_DEFAULTS};
      libPaintToolbar();
      libPaintList();
      return;
    case "fav":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat mengubah favorit.");
      if(!paper)throw Error("Referensi tidak ditemukan.");
      await libPaperMutation(paper,()=>{paper.favorite=paper.favorite!==true;});
      renderProjectLibrary();
      return;
    }
    case "rate":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat memberi rating.");
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const value=Number(dataset.libValue)||0;
      const next=(Number(paper.rating)||0)===value?0:Math.max(1,Math.min(5,value));
      await libPaperMutation(paper,()=>{paper.rating=next;});
      renderProjectLibrary();
      notify(next?"Rating "+next+" dari 5 disimpan.":"Rating dihapus.");
      return;
    }
    case "open-pdf":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      if(typeof openLibraryPdf!=="function")throw Error("Pembaca PDF tidak tersedia.");
      await openLibraryPdf(paper);
      renderProjectLibrary();
      return;
    }
    case "cite":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      await libOpenCiteModal([paper.id]);
      return;
    }
    case "cite-all":
      await libOpenCiteModal((p.papers||[]).map(item=>item.id));
      return;
    case "cite-checked":{
      const ids=libVisiblePapers().filter(item=>libState.checked.has(item.id)).map(item=>item.id);
      const fallback=libCheckedPaperIds();
      await libOpenCiteModal(ids.length?ids:fallback);
      return;
    }
    case "cite-fullpaper":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      await libSendCitationToFullpaper([paper.id]);
      return;
    }
    case "new-paper":
      libNewPaperModal();
      return;
    case "manage-collections":
      libOpenCollectionModal(dataset.view?.startsWith("collection:")?dataset.view.slice(11):"");
      return;
    case "manage-tags":
      libOpenTagManager();
      return;
    case "save-search":
      libOpenSaveSearchModal();
      return;
    case "saved-load":
      libLoadSaved(dataset.libValue||"");
      return;
    case "saved-delete":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat menghapus pencarian tersimpan.");
      const name=dataset.libValue||"";
      if(!confirm('Hapus pencarian tersimpan "'+name+'"?'))return;
      const saved=Array.isArray(p.methods.smartCollections)?p.methods.smartCollections:[];
      p.methods.smartCollections=saved.filter(item=>item.name!==name);
      try{await save();}catch(error){p.methods.smartCollections=saved;throw error;}
      if(libState.view.kind==="saved"&&libState.view.value===name)libState.view={kind:"all",value:""};
      renderProjectLibrary();
      notify("Pencarian tersimpan dihapus.");
      return;
    }
    case "integrity-all":
      await libCheckIntegrity({},"Pemeriksaan integritas");
      return;
    case "integrity-paper":
      if(!paper)throw Error("Referensi tidak ditemukan.");
      await libCheckIntegrity({paper_id:paper.id,force:true},"Pemeriksaan integritas referensi");
      return;
    case "delete-paper":
      if(!paper)throw Error("Referensi tidak ditemukan.");
      await libDeletePapers([paper.id]);
      return;
    case "checked-clear":
      libState.checked.clear();
      libPaintList();
      return;
    case "checked-collections":
      libOpenBulkCollectionModal();
      return;
    case "checked-tags":
      libOpenBulkTagModal();
      return;
    case "checked-fav":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat mengubah favorit.");
      const ids=libCheckedPaperIds();
      if(!ids.length)return;
      const allFav=ids.every(checkId=>libFindPaper(checkId)?.favorite===true);
      const backup=JSON.stringify(p.papers);
      try{
        for(const checkId of ids){const item=libFindPaper(checkId);if(item)item.favorite=!allFav;}
        await save();
      }catch(error){p.papers=JSON.parse(backup);throw error;}
      renderProjectLibrary();
      notify(allFav?"Favorit dilepas dari referensi terpilih.":"Referensi terpilih ditandai favorit.");
      return;
    }
    case "checked-delete":
      await libDeletePapers(libCheckedPaperIds());
      return;
    case "notes-add":
      libOpenNoteModal(dataset.libId);
      return;
    case "note-edit":
      libOpenNoteModal(dataset.libId,dataset.libIndex);
      return;
    case "note-delete":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat menghapus catatan.");
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const index=Number(dataset.libIndex);
      const notes=libChildNotes(paper);
      if(!Number.isInteger(index)||!notes[index])throw Error("Catatan tidak ditemukan.");
      if(!confirm('Hapus catatan "'+(notes[index].title||"Catatan")+'"?'))return;
      await libPaperMutation(paper,()=>{
        paper.child_notes=notes.filter((_,position)=>position!==index);
      },"Catatan dihapus.");
      renderProjectLibrary();
      return;
    }
    case "annotation-add":
      libOpenAnnotationModal(dataset.libId);
      return;
    case "annotation-edit":
      libOpenAnnotationModal(dataset.libId,dataset.libIndex);
      return;
    case "annotation-delete":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat menghapus anotasi.");
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const index=Number(dataset.libIndex);
      const annotations=libAnnotations(paper);
      if(!Number.isInteger(index)||!annotations[index])throw Error("Anotasi tidak ditemukan.");
      if(!confirm("Hapus anotasi halaman "+(annotations[index].page||1)+"?"))return;
      await libPaperMutation(paper,()=>{
        paper.annotations=annotations.filter((_,position)=>position!==index);
      },"Anotasi dihapus.");
      renderProjectLibrary();
      return;
    }
    case "annotation-copy":{
      const annotation=paper?libAnnotations(paper)[Number(dataset.libIndex)]:null;
      if(!annotation)throw Error("Anotasi tidak ditemukan.");
      await libCopyText(annotation.quote||"","Kutipan anotasi disalin.");
      return;
    }
    case "annotation-fullpaper":
      await libSendQuoteToFullpaper(dataset.libId,Number(dataset.libIndex));
      return;
    case "export-annotations":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      reviewDownload("litreva-anotasi.json",JSON.stringify({title:paper.title,doi:paper.doi,annotations:libAnnotations(paper)},null,2),"application/json");
      notify("Anotasi diunduh.");
      return;
    }
    case "related-add":
      libOpenRelatedModal(dataset.libId);
      return;
    case "related-remove":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat mengubah relasi.");
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const other=libFindPaper(dataset.libOther);
      if(!other)return;
      await libPaperMutation(paper,()=>{
        paper.related_ids=(paper.related_ids||[]).filter(otherId=>otherId!==other.id);
        other.related_ids=(other.related_ids||[]).filter(otherId=>otherId!==paper.id);
      },"Relasi dilepas.");
      renderProjectLibrary();
      return;
    }
    case "citation-fetch":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const hasIdentifier=!!paper.doi||/semanticscholar\.org\/paper\//i.test(String(paper.url||paper.article_url||""))
        ||/^[0-9a-f]{40}$/i.test(String(paper.semantic_id||paper.s2_id||""));
      if(!hasIdentifier)throw Error("Referensi belum memiliki DOI atau tautan Semantic Scholar. Lengkapi metadata terlebih dahulu.");
      if(pending)await save();
      const result=await json("/api/citation-statements",payload({paper_id:paper.id}));
      result.statements=Array.isArray(result.statements)?result.statements:[];
      result.summary=libCitationSummary(result.statements);
      await libStoreCitation(paper,result);
      libState.citationFilter="all";
      libState.tab="citations";
      libPaintInspector();
      notify(result.status==="no_contexts"?(result.note||"Tidak ada cuplikan sitasi yang tersedia."):"Pernyataan sitasi diambil: "+result.statements.length+" konteks.");
      return;
    }
    case "citation-ai":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      if(typeof catalog==="undefined"||!catalog?.ai)throw Error("Penyedia AI belum aktif. Atur di Home terlebih dahulu.");
      const data=libCitationData(paper);
      if(!data?.statements?.length)throw Error("Ambil pernyataan sitasi terlebih dahulu.");
      modal("Klasifikasi sitasi dengan AI",'<div class="stack">'
        +'<p>Kirim '+data.statements.length+' cuplikan sitasi ke '+esc(catalog.provider||"penyedia AI")+' untuk klasifikasi stance: mendukung, bertentangan, atau menyebut. Hasil tetap draft yang perlu ditinjau terhadap konteks sumber.</p>'
        +'<label class="checkline"><input type="checkbox" id="lib-cite-ai-consent"> Izinkan pengiriman cuplikan sitasi ke penyedia AI</label>'
        +btn("Jalankan klasifikasi AI","citation-ai-run:"+paper.id,"primary")+'</div>');
      return;
    }
    case "citation-override":{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat mengubah stance sitasi.");
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const data=libCitationData(paper);
      const index=Number(dataset.libIndex);
      if(!data?.statements?.[index])throw Error("Pernyataan sitasi tidak ditemukan.");
      const select=document.querySelector('[data-lib-cite-select="'+index+'"]');
      const value=select?.value||"";
      if(value&&!Object.hasOwn(LIB_CITATION_STANCES,value))throw Error("Stance sitasi tidak valid.");
      const next=JSON.parse(JSON.stringify(data));
      if(value)next.statements[index].override=value;else delete next.statements[index].override;
      next.summary=libCitationSummary(next.statements);
      await libStoreCitation(paper,next);
      libState.tab="citations";
      libPaintInspector();
      notify(value?"Stance tinjauan reviewer disimpan.":"Stance kembali ke draft otomatis.");
      return;
    }
    case "citation-export":{
      if(!paper)throw Error("Referensi tidak ditemukan.");
      const data=libCitationData(paper);
      if(!data)throw Error("Belum ada data sitasi untuk referensi ini.");
      reviewDownload("litreva-sitasi-"+paper.id+".json",
        JSON.stringify({...data,summary:libCitationSummary(data.statements||[]),exported_at:new Date().toISOString()},null,2),"application/json");
      notify("Data sitasi diunduh.");
      return;
    }
    default:
      throw Error("Aksi pustaka tidak dikenal.");
  }
}
function libLoadSaved(name){
  const item=(Array.isArray(p.methods.smartCollections)?p.methods.smartCollections:[]).find(entry=>entry.name===name);
  if(!item)return notify("Pencarian tersimpan tidak ditemukan.");
  libState.view={kind:"saved",value:name};
  libState.query=String(item.query||"");
  libState.scope=["metadata","notes","full"].includes(item.scope)?item.scope:"metadata";
  const filters={...LIB_FILTER_DEFAULTS,...(item.filters||{})};
  if(item.collection&&!filters.collection)filters.collection=item.collection;
  libState.filters=filters;
  if(LIB_SORTS.some(([key])=>key===item.sort))libState.sort=item.sort;
  if(item.dir===-1||item.dir===1)libState.dir=item.dir;
  const visible=libVisiblePapers();
  if(libState.selected&&!visible.some(entry=>entry.id===libState.selected)){
    libState.selected=visible[0]?.id||null;libState.tab="info";
  }
  renderProjectLibrary();
}

document.addEventListener("click",event=>{
  if(typeof p==="undefined"||!p)return;
  const open=event.target.closest?.("[data-lib-open]");
  if(open&&view==="library"){
    event.preventDefault();
    const id=open.dataset.libOpen;
    if(!libFindPaper(id))return;
    libState.selected=id;
    libState.tab="info";
    libPaintList();
    libPaintInspector();
    return;
  }
  const el=event.target.closest?.("[data-lib-action]");
  if(!el||el.disabled)return;
  const op=el.dataset.libAction;
  if(!op)return;
  event.preventDefault();
  run(()=>libAction(op,el.dataset.libId||"",el),null);
});
document.addEventListener("change",event=>{
  if(typeof p==="undefined"||!p)return;
  if(event.target.id==="lib-check-all"){
    const visible=libVisiblePapers();
    if(event.target.checked)visible.forEach(paper=>libState.checked.add(paper.id));
    else visible.forEach(paper=>libState.checked.delete(paper.id));
    libPaintList();
    return;
  }
  const box=event.target.closest?.("[data-lib-check]");
  if(box){
    const id=box.dataset.libCheck;
    if(box.checked)libState.checked.add(id);else libState.checked.delete(id);
    const row=box.closest(".lib-item");
    if(row)row.classList.toggle("is-checked",box.checked);
    libRenderListChrome(libVisiblePapers());
    return;
  }
  const bulk=event.target.closest?.("[data-lib-bulk-status]");
  if(bulk){
    const value=bulk.value;
    if(!value){return;}
    const ids=libCheckedPaperIds();
    if(!ids.length)return;
    run(async()=>{
      if(!libWritable())throw Error("Hanya pemilik proyek yang dapat mengubah status baca.");
      const backup=JSON.stringify(p.papers);
      try{
        for(const id of ids){const paper=libFindPaper(id);if(paper)paper.reading_status=value;}
        await save();
      }catch(error){p.papers=JSON.parse(backup);throw error;}
      renderProjectLibrary();
      notify("Status baca "+ids.length+" referensi diperbarui.");
    },null);
    return;
  }
});
