(() => {
  const key = "litreva.appearance";
  const choices = [
    {name:"theme", label:"Tema", options:{light:"Terang",dark:"Gelap",sepia:"Sepia",system:"Ikuti sistem",ocean:"Samudra",lavender:"Lavender",rose:"Mawar",slate:"Batu tulis"}},
    {name:"font", label:"Font", options:{litreva:"Manrope · Bawaan Litreva",sans:"Segoe UI · Sans serif",serif:"Georgia · Serif",mono:"Consolas · Monospace",
      poppins:"Poppins",dmSans:"DM Sans",inter:"Inter",openSans:"Open Sans",sourceSans:"Source Sans 3",
      arial:"Arial",verdana:"Verdana",tahoma:"Tahoma",calibri:"Calibri",cambria:"Cambria",times:"Times New Roman",palatino:"Palatino Linotype",courier:"Courier New"}},
    {name:"size", label:"Ukuran teks", options:{normal:"Standar",large:"Besar",larger:"Sangat besar"}},
    {name:"density", label:"Kepadatan", options:{standard:"Standar",compact:"Ringkas",relaxed:"Longgar"}},
    {name:"width", label:"Lebar area kerja", options:{default:"Standar",wide:"Lebar penuh"}},
    {name:"accent", label:"Warna aksen", options:{auto:"Bawaan tema",blue:"Biru",teal:"Hijau toska",violet:"Ungu",rose:"Merah mawar",amber:"Amber",slate:"Abu kebiruan"}}
  ];
  const defaults = Object.fromEntries(choices.map(({name,options}) => [name,Object.keys(options)[0]]));
  let preferences = {...defaults};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    for (const {name,options} of choices) {
      if (Object.hasOwn(options,saved?.[name])) preferences[name] = saved[name];
    }
  } catch {}

  function apply() {
    for (const [name,value] of Object.entries(preferences)) {
      document.documentElement.dataset[name] = value;
    }
  }

  function store(status) {
    apply();
    try {
      localStorage.setItem(key,JSON.stringify(preferences));
      status.textContent = "Tersimpan di browser ini.";
    } catch {
      status.textContent = "Diterapkan untuk sesi ini. Browser tidak mengizinkan penyimpanan.";
    }
  }

  apply();
  function fontFamily() {
    try {
      const family = getComputedStyle(document.documentElement).getPropertyValue("--ui-font").trim();
      if (family) return family.replace(/"/g, "'");
    } catch {}
    return "Manrope, 'Segoe UI', Arial, sans-serif";
  }
  window.litrevaFontFamily = fontFamily;
  try {
    if (localStorage.getItem("litreva.sidebar") === "hidden") document.documentElement.dataset.sidebar = "hidden";
    else delete document.documentElement.dataset.sidebar;
  } catch {}
  window.addEventListener("storage", event => {
    if (event.key !== key) return;
    try {
      const saved = JSON.parse(event.newValue);
      for (const {name,options} of choices) {
        preferences[name] = Object.hasOwn(options,saved?.[name]) ? saved[name] : defaults[name];
      }
      apply();
      const form = document.querySelector("#appearance-form");
      if (form) {
        for (const {name} of choices) form.elements.namedItem(name).value = preferences[name];
      }
    } catch {}
  });

  window.openAppearance = () => {
    modal("Tampilan aplikasi",`<form id="appearance-form" class="stack">
      <div class="grid">
        ${choices.map(({name,label,options}) => `<div class="field"><label for="appearance-${name}">${label}</label>
          <select id="appearance-${name}" name="${name}">${Object.entries(options)
          .map(([value,text]) => `<option value="${value}">${text}</option>`).join("")}</select></div>`).join("")}
      </div>
      <div class="appearance-preview">
        <strong>Matriks bukti</strong>
        <p>Bandingkan temuan dan buka halaman sumber untuk memeriksa bukti.</p>
      </div>
      <p id="appearance-status" role="status" class="muted thin">Perubahan langsung diterapkan di browser ini.</p>
      <div class="actions"><button class="primary" type="submit">Selesai</button>
        <button class="btn" type="reset">Pulihkan bawaan</button></div>
    </form>`);
    const form = document.querySelector("#appearance-form");
    const status = document.querySelector("#appearance-status");
    function fill() {
      for (const {name} of choices) form.elements.namedItem(name).value = preferences[name];
    }
    fill();
    form.addEventListener("change", ({target}) => {
      preferences[target.name] = target.value;
      store(status);
    });
    form.addEventListener("reset", event => {
      event.preventDefault();
      preferences = {...defaults};
      fill();
      store(status);
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      form.closest("dialog").close();
    });
  };
})();
