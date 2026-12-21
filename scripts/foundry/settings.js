/**
 * Foundry VTT world and client settings for Spell Forge.
 * Battlemap floating text is strictly OFF by default at both world and client scope.
 */

import { MODULE_ID, normalizeSpell, validateSpell } from "../shared/spell-schema.js";

export const DEFAULT_GLOBAL_CONFIG = {
  enableAnimations: true,
  enableTextAnimations: false,
  enableInteractiveTargeting: true,
  enableDiceDialog: true,
  autoDetectFriendlyFire: true
};

export const DEFAULT_CLIENT_PREFS = {
  showAnimations: true,
  showTextAnimations: false
};

let _menuCallback = null;

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function getSafeSetting(key, fallback) {
  try {
    const val = globalThis.game?.settings?.get?.(MODULE_ID, key);
    if (val && typeof val === "object") {
      return val;
    }
  } catch (_err) {
    // Settings not registered yet or running outside Foundry
  }
  return fallback;
}

export function getGlobalConfig() {
  const stored = getSafeSetting("globalConfig", {});
  return { ...DEFAULT_GLOBAL_CONFIG, ...stored };
}

export async function setGlobalConfig(patch = {}) {
  const next = { ...getGlobalConfig(), ...patch };
  if (globalThis.game?.settings?.set) {
    await globalThis.game.settings.set(MODULE_ID, "globalConfig", next);
  }
  return next;
}

export function getClientPrefs() {
  const stored = getSafeSetting("clientPrefs", {});
  return { ...DEFAULT_CLIENT_PREFS, ...stored };
}

export async function setClientPrefs(patch = {}) {
  const next = { ...getClientPrefs(), ...patch };
  if (globalThis.game?.settings?.set) {
    await globalThis.game.settings.set(MODULE_ID, "clientPrefs", next);
  }
  return next;
}

export function getSpellOverrides() {
  const stored = getSafeSetting("spellOverrides", {});
  return stored && typeof stored === "object" ? deepClone(stored) : {};
}

export async function setSpellOverride(spellId, patch = {}) {
  if (!spellId) return getSpellOverrides();
  const overrides = getSpellOverrides();
  const prev = overrides[spellId] && typeof overrides[spellId] === "object"
    ? overrides[spellId]
    : {};
  overrides[spellId] = { ...prev, ...patch };
  if (globalThis.game?.settings?.set) {
    await globalThis.game.settings.set(MODULE_ID, "spellOverrides", overrides);
  }
  return overrides[spellId];
}

export async function resetSpellOverride(spellId) {
  const overrides = getSpellOverrides();
  if (spellId && Object.prototype.hasOwnProperty.call(overrides, spellId)) {
    delete overrides[spellId];
    if (globalThis.game?.settings?.set) {
      await globalThis.game.settings.set(MODULE_ID, "spellOverrides", overrides);
    }
  }
  return overrides;
}

export function getCustomSpells() {
  const stored = getSafeSetting("customSpells", {});
  return stored && typeof stored === "object" ? deepClone(stored) : {};
}

export async function saveCustomSpell(rawSpell) {
  const normalized = normalizeSpell(rawSpell);
  const validation = validateSpell(normalized);
  if (validation && validation.valid === false) {
    const errors = Array.isArray(validation.errors) ? validation.errors.join("; ") : String(validation.errors || "Invalid spell");
    throw new Error(`Invalid spell "${normalized?.id || "unknown"}": ${errors}`);
  }
  const customSpells = getCustomSpells();
  customSpells[normalized.id] = normalized;
  if (globalThis.game?.settings?.set) {
    await globalThis.game.settings.set(MODULE_ID, "customSpells", customSpells);
  }
  return normalized;
}

export async function deleteCustomSpell(spellId) {
  const key = String(spellId || "").trim();
  const customSpells = getCustomSpells();
  if (key && Object.prototype.hasOwnProperty.call(customSpells, key)) {
    delete customSpells[key];
    if (globalThis.game?.settings?.set) {
      await globalThis.game.settings.set(MODULE_ID, "customSpells", customSpells);
    }
  }
  return customSpells;
}

/**
 * Computes whether battlemap text animations should render for a given spell
 * under the active world settings, client preferences, and per-spell overrides.
 */
export function isTextEffectivelyEnabled(spell = null) {
  const globalCfg = getGlobalConfig();
  const clientPrefs = getClientPrefs();
  const spellId = typeof spell === "string" ? spell : spell?.id;
  const overrides = getSpellOverrides();
  const ov = spellId ? overrides[spellId] : null;

  if (ov && ov.showText === false) return false;
  if (ov && ov.showText === true) return true;
  return Boolean(globalCfg.enableTextAnimations && clientPrefs.showTextAnimations);
}

/**
 * Applies any saved GM per-spell override onto a cloned base spell definition.
 */
