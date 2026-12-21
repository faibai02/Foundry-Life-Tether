// Local Spell Forge Studio — Main Application Controller

import {
  MODULE_ID,
  createDefaultSpell,
  createDefaultVisualLayer,
  createDefaultTextLayer,
  createDefaultChatConfig,
  normalizeSpell,
  validateSpell,
  calculateMaxTargets,
  calculateTransferDamage,
  isMultiHitSpell,
  calculateHitCount
} from "/scripts/shared/spell-schema.js";

import {
  computeUpcastFormula,
  rollDiceFormula,
  computeFriendlyFireLimit,
  computeTargetDamage,
  pickRandomPhrase,
  expandHitAllocations,
  rollMultiHitDamage,
  rollAttackRoll,
  doubleDiceFormulaForCrit
} from "/scripts/shared/targeting-math.js";

import { createLibraryPanel } from "./ui/library-panel.js";
import { createBattlemapSandbox } from "./ui/battlemap-sandbox.js";
import { createChatSimulator } from "./ui/chat-simulator.js";
import { createPushModal } from "./ui/push-modal.js";
import { renderVisualsEditor } from "./ui/visuals-editor.js";
import { renderTextEditor } from "./ui/text-editor.js";
import { renderChatEditor } from "./ui/chat-editor.js";
import { renderMechanicsEditor } from "./ui/mechanics-editor.js";

const MAX_UNDO = 50;

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "") || `spell-${Date.now().toString(36)}`;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function buildPresetSpell(id, name, template) {
  const sp = createDefaultSpell(id, name);
  if (template === "tether") {
    sp.school = "Necromancy";
    sp.level = 3;
    sp.mechanics = {
      ...sp.mechanics,
      preset: "tether",
      baseLevel: 3,
      upcastBaseTargets: 1,
      upcastStepLevels: 2,
      upcastExtraTargets: 1,
      durationSeconds: 60,
      durationRounds: 10,
      concentration: true,
      trackLineOfSight: true,
      damageTransfer: { enabled: true, percent: 50, damageType: "necrotic", requireDmApproval: true },
      defaultDamage: 16,
      damageType: "necrotic"
    };
    const beam = createDefaultVisualLayer("beam");
    beam.name = "Necrotic Tether";
    beam.persist = true;
    beam.color = "#10b981";
    beam.secondaryColor = "#6ee7b7";
    const txt = createDefaultTextLayer();
    txt.text = name.toUpperCase();
    txt.color = "#6ee7b7";
    sp.events.onCast.visuals = [beam];
    sp.events.onCast.texts = [txt];
    sp.events.onCast.chat = {
      ...createDefaultChatConfig(name),
      accentColor: "#10b981",
      textEffect: "glow-pulse",
      body: ["**{{caster}}** binds **{{target}}** with **{{spell}}** (Level {{level}})."]
    };
  } else if (template === "projectile") {
    sp.school = "Evocation";
    sp.level = 3;
    sp.mechanics = { ...sp.mechanics, preset: "projectile", baseLevel: 3, defaultDamage: 28, damageType: "fire" };
    const proj = createDefaultVisualLayer("projectile");
    proj.name = "Fire Bolt";
    proj.color = "#f97316";
    proj.secondaryColor = "#fde047";
    const burst = createDefaultVisualLayer("burst");
    burst.name = "Impact Burst";
    burst.anchor = "target";
    burst.delay = 450;
    burst.color = "#ef4444";
    burst.secondaryColor = "#facc15";
    sp.events.onCast.visuals = [proj, burst];
    sp.events.onCast.chat = {
      ...createDefaultChatConfig(name),
      accentColor: "#f97316",
      textEffect: "shimmer",
      body: ["**{{caster}}** hurls **{{spell}}** at **{{target}}**."],
      buttons: [{ id: "btn_dmg", label: "Apply {{damage}} Damage", action: "applyDamage", style: "danger", gmOnly: true }]
    };
  } else if (template === "burst") {
    sp.school = "Evocation";
    sp.level = 2;
    sp.mechanics = { ...sp.mechanics, preset: "burst", baseLevel: 2, defaultDamage: 18, damageType: "radiant" };
    const burst = createDefaultVisualLayer("burst");
    burst.name = "Shockwave";
    burst.anchor = "target";
    burst.color = "#f59e0b";
    burst.secondaryColor = "#fef08a";
    sp.events.onCast.visuals = [burst];
    sp.events.onCast.chat = {
      ...createDefaultChatConfig(name),
      accentColor: "#f59e0b",
      body: ["**{{spell}}** erupts at **{{target}}**!"]
    };
  } else if (template === "aura") {
    sp.school = "Abjuration";
    sp.level = 1;
    sp.mechanics = { ...sp.mechanics, preset: "aura", baseLevel: 1, durationSeconds: 60, durationRounds: 10 };
    const aura = createDefaultVisualLayer("aura");
    aura.name = "Protective Ward";
    aura.anchor = "caster";
    aura.persist = true;
    aura.color = "#22d3ee";
    aura.secondaryColor = "#818cf8";
    const txt = createDefaultTextLayer();
    txt.text = "WARD ACTIVE";
    txt.color = "#7dd3fc";
    sp.events.onCast.visuals = [aura];
    sp.events.onCast.texts = [txt];
    sp.events.onCast.chat = {
      ...createDefaultChatConfig(name),
      accentColor: "#22d3ee",
      textEffect: "fade-slide",
      body: ["**{{caster}}** raises **{{spell}}**."],
      buttons: [{ id: "btn_end", label: "End Ward", action: "breakEffect", style: "neutral", gmOnly: false }]
    };
  }
  return normalizeSpell(sp);
}

// Toast Notifications
const toastRoot = document.getElementById("toast-root");
function showToast(message, tone = "info", durationMs = 2800) {
  if (!toastRoot) return;
  const el = document.createElement("div");
  el.className = `toast ${tone}`;
  el.innerHTML = `<span class="toast-dot"></span><span></span>`;
  el.lastElementChild.textContent = String(message || "");
  toastRoot.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 180ms ease";
    setTimeout(() => el.remove(), 200);
  }, durationMs);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || `HTTP ${res.status}` };
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

// App State
const state = {
  spells: [],
  selectedSpellId: null,
  selectedEventName: "onCast",
  selectedVisualIndex: 0,
  selectedTextIndex: 0,
  activeTab: "visuals",
  textures: [],
  config: { localFoundryPath: "", moduleId: MODULE_ID },
  dirtyIds: new Set(),
  newSpellIds: new Set(),
  undoStack: [],
  redoStack: [],
  isGM: true,
  losTintActive: false
};

let pendingUndoSnapshot = null;
let undoDebounceTimer = null;

function getActiveSpell() {
  return state.spells.find((s) => s.id === state.selectedSpellId) || null;
}

// Top Bar refs
const badgeEl = document.getElementById("active-spell-badge");
const unsavedDotEl = document.getElementById("unsaved-dot");
const metaEl = document.getElementById("active-spell-meta");
const btnUndo = document.getElementById("btn-undo");
const btnRedo = document.getElementById("btn-redo");
const btnSave = document.getElementById("btn-save");
const btnPush = document.getElementById("btn-push");
const inspectorBody = document.getElementById("inspector-body");
const dialogRoot = document.getElementById("dialog-root");

function updateTopBar() {
  const sp = getActiveSpell();
  if (!sp) {
    badgeEl.textContent = "No spell selected";
    metaEl.textContent = "";
    unsavedDotEl.classList.add("hidden");
    btnSave.disabled = true;
  } else {
    badgeEl.textContent = sp.name || sp.id;
    const isDirty = state.dirtyIds.has(sp.id);
    unsavedDotEl.classList.toggle("hidden", !isDirty);
    metaEl.textContent = `${sp.id} | ${(sp.level ?? sp.mechanics?.baseLevel ?? 1) === 0 ? "Cantrip" : `L${sp.level ?? sp.mechanics?.baseLevel ?? 1}`} ${sp.school || ""}`;
    btnSave.disabled = false;
  }
  btnUndo.disabled = state.undoStack.length === 0;
  btnRedo.disabled = state.redoStack.length === 0;
}

function resetUndoForSpell() {
  state.undoStack = [];
  state.redoStack = [];
  pendingUndoSnapshot = null;
  if (undoDebounceTimer) {
    clearTimeout(undoDebounceTimer);
    undoDebounceTimer = null;
  }
}

function captureUndoBaseline() {
  const sp = getActiveSpell();
  if (!sp) return;
  if (!pendingUndoSnapshot) {
    pendingUndoSnapshot = deepClone(sp);
  }
  if (undoDebounceTimer) clearTimeout(undoDebounceTimer);
  undoDebounceTimer = setTimeout(() => {
    flushUndoSnapshot();
  }, 350);
}

function flushUndoSnapshot() {
  if (undoDebounceTimer) {
    clearTimeout(undoDebounceTimer);
    undoDebounceTimer = null;
  }
  if (!pendingUndoSnapshot) return;
  const sp = getActiveSpell();
  if (!sp) {
    pendingUndoSnapshot = null;
    return;
  }
  const prevStr = JSON.stringify(pendingUndoSnapshot);
  const curStr = JSON.stringify(sp);
  if (prevStr !== curStr) {
    state.undoStack.push(pendingUndoSnapshot);
    if (state.undoStack.length > MAX_UNDO) state.undoStack.shift();
    state.redoStack = [];
  }
  pendingUndoSnapshot = null;
  updateTopBar();
}

