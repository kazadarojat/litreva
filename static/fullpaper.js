"use strict";
/* Fullpaper: Google Docs-style editor with a WordCraft-style command registry over the canonical draft. */
let fpState=null;
let fpAutosaveTimer=null;
let fpCheckTimer=null;
let fpChromeObserver=null;
let fpResizeBound=false;
let fpSelectionFrame=null;

const FP_VIEW_KEY="litrevaFullpaperView";
const FP_VIEW_DEFAULTS={nav:"outline",zoom:100,side:true,navOpen:true,focus:false,zen:false,spacing:"1.8"};
const FP_ZOOMS=[80,90,100,110,125,150];
const FP_SPACINGS=["1.0","1.15","1.5","1.8","2.0","2.5"];
const FP_ICON_PATHS={
  save:"M5 4h11l3 3v13H5z M8 4v6h8V4 M8 20v-6h8v6",
  export:"M12 3v12 M7 8l5-5 5 5 M5 15v5h14v-5",
  print:"M7 9V4h10v5 M7 18H4v-7h16v7h-3 M8 14h8v6H8z",
  undo:"M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3",
  redo:"M15 14l5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3",
  search:"M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  command:"M9 6h6a3 3 0 1 1 3 3v6a3 3 0 1 1-3 3H9a3 3 0 1 1-3-3V9a3 3 0 1 1 3-3z M9 9v6h6V9z",
  panel:"M4 5h16v14H4z M8 5v14",
  focus:"M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5",
  cite:"M6 7h5v5H6z M13 7h5v5h-5z M8 12v2a3 3 0 0 1-3 3 M15 12v2a3 3 0 0 1-3 3",
  library:"M4 4v16m4-16v16m4-16v16m3-15 5 14",
  quote:"M9 7H5v5h4v1a3 3 0 0 1-3 3 M19 7h-4v5h4v1a3 3 0 0 1-3 3",
  sparkles:"M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
  listBullet:"M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01",
  listNumber:"M9 6h11 M9 12h11 M9 18h11 M4 5h1v5 M4 12h2l-2 3h2 M4 18h2v3H4",
  alignLeft:"M4 6h16 M4 10h10 M4 14h16 M4 18h10",
  alignCenter:"M4 6h16 M7 10h10 M4 14h16 M7 18h10",
  alignRight:"M4 6h16 M10 10h10 M4 14h16 M10 18h10",
  alignJustify:"M4 6h16 M4 10h16 M4 14h16 M4 18h16",
  indent:"M4 6h16 M10 12h10 M4 18h16 M7 9l3 3-3 3",
  outdent:"M4 6h16 M10 12h10 M4 18h16 M10 9l-3 3 3 3"
};
const FP_KEY_BY_NAME=(()=>{
  const map=new Map();
  for(const [key,idLabel,enLabel,names] of (typeof manuscriptParts!=="undefined"?manuscriptParts:[])){
    map.set(idLabel.toLowerCase(),key);map.set(enLabel.toLowerCase(),key);
    for(const name of names)map.set(name.toLowerCase(),key);
  }
  return map;
})();
const FP_SECTION_OPTIONS=[["abstract","Abstrak","Abstract"],["introduction","Pendahuluan","Introduction"],
  ["methods","Metode","Methods"],["results","Hasil","Results"],["discussion","Pembahasan","Discussion"],["conclusion","Kesimpulan","Conclusion"]];
const FP_TONES=[["","Tanpa preferensi gaya"],["akademik","Akademik formal"],["ringkas","Ringkas"],
  ["mengalir","Mengalir alami"],["sederhana","Sederhana dan mudah dipahami"],["formal","Formal profesional"]];
const FP_ISSUE_LABELS={error:"Perlu diperbaiki",warning:"Perlu ditinjau",info:"Informasi"};
const FP_ACTION_LABELS={"go:library":"Buka Pustaka","go:quality":"Buka Mutu","go:meta":"Buka Meta-analisis","go:draft":"Buka Manuskrip"};

const FP_COMMANDS=[
  {id:"file.save",label:"Simpan",shortcut:"Ctrl+S",group:"file",icon:"save",editable:true,run:()=>fpCmdSave()},
  {id:"file.exportDocx",label:"Ekspor Word",group:"file",icon:"export",run:()=>fpCmdExport("docx")},
  {id:"file.exportPdf",label:"Ekspor PDF",group:"file",icon:"export",run:()=>fpCmdExport("pdf")},
  {id:"file.exportOther",label:"Ekspor lain…",group:"file",run:()=>fpCmdOtherExports()},
  {id:"file.print",label:"Cetak",shortcut:"Ctrl+P",group:"file",icon:"print",run:()=>fpPrint()},
  {id:"file.import",label:"Impor naskah…",group:"file",editable:true,run:()=>fpCmdImport()},
  {id:"file.manuscript",label:"Manuskrip klasik",group:"file",run:()=>fpCmdManuscript()},
  {id:"edit.undo",label:"Urungkan",shortcut:"Ctrl+Z",group:"edit",icon:"undo",editable:true,run:()=>fpUndo()},
  {id:"edit.redo",label:"Ulangi",shortcut:"Ctrl+Y",group:"edit",icon:"redo",editable:true,run:()=>fpRedo()},
  {id:"edit.find",label:"Cari dan ganti",shortcut:"Ctrl+F",group:"edit",icon:"search",run:()=>fpOpenFind()},
  {id:"edit.commands",label:"Cari perintah…",shortcut:"Ctrl+Shift+P",group:"edit",icon:"command",run:()=>fpOpenPalette()},
  {id:"view.zoomIn",label:"Perbesar tampilan",shortcut:"Ctrl+=",group:"view",run:()=>fpZoomStep(1)},
  {id:"view.zoomOut",label:"Perkecil tampilan",shortcut:"Ctrl+-",group:"view",run:()=>fpZoomStep(-1)},
  {id:"view.zoomReset",label:"Zoom 100%",shortcut:"Ctrl+0",group:"view",run:()=>fpSetZoom(100)},
  {id:"view.nav",label:"Tab dokumen",group:"view",icon:"panel",run:()=>fpToggleNav()},
  {id:"view.sidebar",label:"Panel samping",group:"view",icon:"panel",run:()=>fpToggleSidebar()},
  {id:"view.focus",label:"Mode fokus",group:"view",icon:"focus",run:()=>fpToggleFocus()},
  {id:"view.zen",label:"Layar penuh",shortcut:"Esc",group:"view",icon:"focus",run:()=>fpToggleZen()},
  {id:"insert.section",label:"Judul bagian…",group:"insert",editable:true,run:()=>fpAddHeading()},
  {id:"insert.paragraph",label:"Paragraf baru",group:"insert",editable:true,run:()=>fpAddParagraph()},
  {id:"insert.citation",label:"Sitasi dari pustaka…",shortcut:"Ctrl+Shift+C",group:"insert",icon:"cite",editable:true,run:()=>fpCiteDialog()},
  {id:"insert.quote",label:"Kutipan dari anotasi pustaka…",group:"insert",icon:"quote",editable:true,run:()=>fpQuoteDialog()},
  {id:"insert.bibliography",label:"Pratinjau daftar pustaka…",group:"insert",icon:"library",editable:false,run:()=>fpBibliographyDialog()},
  {id:"format.bold",label:"Tebal",shortcut:"Ctrl+B",group:"format",glyph:"B",glyphClass:"fp-glyph-b",editable:true,run:()=>fpApplyInline("format.bold")},
  {id:"format.italic",label:"Miring",shortcut:"Ctrl+I",group:"format",glyph:"I",glyphClass:"fp-glyph-i",editable:true,run:()=>fpApplyInline("format.italic")},
  {id:"format.underline",label:"Garis bawah",shortcut:"Ctrl+U",group:"format",glyph:"U",glyphClass:"fp-glyph-u",editable:true,run:()=>fpApplyInline("format.underline")},
  {id:"format.strike",label:"Coret",shortcut:"Ctrl+Shift+X",group:"format",glyph:"S",glyphClass:"fp-glyph-s",editable:true,run:()=>fpApplyInline("format.strike")},
  {id:"format.superscript",label:"Superskrip",shortcut:"Ctrl+Shift+=",group:"format",glyph:"x²",glyphClass:"fp-glyph-script",editable:true,run:()=>fpApplyInline("format.superscript")},
  {id:"format.subscript",label:"Subskrip",shortcut:"Ctrl+Shift+-",group:"format",glyph:"x₂",glyphClass:"fp-glyph-script",editable:true,run:()=>fpApplyInline("format.subscript")},
  {id:"format.highlight",label:"Stabilo",shortcut:"Ctrl+Shift+H",group:"format",glyph:"H",glyphClass:"fp-glyph-hl",editable:true,run:()=>fpApplyInline("format.highlight")},
  {id:"format.alignLeft",label:"Rata kiri",group:"format",icon:"alignLeft",editable:true,run:()=>fpApplyAlign("left")},
  {id:"format.alignCenter",label:"Rata tengah",group:"format",icon:"alignCenter",editable:true,run:()=>fpApplyAlign("center")},
  {id:"format.alignRight",label:"Rata kanan",group:"format",icon:"alignRight",editable:true,run:()=>fpApplyAlign("right")},
  {id:"format.alignJustify",label:"Rata kiri-kanan",group:"format",icon:"alignJustify",editable:true,run:()=>fpApplyAlign("justify")},
  {id:"format.heading",label:"Jadikan judul bagian",group:"format",editable:true,run:()=>fpSetBlockType("h")},
  {id:"format.paragraph",label:"Teks biasa",group:"format",editable:true,run:()=>fpSetBlockType("p")},
  {id:"format.bullet",label:"Daftar poin",group:"format",icon:"listBullet",editable:true,run:()=>fpSetBlockType("li")},
  {id:"format.numbered",label:"Daftar bernomor",group:"format",icon:"listNumber",editable:true,run:()=>fpSetBlockType("ol")},
  {id:"format.indent",label:"Tambah indentasi",group:"format",icon:"indent",editable:true,run:()=>fpIndentStep(1)},
  {id:"format.outdent",label:"Kurangi indentasi",group:"format",icon:"outdent",editable:true,run:()=>fpIndentStep(-1)},
  {id:"format.quote",label:"Kutipan blok",group:"format",icon:"quote",editable:true,run:()=>fpSetBlockType("quote")},
  {id:"format.clear",label:"Hapus format",group:"format",glyph:"Tx",editable:true,run:()=>fpClearInlineFormat()},
  {id:"ai.section",label:"Tulis bagian dengan AI",group:"ai",icon:"sparkles",editable:true,ai:true,run:()=>fpAiSection()},
  {id:"ai.continue",label:"Lanjutkan paragraf dengan AI",group:"ai",editable:true,ai:true,run:()=>fpAiContinue()},
  {id:"ai.polish",label:"Sunting blok dengan AI",group:"ai",editable:true,ai:true,run:()=>fpAiEdit("polish")},
  {id:"ai.paraphrase",label:"Parafrase dengan AI",group:"ai",editable:true,ai:true,run:()=>fpAiEdit("paraphrase")},
  {id:"ai.summarize",label:"Ringkas dengan AI",group:"ai",editable:true,ai:true,run:()=>fpAiEdit("summarize")},
  {id:"ai.translate",label:"Terjemahkan dengan AI",group:"ai",editable:true,ai:true,run:()=>fpAiEdit("translate")},
  {id:"ai.verify",label:"Periksa klaim dengan AI",group:"ai",editable:true,ai:true,run:()=>fpVerifyClaims()},
  {id:"tools.versions",label:"Riwayat revisi",group:"tools",run:()=>fpCmdVersions()},
  {id:"tools.consistency",label:"Periksa konsistensi data",group:"tools",run:()=>fpCmdConsistency()}
];
const FP_COMMAND_BY_ID=new Map(FP_COMMANDS.map(command=>[command.id,command]));
const FP_MENUS=[
  {id:"file",label:"File",items:["file.save",null,"file.exportDocx","file.exportPdf","file.exportOther",null,"file.print",null,"file.import","file.manuscript"]},
  {id:"edit",label:"Edit",items:["edit.undo","edit.redo",null,"edit.find","edit.commands"]},
  {id:"view",label:"Tampilan",items:["view.zoomIn","view.zoomOut","view.zoomReset",null,"view.nav","view.sidebar","view.focus","view.zen"]},
  {id:"insert",label:"Sisipkan",items:["insert.section","insert.paragraph","insert.citation","insert.quote","insert.bibliography",null,"format.bullet","format.numbered","format.quote"]},
  {id:"format",label:"Format",items:["format.bold","format.italic","format.underline","format.strike","format.superscript","format.subscript","format.highlight",null,"format.alignLeft","format.alignCenter","format.alignRight","format.alignJustify",null,"format.heading","format.paragraph","format.bullet","format.numbered","format.indent","format.outdent","format.quote",null,"format.clear"]},
  {id:"ai",label:"AI",items:["ai.section","ai.continue","ai.polish","ai.paraphrase","ai.summarize","ai.translate",null,"ai.verify"]},
  {id:"tools",label:"Alat",items:["tools.consistency","tools.versions","file.exportOther","file.manuscript"]}
];

