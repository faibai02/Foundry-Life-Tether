// Right Inspector Tab 2: Battlemap Text Animations Editor

import {
  EVENT_NAMES,
  EVENT_LABELS,
  TEXT_PRESETS,
  PLACEHOLDERS,
  createDefaultTextLayer
} from "/scripts/shared/spell-schema.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

const ICONS = {
  plus: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.77 21.77 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`
};

function colorField(key, label, value) {
  const hex = /^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : "#ffffff";
  return `
    <div class="field">
      <label class="field-label">${escapeHtml(label)}</label>
      <div class="color-input-row">
        <input type="color" data-key="${escapeHtml(key)}" data-color-pair="1" value="${escapeHtml(hex)}" />
        <input type="text" data-key="${escapeHtml(key)}" data-color-pair="1" value="${escapeHtml(value || hex)}" />
      </div>
    </div>
  `;
}

export function renderTextEditor(container, state, callbacks) {
  const { spell, eventName, selectedTextIndex, textEnabled } = state;
  if (!spell) {
    container.innerHTML = `<div class="empty-state">Select or create a spell to edit text animations.</div>`;
    return;
  }

  if (!spell.events) spell.events = {};
  if (!spell.events[eventName]) {
    spell.events[eventName] = { visuals: [], texts: [], chat: { enabled: false, title: spell.name, body: [], buttons: [] } };
  }
  const ev = spell.events[eventName];
  if (!Array.isArray(ev.texts)) ev.texts = [];

  const texts = ev.texts;
  const selIdx = selectedTextIndex >= 0 && selectedTextIndex < texts.length ? selectedTextIndex : texts.length ? 0 : -1;
  const sel = selIdx >= 0 ? texts[selIdx] : null;
  if (!spell.mechanics) spell.mechanics = {};
  if (!spell.mechanics.phrasePool) {
    spell.mechanics.phrasePool = { enabled: false, phrases: [], avoidRepeat: true };
  }
  const pool = spell.mechanics.phrasePool;
  if (!Array.isArray(pool.phrases)) pool.phrases = [];
  const textPresets = Array.from(new Set([...(Array.isArray(TEXT_PRESETS) ? TEXT_PRESETS : []), "throw"]));
  const allEventNames = Array.from(new Set([...EVENT_NAMES, ...Object.keys(spell.events || {})]));
  const placeholderList = Array.from(new Set([
    ...(Array.isArray(PLACEHOLDERS) ? PLACEHOLDERS : [
      "{{caster}}", "{{target}}", "{{spell}}", "{{level}}", "{{damage}}", "{{damageType}}", "{{maxTargets}}"
    ]),
    "{{phrase}}"
  ]));

  container.innerHTML = `
    ${
      textEnabled === false
        ? `<div class="inline-hint">
             <span>Battlemap Text FX is currently <strong>OFF</strong>.</span>
             <span class="dim">Use "Text FX" on toolbar or "Test Text" below.</span>
           </div>`
        : ""
    }
    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Spell Events</span>
        <span class="mono dim">${escapeHtml(eventName)}</span>
      </div>
      <div class="event-pill-bar" role="tablist" aria-label="Spell Events">
        ${allEventNames
          .map((n) => {
            const count = Array.isArray(spell.events?.[n]?.texts) ? spell.events[n].texts.length : 0;
            const label = (EVENT_LABELS || {})[n] || n;
            return `<button class="event-pill ${n === eventName ? "active" : ""}" data-ev-pill="${escapeHtml(n)}" type="button"><span>${escapeHtml(label)}</span><span class="event-pill-count">${count}</span></button>`;
          })
          .join("")}
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Text Animations (${texts.length})</span>
        <div class="btn-group">
          <button id="te-test-btn" class="btn btn-cyan btn-xs" type="button" ${sel ? "" : "disabled"}>${ICONS.play}<span>Test Text</span></button>
          <button id="te-add-btn" class="btn btn-primary btn-xs" type="button">${ICONS.plus}<span>Add</span></button>
        </div>
      </div>
      <div class="layer-list">
        ${
          texts.length
            ? texts
                .map(
                  (t, i) => `
                  <div class="layer-row ${i === selIdx ? "selected" : ""} ${t.enabled === false ? "is-hidden" : ""}" data-idx="${i}">
                    <span class="layer-swatch" style="background:${escapeHtml(t.color || "#ffffff")}"></span>
                    <div class="layer-info">
                      <div class="layer-name">${escapeHtml(t.text || t.name || "Text")}</div>
                      <div class="layer-type">${escapeHtml(t.preset || "floatUp")} | ${escapeHtml(t.anchor || "caster")}</div>
                    </div>
                    <div class="layer-actions">
                      <button class="btn btn-ghost btn-icon-sm" data-act="dup" data-idx="${i}" type="button" title="Duplicate">${ICONS.copy}</button>
                      <button class="btn btn-ghost btn-icon-sm" data-act="toggle" data-idx="${i}" type="button" title="${t.enabled === false ? "Show" : "Hide"}">${t.enabled === false ? ICONS.eyeOff : ICONS.eye}</button>
                      <button class="btn btn-ghost btn-icon-sm" data-act="del" data-idx="${i}" type="button" title="Delete">${ICONS.trash}</button>
                    </div>
                  </div>
                `
                )
                .join("")
            : `<div class="empty-state" style="padding:12px;">No text animations on ${escapeHtml(eventName)}.</div>`
        }
      </div>
    </div>

    ${
      sel
        ? `
        <div class="inspector-card">
          <div class="inspector-card-title">Text Content</div>
          <div class="field">
            <label class="field-label">Layer Label</label>
            <input type="text" data-key="name" value="${escapeHtml(sel.name || "")}" />
          </div>
          <div class="field">
            <label class="field-label">Displayed Text</label>
            <input id="te-text-input" type="text" data-key="text" value="${escapeHtml(sel.text || "")}" placeholder="e.g. {{phrase}}" />
          </div>
          <label class="check-row" style="margin-top:2px;">
            <input type="checkbox" data-key="alwaysShow" ${sel.alwaysShow ? "checked" : ""} />
            <span>Always show (bypass Text FX: OFF)</span>
          </label>
          <div class="chip-row" title="Click to insert placeholder">
            ${placeholderList.map((p) => {
              const token = typeof p === "string" ? p : p.token || `{{${p.key}}}`;
              return `<button class="chip" type="button" data-insert="${escapeHtml(token)}">${escapeHtml(token)}</button>`;
            }).join("")}
          </div>
        </div>

        <div class="inspector-card">
          <div class="inspector-card-title">Motion &amp; Timing</div>
          <div class="field-grid">
            <div class="field">
              <label class="field-label">Preset</label>
              <select data-key="preset">
                ${textPresets.map((p) => `<option value="${escapeHtml(p)}" ${sel.preset === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label class="field-label">Anchor</label>
              <select data-key="anchor">
                ${["caster", "target", "midpoint", "canvasTop"].map((a) => `<option value="${a}" ${sel.anchor === a ? "selected" : ""}>${a}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label class="field-label">Offset X</label>
              <input type="number" data-key="offsetX" data-num="1" value="${safeNum(sel.offsetX, 0)}" step="2" />
            </div>
            <div class="field">
              <label class="field-label">Offset Y</label>
              <input type="number" data-key="offsetY" data-num="1" value="${safeNum(sel.offsetY, -45)}" step="2" />
            </div>
            <div class="field">
              <label class="field-label">Delay (ms)</label>
              <input type="number" data-key="delay" data-num="1" min="0" value="${safeNum(sel.delay, 0)}" step="50" />
            </div>
            <div class="field">
              <label class="field-label">Duration (ms)</label>
              <input type="number" data-key="duration" data-num="1" min="100" value="${safeNum(sel.duration, 1500)}" step="50" />
            </div>
            <div class="field">
              <label class="field-label">Fade In (ms)</label>
              <input type="number" data-key="fadeIn" data-num="1" min="0" value="${safeNum(sel.fadeIn, 150)}" step="25" />
            </div>
            <div class="field">
              <label class="field-label">Fade Out (ms)</label>
              <input type="number" data-key="fadeOut" data-num="1" min="0" value="${safeNum(sel.fadeOut, 300)}" step="25" />
            </div>
            <div class="field">
              <div class="field-label"><span>Float Distance</span><span class="field-val" data-readout="floatDistance">${safeNum(sel.floatDistance, 38)}px</span></div>
              <input type="range" data-key="floatDistance" data-num="1" data-unit="px" min="-120" max="160" step="2" value="${safeNum(sel.floatDistance, 38)}" />
            </div>
            <div class="field">
              <div class="field-label"><span>Intensity</span><span class="field-val" data-readout="intensity">${safeNum(sel.intensity, 1)}</span></div>
              <input type="range" data-key="intensity" data-num="1" min="0" max="3" step="0.1" value="${safeNum(sel.intensity, 1)}" />
            </div>
          </div>
        </div>

        <div class="inspector-card">
          <div class="inspector-card-title">Typography &amp; Glow</div>
          <div class="field-grid">
            <div class="field field-full">
              <label class="field-label">Font Family</label>
              <select data-key="fontFamily">
                ${[
                  'system-ui, "Segoe UI", sans-serif',
                  'Georgia, "Times New Roman", serif',
                  'ui-monospace, Consolas, monospace',
                  'Impact, "Arial Black", sans-serif',
                  '"Trebuchet MS", sans-serif'
                ].map((f) => `<option value="${escapeHtml(f)}" ${sel.fontFamily === f ? "selected" : ""}>${escapeHtml(f.split(",")[0].replace(/"/g, ""))}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <div class="field-label"><span>Font Size</span><span class="field-val" data-readout="fontSize">${safeNum(sel.fontSize, 22)}px</span></div>
              <input type="range" data-key="fontSize" data-num="1" data-unit="px" min="10" max="64" step="1" value="${safeNum(sel.fontSize, 22)}" />
            </div>
            <div class="field">
              <label class="field-label">Font Weight</label>
              <select data-key="fontWeight">
                ${["400", "600", "700", "800", "900"].map((w) => `<option value="${w}" ${String(sel.fontWeight || "700") === w ? "selected" : ""}>${w}</option>`).join("")}
              </select>
            </div>
            ${colorField("color", "Fill Color", sel.color || "#6ee7b7")}
            ${colorField("strokeColor", "Stroke Color", sel.strokeColor || "#05070a")}
            <div class="field">
              <div class="field-label"><span>Stroke Width</span><span class="field-val" data-readout="strokeWidth">${safeNum(sel.strokeWidth, 4)}px</span></div>
              <input type="range" data-key="strokeWidth" data-num="1" data-unit="px" min="0" max="10" step="0.5" value="${safeNum(sel.strokeWidth, 4)}" />
            </div>
            <div class="field">
              <div class="field-label"><span>Letter Spacing</span><span class="field-val" data-readout="letterSpacing">${safeNum(sel.letterSpacing, 1)}px</span></div>
              <input type="range" data-key="letterSpacing" data-num="1" data-unit="px" min="-2" max="12" step="0.5" value="${safeNum(sel.letterSpacing, 1)}" />
            </div>
            ${colorField("glowColor", "Glow Color", sel.glowColor || "#10b981")}
            <div class="field">
              <div class="field-label"><span>Glow Blur</span><span class="field-val" data-readout="glowBlur">${safeNum(sel.glowBlur, 12)}px</span></div>
              <input type="range" data-key="glowBlur" data-num="1" data-unit="px" min="0" max="40" step="1" value="${safeNum(sel.glowBlur, 12)}" />
            </div>
          </div>
        </div>
      `
        : ""
    }
    <div class="inspector-card" id="te-phrase-pool-card">
      <div class="inspector-card-title">
        <span>Thrown Phrase Pool</span>
        <span class="pill mono" id="te-phrase-count">${pool.phrases.length} phrase${pool.phrases.length === 1 ? "" : "s"}</span>
      </div>
      <div class="field-grid">
        <label class="check-row">
          <input id="te-pool-enabled" type="checkbox" ${pool.enabled ? "checked" : ""} />
          <span>Enable Phrase Pool</span>
        </label>
        <label class="check-row">
          <input id="te-pool-norepeat" type="checkbox" ${pool.avoidRepeat !== false ? "checked" : ""} />
          <span>Avoid Repeats</span>
        </label>
      </div>
      <div style="display:flex;gap:5px;align-items:center;">
        <input id="te-pool-add-input" type="text" placeholder="Add an insult or phrase..." style="flex:1 1 auto;min-width:0;" />
        <button id="te-pool-add-btn" class="btn btn-primary btn-xs" type="button" style="flex:0 0 auto;">${ICONS.plus}<span>Add</span></button>
      </div>
      <div class="layer-list" id="te-pool-list" style="max-height:140px;">
        ${
          pool.phrases.length
            ? pool.phrases
                .map(
                  (ph, pi) => `
                  <div class="layer-row" style="padding:4px 7px;cursor:default;">
                    <span class="serif truncate" style="flex:1 1 auto;font-size:11.5px;" title="${escapeHtml(ph)}">${escapeHtml(ph)}</span>
                    <button class="btn btn-ghost btn-icon-sm" data-del-phrase="${pi}" type="button" title="Remove phrase">${ICONS.trash}</button>
                  </div>
                `
                )
                .join("")
            : `<div class="empty-state" style="padding:8px;">No phrases yet. Add one above or paste below.</div>`
        }
      </div>
      <div class="field">
        <label class="field-label">Bulk Edit (one per line)</label>
        <textarea id="te-pool-bulk" style="min-height:76px;font-size:11.5px;" placeholder="One phrase per line...">${escapeHtml(pool.phrases.join("\n"))}</textarea>
      </div>
    </div>
  `;

  // Phrase Pool handlers
  const updatePhraseCount = () => {
    const badge = container.querySelector("#te-phrase-count");
    if (badge) badge.textContent = `${pool.phrases.length} phrase${pool.phrases.length === 1 ? "" : "s"}`;
  };

  container.querySelector("#te-pool-enabled")?.addEventListener("change", (e) => {
    pool.enabled = e.target.checked;
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  container.querySelector("#te-pool-norepeat")?.addEventListener("change", (e) => {
    pool.avoidRepeat = e.target.checked;
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  const addPhraseFromInput = () => {
    const inp = container.querySelector("#te-pool-add-input");
    const val = (inp?.value || "").trim();
    if (!val) return;
    pool.phrases.push(val);
    pool.enabled = true;
    callbacks.onSpellChange?.({ preview: false, rerender: true });
  };

  container.querySelector("#te-pool-add-btn")?.addEventListener("click", addPhraseFromInput);
  container.querySelector("#te-pool-add-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addPhraseFromInput();
    }
  });

  container.querySelectorAll("[data-del-phrase]").forEach((btn) => {
    btn.addEventListener("click", () => {
      pool.phrases.splice(Number(btn.dataset.delPhrase), 1);
      callbacks.onSpellChange?.({ preview: false, rerender: true });
    });
  });

  container.querySelector("#te-pool-bulk")?.addEventListener("input", (e) => {
    pool.phrases = String(e.target.value || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    updatePhraseCount();
    const listEl = container.querySelector("#te-pool-list");
    if (listEl) {
      listEl.innerHTML = pool.phrases.length
        ? pool.phrases
            .map(
              (ph, pi) => `
              <div class="layer-row" style="padding:4px 7px;cursor:default;">
                <span class="serif truncate" style="flex:1 1 auto;font-size:11.5px;" title="${escapeHtml(ph)}">${escapeHtml(ph)}</span>
                <button class="btn btn-ghost btn-icon-sm" data-del-phrase="${pi}" type="button" title="Remove phrase">${ICONS.trash}</button>
              </div>
            `
            )
            .join("")
        : `<div class="empty-state" style="padding:8px;">No phrases yet.</div>`;
      listEl.querySelectorAll("[data-del-phrase]").forEach((btn) => {
        btn.addEventListener("click", () => {
          pool.phrases.splice(Number(btn.dataset.delPhrase), 1);
          callbacks.onSpellChange?.({ preview: false, rerender: true });
        });
      });
    }
    callbacks.onSpellChange?.({ preview: false, rerender: false });
  });

  container.querySelectorAll("[data-ev-pill]").forEach((btn) => {
    btn.addEventListener("click", () => {
      callbacks.onSelectEvent?.(btn.dataset.evPill);
    });
  });

  container.querySelector("#te-add-btn")?.addEventListener("click", () => {
    const t = createDefaultTextLayer({ enabled: true });
    t.enabled = true;
    t.text = spell.name ? spell.name.toUpperCase() : "SPELL TEXT";
    ev.texts.push(t);
    callbacks.onSelectTextIndex?.(ev.texts.length - 1);
    callbacks.onSpellChange?.({ preview: true, rerender: true });
  });

  container.querySelector("#te-test-btn")?.addEventListener("click", () => {
    callbacks.onTestText?.();
  });

  container.querySelectorAll(".layer-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      callbacks.onSelectTextIndex?.(Number(row.dataset.idx));
    });
  });

  container.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      const act = btn.dataset.act;
      if (act === "dup") {
        const clone = JSON.parse(JSON.stringify(ev.texts[idx]));
        clone.id = `txt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        ev.texts.splice(idx + 1, 0, clone);
        callbacks.onSelectTextIndex?.(idx + 1);
      } else if (act === "toggle") {
        ev.texts[idx].enabled = ev.texts[idx].enabled === false;
      } else if (act === "del") {
        ev.texts.splice(idx, 1);
        callbacks.onSelectTextIndex?.(Math.min(selIdx, ev.texts.length - 1));
      }
      callbacks.onSpellChange?.({ preview: true, rerender: true });
    });
  });

  if (sel) {
    container.querySelectorAll("[data-insert]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const input = container.querySelector("#te-text-input");
        if (!input) return;
        const token = chip.dataset.insert;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.value = input.value.slice(0, start) + token + input.value.slice(end);
        sel.text = input.value;
        input.focus();
        input.setSelectionRange(start + token.length, start + token.length);
        const nameEl = container.querySelector(`.layer-row[data-idx="${selIdx}"] .layer-name`);
        if (nameEl) nameEl.textContent = sel.text || sel.name || "Text";
        callbacks.onSpellChange?.({ preview: false, rerender: false });
      });
    });

    container.querySelectorAll("[data-key]").forEach((input) => {
      const eventType = input.type === "checkbox" || input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(eventType, () => {
        const key = input.dataset.key;
        const val = input.type === "checkbox"
          ? input.checked
          : input.dataset.num === "1"
            ? safeNum(input.value, 0)
            : input.value;
        sel[key] = val;

        if (input.dataset.colorPair === "1") {
          container.querySelectorAll(`[data-key="${key}"][data-color-pair="1"]`).forEach((peer) => {
            if (peer === input) return;
            if (peer.type === "color") {
              if (/^#[0-9a-f]{6}$/i.test(val)) peer.value = val;
            } else {
              peer.value = val;
            }
          });
          if (key === "color") {
            const swatch = container.querySelector(`.layer-row[data-idx="${selIdx}"] .layer-swatch`);
            if (swatch) swatch.style.background = val;
          }
        }

        const readout = container.querySelector(`[data-readout="${key}"]`);
        if (readout) readout.textContent = `${val}${input.dataset.unit || ""}`;

        if (key === "text") {
          const nameEl = container.querySelector(`.layer-row[data-idx="${selIdx}"] .layer-name`);
          if (nameEl) nameEl.textContent = val || sel.name || "Text";
        }
        if (key === "preset" || key === "anchor") {
          const typeEl = container.querySelector(`.layer-row[data-idx="${selIdx}"] .layer-type`);
          if (typeEl) typeEl.textContent = `${sel.preset || "floatUp"} | ${sel.anchor || "caster"}`;
        }

        callbacks.onSpellChange?.({ preview: false, rerender: false });
      });
    });
  }
}