function undo() {
  flushUndoSnapshot();
  const sp = getActiveSpell();
  if (!sp || !state.undoStack.length) return;
  const prev = state.undoStack.pop();
  state.redoStack.push(deepClone(sp));
  const idx = state.spells.findIndex((s) => s.id === sp.id);
  if (idx >= 0) {
    state.spells[idx] = prev;
    state.dirtyIds.add(prev.id);
    sandbox.previewCurrentEvent(prev, state.selectedEventName);
    refreshAll();
  }
}

function redo() {
  flushUndoSnapshot();
  const sp = getActiveSpell();
  if (!sp || !state.redoStack.length) return;
  const next = state.redoStack.pop();
  state.undoStack.push(deepClone(sp));
  const idx = state.spells.findIndex((s) => s.id === sp.id);
  if (idx >= 0) {
    state.spells[idx] = next;
    state.dirtyIds.add(next.id);
    sandbox.previewCurrentEvent(next, state.selectedEventName);
    refreshAll();
  }
}

function buildContextVars(sp, extra = {}) {
  const sb = sandbox.getState();
  const caster = extra.caster || sb.caster;
  const target = extra.target || sb.primaryTarget;
  const targetList = extra.targets || (sb.targets?.length ? sb.targets : [target]);
  const castLevel = extra.castLevel ?? sb.castLevel;
  const incomingDamage = extra.incomingDamage ?? sb.damageAmount;
  const maxTargets = sp?.mechanics ? calculateMaxTargets(sp.mechanics, castLevel) : 1;
  const transfer = sp?.mechanics ? calculateTransferDamage(sp.mechanics, incomingDamage) : Math.round(incomingDamage * 0.5);
  const duration = sp?.mechanics?.durationRounds
    ? `${sp.mechanics.durationRounds} rounds`
    : sp?.mechanics?.durationSeconds
      ? `${sp.mechanics.durationSeconds}s`
      : "instant";
  const distPx = caster && target ? Math.hypot((target.x || 0) - (caster.x || 0), (target.y || 0) - (caster.y || 0)) : 0;
  const distance = `${Math.max(5, Math.round(distPx / 10) * 5)} ft`;

  return {
    caster: caster?.name || "Wizard",
    target: target?.name || "Goblin",
    targets: targetList.map((t) => t?.name || "Target").join(", "),
    spell: sp?.name || "Spell",
    level: castLevel,
    maxTargets,
    damage: extra.damage ?? sp?.mechanics?.defaultDamage ?? transfer,
    incomingDamage,
    transferDamage: transfer,
    damageType: extra.damageType || sp?.mechanics?.damageTransfer?.damageType || sp?.mechanics?.damageType || "necrotic",
    percent: sp?.mechanics?.damageTransfer?.percent ?? 50,
    duration,
    distance
  };
}

function renderInspector() {
  const sp = getActiveSpell();
  const isNewSpell = sp ? state.newSpellIds.has(sp.id) : false;

  document.querySelectorAll(".inspector-tab").forEach((tab) => {
    const active = tab.dataset.tab === state.activeTab;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });

  const sharedCallbacks = {
    onSelectEvent: (evName) => {
      state.selectedEventName = evName;
      state.selectedVisualIndex = 0;
      state.selectedTextIndex = 0;
      state.losTintActive = false;
      sandbox.setEvent(evName);
      sandbox.previewCurrentEvent(getActiveSpell(), evName);
      renderInspector();
    },
    onSelectVisualIndex: (idx) => {
      state.selectedVisualIndex = idx;
      renderInspector();
    },
    onSelectTextIndex: (idx) => {
      state.selectedTextIndex = idx;
      renderInspector();
    },
    onSpellChange: (opts = {}) => {
      const cur = getActiveSpell();
      if (!cur) return;
      captureUndoBaseline();
      state.dirtyIds.add(cur.id);
      if (opts.preview) {
        sandbox.previewCurrentEvent(cur, state.selectedEventName);
      }
      if (opts.rerender) {
        renderInspector();
      }
      updateTopBar();
      if (opts.headerRefresh || opts.rerender) {
        library.update({
          spells: state.spells,
          selectedSpellId: state.selectedSpellId,
          dirtyIds: state.dirtyIds,
          textures: state.textures
        });
      }
    },
    onTestText: () => {
      const cur = getActiveSpell();
      if (!cur) return;
      const ev = cur.events?.[state.selectedEventName];
      const txt = ev?.texts?.[state.selectedTextIndex];
      if (!txt) return;
      const tempSpell = deepClone(cur);
      tempSpell.events[state.selectedEventName] = { visuals: [], texts: [txt], chat: { enabled: false } };
      const sb = sandbox.getState();
      sandbox.playEvent(tempSpell, state.selectedEventName, {
        casterId: sb.caster.id,
        targetId: sb.primaryTarget.id,
        tag: `texttest:${Date.now()}`,
        castLevel: sb.castLevel,
        damage: sb.damageAmount,
        forceText: true
      });
      sandbox.setHud(`Previewing text: "${txt.text || ""}"`, "ok");
    },
    onToggleLosTintTest: (color) => {
      state.losTintActive = !state.losTintActive;
      sandbox.applyLosTintToAll(state.losTintActive, color || "#ff6b2b");
      sandbox.setHud(
        state.losTintActive ? `Previewing LoS blocked tint (${color || "#ff6b2b"})` : "Cleared LoS blocked tint preview",
        state.losTintActive ? "warn" : "ok"
      );
      renderInspector();
    },
    onUpdateLosTintColor: (color) => {
      if (state.losTintActive) {
        sandbox.applyLosTintToAll(true, color || "#ff6b2b");
      }
    },
    onRenameNewSpellId: (newId) => {
      const cur = getActiveSpell();
      if (!cur || !state.newSpellIds.has(cur.id)) return;
      const oldId = cur.id;
      cur.id = newId || oldId;
      state.newSpellIds.delete(oldId);
      state.newSpellIds.add(cur.id);
      state.dirtyIds.delete(oldId);
      state.dirtyIds.add(cur.id);
      state.selectedSpellId = cur.id;
      updateTopBar();
      library.update({
        spells: state.spells,
        selectedSpellId: state.selectedSpellId,
        dirtyIds: state.dirtyIds,
        textures: state.textures
      });
    }
  };

  if (state.activeTab === "visuals") {
    renderVisualsEditor(inspectorBody, {
      spell: sp,
      eventName: state.selectedEventName,
      selectedVisualIndex: state.selectedVisualIndex,
      textures: state.textures,
      losTintActive: state.losTintActive
    }, sharedCallbacks);
  } else if (state.activeTab === "text") {
    renderTextEditor(inspectorBody, {
      spell: sp,
      eventName: state.selectedEventName,
      selectedTextIndex: state.selectedTextIndex,
      textEnabled: sandbox.isTextEnabled()
    }, sharedCallbacks);
  } else if (state.activeTab === "chat") {
    renderChatEditor(inspectorBody, {
      spell: sp,
      eventName: state.selectedEventName,
      textures: state.textures,
      previewVars: buildContextVars(sp),
      isGM: state.isGM
    }, sharedCallbacks);
  } else {
    renderMechanicsEditor(inspectorBody, {
      spell: sp,
      isNewSpell
    }, sharedCallbacks);
  }
}

function refreshAll() {
  updateTopBar();
  library.update({
    spells: state.spells,
    selectedSpellId: state.selectedSpellId,
    dirtyIds: state.dirtyIds,
    textures: state.textures
  });
  renderInspector();
}

function selectSpell(spellId, { preview = true } = {}) {
  flushUndoSnapshot();
  state.selectedSpellId = spellId;
  state.selectedEventName = "onCast";
  state.selectedVisualIndex = 0;
  state.selectedTextIndex = 0;
  state.losTintActive = false;
  sandbox.applyLosTintToAll(false);
  resetUndoForSpell();
  const sp = getActiveSpell();
  sandbox.setSpell(sp, "onCast");
  if (preview && sp) {
    sandbox.previewCurrentEvent(sp, "onCast");
  }
  refreshAll();
}

