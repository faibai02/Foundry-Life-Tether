// Push to Foundry Modal: Local Sync, Export, Macro & Release

import { MODULE_ID } from "/scripts/shared/spell-schema.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

export function createPushModal(rootEl, callbacks) {
  let isOpen = false;
  let activeTab = "sync";
  let config = { localFoundryPath: "", moduleId: MODULE_ID };
  let activeSpell = null;
  let pushStatus = null; // { ok, text }
  let isBusy = false;

  function render() {
    if (!isOpen) {
      rootEl.innerHTML = "";
      return;
    }

    const spellId = activeSpell?.id || "life-tether";
    const macroSnippet = `game.modules.get("${MODULE_ID}").api.cast("${spellId}");`;
    const releaseCmds = `git add .\ngit commit -m "Release v2.1.0"\ngit tag v2.1.0\ngit push origin main --tags`;

    let bodyHtml = "";
    if (activeTab === "sync") {
      bodyHtml = `
        <div class="field">
          <label class="field-label" for="pm-foundry-path">
            <span>Local Foundry Module Folder</span>
            <span class="field-val mono">${escapeHtml(config.moduleId || MODULE_ID)}</span>
          </label>
          <input id="pm-foundry-path" type="text" class="mono" placeholder="C:\\Users\\You\\AppData\\Local\\FoundryVTT\\Data\\modules\\life-tether-spell" value="${escapeHtml(config.localFoundryPath || "")}" />
          <span class="dim" style="font-size:11px;">Copies only Foundry runtime files (module.json, README.md, scripts/, styles/, spells/, assets/). Excludes studio/ and tests/.</span>
        </div>
        <div class="toolbar-row" style="gap:8px;">
          <button id="pm-save-cfg" class="btn btn-secondary btn-sm" type="button" ${isBusy ? "disabled" : ""}>Save Path</button>
          <button id="pm-push-local" class="btn btn-primary btn-sm" type="button" ${isBusy ? "disabled" : ""}>${isBusy ? "Pushing..." : "Push to Foundry"}</button>
        </div>
        ${
          pushStatus
            ? `<div class="status-box ${pushStatus.ok ? "ok" : "err"} mono">${escapeHtml(pushStatus.text)}</div>`
            : `<div class="status-box">Ready to sync to your local Foundry VTT Data directory.</div>`
        }
      `;
    } else if (activeTab === "export") {
      bodyHtml = `
        <div class="inspector-card">
          <div class="inspector-card-title">Full Foundry Module Package</div>
          <p class="muted" style="margin:0;font-size:11.5px;">Download a ready-to-install ZIP archive containing only Foundry runtime assets and scripts.</p>
          <div>
            <button id="pm-download-zip" class="btn btn-primary btn-sm" type="button">Download Module .zip</button>
          </div>
        </div>
        <div class="inspector-card">
          <div class="inspector-card-title">Active Spell Definition</div>
          <p class="muted" style="margin:0;font-size:11.5px;">Export <strong>${escapeHtml(activeSpell?.name || "current spell")}</strong> (<span class="mono">${escapeHtml(spellId)}.json</span>) for sharing or backup.</p>
          <div>
            <button id="pm-export-spell" class="btn btn-cyan btn-sm" type="button" ${activeSpell ? "" : "disabled"}>Export Current Spell .json</button>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="field">
          <div class="field-label">
            <span>Foundry Script Macro</span>
            <button id="pm-copy-macro" class="btn btn-cyan btn-xs" type="button">Copy Macro</button>
          </div>
          <pre class="code-block">${escapeHtml(macroSnippet)}</pre>
        </div>
        <div class="field">
          <div class="field-label">
            <span>Git Tag Release Instructions</span>
            <button id="pm-copy-git" class="btn btn-secondary btn-xs" type="button">Copy Commands</button>
          </div>
          <pre class="code-block">${escapeHtml(releaseCmds)}</pre>
          <span class="dim" style="font-size:11px;">Pushing a version tag triggers .github/workflows/release.yml to build and attach the Foundry release ZIP.</span>
        </div>
      `;
    }

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="pm-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="pm-title">
          <div class="modal-header">
            <span id="pm-title" class="modal-title">Push to Foundry &amp; Export</span>
            <button id="pm-close" class="btn btn-ghost btn-xs" type="button">Close</button>
          </div>
          <div class="modal-tabs" role="tablist">
            <button class="modal-tab ${activeTab === "sync" ? "active" : ""}" data-tab="sync" type="button">Local Sync</button>
            <button class="modal-tab ${activeTab === "export" ? "active" : ""}" data-tab="export" type="button">Export</button>
            <button class="modal-tab ${activeTab === "macro" ? "active" : ""}" data-tab="macro" type="button">Macro &amp; Release</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          <div class="modal-footer">
            <button id="pm-done" class="btn btn-secondary btn-sm" type="button">Done</button>
          </div>
        </div>
      </div>
    `;

    rootEl.querySelector("#pm-backdrop")?.addEventListener("click", (e) => {
      if (e.target.id === "pm-backdrop") close();
    });
    rootEl.querySelector("#pm-close")?.addEventListener("click", close);
    rootEl.querySelector("#pm-done")?.addEventListener("click", close);

    rootEl.querySelectorAll(".modal-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.tab;
        render();
      });
    });

    rootEl.querySelector("#pm-save-cfg")?.addEventListener("click", async () => {
      const pathVal = rootEl.querySelector("#pm-foundry-path")?.value?.trim() || "";
      isBusy = true;
      render();
      try {
        const saved = await callbacks.onSaveConfig?.({ localFoundryPath: pathVal, moduleId: config.moduleId || MODULE_ID });
        if (saved) config = saved;
        pushStatus = { ok: true, text: "Saved local Foundry path." };
      } catch (err) {
        pushStatus = { ok: false, text: err.message || "Failed to save config." };
      } finally {
        isBusy = false;
        render();
      }
    });

    rootEl.querySelector("#pm-push-local")?.addEventListener("click", async () => {
      const pathVal = rootEl.querySelector("#pm-foundry-path")?.value?.trim() || "";
      if (!pathVal) {
        pushStatus = { ok: false, text: "Enter a target Foundry module directory first." };
        render();
        return;
      }
      isBusy = true;
      render();
      try {
        const saved = await callbacks.onSaveConfig?.({ localFoundryPath: pathVal, moduleId: config.moduleId || MODULE_ID });
        if (saved) config = saved;
        const result = await callbacks.onPushLocal?.(pathVal);
        const ts = result?.pushedAt ? new Date(result.pushedAt).toLocaleString() : new Date().toLocaleString();
        pushStatus = {
          ok: true,
          text: `Synced ${result?.fileCount ?? 0} files to ${result?.targetDir || pathVal} at ${ts}.`
        };
      } catch (err) {
        pushStatus = { ok: false, text: err.message || "Local push failed." };
      } finally {
        isBusy = false;
        render();
      }
    });

    rootEl.querySelector("#pm-download-zip")?.addEventListener("click", () => {
      callbacks.onDownloadZip?.();
    });

    rootEl.querySelector("#pm-export-spell")?.addEventListener("click", () => {
      if (!activeSpell) return;
      const blob = new Blob([JSON.stringify(activeSpell, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeSpell.id || "spell"}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      callbacks.onToast?.(`Exported ${activeSpell.id}.json`, "success");
    });

    rootEl.querySelector("#pm-copy-macro")?.addEventListener("click", async () => {
      await copyText(macroSnippet);
      callbacks.onToast?.("Copied Foundry macro to clipboard.", "success");
    });

    rootEl.querySelector("#pm-copy-git")?.addEventListener("click", async () => {
      await copyText(releaseCmds);
      callbacks.onToast?.("Copied git release commands.", "success");
    });
  }

  function open({ spell, config: nextConfig }) {
    activeSpell = spell || null;
    if (nextConfig) config = { ...config, ...nextConfig };
    pushStatus = null;
    isOpen = true;
    activeTab = "sync";
    render();
  }

  function close() {
    isOpen = false;
    render();
  }

  return {
    open,
    close,
    isOpen: () => isOpen
  };
}