export function getEffectiveSpell(baseSpell) {
  if (!baseSpell) return null;
  const spell = deepClone(baseSpell);
  const ov = getSpellOverrides()[spell.id];
  spell.enabled = true;

  if (!ov || typeof ov !== "object") {
    return spell;
  }

  if (ov.enabled === false) {
    spell.enabled = false;
  }

  const mechanics = spell.mechanics && typeof spell.mechanics === "object"
    ? spell.mechanics
    : (spell.mechanics = {});

  if (typeof ov.rangeFt === "number" && Number.isFinite(ov.rangeFt)) {
    mechanics.rangeFt = Math.max(0, ov.rangeFt);
  }

  if (ov.aoe && typeof ov.aoe === "object") {
    mechanics.aoe = { ...(mechanics.aoe ?? {}), ...ov.aoe };
  }

  if (ov.dice && typeof ov.dice === "object") {
    mechanics.dice = { ...(mechanics.dice ?? {}), ...ov.dice };
  }

  if (ov.save && typeof ov.save === "object") {
    mechanics.save = { ...(mechanics.save ?? {}), ...ov.save };
  }

  if (ov.friendlyFire && typeof ov.friendlyFire === "object") {
    mechanics.friendlyFire = { ...(mechanics.friendlyFire ?? {}), ...ov.friendlyFire };
  }

  if (ov.phrasePool && typeof ov.phrasePool === "object") {
    const prevPool = mechanics.phrasePool && typeof mechanics.phrasePool === "object"
      ? mechanics.phrasePool
      : { enabled: false, avoidRepeat: true, phrases: [] };
    mechanics.phrasePool = {
      enabled: typeof ov.phrasePool.enabled === "boolean" ? ov.phrasePool.enabled : Boolean(prevPool.enabled),
      avoidRepeat: typeof ov.phrasePool.avoidRepeat === "boolean" ? ov.phrasePool.avoidRepeat : prevPool.avoidRepeat !== false,
      phrases: Array.isArray(ov.phrasePool.phrases)
        ? ov.phrasePool.phrases.map((p) => String(p ?? "").trim()).filter(Boolean)
        : (Array.isArray(prevPool.phrases) ? [...prevPool.phrases] : [])
    };
  }

  if (ov.overlayColors && typeof ov.overlayColors === "object") {
    const cleanOverlay = {};
    for (const k of ["losBlockedColor", "rangeRingColor", "targetPickColor"]) {
      const val = typeof ov.overlayColors[k] === "string" ? ov.overlayColors[k].trim() : "";
      if (val) cleanOverlay[k] = val;
    }
    if (Object.keys(cleanOverlay).length > 0) {
      mechanics.overlayColors = { ...(mechanics.overlayColors ?? {}), ...cleanOverlay };
    }
  }

  const events = spell.events && typeof spell.events === "object" ? spell.events : {};
  const eventColors = ov.eventColors && typeof ov.eventColors === "object" ? ov.eventColors : {};
  const hasLegacyPrimary = typeof ov.primaryColor === "string" && ov.primaryColor.trim().length > 0;
  const hasLegacySecondary = typeof ov.secondaryColor === "string" && ov.secondaryColor.trim().length > 0;
  const scaleMul = typeof ov.scale === "number" && Number.isFinite(ov.scale) && ov.scale > 0 ? ov.scale : 1;

  for (const eventName of Object.keys(events)) {
    const evt = events[eventName];
    if (!evt || typeof evt !== "object") continue;

    const perEventPrimary = typeof eventColors[eventName] === "string" && eventColors[eventName].trim().length > 0
      ? eventColors[eventName].trim()
      : null;

    if (Array.isArray(evt.visuals)) {
      for (const layer of evt.visuals) {
        if (!layer || typeof layer !== "object") continue;
        if (perEventPrimary) {
          layer.color = perEventPrimary;
        } else if (hasLegacyPrimary) {
          layer.color = ov.primaryColor.trim();
        }
        if (hasLegacySecondary) layer.secondaryColor = ov.secondaryColor.trim();
        if (scaleMul !== 1) {
          layer.scale = Number(((layer.scale ?? 1) * scaleMul).toFixed(3));
        }
      }
    }

    if (typeof ov.chatEnabled === "boolean" && evt.chat && typeof evt.chat === "object") {
      evt.chat.enabled = ov.chatEnabled;
    }
  }

  return spell;
}

const BaseFormApp = typeof globalThis.FormApplication === "function"
  ? globalThis.FormApplication
  : class {};

class SpellForgeMenuShim extends BaseFormApp {
  static get defaultOptions() {
    const base = super.defaultOptions ?? {};
    return {
      ...base,
      id: "spell-forge-menu-shim",
      title: "Spell Forge Manager",
      template: null
    };
  }

  render() {
    if (typeof _menuCallback === "function") {
      _menuCallback();
    }
    return this;
  }
}

/**
 * Registers all Spell Forge world/client settings and the module settings menu.
 */
export function registerSettings({ onChange = null, onOpenManager = null } = {}) {
  if (!globalThis.game?.settings?.register) return;

  _menuCallback = typeof onOpenManager === "function" ? onOpenManager : null;

  const handleChange = (value) => {
    if (typeof onChange === "function") {
      onChange(value);
    }
  };

  globalThis.game.settings.register(MODULE_ID, "globalConfig", {
    name: "Spell Forge Global Configuration",
    scope: "world",
    config: false,
    type: Object,
    default: { ...DEFAULT_GLOBAL_CONFIG },
    onChange: handleChange
  });

  globalThis.game.settings.register(MODULE_ID, "spellOverrides", {
    name: "Spell Forge Per-Spell Overrides",
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: handleChange
  });

  globalThis.game.settings.register(MODULE_ID, "customSpells", {
    name: "Spell Forge Custom Spells",
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: handleChange
  });

  globalThis.game.settings.register(MODULE_ID, "clientPrefs", {
    name: "Spell Forge Client Preferences",
    scope: "client",
    config: false,
    type: Object,
    default: { ...DEFAULT_CLIENT_PREFS },
    onChange: handleChange
  });

  if (typeof globalThis.game.settings.registerMenu === "function") {
    globalThis.game.settings.registerMenu(MODULE_ID, "spellForgeManager", {
      name: "Spell Forge Manager",
      label: "Open Spell Forge",
      hint: "Configure animations, Range/AoE targeting, dice rolls, and per-spell overrides.",
      icon: "fas fa-hat-wizard",
      type: SpellForgeMenuShim,
      restricted: false
    });
  }
}
