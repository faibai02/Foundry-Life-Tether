// Left Sidebar: Spell Library & Textures Drawer

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

const ICONS = {
  plus: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  x: `<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
};

export function createLibraryPanel(container, callbacks) {
  let searchQuery = "";
  let currentState = {
    spells: [],
    selectedSpellId: null,
    dirtyIds: new Set(),
    textures: []
  };

  container.innerHTML = `
    <div class="sidebar-section sidebar-section-spells">
      <div class="section-header">
        <span class="section-title">Spell Library</span>
        <span id="lib-spell-count" class="pill mono">0</span>
      </div>
      <div class="section-toolbar">
        <input id="lib-search" type="search" placeholder="Search spells..." autocomplete="off" />
        <div class="toolbar-row">
          <button id="lib-btn-new" class="btn btn-primary btn-xs grow" type="button" title="Create new spell">
            ${ICONS.plus}<span>New Spell</span>
          </button>
          <button id="lib-btn-dup" class="btn btn-secondary btn-xs" type="button" title="Duplicate active spell">
            ${ICONS.copy}
          </button>
          <button id="lib-btn-del" class="btn btn-danger btn-xs" type="button" title="Delete active spell">
            ${ICONS.trash}
          </button>
          <button id="lib-btn-import" class="btn btn-secondary btn-xs" type="button" title="Import spell JSON">
            ${ICONS.upload}<span>JSON</span>
          </button>
          <input id="lib-import-input" type="file" accept=".json,application/json" class="hidden" />
        </div>
      </div>
      <div id="lib-spell-list" class="spell-list"></div>
    </div>

    <div class="sidebar-section sidebar-section-textures">
      <div class="section-header">
        <span class="section-title">Textures</span>
        <div class="btn-group">
          <button id="lib-btn-upload-tex" class="btn btn-cyan btn-xs" type="button" title="Upload PNG, WebP, SVG, JPG, or GIF">
            ${ICONS.upload}<span>Upload</span>
          </button>
          <input id="lib-tex-input" type="file" accept=".png,.webp,.svg,.jpg,.jpeg,.gif,image/*" multiple class="hidden" />
        </div>
      </div>
      <div id="lib-tex-dropzone" class="textures-dropzone">
        <div id="lib-tex-grid" class="texture-grid"></div>
      </div>
      <div class="texture-hint">Click to apply to active texture layer or chat icon. Drop files to upload.</div>
    </div>
  `;

  const searchInput = container.querySelector("#lib-search");
  const spellCountEl = container.querySelector("#lib-spell-count");
  const spellListEl = container.querySelector("#lib-spell-list");
  const btnNew = container.querySelector("#lib-btn-new");
  const btnDup = container.querySelector("#lib-btn-dup");
  const btnDel = container.querySelector("#lib-btn-del");
  const btnImport = container.querySelector("#lib-btn-import");
  const importInput = container.querySelector("#lib-import-input");
  const btnUploadTex = container.querySelector("#lib-btn-upload-tex");
  const texInput = container.querySelector("#lib-tex-input");
  const texDropzone = container.querySelector("#lib-tex-dropzone");
  const texGridEl = container.querySelector("#lib-tex-grid");

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value.trim().toLowerCase();
    renderSpellList();
  });

  btnNew.addEventListener("click", () => callbacks.onOpenNewSpell?.());
  btnDup.addEventListener("click", () => callbacks.onDuplicateSpell?.());
  btnDel.addEventListener("click", () => callbacks.onDeleteSpell?.());

  btnImport.addEventListener("click", () => {
    importInput.value = "";
    importInput.click();
  });

  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      callbacks.onImportSpell?.(parsed, file.name);
    } catch (err) {
      callbacks.onError?.(`Invalid JSON file: ${err.message}`);
    }
  });

  btnUploadTex.addEventListener("click", () => {
    texInput.value = "";
    texInput.click();
  });

  async function handleTextureFiles(fileList) {
    const files = Array.from(fileList || []);
    for (const file of files) {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (!["png", "webp", "svg", "jpg", "jpeg", "gif"].includes(ext)) {
        callbacks.onError?.(`Unsupported texture format: ${file.name}`);
        continue;
      }
      try {
        const dataBase64 = await readFileAsBase64(file);
        await callbacks.onUploadTexture?.({ name: file.name, dataBase64 });
      } catch (err) {
        callbacks.onError?.(err.message || `Upload failed for ${file.name}`);
      }
    }
  }

  texInput.addEventListener("change", () => {
    handleTextureFiles(texInput.files);
  });

  texDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    texDropzone.classList.add("drag-over");
  });
  texDropzone.addEventListener("dragleave", (e) => {
    if (e.target === texDropzone) texDropzone.classList.remove("drag-over");
  });
  texDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    texDropzone.classList.remove("drag-over");
    if (e.dataTransfer?.files?.length) {
      handleTextureFiles(e.dataTransfer.files);
    }
  });

  function renderSpellList() {
    const all = currentState.spells || [];
    spellCountEl.textContent = String(all.length);

    const filtered = searchQuery
      ? all.filter((sp) => {
          const hay = [
            sp.name,
            sp.id,
            sp.school,
            ...(Array.isArray(sp.aliases) ? sp.aliases : [])
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(searchQuery);
        })
      : all;

    btnDup.disabled = !currentState.selectedSpellId;
    btnDel.disabled = !currentState.selectedSpellId;

    if (!filtered.length) {
      spellListEl.innerHTML = `<div class="empty-state">${
        all.length ? "No spells match your search." : "No spells yet. Click New Spell to begin."
      }</div>`;
      return;
    }

    spellListEl.innerHTML = filtered
      .map((sp) => {
        const isActive = sp.id === currentState.selectedSpellId;
        const isDirty = currentState.dirtyIds?.has(sp.id);
        const preset = sp.mechanics?.preset || "custom";
        const school = sp.school || "Evocation";
        const lvl = sp.level ?? sp.mechanics?.baseLevel ?? 1;
        return `
          <button class="spell-item ${isActive ? "active" : ""}" data-spell-id="${escapeHtml(sp.id)}" type="button">
            <div class="spell-item-top">
              <span class="spell-item-name">${escapeHtml(sp.name || sp.id)}</span>
              ${isDirty ? `<span class="unsaved-dot" title="Unsaved changes"></span>` : ""}
            </div>
            <div class="spell-item-meta">
              <span class="pill ${preset === "tether" ? "pill-emerald" : preset === "burst" ? "pill-amber" : preset === "aura" ? "pill-cyan" : ""}">${escapeHtml(preset)}</span>
              <span class="truncate">${escapeHtml(school)}</span>
              <span class="mono">${lvl === 0 ? "Cantrip" : `L${escapeHtml(lvl)}`}</span>
            </div>
          </button>
        `;
      })
      .join("");

    spellListEl.querySelectorAll(".spell-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        callbacks.onSelectSpell?.(btn.dataset.spellId);
      });
    });
  }

  function renderTextures() {
    const textures = currentState.textures || [];
    if (!textures.length) {
      texGridEl.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">No textures uploaded.<br>Drop PNG, WebP, or SVG files here.</div>`;
      return;
    }

    texGridEl.innerHTML = textures
      .map(
        (tex) => `
          <div class="texture-tile" data-tex-name="${escapeHtml(tex.name)}" title="${escapeHtml(tex.name)} (${formatBytes(tex.size)})">
            <button class="texture-del" data-del-tex="${escapeHtml(tex.name)}" type="button" title="Delete ${escapeHtml(tex.name)}">${ICONS.x}</button>
            <img class="texture-thumb" src="${escapeHtml(tex.url)}" alt="${escapeHtml(tex.name)}" loading="lazy" />
            <span class="texture-name">${escapeHtml(tex.name)}</span>
          </div>
        `
      )
      .join("");

    texGridEl.querySelectorAll(".texture-tile").forEach((tile) => {
      tile.addEventListener("click", (e) => {
        if (e.target.closest(".texture-del")) return;
        callbacks.onApplyTexture?.(tile.dataset.texName);
      });
    });

    texGridEl.querySelectorAll(".texture-del").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        callbacks.onDeleteTexture?.(btn.dataset.delTex);
      });
    });
  }

  function update(nextState) {
    currentState = { ...currentState, ...nextState };
    renderSpellList();
    renderTextures();
  }

  return { update };
}
