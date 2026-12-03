"use strict";

// Serve the shared frontend using local storage. All other requests use native fetch.
(() => {
  const nativeFetch = window.fetch.bind(window);
  const key = "litreva-web-workspace-v2";
  const previousKey = "litreva-web-projects-v1";
  const localOnly = "Fitur ini membutuhkan server Python Litreva. Lihat README repo untuk menjalankan aplikasi lengkap.";
  const now = () => new Date().toISOString();
  const fields = ["name", "question", "outline", "language", "papers", "columns", "cells", "draft", "claims", "methods", "history", "ai_history"];
  const json = (body, status = 200) => Response.json(body, {status});
  const failure = (error, status = 422) => json({error}, status);
  const marker = "<!-- LITREVA-PROJECT v1 -->";

  function newProject(data) {
    const project = {id:crypto.randomUUID().replaceAll("-", ""), rev:1, updated:now(), access_role:"owner",
      name:"Proyek riset", question:"", outline:"", language:"Indonesia", papers:[], columns:["Temuan utama","Metode"],
      cells:[], draft:"", claims:[], methods:{}, history:[], ai_history:[]};
    for(const field of fields) {
      if(!Object.hasOwn(data,field)) continue;
      const initial=project[field], provided=data[field];
      if(field==="outline"&&Array.isArray(provided)&&provided.every(value=>typeof value==="string")) {
        project.outline=provided.join("\n");
      }else if(Array.isArray(initial)?Array.isArray(provided):typeof provided===typeof initial&&provided!==null&&!Array.isArray(provided)) {
        project[field]=provided;
      }else throw Error("Format data proyek tidak valid pada "+field+".");
    }
    project.name=project.name.trim().slice(0,160);
    if(!project.name) throw Error("Nama proyek diperlukan.");
    project.language=project.language==="English"?"English":"Indonesia";
    if(project.papers.some(paper=>!paper||typeof paper.id!=="string"||typeof paper.title!=="string"))
      throw Error("Referensi dalam cadangan perlu memiliki ID dan judul.");
    return project;
  }

  function readWorkspace() {
    const value=localStorage.getItem(key);
    if(value) return JSON.parse(value);
    const oldValue=localStorage.getItem(previousKey);
    const projects=oldValue===null?[newProject({name:"Membaca systematic review",
      question:"Bagaimana artikel review menyajikan metode dan temuan?"})]:
      JSON.parse(oldValue).filter(item=>item?.name?.trim()).map(newProject);
    const state={projects};
    localStorage.setItem(key,JSON.stringify(state));
    return state;
  }

  function summary(project) {
    const {id,name,rev,updated,access_role,question,papers,cells,methods,draft}=project;
    const sources=papers.filter(p=>!p.excluded&&p.role!=="example");
    const sourceIds=new Set(sources.map(p=>p.id));
    const grounded=new Set(cells.filter(cell=>cell.quote&&sourceIds.has(cell.paper_id)).map(cell=>cell.paper_id));
    return {id,name,rev,updated,access_role,question,count:papers.length,deleted_at:project.deleted_at,
      progress:{sources:sources.length,with_evidence:grounded.size,steps:[
        !!question.trim(),!!sources.length,!!grounded.size,!!methods.analysis?.themes?.length,!!draft.trim()
      ]}};
  }

  function exportProject(project, format) {
    const snapshot=Object.fromEntries(fields.map(field=>[field,project[field]]));
    const backup=JSON.stringify({format:"litreva-project",version:1,project:snapshot,pdfs:{}},null,2);
    if(format==="json") return new Response(backup,{headers:{"Content-Type":"application/json"}});
    if(format!=="md") return failure("Pilih JSON atau Markdown.");
    const parts=["# "+project.name,
      project.question&&"## Pertanyaan riset\n\n"+project.question,
      project.outline&&"## Kerangka\n\n"+project.outline,
      project.draft&&"## Manuskrip\n\n"+project.draft,
      marker+"\n\n<details>\n<summary>Data proyek untuk impor ulang</summary>\n\n```json\n"+backup+"\n```\n\n</details>"];
    return new Response(parts.filter(Boolean).join("\n\n"),{headers:{"Content-Type":"text/markdown; charset=utf-8"}});
  }

  async function importProject(url, file) {
    const content=(await file.text()).trim();
    if(!content) throw Error("Berkas proyek kosong.");
    const format=url.searchParams.get("format");
    const name=url.searchParams.get("name")?.replace(/\.[^.]+$/,"")||"Proyek Markdown";
    if(format==="md"&&!content.includes(marker))
      return newProject({name:content.match(/^#\s+([^\n]+)/)?.[1]||name,draft:content});
    const raw=format==="md"?content.slice(content.lastIndexOf(marker)).match(/```json\s*([\s\S]*?)\n```/)?.[1]:content;
    if(!raw) throw Error("Cadangan Markdown tidak lengkap.");
    const envelope=JSON.parse(raw);
    if(envelope.format!=="litreva-project"||envelope.version!==1||!envelope.project)
      throw Error("Format cadangan Litreva tidak valid.");
    if(Object.keys(envelope.pdfs||{}).length)
      throw Error("Cadangan ini menyertakan PDF. Impor melalui aplikasi lengkap agar lampiran tetap tersedia.");
    return newProject(envelope.project);
  }

  function plan(data) {
    const prompt=String(data.prompt||"").trim();
    if(prompt.length<5||prompt.length>4000) throw Error("Masukkan prompt riset 5–4.000 karakter.");
    if(data.goal==="publish"||data.ai||data.attachment_count) throw Error(localOnly);
    const question=prompt.split("\n")[0].slice(0,600);
    const name=question.replace(/^(buat|susun|tulis|rancang)\s+/i,"").slice(0,160);
    const kind=Object.hasOwn(generationTypes,data.kind)&&data.kind!=="auto"?data.kind:(data.goal==="prospero"?"systematic":"narrative");
    const language=data.language==="English"?"English":"Indonesia";
    const outline=language==="English"?"Abstract\nIntroduction\nMethods\nResults\nDiscussion\nConclusion":"Abstrak\nPendahuluan\nMetode\nHasil\nPembahasan\nKesimpulan";
    if(data.goal==="prospero"&&!["systematic","meta"].includes(kind))
      throw Error("Pilih systematic review atau meta-analisis untuk metadata PROSPERO.");
    return {name,question,prompt,outline,kind,language,sources:[],goal:data.goal||"plan",ai:false};
  }

  async function respond(url, options) {
    const path=url.pathname;
    const method=options.method??"GET";
    if(path==="/api/team/status") return json({enabled:false,user:null});
    if(path==="/api/orcid/status") return json({configured:false,profile:null});
    if(path==="/api/detector") return json({configured:false,reason:localOnly});
    if(path==="/api/provider"&&method==="GET") return json({can_save:false});
    if(path==="/api/generate/plan") return json(plan(JSON.parse(options.body)));
    const imported=path==="/api/projects/import"?await importProject(url,options.body):null;
    const workspace=readWorkspace();
    const save=()=>localStorage.setItem(key,JSON.stringify(workspace));
    if(path==="/api/projects") return json({staticWeb:true,ai:false,provider:"",scopus:false,
      projects:workspace.projects.filter(item=>!item.deleted_at).map(summary)});
    if(path==="/api/projects/trash"&&method==="GET") return json(workspace.projects.filter(item=>item.deleted_at).map(summary));
    if(path.startsWith("/api/project/")&&method==="GET"){
      const id=path.slice("/api/project/".length);
      const project=workspace.projects.find(item=>item.id===id&&!item.deleted_at);
      return project?json(project):failure("Proyek tidak ditemukan.",404);
    }
    if(method!=="POST") return failure(localOnly,501);
    const data=imported?{}:JSON.parse(options.body||"{}");
    if(imported||path==="/api/new"||path==="/api/generate/project"){
      const project=imported||newProject(data);
      if(path==="/api/generate/project"){
        plan({...data,attachment_count:data.attachments?.length});
        project.methods.generation={kind:data.kind,goal:data.goal,prompt:data.prompt,warnings:
          data.goal!=="plan"&&data.goal!=="prospero"?["Pencarian dan generasi draf memerlukan server Python Litreva."] : []};
        if(data.goal==="prospero") project.methods.prospero={title:project.name,question:project.question};
      }
      workspace.projects.unshift(project);
      save();
      return json(project,201);
    }
    if(!["/api/save","/api/projects/export","/api/projects/trash","/api/projects/restore","/api/export"].includes(path))
      return failure(localOnly,501);
    const id=data.id;
    const project=workspace.projects.find(item=>item.id===id&&!!item.deleted_at===(path==="/api/projects/restore"));
    if(!project) return failure("Proyek tidak ditemukan.",404);
    if(project.rev!==data.rev) return failure("Proyek berubah. Muat ulang sebelum mencoba lagi.",409);
    if(path==="/api/projects/export") return exportProject(project,data.format);
    if(path==="/api/export") return failure(localOnly,501);
    if(path==="/api/save"){
      for(const field of fields) if(Object.hasOwn(data.project,field)) project[field]=data.project[field];
    }else if(path==="/api/projects/trash") project.deleted_at=now();
    else delete project.deleted_at;
    project.rev++;
    project.updated=now();
    save();
    return json(project);
  }

  window.fetch=async (resource, options={})=>{
    const url=new URL(typeof resource==="string"?resource:resource.url??resource,location.href);
    if(url.origin!==location.origin||!url.pathname.startsWith("/api/")) return nativeFetch(resource,options);
    try{return await respond(url,options);}
    catch(error){
      return failure(error.name==="QuotaExceededError"?"Penyimpanan browser penuh. Ekspor proyek untuk menyimpan salinan.":error.message);
    }
  };
})();
