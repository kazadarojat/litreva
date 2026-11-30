function manageProjects(op,id,format){
  if(op==="project-import"){
    modal("Impor proyek",'<form class="stack" id="project-import-form"><label for="project-file">Berkas JSON atau Markdown</label>'
      +'<input id="project-file" type="file" accept=".json,.md,.markdown" required>'
      +'<p class="muted">Cadangan Litreva dibuka sebagai proyek baru. Markdown biasa masuk sebagai naskah. Batas berkas 96 MB.</p>'
      +'<div><button class="primary" type="submit">Impor dan buka proyek</button></div></form>');
    $("#project-import-form").onsubmit=event=>{
      event.preventDefault();
      const file=$("#project-file").files[0];
      run(async()=>{
        const extension=file.name.split(".").at(-1).toLowerCase();
        if(!["json","md","markdown"].includes(extension))throw Error("Pilih berkas JSON atau Markdown.");
        if(file.size>96*1024*1024)throw Error("Berkas proyek melebihi 96 MB.");
        const params=new URLSearchParams({format:extension==="json"?"json":"md",name:file.name});
        const response=await fetch("/api/projects/import?"+params,{
          method:"POST",headers:{"Content-Type":"application/octet-stream"},body:file
        });
        const result=await response.json();
        if(!response.ok)throw Error(result.error||"Impor proyek gagal.");
        p=result;
        localStorage.setItem("litrevaProject",p.id);
        catalog.projects.unshift({...p,count:p.papers.length});
        dialog.close();
        showRoute("overview");
        notify("Proyek diimpor sebagai salinan baru.");
      },event.submitter);
    };
    return true;
  }
  if(op==="project-manage"){
    const project=catalog.projects.find(item=>item.id===id);
    if(!project)throw Error("Proyek tidak ditemukan.");
    modal("Kelola proyek",'<div class="stack"><strong>'+esc(project.name)+'</strong>'
      +'<div class="actions">'+btn("Ekspor JSON","project-export:"+id+":json")+btn("Ekspor Markdown","project-export:"+id+":md")+'</div>'
      +'<p class="muted thin">Cadangan menyertakan data proyek dan PDF asli yang tersimpan.</p>'
      +'<div>'+btn("Hapus proyek","project-confirm:"+id,"btn project-delete")+'</div></div>');
    return true;
  }
  if(op==="project-confirm"){
    const project=catalog.projects.find(item=>item.id===id);
    if(!project)throw Error("Proyek tidak ditemukan.");
    modal("Pindahkan ke Sampah Proyek",'<div class="stack"><p><strong>'+esc(project.name)+'</strong>'
      +' akan hilang dari daftar aktif dan bisa dipulihkan dari Sampah Proyek.</p><div class="actions">'
      +btn("Pindahkan ke sampah","project-delete:"+id,"btn project-delete")+btn("Batal","project-manage:"+id)+'</div></div>');
    return true;
  }
  if(op==="project-export")return exportProject(id,format);
  if(op==="project-delete")return trashProject(id);
  if(op==="project-trash")return openProjectTrash();
  if(op==="project-restore")return restoreProject(id,format);
  return false;
}

async function exportProject(id,format){
  const active=p?.id===id;
  const project=active?p:catalog.projects.find(item=>item.id===id);
  if(!project)throw Error("Proyek tidak ditemukan.");
  if(active&&pending)await save();
  const response=await req("/api/projects/export",{id,rev:project.rev,format});
  const url=URL.createObjectURL(await response.blob());
  const a=document.createElement("a");
  a.href=url;
  a.download=(project.name.replace(/[\\/:*?"<>|]/g,"-")||"Litreva")+"."+format;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  return true;
}

async function trashProject(id){
  const project=catalog.projects.find(item=>item.id===id);
  if(!project)throw Error("Proyek tidak ditemukan.");
  await json("/api/projects/trash",{id,rev:project.rev});
  if(p?.id===id)p=null;
  if(localStorage.getItem("litrevaProject")===id)localStorage.removeItem("litrevaProject");
  await loadRoute("#home");
  dialog.close();
  notify("Proyek dipindahkan ke Sampah Proyek.");
  return true;
}

async function openProjectTrash(){
  const entries=await json("/api/projects/trash");
  modal("Sampah Proyek",'<div class="stack">'+(entries.length?entries.map(project=>
    '<div class="paperrow"><div class="grow"><b>'+esc(project.name)+'</b><small>Dihapus '+esc(new Date(project.deleted_at).toLocaleString("id-ID"))+'</small></div>'
    +btn("Pulihkan","project-restore:"+project.id+":"+project.rev)+'</div>').join("")
    :'<p class="muted">Sampah Proyek kosong.</p>')+'</div>');
  return true;
}

async function restoreProject(id,rev){
  await json("/api/projects/restore",{id,rev:Number(rev)});
  await loadRoute("#home");
  await openProjectTrash();
  notify("Proyek kembali ke daftar aktif.");
  return true;
}
