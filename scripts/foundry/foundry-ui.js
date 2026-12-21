/**
 * Native Foundry VTT Spell Forge Manager & In-Game Spell Creator window.
 * Embeds the four pure-DOM shared Studio editors alongside a live Canvas2D
 * SpellAnimationEngine preview stage, world customSpells persistence, and
 * full Foundry v11/v12/v13 layout compatibility.
 */

import {
  EVENT_LABELS,
  createDefaultSpell,
  createDefaultVisualLayer,
  normalizeSpell,
  validateSpell
} from "../shared/spell-schema.js";
import { SpellAnimationEngine } from "../engine/animation-engine.js";
import { renderVisualsEditor } from "../shared/ui/visuals-editor.js";
import { renderTextEditor } from "../shared/ui/text-editor.js";
import { renderChatEditor } from "../shared/ui/chat-editor.js";
import { renderMechanicsEditor } from "../shared/ui/mechanics-editor.js";
import {
  getGlobalConfig,
  setGlobalConfig,
  getClientPrefs,
  setClientPrefs,
  getSpellOverrides,
  setSpellOverride,
  saveCustomSpell,
  deleteCustomSpell,
  getCustomSpells,
  getEffectiveSpell,
  isTextEffectivelyEnabled
} from "./settings.js";

const ASSET_BASE_PATH = "modules/life-tether-spell/assets/textures/";
const BUILTIN_TEXTURES = ["rune-circle.svg", "spark-orb.svg"];
const PRESET_OPTIONS = ["projectile", "burst", "tether", "aura", "custom"];

let _activeWindow = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function slugifyId(name) {
  const clean = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || `custom-spell-${Date.now().toString(36).slice(-4)}`;
}

function buildPresetSpell(preset = "projectile", existingIds = new Set()) {
  const label = preset.charAt(0).toUpperCase() + preset.slice(1);
  let baseId = `custom-${preset}`;
  let idx = 1;
  while (existingIds.has(baseId)) {
    idx += 1;
    baseId = `custom-${preset}-${idx}`;
  }
  const spell = createDefaultSpell(baseId, `New ${label} Spell`);
  spell.mechanics.preset = preset;
  spell.events.onCast.visuals = [];

  if (preset === "projectile") {
    const proj = createDefaultVisualLayer("projectile");
    proj.name = "Main Projectile";
    proj.color = "#f97316";
    proj.secondaryColor = "#fde047";
    const burst = createDefaultVisualLayer("burst");
    burst.name = "Impact Burst";
    burst.anchor = "target";
    burst.delay = 420;
    burst.duration = 700;
    burst.color = "#ef4444";
    burst.secondaryColor = "#fdba74";
    spell.events.onCast.visuals.push(proj, burst);
    spell.mechanics.rangeFt = 120;
  } else if (preset === "burst") {
    const burst = createDefaultVisualLayer("burst");
    burst.name = "Explosion Ring";
    burst.anchor = "target";
    burst.color = "#ff6a1a";
    burst.secondaryColor = "#fde047";
    spell.events.onCast.visuals.push(burst);
    spell.mechanics.aoe = { enabled: true, shape: "sphere", sizeFt: 20, widthFt: 5, color: "#ff6a1a" };
    spell.mechanics.rangeFt = 150;
  } else if (preset === "tether") {
    const beam = createDefaultVisualLayer("beam");
    beam.name = "Persistent Tether";
    beam.persist = true;
    beam.color = "#39ff88";
    beam.secondaryColor = "#0f766e";
    spell.events.onCast.visuals.push(beam);
    spell.mechanics.concentration = true;
    spell.mechanics.durationRounds = 10;
    spell.mechanics.rangeFt = 60;
    spell.mechanics.overlayColors = {
      losBlockedColor: "#ff6b2b",
      rangeRingColor: "#38bdf8",
      targetPickColor: "#39ff88"
    };
  } else if (preset === "aura") {
    const aura = createDefaultVisualLayer("aura");
    aura.name = "Self Aura";
    aura.anchor = "caster";
    aura.persist = true;
    aura.color = "#38bdf8";
    aura.secondaryColor = "#e0f2fe";
    spell.events.onCast.visuals.push(aura);
    spell.mechanics.aoe = { enabled: true, shape: "sphere", sizeFt: 15, widthFt: 5, color: "#38bdf8" };
    spell.mechanics.rangeFt = 0;
    spell.mechanics.concentration = true;
  } else {
    const beam = createDefaultVisualLayer("beam");
    beam.name = "Custom Layer";
    spell.events.onCast.visuals.push(beam);
  }

  return normalizeSpell(spell);
}