// Create UI components
const library = createLibraryPanel(document.getElementById("library-panel"), {
  onSelectSpell: (id) => selectSpell(id),
  onOpenNewSpell: () => openNewSpellDialog(),
  onDuplicateSpell: () => duplicateActiveSpell(),
  onDeleteSpell: () => deleteActiveSpell(),
  onImportSpell: (raw) => importSpellJson(raw),
  onUploadTexture: async ({ name, dataBase64 }) => {
    const res = await apiFetch("/api/textures", {
      method: "POST",
      body: JSON.stringify({ name, dataBase64 })
    });
    await loadTextures();
    showToast(`Uploaded texture ${res.texture?.name || name}`, "success");
  },
  onDeleteTexture: async (name) => {
    if (!confirm(`Delete texture "${name}" from assets/textures/?`)) return;
    try {
      await apiFetch(`/api/textures/${encodeURIComponent(name)}`, { method: "DELETE" });
      await loadTextures();
      showToast(`Deleted texture ${name}`, "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  },
  onApplyTexture: (texName) => applyTextureToActive(texName),
  onError: (msg) => showToast(msg, "error")
});

const chatSim = createChatSimulator(document.getElementById("chat-dock"), {
  onRoleChange: (isGM) => {
    state.isGM = isGM;
    if (state.activeTab === "chat") renderInspector();
  },
  onChatAction: (payload) => handleChatAction(payload),
  onResolutionAction: (payload) => handleResolutionAction(payload)
});

const sandbox = createBattlemapSandbox(document.getElementById("battlemap-stage"), {
  onSelectEvent: (evName) => {
    state.selectedEventName = evName;
    state.selectedVisualIndex = 0;
    state.selectedTextIndex = 0;
    renderInspector();
  },
  onTextEnabledChange: () => {
    if (state.activeTab === "text") renderInspector();
  },
  onAoePlaced: ({ spell, origin, enemies, allies, sizePx, castLevel }) => {
    openCastRollModal({
      spell,
      origin,
      enemies,
      allies,
      sizePx,
      castLevel
    });
  },
  onCastSpell: ({ caster, targets, castLevel, targetCount, damage }) => {
    const sp = getActiveSpell();
    if (!sp) return;
    const isCantripSpell = Number(sp.level ?? sp.mechanics?.baseLevel ?? 1) === 0;
    const effLevel = isCantripSpell ? 0 : castLevel;
    const maxTargets = calculateMaxTargets(sp.mechanics || {}, effLevel);
    const isSelfSpell = sp.mechanics?.targetFilter === "self";

    // Interactive Range Ring + Cursor AoE placement for AoE-enabled spells
    if (sp.mechanics?.aoe?.enabled) {
      sandbox.startAoeTargeting(sp, effLevel);
      return;
    }

    // Explicit on-canvas numbered multi-target picking for multi-target spells or empty selection
    if (!isSelfSpell && (isMultiHitSpell(sp) || maxTargets > 1 || targetCount === 0 || targets.length === 0)) {
      sandbox.startMultiTargetPicking(sp, {
        castLevel: effLevel,
        maxTargets: Math.max(1, maxTargets),
        targetFilter: sp.mechanics?.targetFilter || "any",
        allowDuplicates: isMultiHitSpell(sp) && sp.mechanics?.multiHit?.allowDuplicateTargets !== false,
        unitLabel: sp.mechanics?.multiHit?.unitLabel || "target",
        onConfirm: ({ targets: picked, allocations }) => {
          if (sp.mechanics?.dice?.enabled || isMultiHitSpell(sp)) {
            const pickedEnemies = picked.filter((t) => !(t.isAlly || t.role === "ally"));
            const pickedAllies = picked.filter((t) => t.isAlly || t.role === "ally");
            openCastRollModal({
              spell: sp,
              origin: null,
              enemies: pickedEnemies,
              allies: pickedAllies,
              allocations: allocations || null,
              sizePx: 0,
              castLevel: effLevel
            });
          } else {
            sandbox.clearEffects(sp.id);
            sandbox.applyStatusForCast(sp, picked);
            for (const t of picked) {
              sandbox.playEvent(sp, "onCast", {
                casterId: caster.id,
                targetId: t.id,
                tag: `spell:${sp.id}:${t.id}`,
                castLevel: effLevel,
                damage
              });
              const vars = buildContextVars(sp, { caster, target: t, castLevel: effLevel, damage });
              chatSim.addCard({
                sender: caster.name,
                eventName: "onCast",
                chatConfig: sp.events?.onCast?.chat,
                vars,
                meta: {
                  spellId: sp.id,
                  casterId: caster.id,
                  targetId: t.id,
                  damage: sp.mechanics?.defaultDamage ?? damage,
                  damageType: sp.mechanics?.damageType || "necrotic"
                }
              });
            }
            sandbox.setHud(`Cast ${sp.name} (${isCantripSpell ? "Cantrip" : `L${effLevel}`}) on ${picked.map((t) => t.name).join(", ")}`, "ok");
          }
        }
      });
      return;
    }

    // Direct Cast & Roll modal for single-target dice spells
    if (sp.mechanics?.dice?.enabled) {
      const effective = targets.length ? targets : [sandbox.getState().primaryTarget];
      openCastRollModal({
        spell: sp,
        origin: { x: effective[0].x, y: effective[0].y },
        enemies: effective,
        allies: [],
        sizePx: 0,
        castLevel: effLevel
      });
      return;
    }

    if (targetCount === 0 || targets.length === 0) {
      const vars = buildContextVars(sp, { caster, castLevel, damage });
      sandbox.playEvent(sp, "onNoTargets", { casterId: caster.id, targetId: caster.id, castLevel, damage });
      chatSim.addCard({
        sender: caster.name,
        eventName: "onNoTargets",
        chatConfig: sp.events?.onNoTargets?.chat,
        vars,
        meta: { spellId: sp.id, casterId: caster.id, targetId: "", damage }
      });
      sandbox.setHud("No targets selected — fired onNoTargets", "warn");
      return;
    }

    const effective = targets.slice(0, maxTargets);
    if (targets.length > maxTargets) {
      const vars = buildContextVars(sp, { caster, target: targets[0], castLevel, damage });
      sandbox.playEvent(sp, "onTargetLimit", { casterId: caster.id, targetId: targets[0].id, castLevel, damage });
      chatSim.addCard({
        sender: caster.name,
        eventName: "onTargetLimit",
        chatConfig: sp.events?.onTargetLimit?.chat,
        vars,
        meta: { spellId: sp.id, casterId: caster.id, targetId: targets[0].id, damage }
      });
      chatSim.addSystem(`Target limit at level ${castLevel} is ${maxTargets}. Extra targets ignored.`, "warn");
    }

    sandbox.clearEffects(sp.id);
    sandbox.applyStatusForCast(sp, effective);
    for (const t of effective) {
      sandbox.playEvent(sp, "onCast", {
        casterId: caster.id,
        targetId: t.id,
        tag: `spell:${sp.id}:${t.id}`,
        castLevel,
        damage
      });
      const vars = buildContextVars(sp, { caster, target: t, castLevel, damage });
      chatSim.addCard({
        sender: caster.name,
        eventName: "onCast",
        chatConfig: sp.events?.onCast?.chat,
        vars,
        meta: {
          spellId: sp.id,
          casterId: caster.id,
          targetId: t.id,
          damage: sp.mechanics?.defaultDamage ?? damage,
          damageType: sp.mechanics?.damageType || "necrotic"
        }
      });
    }
    sandbox.setHud(`Cast ${sp.name} (L${castLevel}) on ${effective.length} target(s)`, "ok");
  },
  onSimulateDamage: ({ caster, target, targets, incomingDamage, castLevel }) => {
    const sp = getActiveSpell();
    if (!sp) return;
    const transferDmg = sp.mechanics?.damageTransfer?.enabled
      ? calculateTransferDamage(sp.mechanics, incomingDamage)
      : incomingDamage;
    const dmgType = sp.mechanics?.damageTransfer?.damageType || sp.mechanics?.damageType || "necrotic";
    const list = targets.length ? targets : [target];
    for (const t of list) {
      sandbox.playEvent(sp, "onDamage", {
        casterId: caster.id,
        targetId: t.id,
        tag: `dmg:${sp.id}:${t.id}`,
        castLevel,
        damage: transferDmg
      });
      const vars = buildContextVars(sp, {
        caster,
        target: t,
        castLevel,
        incomingDamage,
        damage: transferDmg,
        damageType: dmgType
      });
      chatSim.addCard({
        sender: caster.name,
        eventName: "onDamage",
        chatConfig: sp.events?.onDamage?.chat,
        vars,
        meta: {
          spellId: sp.id,
          casterId: caster.id,
          targetId: t.id,
          damage: transferDmg,
          damageType: dmgType
        }
      });
    }
    sandbox.setHud(`${caster.name} took ${incomingDamage} dmg (transfer: ${transferDmg} ${dmgType})`, "bad");
  },
  onTriggerEvent: ({ eventName, caster, targets, castLevel, damage }) => {
    const sp = getActiveSpell();
    if (!sp) return;
    const list = targets.length ? targets : [sandbox.getState().primaryTarget];
    for (const t of list) {
      sandbox.playEvent(sp, eventName, {
        casterId: caster.id,
        targetId: t.id,
        tag: `${sp.id}:${eventName}:${t.id}`,
        castLevel,
        damage
      });
      const vars = buildContextVars(sp, { caster, target: t, castLevel, damage });
      chatSim.addCard({
        sender: caster.name,
        eventName,
        chatConfig: sp.events?.[eventName]?.chat,
        vars,
        meta: {
          spellId: sp.id,
          casterId: caster.id,
          targetId: t.id,
          damage,
          damageType: sp.mechanics?.damageType || "necrotic"
        }
      });
    }
    sandbox.setHud(`Triggered ${eventName}`, "ok");
  },
  onLosChange: ({ blocked, caster, target }) => {
    const sp = getActiveSpell();
    if (!sp) return;
    const eventName = blocked ? "onLosBreak" : "onLosRestore";
    const vars = buildContextVars(sp, { caster, target });
    chatSim.addCard({
      sender: "Spell Forge Monitor",
      eventName,
      chatConfig: sp.events?.[eventName]?.chat,
      vars,
      meta: { spellId: sp.id, casterId: caster.id, targetId: target.id }
    });
  }
});

const pushModal = createPushModal(document.getElementById("push-modal-root"), {
  onSaveConfig: async (nextCfg) => {
    const res = await apiFetch("/api/config", {
      method: "PUT",
      body: JSON.stringify(nextCfg)
    });
    state.config = res;
    showToast("Saved local Foundry config.", "success");
    return res;
  },
  onPushLocal: async (targetDir) => {
    const res = await apiFetch("/api/push/local", {
      method: "POST",
      body: JSON.stringify({ targetDir })
    });
    showToast(`Pushed ${res.fileCount} files to Foundry.`, "success");
    return res;
  },
  onDownloadZip: () => {
    window.location.href = "/api/export/zip";
    showToast("Downloading life-tether-spell.zip...", "info");
  },
  onToast: (msg, tone) => showToast(msg, tone)
});

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function openCastRollModal({ spell, origin, enemies = [], allies = [], allocations = null, sizePx = 0, castLevel = 3 }) {
  if (!spell) return;
  const m = spell.mechanics || {};
  const isMultiHit = isMultiHitSpell(spell);
  const mhCfg = m.multiHit || {};
  const unitLabel = String(mhCfg.unitLabel || "missile").trim() || "missile";
  const allowDupTargets = mhCfg.allowDuplicateTargets !== false;
  const isMultiAttack = isMultiHit && Boolean(m.attackRoll?.enabled);
  let rollMode = mhCfg.rollMode === "singleShared" ? "singleShared" : "perHit";

  const diceCfg = m.dice || { enabled: false, formula: "", upcastDice: "", upcastStepLevels: 1, damageType: m.damageType || "fire", bonus: 0 };
  const saveCfg = m.save || { enabled: false, ability: "dex", halfOnSave: true, defaultDc: 15 };
  const ffCfg = m.friendlyFire || { allowSculptSpells: false, allowCarefulSpell: false };
  const baseLevel = Math.max(0, Number(m.baseLevel ?? spell.level ?? 0));
  const isCantrip = baseLevel === 0;
  let selectedLevel = isCantrip ? Math.max(0, Math.min(3, Number(castLevel || 0))) : Math.max(baseLevel, Number(castLevel || baseLevel));
  let formula = computeUpcastFormula(diceCfg, baseLevel, selectedLevel) || diceCfg.formula || (isCantrip ? "1d4" : "8d6");
  let saveDc = Number(saveCfg.defaultDc || 15);
  let protectionMode = "none";
  const protectedIds = new Set();
  const hasPool = Boolean(m.phrasePool?.enabled);
  let lastPickedPhrase = "";
  let phrase = hasPool ? (pickRandomPhrase(m.phrasePool, { lastPhrase: lastPickedPhrase }) || "") : "";
  lastPickedPhrase = phrase;

  // Default to checking allies if user picks Sculpt/Careful
  const allAllies = allies || [];
  const allEnemies = enemies || [];
  const allCandidates = [...allEnemies, ...allAllies];
  const selectedIds = new Set(allCandidates.map((t) => t.id));
  const sb = sandbox.getState();

  // Multi-hit allocation map: tokenId -> count
  const allocMap = new Map();
  if (isMultiHit) {
    if (Array.isArray(allocations) && allocations.length > 0) {
      for (const a of allocations) {
        if (!a?.tokenId || !(a.count > 0)) continue;
        allocMap.set(a.tokenId, (allocMap.get(a.tokenId) || 0) + Math.round(a.count));
      }
    } else {
      for (const tk of allCandidates) {
        allocMap.set(tk.id, (allocMap.get(tk.id) || 0) + 1);
      }
    }
  }

  function getHitBudget() {
    return Math.max(1, calculateHitCount(m, selectedLevel));
  }

  function getTotalAllocated() {
    let sum = 0;
    for (const c of allocMap.values()) sum += c;
    return sum;
  }

  function trimAllocationsToBudget() {
    const budget = getHitBudget();
    let total = getTotalAllocated();
    if (total <= budget) return;
    const keys = Array.from(allocMap.keys()).reverse();
    for (const k of keys) {
      if (total <= budget) break;
      const cur = allocMap.get(k) || 0;
      const take = Math.min(cur, total - budget);
      const next = cur - take;
      if (next <= 0) allocMap.delete(k);
      else allocMap.set(k, next);
      total -= take;
    }
  }

  function getFilterEligibleTokens() {
    const filter = m.targetFilter || "any";
    const allTokens = sandbox.getTokens ? sandbox.getTokens() : [];
    return allTokens.filter((tk) => {
      if (!tk || (tk.id === sb.caster?.id && filter !== "self" && filter !== "ally" && filter !== "any")) return false;
      const isAllyTk = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster" || tk.disposition === "friendly");
      if (filter === "enemy" && isAllyTk) return false;
      if (filter === "ally" && !isAllyTk) return false;
      return !allocMap.has(tk.id);
    });
  }

  const ffOptions = [{ value: "none", label: "None (All targets affected)" }];
  if (ffCfg.allowSculptSpells) ffOptions.push({ value: "sculpt", label: "Sculpt Spells - Allies take 0 damage (Evocation Wizard)" });
  if (ffCfg.allowCarefulSpell) ffOptions.push({ value: "careful", label: "Careful Spell - Allies auto-save for half damage (Sorcerer)" });

  function getLimit() {
    return computeFriendlyFireLimit(protectionMode, { castLevel: selectedLevel, chaMod: 3 });
  }

  function renderModal() {
    const limit = getLimit();
    const hitBudget = isMultiHit ? getHitBudget() : 0;
    const totalAllocated = isMultiHit ? getTotalAllocated() : 0;
    const addableTokens = isMultiHit ? getFilterEligibleTokens() : [];
    const pluralUnit = hitBudget === 1 ? unitLabel : `${unitLabel}s`;

    const levelOpts = isCantrip
      ? [0, 1, 2, 3].map((tier) => {
          const tHits = isMultiHit ? calculateHitCount(m, tier) : 0;
          const tFormula = computeUpcastFormula(diceCfg, 0, tier) || diceCfg.formula;
          return {
            value: tier,
            label: isMultiHit
              ? `Tier ${tier + 1} (${tHits} ${tHits === 1 ? unitLabel : `${unitLabel}s`}, ${tFormula})`
              : `Tier ${tier + 1} (${tFormula})`
          };
        })
      : Array.from({ length: 10 - baseLevel }, (_, i) => {
          const lvl = baseLevel + i;
          const lHits = isMultiHit ? calculateHitCount(m, lvl) : 0;
          return {
            value: lvl,
            label: isMultiHit ? `Level ${lvl} (${lHits} ${lHits === 1 ? unitLabel : `${unitLabel}s`})` : `Level ${lvl}`
          };
        });

    const rollBtnLabel = isMultiAttack
      ? `Roll ${totalAllocated} ${totalAllocated === 1 ? unitLabel : `${unitLabel}s`}`
      : isMultiHit
        ? `Fire ${totalAllocated} ${totalAllocated === 1 ? unitLabel : `${unitLabel}s`}`
        : "Roll Damage";

    dialogRoot.innerHTML = `
      <div class="modal-backdrop" id="cr-backdrop">
        <div class="modal" style="max-width:490px;" role="dialog" aria-modal="true" aria-labelledby="cr-title">
          <div class="modal-header">
            <span id="cr-title" class="modal-title">Cast &amp; Roll: ${escHtml(spell.name)}</span>
            <button id="cr-close" class="btn btn-ghost btn-xs" type="button">Cancel</button>
          </div>
          <div class="modal-body">
            <div class="roll-preview-bar">
              ${
                isMultiHit
                  ? `<span>Allocated: <strong>${totalAllocated} / ${hitBudget}</strong> ${escHtml(pluralUnit)}</span>
                     <span>${isMultiAttack ? `Spell Atk +${m.attackRoll?.bonus ?? 7}` : "Auto-Hit"}</span>`
                  : `<span>Enemies: <strong>${allEnemies.length}</strong> | Allies: <strong style="color:#245f73">${allAllies.length}</strong></span>
                     <span>${sizePx > 0 ? `${Math.round(sizePx / 10)} ft ${escHtml(m.aoe?.shape || "sphere")}` : "Direct"}</span>`
              }
            </div>

            <div class="field-grid">
              <div class="field">
                <label class="field-label">${isCantrip ? "Cantrip Tier" : "Slot Level"}</label>
                <select id="cr-level">
                  ${levelOpts.map((o) => `<option value="${o.value}" ${o.value === selectedLevel ? "selected" : ""}>${escHtml(o.label)}</option>`).join("")}
                </select>
              </div>
              ${
                isMultiHit && !isMultiAttack
                  ? `
                  <div class="field">
                    <label class="field-label">Roll Mode</label>
                    <select id="cr-roll-mode">
                      <option value="perHit" ${rollMode === "perHit" ? "selected" : ""}>Per-${escHtml(unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1))} Roll</option>
                      <option value="singleShared" ${rollMode === "singleShared" ? "selected" : ""}>Single Shared Roll (RAW 5e)</option>
                    </select>
                  </div>
                `
                  : `
                  <div class="field">
                    <label class="field-label">Save DC (${escHtml((saveCfg.ability || "dex").toUpperCase())})</label>
                    <input id="cr-dc" type="number" min="1" max="30" value="${saveDc}" ${saveCfg.enabled && !isMultiAttack ? "" : "disabled"} />
                  </div>
                `
              }
              <div class="field field-full">
                <label class="field-label">${isMultiHit ? `Per-${unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1)} ` : ""}Damage Formula (${escHtml(diceCfg.damageType || m.damageType || "fire")})</label>
                <input id="cr-formula" class="mono" type="text" value="${escHtml(formula)}" placeholder="8d6" />
              </div>
              ${
                hasPool
                  ? `
                  <div class="field field-full">
                    <label class="field-label">Thrown Insult / Phrase</label>
                    <div style="display:flex;gap:5px;align-items:center;">
                      <input id="cr-phrase" type="text" value="${escHtml(phrase)}" placeholder="Type or reroll an insult..." style="flex:1 1 auto;min-width:0;font-family:var(--font-serif);" />
                      <button id="cr-reroll-phrase" class="btn btn-amber btn-xs" type="button" style="flex:0 0 auto;">Reroll</button>
                    </div>
                  </div>
                `
                  : ""
              }
            </div>

            ${
              isMultiHit
                ? `
                <div class="field">
                  <label class="field-label">
                    <span>${escHtml(unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1))} Allocation</span>
                    <span class="field-val mono">${totalAllocated} / ${hitBudget}</span>
                  </label>
                  <div class="ally-check-list" id="cr-mh-list">
                    ${
                      allocMap.size === 0
                        ? `<div class="dim" style="font-size:11px;padding:4px 6px;">No targets allocated yet. Add a target below.</div>`
                        : Array.from(allocMap.entries())
                            .map(([tid, cnt]) => {
                              const tk = sandbox.getToken(tid);
                              if (!tk) return "";
                              const isAllyTk = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster");
                              const maxForRow = allowDupTargets ? hitBudget : 1;
                              const plusDisabled = totalAllocated >= hitBudget || cnt >= maxForRow;
                              return `
                                <div class="ally-check-row" style="justify-content:space-between;gap:8px;">
                                  <span style="display:flex;align-items:center;gap:6px;min-width:0;">
                                    <strong style="font-size:12px;">${escHtml(tk.name)}</strong>
                                    <span class="pill ${isAllyTk ? "pill-cyan" : "pill-amber"}">${tk.hp}/${tk.maxHp}</span>
                                  </span>
                                  <span class="sf-stepper">
                                    <button type="button" data-mh-dec="${escHtml(tid)}" aria-label="Remove one ${escHtml(unitLabel)}">-</button>
                                    <span class="sf-stepper-val">${cnt}</span>
                                    <button type="button" data-mh-inc="${escHtml(tid)}" ${plusDisabled ? "disabled" : ""} aria-label="Add one ${escHtml(unitLabel)}">+</button>
                                  </span>
                                </div>
                              `;
                            })
                            .join("")
                    }
                  </div>
                  ${
                    addableTokens.length > 0 && totalAllocated < hitBudget
                      ? `
                      <div style="display:flex;gap:6px;margin-top:6px;">
                        <select id="cr-mh-add-select" style="flex:1 1 auto;">
                          ${addableTokens.map((tk) => `<option value="${escHtml(tk.id)}">${escHtml(tk.name)} (${tk.hp}/${tk.maxHp} HP)</option>`).join("")}
                        </select>
                        <button id="cr-mh-add-btn" class="btn btn-secondary btn-xs" type="button">+ Add Target</button>
                      </div>
                    `
                      : ""
                  }
                </div>
              `
                : !m.aoe?.enabled && allCandidates.length > 0
                  ? `
                  <div class="field">
                    <label class="field-label">
                      <span>Selected Targets</span>
                      <span class="field-val mono">${selectedIds.size} / ${allCandidates.length}</span>
                    </label>
                    <div class="ally-check-list" id="cr-target-review">
                      ${allCandidates
                        .map(
                          (tk) => `
                          <label class="ally-check-row">
                            <span class="check-row">
                              <input type="checkbox" data-review-id="${escHtml(tk.id)}" ${selectedIds.has(tk.id) ? "checked" : ""} />
                              <span>${escHtml(tk.name)}</span>
                            </span>
                            <span class="pill ${tk.isAlly ? "pill-cyan" : "pill-amber"}">${tk.isAlly ? "Ally" : "Enemy"} ${tk.hp}/${tk.maxHp}</span>
                          </label>
                        `
                        )
                        .join("")}
                    </div>
                  </div>
                `
                  : ""
            }

            ${
              !isMultiHit && ffOptions.length > 1
                ? `
                <div class="field">
                  <label class="field-label">
                    <span>Friendly-Fire Protection</span>
                    <span class="field-val" id="cr-limit-lbl">${protectionMode === "none" ? "" : `Max ${limit} ally/allies`}</span>
                  </label>
                  <select id="cr-ff-mode">
                    ${ffOptions.map((o) => `<option value="${o.value}" ${o.value === protectionMode ? "selected" : ""}>${escHtml(o.label)}</option>`).join("")}
                  </select>
                </div>
                ${
                  allAllies.length > 0
                    ? `<div class="ally-check-list" id="cr-ally-list">
                        <div class="dim" style="font-size:10.5px;padding:1px 4px;">${protectionMode === "none" ? "Check an ally to enable Sculpt Spells (0 damage):" : `Protected (${protectedIds.size}/${limit}):`}</div>
                        ${allAllies
                          .map((a) => {
                            const checked = protectedIds.has(a.id);
                            const disabled = protectionMode !== "none" && !checked && protectedIds.size >= limit;
                            return `
                              <label class="ally-check-row">
                                <span class="check-row">
                                  <input type="checkbox" data-ally-id="${escHtml(a.id)}" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""} />
                                  <span>${escHtml(a.name)}</span>
                                </span>
                                <span class="pill pill-cyan">${checked && protectionMode === "sculpt" ? "0 dmg" : `Ally ${a.hp}/${a.maxHp}`}</span>
                              </label>
                            `;
                          })
                          .join("")}
                      </div>`
                    : `<div class="dim" style="font-size:11px;padding:2px 4px;">No allies caught inside this AoE.</div>`
                }
              `
                : ""
            }
          </div>
          <div class="modal-footer">
            <button id="cr-cancel" class="btn btn-secondary btn-sm" type="button">Cancel</button>
            <button id="cr-roll" class="btn btn-primary btn-sm" type="button" ${isMultiHit && totalAllocated === 0 ? "disabled" : ""}>${escHtml(rollBtnLabel)}</button>
          </div>
        </div>
      </div>
    `;

    const close = () => { dialogRoot.innerHTML = ""; };
    dialogRoot.querySelector("#cr-backdrop")?.addEventListener("click", (e) => {
      if (e.target.id === "cr-backdrop") close();
    });
    dialogRoot.querySelector("#cr-close")?.addEventListener("click", close);
    dialogRoot.querySelector("#cr-cancel")?.addEventListener("click", close);

    dialogRoot.querySelector("#cr-level")?.addEventListener("change", (e) => {
      selectedLevel = Number(e.target.value);
      if (!Number.isFinite(selectedLevel)) selectedLevel = baseLevel;
      formula = computeUpcastFormula(diceCfg, baseLevel, selectedLevel) || diceCfg.formula || formula;
      if (isMultiHit) trimAllocationsToBudget();
      const newLimit = getLimit();
      if (protectedIds.size > newLimit) {
        const keep = Array.from(protectedIds).slice(0, newLimit);
        protectedIds.clear();
        for (const id of keep) protectedIds.add(id);
      }
      renderModal();
    });

    dialogRoot.querySelector("#cr-roll-mode")?.addEventListener("change", (e) => {
      rollMode = e.target.value === "singleShared" ? "singleShared" : "perHit";
    });

    dialogRoot.querySelector("#cr-dc")?.addEventListener("input", (e) => {
      saveDc = Math.max(1, Math.min(30, Number(e.target.value) || 15));
    });

    dialogRoot.querySelector("#cr-formula")?.addEventListener("input", (e) => {
      formula = e.target.value;
    });

    dialogRoot.querySelector("#cr-phrase")?.addEventListener("input", (e) => {
      phrase = e.target.value;
    });

    dialogRoot.querySelector("#cr-reroll-phrase")?.addEventListener("click", () => {
      const next = pickRandomPhrase(m.phrasePool, { lastPhrase: phrase || lastPickedPhrase });
      if (next) {
        phrase = next;
        lastPickedPhrase = next;
        const pInp = dialogRoot.querySelector("#cr-phrase");
        if (pInp) pInp.value = next;
      }
    });

    dialogRoot.querySelectorAll("[data-mh-dec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.mhDec;
        const cur = allocMap.get(tid) || 0;
        if (cur <= 1) allocMap.delete(tid);
        else allocMap.set(tid, cur - 1);
        renderModal();
      });
    });

    dialogRoot.querySelectorAll("[data-mh-inc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.mhInc;
        const budget = getHitBudget();
        const cur = allocMap.get(tid) || 0;
        const maxForRow = allowDupTargets ? budget : 1;
        if (getTotalAllocated() >= budget || cur >= maxForRow) return;
        allocMap.set(tid, cur + 1);
        renderModal();
      });
    });

    dialogRoot.querySelector("#cr-mh-add-btn")?.addEventListener("click", () => {
      const sel = dialogRoot.querySelector("#cr-mh-add-select");
      const tid = sel?.value;
      if (!tid || getTotalAllocated() >= getHitBudget()) return;
      allocMap.set(tid, (allocMap.get(tid) || 0) + 1);
      renderModal();
    });

    dialogRoot.querySelector("#cr-ff-mode")?.addEventListener("change", (e) => {
      protectionMode = e.target.value;
      protectedIds.clear();
      if (protectionMode !== "none") {
        const lim = getLimit();
        for (const a of allAllies.slice(0, lim)) {
          protectedIds.add(a.id);
        }
      }
      renderModal();
    });

    dialogRoot.querySelectorAll("[data-review-id]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.dataset.reviewId;
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        renderModal();
      });
    });

    dialogRoot.querySelectorAll("[data-ally-id]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.dataset.allyId;
        if (cb.checked) {
          if (protectionMode === "none" && ffCfg.allowSculptSpells) {
            protectionMode = "sculpt";
          } else if (protectionMode === "none" && ffCfg.allowCarefulSpell) {
            protectionMode = "careful";
          }
          if (protectedIds.size < getLimit()) protectedIds.add(id);
        } else {
          protectedIds.delete(id);
          if (protectedIds.size === 0) protectionMode = "none";
        }
        renderModal();
      });
    });

    dialogRoot.querySelector("#cr-roll")?.addEventListener("click", () => {
      const safeFormula = (formula || diceCfg.formula || "1d6").trim();
      const dmgType = diceCfg.damageType || m.damageType || "fire";

      if (isMultiHit) {
        const allocList = Array.from(allocMap.entries())
          .filter(([, cnt]) => cnt > 0)
          .map(([tid, count]) => ({ tokenId: tid, count, token: sandbox.getToken(tid) }))
          .filter((a) => a.token);

        if (!allocList.length) {
          showToast("Allocate at least one hit to a target.", "warn");
          return;
        }

        const expanded = expandHitAllocations(allocList);
        const staggerMs = Math.max(0, Number(mhCfg.staggerMs ?? 120));
        const arcSpread = Number(mhCfg.arcSpread ?? 55);
        const playVars = phrase ? { phrase } : undefined;
        const burstId = Date.now();

        expanded.forEach((item) => {
          sandbox.playEvent(spell, "onCast", {
            casterId: sb.caster.id,
            targetId: item.tokenId,
            tag: `mh:${spell.id}:${item.tokenId}:${burstId}:${item.globalHitIndex}`,
            castLevel: selectedLevel,
            delayOffsetMs: item.globalHitIndex * staggerMs,
            arcOffsetPx: item.arcOffset * arcSpread,
            damageType: dmgType,
            vars: playVars
          });
        });

        if (isMultiAttack) {
          const toHit = Number(m.attackRoll?.bonus ?? 7);
          const resTargets = [];
          let grandTotal = 0;
          let hitsLanded = 0;
          let totalShots = 0;

          for (const entry of allocList) {
            const tk = entry.token;
            const isAllyTk = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster");
            const effAc = Number(tk.ac) || 13;
            const attackHits = [];
            let targetSubtotal = 0;
            let targetHits = 0;

            for (let i = 0; i < entry.count; i++) {
              totalShots += 1;
              const atkRoll = rollAttackRoll({ toHit, targetAc: effAc });
              let dmgVal = 0;
              if (atkRoll.hit) {
                const fUse = atkRoll.crit ? doubleDiceFormulaForCrit(safeFormula) : safeFormula;
                try {
                  dmgVal = rollDiceFormula(fUse).total;
                } catch (err) {
                  showToast(`Invalid dice formula: ${err.message}`, "error");
                  return;
                }
                targetHits += 1;
                hitsLanded += 1;
                targetSubtotal += dmgVal;
              }
              attackHits.push({ hit: Boolean(atkRoll.hit), crit: Boolean(atkRoll.crit), damage: dmgVal });
            }

            grandTotal += targetSubtotal;
            resTargets.push({
              tokenId: tk.id,
              name: tk.name,
              isAlly: isAllyTk,
              protection: "none",
              saveOutcome: "failed",
              saveRollTotal: null,
              saveRollDetail: null,
              hitCount: entry.count,
              attackHits,
              hitRollsSummary: `${targetHits}/${entry.count} hit (AC ${effAc})`,
              calculatedDamage: targetSubtotal,
              applied: targetSubtotal === 0,
              appliedDamage: targetSubtotal === 0 ? 0 : null
            });
          }

          chatSim.addResolution({
            spellId: spell.id,
            spellName: spell.name,
            accentColor: spell.events?.onCast?.chat?.accentColor || m.aoe?.color || "#f97316",
            icon: spell.events?.onCast?.chat?.icon || "",
            castLevel: selectedLevel,
            casterId: sb.caster.id,
            casterName: sb.caster.name,
            rollFormula: safeFormula,
            rollTotal: grandTotal,
            rollBreakdown: `${hitsLanded}/${totalShots} ${unitLabel}(s) hit`,
            damageType: dmgType,
            saveAbility: "",
            saveDc: null,
            halfOnSave: false,
            protectionMode: "none",
            isMultiHit: true,
            unitLabel,
            isAutoHit: false,
            targets: resTargets
          });

          close();
          sandbox.setHud(`${spell.name}: ${hitsLanded}/${totalShots} hit for ${grandTotal} ${dmgType}`, hitsLanded > 0 ? "ok" : "warn");
          showToast(`${spell.name}: ${hitsLanded}/${totalShots} hit (${grandTotal} ${dmgType}).`, "success");
          return;
        }

        let multiRes;
        try {
          multiRes = rollMultiHitDamage({ allocations: allocList, formula: safeFormula, rollMode });
        } catch (err) {
          showToast(`Invalid dice formula: ${err.message}`, "error");
          return;
        }

        const totalHits = expanded.length;
        const resTargets = multiRes.perTarget.map((pt) => {
          const tk = sandbox.getToken(pt.tokenId);
          const isAllyTk = Boolean(tk?.isAlly || tk?.role === "ally" || tk?.role === "caster");
          const summary =
            rollMode === "singleShared" && multiRes.sharedRoll
              ? `Shared ${multiRes.sharedRoll.total} x${pt.count} = ${pt.subtotal}`
              : pt.hits.length === 1
                ? `${pt.hits[0].breakdown || pt.hits[0].total} = ${pt.subtotal}`
                : `${pt.hits.map((h) => h.total).join(" + ")} = ${pt.subtotal}`;
          return {
            tokenId: pt.tokenId,
            name: tk?.name || pt.tokenId,
            isAlly: isAllyTk,
            protection: "none",
            saveOutcome: "failed",
            saveRollTotal: null,
            saveRollDetail: null,
            hitCount: pt.count,
            hitRollsSummary: summary,
            calculatedDamage: pt.subtotal,
            applied: false,
            appliedDamage: null
          };
        });

        chatSim.addResolution({
          spellId: spell.id,
          spellName: spell.name,
          accentColor: spell.events?.onCast?.chat?.accentColor || m.aoe?.color || "#e879f9",
          icon: spell.events?.onCast?.chat?.icon || "",
          castLevel: selectedLevel,
          casterId: sb.caster.id,
          casterName: sb.caster.name,
          rollFormula: safeFormula,
          rollTotal: multiRes.totalDamage,
          rollBreakdown:
            rollMode === "singleShared" && multiRes.sharedRoll
              ? `Shared roll ${multiRes.sharedRoll.breakdown || multiRes.sharedRoll.total} across ${totalHits} ${unitLabel}(s)`
              : `${totalHits} ${unitLabel}(s) rolled individually`,
          damageType: dmgType,
          saveAbility: "",
          saveDc: null,
          halfOnSave: false,
          protectionMode: "none",
          isMultiHit: true,
          unitLabel,
          isAutoHit: true,
          targets: resTargets
        });

        close();
        sandbox.setHud(`${spell.name}: fired ${totalHits} ${unitLabel}(s) for ${multiRes.totalDamage} ${dmgType}`, "ok");
        showToast(`Fired ${totalHits} ${unitLabel}(s) for ${multiRes.totalDamage} ${dmgType}.`, "success");
        return;
      }

      let rolled;
      try {
        rolled = rollDiceFormula(safeFormula);
      } catch (err) {
        showToast(`Invalid dice formula: ${err.message}`, "error");
        return;
      }

      const halfOnSave = saveCfg.halfOnSave !== false;
      const activePool = !m.aoe?.enabled && selectedIds.size > 0
        ? allCandidates.filter((tk) => selectedIds.has(tk.id))
        : allCandidates;
      const targets = activePool.map((tk) => {
        const isAlly = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster" || tk.disposition === "friendly");
        const isProtected = isAlly && protectedIds.has(tk.id) && protectionMode !== "none";
        const protection = isProtected ? protectionMode : "none";
        const isSculpted = protection === "sculpt";
        const saveOutcome = isProtected
          ? "auto-saved"
          : saveCfg.enabled
            ? "pending"
            : "failed";
        const calcDmg = isSculpted
          ? 0
          : computeTargetDamage({
              totalDamage: rolled.total,
              saveOutcome,
              halfOnSave,
              protection
            });
        return {
          tokenId: tk.id,
          name: tk.name,
          isAlly,
          protection,
          saveOutcome,
          saveRollTotal: null,
          saveRollDetail: null,
          calculatedDamage: calcDmg,
          applied: isSculpted,
          appliedDamage: isSculpted ? 0 : null
        };
      });

      // Play spell animation: AoE detonates at origin; multi-target strikes every chosen token
      const playVars = phrase ? { phrase } : undefined;
      if (m.aoe?.enabled || origin) {
        sandbox.playEvent(spell, "onCast", {
          casterId: sb.caster.id,
          casterPos: { x: sb.caster.x, y: sb.caster.y },
          targetPos: origin || { x: activePool[0]?.x || sb.primaryTarget.x, y: activePool[0]?.y || sb.primaryTarget.y },
          aoeRadiusPx: sizePx > 0 ? sizePx : undefined,
          tag: `aoe:${spell.id}:${Date.now()}`,
          castLevel: selectedLevel,
          damage: rolled.total,
          damageType: dmgType,
          vars: playVars
        });
      } else {
        for (const tk of activePool) {
          sandbox.playEvent(spell, "onCast", {
            casterId: sb.caster.id,
            targetId: tk.id,
            tag: `cast:${spell.id}:${tk.id}:${Date.now()}`,
            castLevel: selectedLevel,
            damage: rolled.total,
            damageType: dmgType,
            vars: playVars
          });
        }
      }

      chatSim.addResolution({
        spellId: spell.id,
        spellName: spell.name,
        accentColor: spell.events?.onCast?.chat?.accentColor || m.aoe?.color || "#ff6a1a",
        icon: spell.events?.onCast?.chat?.icon || "",
        castLevel: selectedLevel,
        casterId: sb.caster.id,
        casterName: sb.caster.name,
        rollFormula: rolled.formula || safeFormula,
        rollTotal: rolled.total,
        rollBreakdown: rolled.breakdown || String(rolled.total),
        damageType: dmgType,
        saveAbility: saveCfg.enabled ? (saveCfg.ability || "dex") : "",
        saveDc: saveCfg.enabled ? saveDc : null,
        halfOnSave,
        protectionMode,
        phrase: phrase || "",
        applyDisadvantageOnFail: Boolean(m.applyDisadvantageOnFail),
        targets
      });

      close();
      sandbox.setHud(`${spell.name} rolled ${rolled.total} ${dmgType} (${rolled.formula})`, "ok");
      showToast(`Rolled ${rolled.total} ${dmgType} damage.`, "success");
    });
  }

  renderModal();
}

