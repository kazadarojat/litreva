"use strict";

const form=document.querySelector("#clip");
const status=document.querySelector("#status");
let source="";

function scanCitationMetadata(){
  const meta=[...document.querySelectorAll("meta[name], meta[property]")];
  const read=(...names)=>meta.filter(item=>names.includes((item.name||item.getAttribute("property")||"").toLowerCase()))
    .map(item=>item.content.trim()).filter(Boolean);
  const title=read("citation_title","dc.title","og:title")[0]||document.title;
  const identifier=read("citation_doi","dc.identifier","dc.identifier.doi").find(value=>/10\.\d{4,9}\//i.test(value));
  const doi=(identifier||location.pathname).match(/10\.\d{4,9}\/[^\s<>"']+/i)?.[0].replace(/[.,;]+$/,"")||"";
  const authors=read("citation_author","dc.creator").join("; ");
  const year=read("citation_publication_date","citation_date","dc.date")[0]?.match(/\b(?:19|20)\d{2}\b/)?.[0]||"";
  const canonical=document.querySelector('link[rel="canonical"]')?.href;
  const link=new URL(canonical||location.href);
  link.search="";link.hash="";
  return {title,doi,authors,year,url:["https:","http:"].includes(link.protocol)&&!link.username&&!link.password?link.href:""};
}

async function load(){
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id||!/^https?:\/\//i.test(tab.url||""))throw Error();
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:scanCitationMetadata});
    if(!result?.result)throw Error();
    for(const field of ["title","doi","authors","year"]){
      const input=form.elements[field];
      input.value=String(result.result[field]||"").slice(0,input.maxLength);
    }
    source=result.result.url.slice(0,2000);
    status.textContent="Periksa metadata sebelum membuka Litreva.";
  }catch{
    status.textContent="Metadata tidak tersedia pada tab ini. Isi referensi secara manual.";
  }
}

form.onsubmit=async event=>{
  event.preventDefault();
  const values=new URLSearchParams(new FormData(form));
  if(source)values.set("url",source);
  try{
    await chrome.tabs.create({url:"http://127.0.0.1:8765/#clip?"+values,active:true});
    window.close();
  }catch{
    status.textContent="Tab Litreva tidak bisa dibuka. Pastikan Litreva di Browser sudah berjalan.";
  }
};
load();
