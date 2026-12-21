// Right Inspector Tab 3: Chat Card Editor & Live Preview

import {
  EVENT_NAMES,
  EVENT_LABELS,
  CHAT_TEXT_EFFECTS,
  PLACEHOLDERS,
  createDefaultChatConfig
} from "../spell-schema.js";
import { renderChatCardHtml } from "../chat-renderer.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const ICONS = {
  plus: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`
};

const ACTIONS = ["applyDamage", "breakEffect", "allowLos", "triggerEvent"];
const STYLES = ["primary", "danger", "success", "neutral"];

export function renderChatEditor(container, state, callbacks) {
  const { spell, eventName, textures, previewVars, isGM, assetBasePath } = state;
  if (!spell) {
    container.innerHTML = `<div class="empty-state">Select or create a spell to edit chat cards.</div>`;
    return;
  }

  if (!spell.events) spell.events = {};
  if (!spell.events[eventName]) {
    spell.events[eventName] = { visuals: [], texts: [], chat: createDefaultChatConfig(spell.name) };
  }
  const ev = spell.events[eventName];
  if (!ev.chat) ev.chat = createDefaultChatConfig(spell.name);
  const chat = ev.chat;
  if (!Array.isArray(chat.body)) chat.body = [];
  if (!Array.isArray(chat.buttons)) chat.buttons = [];

  const allEventNames = Array.from(new Set([...EVENT_NAMES, ...Object.keys(spell.events || {})]));
  const texList = textures || [];
  const placeholderList = Array.isArray(PLACEHOLDERS) ? PLACEHOLDERS : [
    "{{caster}}", "{{target}}", "{{spell}}", "{{level}}", "{{damage}}", "{{damageType}}", "{{maxTargets}}"
  ];
  const hex = /^#[0-9a-f]{6}$/i.test(String(chat.accentColor || "")) ? chat.accentColor : "#10b981";
  let lastFocusedTextarea = null;

  function renderPreview() {
    const box = container.querySelector("#ce-preview-box");
    if (!box) return;
    if (chat.enabled === false) {
      box.innerHTML = `<div class="empty-state" style="padding:10px;">Chat card disabled for ${escapeHtml(eventName)}.</div>`;
      return;
    }
    box.innerHTML = renderChatCardHtml(
      chat,
      previewVars || {
        caster: "Wizard",
        target: "Goblin",
        spell: spell.name,
        level: spell.level ?? 3,
        damage: spell.mechanics?.defaultDamage ?? 16,
        damageType: spell.mechanics?.damageType || "necrotic",
        maxTargets: 2
      },
      {
        spellId: spell.id,
        casterId: "caster",
        targetId: "target-1",
        damage: spell.mechanics?.defaultDamage ?? 16,
        damageType: spell.mechanics?.damageType || "necrotic",
        assetBasePath: assetBasePath || "/assets/textures/"
      },
      { isGM: isGM !== false }
    );
  }

  container.innerHTML = `
    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Chat Card Settings</span>
        <label class="check-row">
          <input id="ce-enabled" type="checkbox" ${chat.enabled !== false ? "checked" : ""} />
          <span>Enabled</span>
        </label>
      </div>
      <div class="field-grid">
        <div class="field field-full">
          <label class="field-label">Spell Events</label>
          <div class="event-pill-bar" role="tablist" aria-label="Spell Events">
            ${allEventNames
              .map((n) => {
                const enabled = spell.events?.[n]?.chat?.enabled !== false && Boolean(spell.events?.[n]?.chat?.body?.length || spell.events?.[n]?.chat?.title);
                const label = (EVENT_LABELS || {})[n] || n;
                return `<button class="event-pill ${n === eventName ? "active" : ""}" data-ev-pill="${escapeHtml(n)}" type="button"><span>${escapeHtml(label)}</span><span class="event-pill-count">${enabled ? 1 : 0}</span></button>`;
              })
              .join("")}
          </div>
        </div>
        <div class="field field-full">
          <label class="field-label">Card Title</label>
          <input id="ce-title" type="text" value="${escapeHtml(chat.title || "")}" placeholder="{{spell}}" />
        </div>
        <div class="field">
          <label class="field-label">Accent Color</label>
          <div class="color-input-row">
            <input id="ce-accent-picker" type="color" value="${escapeHtml(hex)}" />
            <input id="ce-accent-text" type="text" value="${escapeHtml(chat.accentColor || hex)}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label">Text Effect</label>
          <select id="ce-text-effect">
            ${CHAT_TEXT_EFFECTS.map((ef) => `<option value="${escapeHtml(ef)}" ${chat.textEffect === ef ? "selected" : ""}>${escapeHtml(ef)}</option>`).join("")}
          </select>
        </div>
        <div class="field field-full">
          <label class="field-label">Card Icon (from textures)</label>
          <select id="ce-icon">
            <option value="">None</option>
            ${texList.map((t) => `<option value="${escapeHtml(t.name)}" ${chat.icon === t.name ? "selected" : ""}>${escapeHtml(t.name)}</option>`).join("")}
          </select>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Body Paragraphs (${chat.body.length})</span>
        <button id="ce-add-para" class="btn btn-primary btn-xs" type="button">${ICONS.plus}<span>Add</span></button>
      </div>
      <div class="chip-row" title="Click to insert placeholder into focused paragraph">
        ${placeholderList.map((p) => {
          const token = typeof p === "string" ? p : p.token || `{{${p.key}}}`;
          return `<button class="chip" type="button" data-insert="${escapeHtml(token)}">${escapeHtml(token)}</button>`;
        }).join("")}
      </div>
      <div style="display:flex;flex-direction:column;gap:5px;">
        ${
          chat.body.length
            ? chat.body
                .map(
                  (line, i) => `
                  <div class="para-item">
                    <textarea data-para-idx="${i}" placeholder="Supports **bold** and *italic*...">${escapeHtml(line)}</textarea>
                    <button class="btn btn-ghost btn-icon-sm" data-del-para="${i}" type="button" title="Remove paragraph">${ICONS.trash}</button>
                  </div>
                `
                )
                .join("")
            : `<div class="empty-state" style="padding:8px;">No body paragraphs yet.</div>`
        }
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>DM Action Buttons (${chat.buttons.length})</span>
        <button id="ce-add-btn" class="btn btn-primary btn-xs" type="button">${ICONS.plus}<span>Add Button</span></button>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${
          chat.buttons.length
            ? chat.buttons
                .map(
                  (b, i) => `
                  <div class="dm-btn-editor" data-btn-idx="${i}">
                    <div style="display:flex;align-items:center;gap:5px;flex-wrap:nowrap;">
                      <input style="flex:1 1 auto;min-width:0;" type="text" data-bkey="label" data-bidx="${i}" value="${escapeHtml(b.label || "")}" placeholder="Button label" />
                      <button class="btn btn-ghost btn-icon-sm" style="flex:0 0 auto;" data-del-btn="${i}" type="button" title="Remove button">${ICONS.trash}</button>
                    </div>
                    <div class="field-grid">
                      <div class="field">
                        <label class="field-label">Action</label>
                        <select data-bkey="action" data-bidx="${i}">
                          ${ACTIONS.map((a) => `<option value="${a}" ${b.action === a ? "selected" : ""}>${a}</option>`).join("")}
                        </select>
                      </div>
                      <div class="field">
                        <label class="field-label">Style</label>
                        <select data-bkey="style" data-bidx="${i}">
                          ${STYLES.map((s) => `<option value="${s}" ${b.style === s ? "selected" : ""}>${s}</option>`).join("")}
                        </select>
                      </div>
                      <div class="field">
                        <label class="field-label">Event (optional)</label>
                        <input type="text" data-bkey="eventName" data-bidx="${i}" value="${escapeHtml(b.eventName || "")}" placeholder="onEnd" />
                      </div>
                      <div class="field" style="justify-content:flex-end;">
                        <label class="check-row">
                          <input type="checkbox" data-bkey="gmOnly" data-bidx="${i}" ${b.gmOnly ? "checked" : ""} />
                          <span>GM Only</span>
                        </label>
                      </div>
                    </div>
                  </div>
                `
                )
                .join("")
            : `<div class="empty-state" style="padding:8px;">No interactive buttons.</div>`
        }
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Live Card Preview</span>
        <span class="pill ${isGM !== false ? "pill-emerald" : "pill-amber"}">${isGM !== false ? "GM" : "Player"}</span>
      </div>
      <div id="ce-preview-box" class="chat-preview-box"></div>
    </div>
  `;

  renderPreview();

  container.querySelectorAll("[data-ev-pill]").forEach((btn) => {
    btn.addEventListener("click", () => {
      callbacks.onSelectEvent?.(btn.dataset.evPill);
    });
  });

  container.querySelector("#ce-enabled")?.addEventListener("change", (e) => {
    chat.enabled = e.target.checked;
    renderPreview();
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  container.querySelector("#ce-title")?.addEventListener("input", (e) => {
    chat.title = e.target.value;
    renderPreview();
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  const accentPicker = container.querySelector("#ce-accent-picker");
  const accentText = container.querySelector("#ce-accent-text");
  accentPicker?.addEventListener("input", () => {
    chat.accentColor = accentPicker.value;
    if (accentText) accentText.value = accentPicker.value;
    renderPreview();
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });
  accentText?.addEventListener("input", () => {
    chat.accentColor = accentText.value;
    if (accentPicker && /^#[0-9a-f]{6}$/i.test(accentText.value)) {
      accentPicker.value = accentText.value;
    }
    renderPreview();
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  container.querySelector("#ce-text-effect")?.addEventListener("change", (e) => {
    chat.textEffect = e.target.value;
    renderPreview();
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  container.querySelector("#ce-icon")?.addEventListener("change", (e) => {
    chat.icon = e.target.value;
    renderPreview();
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  container.querySelector("#ce-add-para")?.addEventListener("click", () => {
    chat.body.push("**{{caster}}** invokes **{{spell}}** on **{{target}}**.");
    callbacks.onSpellChange?.({ preview: false, rerender: true });
  });

  container.querySelectorAll("[data-para-idx]").forEach((ta) => {
    ta.addEventListener("focus", () => { lastFocusedTextarea = ta; });
    ta.addEventListener("input", () => {
      const idx = Number(ta.dataset.paraIdx);
      chat.body[idx] = ta.value;
      renderPreview();
      callbacks.onSpellChange?.({ preview: false, rerender: false });
    });
  });

  container.querySelectorAll("[data-del-para]").forEach((btn) => {
    btn.addEventListener("click", () => {
      chat.body.splice(Number(btn.dataset.delPara), 1);
      callbacks.onSpellChange?.({ preview: false, rerender: true });
    });
  });

  container.querySelectorAll("[data-insert]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const ta = lastFocusedTextarea || container.querySelector("[data-para-idx]");
      if (!ta) return;
      const token = chip.dataset.insert;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      ta.value = ta.value.slice(0, start) + token + ta.value.slice(end);
      chat.body[Number(ta.dataset.paraIdx)] = ta.value;
      ta.focus();
      ta.setSelectionRange(start + token.length, start + token.length);
      renderPreview();
      callbacks.onSpellChange?.({ preview: false, rerender: false });
    });
  });

  container.querySelector("#ce-add-btn")?.addEventListener("click", () => {
    chat.buttons.push({
      id: `btn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      label: "Apply Damage",
      action: "applyDamage",
      style: "danger",
      gmOnly: true,
      eventName: ""
    });
    callbacks.onSpellChange?.({ preview: false, rerender: true });
  });

  container.querySelectorAll("[data-del-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      chat.buttons.splice(Number(btn.dataset.delBtn), 1);
      callbacks.onSpellChange?.({ preview: false, rerender: true });
    });
  });

  container.querySelectorAll("[data-bkey]").forEach((input) => {
    const evType = input.type === "checkbox" || input.tagName === "SELECT" ? "change" : "input";
    input.addEventListener(evType, () => {
      const idx = Number(input.dataset.bidx);
      const key = input.dataset.bkey;
      const targetBtn = chat.buttons[idx];
      if (!targetBtn) return;
      targetBtn[key] = input.type === "checkbox" ? input.checked : input.value;
      renderPreview();
      callbacks.onSpellChange?.({ preview: false, rerender: false });
    });
  });
}