function handleResolutionAction({ action, resolution, targetId, mode, spellId, rerender }) {
  if (!resolution || !Array.isArray(resolution.targets)) return;
  const sp = state.spells.find((s) => s.id === spellId) || getActiveSpell();
  const sb = sandbox.getState();

  function rollOneSave(t) {
    if (!t || t.saveOutcome !== "pending") return false;
    const d20 = 1 + Math.floor(Math.random() * 20);
    const mod = 2; // simulated Studio save modifier
    const total = d20 + mod;
    const dc = Number(resolution.saveDc || 15);
    t.saveRollTotal = total;
    t.saveRollDetail = `d20:${d20} +${mod}`;
    t.saveOutcome = total >= dc ? "saved" : "failed";
    if (t.saveOutcome === "failed" && resolution.applyDisadvantageOnFail) {
      sandbox.setTokenDisadvantage(t.tokenId, true);
    }
    t.calculatedDamage = computeTargetDamage({
      totalDamage: resolution.rollTotal,
      saveOutcome: t.saveOutcome,
      halfOnSave: resolution.halfOnSave !== false,
      protection: t.protection || "none"
    });
    return true;
  }

  function applyOneDamage(t, dmgAmount) {
    if (!t || t.applied || t.protection === "sculpt") return;
    const amt = Math.max(0, Math.round(Number(dmgAmount) || 0));
    t.applied = true;
    t.appliedDamage = amt;
    if (amt > 0) {
      sandbox.applyDamageToToken(t.tokenId, amt);
      if (sp) {
        sandbox.playEvent(sp, "onDamage", {
          casterId: sb.caster.id,
          targetId: t.tokenId,
          tag: `res-dmg:${t.tokenId}:${Date.now()}`,
          damage: amt,
          damageType: resolution.damageType
        });
      }
    }
  }

  if (action === "rollSave") {
    const t = resolution.targets.find((item) => item.tokenId === targetId);
    if (rollOneSave(t)) {
      rerender?.();
    }
  } else if (action === "rollAllSaves") {
    let rolled = 0;
    for (const t of resolution.targets) {
      if (rollOneSave(t)) rolled += 1;
    }
    if (rolled > 0) rerender?.();
  } else if (action === "applyTargetDamage") {
    const t = resolution.targets.find((item) => item.tokenId === targetId);
    if (t && !t.applied) {
      const baseDmg = resolution.isMultiHit ? (Number(t.calculatedDamage) || 0) : (Number(resolution.rollTotal) || 0);
      let amt = t.calculatedDamage;
      if (mode === "full") amt = baseDmg;
      else if (mode === "half") amt = Math.floor(baseDmg / 2);
      else if (mode === "skip") amt = 0;
      applyOneDamage(t, amt);
      rerender?.();
    }
  } else if (action === "applyAllDamage") {
    for (const t of resolution.targets) {
      if (!t.applied) {
        applyOneDamage(t, t.calculatedDamage);
      }
    }
    rerender?.();
    const hitCount = resolution.targets.filter((t) => (t.appliedDamage || 0) > 0).length;
    sandbox.setHud(`Applied ${resolution.spellName} damage to ${hitCount} target(s)`, "bad");
  }
}