function downloadJsonFile(filename, data) {
  if (typeof document === "undefined" || typeof Blob === "undefined") return;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const BaseApplication = typeof globalThis.Application === "function"
  ? globalThis.Application
  : class {
      constructor(options = {}) {
        this.options = options;
      }
      render() {
        return this;
      }
      close() {
        return Promise.resolve();
      }
    };

export class SpellForgeWindow extends BaseApplication {
  static get defaultOptions() {
    const base = super.defaultOptions ?? {};
    return {
      ...base,
      id: "spell-forge-manager-window",
      title: "Spell Forge Manager",
      width: 1080,
      height: 720,
      resizable: true,
      classes: ["spell-forge-app", "sf-foundry-ui"]
    };
  }

  constructor({ registry, overlay, api }, options = {}) {
    super(options);
    this.registry = registry;
    this.overlay = overlay;
    this.api = api;

    this.activeTab = "spells";
    this.searchQuery = "";
    this.lastDiagnostics = null;

    // Spell Creator state
    this.creatorSpell = null;
    this.creatorEvent = "onCast";
    this.inspectorTab = "visuals";
    this.selectedVisualIndex = 0;
    this.selectedTextIndex = 0;
    this.creatorDirty = false;
    this.creatorIsNew = false;
    this.creatorPreset = "projectile";
    this.previewShowText = false;
    this.previewLosBlocked = false;
    this.previewPaused = false;
    this.previewTimeMs = 0;
    this.previewTotalMs = 1500;
    this.casterPos = { x: 130, y: 170 };
    this.targetPos = { x: 380, y: 170 };
    this._draggingToken = null;
    this._previewEngine = new SpellAnimationEngine({
      assetBasePath: ASSET_BASE_PATH,
      enableText: false,
      tokenResolver: (id) => {
        if (id === "sf-preview-caster") return this.casterPos;
        if (id === "sf-preview-target") return this.targetPos;
        return null;
      }
    });
    this._previewRaf = null;
    this._lastFrameTime = 0;
    this._previewCanvas = null;
    this._previewCtx = null;
  }

  _getRootElement() {
    if (this.element instanceof HTMLElement) return this.element;
    if (this.element?.[0] instanceof HTMLElement) return this.element[0];
    return null;
  }

  _stopPreviewLoop() {
    if (this._previewRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._previewRaf);
    }
    this._previewRaf = null;
    this._lastFrameTime = 0;
    this._previewCanvas = null;
    this._previewCtx = null;
  }

  async close(options = {}) {
    this._stopPreviewLoop();
    this._previewEngine.clearAll();
    if (typeof super.close === "function") {
      return super.close(options);
    }
    return this;
  }

  _ensureCreatorSpell(spellId = null) {
    if (spellId) {
      const found = this.registry?.getSpell?.(spellId);
      if (found) {
        this.creatorSpell = deepClone(found);
        this.creatorIsNew = false;
        this.creatorDirty = false;
        this.creatorEvent = "onCast";
        this.selectedVisualIndex = 0;
        this.selectedTextIndex = 0;
        return;
      }
    }
    if (!this.creatorSpell) {
      const first = this.registry?.listSpells?.()?.[0];
      if (first) {
        this.creatorSpell = deepClone(first);
        this.creatorIsNew = false;
      } else {
        this.creatorSpell = buildPresetSpell("projectile");
        this.creatorIsNew = true;
      }
      this.creatorDirty = false;
      this.creatorEvent = "onCast";
      this.selectedVisualIndex = 0;
      this.selectedTextIndex = 0;
    }
  }

  _getPreviewVars() {
    const s = this.creatorSpell;
    return {
      caster: "Wizard",
      target: "Goblin",
      spell: s?.name || "Spell",
      level: s?.mechanics?.baseLevel ?? s?.level ?? 1,
      damage: s?.mechanics?.defaultDamage ?? 16,
      damageType: s?.mechanics?.dice?.damageType || s?.mechanics?.damageType || "fire",
      maxTargets: 2
    };
  }

  _replayPreview({ eventName = null, seekMs = null } = {}) {
    if (!this.creatorSpell) return;
    const ev = eventName || this.creatorEvent || "onCast";
    this._previewEngine.setTextEnabled(this.previewShowText);
    this._previewEngine.clearAll();
    const previewTag = "sf-creator-preview";
    this._previewEngine.playEvent(this.creatorSpell, ev, {
      tag: previewTag,
      replaceTag: true,
      casterId: "sf-preview-caster",
      targetId: "sf-preview-target",
      casterPos: this.casterPos,
      targetPos: this.targetPos,
      vars: this._getPreviewVars()
    });
    if (this.previewLosBlocked) {
      const losColor = this.creatorSpell.mechanics?.overlayColors?.losBlockedColor || "#ff6b2b";
      this._previewEngine.setTagColorOverride(previewTag, losColor);
    } else {
      this._previewEngine.clearTagColorOverride(previewTag);
    }
    this.previewTotalMs = this._previewEngine.getTimelineDuration(this.creatorSpell, ev);
    if (seekMs !== null && Number.isFinite(seekMs)) {
      this.previewTimeMs = Math.max(0, Math.min(this.previewTotalMs, seekMs));
      this._previewEngine.seek(this.previewTimeMs);
    } else {
      this.previewTimeMs = 0;
    }
    this._syncTimelineUI();
  }

  _syncTimelineUI() {
    const root = this._getRootElement();
    if (!root) return;
    const slider = root.querySelector(".sf-creator-scrub");
    const readout = root.querySelector(".sf-creator-time");
    if (slider) {
      slider.max = String(Math.max(100, Math.round(this.previewTotalMs)));
      slider.value = String(Math.round(Math.min(this.previewTimeMs, this.previewTotalMs)));
    }
    if (readout) {
      readout.textContent = `${Math.round(this.previewTimeMs)} / ${Math.round(this.previewTotalMs)} ms`;
    }
  }

  _syncDirtyBadge() {
    const root = this._getRootElement();
    const badge = root?.querySelector?.(".sf-creator-dirty");
    if (badge) {
      badge.hidden = !this.creatorDirty;
    }
  }

  async _renderInner() {
    const wrapper = document.createElement("div");
    wrapper.className = "sf-foundry-ui sf-ui-root";
    wrapper.innerHTML = this._buildHtml();
    this._bindEvents(wrapper);
    if (this.activeTab === "creator") {
      this._mountCreatorWidgets(wrapper);
    }
    return globalThis.jQuery ? globalThis.jQuery(wrapper) : wrapper;
  }

  _rerenderContent() {
    this._stopPreviewLoop();
    const root = this._getRootElement();
    const container = root?.querySelector?.(".sf-ui-root");
    if (!container) {
      this.render(true);
      return;
    }
    container.innerHTML = this._buildHtml();
    this._bindEvents(container);
    if (this.activeTab === "creator") {
      this._mountCreatorWidgets(container);
    }
  }

  _buildHtml() {
    const tabsHtml = (
      `<div class="sf-ui-tabs">` +
        `<button type="button" class="sf-ui-tab${this.activeTab === "spells" ? " is-active" : ""}" data-tab="spells">Spells &amp; Actions</button>` +
        `<button type="button" class="sf-ui-tab${this.activeTab === "creator" ? " is-active" : ""}" data-tab="creator">Spell Creator</button>` +
        `<button type="button" class="sf-ui-tab${this.activeTab === "settings" ? " is-active" : ""}" data-tab="settings">Global Settings</button>` +
      `</div>`
    );

    const isGM = Boolean(globalThis.game?.user?.isGM);
    let bodyHtml = "";
    if (this.activeTab === "creator") {
      bodyHtml = this._buildCreatorHtml(isGM);
    } else if (this.activeTab === "settings") {
      bodyHtml = this._buildSettingsHtml(isGM);
    } else {
      bodyHtml = this._buildSpellsHtml(isGM);
    }

    const bodyClass = this.activeTab === "creator" ? "sf-ui-body sf-ui-body-flush" : "sf-ui-body";
    return (
      `${tabsHtml}` +
      `<div class="${bodyClass}">${bodyHtml}</div>` +
      `<input type="file" accept=".json,application/json" class="sf-ui-import-input" hidden />`
    );
  }

  _buildSpellsHtml(isGM) {
    const query = this.searchQuery.trim().toLowerCase();
    const spells = (this.registry?.listSpells?.() ?? []).filter((s) => {
      if (!query) return true;
      return (
        String(s.name ?? "").toLowerCase().includes(query) ||
        String(s.id ?? "").toLowerCase().includes(query) ||
        String(s.school ?? "").toLowerCase().includes(query)
      );
    });
    const overrides = getSpellOverrides();

    const rows = spells.map((baseSpell) => {
      const effective = getEffectiveSpell(baseSpell);
      const enabled = effective.enabled !== false;
      const hasOverride = Boolean(overrides[baseSpell.id]);
      const isBuiltIn = this.registry?.isBuiltIn ? this.registry.isBuiltIn(baseSpell.id) : true;
      const hasCustom = this.registry?.hasCustomVersion ? this.registry.hasCustomVersion(baseSpell.id) : false;
      const mech = effective.mechanics ?? {};
      const rangeInfo = mech.rangeFt > 0 ? `${mech.rangeFt} ft` : "Self";
      const aoeInfo = mech.aoe?.enabled ? `${mech.aoe.sizeFt} ft ${mech.aoe.shape}` : "Single/Targeted";
      const textBadge = isTextEffectivelyEnabled(baseSpell) ? "Text ON" : "Text OFF";
      const statusTag = hasCustom
        ? (isBuiltIn
          ? `<span class="sf-ui-badge sf-ui-badge-custom">Edited</span>`
          : `<span class="sf-ui-badge sf-ui-badge-custom">Custom</span>`)
        : "";

      return (
        `<div class="sf-ui-spell-row${enabled ? "" : " is-disabled"}" data-spell-id="${escapeHtml(baseSpell.id)}">` +
          `<div class="sf-ui-spell-info">` +
            `<div class="sf-ui-spell-title">` +
              `<strong>${escapeHtml(baseSpell.name)}</strong>` +
              `<span class="sf-ui-badge">L${escapeHtml(mech.baseLevel ?? 1)} ${escapeHtml(baseSpell.school ?? "")}</span>` +
              `${statusTag}` +
              (hasOverride ? `<span class="sf-ui-badge sf-ui-badge-warn">Override</span>` : "") +
              `<span class="sf-ui-badge">${escapeHtml(textBadge)}</span>` +
            `</div>` +
            `<div class="sf-ui-spell-meta">${escapeHtml(rangeInfo)} &middot; ${escapeHtml(aoeInfo)} &middot; <code>${escapeHtml(baseSpell.id)}</code></div>` +
          `</div>` +
          `<div class="sf-ui-spell-actions">` +
            (isGM
              ? `<label class="sf-ui-toggle" title="Enable/Disable Spell"><input type="checkbox" class="sf-ui-enable-cb" data-spell-id="${escapeHtml(baseSpell.id)}"${enabled ? " checked" : ""} /> On</label>`
              : "") +
            `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-ui-cast-btn" data-spell-id="${escapeHtml(baseSpell.id)}">Quick Cast</button>` +
            `<button type="button" class="sf-ui-btn sf-ui-test-btn" data-spell-id="${escapeHtml(baseSpell.id)}">Test FX</button>` +
            `<button type="button" class="sf-ui-btn sf-ui-edit-btn" data-spell-id="${escapeHtml(baseSpell.id)}">Edit</button>` +
          `</div>` +
        `</div>`
      );
    }).join("");

    return (
      `<div class="sf-ui-toolbar">` +
        `<input type="search" class="sf-ui-search" placeholder="Search spells..." value="${escapeHtml(this.searchQuery)}" />` +
        `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-ui-new-spell-btn">+ New Spell</button>` +
        `<button type="button" class="sf-ui-btn sf-ui-import-btn">Import JSON</button>` +
        `<button type="button" class="sf-ui-btn sf-ui-reload-btn">Reload</button>` +
      `</div>` +
      `<div class="sf-ui-spell-list">${rows || '<p class="sf-dlg-muted">No matching spells found.</p>'}</div>`
    );
  }

  _buildCreatorHtml(isGM) {
    this._ensureCreatorSpell();
    const spells = this.registry?.listSpells?.() ?? [];
    const currentId = this.creatorSpell?.id || "";
    const isBuiltIn = this.registry?.isBuiltIn ? this.registry.isBuiltIn(currentId) : false;
    const hasCustom = this.registry?.hasCustomVersion ? this.registry.hasCustomVersion(currentId) : false;

    const spellOptions = spells.map((s) => (
      `<option value="${escapeHtml(s.id)}"${s.id === currentId ? " selected" : ""}>${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`
    )).join("");
    const presetOptions = PRESET_OPTIONS.map((p) => (
      `<option value="${escapeHtml(p)}"${p === this.creatorPreset ? " selected" : ""}>${escapeHtml(p)}</option>`
    )).join("");

    const bannerHtml = isGM
      ? ""
      : `<div class="sf-creator-banner">Player preview mode — you can build, test animations, and Export JSON. Log in as Gamemaster to save spells to the World.</div>`;

    const resetOrDeleteBtn = isGM && hasCustom
      ? (isBuiltIn
        ? `<button type="button" class="sf-ui-btn sf-ui-btn-danger sf-creator-reset-btn">Reset Built-in</button>`
        : `<button type="button" class="sf-ui-btn sf-ui-btn-danger sf-creator-delete-btn">Delete Custom</button>`)
      : "";

    return (
      `<div class="sf-creator-shell">` +
        `<div class="sf-creator-topbar">` +
          `<select class="sf-creator-select" aria-label="Select Spell">${spellOptions}</select>` +
          `<span class="sf-ui-badge sf-ui-badge-warn sf-creator-dirty"${this.creatorDirty ? "" : " hidden"}>Unsaved</span>` +
          `<select class="sf-creator-preset" aria-label="Preset Type">${presetOptions}</select>` +
          `<button type="button" class="sf-ui-btn sf-creator-new-btn">+ New</button>` +
          `<button type="button" class="sf-ui-btn sf-creator-dup-btn">Duplicate</button>` +
          `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-creator-save-btn"${isGM ? "" : ' disabled title="GM role required to save to World"'}>Save to World</button>` +
          `${resetOrDeleteBtn}` +
          `<button type="button" class="sf-ui-btn sf-creator-export-btn">Export JSON</button>` +
          `<button type="button" class="sf-ui-btn sf-ui-import-btn">Import JSON</button>` +
        `</div>` +
        `${bannerHtml}` +
        `<div class="sf-creator-split">` +
          `<div class="sf-creator-stage">` +
            `<div class="sf-creator-stage-bar">` +
              `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-creator-play-btn">Play Event</button>` +
              `<button type="button" class="sf-ui-btn sf-creator-stop-btn">Stop</button>` +
              `<button type="button" class="sf-ui-btn sf-creator-map-btn">Test on Map</button>` +
              `<label class="sf-ui-toggle"><input type="checkbox" class="sf-creator-text-toggle"${this.previewShowText ? " checked" : ""} /> Show Text</label>` +
              `<label class="sf-ui-toggle"><input type="checkbox" class="sf-creator-los-toggle"${this.previewLosBlocked ? " checked" : ""} /> LoS Wall</label>` +
            `</div>` +
            `<div class="sf-creator-canvas-wrap">` +
              `<canvas class="sf-creator-canvas" width="520" height="340"></canvas>` +
              `<div class="sf-creator-hint">Drag Caster (ivory) or Target (red) tokens to test beam, projectile &amp; AoE framing</div>` +
            `</div>` +
            `<div class="sf-creator-timeline">` +
              `<span class="sf-ui-badge sf-creator-ev-badge">${escapeHtml(EVENT_LABELS?.[this.creatorEvent] || this.creatorEvent)}</span>` +
              `<input type="range" class="sf-creator-scrub" min="0" max="1500" step="10" value="0" />` +
              `<span class="sf-creator-time">0 / 1500 ms</span>` +
            `</div>` +
          `</div>` +
          `<div class="sf-creator-inspector">` +
            `<div class="inspector-tabs">` +
              `<button type="button" class="inspector-tab${this.inspectorTab === "visuals" ? " active" : ""}" data-itab="visuals">Visuals</button>` +
              `<button type="button" class="inspector-tab${this.inspectorTab === "text" ? " active" : ""}" data-itab="text">Text</button>` +
              `<button type="button" class="inspector-tab${this.inspectorTab === "chat" ? " active" : ""}" data-itab="chat">Chat</button>` +
              `<button type="button" class="inspector-tab${this.inspectorTab === "mechanics" ? " active" : ""}" data-itab="mechanics">Mechanics</button>` +
            `</div>` +
            `<div class="inspector-body sf-creator-inspector-body"></div>` +
          `</div>` +
        `</div>` +
      `</div>`
    );
  }

  _buildSettingsHtml(isGM) {
    const globalCfg = getGlobalConfig();
    const clientPrefs = getClientPrefs();

    const worldSection = isGM
      ? (
        `<section class="sf-ui-section">` +
          `<h3>World Settings (GM)</h3>` +
          `<label class="sf-ui-check"><input type="checkbox" name="enableAnimations"${globalCfg.enableAnimations ? " checked" : ""} /> Enable Spell Animations globally</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="enableTextAnimations"${globalCfg.enableTextAnimations ? " checked" : ""} /> Enable Battlemap Floating Text (default OFF)</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="enableInteractiveTargeting"${globalCfg.enableInteractiveTargeting ? " checked" : ""} /> Enable Interactive Range Ring &amp; Cursor AoE</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="enableDiceDialog"${globalCfg.enableDiceDialog ? " checked" : ""} /> Enable Cast &amp; Roll Dialog (Dice + Sculpt/Careful)</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="autoDetectFriendlyFire"${globalCfg.autoDetectFriendlyFire ? " checked" : ""} /> Auto-detect Sculpt Spells / Careful Spell on actor</label>` +
          `<div class="sf-ui-actions-row">` +
            `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-ui-save-world">Save World Settings</button>` +
            `<button type="button" class="sf-ui-btn sf-ui-export-overrides">Export Overrides JSON</button>` +
          `</div>` +
        `</section>`
      )
      : "";

    const clientSection = (
      `<section class="sf-ui-section">` +
        `<h3>Personal Client Preferences</h3>` +
        `<label class="sf-ui-check"><input type="checkbox" name="showAnimations"${clientPrefs.showAnimations ? " checked" : ""} /> Show Animations on my screen</label>` +
        `<label class="sf-ui-check"><input type="checkbox" name="showTextAnimations"${clientPrefs.showTextAnimations ? " checked" : ""} /> Show Battlemap Floating Text on my screen (default OFF)</label>` +
        `<div class="sf-ui-actions-row">` +
          `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-ui-save-client">Save Personal Preferences</button>` +
        `</div>` +
      `</section>`
    );

    const diagHtml = this.lastDiagnostics
      ? (
        `<div class="sf-ui-diagnostics">` +
          `<div class="sf-ui-diag-summary">${escapeHtml(this.lastDiagnostics.summary)}</div>` +
          (this.lastDiagnostics.checks ?? []).map((c) => (
            `<div class="sf-ui-diag-row sf-diag-${escapeHtml(c.status)}">` +
              `<span class="sf-ui-badge">${escapeHtml(String(c.status || "").toUpperCase())}</span> ` +
              `<strong>${escapeHtml(c.name)}</strong>: ${escapeHtml(c.detail)}` +
            `</div>`
          )).join("") +
        `</div>`
      )
      : "";

    const diagSection = (
      `<section class="sf-ui-section">` +
        `<h3>Diagnostics</h3>` +
        `<div class="sf-ui-actions-row">` +
          `<button type="button" class="sf-ui-btn sf-ui-run-diagnostics">Run Diagnostics</button>` +
        `</div>` +
        diagHtml +
      `</section>`
    );

    return `${worldSection}${clientSection}${diagSection}`;
  }

  _mountCreatorWidgets(root) {
    this._renderCreatorInspector(root);
    this._mountPreviewCanvas(root);
    this._replayPreview({ eventName: this.creatorEvent });
  }

  _renderCreatorInspector(root = null) {
    const scope = root || this._getRootElement();
    const body = scope?.querySelector?.(".sf-creator-inspector-body");
    if (!body || !this.creatorSpell) return;

    const evBadge = scope?.querySelector?.(".sf-creator-ev-badge");
    if (evBadge) {
      evBadge.textContent = EVENT_LABELS?.[this.creatorEvent] || this.creatorEvent;
    }

    const isGM = Boolean(globalThis.game?.user?.isGM);
    const state = {
      spell: this.creatorSpell,
      eventName: this.creatorEvent,
      selectedVisualIndex: this.selectedVisualIndex,
      selectedTextIndex: this.selectedTextIndex,
      textEnabled: this.previewShowText,
      textures: BUILTIN_TEXTURES,
      assetBasePath: ASSET_BASE_PATH,
      previewVars: this._getPreviewVars(),
      isGM,
      isNewSpell: this.creatorIsNew
    };

    const callbacks = {
      onEventChange: (evName) => {
        this.creatorEvent = evName || "onCast";
        this.selectedVisualIndex = 0;
        this.selectedTextIndex = 0;
        this._renderCreatorInspector();
        this._replayPreview({ eventName: this.creatorEvent });
      },
      onSelectVisualIndex: (idx) => {
        this.selectedVisualIndex = Math.max(0, Number(idx) || 0);
      },
      onSelectTextIndex: (idx) => {
        this.selectedTextIndex = Math.max(0, Number(idx) || 0);
      },
      onPreviewText: () => {
        this.previewShowText = true;
        const cb = this._getRootElement()?.querySelector?.(".sf-creator-text-toggle");
        if (cb) cb.checked = true;
        this._replayPreview({ eventName: this.creatorEvent });
      },
      onSpellChange: ({ preview = false, rerender = false } = {}) => {
        this.creatorDirty = true;
        this._syncDirtyBadge();
        if (preview) {
          this._replayPreview({ eventName: this.creatorEvent });
        }
        if (rerender) {
          const scrollTop = body.scrollTop;
          this._renderCreatorInspector();
          body.scrollTop = scrollTop;
        }
      }
    };

    if (this.inspectorTab === "text") {
      renderTextEditor(body, state, callbacks);
    } else if (this.inspectorTab === "chat") {
      renderChatEditor(body, state, callbacks);
    } else if (this.inspectorTab === "mechanics") {
      renderMechanicsEditor(body, state, callbacks);
    } else {
      renderVisualsEditor(body, state, callbacks);
    }
  }

  _drawPreviewBackdrop(ctx, w, h) {
    ctx.fillStyle = "#141413";
    ctx.fillRect(0, 0, w, h);

    // Subtle 5 ft battlemap grid
    const step = 40;
    ctx.strokeStyle = "rgba(250, 249, 245, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = 0; y <= h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();

    // Optional LoS wall between caster and target
    if (this.previewLosBlocked) {
      const mx = (this.casterPos.x + this.targetPos.x) * 0.5;
      const my = (this.casterPos.y + this.targetPos.y) * 0.5;
      ctx.save();
      ctx.strokeStyle = this.creatorSpell?.mechanics?.overlayColors?.losBlockedColor || "#ff6b2b";
      ctx.lineWidth = 4;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(mx, Math.max(24, my - 90));
      ctx.lineTo(mx, Math.min(h - 24, my + 90));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#faf9f5";
      ctx.font = '600 10px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = "center";
      ctx.fillText("LOS BLOCKED", mx, Math.max(16, my - 96));
      ctx.restore();
    }

    // Draggable Caster & Target tokens
    const drawToken = (pos, fill, stroke, label) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 18, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = stroke;
      ctx.stroke();
      ctx.fillStyle = "#faf9f5";
      ctx.font = '600 10px "Inter", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pos.x, pos.y);
      ctx.restore();
    };

    drawToken(this.casterPos, "#262624", "#e8e6dc", "CASTER");
    drawToken(this.targetPos, "#5b1d24", "#f87171", "TARGET");
  }

  _mountPreviewCanvas(root) {
    const canvas = root.querySelector(".sf-creator-canvas");
    if (!canvas || typeof canvas.getContext !== "function") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    this._previewCanvas = canvas;
    this._previewCtx = ctx;

    const getLocalPos = (evt) => {
      const rect = canvas.getBoundingClientRect();
      const sx = rect.width > 0 ? canvas.width / rect.width : 1;
      const sy = rect.height > 0 ? canvas.height / rect.height : 1;
      return {
        x: Math.max(20, Math.min(canvas.width - 20, (evt.clientX - rect.left) * sx)),
        y: Math.max(20, Math.min(canvas.height - 20, (evt.clientY - rect.top) * sy))
      };
    };

    canvas.addEventListener("pointerdown", (evt) => {
      const pt = getLocalPos(evt);
      const distCaster = Math.hypot(pt.x - this.casterPos.x, pt.y - this.casterPos.y);
      const distTarget = Math.hypot(pt.x - this.targetPos.x, pt.y - this.targetPos.y);
      if (distCaster <= 24) {
        this._draggingToken = "caster";
        canvas.setPointerCapture?.(evt.pointerId);
      } else if (distTarget <= 24) {
        this._draggingToken = "target";
        canvas.setPointerCapture?.(evt.pointerId);
      }
    });

    canvas.addEventListener("pointermove", (evt) => {
      if (!this._draggingToken) return;
      const pt = getLocalPos(evt);
      if (this._draggingToken === "caster") {
        this.casterPos = pt;
      } else {
        this.targetPos = pt;
      }
    });

    const endDrag = () => {
      this._draggingToken = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    const frame = (ts) => {
      if (!this._previewCanvas || !this._previewCtx) return;
      const dt = this._lastFrameTime ? Math.min(80, Math.max(0, ts - this._lastFrameTime)) : 16;
      this._lastFrameTime = ts;

      if (!this.previewPaused) {
        this._previewEngine.step(dt);
        this.previewTimeMs = Math.min(this.previewTotalMs, this.previewTimeMs + dt);
        this._syncTimelineUI();
      }

      const wrap = canvas.parentElement;
      if (wrap && wrap.clientWidth > 120 && wrap.clientHeight > 120) {
        const targetW = Math.round(wrap.clientWidth);
        const targetH = Math.round(wrap.clientHeight);
        if (Math.abs(canvas.width - targetW) > 2 || Math.abs(canvas.height - targetH) > 2) {
          canvas.width = targetW;
          canvas.height = targetH;
          this.casterPos.x = Math.min(canvas.width - 60, Math.max(50, this.casterPos.x));
          this.casterPos.y = Math.min(canvas.height - 50, Math.max(50, Math.round(canvas.height * 0.5)));
          this.targetPos.x = Math.min(canvas.width - 60, Math.max(120, this.targetPos.x));
          this.targetPos.y = Math.min(canvas.height - 50, Math.max(50, Math.round(canvas.height * 0.5)));
        }
      }

      this._drawPreviewBackdrop(this._previewCtx, canvas.width, canvas.height);
      this._previewEngine.render(this._previewCtx, canvas.width, canvas.height);

      if (typeof requestAnimationFrame === "function") {
        this._previewRaf = requestAnimationFrame(frame);
      }
    };

    if (typeof requestAnimationFrame === "function") {
      this._previewRaf = requestAnimationFrame(frame);
    }
  }

  _bindEvents(root) {
    const importInput = root.querySelector(".sf-ui-import-input");
    const triggerImport = () => importInput?.click?.();

    importInput?.addEventListener("change", async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const raw = JSON.parse(await file.text());
        const normalized = normalizeSpell(raw);
        const validation = validateSpell(normalized);
        if (validation && validation.valid === false) {
          const msg = Array.isArray(validation.errors) ? validation.errors.join("; ") : String(validation.errors);
          globalThis.ui?.notifications?.error?.(`Spell Forge: Invalid spell JSON (${msg}).`);
          return;
        }
        this.creatorSpell = normalized;
        this.creatorIsNew = !this.registry?.isBuiltIn?.(normalized.id);
        this.creatorDirty = true;
        this.creatorEvent = "onCast";
        this.selectedVisualIndex = 0;
        this.selectedTextIndex = 0;
        this.activeTab = "creator";
        globalThis.ui?.notifications?.info?.(`Spell Forge: Imported "${normalized.name}" into Creator.`);
        this._rerenderContent();
      } catch (err) {
        globalThis.ui?.notifications?.error?.(`Spell Forge: Could not read JSON (${err?.message || err}).`);
      } finally {
        importInput.value = "";
      }
    });

    for (const tab of root.querySelectorAll(".sf-ui-tab")) {
      tab.addEventListener("click", () => {
        this.activeTab = tab.dataset.tab;
        this._rerenderContent();
      });
    }

    for (const btn of root.querySelectorAll(".sf-ui-import-btn")) {
      btn.addEventListener("click", triggerImport);
    }

    // Spells & Actions tab controls
    const search = root.querySelector(".sf-ui-search");
    if (search) {
      search.addEventListener("input", () => {
        this.searchQuery = search.value;
        this._rerenderContent();
        const nextInput = this._getRootElement()?.querySelector?.(".sf-ui-search");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
        }
      });
    }

    root.querySelector(".sf-ui-new-spell-btn")?.addEventListener("click", () => {
      const existing = new Set((this.registry?.listSpells?.() ?? []).map((s) => s.id));
      this.creatorSpell = buildPresetSpell(this.creatorPreset, existing);
      this.creatorIsNew = true;
      this.creatorDirty = true;
      this.creatorEvent = "onCast";
      this.activeTab = "creator";
      this._rerenderContent();
    });

    root.querySelector(".sf-ui-reload-btn")?.addEventListener("click", async () => {
      await this.api?.reloadSpells?.();
      globalThis.ui?.notifications?.info?.("Spell Forge: Spell library reloaded.");
      this._rerenderContent();
    });

    for (const cb of root.querySelectorAll(".sf-ui-enable-cb")) {
      cb.addEventListener("change", async () => {
        await setSpellOverride(cb.dataset.spellId, { enabled: cb.checked });
        this._rerenderContent();
      });
    }

    for (const btn of root.querySelectorAll(".sf-ui-cast-btn")) {
      btn.addEventListener("click", async () => {
        await this.api?.cast?.(btn.dataset.spellId);
      });
    }

    for (const btn of root.querySelectorAll(".sf-ui-test-btn")) {
      btn.addEventListener("click", async () => {
        const caster = globalThis.canvas?.tokens?.controlled?.[0];
        const target = Array.from(globalThis.game?.user?.targets ?? [])[0] ?? caster;
        await this.api?.playEvent?.(btn.dataset.spellId, "onCast", {
          casterToken: caster,
          targetToken: target,
          chat: false
        });
      });
    }

    for (const btn of root.querySelectorAll(".sf-ui-edit-btn")) {
      btn.addEventListener("click", () => {
        this._ensureCreatorSpell(btn.dataset.spellId);
        this.activeTab = "creator";
        this._rerenderContent();
      });
    }

    // Spell Creator tab controls
    root.querySelector(".sf-creator-select")?.addEventListener("change", (evt) => {
      this._ensureCreatorSpell(evt.target.value);
      this._rerenderContent();
    });

    root.querySelector(".sf-creator-preset")?.addEventListener("change", (evt) => {
      this.creatorPreset = evt.target.value || "projectile";
    });

    root.querySelector(".sf-creator-new-btn")?.addEventListener("click", () => {
      const existing = new Set((this.registry?.listSpells?.() ?? []).map((s) => s.id));
      this.creatorSpell = buildPresetSpell(this.creatorPreset, existing);
      this.creatorIsNew = true;
      this.creatorDirty = true;
      this.creatorEvent = "onCast";
      this.selectedVisualIndex = 0;
      this.selectedTextIndex = 0;
      this._rerenderContent();
    });

    root.querySelector(".sf-creator-dup-btn")?.addEventListener("click", () => {
      if (!this.creatorSpell) return;
      const existing = new Set((this.registry?.listSpells?.() ?? []).map((s) => s.id));
      const clone = deepClone(this.creatorSpell);
      let nextId = `${slugifyId(clone.id)}-copy`;
      let n = 1;
      while (existing.has(nextId)) {
        n += 1;
        nextId = `${slugifyId(clone.id)}-copy-${n}`;
      }
      clone.id = nextId;
      clone.name = `${clone.name} Copy`;
      this.creatorSpell = normalizeSpell(clone);
      this.creatorIsNew = true;
      this.creatorDirty = true;
      this._rerenderContent();
    });

    root.querySelector(".sf-creator-save-btn")?.addEventListener("click", async () => {
      if (!this.creatorSpell) return;
      if (!globalThis.game?.user?.isGM) {
        globalThis.ui?.notifications?.warn?.("Spell Forge: Only the Gamemaster can save spells to the World.");
        return;
      }
      try {
        const saved = await saveCustomSpell(this.creatorSpell);
        this.registry?.syncCustomSpells?.(getCustomSpells());
        this.creatorSpell = deepClone(saved);
        this.creatorIsNew = false;
        this.creatorDirty = false;
        globalThis.ui?.notifications?.info?.(`Spell Forge: Saved "${saved.name}" (${saved.id}) to World.`);
        this._rerenderContent();
      } catch (err) {
        globalThis.ui?.notifications?.error?.(`Spell Forge: ${err?.message || err}`);
      }
    });

    root.querySelector(".sf-creator-reset-btn")?.addEventListener("click", async () => {
      const id = this.creatorSpell?.id;
      if (!id) return;
      await deleteCustomSpell(id);
      this.registry?.syncCustomSpells?.(getCustomSpells());
      const reverted = this.registry?.getSpell?.(id);
      if (reverted) this.creatorSpell = deepClone(reverted);
      this.creatorDirty = false;
      globalThis.ui?.notifications?.info?.(`Spell Forge: Reset "${id}" to built-in default.`);
      this._rerenderContent();
    });

    root.querySelector(".sf-creator-delete-btn")?.addEventListener("click", async () => {
      const id = this.creatorSpell?.id;
      if (!id) return;
      await deleteCustomSpell(id);
      this.registry?.syncCustomSpells?.(getCustomSpells());
      this.creatorSpell = null;
      this.creatorDirty = false;
      this._ensureCreatorSpell();
      globalThis.ui?.notifications?.info?.(`Spell Forge: Deleted custom spell "${id}".`);
      this._rerenderContent();
    });

    root.querySelector(".sf-creator-export-btn")?.addEventListener("click", () => {
      if (!this.creatorSpell) return;
      const normalized = normalizeSpell(this.creatorSpell);
      downloadJsonFile(`${slugifyId(normalized.id)}.json`, normalized);
    });

    root.querySelector(".sf-creator-play-btn")?.addEventListener("click", () => {
      this.previewPaused = false;
      this._replayPreview({ eventName: this.creatorEvent });
    });

    root.querySelector(".sf-creator-stop-btn")?.addEventListener("click", () => {
      this._previewEngine.clearAll();
      this.previewPaused = true;
    });

    root.querySelector(".sf-creator-map-btn")?.addEventListener("click", () => {
      if (!this.creatorSpell || !this.overlay?.playEvent) return;
      const caster = globalThis.canvas?.tokens?.controlled?.[0];
      const target = Array.from(globalThis.game?.user?.targets ?? [])[0] ?? caster;
      if (!caster) {
        globalThis.ui?.notifications?.warn?.("Spell Forge: Select a token on the battlemap first to Test on Map.");
        return;
      }
      this.overlay.playEvent(
        this.creatorSpell,
        this.creatorEvent,
        {
          casterToken: caster,
          targetToken: target,
          casterTokenId: caster?.id,
          targetTokenId: target?.id,
          vars: this._getPreviewVars()
        },
        { broadcast: false }
      );
    });

    root.querySelector(".sf-creator-text-toggle")?.addEventListener("change", (evt) => {
      this.previewShowText = Boolean(evt.target.checked);
      this._previewEngine.setTextEnabled(this.previewShowText);
      this._replayPreview({ eventName: this.creatorEvent });
    });

    root.querySelector(".sf-creator-los-toggle")?.addEventListener("change", (evt) => {
      this.previewLosBlocked = Boolean(evt.target.checked);
      this._replayPreview({ eventName: this.creatorEvent });
    });

    root.querySelector(".sf-creator-scrub")?.addEventListener("input", (evt) => {
      const ms = Number(evt.target.value || 0);
      this.previewPaused = true;
      this._replayPreview({ eventName: this.creatorEvent, seekMs: ms });
    });

    for (const itab of root.querySelectorAll(".inspector-tab")) {
      itab.addEventListener("click", () => {
        this.inspectorTab = itab.dataset.itab || "visuals";
        for (const el of root.querySelectorAll(".inspector-tab")) {
          el.classList.toggle("active", el.dataset.itab === this.inspectorTab);
        }
        this._renderCreatorInspector(root);
      });
    }

    // Global Settings controls
    root.querySelector(".sf-ui-save-world")?.addEventListener("click", async () => {
      const next = {
        enableAnimations: Boolean(root.querySelector('input[name="enableAnimations"]')?.checked),
        enableTextAnimations: Boolean(root.querySelector('input[name="enableTextAnimations"]')?.checked),
        enableInteractiveTargeting: Boolean(root.querySelector('input[name="enableInteractiveTargeting"]')?.checked),
        enableDiceDialog: Boolean(root.querySelector('input[name="enableDiceDialog"]')?.checked),
        autoDetectFriendlyFire: Boolean(root.querySelector('input[name="autoDetectFriendlyFire"]')?.checked)
      };
      await setGlobalConfig(next);
      this.overlay?.syncTextSetting?.(isTextEffectivelyEnabled());
      globalThis.ui?.notifications?.info?.("Spell Forge: World settings saved.");
    });

    root.querySelector(".sf-ui-save-client")?.addEventListener("click", async () => {
      const next = {
        showAnimations: Boolean(root.querySelector('input[name="showAnimations"]')?.checked),
        showTextAnimations: Boolean(root.querySelector('input[name="showTextAnimations"]')?.checked)
      };
      await setClientPrefs(next);
      this.overlay?.syncTextSetting?.(isTextEffectivelyEnabled());
      globalThis.ui?.notifications?.info?.("Spell Forge: Personal preferences saved.");
    });

    for (const exportBtn of root.querySelectorAll(".sf-ui-export-overrides")) {
      exportBtn.addEventListener("click", () => {
        downloadJsonFile("spell-forge-overrides.json", getSpellOverrides());
      });
    }

    root.querySelector(".sf-ui-run-diagnostics")?.addEventListener("click", () => {
      if (typeof this.api?.runDiagnostics === "function") {
        this.lastDiagnostics = this.api.runDiagnostics();
      } else {
        this.lastDiagnostics = { ok: false, summary: "Diagnostics API unavailable.", checks: [] };
      }
      this._rerenderContent();
    });
  }
}

/**
 * Opens or focuses the singleton Spell Forge Manager / Spell Creator window.
 */
export function openSpellForgeUI({ registry, overlay, api, initialTab = null, spellId = null } = {}) {
  if (!_activeWindow) {
    _activeWindow = new SpellForgeWindow({ registry, overlay, api });
  } else {
    _activeWindow.registry = registry;
    _activeWindow.overlay = overlay;
    _activeWindow.api = api;
  }

  if (initialTab) {
    _activeWindow.activeTab = initialTab;
  }
  if (spellId) {
    _activeWindow._ensureCreatorSpell(spellId);
  }

  _activeWindow.render(true);
  if (_activeWindow.rendered) {
    _activeWindow._rerenderContent();
  }
  return _activeWindow;
}
