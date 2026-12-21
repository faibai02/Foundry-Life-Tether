/**
 * Spell Registry for Foundry VTT runtime.
 * Loads spells from modules/life-tether-spell/spells/index.json and individual JSON files,
 * normalizes and validates them via the shared spell schema, matches D&D 5e items,
 * and optionally loads custom per-spell hook modules.
 */

import { MODULE_ID, normalizeSpell, validateSpell } from "../shared/spell-schema.js";
import { getCustomSpells } from "./settings.js";

export class SpellRegistry {
  constructor({ basePath = `modules/${MODULE_ID}` } = {}) {
    this.basePath = String(basePath).replace(/\/+$/, "");
    this.baseSpells = new Map();
    this.customSpellIds = new Set();
    this.spells = new Map();
    this.customHooks = new Map();
    this.loaded = false;
  }

  /**
   * Fetches index.json and all referenced spell JSON files.
   * Invalid or missing spell files log warnings without aborting the load.
   */
  async loadAll() {
    const nextSpells = new Map();
    const nextHooks = new Map();
    const indexUrl = `${this.basePath}/spells/index.json`;

    let indexData;
    try {
      const res = await fetch(indexUrl, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading ${indexUrl}`);
      }
      indexData = await res.json();
    } catch (err) {
      console.error(`[${MODULE_ID}] Failed to load spell index from ${indexUrl}:`, err);
      this.baseSpells = nextSpells;
      this.syncCustomSpells(getCustomSpells());
      this.customHooks = nextHooks;
      this.loaded = true;
      return this.listSpells();
    }

    const spellIds = Array.isArray(indexData?.spells) ? indexData.spells : [];

    for (const rawId of spellIds) {
      const id = String(rawId || "").trim();
      if (!id) continue;

      const spellUrl = `${this.basePath}/spells/${encodeURIComponent(id)}.json`;
      try {
        const res = await fetch(spellUrl, { cache: "no-store" });
        if (!res.ok) {
          console.warn(`[${MODULE_ID}] Could not load spell "${id}" from ${spellUrl} (HTTP ${res.status}).`);
          continue;
        }
        const rawSpell = await res.json();
        const normalized = normalizeSpell(rawSpell);
        const validation = validateSpell(normalized);

        if (validation && validation.valid === false) {
          console.warn(`[${MODULE_ID}] Spell "${id}" failed validation:`, validation.errors ?? validation);
          continue;
        }

        nextSpells.set(normalized.id, normalized);

        if (normalized.mechanics?.customHook) {
          const hookModule = await this._loadCustomHook(normalized.id, normalized.mechanics.customHook);
          if (hookModule) {
            nextHooks.set(normalized.id, hookModule);
          }
        }
      } catch (err) {
        console.warn(`[${MODULE_ID}] Error loading spell "${id}":`, err);
      }
    }

    this.baseSpells = nextSpells;
    this.syncCustomSpells(getCustomSpells());
    this.customHooks = nextHooks;
    this.loaded = true;
    console.log(`[${MODULE_ID}] Loaded ${this.spells.size} spell(s) from ${indexUrl}.`);
    return this.listSpells();
  }

  /**
   * Rebuilds active spell map from built-in JSON definitions overlaid with world customSpells.
   */
  syncCustomSpells(customMap = {}) {
    const merged = new Map();
    for (const [id, spell] of this.baseSpells.entries()) {
      merged.set(id, spell);
    }
    const nextCustomIds = new Set();
    if (customMap && typeof customMap === "object") {
      for (const [rawId, rawSpell] of Object.entries(customMap)) {
        if (!rawSpell || typeof rawSpell !== "object") continue;
        try {
          const normalized = normalizeSpell(rawSpell);
          const validation = validateSpell(normalized);
          if (validation && validation.valid === false) {
            console.warn(`[${MODULE_ID}] Skipping invalid custom spell "${rawId}":`, validation.errors ?? validation);
            continue;
          }
          merged.set(normalized.id, normalized);
          nextCustomIds.add(normalized.id);
        } catch (err) {
          console.warn(`[${MODULE_ID}] Error normalizing custom spell "${rawId}":`, err);
        }
      }
    }
    this.spells = merged;
    this.customSpellIds = nextCustomIds;
    return this.listSpells();
  }

  /**
   * Returns true if the spell id ships with the built-in module JSON library.
   */
  isBuiltIn(spellId) {
    if (!spellId) return false;
    return this.baseSpells.has(String(spellId).trim());
  }

  /**
   * Returns true if the spell id has a saved custom/edited entry in world customSpells.
   */
  hasCustomVersion(spellId) {
    if (!spellId) return false;
    return this.customSpellIds.has(String(spellId).trim());
  }

  /**
   * Attempts optional dynamic import of scripts/hooks/<spellId>.js.
   */
  async _loadCustomHook(spellId, customHookFlag) {
    const targetName = typeof customHookFlag === "string" && customHookFlag.trim()
      ? customHookFlag.trim().replace(/\.js$/i, "")
      : spellId;

    if (!/^[a-z0-9_-]+$/i.test(targetName)) {
      console.warn(`[${MODULE_ID}] Ignoring invalid custom hook name "${targetName}" for spell "${spellId}".`);
      return null;
    }

    try {
      const mod = await import(`../hooks/${targetName}.js`);
      return mod?.default ?? mod ?? null;
    } catch (err) {
      console.warn(`[${MODULE_ID}] Optional custom hook "../hooks/${targetName}.js" could not be loaded for "${spellId}":`, err?.message ?? err);
      return null;
    }
  }

  /**
   * Returns all loaded spell definitions as an array.
   */
  listSpells() {
    return Array.from(this.spells.values());
  }

  /**
   * Retrieves a spell definition by id (exact, then case-insensitive fallback).
   */
  getSpell(id) {
    if (!id) return null;
    const key = String(id).trim();
    if (this.spells.has(key)) {
      return this.spells.get(key);
    }
    const lower = key.toLowerCase();
    for (const [spellId, spell] of this.spells.entries()) {
      if (spellId.toLowerCase() === lower) {
        return spell;
      }
    }
    return null;
  }

  /**
   * Returns the optional custom hook module loaded for a spell, if any.
   */
  getCustomHook(spellId) {
    if (!spellId) return null;
    return this.customHooks.get(String(spellId).trim()) ?? null;
  }

  /**
   * Matches a D&D 5e Item document to a loaded spell definition.
   * Priority:
   *   1. item.flags[MODULE_ID].spellId
   *   2. Exact case-insensitive match on spell name, id, or alias
   *   3. Longest substring match on spell name or alias
   */
  matchItem(item) {
    if (!item) return null;

    const moduleFlags = item.flags?.[MODULE_ID] ?? {};
    if (moduleFlags.isDamageTransfer) return null;

    const explicitId = typeof item.getFlag === "function"
      ? item.getFlag(MODULE_ID, "spellId")
      : moduleFlags.spellId;

    if (explicitId) {
      const found = this.getSpell(explicitId);
      if (found) return found;
    }

    const rawName = String(item.name ?? "").trim().toLowerCase();
    if (!rawName) return null;

    const allSpells = this.listSpells();

    // Pass 1: exact match on name, id, or alias
    for (const spell of allSpells) {
      const candidates = [
        spell.name,
        spell.id,
        ...(Array.isArray(spell.aliases) ? spell.aliases : [])
      ];
      for (const candidate of candidates) {
        const normalized = String(candidate ?? "").trim().toLowerCase();
        if (normalized && normalized === rawName) {
          return spell;
        }
      }
    }

    // Pass 2: longest substring match on name or alias
    let bestSpell = null;
    let bestLength = 0;

    for (const spell of allSpells) {
      const candidates = [
        spell.name,
        ...(Array.isArray(spell.aliases) ? spell.aliases : [])
      ];
      for (const candidate of candidates) {
        const normalized = String(candidate ?? "").trim().toLowerCase();
        if (normalized && normalized.length > bestLength && rawName.includes(normalized)) {
          bestSpell = spell;
          bestLength = normalized.length;
        }
      }
    }

    return bestSpell;
  }
}