function handleChatAction({ action, spellId, casterId, targetId, damage, damageType, eventName }) {
  const sp = state.spells.find((s) => s.id === spellId) || getActiveSpell();
  const sb = sandbox.getState();
  const tid = targetId || sb.primaryTarget.id;
  const cid = casterId || sb.caster.id;

  if (action === "applyDamage") {
    const amt = damage > 0 ? damage : sp?.mechanics?.defaultDamage || 10;
    const updated = sandbox.applyDamageToToken(tid, amt);
    if (sp) {
      sandbox.playEvent(sp, "onDamage", {
        casterId: cid,
        targetId: tid,
        tag: `btn-dmg:${Date.now()}`,
        damage: amt
      });
    }
    chatSim.addSystem(
      `Applied ${amt} ${damageType || "damage"} to ${updated?.name || tid} (HP: ${updated?.hp ?? "?"}/${updated?.maxHp ?? "?"}).`,
      "danger"
    );
  } else if (action === "breakEffect") {
    sandbox.clearEffects(sp?.id);
    if (sp) {
      sandbox.playEvent(sp, "onEnd", {
        casterId: cid,
        targetId: tid,
        tag: `end:${Date.now()}`
      });
    }
    chatSim.addSystem(`Ended active effect for ${sp?.name || spellId}.`, "warn");
  } else if (action === "allowLos") {
    sandbox.clearLosOverride(tid);
    chatSim.addSystem(`DM allowed line of sight override for ${tid}.`, "success");
  } else if (action === "triggerEvent" && eventName && sp) {
    sandbox.playEvent(sp, eventName, { casterId: cid, targetId: tid });
    chatSim.addCard({
      sender: sb.caster.name,
      eventName,
      chatConfig: sp.events?.[eventName]?.chat,
      vars: buildContextVars(sp, { damage }),
      meta: { spellId: sp.id, casterId: cid, targetId: tid, damage, damageType }
    });
  }
}

