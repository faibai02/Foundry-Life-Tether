/**
 * Native Foundry VTT Spell Forge Manager window (Application subclass).
 * Allows GMs to manage world settings and per-spell overrides, and lets players
 * adjust their personal animation preferences, search spells, Quick Cast, and Test FX.
 */

import { AOE_SHAPES, SAVE_ABILITIES, EVENT_LABELS } from "../shared/spell-schema.js";
import {
  getGlobalConfig,
  setGlobalConfig,
  getClientPrefs,
  setClientPrefs,
  getSpellOverrides,
  setSpellOverride,
  resetSpellOverride,
  getEffectiveSpell,
  isTextEffectivelyEnabled
} from "./settings.js";

let _activeWindow = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
    };

export class SpellForgeWindow extends BaseApplication {
  static get defaultOptions() {
    const base = super.defaultOptions ?? {};
    return {
      ...base,
      id: "spell-forge-manager-window",
      title: "Spell Forge Manager",
      width: 780,
      height: 620,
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
    this.editingSpellId = null;
    this.lastDiagnostics = null;
  }

  async _renderInner() {
    const wrapper = document.createElement("div");
    wrapper.className = "sf-foundry-ui sf-ui-root";
    wrapper.innerHTML = this._buildHtml();
    this._bindEvents(wrapper);
    return globalThis.jQuery ? globalThis.jQuery(wrapper) : wrapper;
  }

  _rerenderContent() {
    const container = this.element instanceof HTMLElement
      ? this.element.querySelector(".sf-ui-root")
      : this.element?.[0]?.querySelector?.(".sf-ui-root");
    if (!container) {
      this.render(true);
      return;
    }
    container.innerHTML = this._buildHtml();
    this._bindEvents(container);
  }

  _buildHtml() {
    const isGM = Boolean(globalThis.game?.user?.isGM);
    const tabsHtml = (
      `<div class="sf-ui-tabs">` +
        `<button type="button" class="sf-ui-tab${this.activeTab === "spells" ? " is-active" : ""}" data-tab="spells">Spells &amp; Actions</button>` +
        `<button type="button" class="sf-ui-tab${this.activeTab === "settings" ? " is-active" : ""}" data-tab="settings">Global Settings</button>` +
        (isGM && this.editingSpellId
          ? `<button type="button" class="sf-ui-tab${this.activeTab === "override" ? " is-active" : ""}" data-tab="override">Override: ${escapeHtml(this.editingSpellId)}</button>`
          : "") +
      `</div>`
    );

    let bodyHtml = "";
    if (this.activeTab === "settings") {
      bodyHtml = this._buildSettingsHtml(isGM);
    } else if (this.activeTab === "override" && isGM && this.editingSpellId) {
      bodyHtml = this._buildOverrideHtml(this.editingSpellId);
    } else {
      bodyHtml = this._buildSpellsHtml(isGM);
    }

    return `${tabsHtml}<div class="sf-ui-body">${bodyHtml}</div>`;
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
      const mech = effective.mechanics ?? {};
      const rangeInfo = mech.rangeFt > 0 ? `${mech.rangeFt} ft` : "Self";
      const aoeInfo = mech.aoe?.enabled ? `${mech.aoe.sizeFt} ft ${mech.aoe.shape}` : "Single/Targeted";
      const textBadge = isTextEffectivelyEnabled(baseSpell) ? "Text ON" : "Text OFF";

      return (
        `<div class="sf-ui-spell-row${enabled ? "" : " is-disabled"}" data-spell-id="${escapeHtml(baseSpell.id)}">` +
          `<div class="sf-ui-spell-info">` +
            `<div class="sf-ui-spell-title">` +
              `<strong>${escapeHtml(baseSpell.name)}</strong>` +
              `<span class="sf-ui-badge">L${escapeHtml(mech.baseLevel ?? 1)} ${escapeHtml(baseSpell.school ?? "")}</span>` +
              (hasOverride ? `<span class="sf-ui-badge sf-ui-badge-warn">Override</span>` : "") +
              `<span class="sf-ui-badge">${escapeHtml(textBadge)}</span>` +
            `</div>` +
            `<div class="sf-ui-spell-meta">${escapeHtml(rangeInfo)} | ${escapeHtml(aoeInfo)} | <code>${escapeHtml(baseSpell.id)}</code></div>` +
          `</div>` +
          `<div class="sf-ui-spell-actions">` +
            (isGM
              ? `<label class="sf-ui-toggle" title="Enable/Disable Spell"><input type="checkbox" class="sf-ui-enable-cb" data-spell-id="${escapeHtml(baseSpell.id)}"${enabled ? " checked" : ""} /> On</label>`
              : "") +
            `<button type="button" class="sf-ui-btn sf-ui-btn-primary sf-ui-cast-btn" data-spell-id="${escapeHtml(baseSpell.id)}">Quick Cast</button>` +
            `<button type="button" class="sf-ui-btn sf-ui-test-btn" data-spell-id="${escapeHtml(baseSpell.id)}">Test FX</button>` +
            (isGM
              ? `<button type="button" class="sf-ui-btn sf-ui-edit-btn" data-spell-id="${escapeHtml(baseSpell.id)}">Edit</button>`
              : "") +
          `</div>` +
        `</div>`
      );
    }).join("");

