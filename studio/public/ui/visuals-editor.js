// Right Inspector Tab 1: Visual Layers Editor

import {
  EVENT_NAMES,
  EVENT_LABELS,
  VISUAL_TYPES,
  createDefaultVisualLayer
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
  up: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="18 15 12 9 6 15"/></svg>`,
  down: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.77 21.77 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a21.6 21.6 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`
};

function sliderField(key, label, value, min, max, step = 1, unit = "") {
  const v = safeNum(value, min);
  return `
    <div class="field">
      <div class="field-label">
        <span>${escapeHtml(label)}</span>
        <span class="field-val" data-readout="${escapeHtml(key)}">${v}${escapeHtml(unit)}</span>
      </div>
      <input type="range" data-key="${escapeHtml(key)}" data-unit="${escapeHtml(unit)}" data-num="1" min="${min}" max="${max}" step="${step}" value="${v}" />
    </div>
  `;
}

function numField(key, label, value, min = -9999, max = 99999, step = 1) {
  return `
    <div class="field">
      <label class="field-label">${escapeHtml(label)}</label>
      <input type="number" data-key="${escapeHtml(key)}" data-num="1" min="${min}" max="${max}" step="${step}" value="${safeNum(value, 0)}" />
    </div>
  `;
}

function colorField(key, label, value) {
  const hex = /^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : "#10b981";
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

function renderTypeSpecificFields(layer, textures) {
  switch (layer.type) {
    case "beam":
      return `
        <div class="field-grid">
          ${sliderField("width", "Width", layer.width ?? 10, 1, 60, 1, "px")}
          ${sliderField("strands", "Strands", layer.strands ?? 3, 1, 8, 1)}
          ${sliderField("turbulence", "Turbulence", layer.turbulence ?? 0.5, 0, 2, 0.05)}
          ${sliderField("particles", "Particles", layer.particles ?? 18, 0, 80, 1)}
          ${sliderField("pulseSpeed", "Pulse Speed", layer.pulseSpeed ?? 2, 0, 10, 0.1)}
          ${sliderField("pulseAmount", "Pulse Amt", layer.pulseAmount ?? 0.25, 0, 1, 0.05)}
          ${sliderField("glow", "Glow", layer.glow ?? 16, 0, 48, 1)}
        </div>
      `;
    case "projectile":
      return `
        <div class="field-grid">
          ${sliderField("radius", "Radius", layer.radius ?? 14, 2, 60, 1, "px")}
          ${sliderField("trailLength", "Trail Len", layer.trailLength ?? 0.45, 0, 1.5, 0.05)}
          ${sliderField("arcHeight", "Arc Height", layer.arcHeight ?? 20, -180, 180, 2, "px")}
          ${sliderField("particles", "Particles", layer.particles ?? 20, 0, 80, 1)}
          ${sliderField("glow", "Glow", layer.glow ?? 18, 0, 48, 1)}
        </div>
      `;
    case "burst":
      return `
        <div class="field-grid">
          ${sliderField("radius", "Radius", layer.radius ?? 90, 10, 320, 2, "px")}
          ${sliderField("rings", "Rings", layer.rings ?? 3, 0, 8, 1)}
          ${sliderField("particles", "Particles", layer.particles ?? 28, 0, 100, 1)}
          ${sliderField("sparks", "Sparks", layer.sparks ?? 16, 0, 80, 1)}
          ${sliderField("glow", "Glow", layer.glow ?? 18, 0, 48, 1)}
        </div>
      `;
    case "aura":
      return `
        <div class="field-grid">
          ${sliderField("radius", "Radius", layer.radius ?? 46, 12, 220, 2, "px")}
          ${sliderField("rings", "Rings", layer.rings ?? 2, 0, 8, 1)}
          ${sliderField("runes", "Runes", layer.runes ?? 6, 0, 24, 1)}
          ${sliderField("rotationSpeed", "Rot Speed", layer.rotationSpeed ?? 0.8, -5, 5, 0.1)}
          ${sliderField("particles", "Particles", layer.particles ?? 12, 0, 60, 1)}
          ${sliderField("pulseAmount", "Pulse Amt", layer.pulseAmount ?? 0.18, 0, 1, 0.02)}
          ${sliderField("glow", "Glow", layer.glow ?? 14, 0, 48, 1)}
        </div>
      `;
    case "cone":
      return `
        <div class="field-grid">
          ${sliderField("length", "Length", layer.length ?? 170, 20, 450, 5, "px")}
          ${sliderField("angleDeg", "Angle", layer.angleDeg ?? 55, 5, 180, 1, "deg")}
          ${sliderField("waves", "Waves", layer.waves ?? 4, 1, 12, 1)}
          ${sliderField("particles", "Particles", layer.particles ?? 22, 0, 80, 1)}
          ${sliderField("glow", "Glow", layer.glow ?? 14, 0, 48, 1)}
        </div>
      `;
    case "slash":
      return `
        <div class="field-grid">
          ${sliderField("radius", "Radius", layer.radius ?? 56, 14, 200, 2, "px")}
          ${sliderField("arcDeg", "Arc", layer.arcDeg ?? 130, 15, 340, 5, "deg")}
          ${sliderField("thickness", "Thickness", layer.thickness ?? 14, 1, 50, 1, "px")}
          ${sliderField("sparks", "Sparks", layer.sparks ?? 14, 0, 60, 1)}
          ${sliderField("glow", "Glow", layer.glow ?? 14, 0, 48, 1)}
        </div>
      `;
    case "texture": {
      const opts = textures || [];
      const cur = layer.textureFile || "";
      const hasCur = opts.some((t) => t.name === cur);
      return `
        <div class="field-grid">
          <div class="field field-full">
            <label class="field-label">Texture File</label>
            <select data-key="textureFile">
              <option value="">-- Select texture --</option>
              ${!hasCur && cur ? `<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)} (missing)</option>` : ""}
              ${opts.map((t) => `<option value="${escapeHtml(t.name)}" ${t.name === cur ? "selected" : ""}>${escapeHtml(t.name)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label class="field-label">Fit Mode</label>
            <select data-key="fitMode">
              <option value="anchor" ${layer.fitMode !== "stretch" ? "selected" : ""}>anchor</option>
              <option value="stretch" ${layer.fitMode === "stretch" ? "selected" : ""}>stretch</option>
            </select>
          </div>
          ${colorField("tint", "Tint Color", layer.tint || layer.color || "#ffffff")}
          ${sliderField("width", "Width", layer.width ?? 120, 8, 500, 2, "px")}
          ${sliderField("height", "Height", layer.height ?? 120, 8, 500, 2, "px")}
          ${sliderField("rotationSpeed", "Rot Speed", layer.rotationSpeed ?? 0, -6, 6, 0.1)}
          ${sliderField("pulseAmount", "Pulse Amt", layer.pulseAmount ?? 0, 0, 1, 0.02)}
          ${sliderField("scaleStart", "Scale Start", layer.scaleStart ?? 1, 0.1, 4, 0.05)}
          ${sliderField("scaleEnd", "Scale End", layer.scaleEnd ?? 1, 0.1, 4, 0.05)}
          ${sliderField("scrollX", "Scroll X", layer.scrollX ?? 0, -4, 4, 0.1)}
          ${sliderField("scrollY", "Scroll Y", layer.scrollY ?? 0, -4, 4, 0.1)}
          ${numField("spriteCols", "Sprite Cols", layer.spriteCols ?? 1, 1, 32, 1)}
          ${numField("spriteRows", "Sprite Rows", layer.spriteRows ?? 1, 1, 32, 1)}
          ${numField("spriteFps", "Sprite FPS", layer.spriteFps ?? 0, 0, 60, 1)}
        </div>
      `;
    }
    default:
      return "";
  }
}

export function renderVisualsEditor(container, state, callbacks) {
  const { spell, eventName, selectedVisualIndex, textures, losTintActive } = state;
  if (!spell) {
    container.innerHTML = `<div class="empty-state">Select or create a spell to edit visual layers.</div>`;
    return;
  }

  if (!spell.events) spell.events = {};
  if (!spell.events[eventName]) {
    spell.events[eventName] = { visuals: [], texts: [], chat: { enabled: false, title: spell.name, body: [], buttons: [] } };
  }
  const ev = spell.events[eventName];
  if (!Array.isArray(ev.visuals)) ev.visuals = [];

  const layers = ev.visuals;
  const selIdx = selectedVisualIndex >= 0 && selectedVisualIndex < layers.length ? selectedVisualIndex : layers.length ? 0 : -1;
  const selLayer = selIdx >= 0 ? layers[selIdx] : null;
  const allEventNames = Array.from(new Set([...EVENT_NAMES, ...Object.keys(spell.events || {})]));
  const labels = EVENT_LABELS || {};
  if (!spell.mechanics) spell.mechanics = {};
  if (!spell.mechanics.overlayColors) {
    spell.mechanics.overlayColors = { losBlockedColor: "#ff6b2b", rangeRingColor: "#38bdf8", targetPickColor: "#39ff88" };
  }
  if (!spell.mechanics.aoe) {
    spell.mechanics.aoe = { enabled: false, shape: "sphere", sizeFt: 20, widthFt: 5, color: "#ff6a1a" };
  }
  const ov = spell.mechanics.overlayColors;
  const aoe = spell.mechanics.aoe;
  const safeHex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? v : fb);

  container.innerHTML = `
    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Spell Events</span>
        <span class="mono dim">${escapeHtml(eventName)}</span>
      </div>
      <div class="event-pill-bar" role="tablist" aria-label="Spell Events">
        ${allEventNames
          .map((n) => {
            const count = Array.isArray(spell.events?.[n]?.visuals) ? spell.events[n].visuals.length : 0;
            const label = labels[n] || n;
            return `<button class="event-pill ${n === eventName ? "active" : ""}" data-ev-pill="${escapeHtml(n)}" type="button"><span>${escapeHtml(label)}</span><span class="event-pill-count">${count}</span></button>`;
          })
          .join("")}
      </div>
    </div>

    <div class="inspector-card" id="ve-overlay-colors-card">
      <div class="inspector-card-title">
        <span>State &amp; Overlay Colors</span>
        <button id="ve-test-los-tint" class="btn ${losTintActive ? "is-active" : "btn-amber"} btn-xs" type="button" title="Preview LoS blocked tint on active beams">${losTintActive ? "Clear LoS Tint" : "Test LoS Tint"}</button>
      </div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">LoS Blocked Tether</label>
          <div class="color-input-row">
            <input type="color" data-ov="losBlockedColor" value="${escapeHtml(safeHex(ov.losBlockedColor, "#ff6b2b"))}" />
            <input type="text" data-ov="losBlockedColor" value="${escapeHtml(ov.losBlockedColor || "#ff6b2b")}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label">Range Ring</label>
          <div class="color-input-row">
            <input type="color" data-ov="rangeRingColor" value="${escapeHtml(safeHex(ov.rangeRingColor, "#38bdf8"))}" />
            <input type="text" data-ov="rangeRingColor" value="${escapeHtml(ov.rangeRingColor || "#38bdf8")}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label">Target Pick</label>
          <div class="color-input-row">
            <input type="color" data-ov="targetPickColor" value="${escapeHtml(safeHex(ov.targetPickColor, "#39ff88"))}" />
            <input type="text" data-ov="targetPickColor" value="${escapeHtml(ov.targetPickColor || "#39ff88")}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label">AoE Template</label>
          <div class="color-input-row">
            <input type="color" data-aoe-color="1" value="${escapeHtml(safeHex(aoe.color, "#ff6a1a"))}" />
            <input type="text" data-aoe-color="1" value="${escapeHtml(aoe.color || "#ff6a1a")}" />
          </div>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Visual Layers (${layers.length})</span>
      </div>
      <div class="toolbar-row">
        <select id="ve-add-type" class="grow">
          ${VISUAL_TYPES.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("")}
        </select>
        <button id="ve-add-btn" class="btn btn-primary btn-xs" type="button">${ICONS.plus}<span>Add</span></button>
      </div>
      <div class="layer-list">
        ${
          layers.length
            ? layers
                .map(
                  (l, i) => `
                  <div class="layer-row ${i === selIdx ? "selected" : ""} ${l.enabled === false ? "is-hidden" : ""}" data-idx="${i}">
                    <span class="layer-swatch" style="background:${escapeHtml(l.color || "#22d3ee")}"></span>
                    <div class="layer-info">
                      <div class="layer-name">${escapeHtml(l.name || l.type)}</div>
                      <div class="layer-type">${escapeHtml(l.type)} | z:${safeNum(l.zIndex, 0)}</div>
                    </div>
                    <div class="layer-actions">
                      <button class="btn btn-ghost btn-icon-sm" data-act="up" data-idx="${i}" type="button" title="Move Up" ${i === 0 ? "disabled" : ""}>${ICONS.up}</button>
                      <button class="btn btn-ghost btn-icon-sm" data-act="down" data-idx="${i}" type="button" title="Move Down" ${i === layers.length - 1 ? "disabled" : ""}>${ICONS.down}</button>
                      <button class="btn btn-ghost btn-icon-sm" data-act="dup" data-idx="${i}" type="button" title="Duplicate">${ICONS.copy}</button>
                      <button class="btn btn-ghost btn-icon-sm" data-act="toggle" data-idx="${i}" type="button" title="${l.enabled === false ? "Show" : "Hide"}">${l.enabled === false ? ICONS.eyeOff : ICONS.eye}</button>
                      <button class="btn btn-ghost btn-icon-sm" data-act="del" data-idx="${i}" type="button" title="Delete">${ICONS.trash}</button>
                    </div>
                  </div>
                `
                )
                .join("")
            : `<div class="empty-state" style="padding:12px;">No visual layers on ${escapeHtml(eventName)}.</div>`
        }
      </div>
    </div>

    ${
      selLayer
        ? `
        <div class="inspector-card" id="ve-props-card">
          <div class="inspector-card-title">
            <span>Layer Properties</span>
            <span class="pill pill-cyan mono">${escapeHtml(selLayer.type)}</span>
          </div>

          <div class="field-grid">
            <div class="field field-full">
              <label class="field-label">Layer Name</label>
              <input type="text" data-key="name" value="${escapeHtml(selLayer.name || "")}" />
            </div>
            <div class="field">
              <label class="field-label">Anchor</label>
              <select data-key="anchor">
                ${["caster", "target", "midpoint"].map((a) => `<option value="${a}" ${selLayer.anchor === a ? "selected" : ""}>${a}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label class="field-label">To Target</label>
              <select data-key="to">
                ${["target", "caster"].map((a) => `<option value="${a}" ${selLayer.to === a ? "selected" : ""}>${a}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label class="field-label">Blend Mode</label>
              <select data-key="blendMode">
                ${["lighter", "screen", "source-over"].map((b) => `<option value="${b}" ${selLayer.blendMode === b ? "selected" : ""}>${b}</option>`).join("")}
              </select>
            </div>
            <div class="field" style="justify-content:flex-end;">
              <label class="check-row">
                <input type="checkbox" data-key="persist" ${selLayer.persist ? "checked" : ""} />
                <span>Persist Effect</span>
              </label>
            </div>
            ${colorField("color", "Primary Color", selLayer.color || "#10b981")}
            ${colorField("secondaryColor", "Secondary Color", selLayer.secondaryColor || "#34d399")}
            ${numField("delay", "Delay (ms)", selLayer.delay ?? 0, 0, 30000, 50)}
            ${numField("duration", "Duration (ms)", selLayer.duration ?? 1200, 100, 60000, 50)}
            ${numField("fadeIn", "Fade In (ms)", selLayer.fadeIn ?? 150, 0, 10000, 25)}
            ${numField("fadeOut", "Fade Out (ms)", selLayer.fadeOut ?? 250, 0, 10000, 25)}
            ${sliderField("opacity", "Opacity", selLayer.opacity ?? 1, 0, 1, 0.05)}
            ${sliderField("scale", "Scale", selLayer.scale ?? 1, 0.1, 4, 0.05)}
            ${sliderField("speed", "Speed", selLayer.speed ?? 1, 0.1, 5, 0.1)}
            ${numField("seed", "Seed", selLayer.seed ?? 1, 0, 99999, 1)}
            ${numField("zIndex", "Z-Index", selLayer.zIndex ?? 0, -50, 50, 1)}
          </div>
        </div>

        <div class="inspector-card" id="ve-type-card">
          <div class="inspector-card-title">
            <span>${escapeHtml(selLayer.type)} Parameters</span>
          </div>
          ${renderTypeSpecificFields(selLayer, textures)}
        </div>
      `
        : ""
    }
  `;

  container.querySelectorAll("[data-ev-pill]").forEach((btn) => {
    btn.addEventListener("click", () => {
      callbacks.onSelectEvent?.(btn.dataset.evPill);
    });
  });

  container.querySelector("#ve-test-los-tint")?.addEventListener("click", () => {
    callbacks.onToggleLosTintTest?.(ov.losBlockedColor || "#ff6b2b");
  });

  container.querySelectorAll("[data-ov]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const key = inp.dataset.ov;
      ov[key] = inp.value;
      container.querySelectorAll(`[data-ov="${key}"]`).forEach((peer) => {
        if (peer === inp) return;
        if (peer.type === "color") {
          if (/^#[0-9a-f]{6}$/i.test(inp.value)) peer.value = inp.value;
        } else {
          peer.value = inp.value;
        }
      });
      if (key === "losBlockedColor" && losTintActive) {
        callbacks.onUpdateLosTintColor?.(inp.value);
      }
      callbacks.onSpellChange?.({ preview: false, rerender: false });
    });
  });

  container.querySelectorAll("[data-aoe-color]").forEach((inp) => {
    inp.addEventListener("input", () => {
      aoe.color = inp.value;
      container.querySelectorAll("[data-aoe-color]").forEach((peer) => {
        if (peer === inp) return;
        if (peer.type === "color") {
          if (/^#[0-9a-f]{6}$/i.test(inp.value)) peer.value = inp.value;
        } else {
          peer.value = inp.value;
        }
      });
      callbacks.onSpellChange?.({ preview: false, rerender: false });
    });
  });

  container.querySelector("#ve-add-btn")?.addEventListener("click", () => {
    const type = container.querySelector("#ve-add-type")?.value || "beam";
    const layer = createDefaultVisualLayer(type);
    if (type === "texture" && textures?.length) {
      layer.textureFile = textures[0].name;
    }
    ev.visuals.push(layer);
    callbacks.onSelectVisualIndex?.(ev.visuals.length - 1);
    callbacks.onSpellChange?.({ preview: true, rerender: true });
  });

  container.querySelectorAll(".layer-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      callbacks.onSelectVisualIndex?.(Number(row.dataset.idx));
    });
  });

  container.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      const act = btn.dataset.act;
      if (act === "up" && idx > 0) {
        [ev.visuals[idx - 1], ev.visuals[idx]] = [ev.visuals[idx], ev.visuals[idx - 1]];
        callbacks.onSelectVisualIndex?.(idx - 1);
      } else if (act === "down" && idx < ev.visuals.length - 1) {
        [ev.visuals[idx + 1], ev.visuals[idx]] = [ev.visuals[idx], ev.visuals[idx + 1]];
        callbacks.onSelectVisualIndex?.(idx + 1);
      } else if (act === "dup") {
        const clone = JSON.parse(JSON.stringify(ev.visuals[idx]));
        clone.id = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        clone.name = `${clone.name || clone.type} Copy`;
        ev.visuals.splice(idx + 1, 0, clone);
        callbacks.onSelectVisualIndex?.(idx + 1);
      } else if (act === "toggle") {
        ev.visuals[idx].enabled = ev.visuals[idx].enabled === false;
      } else if (act === "del") {
        ev.visuals.splice(idx, 1);
        const nextIdx = Math.min(selIdx, ev.visuals.length - 1);
        callbacks.onSelectVisualIndex?.(nextIdx);
      }
      callbacks.onSpellChange?.({ preview: true, rerender: true });
    });
  });

  if (selLayer) {
    container.querySelectorAll("[data-key]").forEach((input) => {
      const eventType = input.type === "checkbox" || input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(eventType, () => {
        const key = input.dataset.key;
        let val;
        if (input.type === "checkbox") {
          val = input.checked;
        } else if (input.dataset.num === "1") {
          val = safeNum(input.value, 0);
        } else {
          val = input.value;
        }

        selLayer[key] = val;

        // Sync color picker <-> hex text input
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

        // Sync slider readout
        const readout = container.querySelector(`[data-readout="${key}"]`);
        if (readout) readout.textContent = `${val}${input.dataset.unit || ""}`;

        // Sync layer row title if name/zIndex changed
        if (key === "name") {
          const nameEl = container.querySelector(`.layer-row[data-idx="${selIdx}"] .layer-name`);
          if (nameEl) nameEl.textContent = val || selLayer.type;
        }
        if (key === "zIndex") {
          const typeEl = container.querySelector(`.layer-row[data-idx="${selIdx}"] .layer-type`);
          if (typeEl) typeEl.textContent = `${selLayer.type} | z:${val}`;
        }

        callbacks.onSpellChange?.({ preview: true, rerender: false });
      });
    });
  }
}