function applyTextureToActive(texName) {
  const sp = getActiveSpell();
  if (!sp) {
    showToast("Select a spell first to apply a texture.", "warn");
    return;
  }
  const ev = sp.events?.[state.selectedEventName];
  if (!ev) return;

  captureUndoBaseline();
  if (state.activeTab === "chat") {
    if (!ev.chat) ev.chat = createDefaultChatConfig(sp.name);
    ev.chat.icon = texName;
    state.dirtyIds.add(sp.id);
    renderInspector();
    updateTopBar();
    showToast(`Set chat icon to ${texName}.`, "success");
    return;
  }

  const selLayer = ev.visuals?.[state.selectedVisualIndex];
  if (selLayer && selLayer.type === "texture") {
    selLayer.textureFile = texName;
    state.dirtyIds.add(sp.id);
    sandbox.previewCurrentEvent(sp, state.selectedEventName);
    renderInspector();
    updateTopBar();
    showToast(`Applied ${texName} to layer "${selLayer.name}".`, "success");
    return;
  }

  const texIdx = (ev.visuals || []).findIndex((l) => l.type === "texture");
  if (texIdx >= 0) {
    ev.visuals[texIdx].textureFile = texName;
    state.selectedVisualIndex = texIdx;
    state.dirtyIds.add(sp.id);
    sandbox.previewCurrentEvent(sp, state.selectedEventName);
    renderInspector();
    updateTopBar();
    showToast(`Applied ${texName} to texture layer "${ev.visuals[texIdx].name}".`, "success");
    return;
  }

  if (!ev.chat) ev.chat = createDefaultChatConfig(sp.name);
  ev.chat.icon = texName;
  state.dirtyIds.add(sp.id);
  updateTopBar();
  showToast(`No texture layer selected; set chat icon to ${texName}.`, "info");
}

