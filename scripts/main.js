/**
 * Spell Forge — Animated Spell Library for Foundry VTT (v11/v12, D&D 5e).
 * Entry point ES module: initializes settings, SpellRegistry, CanvasOverlay,
 * native hooks, Scene Control button, and the public Macro API on
 * game.modules.get("life-tether-spell").api and globalThis.SpellForge.
 */

import { MODULE_ID } from "./shared/spell-schema.js";
import { SpellRegistry } from "./foundry/spell-registry.js";
import { CanvasOverlay } from "./foundry/canvas-overlay.js";
import { registerFoundryHooks } from "./foundry/hooks.js";
import {
  registerSettings,
  isTextEffectivelyEnabled,
  getCustomSpells,
  saveCustomSpell,
  deleteCustomSpell
} from "./foundry/settings.js";
import { openSpellForgeUI } from "./foundry/foundry-ui.js";

const registry = new SpellRegistry({ basePath: `modules/${MODULE_ID}` });
const overlay = new CanvasOverlay({
  registry,
  assetBasePath: `modules/${MODULE_ID}/assets/textures`
});
const apiHelpers = {};
let publicApi = null;

function createPublicApi() {
  return {
    moduleId: MODULE_ID,

    /**
     * Casts a registered spell by id using the full native workflow
     * (Range/AoE targeting, cast dialog, dice roll, ActiveEffects, visuals, chat cards).
     */
    async cast(spellId, opts = {}) {
      const spell = registry.getSpell(spellId);
      if (!spell) {
        console.warn(`[${MODULE_ID}] SpellForge.cast: unknown spell "${spellId}".`);
        globalThis.ui?.notifications?.warn?.(`Spell Forge: Unknown spell "${spellId}".`);
        return null;
      }
      if (typeof apiHelpers.executeSpellCast !== "function") {
        console.warn(`[${MODULE_ID}] SpellForge.cast called before hooks initialized.`);
        return null;
      }
      return apiHelpers.executeSpellCast(spell, opts);
    },

    /**
     * Plays a single spell event animation (and optional chat card) directly.
     */
    async playEvent(spellId, eventName, opts = {}) {
      const spell = registry.getSpell(spellId);
      if (!spell) {
        console.warn(`[${MODULE_ID}] SpellForge.playEvent: unknown spell "${spellId}".`);
        return;
      }
      if (typeof apiHelpers.playSpellEvent === "function") {
        return apiHelpers.playSpellEvent(spell, eventName, {
          chat: Boolean(opts.chat),
          ...opts
        });
      }
      overlay.playEvent(spell, eventName, opts, { broadcast: opts.broadcast !== false });
    },

    /**
     * Opens the in-Foundry Spell Forge Manager window.
     */
    openUI(opts = {}) {
      return openSpellForgeUI({ registry, overlay, api: publicApi, ...opts });
    },

    /**
     * Opens the in-Foundry Spell Creator directly (optionally loading a spellId).
     */
    openCreator(spellId = null) {
      return openSpellForgeUI({ registry, overlay, api: publicApi, initialTab: "creator", spellId });
    },

    /**
     * Saves a custom or edited spell to world storage and refreshes the live registry.
     */
    async saveCustomSpell(spell) {
      const saved = await saveCustomSpell(spell);
      registry.syncCustomSpells(getCustomSpells());
      return saved;
    },

    /**
     * Deletes a custom spell (or reverts a built-in spell to its default JSON) and refreshes the registry.
     */
    async deleteCustomSpell(spellId) {
      const next = await deleteCustomSpell(spellId);
      registry.syncCustomSpells(getCustomSpells());
      return next;
    },

    /**
     * Stops active/persistent animations matching tag across all connected clients.
     */
    stop(tag) {
      overlay.stopTag(tag, { broadcast: true });
    },

    /**
     * Clears all running animations across all connected clients.
     */
    clearAll() {
      overlay.clearAll({ broadcast: true });
    },

    /**
     * Returns all loaded spell definitions.
     */
    listSpells() {
      return registry.listSpells();
    },

    /**
     * Returns a single loaded spell definition by id.
     */
    getSpell(id) {
      return registry.getSpell(id);
    },

    /**
     * Reloads spells/index.json and all spell definitions without restarting Foundry.
     */
    async reloadSpells() {
      const spells = await registry.loadAll();
      overlay.restoreFromScene();
      return spells;
    },

    /**
     * Runs a runtime diagnostics check for manifest/socket, spell library, canvas overlay,
     * worldTransform, settings registration, and D&D 5e system detection.
     */
    runDiagnostics() {
      const checks = [];
      const mod = globalThis.game?.modules?.get?.(MODULE_ID);
      checks.push({
        name: "Module & Socket",
        status: mod?.active && mod?.socket !== false ? "pass" : (mod ? "warn" : "fail"),
        detail: mod ? `active=${Boolean(mod.active)}, socket=${Boolean(mod.socket)}` : `Module "${MODULE_ID}" not found`
      });

      const spellCount = registry.listSpells().length;
      checks.push({
        name: "Spell Library",
        status: spellCount >= 16 ? "pass" : (spellCount > 0 ? "warn" : "fail"),
        detail: `${spellCount} spell(s) loaded`
      });

      checks.push({
        name: "Canvas Overlay",
        status: overlay.attached ? "pass" : "warn",
        detail: overlay.attached ? "Attached to DOM with render loop active" : "Overlay not attached yet"
      });

      const hasWt = Boolean(globalThis.canvas?.stage?.worldTransform);
      checks.push({
        name: "World Transform",
        status: hasWt ? "pass" : "warn",
        detail: hasWt ? "canvas.stage.worldTransform available" : "No active canvas stage transform"
      });

      const hasSettings = Boolean(globalThis.game?.settings?.get);
      checks.push({
        name: "Settings API",
        status: hasSettings ? "pass" : "fail",
        detail: hasSettings ? "World and client settings API ready" : "game.settings unavailable"
      });

      const systemId = globalThis.game?.system?.id || "";
      const systemVer = globalThis.game?.system?.version || "";
      checks.push({
        name: "System Detection",
        status: systemId === "dnd5e" ? "pass" : "warn",
        detail: systemId ? `${systemId} ${systemVer}`.trim() : "System metadata unavailable"
      });

      const failCount = checks.filter((c) => c.status === "fail").length;
      const warnCount = checks.filter((c) => c.status === "warn").length;
      const ok = failCount === 0;
      const summary = failCount > 0
        ? `Diagnostics found ${failCount} failure(s), ${warnCount} warning(s).`
        : (warnCount > 0
          ? `Diagnostics passed with ${warnCount} warning(s).`
          : "All diagnostics checks passed.");

      return { ok, summary, checks };
    }
  };
}