    return (
      `<div class="sf-ui-toolbar">` +
        `<input type="search" class="sf-ui-search" placeholder="Search spells..." value="${escapeHtml(this.searchQuery)}" />` +
        `<button type="button" class="sf-ui-btn sf-ui-reload-btn">Reload JSON</button>` +
      `</div>` +
      `<div class="sf-ui-spell-list">${rows || '<p class="sf-dlg-muted">No matching spells found.</p>'}</div>`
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

  _buildOverrideHtml(spellId) {
    const base = this.registry?.getSpell?.(spellId);
    if (!base) {
      return `<p class="sf-dlg-muted">Spell "${escapeHtml(spellId)}" not found.</p>`;
    }
    const ov = getSpellOverrides()[spellId] ?? {};
    const eff = getEffectiveSpell(base);
    const m = eff.mechanics ?? {};
    const aoe = m.aoe ?? {};
    const dice = m.dice ?? {};
    const save = m.save ?? {};
    const ff = m.friendlyFire ?? {};
    const overlayColors = m.overlayColors ?? {};
    const ovEventColors = ov.eventColors ?? {};
    const eventKeys = ["onCast", "onDamage", "onLosBreak", "onLosRestore", "onEnd"];

    const eventColorRows = eventKeys.map((key) => {
      const label = EVENT_LABELS?.[key] ?? key;
      const customVal = typeof ovEventColors[key] === "string" ? ovEventColors[key].trim() : "";
      const fallbackColor = eff.events?.[key]?.visuals?.[0]?.color || "#39ff88";
      const displayVal = /^#[0-9a-fA-F]{6}$/.test(customVal)
        ? customVal
        : (/^#[0-9a-fA-F]{6}$/.test(fallbackColor) ? fallbackColor : "#39ff88");
      const active = Boolean(customVal);
      return (
        `<div class="sf-ui-color-row">` +
          `<label class="sf-ui-check"><input type="checkbox" class="sf-ui-evcolor-enable" data-event-key="${escapeHtml(key)}"${active ? " checked" : ""} /> ${escapeHtml(label)}</label>` +
          `<input type="color" class="sf-ui-evcolor-picker" data-event-key="${escapeHtml(key)}" value="${escapeHtml(displayVal)}" />` +
          `<button type="button" class="sf-ui-btn sf-ui-evcolor-clear" data-event-key="${escapeHtml(key)}">Clear</button>` +
        `</div>`
      );
    }).join("");

    const losColor = overlayColors.losBlockedColor || "#ff6b2b";
    const rangeColor = overlayColors.rangeRingColor || "#38bdf8";
    const pickColor = overlayColors.targetPickColor || "#39ff88";
    const phrasePool = m.phrasePool ?? { enabled: false, avoidRepeat: true, phrases: [] };
    const phraseLines = Array.isArray(phrasePool.phrases) ? phrasePool.phrases : [];

    const showTextVal = ov.showText === true ? "on" : ov.showText === false ? "off" : "default";
    const chatVal = ov.chatEnabled === true ? "on" : ov.chatEnabled === false ? "off" : "default";

    const shapeOpts = AOE_SHAPES.map(
      (s) => `<option value="${escapeHtml(s)}"${aoe.shape === s ? " selected" : ""}>${escapeHtml(s)}</option>`
    ).join("");
    const abilityOpts = SAVE_ABILITIES.map(
      (a) => `<option value="${escapeHtml(a)}"${save.ability === a ? " selected" : ""}>${escapeHtml(a.toUpperCase())}</option>`
    ).join("");

    return (
      `<form class="sf-ui-override-form" data-spell-id="${escapeHtml(spellId)}">` +
        `<div class="sf-ui-grid">` +
          `<label class="sf-ui-check"><input type="checkbox" name="enabled"${ov.enabled !== false ? " checked" : ""} /> Spell Enabled</label>` +
          `<label class="sf-dlg-label">Battlemap Text` +
            `<select name="showText">` +
              `<option value="default"${showTextVal === "default" ? " selected" : ""}>Default (Global/Client)</option>` +
              `<option value="on"${showTextVal === "on" ? " selected" : ""}>Force ON</option>` +
              `<option value="off"${showTextVal === "off" ? " selected" : ""}>Force OFF</option>` +
            `</select>` +
          `</label>` +
          `<label class="sf-dlg-label">Chat Card` +
            `<select name="chatEnabled">` +
              `<option value="default"${chatVal === "default" ? " selected" : ""}>Default</option>` +
              `<option value="on"${chatVal === "on" ? " selected" : ""}>Force ON</option>` +
              `<option value="off"${chatVal === "off" ? " selected" : ""}>Force OFF</option>` +
            `</select>` +
          `</label>` +
          `<label class="sf-dlg-label">Scale Multiplier<input type="number" step="0.1" min="0.2" max="5" name="scale" value="${escapeHtml(ov.scale ?? 1)}" /></label>` +
          `<label class="sf-dlg-label">Primary Color<input type="text" name="primaryColor" placeholder="(default)" value="${escapeHtml(ov.primaryColor ?? "")}" /></label>` +
          `<label class="sf-dlg-label">Secondary Color<input type="text" name="secondaryColor" placeholder="(default)" value="${escapeHtml(ov.secondaryColor ?? "")}" /></label>` +
        `</div>` +
        `<h4>Range &amp; AoE</h4>` +
        `<div class="sf-ui-grid">` +
          `<label class="sf-dlg-label">Range (ft)<input type="number" min="0" step="5" name="rangeFt" value="${escapeHtml(m.rangeFt ?? 0)}" /></label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="aoeEnabled"${aoe.enabled ? " checked" : ""} /> AoE Enabled</label>` +
          `<label class="sf-dlg-label">Shape<select name="aoeShape">${shapeOpts}</select></label>` +
          `<label class="sf-dlg-label">Size (ft)<input type="number" min="5" step="5" name="aoeSizeFt" value="${escapeHtml(aoe.sizeFt ?? 20)}" /></label>` +
          `<label class="sf-dlg-label">Line Width (ft)<input type="number" min="5" step="5" name="aoeWidthFt" value="${escapeHtml(aoe.widthFt ?? 5)}" /></label>` +
          `<label class="sf-dlg-label">AoE Color<input type="color" name="aoeColor" value="${escapeHtml(aoe.color ?? "#ff6a1a")}" /></label>` +
        `</div>` +
        `<h4>Per-Event Colors</h4>` +
        `<div class="sf-ui-color-grid">${eventColorRows}</div>` +
        `<h4>State &amp; Overlay Colors</h4>` +
        `<div class="sf-ui-grid">` +
          `<label class="sf-dlg-label">LoS Blocked Color<input type="color" name="losBlockedColor" value="${escapeHtml(losColor)}" /></label>` +
          `<label class="sf-dlg-label">Range Ring Color<input type="color" name="rangeRingColor" value="${escapeHtml(rangeColor)}" /></label>` +
          `<label class="sf-dlg-label">Target Pick Color<input type="color" name="targetPickColor" value="${escapeHtml(pickColor)}" /></label>` +
        `</div>` +
        `<h4>Thrown Phrase Pool <span class="sf-ui-badge sf-ui-phrase-count">${phraseLines.length} phrase(s)</span></h4>` +
        `<div class="sf-ui-grid">` +
          `<label class="sf-ui-check"><input type="checkbox" name="phrasePoolEnabled"${phrasePool.enabled ? " checked" : ""} /> Enable Phrase Pool</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="phrasePoolAvoidRepeat"${phrasePool.avoidRepeat !== false ? " checked" : ""} /> Avoid back-to-back repeats</label>` +
        `</div>` +
        `<label class="sf-dlg-label">Phrases (one per line)` +
          `<textarea name="phrases" rows="5" placeholder="One thrown insult or phrase per line...">${escapeHtml(phraseLines.join("\n"))}</textarea>` +
        `</label>` +
        `<h4>Dice, Save &amp; Friendly-Fire</h4>` +
        `<div class="sf-ui-grid">` +
          `<label class="sf-ui-check"><input type="checkbox" name="diceEnabled"${dice.enabled ? " checked" : ""} /> Dice Enabled</label>` +
          `<label class="sf-dlg-label">Formula<input type="text" name="diceFormula" value="${escapeHtml(dice.formula ?? "")}" /></label>` +
          `<label class="sf-dlg-label">Upcast Dice<input type="text" name="diceUpcast" value="${escapeHtml(dice.upcastDice ?? "")}" /></label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="saveEnabled"${save.enabled ? " checked" : ""} /> Save Enabled</label>` +
          `<label class="sf-dlg-label">Save Ability<select name="saveAbility">${abilityOpts}</select></label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="halfOnSave"${save.halfOnSave !== false ? " checked" : ""} /> Half on Save</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="allowSculptSpells"${ff.allowSculptSpells ? " checked" : ""} /> Allow Sculpt Spells</label>` +
          `<label class="sf-ui-check"><input type="checkbox" name="allowCarefulSpell"${ff.allowCarefulSpell ? " checked" : ""} /> Allow Careful Spell</label>` +
        `</div>` +
        `<div class="sf-ui-actions-row">` +
          `<button type="submit" class="sf-ui-btn sf-ui-btn-primary">Save Override</button>` +
          `<button type="button" class="sf-ui-btn sf-ui-reset-override">Reset to Default</button>` +
          `<button type="button" class="sf-ui-btn sf-ui-export-overrides">Export Overrides JSON</button>` +
        `</div>` +
      `</form>`
    );
  }

  _bindEvents(root) {
    for (const tab of root.querySelectorAll(".sf-ui-tab")) {
      tab.addEventListener("click", () => {
        this.activeTab = tab.dataset.tab;
        this._rerenderContent();
      });
    }

    const search = root.querySelector(".sf-ui-search");
    if (search) {
      search.addEventListener("input", () => {
        this.searchQuery = search.value;
        this._rerenderContent();
        const nextInput = (this.element instanceof HTMLElement ? this.element : this.element?.[0])?.querySelector?.(".sf-ui-search");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
        }
      });
    }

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
        this.editingSpellId = btn.dataset.spellId;
        this.activeTab = "override";
        this._rerenderContent();
      });
    }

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

    const overrideForm = root.querySelector(".sf-ui-override-form");
    if (overrideForm) {
      const spellId = overrideForm.dataset.spellId;

      for (const picker of overrideForm.querySelectorAll(".sf-ui-evcolor-picker")) {
        picker.addEventListener("input", () => {
          const key = picker.dataset.eventKey;
          const cb = overrideForm.querySelector(`.sf-ui-evcolor-enable[data-event-key="${key}"]`);
          if (cb) cb.checked = true;
        });
      }

      for (const clearBtn of overrideForm.querySelectorAll(".sf-ui-evcolor-clear")) {
        clearBtn.addEventListener("click", () => {
          const key = clearBtn.dataset.eventKey;
          const cb = overrideForm.querySelector(`.sf-ui-evcolor-enable[data-event-key="${key}"]`);
          if (cb) cb.checked = false;
        });
      }

      const phraseTextarea = overrideForm.querySelector('textarea[name="phrases"]');
      const phraseCountBadge = overrideForm.querySelector(".sf-ui-phrase-count");
      phraseTextarea?.addEventListener("input", () => {
        if (!phraseCountBadge) return;
        const count = phraseTextarea.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).length;
        phraseCountBadge.textContent = `${count} phrase(s)`;
      });

      overrideForm.querySelector(".sf-ui-reset-override")?.addEventListener("click", async () => {
        await resetSpellOverride(spellId);
        globalThis.ui?.notifications?.info?.(`Spell Forge: Reset overrides for "${spellId}".`);
        this._rerenderContent();
      });

      overrideForm.addEventListener("submit", async (evt) => {
        evt.preventDefault();
        const showTextRaw = overrideForm.querySelector('select[name="showText"]')?.value;
        const chatRaw = overrideForm.querySelector('select[name="chatEnabled"]')?.value;
        const eventColors = {};
        for (const cb of overrideForm.querySelectorAll(".sf-ui-evcolor-enable")) {
          if (!cb.checked) continue;
          const key = cb.dataset.eventKey;
          const picker = overrideForm.querySelector(`.sf-ui-evcolor-picker[data-event-key="${key}"]`);
          if (picker?.value) {
            eventColors[key] = picker.value.trim();
          }
        }
        const patch = {
          enabled: Boolean(overrideForm.querySelector('input[name="enabled"]')?.checked),
          showText: showTextRaw === "on" ? true : showTextRaw === "off" ? false : null,
          chatEnabled: chatRaw === "on" ? true : chatRaw === "off" ? false : null,
          scale: Number(overrideForm.querySelector('input[name="scale"]')?.value || 1),
          primaryColor: String(overrideForm.querySelector('input[name="primaryColor"]')?.value || "").trim(),
          secondaryColor: String(overrideForm.querySelector('input[name="secondaryColor"]')?.value || "").trim(),
          eventColors,
          overlayColors: {
            losBlockedColor: String(overrideForm.querySelector('input[name="losBlockedColor"]')?.value || "#ff6b2b").trim(),
            rangeRingColor: String(overrideForm.querySelector('input[name="rangeRingColor"]')?.value || "#38bdf8").trim(),
            targetPickColor: String(overrideForm.querySelector('input[name="targetPickColor"]')?.value || "#39ff88").trim()
          },
          phrasePool: {
            enabled: Boolean(overrideForm.querySelector('input[name="phrasePoolEnabled"]')?.checked),
            avoidRepeat: Boolean(overrideForm.querySelector('input[name="phrasePoolAvoidRepeat"]')?.checked),
            phrases: String(overrideForm.querySelector('textarea[name="phrases"]')?.value || "")
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
          },
          rangeFt: Number(overrideForm.querySelector('input[name="rangeFt"]')?.value || 0),
          aoe: {
            enabled: Boolean(overrideForm.querySelector('input[name="aoeEnabled"]')?.checked),
            shape: String(overrideForm.querySelector('select[name="aoeShape"]')?.value || "sphere"),
            sizeFt: Number(overrideForm.querySelector('input[name="aoeSizeFt"]')?.value || 20),
            widthFt: Number(overrideForm.querySelector('input[name="aoeWidthFt"]')?.value || 5),
            color: String(overrideForm.querySelector('input[name="aoeColor"]')?.value || "#ff6a1a").trim()
          },
          dice: {
            enabled: Boolean(overrideForm.querySelector('input[name="diceEnabled"]')?.checked),
            formula: String(overrideForm.querySelector('input[name="diceFormula"]')?.value || "").trim(),
            upcastDice: String(overrideForm.querySelector('input[name="diceUpcast"]')?.value || "").trim()
          },
          save: {
            enabled: Boolean(overrideForm.querySelector('input[name="saveEnabled"]')?.checked),
            ability: String(overrideForm.querySelector('select[name="saveAbility"]')?.value || "dex"),
            halfOnSave: Boolean(overrideForm.querySelector('input[name="halfOnSave"]')?.checked)
          },
          friendlyFire: {
            allowSculptSpells: Boolean(overrideForm.querySelector('input[name="allowSculptSpells"]')?.checked),
            allowCarefulSpell: Boolean(overrideForm.querySelector('input[name="allowCarefulSpell"]')?.checked)
          }
        };
        await setSpellOverride(spellId, patch);
        globalThis.ui?.notifications?.info?.(`Spell Forge: Saved overrides for "${spellId}".`);
        this._rerenderContent();
      });
    }
  }
}

/**
 * Opens or focuses the singleton Spell Forge Manager window.
 */
export function openSpellForgeUI({ registry, overlay, api }) {
  if (!_activeWindow) {
    _activeWindow = new SpellForgeWindow({ registry, overlay, api });
  } else {
    _activeWindow.registry = registry;
    _activeWindow.overlay = overlay;
    _activeWindow.api = api;
  }
  _activeWindow.render(true);
  return _activeWindow;
}