// Spell CRUD
async function saveActiveSpell() {
  const sp = getActiveSpell();
  if (!sp) return;
  flushUndoSnapshot();

  const normalized = normalizeSpell(sp);
  const validation = validateSpell(normalized);
  if (validation && validation.valid === false && validation.errors?.length) {
    showToast(`Validation error: ${validation.errors[0]}`, "error", 4000);
    return;
  }

  try {
    const res = await apiFetch(`/api/spells/${encodeURIComponent(normalized.id)}`, {
      method: "PUT",
      body: JSON.stringify(normalized)
    });
    const saved = normalizeSpell(res.spell || normalized);
    const idx = state.spells.findIndex((s) => s.id === sp.id);
    if (idx >= 0) state.spells[idx] = saved;
    state.selectedSpellId = saved.id;
    state.dirtyIds.delete(sp.id);
    state.dirtyIds.delete(saved.id);
    state.newSpellIds.delete(sp.id);
    state.newSpellIds.delete(saved.id);
    refreshAll();
    showToast(`Saved "${saved.name}".`, "success");
  } catch (err) {
    showToast(`Save failed: ${err.message}`, "error", 4000);
  }
}

function duplicateActiveSpell() {
  const sp = getActiveSpell();
  if (!sp) return;
  const clone = deepClone(sp);
  let baseId = `${sp.id}-copy`;
  let candidate = baseId;
  let n = 2;
  while (state.spells.some((s) => s.id === candidate)) {
    candidate = `${baseId}-${n++}`;
  }
  clone.id = candidate;
  clone.name = `${sp.name} (Copy)`;
  state.spells.push(normalizeSpell(clone));
  state.newSpellIds.add(clone.id);
  state.dirtyIds.add(clone.id);
  selectSpell(clone.id);
  showToast(`Duplicated as "${clone.name}". Click Save to persist.`, "info");
}