Hooks.once("init", () => {
  console.log(`[${MODULE_ID}] Initializing Spell Forge (zero-dependency animated spell library)...`);
  registerSettings({
    onChange: () => {
      registry.syncCustomSpells(getCustomSpells());
      overlay.syncTextSetting(isTextEffectivelyEnabled());
    },
    onOpenManager: () => {
      openSpellForgeUI({ registry, overlay, api: publicApi });
    }
  });
  registerFoundryHooks({ registry, overlay, apiHelpers });
});

Hooks.once("ready", async () => {
  await registry.loadAll();
  overlay.attach();
  overlay.syncTextSetting(isTextEffectivelyEnabled());

  publicApi = createPublicApi();
  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = publicApi;
  }
  globalThis.SpellForge = publicApi;

  if (canvas?.ready) {
    overlay.restoreFromScene();
  }

  console.log(`[${MODULE_ID}] Spell Forge ready (${registry.listSpells().length} spell(s) loaded).`);
});

Hooks.on("canvasReady", () => {
  overlay.attach();
  overlay.syncTextSetting(isTextEffectivelyEnabled());
  overlay.restoreFromScene();
});

Hooks.on("getSceneControlButtons", (controls) => {
  const openHandler = () => {
    openSpellForgeUI({ registry, overlay, api: publicApi });
  };
  const tool = {
    name: "spell-forge-manager",
    title: "Spell Forge Manager",
    icon: "fa-solid fa-hat-wizard",
    button: true,
    visible: true,
    onChange: openHandler,
    onClick: openHandler
  };

  if (Array.isArray(controls)) {
    const tokenControls = controls.find((c) => c?.name === "token");
    if (tokenControls && Array.isArray(tokenControls.tools)) {
      if (!tokenControls.tools.some((t) => t?.name === tool.name)) {
        tokenControls.tools.push(tool);
      }
    }
  } else if (controls && typeof controls === "object") {
    const tokenGroup = controls.tokens ?? controls.token;
    if (tokenGroup?.tools && typeof tokenGroup.tools === "object") {
      tokenGroup.tools[tool.name] = {
        ...tool,
        order: Object.keys(tokenGroup.tools).length
      };
    }
  }
});
