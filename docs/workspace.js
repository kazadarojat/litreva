"use strict";

const storageKey = "litreva-web-projects-v1";
const form = document.querySelector("#project");
const list = document.querySelector("#projects");
const status = document.querySelector("#status");
const fields = ["name", "question", "outline", "draft"];
let projects = [];
let activeId = null;
let dirty = false;

function renderList() {
  list.replaceChildren();
  for (const project of projects) {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = project.name;
    if (project.id === activeId) button.setAttribute("aria-current", "true");
    button.onclick = () => open(project);
    row.append(button);
    list.append(row);
  }
}

function open(project) {
  if (dirty && !window.confirm("Buka proyek lain dan abaikan perubahan yang belum disimpan?")) return;
  activeId = project?.id ?? null;
  for (const field of fields) form.elements[field].value = project?.[field] ?? "";
  dirty = false;
  status.textContent = "";
  renderList();
}

function snapshot() {
  return Object.fromEntries(fields.map(field => [field, form.elements[field].value.trim()]));
}

form.oninput = () => { dirty = true; status.textContent = "Perubahan belum disimpan."; };
form.onsubmit = event => {
  event.preventDefault();
  const entry = { ...snapshot(), id: activeId ?? crypto.randomUUID() };
  if (!entry.name) { status.textContent = "Isi nama proyek."; return; }
  const next = [entry, ...projects.filter(project => project.id !== entry.id)];
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    status.textContent = "Proyek gagal disimpan di browser. Ekspor proyek untuk menyimpan salinan.";
    return;
  }
  projects = next;
  activeId = entry.id;
  dirty = false;
  renderList();
  status.textContent = "Proyek tersimpan di browser ini.";
};

document.querySelector("#new").onclick = () => open(null);
document.querySelectorAll("[data-export]").forEach(button => {
  button.onclick = () => {
    const project = snapshot();
    if (!project.name) { status.textContent = "Isi nama proyek sebelum mengekspor."; return; }
    const backup = JSON.stringify({ format: "litreva-project", version: 1, project, pdfs: {} }, null, 2);
    const format = button.dataset.export;
    const content = format === "json" ? backup : [
      "# " + project.name,
      project.question && "## Pertanyaan riset\n\n" + project.question,
      project.outline && "## Kerangka\n\n" + project.outline,
      project.draft && "## Manuskrip\n\n" + project.draft,
      "<!-- LITREVA-PROJECT v1 -->\n\n<details>\n<summary>Data proyek untuk impor ulang</summary>\n\n```json\n" + backup + "\n```\n\n</details>"
    ].filter(Boolean).join("\n\n");
    const href = URL.createObjectURL(new Blob([content], { type: format === "json" ? "application/json" : "text/markdown" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = "Litreva-" + (project.name.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80) || "Proyek") + "." + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
});
window.addEventListener("beforeunload", event => { if (dirty) event.preventDefault(); });
try {
  const data = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  if (Array.isArray(data)) projects = data;
  open(projects[0]);
} catch {
  status.textContent = "Penyimpanan browser tidak dapat dibuka. Kamu masih bisa mengekspor draf.";
}