async function deleteActiveSpell() {
  const sp = getActiveSpell();
  if (!sp) return;
  if (!confirm(`Delete spell "${sp.name}" (${sp.id})?`)) return;

  const isLocalOnly = state.newSpellIds.has(sp.id);
  try {
    if (!isLocalOnly) {
      await apiFetch(`/api/spells/${encodeURIComponent(sp.id)}`, { method: "DELETE" });
    }
    state.spells = state.spells.filter((s) => s.id !== sp.id);
    state.dirtyIds.delete(sp.id);
    state.newSpellIds.delete(sp.id);
    const next = state.spells[0]?.id || null;
    selectSpell(next);
    showToast(`Deleted "${sp.name}".`, "info");
  } catch (err) {
    showToast(`Delete failed: ${err.message}`, "error");
  }
}

function importSpellJson(raw) {
  try {
    const normalized = normalizeSpell(raw);
    let candidate = slugify(normalized.id || normalized.name);
    let n = 2;
    while (state.spells.some((s) => s.id === candidate)) {
      candidate = `${slugify(normalized.id || normalized.name)}-${n++}`;
    }
    normalized.id = candidate;
    state.spells.push(normalized);
    state.newSpellIds.add(normalized.id);
    state.dirtyIds.add(normalized.id);
    selectSpell(normalized.id);
    showToast(`Imported "${normalized.name}". Click Save to persist.`, "success");
  } catch (err) {
    showToast(`Import failed: ${err.message}`, "error");
  }
}

function openNewSpellDialog() {
  dialogRoot.innerHTML = `
    <div class="modal-backdrop" id="ns-backdrop">
      <div class="modal" style="max-width:420px;" role="dialog" aria-modal="true">
        <div class="modal-header">
          <span class="modal-title">Create New Spell</span>
          <button id="ns-close" class="btn btn-ghost btn-xs" type="button">Close</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label class="field-label">Spell Name</label>
            <input id="ns-name" type="text" placeholder="e.g. Frost Tether" autofocus />
          </div>
          <div class="field">
            <label class="field-label">Spell ID (URL-safe)</label>
            <input id="ns-id" class="mono" type="text" placeholder="frost-tether" />
          </div>
          <div class="field">
            <label class="field-label">Starter Template</label>
            <select id="ns-template">
              <option value="blank">Blank Spell</option>
              <option value="tether" selected>Tether (Persistent beam + LoS + Transfer)</option>
              <option value="projectile">Projectile (Missile + Impact burst)</option>
              <option value="burst">Burst (Instant shockwave)</option>
              <option value="aura">Aura (Rotating protective ward)</option>
            </select>
          </div>
        </div>
        <div class="modal-footer">
          <button id="ns-cancel" class="btn btn-secondary btn-sm" type="button">Cancel</button>
          <button id="ns-create" class="btn btn-primary btn-sm" type="button">Create Spell</button>
        </div>
      </div>
    </div>
  `;

  const nameInput = dialogRoot.querySelector("#ns-name");
  const idInput = dialogRoot.querySelector("#ns-id");
  const templateSelect = dialogRoot.querySelector("#ns-template");
  let idTouched = false;

  nameInput?.addEventListener("input", () => {
    if (!idTouched && idInput) {
      idInput.value = slugify(nameInput.value);
    }
  });
  idInput?.addEventListener("input", () => {
    idTouched = true;
  });

  const close = () => { dialogRoot.innerHTML = ""; };
  dialogRoot.querySelector("#ns-backdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "ns-backdrop") close();
  });
  dialogRoot.querySelector("#ns-close")?.addEventListener("click", close);
  dialogRoot.querySelector("#ns-cancel")?.addEventListener("click", close);

  dialogRoot.querySelector("#ns-create")?.addEventListener("click", () => {
    const name = nameInput?.value?.trim() || "New Spell";
    let id = slugify(idInput?.value?.trim() || name);
    let unique = id;
    let n = 2;
    while (state.spells.some((s) => s.id === unique)) {
      unique = `${id}-${n++}`;
    }
    const spell = buildPresetSpell(unique, name, templateSelect?.value || "blank");
    state.spells.push(spell);
    state.newSpellIds.add(spell.id);
    state.dirtyIds.add(spell.id);
    close();
    selectSpell(spell.id);
    showToast(`Created "${spell.name}". Click Save to persist.`, "success");
  });

  nameInput?.focus();
}

// Data Loading
async function loadSpells() {
  try {
    const res = await apiFetch("/api/spells");
    const list = Array.isArray(res.spells) ? res.spells : [];
    state.spells = list.map((s) => normalizeSpell(s));
    if (state.spells.length && !state.selectedSpellId) {
      selectSpell(state.spells[0].id);
    } else {
      refreshAll();
    }
  } catch (err) {
    showToast(`Failed to load spells: ${err.message}`, "error", 4000);
    refreshAll();
  }
}

async function loadTextures() {
  try {
    const res = await apiFetch("/api/textures");
    state.textures = Array.isArray(res.textures) ? res.textures : [];
    library.update({
      spells: state.spells,
      selectedSpellId: state.selectedSpellId,
      dirtyIds: state.dirtyIds,
      textures: state.textures
    });
    if (state.activeTab === "visuals" || state.activeTab === "chat") {
      renderInspector();
    }
  } catch (err) {
    showToast(`Failed to load textures: ${err.message}`, "error");
  }
}

async function loadConfig() {
  try {
    const res = await apiFetch("/api/config");
    state.config = res || state.config;
  } catch {
    // Non-fatal
  }
}

// Top bar & tab listeners
btnUndo.addEventListener("click", undo);
btnRedo.addEventListener("click", redo);
btnSave.addEventListener("click", saveActiveSpell);
btnPush.addEventListener("click", () => {
  pushModal.open({ spell: getActiveSpell(), config: state.config });
});

document.querySelectorAll(".inspector-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.activeTab = btn.dataset.tab;
    renderInspector();
  });
});

// Keyboard shortcuts
window.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "s") {
    e.preventDefault();
    saveActiveSpell();
  } else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
    undo();
  } else if (mod && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
    redo();
  } else if (e.key === "Escape") {
    if (pushModal.isOpen()) pushModal.close();
    if (dialogRoot.innerHTML) dialogRoot.innerHTML = "";
  }
});

window.addEventListener("beforeunload", (e) => {
  if (state.dirtyIds.size > 0) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// Boot
Promise.all([loadTextures(), loadConfig(), loadSpells()]);
