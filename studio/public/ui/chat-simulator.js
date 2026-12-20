// Bottom Dock: Live Foundry Chat Log Simulator (Standard & DM Resolution Cards)

import { renderChatCardHtml, renderResolutionCardHtml } from "/scripts/shared/chat-renderer.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(ts) {
  const d = new Date(ts || Date.now());
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function createChatSimulator(container, callbacks) {
  let entries = [];
  let isGM = true;

  container.innerHTML = `
    <div class="chat-dock-header">
      <div class="chat-dock-title">
        <span>Foundry Chat Log Simulator</span>
        <span id="chat-count" class="pill mono">0</span>
      </div>
      <div class="chat-dock-controls">
        <div class="segmented" role="group" aria-label="View Role">
          <button id="chat-role-gm" class="active" type="button" title="View as Game Master">GM View</button>
          <button id="chat-role-player" type="button" title="View as Player (GM-only buttons disabled)">Player View</button>
        </div>
        <button id="chat-clear-btn" class="btn btn-ghost btn-xs" type="button">Clear Log</button>
      </div>
    </div>
    <div id="chat-dock-scroll" class="chat-dock-scroll">
      <div class="empty-state">Cast a spell or trigger an event to inspect live Foundry chat cards.</div>
    </div>
  `;

  const countEl = container.querySelector("#chat-count");
  const btnGM = container.querySelector("#chat-role-gm");
  const btnPlayer = container.querySelector("#chat-role-player");
  const btnClear = container.querySelector("#chat-clear-btn");
  const scrollEl = container.querySelector("#chat-dock-scroll");

  btnGM.addEventListener("click", () => {
    isGM = true;
    btnGM.classList.add("active");
    btnPlayer.classList.remove("active");
    callbacks.onRoleChange?.(true);
    render();
  });

  btnPlayer.addEventListener("click", () => {
    isGM = false;
    btnPlayer.classList.add("active");
    btnGM.classList.remove("active");
    callbacks.onRoleChange?.(false);
    render();
  });

  btnClear.addEventListener("click", () => {
    entries = [];
    render();
  });

  function render() {
    countEl.textContent = String(entries.length);
    if (!entries.length) {
      scrollEl.innerHTML = `<div class="empty-state">Cast a spell or trigger an event to inspect live Foundry chat cards.</div>`;
      return;
    }

    scrollEl.innerHTML = entries
      .map((entry, entryIdx) => {
        if (entry.kind === "system") {
          return `
            <div class="chat-entry-system ${escapeHtml(entry.tone || "")}">
              <span>${escapeHtml(entry.text)}</span>
              <span class="dim mono">${formatTime(entry.timestamp)}</span>
            </div>
          `;
        }

        if (entry.kind === "resolution") {
          const resHtml = renderResolutionCardHtml(entry.resolution, {
            isGM,
            assetBasePath: "/assets/textures/"
          });
          return `
            <div class="chat-entry" data-entry-idx="${entryIdx}">
              <div class="chat-entry-meta">
                <span class="chat-entry-sender">${escapeHtml(entry.sender || entry.resolution?.casterName || "Spell Forge")}</span>
                <span class="mono">Resolution | ${formatTime(entry.timestamp)}</span>
              </div>
              ${resHtml}
            </div>
          `;
        }

        const cardHtml = renderChatCardHtml(entry.chatConfig, entry.vars || {}, entry.meta || {}, { isGM });
        return `
          <div class="chat-entry" data-entry-idx="${entryIdx}">
            <div class="chat-entry-meta">
              <span class="chat-entry-sender">${escapeHtml(entry.sender || "Spell Forge")}</span>
              <span class="mono">${escapeHtml(entry.eventName || "")} | ${formatTime(entry.timestamp)}</span>
            </div>
            ${cardHtml}
          </div>
        `;
      })
      .join("");

    // Re-apply persisted disabled/applied state for standard card buttons already executed
    scrollEl.querySelectorAll(".chat-entry").forEach((entryEl) => {
      const entryIdx = Number(entryEl.dataset.entryIdx);
      const entry = entries[entryIdx];
      if (!entry || entry.kind === "resolution" || !entry.appliedBtns || !entry.appliedBtns.size) return;
      entryEl.querySelectorAll(".sf-chat-btn").forEach((btn, btnIdx) => {
        const key = btn.dataset.sfBtnId || String(btnIdx);
        if (entry.appliedBtns.has(key)) {
          btn.disabled = true;
          btn.classList.add("sf-btn-disabled");
          const label = btn.textContent?.trim() || "Applied";
          if (!label.endsWith("(Applied)")) {
            btn.textContent = `${label} (Applied)`;
          }
          btn.title = "Already applied";
        }
      });
    });

    scrollEl.querySelectorAll(".sf-chat-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const gmOnly = btn.dataset.sfGmOnly === "true";
        if (gmOnly && !isGM) return;

        const action = btn.dataset.sfAction || "";
        const entryEl = btn.closest(".chat-entry");
        const entryIdx = entryEl ? Number(entryEl.dataset.entryIdx) : -1;
        const entry = entryIdx >= 0 ? entries[entryIdx] : null;

        if (entry?.kind === "resolution") {
          callbacks.onResolutionAction?.({
            action,
            entryIdx,
            resolution: entry.resolution,
            targetId: btn.dataset.sfTargetId || "",
            mode: btn.dataset.sfMode || "",
            spellId: btn.dataset.sfSpellId || entry.resolution?.spellId || "",
            rerender: () => render()
          });
          return;
        }

        if (action === "applyDamage" && entry) {
          if (!entry.appliedBtns) entry.appliedBtns = new Set();
          const btnIdx = Array.from(entryEl.querySelectorAll(".sf-chat-btn")).indexOf(btn);
          const key = btn.dataset.sfBtnId || String(btnIdx);
          entry.appliedBtns.add(key);
        }

        callbacks.onChatAction?.({
          action,
          spellId: btn.dataset.sfSpellId || "",
          casterId: btn.dataset.sfCasterId || "",
          targetId: btn.dataset.sfTargetId || "",
          damage: Number(btn.dataset.sfDamage || 0),
          damageType: btn.dataset.sfDamageType || "",
          eventName: btn.dataset.sfEvent || "",
          label: btn.textContent?.trim() || ""
        });

        if (action === "applyDamage" && entry) {
          render();
        }
      });
    });

    scrollEl.scrollTop = scrollEl.scrollHeight;
  }

  return {
    addCard({ sender, eventName, chatConfig, vars, meta }) {
      if (!chatConfig || chatConfig.enabled === false) return;
      entries.push({
        kind: "card",
        sender: sender || vars?.caster || "Spell Forge",
        eventName,
        chatConfig: JSON.parse(JSON.stringify(chatConfig)),
        vars: { ...(vars || {}) },
        meta: { assetBasePath: "/assets/textures/", ...(meta || {}) },
        timestamp: Date.now()
      });
      if (entries.length > 60) entries = entries.slice(-60);
      render();
    },
    addResolution(resolution) {
      if (!resolution) return;
      entries.push({
        kind: "resolution",
        sender: resolution.casterName || "Spell Forge",
        resolution: JSON.parse(JSON.stringify(resolution)),
        timestamp: Date.now()
      });
      if (entries.length > 60) entries = entries.slice(-60);
      render();
    },
    addSystem(text, tone = "") {
      entries.push({
        kind: "system",
        text,
        tone,
        timestamp: Date.now()
      });
      if (entries.length > 60) entries = entries.slice(-60);
      render();
    },
    clear() {
      entries = [];
      render();
    },
    getIsGM() {
      return isGM;
    }
  };
}