function fpEnglish(){
  return ["en","en-us","en-gb","english","inggris","bahasa inggris"].includes(String(p.language||"").trim().toLowerCase());
}
function fpHeadingKey(text){
  return String(text||"").replace(/^#+\s*/,"").trim().replace(/:$/,"").trim().toLowerCase();
}
function fpOutlineHeadings(){
  const raw=p.outline;
  const lines=Array.isArray(raw)?raw:String(raw||"").split("\n");
  const result=[];
  for(const line of lines){
    const title=String(line||"").replace(/^#+\s*/,"").trim().replace(/:$/,"").trim();
    if(title&&!result.some(item=>item.toLowerCase()===title.toLowerCase()))result.push(title);
  }
  return result;
}
function fpView(){
  try{
    const saved=JSON.parse(localStorage.getItem(FP_VIEW_KEY)||"{}");
    return {...FP_VIEW_DEFAULTS,...(saved&&typeof saved==="object"?saved:{})};
  }catch(error){return {...FP_VIEW_DEFAULTS};}
}
function fpSaveView(){
  if(!fpState)return;
  try{localStorage.setItem(FP_VIEW_KEY,JSON.stringify(fpState.view));}catch(error){}
}
function fpIsTextBlock(block){return !!block&&block.type!=="h";}
function fpInlineHtml(text){
  const render=raw=>{
    let out="",position=0;
    const pattern=/\*\*\*([^*\n]+?)\*\*\*|\*\*([^*\n]+?)\*\*|<u>([\s\S]*?)<\/u>|<s>([\s\S]*?)<\/s>|<sup>([\s\S]*?)<\/sup>|<sub>([\s\S]*?)<\/sub>|<mark>([\s\S]*?)<\/mark>|\*([^*\n]+?)\*/gi;
    let match;
    while((match=pattern.exec(raw))){
      out+=esc(raw.slice(position,match.index));
      if(match[1]!==undefined)out+="<strong><em>"+render(match[1])+"</em></strong>";
      else if(match[2]!==undefined)out+="<strong>"+render(match[2])+"</strong>";
      else if(match[3]!==undefined)out+="<u>"+render(match[3])+"</u>";
      else if(match[4]!==undefined)out+="<s>"+render(match[4])+"</s>";
      else if(match[5]!==undefined)out+="<sup>"+render(match[5])+"</sup>";
      else if(match[6]!==undefined)out+="<sub>"+render(match[6])+"</sub>";
      else if(match[7]!==undefined)out+="<mark>"+render(match[7])+"</mark>";
      else out+="<em>"+render(match[8])+"</em>";
      position=match.index+match[0].length;
    }
    return out+esc(raw.slice(position));
  };
  return render(String(text||""));
}
function fpPlainInline(text){
  let value=String(text||"");
  for(let i=0;i<4;i++){
    value=value.replace(/\*\*\*([^*]+?)\*\*\*/g,"$1").replace(/\*\*([^*]+?)\*\*/g,"$1")
      .replace(/<\/?(?:u|s|sup|sub|mark)>/gi,"").replace(/<\/?(?:p|div)(?:\s[^>]*)?>/gi,"")
      .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g,"$1$2");
  }
  return value.replace(/^\s*>\s?/gm,"");
}
function fpAlignedLine(raw){
  const match=/^<(p|div)\b[^>]*\bstyle\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/\1>$/i.exec(String(raw||"").trim());
  if(!match)return null;
  const align=/text-align\s*:\s*(left|center|right|justify)/i.exec(match[2]);
  return align?{align:align[1].toLowerCase(),text:match[3]}:null;
}
function fpDomMarkup(element){
  const walk=node=>{
    if(node.nodeType===3)return node.nodeValue||"";
    if(node.nodeType!==1)return "";
    const tag=node.tagName.toLowerCase();
    if(tag==="br")return "\n";
    const inner=[...node.childNodes].map(walk).join("");
    if(tag==="div"||tag==="p"||tag==="li")return "\n"+inner;
    if(!inner.trim())return inner;
    let bold=tag==="strong"||tag==="b",italic=tag==="em"||tag==="i";
    let underline=tag==="u",strike=tag==="s"||tag==="strike"||tag==="del";
    let sup=tag==="sup",sub=tag==="sub",mark=tag==="mark";
    const style=(node.getAttribute("style")||"").toLowerCase();
    if(style){
      if(/font-weight\s*:\s*(bold|[6-9]00)/.test(style)&&!/font-weight\s*:\s*(normal|[1-5]00)/.test(style))bold=true;
      if(/font-style\s*:\s*italic/.test(style))italic=true;
      if(/text-decoration[^;]*underline/.test(style)&&!/text-decoration[^;]*none/.test(style))underline=true;
      if(/text-decoration[^;]*line-through/.test(style))strike=true;
      if(/vertical-align\s*:\s*super/.test(style))sup=true;
      if(/vertical-align\s*:\s*sub/.test(style))sub=true;
      const background=/background(?:-color)?\s*:\s*([^;]+)/.exec(style);
      if(background&&!/transparent|none|rgba\([^)]*,\s*0(?:\.0+)?\s*\)/.test(background[1]))mark=true;
    }
    let out=inner;
    if(bold)out="**"+out+"**";
    if(italic)out="*"+out+"*";
    if(underline)out="<u>"+out+"</u>";
    if(strike)out="<s>"+out+"</s>";
    if(sup)out="<sup>"+out+"</sup>";
    if(sub)out="<sub>"+out+"</sub>";
    if(mark)out="<mark>"+out+"</mark>";
    return out;
  };
  return [...element.childNodes].map(walk).join("").replace(/\u00a0/g," ").replace(/\r\n?/g,"\n");
}
function fpIndentLevel(raw){
  const match=/^[ \t]*/.exec(String(raw||""));
  if(!match)return 0;
  let spaces=0;
  for(const ch of match[0])spaces+=ch==="\t"?2:1;
  return Math.min(2,Math.floor(spaces/2));
}
function fpParseBlocks(draft,title=""){
  const outline=new Set(fpOutlineHeadings().map(fpHeadingKey));
  const lines=String(draft||"").replace(/\r\n?/g,"\n").split("\n");
  const blocks=[];let paragraph=[];
  const flush=()=>{if(paragraph.length){blocks.push({type:"p",text:paragraph.join("\n")});paragraph=[];}};
  for(const raw of lines){
    const stripped=raw.trim();
    if(!stripped){flush();continue;}
    const aligned=fpAlignedLine(stripped);
    if(aligned){flush();blocks.push({type:"p",text:aligned.text,align:aligned.align});continue;}
    if(stripped.startsWith(">")){
      flush();
      const content=stripped.replace(/^>\s?/,"").trim();
      if(blocks.length&&blocks[blocks.length-1].type==="quote")blocks[blocks.length-1].text+="\n"+content;
      else blocks.push({type:"quote",text:content});
      continue;
    }
    const bullet=/^[-*•]\s+(.*\S)\s*$/.exec(stripped);
    const ordered=/^\d+[.)]\s+(.*\S)\s*$/.exec(stripped);
    if(bullet||ordered){
      flush();
      const block={type:bullet?"li":"ol",text:(bullet||ordered)[1].trim()};
      const indent=fpIndentLevel(raw);
      if(indent)block.indent=indent;
      blocks.push(block);
      continue;
    }
    const marked=/^#{1,6}\s+(.*\S)\s*$/.exec(stripped);
    const key=fpHeadingKey(stripped);
    if(marked||FP_KEY_BY_NAME.has(key)||outline.has(key)){
      flush();
      blocks.push({type:"h",text:marked?marked[1].trim():stripped.replace(/:$/,"").trim()});
    }else{
      paragraph.push(raw.replace(/\s+$/,""));
    }
  }
  flush();
  return blocks.length?blocks:[{type:"p",text:""}];
}
function fpBodyBlocks(text){
  const lines=String(text||"").replace(/\r\n?/g,"\n").split("\n");
  const blocks=[];let paragraph=[];
  const flush=()=>{if(paragraph.length){blocks.push({type:"p",text:paragraph.join("\n").trim()});paragraph=[];}};
  for(const raw of lines){
    const stripped=raw.trim();
    if(!stripped){flush();continue;}
    const aligned=fpAlignedLine(stripped);
    if(aligned){flush();blocks.push({type:"p",text:aligned.text,align:aligned.align});continue;}
    if(stripped.startsWith(">")){
      flush();
      const content=stripped.replace(/^>\s?/,"").trim();
      if(blocks.length&&blocks[blocks.length-1].type==="quote")blocks[blocks.length-1].text+="\n"+content;
      else blocks.push({type:"quote",text:content});
      continue;
    }
    const bullet=/^[-*•]\s+(.*\S)\s*$/.exec(stripped);
    const ordered=/^\d+[.)]\s+(.*\S)\s*$/.exec(stripped);
    const heading=/^#{1,6}\s+(.*\S)\s*$/.exec(stripped);
    if(heading){flush();blocks.push({type:"h",text:heading[1].trim()});}
    else if(bullet||ordered){
      flush();
      const block={type:bullet?"li":"ol",text:(bullet||ordered)[1].trim()};
      const indent=fpIndentLevel(raw);
      if(indent)block.indent=indent;
      blocks.push(block);
    }
    else paragraph.push(raw.replace(/\s+$/,""));
  }
  flush();
  return blocks.length?blocks:[{type:"p",text:""}];
}
function fpSerializeBlocks(blocks){
  return blocks.map(block=>{
    if(block.type==="h")return "# "+block.text.replace(/\s+/g," ").trim();
    if(block.type==="quote")return block.text.split("\n").map(line=>"> "+line.trim()).join("\n");
    if(block.type==="li"||block.type==="ol"){
      const level=Math.min(2,Number(block.indent)||0);
      return "  ".repeat(level)+(block.type==="li"?"- ":"1. ")+block.text.replace(/\n+/g," ").trim();
    }
    const text=block.text.replace(/\s+$/,"");
    if(block.align&&block.align!=="left")return '<p style="text-align:'+block.align+'">'+text+"</p>";
    return text;
  }).filter(text=>text.trim()&&text.trim()!=="#"&&!/^(?:[-*]|1\.)\s*$/.test(text.trim())
    &&!/^>\s*$/.test(text.trim())).join("\n\n");
}
function fpWordCount(text){
  const plain=fpPlainInline(String(text||"")).replace(/^\s*(?:[-*•>]|\d+[.)])\s+/gm," ");
  return plain.trim().split(/\s+/u).filter(Boolean).length;
}
function fpEditable(){
  return !teamState.enabled||p.access_role==="owner";
}
function fpSectionForTitle(title){
  const key=fpHeadingKey(title);
  const mapped=FP_KEY_BY_NAME.get(key)||key;
  return (typeof manuscriptParts!=="undefined"?manuscriptParts:[]).find(part=>part[0]===mapped)
    ||(typeof manuscriptParts!=="undefined"?manuscriptParts:[]).find(part=>part[3].includes(key));
}
function fpSectionForKey(key){
  const list=typeof manuscriptParts!=="undefined"?manuscriptParts:[];
  return list.find(part=>part[0]===key)||list.find(part=>part[3].includes(String(key).toLowerCase()));
}
function fpSectionRange(key){
  const blocks=fpState.blocks;
  const mapped=String(key||"").toLowerCase();
  const start=blocks.findIndex(block=>block.type==="h"&&(fpHeadingKey(block.text)===mapped||FP_KEY_BY_NAME.get(fpHeadingKey(block.text))===mapped));
  if(start<0)return null;
  let end=start+1;
  while(end<blocks.length&&blocks[end].type!=="h")end++;
  return {start,end};
}
function fpNow(){return new Date().toISOString();}
function fpFormatDate(value){
  try{return new Date(value).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});}catch(error){return String(value||"");}
}
function fpHistorySnippet(text,limit=130){
  const line=String(text||"").split("\n").map(item=>fpPlainInline(item.replace(/^#+\s*/,"")).trim()).find(Boolean)||"Naskah kosong";
  return line.length>limit?line.slice(0,limit-1)+"…":line;
}
function fpCommandAvailable(command){
  if(!command)return false;
  if(command.editable&&!fpState?.editable)return false;
  if(command.ai&&(!catalog?.ai||!fpState?.editable))return false;
  return true;
}
function fpCommandTitle(command){
  return command.label+(command.shortcut?" ("+command.shortcut+")":"");
}
function fpCommandButton(command){
  if(!command)return "";
  const available=fpCommandAvailable(command);
  const inner=command.glyph
    ?'<span class="fp-glyph '+(command.glyphClass||"")+'">'+esc(command.glyph)+'</span>'
    :'<svg aria-hidden="true" class="fp-svg" viewBox="0 0 24 24"><path d="'+esc(FP_ICON_PATHS[command.icon]||"")+'"/></svg>';
  return '<button type="button" class="fp-tool" data-fp-cmd="'+esc(command.id)+'" aria-label="'+esc(command.label)
    +'" title="'+esc(fpCommandTitle(command))+'"'+(available?"":" disabled")+'>'+inner+'</button>';
}
function fpCommandTextButton(id,primary=false){
  const command=FP_COMMAND_BY_ID.get(id);
  if(!command)return "";
  const available=fpCommandAvailable(command);
  return '<button type="button" class="fp-top-btn'+(primary?" primary":"")+'" data-fp-cmd="'+esc(command.id)+'" title="'
    +esc(fpCommandTitle(command))+'"'+(available?"":" disabled")+'>'+esc(command.label)+'</button>';
}
function fpChromeHtml(front,editable){
  const viewPrefs=fpView();
  const menus=FP_MENUS.map(menu=>{
    const items=menu.items.map(item=>{
      if(!item)return '<span class="fp-menu-sep" aria-hidden="true"></span>';
      const command=FP_COMMAND_BY_ID.get(item);
      if(!command)return "";
      const available=fpCommandAvailable(command);
      return '<button type="button" class="fp-menu-item" role="menuitem" data-fp-cmd="'+esc(command.id)+'"'
        +(available?"":" disabled")+'><span>'+esc(command.label)+'</span>'
        +(command.shortcut?'<kbd>'+esc(command.shortcut)+'</kbd>':"")+'</button>';
    }).join("");
    return '<div class="fp-menu-wrap"><button type="button" class="fp-menu-button" data-fp-menu="'+menu.id
      +'" aria-haspopup="menu" aria-expanded="false">'+esc(menu.label)+'</button>'
      +'<div class="fp-menu" role="menu" data-fp-menu-panel="'+menu.id+'" hidden>'+items+'</div></div>';
  }).join("");
  const tool=id=>fpCommandButton(FP_COMMAND_BY_ID.get(id));
  const styleOptions='<option value="p">Normal</option><option value="h">Judul bagian</option><option value="quote">Kutipan blok</option>';
  const spacingOptions=FP_SPACINGS.map(value=>'<option value="'+value+'"'+(String(viewPrefs.spacing||"1.8")===value?" selected":"")+'>'
    +'Spasi '+value+'</option>').join("");
  const zoomOptions=FP_ZOOMS.map(value=>'<option value="'+value+'"'+(Number(viewPrefs.zoom)===value?" selected":"")+'>'
    +value+'%</option>').join("");
  const toolbar='<div class="fp-toolbar" role="toolbar" aria-label="Pemformatan fullpaper">'
    +'<div class="fp-tool-row">'
      +'<div class="fp-tool-group">'+tool("edit.undo")+tool("edit.redo")+tool("edit.find")+tool("edit.commands")+'</div>'
      +'<span class="fp-tool-sep" aria-hidden="true"></span>'
      +'<div class="fp-tool-group fp-tool-selects">'
        +'<select id="fp-style-select" class="fp-select" aria-label="Gaya paragraf"'+(editable?"":" disabled")+'>'+styleOptions+'</select>'
        +'<select id="fp-spacing-select" class="fp-select fp-select-spacing" aria-label="Spasi baris">'+spacingOptions+'</select>'
        +'<select id="fp-zoom-select" class="fp-select fp-select-zoom" aria-label="Zoom tampilan">'+zoomOptions+'</select>'
      +'</div>'
      +'<span class="fp-tool-sep" aria-hidden="true"></span>'
      +'<div class="fp-tool-group">'+tool("format.bold")+tool("format.italic")+tool("format.underline")+tool("format.strike")+tool("format.superscript")+tool("format.subscript")+tool("format.highlight")+'</div>'
    +'</div>'
    +'<div class="fp-tool-row">'
      +'<div class="fp-tool-group">'+tool("format.bullet")+tool("format.numbered")+tool("format.indent")+tool("format.outdent")+tool("format.quote")+tool("format.clear")+'</div>'
      +'<span class="fp-tool-sep" aria-hidden="true"></span>'
      +'<div class="fp-tool-group">'+tool("format.alignLeft")+tool("format.alignCenter")+tool("format.alignRight")+tool("format.alignJustify")+'</div>'
      +'<span class="fp-tool-sep" aria-hidden="true"></span>'
      +'<div class="fp-tool-group">'+tool("insert.citation")+tool("insert.quote")+tool("ai.section")+'</div>'
      +'<span class="fp-tool-spacer"></span>'
      +'<div class="fp-tool-group">'+tool("view.nav")+tool("view.sidebar")+tool("view.focus")+tool("view.zen")+'</div>'
      +(editable?'':'<span class="fp-readonly-note">Mode baca</span>')
    +'</div>'
    +'</div>';
  const actions=(editable?fpCommandTextButton("file.save",true):"")+fpCommandTextButton("file.exportDocx")
    +fpCommandTextButton("file.exportPdf");
  const docName=String(front.title||p.name||"Artikel");
  return '<div class="fp-chrome" id="fp-chrome"><div class="fp-toprow">'
    +'<div class="fp-doc-ident"><span class="fp-doc-mark">'+icon("fullpaper")+'</span>'
      +'<div class="fp-doc-ident-text"><span class="fp-doc-kicker">Fullpaper</span>'
      +'<strong class="fp-doc-name" id="fp-doc-name">'+esc(docName)+'</strong></div>'
      +'<span class="fp-savestate" id="fp-savestate" role="status">Tersimpan</span></div>'
    +'<nav class="fp-menubar" role="menubar" aria-label="Menu fullpaper">'+menus+'</nav>'
    +'<div class="fp-top-actions">'+actions+'</div>'
    +'</div>'+toolbar
    +'<div class="fp-findbar" id="fp-findbar" hidden>'
      +'<input id="fp-find-query" type="search" placeholder="Cari di naskah" aria-label="Cari di naskah">'
      +'<span class="fp-find-count" id="fp-find-count" role="status">0/0</span>'
      +'<button type="button" class="fp-find-btn" data-fp="find-prev" aria-label="Hasil sebelumnya" title="Sebelumnya">↑</button>'
      +'<button type="button" class="fp-find-btn" data-fp="find-next" aria-label="Hasil berikutnya" title="Berikutnya">↓</button>'
      +'<input id="fp-find-replace" type="text" placeholder="Ganti dengan" aria-label="Ganti dengan"'+(editable?"":" disabled")+'>'
      +'<button type="button" class="fp-mini-btn" data-fp="find-replace"'+(editable?"":" disabled")+'>Ganti</button>'
      +'<button type="button" class="fp-mini-btn" data-fp="find-replace-all"'+(editable?"":" disabled")+'>Ganti semua</button>'
      +'<button type="button" class="fp-find-btn" data-fp="find-close" aria-label="Tutup pencarian">✕</button>'
    +'</div>'
    +'<div class="fp-palette-backdrop" id="fp-palette" hidden><div class="fp-palette-panel" role="dialog" aria-modal="true" aria-label="Cari perintah">'
      +'<input id="fp-palette-input" type="search" placeholder="Cari perintah…" autocomplete="off" aria-label="Cari perintah">'
      +'<div id="fp-palette-list" class="fp-palette-list"></div>'
      +'<p class="fp-palette-hint">↑↓ pilih · Enter jalankan · Esc tutup</p>'
    +'</div></div>'
    +'</div>';
}
function fpNavTab(id,label,hint){
  const on=fpState?.nav===id;
  return '<button type="button" class="fp-doc-tab'+(on?" on":"")+'" role="tab" data-fp-nav="'+id
    +'" aria-selected="'+String(on)+'"><span>'+esc(label)+'</span><small id="fp-tab-'+id+'">'+esc(hint)+'</small></button>';
}
function fpMetaField(key,label,value,editable){
  const readOnly=editable?"":" readonly";
  const placeholder=key==="authors"?"Nama penulis":key==="affiliation"?"Afiliasi":key==="keywords"?"Kata kunci, pisahkan dengan titik koma":"Judul artikel";
  const maxLength=key==="title"?240:key==="keywords"?600:3000;
  const attributes='data-fp-meta="'+key+'" aria-label="'+esc(label)+'" maxlength="'+maxLength+'"'+readOnly
    +' placeholder="'+placeholder+'"';
  if(key==="title")return '<textarea class="fp-title" rows="1" '+attributes+'>'+esc(value)+'</textarea>';
  return '<input class="fp-meta-input" '+attributes+' value="'+esc(value)+'">';
}
function renderFullpaper(){
  const editable=fpEditable();
  const front=p.methods.manuscript||{};
  const baseline=String(p.draft||"");
  const blocks=fpParseBlocks(baseline,front.title??p.name);
  const initial=blocks.findIndex(block=>fpIsTextBlock(block));
  const savedView=fpView();
  const nav=["outline","readiness","history","shortcuts"].includes(savedView.nav)?savedView.nav:"outline";
  fpState={project:p,blocks,editable,baseline,savedDraft:baseline,draft:p.draft,version:0,dirty:false,saving:null,
    historyPushed:false,checkData:null,checkError:"",checkToken:0,active:initial>=0?initial:null,checkPending:false,checkRetries:0,
    view:{...savedView,nav},nav,undo:[],redo:[],inTyping:false,lastTypingAt:0,typingIndex:null,suppressUndo:false,
    find:{open:false,query:"",replace:"",matches:[],index:-1},palette:[],paletteIndex:0};
  const aiReady=!!catalog.ai&&editable;
  const aiButton=(label,op)=>'<button type="button" class="btn mini" data-fp="'+op+'"'+(aiReady?"":" disabled")+'>'+esc(label)+'</button>';
  root.innerHTML='<div class="fullpaper-workspace"><div class="fp-shell" id="fp-shell">'
    +fpChromeHtml(front,editable)
    +'<div class="fp-layout">'
    +'<aside class="fp-card fp-nav" aria-label="Tab dokumen"><div class="fp-card-head"><h2>Tab dokumen</h2>'
      +'<button type="button" class="fp-panel-close" data-fp="view.nav" aria-label="Tutup tab dokumen" title="Tutup tab dokumen">✕</button></div>'
      +'<div class="fp-doc-tabs" role="tablist" aria-label="Panel dokumen">'
        +fpNavTab("outline","Kerangka","Struktur artikel")
        +fpNavTab("readiness","Kesiapan","Target & deklarasi")
        +fpNavTab("history","Riwayat","Revisi tersimpan")
        +fpNavTab("shortcuts","Pintasan","Modul proyek")
      +'</div>'
      +'<div id="fp-nav-body" class="fp-nav-body"></div>'
      +'<div class="fp-outline-foot"><p class="muted thin" id="fp-wordcount">0 kata</p></div></aside>'
    +'<section class="fp-desk" aria-label="Halaman fullpaper"><div class="fp-paper" id="fp-paper">'
      +'<div class="fp-front">'
        +fpMetaField("title","Judul artikel",front.title??p.name??"",editable)
        +fpMetaField("authors","Penulis",front.authors||"",editable)
        +fpMetaField("affiliation","Afiliasi",front.affiliation||"",editable)
        +fpMetaField("keywords","Kata kunci",front.keywords||"",editable)
      +'</div><div id="fp-blocks" class="fp-blocks"'+(editable?' contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true"':' aria-readonly="true"')+'></div></div>'
      +'<p class="fp-desk-foot muted thin">Klik teks untuk menulis. Ctrl+B/I/U memformat, Ctrl+Shift+P membuka daftar perintah, Ctrl+P mencetak, Esc keluar dari layar penuh.</p></section>'
    +'<aside class="fp-side" aria-label="Pemeriksaan dan AI">'
      +'<section class="fp-card"><div class="fp-card-head"><h2>Konsistensi data</h2><span class="fp-card-tools"><span id="fp-consistency-badge" class="fp-badge">Memeriksa…</span>'
        +'<button type="button" class="fp-panel-close" data-fp="view.sidebar" aria-label="Tutup panel samping" title="Tutup panel samping">✕</button></span></div>'
        +'<p class="fp-card-note">Naskah dibandingkan dengan pustaka, klaim, seleksi studi, deklarasi, dan analisis tersimpan.</p>'
        +'<div id="fp-issues" class="fp-issues" role="status" aria-live="polite"><p class="muted thin">Memeriksa kesesuaian data…</p></div></section>'
      +'<section class="fp-card"><div class="fp-card-head"><h2>Asisten AI</h2>'
        +'<button type="button" class="fp-panel-close" data-fp="view.sidebar" aria-label="Tutup panel samping" title="Tutup panel samping">✕</button></div>'
        +'<p class="fp-card-note" id="fp-ai-context">Pilih blok untuk melihat konteks bagian.</p>'
        +'<div class="fp-ai-actions">'+aiButton("Tulis bagian","ai-section")+aiButton("Lanjutkan paragraf","ai-continue")
          +aiButton("Sunting blok","ai-edit")+aiButton("Parafrase","ai-paraphrase")+aiButton("Ringkas","ai-summarize")
          +aiButton("Terjemahkan","ai-translate")+aiButton("Periksa klaim","ai-verify")+'</div>'
        +'<p class="fp-card-note">'+(catalog.ai?'Model aktif: '+esc(catalog.provider||"AI"):'Model AI belum aktif. Aktifkan di Home → Penyedia AI.')+'</p></section>'
    +'</aside></div></div></div>';
  fpBindShell();
  fpApplyView();
  fpDrawBlocks();
  fpUpdateSaveState("Tersimpan","ok");
  fpUpdateFindUi(false);
  fpScheduleCheck(0);
}
function fpApplyView(){
  if(!fpState)return;
  const shell=$("#fp-shell");
  if(!shell)return;
  const prefs=fpState.view;
  shell.classList.toggle("fp-focus",!!prefs.focus);
  shell.classList.toggle("fp-noside",prefs.side===false);
  shell.classList.toggle("fp-nonav",prefs.navOpen===false);
  shell.classList.toggle("fp-zen",!!prefs.zen);
  document.body.classList.toggle("fp-zen",!!prefs.zen&&view==="fullpaper");
  shell.style.setProperty("--fp-zoom",String((Number(prefs.zoom)||100)/100));
  const spacing=FP_SPACINGS.includes(String(prefs.spacing))?String(prefs.spacing):"1.8";
  shell.style.setProperty("--fp-line-height",spacing);
  const zoomSelect=$("#fp-zoom-select");if(zoomSelect)zoomSelect.value=String(Number(prefs.zoom)||100);
  const spacingSelect=$("#fp-spacing-select");if(spacingSelect)spacingSelect.value=spacing;
  const activeType=fpState.blocks[fpState.active]?.type;
  const styleSelect=$("#fp-style-select");
  if(styleSelect)styleSelect.value=activeType==="h"?"h":activeType==="quote"?"quote":"p";
  for(const [id,on] of [["view.nav",prefs.navOpen!==false],["view.sidebar",prefs.side!==false],
    ["view.focus",!!prefs.focus],["view.zen",!!prefs.zen]]){
    const button=document.querySelector('#fp-shell [data-fp-cmd="'+id+'"]');
    if(!button)continue;
    button.classList.toggle("on",on);button.setAttribute("aria-pressed",String(on));
  }
  fpUpdateFormatState();
  fpSyncChromeHeight();
  fpFitTitle();
}
function fpSyncChromeHeight(){
  const shell=$("#fp-shell"),chrome=$("#fp-chrome");
  if(!shell||!chrome)return;
  shell.style.setProperty("--fp-chrome-h",Math.ceil(chrome.getBoundingClientRect().height+16)+"px");
}
function fpFitTitle(element){
  const title=element||document.querySelector(".fp-title");
  if(!title)return;
  title.style.height="auto";
  const border=title.offsetHeight-title.clientHeight;
  title.style.height=Math.ceil(title.scrollHeight+border)+"px";
}
function fpBlocksHtml(){
  const editable=fpState.editable;
  let orderedNumber=0;
  return fpState.blocks.map((block,index)=>{
    const heading=block.type==="h";
    const ordered=block.type==="ol";
    const bullet=block.type==="li";
    const quote=block.type==="quote";
    orderedNumber=ordered?orderedNumber+1:0;
    const indent=block.indent?" fp-indent-"+Math.min(2,Number(block.indent)||0):"";
    const align=block.align&&block.align!=="left"?" fp-align-"+esc(block.align):"";
    const classes="fp-block "+(heading?"fp-heading":quote?"fp-quote":(ordered?"fp-list-item fp-ol"+indent:bullet?"fp-list-item fp-ul"+indent:"fp-paragraph"+align));
    return '<div class="'+classes+'" data-i="'+index+'" data-type="'+esc(block.type)+'"'
      +(heading?' role="heading" aria-level="2"':(ordered?' aria-setsize="'+orderedNumber+'" data-num="'+orderedNumber+'"':''))
      +(editable?'':' aria-readonly="true"')+'>'
      +fpInlineHtml(block.text)+'</div>';
  }).join("");
}
function fpDrawBlocks(){
  if(!fpState)return;
  const host=$("#fp-blocks");
  if(!host)return;
  host.innerHTML=fpBlocksHtml();
  fpRenderNav();
  fpUpdateCounts();
  fpUpdateActiveContext();
  if(fpState.find?.open&&fpState.find.query)fpUpdateFind(false);
  fpUpdateFormatState();
}
function fpUpdateCounts(){
  if(!fpState)return;
  const words=fpWordCount(p.draft);
  const count=$("#fp-wordcount");
  if(count)count.textContent=words.toLocaleString("id-ID")+" kata";
}
function fpOutlineItems(){
  const blocks=fpState.blocks,items=[];
  blocks.forEach((block,index)=>{
    if(block.type!=="h")return;
    let words=0;
    for(let next=index+1;next<blocks.length&&blocks[next].type!=="h";next++)words+=fpWordCount(blocks[next].text);
    const part=fpSectionForTitle(block.text);
    const target=part&&typeof fullpaperWordTargets!=="undefined"?(fullpaperWordTargets[part[0]]||0):0;
    items.push({index,title:fpPlainInline(block.text).trim()||"(Tanpa judul)",words,target});
  });
  return items;
}
function fpOutlineSmall(item){
  return item.words+" kata"+(item.target?" · min "+item.target:"");
}
function fpOutlineBar(item){
  if(!item.target)return "";
  const pct=Math.min(100,Math.round(item.words/item.target*100));
  return '<span class="fp-outline-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></span>';
}
function fpRenderOutline(){
  const host=$("#fp-outline-list");
  if(!host||!fpState)return;
  const items=fpOutlineItems();
  host.innerHTML=items.length
    ?items.map(item=>'<button type="button" class="fp-outline-item" data-fp-goto="'+item.index+'">'
      +'<span>'+esc(item.title)+'</span><small>'+esc(fpOutlineSmall(item))+'</small>'+fpOutlineBar(item)+'</button>').join("")
    :'<p class="muted thin">Belum ada judul bagian. Gunakan tombol <strong>Judul bagian</strong> atau awali baris dengan #.</p>';
  fpHighlightOutline();
}
function fpHighlightOutline(){
  if(!fpState)return;
  const blocks=fpState.blocks,active=fpState.active;
  let current=null;
  if(active!=null){
    for(let index=Math.min(active,blocks.length-1);index>=0;index--){
      if(blocks[index]?.type==="h"){current=index;break;}
    }
  }
  document.querySelectorAll("#fp-outline-list [data-fp-goto]").forEach(button=>{
    button.classList.toggle("on",current!=null&&Number(button.dataset.fpGoto)===current);
  });
  document.querySelectorAll("#fp-blocks .fp-block").forEach(block=>{
    block.classList.toggle("fp-active",fpState.active!=null&&Number(block.dataset.i)===fpState.active);
  });
}
function fpActiveSection(){
  if(!fpState||fpState.active==null)return {index:null,title:"",key:""};
  const blocks=fpState.blocks;
  let index=Math.min(fpState.active,blocks.length-1);
  if(!blocks[index])return {index:null,title:"",key:""};
  if(blocks[index].type!=="h"){
    while(index>=0&&blocks[index]?.type!=="h")index--;
  }
  const block=blocks[index];
  if(!block||block.type!=="h")return {index:null,title:"",key:""};
  const part=fpSectionForTitle(block.text);
  return {index,title:fpPlainInline(block.text).trim(),key:part?part[0]:""};
}
function fpUpdateActiveContext(){
  const label=$("#fp-ai-context");
  const section=fpActiveSection();
  if(label){
    label.textContent=section.title?"Konteks bagian: "+section.title+(section.key?" · "+(fpEnglish()?fpSectionForKey(section.key)?.[2]||section.key:fpSectionForKey(section.key)?.[1]||section.key):""):"Pilih blok untuk melihat konteks bagian.";
  }
  fpHighlightOutline();
}
function fpRenderNav(){
  if(!fpState)return;
  const tabs=document.querySelectorAll("#fp-shell [data-fp-nav]");
  tabs.forEach(tab=>{
    const on=tab.dataset.fpNav===fpState.nav;
    tab.classList.toggle("on",on);tab.setAttribute("aria-selected",String(on));
  });
  const outlineTab=$("#fp-tab-outline");if(outlineTab)outlineTab.textContent=fpState.blocks.filter(block=>block.type==="h").length+" bagian";
  const historyTab=$("#fp-tab-history");if(historyTab)historyTab.textContent=(p.history||[]).length+" revisi";
  const readinessTab=$("#fp-tab-readiness");
  if(readinessTab){
    if(fpState.checkError)readinessTab.textContent="Pemeriksaan gagal";
    else if(fpState.checkData){
      const counts={error:0,warning:0};for(const issue of fpMergedIssues())if(issue.severity==="error"||issue.severity==="warning")counts[issue.severity]++;
      readinessTab.textContent=counts.error?counts.error+" error":counts.warning?counts.warning+" tinjauan":"Siap ditinjau";
    }else readinessTab.textContent="Memeriksa…";
  }
  const host=$("#fp-nav-body");
  if(!host)return;
  if(fpState.nav==="outline"){
    host.innerHTML='<div id="fp-outline-list" class="fp-outline-list"></div>';
    fpRenderOutline();
  }else if(fpState.nav==="readiness"){
    host.innerHTML=fpReadinessHtml();
  }else if(fpState.nav==="history"){
    host.innerHTML=fpHistoryHtml();
  }else{
    host.innerHTML=fpShortcutsHtml();
  }
}
function fpMergedIssues(){
  if(!fpState)return [];
  return [...(fpState.checkData?.issues||[]),...fpLocalIssues()];
}
function fpReadinessHtml(){
  const structured=typeof splitManuscript==="function"?splitManuscript(p.draft,p.name):{};
  const targets=typeof fullpaperWordTargets!=="undefined"?fullpaperWordTargets:{};
  const targetTotal=Object.values(targets).reduce((sum,value)=>sum+value,0);
  const parts=typeof manuscriptParts!=="undefined"?manuscriptParts:[];
  const rows=Object.entries(targets).map(([key,minimum])=>{
    const part=parts.find(item=>item[0]===key);
    const label=part?(fpEnglish()?part[2]:part[1]):key;
    const words=fpWordCount(structured[key]||"");
    const pct=Math.min(100,Math.round(words/minimum*100));
    return '<div class="fp-ready-row"><div class="fp-ready-row-head"><span>'+esc(label)+'</span><small>'+words+' / min '+minimum
      +'</small></div><span class="fp-outline-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></span></div>';
  }).join("");
  const total=Object.keys(targets).reduce((sum,key)=>sum+fpWordCount(structured[key]||""),0);
  const issues=fpMergedIssues(),counts={error:0,warning:0};
  for(const issue of issues)if(issue.severity==="error"||issue.severity==="warning")counts[issue.severity]++;
  const checking=!fpState.checkData&&!fpState.checkError;
  const state=checking?"Memeriksa data…":counts.error?"Perlu perbaikan":counts.warning?"Perlu ditinjau":"Siap ditinjau";
  const tone=checking?"info":counts.error?"error":counts.warning?"warning":"ok";
  const missing=typeof missingStatements==="function"?missingStatements():[];
  return '<div class="fp-ready">'
    +'<p class="fp-ready-state fp-'+tone+'">'+esc(state)+'</p>'
    +'<p class="muted thin">'+total.toLocaleString("id-ID")+' kata dari target minimum '+targetTotal.toLocaleString("id-ID")+' kata (tanpa daftar pustaka).</p>'
    +'<div class="fp-ready-rows">'+rows+'</div>'
    +'<div class="fp-ready-note"><strong>Deklarasi penulis</strong><span>'+esc(missing.length?missing.length+" belum lengkap":"Lengkap")+'</span></div>'
    +'<div class="fp-ready-note"><strong>Data &amp; sitasi</strong><span>'
      +esc(fpState.checkError?"Pemeriksaan gagal":fpState.checkData?(counts.error||counts.warning?counts.error+" error · "+counts.warning+" tinjauan":"Konsisten"):"Memeriksa…")
    +'</span></div>'
    +'<div class="actions">'+btn("Mutu & pembaruan review","go:quality","mini")+btn("Aturan jurnal","go:journal","mini")
      +btn("Manuskrip klasik","go:draft","mini")+'</div></div>';
}
function fpHistoryHtml(){
  const history=p.history||[];
  if(!history.length)return '<p class="muted thin">Belum ada revisi sebelumnya. Revisi tersimpan otomatis saat naskah berubah.</p>';
  const shown=history.map((item,index)=>({item,index})).reverse().slice(0,10);
  return '<div class="fp-history-list">'+shown.map(({item,index})=>
    '<div class="fp-history-item"><button type="button" class="fp-history-open" data-fp-history="'+index+'"><strong>'
      +esc(fpFormatDate(item.at))+'</strong><small>'+esc(fpHistorySnippet(item.text))+'</small></button>'
      +'<button type="button" class="fp-mini-btn" data-fp-restore="'+index+'">Pulihkan</button></div>').join("")
    +'</div>'+(history.length>shown.length?'<button type="button" class="fp-mini-btn" data-fp="versions">Semua revisi</button>':"");
}
function fpShortcutsHtml(){
  return '<div class="fp-links">'
    +'<button type="button" class="fp-link-row" data-a="go:draft"><span><strong>Manuskrip klasik</strong><small>Editor bagian dan identitas artikel</small></span><span aria-hidden="true">→</span></button>'
    +'<button type="button" class="fp-link-row" data-a="go:prospero"><span><strong>Daftar PROSPERO</strong><small>Registrasi review</small></span><span aria-hidden="true">→</span></button>'
    +'<button type="button" class="fp-link-row" data-a="go:quality"><span><strong>Mutu &amp; pembaruan review</strong><small>Kappa, integritas, living update</small></span><span aria-hidden="true">→</span></button>'
    +'<button type="button" class="fp-link-row" data-a="go:journal"><span><strong>Jurnal tujuan</strong><small>Aturan struktur dan batas kata</small></span><span aria-hidden="true">→</span></button>'
    +'</div><p class="muted thin">Semua pintasan membuka modul proyek yang sama; naskah tetap berasal dari draf kanonik ini.</p>';
}
function fpBindShell(){
  const shell=$("#fp-shell");
  if(!shell)return;
  shell.addEventListener("click",fpShellClick);
  shell.addEventListener("input",fpShellInput);
  shell.addEventListener("keydown",fpShellKeydown);
  shell.addEventListener("paste",fpShellPaste);
  shell.addEventListener("focusin",fpShellFocusin);
  shell.addEventListener("change",fpShellChange);
  shell.addEventListener("mousedown",event=>{
    if(event.target.closest?.("[data-fp],[data-fp-cmd],[data-fp-menu]"))event.preventDefault();
  });
  if(fpChromeObserver)fpChromeObserver.disconnect();
  if(window.ResizeObserver){
    fpChromeObserver=new ResizeObserver(()=>{fpSyncChromeHeight();fpFitTitle();});
    const chrome=$("#fp-chrome");
    if(chrome)fpChromeObserver.observe(chrome);
  }
  if(!fpResizeBound){
    fpResizeBound=true;
    window.addEventListener("resize",()=>fpFitTitle());
  }
}
function fpShellClick(event){
  if(!fpState||!(event.target instanceof Element))return;
  const clickedBlock=event.target.closest(".fp-block");
  if(clickedBlock&&$("#fp-blocks")?.contains(clickedBlock)){
    fpState.active=Number(clickedBlock.dataset.i);
    fpUpdateActiveContext();
    fpUpdateFormatState();
  }
  if(event.target.id==="fp-palette"){fpClosePalette();return;}
  const menuButton=event.target.closest("[data-fp-menu]");
  if(menuButton){fpToggleMenu(menuButton.dataset.fpMenu);return;}
  const commandTarget=event.target.closest("[data-fp-cmd]");
  if(commandTarget){
    if(commandTarget.disabled)return;
    if(commandTarget.closest("#fp-palette"))fpClosePalette();
    else if(commandTarget.closest(".fp-menu"))fpCloseMenus();
    fpRunCommand(commandTarget.dataset.fpCmd);
    return;
  }
  if(event.target.closest(".fp-menu"))return;
  if(!event.target.closest(".fp-menu-wrap"))fpCloseMenus();
  const target=event.target.closest("[data-fp],[data-fp-nav],[data-fp-goto],[data-fp-claim],[data-fp-insert-section],[data-fp-goto-key],[data-fp-history],[data-fp-restore]");
  if(!target||!$("#fp-shell")?.contains(target))return;
  if(target.dataset.fpNav!==undefined){
    fpState.nav=target.dataset.fpNav;fpState.view.nav=fpState.nav;fpSaveView();fpRenderNav();return;
  }
  if(target.dataset.fp!==undefined){fpToolbarAction(target.dataset.fp,target);return;}
  if(target.dataset.fpGoto!==undefined){fpFocusBlock(Number(target.dataset.fpGoto));return;}
  if(target.dataset.fpClaim!==undefined){action("claim:"+target.dataset.fpClaim);return;}
  if(target.dataset.fpInsertSection!==undefined){fpInsertSection(target.dataset.fpInsertSection);return;}
  if(target.dataset.fpGotoKey!==undefined){fpFocusSectionByKey(target.dataset.fpGotoKey);return;}
  if(target.dataset.fpHistory!==undefined){fpHistoryPreview(Number(target.dataset.fpHistory));return;}
  if(target.dataset.fpRestore!==undefined){fpRestorePrompt(Number(target.dataset.fpRestore));return;}
}
function fpShellFocusin(event){
  if(!fpState)return;
  if(event.target?.id==="fp-blocks")return;
  const block=event.target.closest?.(".fp-block")||fpSelectionBlock();
  if(!block)return;
  fpState.active=Number(block.dataset.i);
  fpUpdateActiveContext();
  fpUpdateFormatState();
}
function fpShellInput(event){
  if(!fpState)return;
  const target=event.target;
  if(!(target instanceof Element))return;
  if(target.id==="fp-blocks"||target.closest?.("#fp-blocks")){fpSyncBlocksFromDom();return;}
  if(target.classList.contains("fp-block")){fpBlockInput(target);return;}
  if(target.dataset.fpMeta!==undefined){fpMetaInput(target);return;}
  if(target.id==="fp-find-query"){fpState.find.query=target.value;fpState.find.index=0;fpUpdateFind(true);return;}
  if(target.id==="fp-find-replace"){fpState.find.replace=target.value;return;}
  if(target.id==="fp-palette-input"){fpRenderPalette(target.value);return;}
}
function fpShellChange(event){
  if(!fpState)return;
  const target=event.target;
  if(!(target instanceof Element))return;
  if(target.id==="fp-style-select"){
    if(!fpState.editable)return;
    fpSetBlockType(["h","quote"].includes(target.value)?target.value:"p",true);
    return;
  }
  if(target.id==="fp-spacing-select"){
    fpState.view.spacing=FP_SPACINGS.includes(target.value)?target.value:"1.8";
    fpSaveView();fpApplyView();return;
  }
  if(target.id==="fp-zoom-select"){
    fpState.view.zoom=Number(target.value)||100;fpSaveView();fpApplyView();return;
  }
}
function fpCommandForEvent(event){
  const mod=event.ctrlKey||event.metaKey;
  if(!mod)return "";
  const key=String(event.key||"").toLowerCase();
  if(event.shiftKey){
    if(key==="p")return "edit.commands";
    if(key==="c")return "insert.citation";
    if(key==="x")return "format.strike";
    if(key==="h")return "format.highlight";
    if(key==="="||key==="+")return "format.superscript";
    if(key==="-"||key==="_")return "format.subscript";
    return "";
  }
  if(event.altKey)return "";
  if(key==="s")return "file.save";
  if(key==="p")return "file.print";
  if(key==="z")return "edit.undo";
  if(key==="y")return "edit.redo";
  if(key==="f"||key==="h")return "edit.find";
  if(key==="b")return "format.bold";
  if(key==="i")return "format.italic";
  if(key==="u")return "format.underline";
  if(key==="="||key==="+")return "view.zoomIn";
  if(key==="-")return "view.zoomOut";
  if(key==="0")return "view.zoomReset";
  return "";
}
function fpShellKeydown(event){
  if(!fpState)return;
  const target=event.target;
  if(event.key==="Escape"){
    if(!$("#fp-palette")?.hidden){event.preventDefault();fpClosePalette();return;}
    if(document.querySelector("#fp-shell [data-fp-menu-panel]:not([hidden])")){event.preventDefault();fpCloseMenus();return;}
    if(!$("#fp-findbar")?.hidden&&target.closest?.("#fp-findbar")){event.preventDefault();fpCloseFind();return;}
    if(fpState.view.zen){event.preventDefault();fpExitZen();return;}
  }
  if(target.closest?.("#fp-palette")){
    const list=fpState.palette||[];
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){
      event.preventDefault();
      if(!list.length)return;
      fpState.paletteIndex=Math.max(0,Math.min(list.length-1,(fpState.paletteIndex||0)+(event.key==="ArrowDown"?1:-1)));
      fpPaletteHighlight();
    }else if(event.key==="Enter"){
      event.preventDefault();
      const id=list[fpState.paletteIndex||0];
      if(id){fpClosePalette();fpRunCommand(id);}
    }
    return;
  }
  if(target.closest?.("#fp-findbar")){
    if(target.id==="fp-find-query"&&event.key==="Enter"){event.preventDefault();fpFindStep(event.shiftKey?-1:1);return;}
    if(target.id==="fp-find-replace"&&event.key==="Enter"){event.preventDefault();fpReplaceCurrent();return;}
    return;
  }
  const isField=target.matches?.("input,textarea,select")||target.isContentEditable===false;
  if(isField&&!target.classList.contains("fp-block")){
    if((event.ctrlKey||event.metaKey)&&String(event.key||"").toLowerCase()==="s"){event.preventDefault();fpRunCommand("file.save");}
    return;
  }
  const commandId=fpCommandForEvent(event);
  if(commandId){
    const command=FP_COMMAND_BY_ID.get(commandId);
    if(command){
      event.preventDefault();
      if(!fpCommandAvailable(command)){
        notify(command.ai&&!catalog?.ai?"Aktifkan Penyedia AI di Home untuk memakai fitur ini.":"Perintah tidak tersedia dalam mode ini.");
      }else if(fpState.editable||["edit.undo","edit.redo"].includes(commandId)===false){
        fpRunCommand(commandId);
      }else if(commandId==="edit.find"||commandId==="edit.commands"||commandId.startsWith("view.")||commandId.startsWith("file.")){
        fpRunCommand(commandId);
      }
      return;
    }
  }
  const block=target.closest?.(".fp-block")||fpSelectionBlock();
  if(!block||!fpState.editable)return;
  if(event.key==="Tab"&&(block.dataset.type==="li"||block.dataset.type==="ol")){
    event.preventDefault();fpIndentStep(event.shiftKey?-1:1);return;
  }
  if(event.key==="Enter"&&event.shiftKey){
    event.preventDefault();
    document.execCommand("insertLineBreak");
    fpSyncBlocksFromDom();
    return;
  }
  if(event.key==="Enter"&&!event.shiftKey){
    event.preventDefault();
    const selection=window.getSelection();
    if(selection&&selection.rangeCount&&!selection.isCollapsed){
      document.execCommand("delete",false,null);
      fpSyncBlocksFromDom();
      const fresh=fpSelectionBlock();
      if(fresh)fpSplitBlockAtCaret(fresh);
      return;
    }
    fpSplitBlockAtCaret(block);
    return;
  }
  if(event.key==="Backspace"&&!fpDomMarkup(block).trim()){
    event.preventDefault();
    const index=Number(block.dataset.i);
    const current=fpState.blocks[index];
    if(!current)return;
    fpRecordUndo();fpEndTyping();
    if(current.type==="li"||current.type==="ol"||current.type==="quote"){
      current.type="p";delete current.indent;delete current.align;
      fpFinishBlocksChange();
      fpFocusBlock(index,"start");
    }else if(fpState.blocks.length>1){
      fpState.blocks.splice(index,1);
      fpFinishBlocksChange();
      fpFocusBlock(Math.max(0,index-1),"end");
    }
  }
}
function fpMarkupSlice(block,container,offset,after=false){
  if(!block.contains(container))return "";
  const range=document.createRange();
  if(after){range.setStart(container,offset);range.setEnd(block,block.childNodes.length);}
  else{range.selectNodeContents(block);range.setEnd(container,offset);}
  const box=document.createElement("div");
  box.appendChild(range.cloneContents());
  return fpDomMarkup(box);
}
function fpShellPaste(event){
  if(!fpState||!fpState.editable)return;
  const host=$("#fp-blocks");
  const target=event.target;
  if(!host||!(target===host||target.closest?.("#fp-blocks")))return;
  const block=fpSelectionBlock();
  if(!block||!host.contains(block))return;
  event.preventDefault();
  const raw=((event.clipboardData||window.clipboardData)?.getData("text/plain")||"").replace(/\r\n?/g,"\n");
  if(!raw)return;
  const lines=raw.replace(/^\n+|\n+$/g,"").split("\n");
  if(!lines.length)return;
  const selection=window.getSelection();
  if(!selection||!selection.rangeCount)return;
  const range=selection.getRangeAt(0);
  if(lines.length===1){
    document.execCommand("insertText",false,lines[0]);
    fpSyncBlocksFromDom();
    return;
  }
  const startBlock=fpBlockAtNode(range.startContainer)||fpBlockAtNode(range.endContainer)||block;
  const endBlock=fpBlockAtNode(range.endContainer)||fpBlockAtNode(range.startContainer)||block;
  const startIndex=Number(startBlock.dataset.i),endIndex=Number(endBlock.dataset.i);
  const startModel=fpState.blocks[startIndex],endModel=fpState.blocks[endIndex];
  if(!startModel||!endModel)return;
  const startContainer=startBlock.contains(range.startContainer)?range.startContainer:startBlock;
  const startOffset=startBlock.contains(range.startContainer)?range.startOffset:startBlock.childNodes.length;
  const endContainer=endBlock.contains(range.endContainer)?range.endContainer:endBlock;
  const endOffset=endBlock.contains(range.endContainer)?range.endOffset:endBlock.childNodes.length;
  const before=fpMarkupSlice(startBlock,startContainer,startOffset,false);
  const after=fpMarkupSlice(endBlock,endContainer,endOffset,true);
  const baseMeta=model=>{
    const meta={type:model.type};
    if(model.indent)meta.indent=model.indent;
    if(model.align)meta.align=model.align;
    return meta;
  };
  const firstMeta=baseMeta(startModel),lastMeta=baseMeta(endModel);
  const pieces=[before+lines[0],...lines.slice(1,-1),lines[lines.length-1]+after];
  const created=pieces.map((text,pieceIndex)=>{
    let meta;
    if(pieceIndex===0)meta={...firstMeta};
    else if(pieceIndex===pieces.length-1)meta={...lastMeta};
    else meta={type:"p"};
    if(pieceIndex>0&&meta.type==="h")meta={type:"p"};
    if(pieceIndex>0&&pieceIndex<pieces.length-1){meta={type:"p"};}
    return {...meta,text};
  });
  fpRecordUndo();fpEndTyping();
  fpState.blocks.splice(startIndex,endIndex-startIndex+1,...created);
  fpState.active=startIndex+created.length-1;
  fpFinishBlocksChange();
  fpFocusBlock(fpState.active,"start");
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+fpState.active+'"]');
  if(element)fpSetCaretOffset(element,lines[lines.length-1].length);
}
function fpNormalizeBlockText(type,text){
  if(type==="h")return text.replace(/\n+/g," ").trimStart();
  if(type==="li"||type==="ol")return text.replace(/\n+/g," ").trim();
  return text;
}
function fpBlockAtNode(node){
  if(!node)return null;
  const element=node.nodeType===1?node:node.parentElement;
  const block=element?.closest?.(".fp-block");
  const host=$("#fp-blocks");
  return block&&host?.contains(block)?block:null;
}
function fpSelectionBlock(){
  const selection=window.getSelection();
  if(!selection||!selection.rangeCount)return null;
  return fpBlockAtNode(selection.anchorNode)||fpBlockAtNode(selection.focusNode);
}
function fpTextLength(node){
  if(!node)return 0;
  if(node.nodeType===3)return (node.nodeValue||"").length;
  if(node.nodeType!==1&&node.nodeType!==11)return 0;
  let total=0;
  for(const child of node.childNodes)total+=fpTextLength(child);
  return total;
}
function fpPointOffset(root,container,offset){
  let total=0,found=false;
  const visit=node=>{
    if(node===container){
      if(node.nodeType===3)total+=Math.max(0,Math.min(offset,(node.nodeValue||"").length));
      else for(let i=0;i<Math.min(offset,node.childNodes.length);i++)total+=fpTextLength(node.childNodes[i]);
      found=true;return;
    }
    if(node.nodeType===3){total+=(node.nodeValue||"").length;return;}
    for(const child of node.childNodes){
      visit(child);
      if(found)return;
    }
  };
  visit(root);
  return total;
}
function fpSelectionOffsets(root,selection){
  const range=selection.getRangeAt(0);
  return {start:fpPointOffset(root,range.startContainer,range.startOffset),
          end:fpPointOffset(root,range.endContainer,range.endOffset)};
}
function fpIsBlockDom(node){
  return !!node?.classList?.contains("fp-block")||/^(DIV|P|H[1-6]|BLOCKQUOTE|UL|OL|LI)$/i.test(node?.tagName||"");
}
function fpBlockMetaFromElement(element,index){
  const classes=element.classList;
  const type=classes.contains("fp-heading")?"h":classes.contains("fp-quote")?"quote"
    :classes.contains("fp-ol")?"ol":classes.contains("fp-ul")?"li":"p";
  const block={type,text:""};
  if(type==="p"){
    const align=[...classes].find(name=>name.startsWith("fp-align-"));
    if(align){const value=align.slice("fp-align-".length);if(value&&value!=="left")block.align=value;}
  }
  if(type==="li"||type==="ol"){
    const indent=[...classes].find(name=>name.startsWith("fp-indent-"));
    const level=indent?Number(indent.slice("fp-indent-".length)):0;
    if(level)block.indent=Math.min(2,level);
  }
  if(!classes.contains("fp-block")){
    const original=fpState?.blocks?.[index];
    if(original&&original.type==="p"&&original.align)block.align=original.align;
  }
  return block;
}
function fpReadDomBlocks(host){
  const blocks=[],mapping=new Map();
  let inline=[];
  const flushInline=()=>{
    if(!inline.length)return;
    const hasContent=inline.some(node=>node.nodeType===1||(node.nodeValue||"").trim());
    if(hasContent){
      const box=document.createElement("div");
      for(const node of inline)box.appendChild(node.cloneNode(true));
      const text=fpDomMarkup(box).replace(/^\n+|\n+$/g,"");
      blocks.push({type:"p",text:fpNormalizeBlockText("p",text)});
      const index=blocks.length-1;
      for(const node of inline)mapping.set(node,index);
    }
    inline=[];
  };
  for(const node of [...host.childNodes]){
    if(node.nodeType===3||(node.nodeType===1&&!fpIsBlockDom(node))){
      if(node.nodeType===3&&!(node.nodeValue||"").trim())continue;
      inline.push(node);continue;
    }
    flushInline();
    const block=fpBlockMetaFromElement(node,blocks.length);
    block.text=fpNormalizeBlockText(block.type,fpDomMarkup(node));
    blocks.push(block);
    mapping.set(node,blocks.length-1);
  }
  flushInline();
  if(!blocks.length)blocks.push({type:"p",text:""});
  return {blocks,mapping};
}
function fpTopChildNode(host,node){
  let current=node;
  while(current&&current.parentNode!==host)current=current.parentNode;
  return current&&current!==host?current:null;
}
function fpMarkTyping(activeIndex,apply){
  const now=Date.now();
  if(!fpState.suppressUndo&&(!fpState.inTyping||now-fpState.lastTypingAt>900||fpState.typingIndex!==activeIndex))fpRecordUndo();
  if(typeof apply==="function")apply();
  fpState.inTyping=true;fpState.typingIndex=activeIndex;fpState.lastTypingAt=now;
  if(activeIndex!=null&&fpState.blocks[activeIndex])fpState.active=activeIndex;
  fpCommitDraft();
  fpUpdateOutlineAndContext();
  fpUpdateCounts();
  fpUpdateFormatState();
  fpScheduleCheck();
  fpScheduleAutosave();
}
function fpReconcileDomBlocks(host){
  const selection=window.getSelection();
  const range=selection&&selection.rangeCount?selection.getRangeAt(0).cloneRange():null;
  let anchorInfo=null;
  if(range){
    const container=range.startContainer,offset=range.startOffset;
    anchorInfo={container,offset,top:fpTopChildNode(host,container)};
  }
  const {blocks,mapping}=fpReadDomBlocks(host);
  let caretIndex=null,caretOffset=null;
  if(anchorInfo){
    const {container,offset,top}=anchorInfo;
    if(top&&mapping.has(top)){
      caretIndex=mapping.get(top);
      caretOffset=fpPointOffset(top,container,offset);
    }else if(container===host){
      let before=0;
      for(let i=0;i<Math.min(offset,host.childNodes.length);i++){
        const mapped=mapping.get(host.childNodes[i]);
        if(mapped!=null)before=Math.max(before,mapped+1);
      }
      if(before>0){
        caretIndex=Math.min(blocks.length-1,before-1);
        caretOffset=fpPlainInline(blocks[caretIndex].text).length;
      }else{caretIndex=0;caretOffset=0;}
    }
  }
  if(!fpState.suppressUndo)fpRecordUndo();
  fpEndTyping();
  fpState.blocks=blocks;
  fpState.active=Math.max(0,caretIndex??Math.min(fpState.active??0,blocks.length-1));
  fpFinishBlocksChange();
  if(caretIndex!=null&&fpState.editable){
    const element=document.querySelector('#fp-blocks .fp-block[data-i="'+fpState.active+'"]');
    if(element){
      fpFocusBlock(fpState.active,caretOffset>0?"end":"start");
      if(caretOffset>0)fpSetCaretOffset(element,Math.min(caretOffset,element.textContent.length));
    }
  }
  return true;
}
function fpSyncBlocksFromDom(){
  if(!fpState?.editable)return false;
  const host=$("#fp-blocks");
  if(!host)return false;
  const children=[...host.children];
  const same=children.length===fpState.blocks.length&&children.every(element=>element.classList.contains("fp-block"));
  if(!same)return fpReconcileDomBlocks(host);
  const selection=window.getSelection();
  const activeBlock=fpBlockAtNode(selection?.anchorNode)||fpBlockAtNode(selection?.focusNode);
  const activeIndex=activeBlock?Number(activeBlock.dataset.i):fpState.active;
  const updates=[];
  for(let i=0;i<children.length;i++){
    const block=fpState.blocks[i];
    if(!block)continue;
    const text=fpNormalizeBlockText(block.type,fpDomMarkup(children[i]));
    if(text!==block.text)updates.push({block,text,index:i});
  }
  if(!updates.length)return false;
  const targetIndex=activeIndex!=null?activeIndex:updates[0].index;
  fpMarkTyping(targetIndex!=null&&targetIndex>=0?targetIndex:null,()=>{
    for(const update of updates)update.block.text=update.text;
  });
  return true;
}
function fpBlockInput(element){
  if(!fpState||!fpState.editable)return;
  const index=Number(element.dataset.i);
  const block=fpState.blocks[index];
  if(!block)return;
  let text=fpNormalizeBlockText(block.type,fpDomMarkup(element));
  if(text!==block.text){
    const now=Date.now();
    if(!fpState.suppressUndo&&(!fpState.inTyping||now-fpState.lastTypingAt>900||fpState.typingIndex!==index)){
      fpRecordUndo();
      fpState.inTyping=true;fpState.typingIndex=index;
    }
    fpState.lastTypingAt=now;
    block.text=text;
    fpState.active=index;
    fpCommitDraft();
    fpUpdateOutlineAndContext();
    fpUpdateCounts();
    fpUpdateFormatState();
    fpScheduleCheck();
    fpScheduleAutosave();
  }
}
function fpMetaInput(element){
  if(!fpState||!fpState.editable)return;
  const key=element.dataset.fpMeta;
  if(!["title","authors","affiliation","keywords"].includes(key))return;
  p.methods.manuscript={...(p.methods.manuscript||{}),[key]:element.value};
  if(key==="title"){
    const name=$("#fp-doc-name");
    if(name)name.textContent=element.value||p.name||"Artikel";
    fpFitTitle(element);
  }
  fpState.version++;
  pending=true;
  fpUpdateSaveState("Perubahan belum disimpan");
  fpScheduleAutosave();
}
function fpUpdateOutlineAndContext(){
  const section=fpActiveSection();
  const list=$("#fp-outline-list");
  if(list&&section.index!=null){
    const button=list.querySelector('[data-fp-goto="'+section.index+'"]');
    if(button){
      let words=0;const blocks=fpState.blocks;
      for(let index=section.index+1;index<blocks.length&&blocks[index].type!=="h";index++)words+=fpWordCount(blocks[index].text);
      const item=fpOutlineItems().find(row=>row.index===section.index);
      const small=button.querySelector("small");
      if(small&&item)small.textContent=fpOutlineSmall({...item,words});
      const span=button.querySelector("span");
      if(span)span.textContent=fpPlainInline(blocks[section.index].text).trim()||"(Tanpa judul)";
    }
  }else if(list){
    fpRenderOutline();
  }
  fpUpdateActiveContext();
}
function fpRecordUndo(){
  if(!fpState)return;
  fpState.undo.push({blocks:fpState.blocks.map(block=>({...block})),active:fpState.active});
  if(fpState.undo.length>80)fpState.undo.shift();
  fpState.redo=[];
}
function fpEndTyping(){
  if(!fpState)return;
  fpState.inTyping=false;fpState.typingIndex=null;
}
function fpUndo(){
  if(!fpState)return;
  const snapshot=fpState.undo.pop();
  if(!snapshot){notify("Tidak ada perubahan untuk diurungkan.");return;}
  fpState.redo.push({blocks:fpState.blocks.map(block=>({...block})),active:fpState.active});
  if(fpState.redo.length>80)fpState.redo.shift();
  fpState.blocks=snapshot.blocks.map(block=>({...block}));
  fpState.active=snapshot.active;
  fpEndTyping();
  fpFinishBlocksChange();
  notify("Perubahan diurungkan.");
}
function fpRedo(){
  if(!fpState)return;
  const snapshot=fpState.redo.pop();
  if(!snapshot){notify("Tidak ada perubahan untuk diulangi.");return;}
  fpState.undo.push({blocks:fpState.blocks.map(block=>({...block})),active:fpState.active});
  if(fpState.undo.length>80)fpState.undo.shift();
  fpState.blocks=snapshot.blocks.map(block=>({...block}));
  fpState.active=snapshot.active;
  fpEndTyping();
  fpFinishBlocksChange();
  notify("Perubahan diulangi.");
}
function fpSplitBlockAtCaret(element){
  if(!fpState?.editable)return;
  const index=Number(element.dataset.i);
  const block=fpState.blocks[index];
  if(!block)return;
  let left="",right="";
  const selection=window.getSelection();
  if(selection&&selection.rangeCount&&element.contains(selection.getRangeAt(0).startContainer)){
    const range=selection.getRangeAt(0);
    const beforeRange=document.createRange();
    beforeRange.selectNodeContents(element);
    beforeRange.setEnd(range.startContainer,range.startOffset);
    const afterRange=document.createRange();
    afterRange.setStart(range.endContainer,range.endOffset);
    afterRange.setEndAfter(element.lastChild||element);
    const beforeBox=document.createElement("div");beforeBox.appendChild(beforeRange.cloneContents());
    const afterBox=document.createElement("div");afterBox.appendChild(afterRange.cloneContents());
    left=fpDomMarkup(beforeBox);right=fpDomMarkup(afterBox);
  }else{
    const full=fpDomMarkup(element);
    left=full;right="";
  }
  fpRecordUndo();fpEndTyping();
  if(block.type==="h"){
    block.text=left.replace(/\n+/g," ").trimStart();
    fpState.blocks.splice(index+1,0,{type:"p",text:right.replace(/^\n+/,"").trimStart()});
    fpState.active=index+1;
    fpFinishBlocksChange();
    fpFocusBlock(index+1,"start");
    return;
  }
  if(block.type==="li"||block.type==="ol"){
    const type=block.type;
    const indent=Number(block.indent)||0;
    if(!left.trim()&&!right.trim()){
      block.type="p";block.text="";delete block.indent;
      fpState.active=index;
      fpFinishBlocksChange();
      fpFocusBlock(index,"start");
      return;
    }
    if(right.trim()){
      block.text=left.trim();
      if(!left.trim()){
        fpState.blocks.splice(index,0,{type,text:"",indent});
        fpState.active=index;
        fpFinishBlocksChange();
        fpFocusBlock(index,"start");
      }else{
        fpState.blocks.splice(index+1,0,{type,text:right.trim(),indent});
        fpState.active=index+1;
        fpFinishBlocksChange();
        fpFocusBlock(index+1,"start");
      }
    }else{
      block.text=left.trim();
      fpState.blocks.splice(index+1,0,{type,text:"",indent});
      fpState.active=index+1;
      fpFinishBlocksChange();
      fpFocusBlock(index+1,"start");
    }
    return;
  }
  if(block.type==="quote"){
    if(!left.trim()&&!right.trim()){
      block.type="p";block.text="";
      fpState.active=index;
      fpFinishBlocksChange();
      fpFocusBlock(index,"start");
      return;
    }
    block.text=left.replace(/\n+$/,"");
    fpState.blocks.splice(index+1,0,{type:"quote",text:right.replace(/^\n+/,"")});
    fpState.active=index+1;
    fpFinishBlocksChange();
    fpFocusBlock(index+1,"start");
    return;
  }
  block.text=left.replace(/\n+$/,"");
  const next={type:"p",text:right.replace(/^\n+/,"")};
  if(block.align)next.align=block.align;
  fpState.blocks.splice(index+1,0,next);
  fpState.active=index+1;
  fpFinishBlocksChange();
  fpFocusBlock(index+1,"start");
}
function fpFocusBlock(index,position="end"){
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  if(!element)return;
  element.scrollIntoView({block:"nearest",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  if(!fpState.editable)return;
  const host=$("#fp-blocks");
  if(host)host.focus({preventScroll:true});
  const range=document.createRange();
  range.selectNodeContents(element);
  range.collapse(position==="start");
  const selection=window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  fpState.active=index;
  fpUpdateActiveContext();
  fpUpdateFormatState();
}
function fpFocusSectionByKey(keyOrTitle){
  const mapped=String(keyOrTitle||"").toLowerCase();
  const index=fpState.blocks.findIndex(block=>block.type==="h"&&(fpHeadingKey(block.text)===mapped
    ||FP_KEY_BY_NAME.get(fpHeadingKey(block.text))===mapped||fpHeadingKey(block.text)===FP_KEY_BY_NAME.get(mapped)));
  if(index>=0)fpFocusBlock(index);
  else notify("Bagian belum ada di fullpaper.");
}
function fpPushHistoryOnce(){
  const state=fpState;
  if(!state||state.historyPushed)return;
  if(state.baseline&&state.baseline!==p.draft){
    p.history=p.history||[];
    p.history.push({text:state.baseline,at:fpNow()});
  }
  state.historyPushed=true;
  const tab=$("#fp-tab-history");
  if(tab)tab.textContent=(p.history||[]).length+" revisi";
  if(state.nav==="history")fpRenderNav();
}
function fpCommitDraft(){
  const state=fpState;
  if(!state||!state.editable)return false;
  const next=fpSerializeBlocks(state.blocks);
  const before=p.draft;
  if(next===before)return false;
  p.draft=next;
  for(const claim of p.claims||[]){
    if(!claim.text)continue;
    const plainBefore=fpPlainInline(before),plainNext=fpPlainInline(next);
    if(before.includes(claim.text)||plainBefore.includes(claim.text)){
      if(!next.includes(claim.text)&&!plainNext.includes(claim.text))claim.stale=true;
    }
  }
  if(state.baseline!==next)fpPushHistoryOnce();
  state.version++;
  pending=true;
  fpUpdateSaveState("Perubahan belum disimpan");
  return true;
}
function fpFinishBlocksChange(){
  if(!fpState)return;
  const changed=fpCommitDraft();
  fpDrawBlocks();
  if(changed){
    fpUpdateCounts();
    fpScheduleCheck();
    fpScheduleAutosave();
  }
  fpState.active=Math.max(0,Math.min(fpState.active??0,fpState.blocks.length-1));
  fpUpdateActiveContext();
  fpUpdateFormatState();
}
function fpUpdateSaveState(text,tone=""){
  const element=$("#fp-savestate");
  if(!element)return;
  element.textContent=text;
  element.className="fp-savestate"+(tone?" fp-"+tone:"");
}
function fpScheduleAutosave(){
  clearTimeout(fpAutosaveTimer);
  fpAutosaveTimer=setTimeout(()=>{
    fpAutosaveTimer=null;
    const state=fpState;
    if(!state||p!==state.project||view!=="fullpaper")return;
    fpSaveNow(false).catch(()=>{});
  },900);
}
async function fpSaveNow(explicit){
  const state=fpState;
  if(!state||p!==state.project)return;
  if(!state.editable||!fpEditable())return;
  if(!explicit&&!state.dirty&&!pending){
    fpUpdateSaveState("Tersimpan","ok");
    return;
  }
  if(explicit&&state.baseline!==p.draft)fpPushHistoryOnce();
  state.dirty=true;
  if(state.saving)return state.saving;
  fpUpdateSaveState("Menyimpan…");
  state.saving=(async()=>{
    try{
      while(state.dirty&&p===state.project){
        state.dirty=false;
        const version=state.version,draft=p.draft;
        await save();
        if(p!==state.project)return;
        state.savedDraft=draft;
        if(state.version!==version){
          state.dirty=true;pending=true;
          fpUpdateSaveState("Perubahan belum disimpan");
        }else{
          fpUpdateSaveState("Tersimpan","ok");
        }
      }
    }catch(error){
      state.dirty=true;pending=true;
      fpUpdateSaveState("Gagal menyimpan","error");
      notify(error?.message||"Gagal menyimpan fullpaper.");
      throw error;
    }finally{
      state.saving=null;
    }
  })();
  return state.saving;
}
function fpScheduleCheck(delay=350){
  clearTimeout(fpCheckTimer);
  fpCheckTimer=setTimeout(()=>{fpCheckTimer=null;fpRunCheck();},delay);
}
async function fpRunCheck(){
  const state=fpState;
  if(!state||p!==state.project||view!=="fullpaper")return;
  const token=++state.checkToken;
  const version=state.version;
  state.checkPending=true;
  const badge=$("#fp-consistency-badge");
  if(badge&&!state.checkData)badge.textContent="Memeriksa…";
  try{
    if(state.saving)await state.saving.catch(()=>{});
    if(token!==state.checkToken||p!==state.project)return;
    const data=await json("/api/fullpaper/check",payload({draft:p.draft}));
    if(token!==state.checkToken||p!==state.project||view!=="fullpaper")return;
    state.checkData=data;state.checkError="";state.checkPending=false;state.checkRetries=0;
    fpRenderIssues();
  }catch(error){
    if(token!==state.checkToken)return;
    const conflict=error?.status===409;
    if((conflict||state.saving||state.version!==version)&&(state.checkRetries||0)<2){
      state.checkRetries=(state.checkRetries||0)+1;
      if(state.saving)await state.saving.catch(()=>{});
      if(token===state.checkToken)fpScheduleCheck(180);
      return;
    }
    state.checkData=null;state.checkError=error?.message||"Pemeriksaan data gagal.";state.checkPending=false;
    fpRenderIssues();
  }
}
function fpLocalIssues(){
  const issues=[];
  const saved=p.methods.manuscript?.agenticSections;
  if(!saved||typeof saved!=="object"||typeof agenticSourceKey!=="function")return issues;
  const fingerprint=agenticSourceKey({pages:[p.question,JSON.stringify(p.methods.searches||[]),
    JSON.stringify(p.methods.agentic?.screening||{}),JSON.stringify(p.methods.agentic?.unavailable||{}),
    JSON.stringify(p.official_decisions||{}),JSON.stringify(p.methods.screen||{}),
    JSON.stringify(p.methods.aiAppraisal||[]),JSON.stringify(p.methods.appraisals||[]),JSON.stringify(p.methods.meta||{}),
    JSON.stringify(p.methods.graph||{}),JSON.stringify(p.methods.manuscript?.primaryEvidence||{}),
    JSON.stringify(p.cells)]},"full");
  const names={introduction:"Pendahuluan",methods:"Metode",results:"Hasil",discussion:"Pembahasan",conclusion:"Kesimpulan",abstract:"Abstrak"};
  for(const [key,savedKey] of Object.entries(saved)){
    if(!savedKey||savedKey===fingerprint)continue;
    const title=fpEnglish()?({introduction:"Introduction",methods:"Methods",results:"Results",discussion:"Discussion",conclusion:"Conclusion",abstract:"Abstract"}[key]||key):(names[key]||key);
    issues.push({code:"agentic_outdated",severity:"warning",
      message:"Bagian "+title+" ditulis Agentic dari bukti yang sudah berubah. Tinjau kembali isinya.",action:"focus_section:"+key,where:title});
  }
  return issues;
}
function fpIssueAction(issue){
  const actionName=String(issue.action||"");
  if(actionName.startsWith("insert_section:")){
    return '<button type="button" class="mini" data-fp-insert-section="'+esc(actionName.slice(15))+'">Tambahkan bagian</button>';
  }
  if(actionName.startsWith("review_claim:")){
    return '<button type="button" class="mini" data-fp-claim="'+esc(actionName.slice(13))+'">Lihat bukti</button>';
  }
  if(actionName.startsWith("focus_section:")){
    return '<button type="button" class="mini" data-fp-goto-key="'+esc(actionName.slice(14))+'">Buka bagian</button>';
  }
  if(actionName.startsWith("go:")){
    return '<button type="button" class="mini" data-a="'+esc(actionName)+'">'+esc(FP_ACTION_LABELS[actionName]||"Buka")+'</button>';
  }
  return "";
}
function fpRenderIssues(){
  const state=fpState;
  const host=$("#fp-issues"),badge=$("#fp-consistency-badge");
  if(!state||!host)return;
  const setBadge=(text,tone)=>{if(!badge)return;badge.textContent=text;badge.className="fp-badge"+(tone?" fp-"+tone:"");};
  if(state.checkError){
    host.innerHTML='<p class="notice">'+esc(state.checkError)+'</p>';
    setBadge("Gagal memeriksa","error");
  }else if(!state.checkData){
    host.innerHTML='<p class="muted thin">Memeriksa kesesuaian data…</p>';
    setBadge("Memeriksa…","");
  }else{
    const issues=fpMergedIssues();
    const counts={error:0,warning:0,info:0};
    for(const issue of issues)counts[issue.severity]=(counts[issue.severity]||0)+1;
    if(!issues.length){
      setBadge("Data konsisten","ok");
      host.innerHTML='<p class="fp-ok">Semua data konsisten: klaim, sitasi, deklarasi, dan angka tersimpan cocok dengan naskah.</p>';
    }else{
      const summary=[counts.error?counts.error+" perlu diperbaiki":"",counts.warning?counts.warning+" perlu ditinjau":"",
        counts.info?counts.info+" info":""].filter(Boolean).join(" · ");
      setBadge(counts.error?"Perlu diperbaiki":counts.warning?"Perlu ditinjau":"Info",counts.error?"error":counts.warning?"warning":"info");
      const shown=issues.slice(0,80);
      host.innerHTML='<p class="fp-issue-summary">'+esc(summary)+'</p><div class="fp-issue-list">'
        +shown.map(issue=>'<div class="fp-issue fp-sev-'+esc(issue.severity)+'"><div class="fp-issue-head"><strong>'
          +esc(FP_ISSUE_LABELS[issue.severity]||issue.severity)+'</strong>'+fpIssueAction(issue)+'</div><p>'+esc(issue.message)+'</p></div>').join("")
        +'</div>'+(issues.length>shown.length?'<p class="muted thin">'+(issues.length-shown.length)+' temuan lain belum ditampilkan.</p>':'');
    }
  }
  if(state.nav==="readiness")fpRenderNav();
  else{
    const tab=$("#fp-tab-readiness");
    if(tab){
      if(state.checkError)tab.textContent="Pemeriksaan gagal";
      else if(state.checkData){
        const issues=fpMergedIssues(),counts={error:0,warning:0};
        for(const issue of issues)if(issue.severity==="error"||issue.severity==="warning")counts[issue.severity]++;
        tab.textContent=counts.error?counts.error+" error":counts.warning?counts.warning+" tinjauan":"Siap ditinjau";
      }
    }
  }
}
function fpRunCommand(id){
  const command=FP_COMMAND_BY_ID.get(id);
  if(!command)return;
  if(!fpCommandAvailable(command)){
    notify(command.ai&&!catalog?.ai?"Aktifkan Penyedia AI di Home untuk memakai fitur ini.":"Perintah tidak tersedia dalam mode ini.");
    return;
  }
  fpCloseMenus();
  command.run();
}
function fpToolbarAction(op,element){
  if(!fpState)return;
  if(op==="save"){fpCmdSave();return;}
  if(op==="add-heading"){fpAddHeading();return;}
  if(op==="add-paragraph"){fpAddParagraph();return;}
  if(op==="cite"){fpCiteDialog();return;}
  if(op==="ai-section"){fpAiSection();return;}
  if(op==="ai-continue"){fpAiContinue();return;}
  if(op==="ai-edit"){fpAiEdit("polish");return;}
  if(op==="ai-paraphrase"){fpAiEdit("paraphrase");return;}
  if(op==="ai-summarize"){fpAiEdit("summarize");return;}
  if(op==="ai-translate"){fpAiEdit("translate");return;}
  if(op==="ai-verify"){fpVerifyClaims();return;}
  if(op==="versions"||op==="importdraft"||op==="research-exports"||op==="draft"){action(op,element);return;}
  if(op==="find-next"){fpFindStep(1);return;}
  if(op==="find-prev"){fpFindStep(-1);return;}
  if(op==="find-close"){fpCloseFind();return;}
  if(op==="find-replace"){fpReplaceCurrent();return;}
  if(op==="find-replace-all"){fpReplaceAll();return;}
  if(op==="view.nav"){fpToggleNav();return;}
  if(op==="view.sidebar"){fpToggleSidebar();return;}
  if(op==="view.focus"){fpToggleFocus();return;}
  if(op==="view.zen"){fpToggleZen();return;}
}
function fpCmdSave(){
  if(!fpState?.editable)return;
  fpSaveNow(true).then(()=>notify("Fullpaper tersimpan.")).catch(()=>{});
}
function fpPrint(){
  fpCloseMenus();
  setTimeout(()=>window.print(),40);
}
function fpCmdExport(format){
  if(pending&&fpState?.editable){
    fpSaveNow(false).then(()=>action("export:"+format)).catch(error=>notify(error?.message||"Gagal menyimpan sebelum ekspor."));
    return;
  }
  action("export:"+format);
}
function fpCmdOtherExports(){
  if(pending&&fpState?.editable){fpSaveNow(false).then(()=>action("research-exports")).catch(error=>notify(error?.message||"Gagal menyimpan."));return;}
  action("research-exports");
}
function fpCmdImport(){
  if(pending&&fpState?.editable){fpSaveNow(false).then(()=>action("importdraft")).catch(error=>notify(error?.message||"Gagal menyimpan."));return;}
  action("importdraft");
}
function fpCmdManuscript(){action("go:draft");}
function fpCmdVersions(){action("versions");}
function fpCmdConsistency(){
  if(!fpState)return;
  if(fpState.view.zen)fpState.view.zen=false;
  if(fpState.view.focus)fpState.view.focus=false;
  if(fpState.view.side===false)fpState.view.side=true;
  fpSaveView();fpApplyView();
  $("#fp-issues")?.scrollIntoView({block:"nearest",behavior:"smooth"});
  fpRunCheck();
}
function fpSetZoom(value){
  if(!fpState)return;
  fpState.view.zoom=FP_ZOOMS.includes(Number(value))?Number(value):100;
  fpSaveView();fpApplyView();
}
function fpZoomStep(direction){
  if(!fpState)return;
  const current=FP_ZOOMS.indexOf(Number(fpState.view.zoom)||100);
  const index=Math.max(0,Math.min(FP_ZOOMS.length-1,(current<0?FP_ZOOMS.indexOf(100):current)+direction));
  fpSetZoom(FP_ZOOMS[index]);
  notify("Zoom "+fpState.view.zoom+"%");
}
function fpToggleNav(){
  if(!fpState)return;
  fpState.view.navOpen=fpState.view.navOpen===false;
  if(fpState.view.navOpen&&fpState.view.focus)fpState.view.focus=false;
  fpSaveView();fpApplyView();
}
function fpToggleSidebar(){
  if(!fpState)return;
  fpState.view.side=fpState.view.side===false;
  if(fpState.view.side&&fpState.view.focus)fpState.view.focus=false;
  fpSaveView();fpApplyView();
}
function fpToggleFocus(){
  if(!fpState)return;
  fpState.view.focus=!fpState.view.focus;
  fpSaveView();fpApplyView();
  notify(fpState.view.focus?"Mode fokus aktif. Tekan lagi untuk menampilkan panel.":"Mode fokus ditutup.");
}
function fpToggleZen(){
  if(!fpState)return;
  fpState.view.zen=!fpState.view.zen;
  if(fpState.view.zen)fpState.view.focus=false;
  fpSaveView();fpApplyView();
  notify(fpState.view.zen?"Layar penuh aktif. Semua panel sekitar ditutup; tekan Esc untuk kembali.":"Layar penuh ditutup.");
}
function fpExitZen(){
  if(!fpState?.view?.zen)return;
  fpState.view.zen=false;
  fpSaveView();fpApplyView();
  notify("Layar penuh ditutup.");
}
function fpCleanupZen(){
  document.body.classList.remove("fp-zen");
  if(fpState?.view?.zen){fpState.view.zen=false;fpSaveView();}
}
function fpSetBlockType(type,force=false){
  if(!fpState?.editable)return;
  const index=fpState.active;
  const block=index!=null?fpState.blocks[index]:null;
  if(!block)return notify("Pilih blok teks terlebih dahulu.");
  const next=force?type:(block.type===type?"p":type);
  if(block.type===next)return;
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  const offset=element?fpCaretOffset(element):null;
  fpRecordUndo();fpEndTyping();
  block.type=next;
  if(next==="h")block.text=block.text.replace(/\n+/g," ").trim();
  if(next==="h"||next==="quote"||next==="li"||next==="ol")delete block.align;
  if(next!=="li"&&next!=="ol")delete block.indent;
  fpFinishBlocksChange();
  fpFocusBlock(index,offset!=null?"start":"end");
  const refreshed=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  if(refreshed&&offset!=null)fpSetCaretOffset(refreshed,Math.min(offset,refreshed.textContent.length));
}
function fpApplyAlign(align){
  if(!fpState?.editable)return;
  const index=fpState.active;
  const block=index!=null?fpState.blocks[index]:null;
  if(!block)return notify("Pilih paragraf yang ingin diratakan.");
  if(block.type!=="p")return notify("Perataan teks berlaku untuk paragraf. Ubah ke teks biasa terlebih dahulu.");
  const next=align==="left"?"":align;
  if((block.align||"")===next)return;
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  const offset=element?fpCaretOffset(element):null;
  fpRecordUndo();fpEndTyping();
  if(next)block.align=next;else delete block.align;
  fpFinishBlocksChange();
  fpFocusBlock(index,"end");
  const refreshed=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  if(refreshed&&offset!=null)fpSetCaretOffset(refreshed,Math.min(offset,refreshed.textContent.length));
}
function fpIndentStep(delta){
  if(!fpState?.editable)return;
  const index=fpState.active;
  const block=index!=null?fpState.blocks[index]:null;
  if(!block)return notify("Pilih item daftar terlebih dahulu.");
  if(block.type!=="li"&&block.type!=="ol")return notify("Indentasi berlaku untuk item daftar. Jadikan daftar poin atau bernomor terlebih dahulu.");
  const current=Math.min(2,Number(block.indent)||0);
  const next=Math.max(0,Math.min(2,current+delta));
  if(next===current)return notify(delta>0?"Indentasi sudah di tingkat maksimal.":"Item sudah berada di tingkat terluar.");
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  const offset=element?fpCaretOffset(element):null;
  fpRecordUndo();fpEndTyping();
  if(next)block.indent=next;else delete block.indent;
  fpFinishBlocksChange();
  fpFocusBlock(index,"end");
  const refreshed=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  if(refreshed&&offset!=null)fpSetCaretOffset(refreshed,Math.min(offset,refreshed.textContent.length));
}
const FP_INLINE_STYLE_TAGS={
  b:"font-weight:bold",strong:"font-weight:bold",
  i:"font-style:italic",em:"font-style:italic",
  u:"text-decoration:underline",
  s:"text-decoration:line-through",strike:"text-decoration:line-through",del:"text-decoration:line-through",
  sup:"vertical-align:super",sub:"vertical-align:sub",
  mark:"background-color:#fff3a3",
};
function fpFlattenInline(block,tags){
  for(const [tag,style] of Object.entries(tags)){
    for(const element of [...block.querySelectorAll(tag)]){
      const span=document.createElement("span");
      span.setAttribute("style",style);
      while(element.firstChild)span.appendChild(element.firstChild);
      element.replaceWith(span);
    }
  }
}
function fpRestoreSelection(root,offsets,selection){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const range=document.createRange();
  let node,seen=0,startNode=null,startOffset=0,endNode=null,endOffset=0;
  while((node=walker.nextNode())){
    const length=node.nodeValue.length;
    if(!startNode&&offsets.start<=seen+length){
      startNode=node;startOffset=offsets.start-seen;
    }
    if(offsets.end<=seen+length){
      if(!startNode){startNode=node;startOffset=offsets.start-seen;}
      endNode=node;endOffset=offsets.end-seen;
      break;
    }
    seen+=length;
  }
  if(!startNode||!endNode){fpSetCaretOffset(root,offsets.end);return;}
  range.setStart(startNode,Math.max(0,Math.min(startNode.nodeValue.length,startOffset)));
  range.setEnd(endNode,Math.max(0,Math.min(endNode.nodeValue.length,endOffset)));
  selection.removeAllRanges();selection.addRange(range);
}
function fpSelectedBlocks(range,host){
  return [...host.querySelectorAll(".fp-block")].filter(block=>{
    try{return range.intersectsNode(block);}catch(error){return false;}
  });
}
function fpPruneEmptyInline(root){
  if(!root)return;
  for(const element of [...root.querySelectorAll("strong,em,u,s,sup,sub,mark,span,b,i")]){
    if(!element.textContent&&!element.querySelector("br,img"))element.remove();
  }
}
function fpApplyInline(commandId){
  if(!fpState?.editable)return;
  const commands={"format.bold":"bold","format.italic":"italic","format.underline":"underline",
    "format.strike":"strikeThrough","format.superscript":"superscript","format.subscript":"subscript"};
  const highlight=commandId==="format.highlight";
  const command=commands[commandId];
  if(!command&&!highlight)return;
  const selection=window.getSelection();
  if(!selection||!selection.rangeCount||selection.isCollapsed){
    notify("Pilih teks yang ingin diformat.");return;
  }
  const host=$("#fp-blocks");
  if(!host?.contains(selection.anchorNode)||!host.contains(selection.focusNode)){
    notify("Pilih teks di dalam naskah.");return;
  }
  const states=highlight?fpSelectionInlineState():{};
  fpEndTyping();
  if(highlight&&states["format.highlight"]){
    const offsets=fpSelectionOffsets(host,selection);
    for(const block of fpSelectedBlocks(selection.getRangeAt(0),host))fpFlattenInline(block,{mark:"background-color:#fff3a3"});
    fpRestoreSelection(host,offsets,selection);
    try{document.execCommand("styleWithCSS",false,true);}catch(error){}
    document.execCommand("hiliteColor",false,"transparent");
    fpPruneEmptyInline(host);
    fpSyncBlocksFromDom();
    fpState.inTyping=false;
    fpUpdateFormatState();
    return;
  }
  try{document.execCommand("styleWithCSS",false,true);}catch(error){}
  if(highlight)document.execCommand("hiliteColor",false,"#fff3a3");
  else document.execCommand(command,false,null);
  fpSyncBlocksFromDom();
  fpState.inTyping=false;
  fpUpdateFormatState();
}
function fpRangeBetween(block,start,end){
  const range=document.createRange();
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
  let node,seen=0,started=false,ended=false;
  while((node=walker.nextNode())){
    const length=node.nodeValue.length;
    if(!started&&start<=seen+length){
      range.setStart(node,Math.max(0,start-seen));
      started=true;
    }
    if(started&&end<=seen+length){
      range.setEnd(node,Math.max(0,end-seen));
      ended=true;break;
    }
    seen+=length;
  }
  if(!started||!ended)range.selectNodeContents(block);
  return range;
}
function fpMarkupBetween(block,start,end){
  if(end<=start)return "";
  const range=fpRangeBetween(block,start,end);
  if(range.collapsed)return "";
  const box=document.createElement("div");
  box.appendChild(range.cloneContents());
  return fpDomMarkup(box);
}
function fpClearInlineFormat(){
  if(!fpState?.editable)return;
  const selection=window.getSelection();
  if(!selection||!selection.rangeCount||selection.isCollapsed){
    notify("Pilih teks yang formatnya ingin dihapus.");return;
  }
  const host=$("#fp-blocks");
  if(!host?.contains(selection.anchorNode)||!host.contains(selection.focusNode)){
    notify("Pilih teks di dalam naskah.");return;
  }
  const offsets=fpSelectionOffsets(host,selection);
  const updates=[];
  for(const block of fpSelectedBlocks(selection.getRangeAt(0),host)){
    const index=Number(block.dataset.i);
    const model=fpState.blocks[index];
    if(!model)continue;
    const blockStart=fpPointOffset(host,block,0);
    const length=fpTextLength(block);
    const start=Math.max(0,Math.min(length,offsets.start-blockStart));
    const end=Math.max(0,Math.min(length,offsets.end-blockStart));
    if(end<=start)continue;
    const before=start>0?fpMarkupBetween(block,0,start):"";
    const selected=fpMarkupBetween(block,start,end);
    const after=end<length?fpMarkupBetween(block,end,length):"";
    if(!selected&&!before&&!after)continue;
    const next=fpNormalizeBlockText(model.type,before+fpPlainInline(selected)+after);
    if(next!==model.text)updates.push({model,next});
  }
  if(!updates.length){fpUpdateFormatState();return;}
  fpRecordUndo();
  fpEndTyping();
  for(const update of updates)update.model.text=update.next;
  fpFinishBlocksChange();
  host.focus({preventScroll:true});
  fpRestoreSelection(host,offsets,selection);
  fpState.inTyping=false;
  fpUpdateFormatState();
}
function fpSelectionInlineState(){
  const selection=window.getSelection();
  if(!selection||!selection.rangeCount)return {};
  const range=selection.getRangeAt(0);
  let anchor=selection.anchorNode;
  if(!range.collapsed){
    const host=$("#fp-blocks");
    if(host){
      const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
      let node;
      while((node=walker.nextNode())){
        if(!node.nodeValue.length)continue;
        const start=node===range.startContainer?range.startOffset:0;
        const end=node===range.endContainer?range.endOffset:node.nodeValue.length;
        if(range.intersectsNode(node)&&end>start){anchor=node;break;}
      }
    }
  }
  let element=anchor?.nodeType===1?anchor:anchor?.parentElement;
  const block=element?.closest?.(".fp-block");
  if(!block)return {};
  let bold=false,italic=false,underline=false,strike=false,sup=false,sub=false,mark=false;
  let current=element;
  while(current&&current!==block.parentElement){
    const tag=current.tagName?.toLowerCase();
    if(tag==="b"||tag==="strong")bold=true;
    if(tag==="i"||tag==="em")italic=true;
    if(tag==="u")underline=true;
    if(tag==="s"||tag==="strike"||tag==="del")strike=true;
    if(tag==="sup")sup=true;
    if(tag==="sub")sub=true;
    if(tag==="mark")mark=true;
    const style=(current.getAttribute?.("style")||"").toLowerCase();
    if(/font-weight\s*:\s*(bold|[6-9]00)/.test(style))bold=true;
    if(/font-style\s*:\s*italic/.test(style))italic=true;
    if(/text-decoration[^;]*underline/.test(style))underline=true;
    if(/text-decoration[^;]*line-through/.test(style))strike=true;
    if(/vertical-align\s*:\s*super/.test(style))sup=true;
    if(/vertical-align\s*:\s*sub/.test(style))sub=true;
    const background=/background(?:-color)?\s*:\s*([^;]+)/.exec(style);
    if(background&&!/transparent|none|rgba\([^)]*,\s*0(?:\.0+)?\s*\)/.test(background[1]))mark=true;
    current=current.parentElement;
  }
  return {"format.bold":bold,"format.italic":italic,"format.underline":underline,"format.strike":strike,
    "format.superscript":sup,"format.subscript":sub,"format.highlight":mark};
}
function fpUpdateFormatState(){
  if(!fpState)return;
  const active=fpState.blocks[fpState.active];
  const styleSelect=$("#fp-style-select");
  if(styleSelect)styleSelect.value=active?.type==="h"?"h":active?.type==="quote"?"quote":"p";
  const states=fpSelectionInlineState();
  for(const id of ["format.bold","format.italic","format.underline","format.strike","format.superscript","format.subscript","format.highlight"]){
    const button=document.querySelector('#fp-shell [data-fp-cmd="'+id+'"]');
    if(!button)continue;
    const on=!!states[id];
    button.classList.toggle("on",on);button.setAttribute("aria-pressed",String(on));
  }
  for(const [id,type] of [["format.bullet","li"],["format.numbered","ol"],["format.quote","quote"]]){
    const button=document.querySelector('#fp-shell [data-fp-cmd="'+id+'"]');
    if(!button)continue;
    const on=active?.type===type;
    button.classList.toggle("on",on);button.setAttribute("aria-pressed",String(on));
  }
  const align=active?.type==="p"?(active.align||"left"):"";
  for(const [id,value] of [["format.alignLeft","left"],["format.alignCenter","center"],["format.alignRight","right"],["format.alignJustify","justify"]]){
    const button=document.querySelector('#fp-shell [data-fp-cmd="'+id+'"]');
    if(!button)continue;
    const on=align===value;
    button.classList.toggle("on",on);button.setAttribute("aria-pressed",String(on));
  }
}
function fpToggleMenu(id){
  const button=document.querySelector('#fp-shell [data-fp-menu="'+id+'"]');
  const panel=document.querySelector('#fp-shell [data-fp-menu-panel="'+id+'"]');
  if(!button||!panel)return;
  const open=!panel.hidden;
  fpCloseMenus();
  if(!open){panel.hidden=false;button.setAttribute("aria-expanded","true");}
}
function fpCloseMenus(){
  document.querySelectorAll("#fp-shell [data-fp-menu-panel]").forEach(panel=>{panel.hidden=true;});
  document.querySelectorAll("#fp-shell [data-fp-menu]").forEach(button=>{button.setAttribute("aria-expanded","false");});
}
function fpPaletteCommands(query){
  const needle=String(query||"").trim().toLowerCase();
  return FP_COMMANDS.filter(command=>fpCommandAvailable(command)
    &&(!needle||[command.label,command.id,command.group].join(" ").toLowerCase().includes(needle))).slice(0,40);
}
function fpOpenPalette(){
  const backdrop=$("#fp-palette");
  if(!backdrop||!fpState)return;
  fpCloseMenus();
  const host=$("#fp-blocks"),selection=window.getSelection();
  if(host&&selection&&selection.rangeCount&&host.contains(selection.anchorNode)&&host.contains(selection.focusNode)){
    try{fpState.paletteSelection={offsets:fpSelectionOffsets(host,selection),active:fpState.active};}
    catch(error){fpState.paletteSelection=null;}
  }else fpState.paletteSelection=null;
  backdrop.hidden=false;
  const input=$("#fp-palette-input");
  if(input){input.value="";input.focus();}
  fpRenderPalette("");
}
function fpClosePalette(){
  const backdrop=$("#fp-palette");
  if(backdrop)backdrop.hidden=true;
  const saved=fpState?.paletteSelection;
  if(fpState)fpState.paletteSelection=null;
  if(!saved||!fpState?.editable)return;
  const host=$("#fp-blocks");
  if(!host)return;
  host.focus({preventScroll:true});
  try{fpRestoreSelection(host,saved.offsets,window.getSelection());}catch(error){}
  if(saved.active!=null)fpState.active=saved.active;
  fpUpdateActiveContext();
  fpUpdateFormatState();
}
function fpPaletteHighlight(){
  document.querySelectorAll("#fp-palette-list .fp-palette-item").forEach((item,index)=>{
    item.classList.toggle("on",index===(fpState?.paletteIndex||0));
  });
}
function fpRenderPalette(query){
  const host=$("#fp-palette-list");
  if(!host||!fpState)return;
  const list=fpPaletteCommands(query);
  fpState.palette=list.map(command=>command.id);
  fpState.paletteIndex=0;
  host.innerHTML=list.length
    ?list.map(command=>'<button type="button" class="fp-palette-item" data-fp-cmd="'+esc(command.id)+'"><span>'
      +esc(command.label)+'</span>'+(command.shortcut?'<kbd>'+esc(command.shortcut)+'</kbd>':"")+'</button>').join("")
    :'<p class="muted thin">Tidak ada perintah yang cocok.</p>';
  fpPaletteHighlight();
}
function fpOpenFind(){
  if(!fpState)return;
  const bar=$("#fp-findbar");
  if(!bar)return;
  fpCloseMenus();
  fpState.find.open=true;
  bar.hidden=false;
  const input=$("#fp-find-query");
  if(input){
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed&&!input.value){
      const anchor=selection.anchorNode;
      const element=anchor?.nodeType===1?anchor:anchor?.parentElement;
      if(element?.closest?.(".fp-block"))input.value=selection.toString().slice(0,200);
    }
    input.focus();input.select();
  }
  fpState.find.query=input?.value||"";
  fpUpdateFind(true);
}
function fpCloseFind(){
  if(!fpState)return;
  fpState.find.open=false;fpState.find.matches=[];fpState.find.index=-1;
  const bar=$("#fp-findbar");if(bar)bar.hidden=true;
  try{if(window.CSS?.highlights)CSS.highlights.delete("fp-find");}catch(error){}
  try{if(window.CSS?.highlights)CSS.highlights.delete("fp-find-current");}catch(error){}
  fpUpdateFindUi(false);
}
function fpFindMatchesInText(text,query){
  const hay=String(text||"").toLowerCase(),needle=String(query||"").toLowerCase();
  const matches=[];
  if(!needle)return matches;
  let position=0;
  while((position=hay.indexOf(needle,position))>=0){
    matches.push({start:position,end:position+needle.length});
    position+=Math.max(1,needle.length);
  }
  return matches;
}
function fpFindAll(query){
  const results=[];
  if(!query)return results;
  document.querySelectorAll("#fp-blocks .fp-block").forEach(element=>{
    const text=element.textContent||"";
    for(const match of fpFindMatchesInText(text,query)){
      results.push({el:element,start:match.start,end:match.end});
    }
  });
  return results;
}
function fpRangeFromOffsets(element,start,end){
  const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
  const nodes=[];let total=0,node;
  while((node=walker.nextNode())){
    const length=node.nodeValue.length;
    if(!length)continue;
    nodes.push({node,start:total,end:total+length});
    total+=length;
  }
  const range=document.createRange();
  if(!nodes.length){range.selectNodeContents(element);range.collapse(false);return range;}
  const startPart=nodes.find(part=>start>=part.start&&start<part.end)
    ||[...nodes].reverse().find(part=>start===part.end)||nodes[0];
  const endPart=nodes.find(part=>end>part.start&&end<=part.end)
    ||[...nodes].reverse().find(part=>end>=part.start&&end<=part.end)||nodes[nodes.length-1];
  try{range.setStart(startPart.node,Math.max(0,Math.min(startPart.node.nodeValue.length,start-startPart.start)));}catch(error){}
  try{range.setEnd(endPart.node,Math.max(0,Math.min(endPart.node.nodeValue.length,end-endPart.start)));}catch(error){}
  if(range.collapsed&&(start<end)){range.selectNodeContents(element);range.collapse(false);}
  return range;
}
function fpScrollToFindMatch(match){
  if(!match?.el)return;
  const rect=match.el.getBoundingClientRect();
  const padding=180;
  if(rect.top<padding||rect.bottom>window.innerHeight-padding){
    match.el.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  }
}
function fpHighlightFind(){
  const f=fpState?.find;
  if(!f||!window.CSS?.highlights||typeof Highlight==="undefined")return;
  const ranges=[];
  for(const match of f.matches){
    const range=fpRangeFromOffsets(match.el,match.start,match.end);
    if(!range.collapsed)ranges.push(range);
  }
  try{
    if(ranges.length)CSS.highlights.set("fp-find",new Highlight(...ranges));
    else CSS.highlights.delete("fp-find");
    const current=f.matches[f.index];
    if(current){
      const range=fpRangeFromOffsets(current.el,current.start,current.end);
      CSS.highlights.set("fp-find-current",new Highlight(range));
    }else CSS.highlights.delete("fp-find-current");
  }catch(error){}
}
function fpUpdateFindUi(scrollToCurrent=true){
  if(!fpState)return;
  const f=fpState.find;
  const count=$("#fp-find-count");
  if(count)count.textContent=f.matches.length?((f.index>=0?f.index+1:0)+"/"+f.matches.length):"0/0";
  fpHighlightFind();
  if(scrollToCurrent&&f.index>=0&&f.matches[f.index])fpScrollToFindMatch(f.matches[f.index]);
}
function fpUpdateFind(scrollToCurrent=true){
  if(!fpState)return;
  const f=fpState.find;
  const query=$("#fp-find-query")?.value??f.query;
  f.query=query;
  f.matches=fpFindAll(query);
  if(f.matches.length){f.index=Math.max(0,Math.min(f.index<0?0:f.index,f.matches.length-1));}
  else f.index=-1;
  fpUpdateFindUi(scrollToCurrent);
}
function fpFindStep(delta){
  if(!fpState)return;
  const f=fpState.find;
  if(!f.matches.length){fpUpdateFind(true);if(!f.matches.length)return;}
  f.index=(f.index+delta+f.matches.length)%f.matches.length;
  fpUpdateFindUi(true);
}
function fpReplaceDomRange(element,start,end,replacement){
  const range=fpRangeFromOffsets(element,start,end);
  if(range.collapsed)return false;
  range.deleteContents();
  if(replacement){
    const node=document.createTextNode(replacement);
    range.insertNode(node);
    element.normalize();
  }
  return true;
}
function fpReplaceCurrent(){
  if(!fpState?.editable)return;
  const f=fpState.find;
  if(!f.matches.length){notify("Tidak ada hasil untuk diganti.");return;}
  if(f.index<0)f.index=0;
  const match=f.matches[f.index];
  const replacement=String($("#fp-find-replace")?.value??f.replace??"");
  f.replace=replacement;
  if(!fpReplaceDomRange(match.el,match.start,match.end,replacement))return;
  fpEndTyping();fpBlockInput(match.el);fpState.inTyping=false;
  fpUpdateFind(false);
  if(f.matches.length)f.index=Math.min(f.index,f.matches.length-1);
  fpUpdateFindUi(true);
}
function fpReplaceAll(){
  if(!fpState?.editable)return;
  const f=fpState.find;
  const query=f.query;
  if(!query||!f.matches.length){notify("Tidak ada hasil untuk diganti.");return;}
  const replacement=String($("#fp-find-replace")?.value??f.replace??"");
  f.replace=replacement;
  const blocks=[...new Set(f.matches.map(match=>match.el))];
  let replaced=0;
  fpEndTyping();
  fpRecordUndo();
  fpState.suppressUndo=true;
  try{
    for(const element of blocks){
      const matches=fpFindMatchesInText(element.textContent||"",query);
      for(let index=matches.length-1;index>=0;index--){
        if(fpReplaceDomRange(element,matches[index].start,matches[index].end,replacement))replaced++;
      }
      if(matches.length)fpBlockInput(element);
    }
  }finally{fpState.suppressUndo=false;fpState.inTyping=false;}
  fpUpdateFind(false);
  notify(replaced+" kemunculan diganti.");
}
function fpAddHeading(){
  if(!fpState?.editable)return;
  const outline=fpOutlineHeadings();
  modal("Judul bagian",'<form id="fp-heading-form" class="stack"><label>Nama bagian'
    +'<input name="title" required maxlength="120" list="fp-heading-options" placeholder="Misalnya, Pembahasan">'
    +'<datalist id="fp-heading-options">'+outline.map(item=>'<option value="'+esc(item)+'">').join("")+'</datalist></label>'
    +'<p class="muted thin">Bagian baru ditambahkan di akhir naskah. Kamu dapat memindahkan paragraf setelahnya.</p>'
    +'<div class="actions"><button class="primary" type="submit">Tambahkan judul</button>'+btn("Tutup","close")+'</div></form>');
  const form=$("#fp-heading-form");
  form.onsubmit=event=>{
    event.preventDefault();
    const title=form.elements.title.value.replace(/^#+\s*/,"").trim();
    if(!title)return notify("Masukkan nama bagian.");
    fpInsertSection(title);
    dialog.close();
  };
  form.elements.title.focus();
}
function fpAddParagraph(){
  if(!fpState?.editable)return;
  const blocks=fpState.blocks;
  const index=fpState.active==null||!blocks[fpState.active]?blocks.length-1:fpState.active;
  const insertAt=index+1;
  fpRecordUndo();fpEndTyping();
  blocks.splice(insertAt,0,{type:"p",text:""});
  fpState.active=insertAt;
  fpFinishBlocksChange();
  fpFocusBlock(insertAt,"start");
}
function fpInsertSection(heading){
  if(!fpState?.editable)return;
  const title=String(heading||"").replace(/^#+\s*/,"").trim();
  if(!title)return;
  const existing=fpState.blocks.findIndex(block=>block.type==="h"&&fpHeadingKey(block.text)===fpHeadingKey(title));
  if(existing>=0){fpFocusBlock(existing);return;}
  fpRecordUndo();fpEndTyping();
  fpState.blocks.push({type:"h",text:title},{type:"p",text:""});
  const paragraphIndex=fpState.blocks.length-1;
  fpState.active=paragraphIndex;
  fpFinishBlocksChange();
  fpFocusBlock(paragraphIndex,"start");
  fpScheduleCheck(50);
}
function fpCaretOffset(element){
  const range=window.getSelection()?.rangeCount?window.getSelection().getRangeAt(0):null;
  if(!range||!element.contains(range.startContainer))return null;
  const before=document.createRange();
  before.selectNodeContents(element);
  before.setEnd(range.startContainer,range.startOffset);
  return before.toString().replace(/\u00a0/g," ").length;
}
function fpSetCaretOffset(element,offset){
  const length=element.textContent.replace(/\u00a0/g," ").length;
  const target=Math.max(0,Math.min(offset,length));
  const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
  const range=document.createRange();
  let node,seen=0,placed=false;
  while((node=walker.nextNode())){
    const nodeLength=node.nodeValue.length;
    if(seen+nodeLength>=target){
      range.setStart(node,Math.max(0,Math.min(nodeLength,target-seen)));
      range.collapse(true);
      placed=true;
      break;
    }
    seen+=nodeLength;
  }
  if(!placed){
    range.selectNodeContents(element);
    range.collapse(false);
  }
  const selection=window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
function fpInsertAtActive(text,caret=null){
  if(!fpState?.editable)return;
  let index=caret?.index??fpState.active;
  const blocks=fpState.blocks;
  if(index==null||!blocks[index])index=blocks.length-1;
  fpRecordUndo();fpEndTyping();
  if(!blocks[index]||blocks[index].type==="h"){
    const after=blocks[index]?.type==="h"?index+1:blocks.length;
    blocks.splice(after,0,{type:"p",text:""});
    fpDrawBlocks();
    index=after;
  }
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  const host=$("#fp-blocks");
  if(!element||!host)return;
  fpState.active=index;
  host.focus({preventScroll:true});
  const selection=window.getSelection();
  fpState.suppressUndo=true;
  try{
    if(caret!==null&&caret.index===index){
      fpSetCaretOffset(element,caret.start);
      document.execCommand("insertText",false,text);
    }else if(selection&&selection.rangeCount&&!selection.isCollapsed&&element.contains(selection.getRangeAt(0).anchorNode)){
      document.execCommand("insertText",false,text);
    }else{
      fpSetCaretOffset(element,element.textContent.length);
      document.execCommand("insertText",false,text);
    }
    fpBlockInput(element);
  }finally{fpState.suppressUndo=false;fpState.inTyping=false;}
  fpFocusBlock(index,"end");
  fpUpdateActiveContext();
}
function fpCiteAuthors(paper){
  if(paper?.authors)return paper.authors;
  return (paper?.author_names||[]).map(author=>author.family
    ?[author.family,author.given].filter(Boolean).join(", ")
    :(author.literal||author.name||"")).filter(Boolean).join("; ");
}
function fpEligibleCitationPapers(){
  const excluded=new Set([...(p.official_exclusions||[]),...Object.keys(p.methods.duplicateRecords||{})]);
  return (p.papers||[]).filter(paper=>paper.role!=="example"&&!excluded.has(paper.id));
}
function fpCitationStyles(){
  return typeof LIB_STYLES!=="undefined"?LIB_STYLES:[["existing","Litreva (gaya bawaan)"],["apa","APA 7"],
    ["vancouver","Vancouver"],["harvard","Harvard"],["ieee","IEEE"],["mla","MLA 9"],["chicago","Chicago (author-date)"]];
}
function fpCitationStyleDefault(){
  const styles=fpCitationStyles();
  return [p.methods?.library?.preferredStyle,p.citation_style,"apa"].find(style=>styles.some(([key])=>key===style))||"apa";
}
function fpCitationIdsInDraft(draft){
  const ids=[];
  const pattern=/\[@([A-Za-z0-9_-]+(?:;[A-Za-z0-9_-]+)*)\]/g;
  let match;
  while((match=pattern.exec(String(draft||"")))){
    for(const id of match[1].split(";"))if(!ids.includes(id))ids.push(id);
  }
  return ids;
}
async function fpEnsureLookupSaved(){
  if(!pending)return;
  if(fpState?.editable)await fpSaveNow(false);
  else await save();
}
function fpCiteLookup(ids,mode,style,ordered){
  return json("/api/library/cite",payload({paper_ids:ids,style,mode,ordered_ids:ordered||ids}));
}
function fpCopyText(text,label="Disalin ke clipboard."){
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
function fpDownloadText(name,text,type="text/plain;charset=utf-8"){
  if(typeof reviewDownload==="function"){reviewDownload(name,text,type);return;}
  const blob=new Blob([text],{type});
  const link=document.createElement("a");
  link.href=URL.createObjectURL(blob);
  link.download=name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function fpInsertLibraryQuote(paperId,annotationIndex){
  if(!fpState?.editable)return false;
  const paper=(p.papers||[]).find(item=>item.id===paperId);
  const annotations=Array.isArray(paper?.annotations)?paper.annotations:[];
  const annotation=annotations[Number(annotationIndex)];
  if(!paper||!annotation)return false;
  const quote=String(annotation.quote||"").replace(/\s+/g," ").trim();
  if(!quote)return false;
  const text="“"+quote+"” [@"+paper.id+"]";
  const blocks=fpState.blocks;
  fpRecordUndo();fpEndTyping();
  let index=fpState.active;
  if(index==null||!blocks[index])index=blocks.length-1;
  const insertAt=Math.max(0,index+1);
  blocks.splice(insertAt,0,{type:"quote",text});
  let focusIndex=insertAt+1;
  if(focusIndex>=blocks.length||blocks[focusIndex]?.type==="h"){
    blocks.splice(focusIndex,0,{type:"p",text:""});
  }
  fpState.active=focusIndex;
  fpFinishBlocksChange();
  fpFocusBlock(focusIndex,"start");
  fpScheduleCheck(80);
  return true;
}
function fpCiteDialog(){
  if(!fpState?.editable)return;
  const activeBlock=document.querySelector('#fp-blocks .fp-block[data-i="'+fpState.active+'"]');
  const offset=fpState.active!=null&&activeBlock?fpCaretOffset(activeBlock):null;
  const caret=offset!=null?{index:fpState.active,start:offset}:null;
  const papers=fpEligibleCitationPapers();
  if(!papers.length){notify("Tambahkan sumber bukti ke pustaka terlebih dahulu.");return;}
  const collator=(left,right)=>String(left||"").localeCompare(String(right||""),"id",{sensitivity:"base",numeric:true});
  const collections=Object.keys(p.methods.collections||{}).sort(collator);
  const tags=[...new Set(papers.flatMap(paper=>paper.tags||[]))].sort(collator);
  const readingLabels=typeof LIB_READING!=="undefined"?LIB_READING:{unread:"Belum dibaca",reading:"Sedang dibaca",read:"Sudah dibaca"};
  const styles=fpCitationStyles();
  modal("Sisipkan sitasi",'<div class="stack lib-cite-modal">'
    +'<div class="lib-advanced-grid">'
      +'<label>Cari referensi<input id="fp-cite-search" type="search" placeholder="Judul, penulis, tahun, tag"></label>'
      +'<label>Koleksi<select id="fp-cite-collection"><option value="">Semua koleksi</option>'
        +collections.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join("")+'</select></label>'
      +'<label>Tag<select id="fp-cite-tag"><option value="">Semua tag</option>'
        +tags.map(tag=>'<option value="'+esc(tag)+'">'+esc(tag)+'</option>').join("")+'</select></label>'
      +'<label>Status baca<select id="fp-cite-reading"><option value="">Semua status</option>'
        +'<option value="unread">'+esc(readingLabels.unread)+'</option>'
        +'<option value="reading">'+esc(readingLabels.reading)+'</option>'
        +'<option value="read">'+esc(readingLabels.read)+'</option></select></label>'
    +'</div>'
    +'<div class="lib-cite-tools"><strong id="fp-cite-count">0 dipilih</strong>'
      +'<button type="button" class="btn mini" id="fp-cite-clear">Kosongkan pilihan</button></div>'
    +'<div id="fp-cite-selected" class="lib-chiprow" aria-live="polite"></div>'
    +'<div id="fp-cite-list" class="lib-modal-papers long"></div>'
    +'<div class="lib-form-grid"><label>Gaya sitasi<select id="fp-cite-style">'
      +styles.map(([key,label])=>'<option value="'+esc(key)+'"'+(key===fpCitationStyleDefault()?" selected":"")+'>'+esc(label)+'</option>').join("")
      +'</select></label><div><span class="muted thin">Urutan sitasi mengikuti urutan referensi kamu centang.</span></div></div>'
    +'<div class="lib-cite-grid">'
      +'<div><strong class="thin">Pratinjau sitasi</strong><pre id="fp-cite-preview" class="lib-cite-box" aria-live="polite">Pilih referensi…</pre></div>'
      +'<div><strong class="thin">Daftar pustaka</strong><pre id="fp-cite-bib" class="lib-cite-box" aria-live="polite">Pilih referensi…</pre></div>'
    +'</div>'
    +'<p class="muted thin">Sitasi tertaut [@id] diselesaikan menjadi gaya sitasi saat ekspor Word atau PDF.</p>'
    +'<div class="actions"><button type="button" class="primary" id="fp-cite-insert" disabled>Sisipkan sitasi</button>'
      +'<button type="button" class="btn" data-a="close">Tutup</button></div></div>');
  const search=$("#fp-cite-search"),collection=$("#fp-cite-collection"),tagFilter=$("#fp-cite-tag"),
    readingFilter=$("#fp-cite-reading"),list=$("#fp-cite-list"),selectedHost=$("#fp-cite-selected"),
    countLabel=$("#fp-cite-count"),preview=$("#fp-cite-preview"),bib=$("#fp-cite-bib"),
    styleSelect=$("#fp-cite-style"),insertButton=$("#fp-cite-insert");
  const selected=[];
  let previewToken=0;
  const loadPreview=async()=>{
    const current=++previewToken;
    if(!selected.length){preview.textContent="Pilih referensi…";bib.textContent="Pilih referensi…";return;}
    preview.textContent="Memuat…";bib.textContent="Memuat…";
    try{
      await fpEnsureLookupSaved();
      const style=styleSelect.value;
      const [citation,references]=await Promise.all([
        fpCiteLookup(selected,"citation",style,selected),
        fpCiteLookup(selected,"bibliography",style,selected)
      ]);
      if(current!==previewToken||!preview.isConnected)return;
      preview.textContent=citation.text||"—";
      bib.textContent=references.text||"—";
    }catch(error){
      if(current!==previewToken||!preview.isConnected)return;
      preview.textContent="Gagal memuat: "+error.message;
      bib.textContent="Gagal memuat: "+error.message;
    }
  };
  const drawSelection=()=>{
    countLabel.textContent=selected.length+" dipilih";
    insertButton.disabled=!selected.length;
    selectedHost.innerHTML=selected.length?selected.map((id,index)=>{
      const paper=papers.find(item=>item.id===id);
      return '<button type="button" class="lib-chip" data-fp-cite-remove="'+esc(id)+'" title="Klik untuk melepas referensi">'
        +(index+1)+'. '+esc(String(paper?.title||id).slice(0,60))+' ×</button>';
    }).join(""):'<span class="muted thin">Belum ada referensi dipilih.</span>';
    selectedHost.querySelectorAll("[data-fp-cite-remove]").forEach(button=>{
      button.onclick=()=>{
        const id=button.dataset.fpCiteRemove,index=selected.indexOf(id);
        if(index<0)return;
        selected.splice(index,1);
        drawList();drawSelection();loadPreview();
      };
    });
  };
  const drawList=()=>{
    const query=search.value.trim().toLowerCase();
    const allowed=collection.value
      ?(typeof libCollectionPaperIds==="function"?libCollectionPaperIds(collection.value):new Set(p.methods.collections?.[collection.value]||[]))
      :null;
    const matches=papers.filter(paper=>{
      if(allowed&&!allowed.has(paper.id))return false;
      if(tagFilter.value&&!(paper.tags||[]).includes(tagFilter.value))return false;
      if(readingFilter.value){
        const status=["unread","reading","read"].includes(paper.reading_status)?paper.reading_status:"unread";
        if(status!==readingFilter.value)return false;
      }
      return !query||[paper.title,fpCiteAuthors(paper),paper.year,paper.journal,paper.venue,(paper.tags||[]).join(" ")]
        .some(value=>String(value||"").toLowerCase().includes(query));
    });
    list.innerHTML=matches.slice(0,180).map(paper=>{
      const order=selected.indexOf(paper.id);
      return '<label class="lib-checkrow"><input type="checkbox" value="'+esc(paper.id)+'" '+(order>=0?"checked":"")+'>'
        +'<span><strong>'+(order>=0?'<span class="lib-count" style="margin-right:5px">'+(order+1)+'</span>':"")
        +esc(paper.title||"Tanpa judul")+'</strong><small>'
        +esc([fpCiteAuthors(paper),paper.year,paper.journal||paper.venue].filter(Boolean).join(" · "))+'</small></span></label>';
    }).join("")||'<p class="muted thin" style="margin:4px">Tidak ada referensi yang cocok.</p>';
    list.querySelectorAll('input[type="checkbox"]').forEach(box=>box.onchange=()=>{
      const id=box.value,index=selected.indexOf(id);
      if(box.checked){if(index<0)selected.push(id);}
      else if(index>=0)selected.splice(index,1);
      const top=list.scrollTop;
      drawList();drawSelection();loadPreview();
      list.scrollTop=top;
    });
  };
  search.oninput=drawList;
  collection.onchange=drawList;
  tagFilter.onchange=drawList;
  readingFilter.onchange=drawList;
  styleSelect.onchange=loadPreview;
  $("#fp-cite-clear").onclick=()=>{selected.length=0;drawList();drawSelection();loadPreview();};
  insertButton.onclick=()=>{
    if(!selected.length)return;
    dialog.close();
    fpInsertAtActive("[@"+selected.join(";")+"]",caret);
  };
  drawSelection();
  drawList();
  search.focus();
}
function fpQuoteDialog(){
  if(!fpState?.editable)return;
  const papers=typeof matrixPapers==="function"?matrixPapers()
    :(p.papers||[]).filter(paper=>paper.role!=="example"&&!paper.excluded&&!p.official_exclusions?.includes(paper.id));
  const items=[];
  for(const paper of papers){
    const annotations=Array.isArray(paper.annotations)?paper.annotations:[];
    annotations.forEach((annotation,index)=>{
      if(String(annotation?.quote||"").trim())items.push({paper,annotation,index});
    });
  }
  if(!items.length){notify("Belum ada anotasi pustaka. Tambahkan anotasi di Pustaka untuk menyisipkan kutipan.");return;}
  modal("Kutipan dari anotasi pustaka",'<div class="stack">'
    +'<label>Cari kutipan<input id="fp-quote-search" type="search" placeholder="Judul, kutipan, komentar, atau tag"></label>'
    +'<p class="muted thin" style="margin:0">Kutipan disisipkan sebagai blok kutipan dengan sitasi tertaut ke referensi sumber.</p>'
    +'<div id="fp-quote-list" class="long" style="max-height:360px;overflow:auto"></div>'
    +'<div class="actions"><button type="button" class="btn" data-a="close">Tutup</button></div></div>');
  const search=$("#fp-quote-search"),list=$("#fp-quote-list");
  const draw=()=>{
    const query=search.value.trim().toLowerCase();
    const matches=items.filter(({paper,annotation})=>!query||[paper.title,fpCiteAuthors(paper),paper.year,
      annotation.quote,annotation.note,(annotation.tags||[]).join(" ")]
      .some(value=>String(value||"").toLowerCase().includes(query)));
    list.innerHTML=matches.slice(0,120).map(({paper,annotation,index})=>
      '<button type="button" class="lib-quote-option" data-fp-quote-paper="'+esc(paper.id)+'" data-fp-quote-index="'+index+'">'
      +'<strong>'+esc(paper.title||"Tanpa judul")+'</strong>'
      +'<q>'+esc(String(annotation.quote||"").slice(0,360))+'</q>'
      +'<small>'+esc(["Halaman "+(annotation.page||1),annotation.note?String(annotation.note).slice(0,160):"",
        (annotation.tags||[]).join(", ")].filter(Boolean).join(" · "))+'</small></button>').join("")
      ||'<p class="muted thin">Tidak ada kutipan yang cocok.</p>';
    list.querySelectorAll("[data-fp-quote-paper]").forEach(button=>button.onclick=()=>{
      if(fpInsertLibraryQuote(button.dataset.fpQuotePaper,Number(button.dataset.fpQuoteIndex))){
        dialog.close();
        notify("Kutipan dari anotasi disisipkan ke naskah.");
      }
    });
  };
  search.oninput=draw;
  draw();
  search.focus();
}
function fpBibliographyDialog(){
  if(!p)return;
  const allIds=(p.papers||[]).map(paper=>paper.id);
  const cited=fpCitationIdsInDraft(p.draft).filter(id=>allIds.includes(id));
  const evidence=(typeof matrixPapers==="function"?matrixPapers()
    :(p.papers||[]).filter(paper=>paper.role!=="example"&&!paper.excluded&&!p.official_exclusions?.includes(paper.id)))
    .map(paper=>paper.id);
  const allExisting=(p.papers||[]).filter(paper=>paper.role!=="example").map(paper=>paper.id);
  const styles=fpCitationStyles();
  const defaultScope=cited.length?"cited":"evidence";
  modal("Pratinjau daftar pustaka",'<div class="stack lib-cite-modal">'
    +'<p class="lib-cite-summary" id="fp-bib-summary" aria-live="polite"></p>'
    +'<div class="lib-form-grid">'
      +'<label>Cakupan<select id="fp-bib-scope">'
        +'<option value="cited"'+("cited"===defaultScope?" selected":"")+'>Sitasi di naskah ('+cited.length+')</option>'
        +'<option value="evidence"'+("evidence"===defaultScope?" selected":"")+'>Semua sumber bukti ('+evidence.length+')</option>'
        +'<option value="all">Semua referensi pustaka ('+allExisting.length+')</option></select></label>'
      +'<label>Gaya sitasi<select id="fp-bib-style">'
        +styles.map(([key,label])=>'<option value="'+esc(key)+'"'+(key===fpCitationStyleDefault()?" selected":"")+'>'+esc(label)+'</option>').join("")
      +'</select></label>'
    +'</div>'
    +'<pre id="fp-bib-preview" class="lib-cite-box" style="max-height:320px" aria-live="polite">Memuat…</pre>'
    +'<div class="lib-cite-tools">'
      +'<button type="button" class="btn" id="fp-bib-copy" disabled>Salin daftar pustaka</button>'
      +'<button type="button" class="btn" id="fp-bib-download" disabled>Unduh .txt</button>'
    +'</div>'
    +'<p class="muted thin">Daftar pustaka memakai gaya yang sama dengan ekspor Word atau PDF. Simpan naskah dengan sitasi [@id] agar entri lengkap ikut terekspor.</p>'
    +'<div class="actions"><button type="button" class="btn" data-a="close">Tutup</button></div></div>');
  const scopeSelect=$("#fp-bib-scope"),styleSelect=$("#fp-bib-style"),preview=$("#fp-bib-preview"),
    summary=$("#fp-bib-summary"),copyButton=$("#fp-bib-copy"),downloadButton=$("#fp-bib-download");
  let token=0,currentText="";
  const load=async()=>{
    const current=++token;
    const scope=scopeSelect.value;
    const ids=scope==="cited"?cited:scope==="evidence"?evidence:allExisting;
    currentText="";
    copyButton.disabled=true;downloadButton.disabled=true;
    summary.textContent=ids.length+" referensi";
    if(!ids.length){
      preview.textContent=scope==="cited"
        ?"Belum ada sitasi [@id] di naskah. Sisipkan sitasi lebih dahulu atau pilih cakupan lain."
        :"Belum ada referensi pada cakupan ini.";
      return;
    }
    preview.textContent="Memuat…";
    try{
      await fpEnsureLookupSaved();
      const result=await fpCiteLookup(ids,"bibliography",styleSelect.value,ids);
      if(current!==token||!preview.isConnected)return;
      currentText=result.text||"";
      preview.textContent=currentText||"—";
      copyButton.disabled=!currentText;
      downloadButton.disabled=!currentText;
    }catch(error){
      if(current!==token||!preview.isConnected)return;
      preview.textContent="Gagal memuat daftar pustaka: "+error.message;
    }
  };
  scopeSelect.onchange=load;
  styleSelect.onchange=load;
  copyButton.onclick=event=>run(async()=>{
    if(!currentText)throw Error("Daftar pustaka belum siap.");
    await fpCopyText(currentText,"Daftar pustaka disalin ke clipboard.");
  },event.currentTarget);
  downloadButton.onclick=event=>run(async()=>{
    if(!currentText)throw Error("Daftar pustaka belum siap.");
    fpDownloadText("litreva-daftar-pustaka.txt",currentText);
    notify("Daftar pustaka diunduh.");
  },event.currentTarget);
  load();
}
function fpAiSection(){
  if(!catalog.ai){notify("Hubungkan model di Home → Penyedia AI untuk menulis dengan AI.");return;}
  if(!fpState?.editable)return;
  const english=fpEnglish();
  const current=fpActiveSection();
  const options=FP_SECTION_OPTIONS.map(([key,idLabel,enLabel])=>
    '<option value="'+key+'"'+(current.key===key?" selected":"")+'>'+esc(english?enLabel:idLabel)+'</option>').join("");
  modal("Tulis bagian dengan AI",'<form id="fp-ai-section-form" class="stack"><label>Bagian<select name="section">'+options+'</select></label>'
    +'<p class="muted thin">AI menyusun bagian dari bukti proyek. Usulan ditampilkan terlebih dahulu; bagian lama baru diganti setelah kamu menyetujui.</p>'
    +'<label class="checkline"><input type="checkbox" name="consent" required> Izinkan pengiriman konteks proyek ke '+esc(catalog.provider||"penyedia AI")+'</label>'
    +'<div><button class="primary" type="submit">Usulkan bagian</button></div><p role="status" id="fp-ai-status"></p></form>');
  const form=$("#fp-ai-section-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      if(pending)await fpSaveNow(false);
      const key=form.elements.section.value;
      const part=manuscriptParts.find(item=>item[0]===key)||manuscriptParts[0];
      const label=english?part[2]:part[1];
      const status=$("#fp-ai-status");
      if(status)status.textContent="Membaca bukti untuk "+label+"…";
      const projectAt=p;
      const proposal=await json("/api/propose",payload({section:label,consent:true}));
      if(p!==projectAt||!form.isConnected||view!=="fullpaper")return;
      const parsed=splitManuscript(proposal.text,p.name);
      const content=(parsed[key]||"").trim();
      if(!content||/^(Evidence needed\.|Perlu bukti tambahan\.)$/i.test(content))
        throw Error("Bukti belum cukup untuk menulis bagian "+label+".");
      const refs=(parsed.references||"").split("\n").map(line=>line.trim()).filter(Boolean);
      fpShowSectionProposal({key,label,content,refs,proposal});
    },event.submitter);
  };
}
function fpShowSectionProposal(context){
  const range=fpSectionRange(context.key);
  const currentText=range?fpState.blocks.slice(range.start+1,range.end).map(block=>fpPlainInline(block.text)).join("\n\n").trim():"";
  modal("Usulan bagian · "+context.label,'<div class="stack"><p class="muted">Periksa makna, angka, dan sitasi sebelum memakai usulan.</p>'
    +(currentText?'<details><summary>Isi bagian saat ini</summary><pre class="long">'+esc(currentText)+'</pre></details>':"")
    +'<div><strong>Usulan baru</strong><pre class="long">'+esc(context.content)+'</pre></div>'
    +'<div class="actions"><button type="button" class="primary" id="fp-apply-section">'+(range?"Ganti isi bagian ini":"Tambahkan bagian ini")+'</button>'
    +btn("Tutup","close")+'</div></div>');
  $("#fp-apply-section").onclick=()=>run(async()=>{
    if(p!==fpState.project)throw Error("Proyek berubah. Buka kembali fullpaper.");
    fpApplySectionProposal(context);
    await fpSaveNow(false);
    dialog.close();
    notify("Bagian "+context.label+" disimpan dari usulan AI.");
  },$("#fp-apply-section"));
}
function fpMergeReferences(blocks,refs,english){
  if(!refs.length)return;
  const heading=blocks.findIndex(block=>block.type==="h"&&(fpHeadingKey(block.text)==="references"
    ||fpHeadingKey(block.text)==="daftar pustaka"||fpHeadingKey(block.text)==="referensi"
    ||FP_KEY_BY_NAME.get(fpHeadingKey(block.text))==="references"));
  if(heading<0){
    blocks.push({type:"h",text:english?"References":"Referensi"},{type:"p",text:refs.join("\n")});
    return;
  }
  let end=heading+1;
  while(end<blocks.length&&blocks[end].type!=="h")end++;
  const existing=blocks.slice(heading+1,end).map(block=>block.text).join("\n").split("\n").map(line=>line.trim()).filter(Boolean);
  const byNumber=new Map();
  for(const line of existing){
    const match=/^\[(\d+)\]/.exec(line);
    if(match)byNumber.set(match[1],line);
  }
  const merged=[...existing];
  for(const line of refs){
    const match=/^\[(\d+)\]/.exec(line);
    const number=match?.[1];
    if(number&&byNumber.has(number)){
      if(byNumber.get(number)!==line)
        throw Error("Nomor sitasi ["+number+"] bertabrakan dengan daftar referensi yang sudah ada. Selaraskan referensi lebih dahulu.");
      continue;
    }
    if(number)byNumber.set(number,line);
    merged.push(line);
  }
  blocks.splice(heading+1,end-heading-1,{type:"p",text:merged.join("\n")});
}
function fpApplySectionProposal(context){
  const before=p.draft;
  const range=fpSectionRange(context.key);
  const blocks=fpState.blocks.map(block=>({...block}));
  const body=fpBodyBlocks(context.content);
  if(range){
    blocks.splice(range.start+1,range.end-(range.start+1),...body);
  }else{
    const part=fpSectionForKey(context.key);
    const heading=part?(fpEnglish()?part[2]:part[1]):context.label;
    blocks.push({type:"h",text:heading},...body);
  }
  fpMergeReferences(blocks,context.refs,fpEnglish());
  fpRecordUndo();fpEndTyping();
  p.history=p.history||[];
  p.history.push({text:before,at:fpNow()});
  p.ai_history=p.ai_history||[];
  p.ai_history.push({at:fpNow(),action:"AI menulis bagian "+context.label,model:context.proposal.source||catalog.provider||"ai"});
  fpState.historyPushed=true;
  const existing=new Set((p.claims||[]).map(claim=>JSON.stringify([claim.text,claim.paper_id,claim.quote,claim.page])));
  p.claims=p.claims||[];
  for(const claim of context.proposal.claims||[]){
    const key=JSON.stringify([claim.text,claim.paper_id,claim.quote,claim.page]);
    if(existing.has(key))continue;
    existing.add(key);
    p.claims.push(claim);
  }
  fpState.blocks=blocks;
  fpState.active=null;
  fpFinishBlocksChange();
}
function fpActiveParagraphIndex(){
  if(!fpState)return null;
  let index=fpState.active;
  const blocks=fpState.blocks;
  if(index==null||!blocks[index]||blocks[index].type==="h"){
    if(index!=null&&blocks[index]?.type==="h"&&fpIsTextBlock(blocks[index+1]))return index+1;
    let last=null;
    blocks.forEach((block,i)=>{if(fpIsTextBlock(block)&&block.text.trim())last=i;});
    return last;
  }
  return index;
}
function fpAiEdit(operation){
  if(!catalog.ai){notify("Hubungkan model di Home → Penyedia AI untuk menyunting dengan AI.");return;}
  if(!fpState?.editable)return;
  const index=fpActiveParagraphIndex();
  if(index==null){notify("Tulis atau pilih blok teks yang ingin disunting.");return;}
  const block=fpState.blocks[index];
  const element=document.querySelector('#fp-blocks .fp-block[data-i="'+index+'"]');
  let selected="";
  const selection=window.getSelection();
  if(element&&selection&&selection.rangeCount&&!selection.isCollapsed
      &&element.contains(selection.anchorNode)&&element.contains(selection.focusNode)){
    selected=selection.toString().replace(/\u00a0/g," ").trim();
  }
  const whole=!selected;
  const source=(whole?fpPlainInline(block.text):selected).trim();
  if(source.length<5){notify("Isi blok atau pilih teks minimal 5 karakter.");return;}
  if(source.length>4000){notify("Pilih potongan teks hingga 4.000 karakter.");return;}
  const options=[["polish","Perjelas bahasa akademik"],["paraphrase","Parafrase"],["summarize","Ringkas"],["translate","Terjemahkan"]];
  const tones=FP_TONES.map(([value,label])=>'<option value="'+value+'">'+esc(label)+'</option>').join("");
  modal("Sunting dengan AI",'<form id="fp-edit-form" class="stack"><label>Potongan teks<textarea name="text" rows="5" required minlength="5" maxlength="4000">'+esc(source)+'</textarea></label>'
    +'<div class="grid"><label>Aksi<select name="operation">'+options.map(([value,label])=>'<option value="'+value+'"'+(value===operation?" selected":"")+'>'+esc(label)+'</option>').join("")+'</select></label>'
    +'<label>Target terjemahan<select name="language"><option>Indonesia</option><option>English</option></select></label>'
    +'<label>Nada gaya<select name="tone">'+tones+'</select></label></div>'
    +'<p class="muted thin">Nada hanya berlaku untuk parafrase atau penyuntingan bahasa; ringkas dan terjemahkan mengabaikan nada.</p>'
    +'<label class="checkline"><input type="checkbox" name="consent" required> Kirim potongan teks ke '+esc(catalog.provider||"penyedia AI")+'</label>'
    +'<div><button class="primary" type="submit">Usulkan revisi</button></div></form>');
  const form=$("#fp-edit-form");
  const syncTone=()=>{
    const tone=form.elements.tone;
    if(!tone)return;
    const allowed=["paraphrase","polish"].includes(form.elements.operation.value);
    tone.disabled=!allowed;
    if(!allowed)tone.value="";
  };
  form.elements.operation.onchange=syncTone;
  syncTone();
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const task=Object.fromEntries(new FormData(form));
      if(String(task.text||"").trim().length<5)throw Error("Potongan teks minimal 5 karakter.");
      const tone=["paraphrase","polish"].includes(task.operation)?(task.tone||""):"";
      const result=await json("/api/revise-excerpt",payload({text:task.text,operation:task.operation,language:task.language,tone,consent:task.consent==="on"}));
      fpShowEditProposal(index,{text:String(task.text).trim(),operation:task.operation,tone,whole,source},result.text);
    },event.submitter);
  };
}
function fpAiContinue(){
  if(!catalog.ai){notify("Hubungkan model di Home → Penyedia AI untuk melanjutkan tulisan.");return;}
  if(!fpState?.editable)return;
  let anchor=fpActiveParagraphIndex();
  if(anchor==null){
    const blocks=fpState.blocks;
    for(let i=blocks.length-1;i>=0;i--)if(fpIsTextBlock(blocks[i])){anchor=i;break;}
  }
  const blocks=fpState.blocks;
  const end=anchor??blocks.length-1;
  const collect=(from,to)=>blocks.slice(Math.max(0,from),Math.max(0,to)+1)
    .map(block=>fpPlainInline(block.text||"").trim()).filter(Boolean).join("\n\n");
  let context=collect(end-3,end);
  if(context.length<20)context=collect(0,end);
  if(context.length<20){notify("Tulis minimal 20 karakter konteks sebelum melanjutkan dengan AI.");return;}
  if(context.length>6000)context=context.slice(-6000);
  const defaultLanguage=fpEnglish()?"English":"Indonesia";
  const languageOptions=["Indonesia","English"].map(value=>
    '<option'+(value===defaultLanguage?" selected":"")+'>'+value+'</option>').join("");
  const toneOptions=FP_TONES.map(([value,label])=>'<option value="'+value+'">'+esc(label)+'</option>').join("");
  modal("Lanjutkan paragraf dengan AI",'<form id="fp-continue-form" class="stack">'
    +'<label>Konteks naskah (20–6.000 karakter)<textarea name="context" rows="6" required minlength="20" maxlength="6000">'+esc(context)+'</textarea></label>'
    +'<div class="grid"><label>Bahasa lanjutan<select name="language">'+languageOptions+'</select></label>'
    +'<label>Nada gaya<select name="tone">'+toneOptions+'</select></label></div>'
    +'<label>Arahan tambahan (opsional)<input name="hint" maxlength="300" placeholder="Misalnya: lanjutkan ke implikasi klinis tanpa angka baru"></label>'
    +'<p class="muted thin">AI diminta menulis 1–2 paragraf lanjutan tanpa mengarang data, angka, atau sitasi. Usulan ditampilkan dulu dan tidak menambah penanda sitasi bernomor.</p>'
    +'<label class="checkline"><input type="checkbox" name="consent" required> Kirim konteks naskah ke '+esc(catalog.provider||"penyedia AI")+'</label>'
    +'<div><button class="primary" type="submit">Usulkan lanjutan</button></div><p role="status" id="fp-continue-status"></p></form>');
  const form=$("#fp-continue-form");
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      if(pending)await fpSaveNow(false);
      const task=Object.fromEntries(new FormData(form));
      if(String(task.context||"").trim().length<20)throw Error("Konteks minimal 20 karakter.");
      const status=$("#fp-continue-status");
      if(status)status.textContent="Menyusun lanjutan paragraf…";
      const result=await json("/api/continue-writing",payload({context:task.context,language:task.language,tone:task.tone||"",hint:task.hint||"",consent:task.consent==="on"}));
      fpShowContinueProposal(anchor,{language:task.language,tone:task.tone||""},result.text);
    },event.submitter);
  };
}
function fpShowContinueProposal(anchor,task,proposed){
  modal("Tinjau lanjutan AI",'<div class="stack"><p class="muted">Periksa validitas klaim dan tambahkan sitasi manual bila perlu. AI tidak diizinkan mengarang data atau sitasi.</p>'
    +'<div><strong>Lanjutan usulan</strong><pre class="long">'+esc(proposed)+'</pre></div>'
    +'<div class="actions"><button type="button" class="primary" id="fp-apply-continue">Tambahkan setelah paragraf</button>'
    +'<button type="button" class="btn" id="fp-copy-continue">Salin</button>'+btn("Tutup","close")+'</div></div>');
  $("#fp-copy-continue").onclick=()=>fpCopyText(proposed,"Lanjutan disalin ke clipboard.");
  $("#fp-apply-continue").onclick=event=>run(async()=>{
    if(p!==fpState.project)throw Error("Proyek berubah. Buka kembali fullpaper.");
    const added=fpBodyBlocks(proposed.trim());
    if(!added.length)throw Error("Usulan lanjutan kosong.");
    fpRecordUndo();fpEndTyping();
    p.history=p.history||[];
    p.history.push({text:p.draft,at:fpNow()});
    p.ai_history=p.ai_history||[];
    p.ai_history.push({at:fpNow(),action:"AI melanjutkan paragraf"+(task.tone?" ("+task.tone+")":""),model:catalog.provider||"ai"});
    fpState.historyPushed=true;
    const target=anchor!=null&&fpState.blocks[anchor]?fpState.blocks[anchor]:null;
    const insertAt=target?anchor+1:fpState.blocks.length;
    fpState.blocks.splice(insertAt,0,...added);
    fpState.active=insertAt;
    fpFinishBlocksChange();
    await fpSaveNow(false);
    dialog.close();
    notify("Lanjutan paragraf ditambahkan. Tinjau klaim dan sitasinya.");
  },$("#fp-apply-continue"));
}
function fpShowEditProposal(index,task,proposed){
  const block=fpState?.blocks[index];
  if(!block){notify("Blok teks sudah berubah.");return;}
  modal("Tinjau usulan AI",'<div class="stack"><p class="muted">Periksa makna, angka, dan sitasi sebelum mengganti teks.</p>'
    +'<div class="grid"><div><strong>Asli</strong><pre class="long">'+esc(task.text)+'</pre></div>'
    +'<div><strong>Usulan</strong><pre class="long">'+esc(proposed)+'</pre></div></div>'
    +'<div class="actions"><button type="button" class="primary" id="fp-apply-edit">Ganti teks di blok</button>'
    +'<button type="button" class="btn" id="fp-insert-edit">Tambahkan setelah blok</button>'+btn("Tutup","close")+'</div></div>');
  const apply=(insertAfter)=>{
    run(async()=>{
      if(p!==fpState.project)throw Error("Proyek berubah. Buka kembali fullpaper.");
      const target=fpState.blocks[index];
      if(!target)throw Error("Blok teks sudah berubah. Tutup dan minta usulan baru.");
      fpRecordUndo();fpEndTyping();
      p.history=p.history||[];
      p.history.push({text:p.draft,at:fpNow()});
      p.ai_history=p.ai_history||[];
      p.ai_history.push({at:fpNow(),action:"AI menyunting teks"+(task.operation?" ("+task.operation+")":"")+(task.tone?" · nada "+task.tone:""),model:catalog.provider||"ai"});
      fpState.historyPushed=true;
      if(insertAfter){
        const added=fpBodyBlocks(proposed.trim());
        fpState.blocks.splice(index+1,0,...added);
        fpState.active=index+1;
      }else if(task.whole||target.text.trim()===task.source||fpPlainInline(target.text).includes(task.text)){
        if(target.text.includes(task.text)&&!task.whole){
          target.text=target.text.replace(task.text,proposed.trim());
        }else{
          target.text=proposed.trim();
        }
        fpState.active=index;
      }else{
        throw Error("Teks asli tidak lagi ditemukan di blok. Minta usulan baru.");
      }
      fpFinishBlocksChange();
      await fpSaveNow(false);
      dialog.close();
      notify(insertAfter?"Paragraf baru ditambahkan setelah blok.":"Teks blok diganti dengan usulan.");
    },insertAfter?$("#fp-insert-edit"):$("#fp-apply-edit"));
  };
  $("#fp-apply-edit").onclick=()=>apply(false);
  $("#fp-insert-edit").onclick=()=>apply(true);
}
function fpHistoryPreview(index){
  const item=p.history?.[index];
  if(!item)return notify("Revisi tidak ditemukan.");
  modal("Pratinjau revisi",'<div class="stack"><p class="muted">'+esc(fpFormatDate(item.at))+'</p>'
    +'<pre class="long">'+esc(item.text||"—")+'</pre><div class="actions">'
    +'<button type="button" class="primary" data-fp-restore="'+index+'">Pulihkan revisi ini</button>'+btn("Tutup","close")+'</div></div>');
  const restore=$("#dialogbody [data-fp-restore]");
  if(restore)restore.onclick=()=>{dialog.close();fpRestorePrompt(index);};
}
function fpRestorePrompt(index){
  const item=p.history?.[index];
  if(!item)return notify("Revisi tidak ditemukan.");
  modal("Pulihkan revisi",'<div class="stack"><p>Pulihkan naskah versi <strong>'+esc(fpFormatDate(item.at))
    +'</strong>? Versi saat ini tetap disimpan di riwayat dan semua klaim ditandai perlu ditinjau.</p>'
    +'<pre class="long">'+esc(fpHistorySnippet(item.text,400))+'</pre>'
    +'<div class="actions"><button type="button" class="primary" id="fp-restore-confirm">Pulihkan</button>'+btn("Tutup","close")+'</div></div>');
  $("#fp-restore-confirm").onclick=event=>run(async()=>{
    if(p!==fpState.project)throw Error("Proyek berubah. Buka kembali fullpaper.");
    if(fpState.saving)await fpState.saving.catch(()=>{});
    p.history=p.history||[];
    p.history.push({text:p.draft,at:fpNow()});
    p.draft=item.text;
    (p.claims||[]).forEach(claim=>{claim.stale=true;});
    await save();
    dialog.close();
    if(view==="fullpaper")render();
    notify("Versi dipulihkan. Periksa kembali klaim.");
  },event.currentTarget||$("#fp-restore-confirm"));
}
function fpVerifyClaims(){
  if(!catalog.ai){notify("Aktifkan Penyedia AI di Home untuk memeriksa klaim.");return;}
  if(!fpState?.editable)return;
  const count=(p.claims||[]).filter(claim=>claim.text&&p.draft.includes(claim.text)&&!claim.support).length;
  modal("Periksa klaim dengan AI",'<div class="stack"><p>Kirim kalimat bersitasi dan kutipannya ke '+esc(catalog.provider||"penyedia AI")+' untuk menilai dukungan bukti?</p>'
    +'<p class="muted thin">'+(count?count+" klaim naskah belum memiliki penilaian AI.":"Semua klaim sudah memiliki penilaian; pemeriksaan ulang tetap dapat dilakukan.")+' Hasilnya saran yang dapat ditinjau di Sintesis &amp; klaim.</p>'
    +'<div class="actions"><button type="button" class="primary" id="fp-verify-go">Periksa klaim</button>'+btn("Tutup","close")+'</div></div>');
  $("#fp-verify-go").onclick=()=>run(async()=>{
    if(pending)await fpSaveNow(false);
    p=await json("/api/claims/verify",payload({consent:true}));
    dialog.close();
    if(view==="fullpaper")render();
    notify("Pemeriksaan klaim tersimpan.");
  },$("#fp-verify-go"));
}

document.addEventListener("click",event=>{
  if(view!=="fullpaper")return;
  if(!event.target.closest?.(".fp-chrome"))fpCloseMenus();
});
document.addEventListener("selectionchange",()=>{
  if(view!=="fullpaper"||!fpState||fpSelectionFrame)return;
  const sync=()=>{
    fpSelectionFrame=null;
    if(!fpState||view!=="fullpaper")return;
    const block=fpSelectionBlock();
    if(block){
      const index=Number(block.dataset.i);
      if(index!==fpState.active){fpState.active=index;fpUpdateActiveContext();}
    }
    fpUpdateFormatState();
  };
  if(typeof requestAnimationFrame==="function"){
    fpSelectionFrame=requestAnimationFrame(sync);
  }else sync();
});
document.addEventListener("keydown",event=>{
  if(view!=="fullpaper"||!fpState)return;
  if(event.key==="Escape"&&!$("#fp-palette")?.hidden){event.preventDefault();fpClosePalette();}
});
