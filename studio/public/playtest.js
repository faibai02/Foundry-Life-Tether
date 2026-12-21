// Dedicated Dual-Chat 5e Playtest Table Controller (Milestone 7)

import {
  normalizeSpell,
  calculateMaxTargets,
  calculateTransferDamage,
  isSelfTargetSpell,
  isSaveOnlyEffectSpell,
  isMultiHitSpell,
  calculateHitCount
} from "/scripts/shared/spell-schema.js";
import {
  computeUpcastFormula,
  rollDiceFormula,
  findTokensInAoe,
  computeFriendlyFireLimit,
  computeTargetDamage,
  computeConcentrationDc,
  rollAttackRoll,
  doubleDiceFormulaForCrit,
  pickRandomPhrase,
  expandHitAllocations,
  rollMultiHitDamage
} from "/scripts/shared/targeting-math.js";
import {
  HERO_PRESETS,
  MONSTER_PRESETS,
  createAttackSpellStub
} from "/scripts/shared/encounter-roster.js";
import {
  renderChatCardHtml,
  renderResolutionCardHtml,
  renderWhisperCardHtml,
  renderConcentrationCheckHtml,
  renderAttackCardHtml,
  renderBreakSaveCardHtml
} from "/scripts/shared/chat-renderer.js";
import { createBattlemapSandbox } from "./ui/battlemap-sandbox.js";

const POSITIONS = {
  wizard: { x: 115, y: 215, short: "WZ", fillColor: "#132c3d", ringColor: "#22d3ee" },
  fighter: { x: 245, y: 120, short: "FT", fillColor: "#0f2e47", ringColor: "#38bdf8" },
  cleric: { x: 315, y: 285, short: "CL", fillColor: "#102a43", ringColor: "#38bdf8" },
  goblin: { x: 420, y: 125, short: "GB", fillColor: "#38181b", ringColor: "#ef4444" },
  orc: { x: 410, y: 250, short: "OR", fillColor: "#382714", ringColor: "#f59e0b" },
  bandit: { x: 525, y: 185, short: "BN", fillColor: "#382115", ringColor: "#f97316" },
  skeleton: { x: 535, y: 315, short: "SK", fillColor: "#251c3d", ringColor: "#a78bfa" }
};

function buildInitialRoster() {
  return [...HERO_PRESETS, ...MONSTER_PRESETS].map((p) => {
    const pos = POSITIONS[p.id] || { x: 350, y: 220, short: p.name.slice(0, 2).toUpperCase(), fillColor: "#1e293b", ringColor: p.color || "#38bdf8" };
    return {
      ...p,
      id: p.id === "wizard" ? "caster" : p.id,
      presetId: p.id,
      short: pos.short,
      x: pos.x,
      y: pos.y,
      hp: p.maxHp,
      maxHp: p.maxHp,
      acBonus: 0,
      fillColor: pos.fillColor,
      ringColor: pos.ringColor,
      statuses: [],
      tethered: false,
      shielded: false,
      losBlocked: false,
      disadvantaged: false,
      concentratingSpellId: "",
      concentratingSpellName: ""
    };
  });
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(ts) {
  return new Date(ts || Date.now()).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function formatSigned(n) {
  const num = Number(n) || 0;
  return num >= 0 ? `+${num}` : `${num}`;
}

function statusTagFor(spellId, casterId, targetId) {
  return `sf-${spellId}-${casterId}-${targetId}`;
}

function showToast(message, tone = "info", durationMs = 2600) {
  const root = document.getElementById("pt-toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${tone}`;
  el.innerHTML = `<span class="toast-dot"></span><span></span>`;
  el.lastElementChild.textContent = String(message || "");
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 180ms ease";
    setTimeout(() => el.remove(), 200);
  }, durationMs);
}

// Shared State
let spells = [];
let slotLevel = 3;
let hotbarFilter = "all"; // all | conc | aoe | attack | heal
let hotbarSearch = "";
let logEntries = [];
let selectedActorId = "caster";
const activeTethers = new Map(); // targetId -> { spell, casterId, tag }
const activeConcSpells = new Map(); // casterId -> { spell, targetIds: string[], tags: string[] }
let lastTetherSpell = null;

// Initiative State
let initEntries = [];
let initIndex = 0;
let roundNumber = 0;

// DOM Refs
const btnTextFx = document.getElementById("pt-text-fx");
const btnWall = document.getElementById("pt-wall");
const dmgInput = document.getElementById("pt-dmg-input");
const btnDmgWizard = document.getElementById("pt-dmg-wizard");
const btnAddAlly = document.getElementById("pt-add-ally");
const btnAddEnemy = document.getElementById("pt-add-enemy");
const btnStopFx = document.getElementById("pt-stop-fx");
const btnReset = document.getElementById("pt-reset");
const btnRollInit = document.getElementById("pt-roll-init");
const btnNextTurn = document.getElementById("pt-next-turn");
const roundBadgeEl = document.getElementById("pt-round-badge");
const initChipsEl = document.getElementById("pt-init-chips");
const actorStripEl = document.getElementById("pt-actor-strip");
const actionDockEl = document.getElementById("pt-action-dock");
const dmScrollEl = document.getElementById("pt-dm-scroll");
const playerScrollEl = document.getElementById("pt-player-scroll");
const dmCountEl = document.getElementById("pt-dm-count");
const playerCountEl = document.getElementById("pt-player-count");
const btnClearChats = document.getElementById("pt-clear-chats");
const dialogRoot = document.getElementById("pt-dialog-root");

const sandbox = createBattlemapSandbox(
  document.getElementById("pt-battlemap"),
  {
    onSelectToken: (tk) => {
      selectedActorId = tk.id;
      renderActorStrip();
      renderActionDock();
      renderInitiativeBar();
    },
    onAoePlaced: ({ spell, origin, enemies, allies, sizePx, castLevel }) => {
      if (isSaveOnlyEffectSpell(spell)) {
        postSaveOnlyResolution({ spell, origin, targets: [...enemies, ...allies], sizePx, castLevel });
      } else {
        openCastRollModal({ spell, origin, enemies, allies, sizePx, castLevel });
      }
    },
    onLosChange: ({ blocked, caster, target }) => {
      const link = activeTethers.get(target.id);
      const sp = link?.spell || lastTetherSpell;
      if (!sp) return;
      const evName = blocked ? "onLosBreak" : "onLosRestore";
      pushCard({
        sender: "Spell Forge Monitor",
        eventName: evName,
        chatConfig: sp.events?.[evName]?.chat,
        vars: buildVars(sp, { caster, target }),
        meta: { spellId: sp.id, casterId: caster.id, targetId: target.id }
      });
      pushWhisper({
        title: blocked ? "Line of Sight Broken" : "Line of Sight Restored",
        body: `**${caster.name}** -> **${target.name}** (${sp.name}). Only the DM can override or sever this link.`,
        accentColor: blocked ? "#f59e0b" : "#10b981",
        badge: "DM ONLY"
      });
    }
  },
  {
    initialTokens: buildInitialRoster(),
    compactToolbar: true,
    showAllTargets: true,
    castLevel: 3,
    selectedActorId: "caster",
    wall: { x1: 278, y1: 60, x2: 278, y2: 375 }
  }
);

function getActiveActor() {
  return sandbox.getToken(selectedActorId) || sandbox.getToken("caster");
}

function getEffectiveSaveMod(tk, ability) {
  if (!tk) return 2;
  const ab = String(ability || "").toLowerCase();
  if (ab === "con" && Number.isFinite(Number(tk.conSaveMod))) return Number(tk.conSaveMod);
  return Number.isFinite(Number(tk.saveMod)) ? Number(tk.saveMod) : 2;
}

function buildVars(sp, extra = {}) {
  const caster = extra.caster || getActiveActor() || sandbox.getToken("caster");
  const target = extra.target || sandbox.getToken("goblin");
  const targets = extra.targets || (target ? [target] : []);
  const lvl = extra.castLevel ?? slotLevel;
  const maxTargets = sp?.mechanics ? calculateMaxTargets(sp.mechanics, lvl) : 1;
  const incoming = extra.incomingDamage ?? (Number(dmgInput.value) || 16);
  const transfer = sp?.mechanics ? calculateTransferDamage(sp.mechanics, incoming) : Math.floor(incoming * 0.5);
  return {
    caster: caster?.name || "Wizard",
    target: target?.name || "Target",
    targets: targets.map((t) => t?.name || "Target").join(", "),
    spell: sp?.name || "Spell",
    level: lvl,
    maxTargets,
    damage: extra.damage ?? sp?.mechanics?.defaultDamage ?? transfer,
    incomingDamage: incoming,
    transferDamage: transfer,
    damageType: extra.damageType || sp?.mechanics?.damageTransfer?.damageType || sp?.mechanics?.damageType || "necrotic",
    percent: sp?.mechanics?.damageTransfer?.percent ?? 50,
    duration: sp?.mechanics?.durationRounds
      ? `${sp.mechanics.durationRounds} rounds`
      : sp?.mechanics?.durationSeconds
        ? `${sp.mechanics.durationSeconds}s`
        : "instant",
    distance: caster && target ? `${Math.max(5, Math.round(Math.hypot(target.x - caster.x, target.y - caster.y) / 10) * 5)} ft` : "30 ft"
  };
}

// Unified Status Application & Removal Helpers
function applyStatusToToken({ targetId, spell, casterId, saveDc, castLevel, tag }) {
  const se = spell?.mechanics?.statusEffect;
  if (!se?.enabled || !se.id) return null;
  const effectTag = tag || statusTagFor(spell.id, casterId, targetId);

  sandbox.addTokenStatus(targetId, {
    id: se.id,
    label: se.label || se.id,
    spellId: spell.id,
    casterId,
    tag: effectTag,
    repeatSaveEndOfTurn: Boolean(se.repeatSaveEndOfTurn),
    repeatSaveAbility: se.repeatSaveAbility || spell.mechanics?.save?.ability || "wis",
    saveDc: Number(saveDc ?? spell.mechanics?.save?.defaultDc ?? 15)
  });

  if (se.id === "tethered" || spell.mechanics?.preset === "tether") {
    activeTethers.set(targetId, { spell, casterId, tag: effectTag });
    lastTetherSpell = spell;
  }

  if ((spell.mechanics?.acBonus || 0) > 0) {
    sandbox.setTokenAcBonus(targetId, spell.mechanics.acBonus);
  }

  // Record tag on caster's concentration entry so dropping concentration cleans up every target
  const conc = activeConcSpells.get(casterId);
  if (conc && conc.spell?.id === spell.id) {
    if (!conc.targetIds.includes(targetId)) conc.targetIds.push(targetId);
    if (!conc.tags.includes(effectTag)) conc.tags.push(effectTag);
  }

  if (se.persistVisualUntilBreak !== false) {
    sandbox.playEvent(spell, "onCast", {
      casterId,
      targetId,
      tag: effectTag,
      castLevel: castLevel ?? slotLevel
    });
  }

  return effectTag;
}

function freeTargetStatus(targetId, spellId, casterId = "caster") {
  const removed = sandbox.removeTokenStatus(targetId, (st) => st.spellId === spellId);
  const sp = spells.find((s) => s.id === spellId);

  for (const st of removed) {
    if (st.tag) sandbox.stopEffectTag(st.tag);
    if ((sp?.mechanics?.acBonus || 0) > 0) {
      sandbox.setTokenAcBonus(targetId, 0);
    }
  }
  const fallbackTag = statusTagFor(spellId, casterId, targetId);
  sandbox.stopEffectTag(fallbackTag);

  if (activeTethers.has(targetId) && activeTethers.get(targetId)?.spell?.id === spellId) {
    activeTethers.delete(targetId);
  }

  if (sp) {
    sandbox.playEvent(sp, "onEnd", {
      casterId,
      targetId,
      tag: `end:${spellId}:${targetId}:${Date.now()}`
    });
  }

  // Update matching resolution rows so both chats show FREED
  for (const entry of logEntries) {
    if (entry.kind === "resolution" && entry.resolution?.spellId === spellId) {
      for (const row of entry.resolution.targets || []) {
        if (row.tokenId === targetId && row.saveOutcome === "failed" && !row.broken) {
          row.broken = true;
          row.statusApplied = false;
        }
      }
    }
  }

  renderActorStrip();
  renderActionDock();
  return removed.length > 0;
}

// Concentration Helpers
function breakConcentration(casterId, reason = "dropped") {
  const entry = activeConcSpells.get(casterId);
  const caster = sandbox.getToken(casterId);
  if (!entry) {
    sandbox.clearTokenConcentration(casterId);
    renderActorStrip();
    return;
  }

  activeConcSpells.delete(casterId);
  sandbox.clearTokenConcentration(casterId);

  const sp = entry.spell;
  if (sp) {
    for (const tag of entry.tags || []) sandbox.stopEffectTag(tag);
    sandbox.stopEffectTag(`aura:${sp.id}:${casterId}`);
    sandbox.clearEffects(sp.id);

    for (const tid of entry.targetIds || []) {
      sandbox.removeTokenStatus(tid, (st) => st.spellId === sp.id);
      if ((sp.mechanics?.acBonus || 0) > 0) sandbox.setTokenAcBonus(tid, 0);
      if (activeTethers.get(tid)?.spell?.id === sp.id) activeTethers.delete(tid);
      // Mark rows broken cleanly
      for (const le of logEntries) {
        if (le.kind === "resolution" && le.resolution?.spellId === sp.id) {
          for (const row of le.resolution.targets || []) {
            if (row.tokenId === tid && row.saveOutcome === "failed") {
              row.broken = true;
              row.statusApplied = false;
            }
          }
        }
      }
    }
  }

  renderActorStrip();
  renderActionDock();
  if (caster && sp) {
    pushSystem(`${caster.name} ended concentration on ${sp.name} (${reason}).`, "warn");
  }
}

function startConcentration(casterId, spell, targetIds = [], tags = []) {
  if (!spell?.mechanics?.concentration) return;
  if (activeConcSpells.has(casterId)) {
    breakConcentration(casterId, "replaced by new concentration spell");
  }
  activeConcSpells.set(casterId, { spell, targetIds: [...targetIds], tags: [...tags] });
  sandbox.setTokenConcentration(casterId, spell);
  renderActorStrip();
}

// Unified Damage Application Pipeline (HP -> Tether Transfer -> Concentration Check)
function applyDamagePipeline(targetId, amount, damageType = "") {
  const amt = Math.max(0, Math.round(Number(amount) || 0));
  if (amt <= 0) return null;

  const updated = sandbox.damageToken(targetId, amt);
  if (!updated) return null;

  // 1. Check active Life Tether links where this damaged token is the tethered caster
  for (const [tetheredTargetId, link] of activeTethers.entries()) {
    if (link.casterId === targetId) {
      const sp = link.spell;
      const tToken = sandbox.getToken(tetheredTargetId);
      if (!tToken || !sp) continue;
      const transfer = sp.mechanics?.damageTransfer?.enabled
        ? calculateTransferDamage(sp.mechanics, amt)
        : Math.floor(amt * 0.5);
      const tType = sp.mechanics?.damageTransfer?.damageType || sp.mechanics?.damageType || "necrotic";
      sandbox.playEvent(sp, "onDamage", {
        casterId: targetId,
        targetId: tToken.id,
        tag: `transfer:${sp.id}:${tToken.id}:${Date.now()}`,
        damage: transfer,
        incomingDamage: amt,
        damageType: tType
      });
      pushCard({
        sender: updated.name,
        eventName: "onDamage",
        chatConfig: sp.events?.onDamage?.chat,
        vars: buildVars(sp, {
          caster: updated,
          target: tToken,
          incomingDamage: amt,
          damage: transfer,
          damageType: tType
        }),
        meta: {
          spellId: sp.id,
          casterId: updated.id,
          targetId: tToken.id,
          damage: transfer,
          damageType: tType
        }
      });
      pushWhisper({
        title: "Damage Transfer Pending",
        body: `**${updated.name}** took **${amt}** ${damageType || "damage"}. Apply **${transfer} ${tType}** to tethered **${tToken.name}**.`,
        accentColor: "#ef4444",
        badge: "DM ONLY"
      });
    }
  }

  // 2. Check active Concentration on the damaged token
  const conc = activeConcSpells.get(targetId);
  if (conc?.spell) {
    const dc = computeConcentrationDc(amt);
    pushConcentration({
      casterId: updated.id,
      casterName: updated.name,
      spellId: conc.spell.id,
      spellName: conc.spell.name,
      damage: amt,
      dc,
      status: "pending",
      rollTotal: null,
      rollDetail: ""
    });
  }

  renderActorStrip();
  renderInitiativeBar();
  return updated;
}

// Synchronized Dual Chat Store
function pushCard({ sender, eventName, chatConfig, vars, meta }) {
  if (!chatConfig || chatConfig.enabled === false) return;
  logEntries.push({
    kind: "card",
    sender: sender || vars?.caster || "Spell Forge",
    eventName,
    chatConfig: JSON.parse(JSON.stringify(chatConfig)),
    vars: { ...(vars || {}) },
    meta: { assetBasePath: "/assets/textures/", ...(meta || {}) },
    appliedBtns: new Set(),
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function pushResolution(resolution) {
  logEntries.push({
    kind: "resolution",
    sender: resolution.casterName || "Wizard",
    resolution: JSON.parse(JSON.stringify(resolution)),
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function pushConcentration(concData) {
  logEntries.push({
    kind: "concentration",
    sender: concData.casterName || "Caster",
    conc: { ...concData },
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function pushBreakSave(breakData) {
  logEntries.push({
    kind: "breaksave",
    sender: breakData.targetName || "Target",
    breakSave: { ...breakData },
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function pushAttack(atkData) {
  logEntries.push({
    kind: "attack",
    sender: atkData.attackerName || "Attacker",
    attack: JSON.parse(JSON.stringify(atkData)),
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function pushWhisper({ title, body, accentColor = "#f59e0b", badge = "DM ONLY" }) {
  logEntries.push({
    kind: "whisper",
    title,
    body,
    accentColor,
    badge,
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function pushSystem(text, tone = "", dmOnly = false) {
  logEntries.push({
    kind: "system",
    text,
    tone,
    dmOnly,
    timestamp: Date.now()
  });
  trimAndRenderChats();
}

function trimAndRenderChats() {
  if (logEntries.length > 90) logEntries = logEntries.slice(-90);
  renderDualChats();
}

function renderEntryHtml(entry, entryIdx, viewRole) {
  const isGM = viewRole === "gm";
  if (entry.kind === "whisper") {
    if (!isGM) return "";
    return `
      <div class="chat-entry" data-entry-idx="${entryIdx}">
        ${renderWhisperCardHtml({
          title: entry.title,
          body: entry.body,
          accentColor: entry.accentColor,
          badge: entry.badge || "DM ONLY"
        })}
      </div>
    `;
  }

  if (entry.kind === "system") {
    if (entry.dmOnly && !isGM) return "";
    return `
      <div class="chat-entry-system ${escHtml(entry.tone || "")}">
        <span>${escHtml(entry.text)}</span>
        <span class="dim mono">${formatTime(entry.timestamp)}</span>
      </div>
    `;
  }

  if (entry.kind === "concentration") {
    return `
      <div class="chat-entry" data-entry-idx="${entryIdx}">
        <div class="chat-entry-meta">
          <span class="chat-entry-sender">${escHtml(entry.sender)}</span>
          <span class="mono">Concentration | ${formatTime(entry.timestamp)}</span>
        </div>
        ${renderConcentrationCheckHtml({ ...entry.conc, viewRole, isGM })}
      </div>
    `;
  }

  if (entry.kind === "breaksave") {
    return `
      <div class="chat-entry" data-entry-idx="${entryIdx}">
        <div class="chat-entry-meta">
          <span class="chat-entry-sender">${escHtml(entry.sender)}</span>
          <span class="mono">Break Save | ${formatTime(entry.timestamp)}</span>
        </div>
        ${renderBreakSaveCardHtml({ ...entry.breakSave, viewRole, isGM })}
      </div>
    `;
  }

  if (entry.kind === "attack") {
    return `
      <div class="chat-entry" data-entry-idx="${entryIdx}">
        <div class="chat-entry-meta">
          <span class="chat-entry-sender">${escHtml(entry.sender)}</span>
          <span class="mono">${entry.attack.isSpell ? "Spell Attack" : "Weapon Attack"} | ${formatTime(entry.timestamp)}</span>
        </div>
        ${renderAttackCardHtml({ ...entry.attack, viewRole, isGM })}
      </div>
    `;
  }

  if (entry.kind === "resolution") {
    const html = renderResolutionCardHtml(entry.resolution, {
      viewRole,
      showDmBadges: isGM,
      assetBasePath: "/assets/textures/"
    });
    return `
      <div class="chat-entry" data-entry-idx="${entryIdx}">
        <div class="chat-entry-meta">
          <span class="chat-entry-sender">${escHtml(entry.sender || "Wizard")}</span>
          <span class="mono">${entry.resolution.isSaveOnly ? "Condition" : entry.resolution.isHealing ? "Healing" : "Resolution"} | ${formatTime(entry.timestamp)}</span>
        </div>
        ${html}
      </div>
    `;
  }

  const cardHtml = renderChatCardHtml(entry.chatConfig, entry.vars || {}, entry.meta || {}, {
    isGM,
    viewRole
  });
  return `
    <div class="chat-entry" data-entry-idx="${entryIdx}">
      <div class="chat-entry-meta">
        <span class="chat-entry-sender">${escHtml(entry.sender || "Spell Forge")}</span>
        <span class="mono">${escHtml(entry.eventName || "")} | ${formatTime(entry.timestamp)}</span>
      </div>
      ${cardHtml}
    </div>
  `;
}

function rollBreakSaveCheck({ targetId, spellId, casterId = "caster", ability = "wis", dc = 15, breakSaveObj = null }) {
  const tk = sandbox.getToken(targetId);
  if (!tk) return;
  const mod = getEffectiveSaveMod(tk, ability);
  const blessedBonus = sandbox.hasTokenStatus(targetId, "blessed") ? (1 + Math.floor(Math.random() * 4)) : 0;
  const d20 = 1 + Math.floor(Math.random() * 20);
  const total = d20 + mod + blessedBonus;
  const detail = `d20:${d20} ${formatSigned(mod)}${blessedBonus ? ` +1d4(${blessedBonus})` : ""}`;
  const freed = total >= Number(dc || 15);

  if (breakSaveObj) {
    breakSaveObj.rollTotal = total;
    breakSaveObj.rollDetail = detail;
    breakSaveObj.status = freed ? "freed" : "still";
  }

  if (freed) {
    freeTargetStatus(targetId, spellId, casterId);
    sandbox.setHud(`${tk.name} broke free (${total} vs DC ${dc})!`, "ok");
  } else {
    sandbox.setHud(`${tk.name} failed break save (${total} vs DC ${dc})`, "warn");
  }
  renderDualChats();
}

function bindChatHandlers(scrollEl, viewRole) {
  const isGM = viewRole === "gm";
  scrollEl.querySelectorAll(".chat-entry").forEach((entryEl) => {
    const entry = logEntries[Number(entryEl.dataset.entryIdx)];
    if (!entry || entry.kind !== "card" || !entry.appliedBtns?.size) return;
    entryEl.querySelectorAll(".sf-chat-btn").forEach((btn, idx) => {
      const key = btn.dataset.sfBtnId || String(idx);
      if (entry.appliedBtns.has(key)) {
        btn.disabled = true;
        btn.classList.add("sf-btn-disabled");
        const label = btn.textContent?.trim() || "Applied";
        if (!label.endsWith("(Applied)")) btn.textContent = `${label} (Applied)`;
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
      const entry = entryIdx >= 0 ? logEntries[entryIdx] : null;
      if (!entry) return;

      if (action === "rollConcentration" && entry.kind === "concentration") {
        handleConcentrationRoll(entry.conc);
        return;
      }

      if (action === "rollBreakSave") {
        const tid = btn.dataset.sfTargetId || "";
        const sid = btn.dataset.sfSpellId || "";
        const cid = btn.dataset.sfCasterId || "caster";
        const ab = btn.dataset.sfAbility || "wis";
        const dc = Number(btn.dataset.sfDc || 15);
        rollBreakSaveCheck({
          targetId: tid,
          spellId: sid,
          casterId: cid,
          ability: ab,
          dc,
          breakSaveObj: entry.kind === "breaksave" ? entry.breakSave : null
        });
        return;
      }

      if (action === "removeTargetStatus") {
        if (!isGM) return;
        const tid = btn.dataset.sfTargetId || "";
        const sid = btn.dataset.sfSpellId || "";
        const cid = btn.dataset.sfCasterId || "caster";
        freeTargetStatus(tid, sid, cid);
        renderDualChats();
        return;
      }

      if (action === "applyAttackDamage" && entry.kind === "attack") {
        if (!isGM || entry.attack.applied || !entry.attack.attackRoll?.hit) return;
        entry.attack.applied = true;
        const atk = entry.attack;
        applyDamagePipeline(atk.targetId, atk.damageTotal, atk.damageType);
        renderDualChats();
        return;
      }

      if (entry.kind === "resolution") {
        handleResolutionAction({
          action,
          resolution: entry.resolution,
          targetId: btn.dataset.sfTargetId || "",
          mode: btn.dataset.sfMode || "",
          spellId: btn.dataset.sfSpellId || entry.resolution?.spellId || "",
          viewRole
        });
        return;
      }

      if (entry.kind === "card") {
        if (action === "applyDamage") {
          const btnIdx = Array.from(entryEl.querySelectorAll(".sf-chat-btn")).indexOf(btn);
          const key = btn.dataset.sfBtnId || String(btnIdx);
          entry.appliedBtns.add(key);
        }
        handleStandardAction({
          action,
          spellId: btn.dataset.sfSpellId || "",
          casterId: btn.dataset.sfCasterId || "caster",
          targetId: btn.dataset.sfTargetId || "",
          damage: Number(btn.dataset.sfDamage || 0),
          damageType: btn.dataset.sfDamageType || "",
          eventName: btn.dataset.sfEvent || ""
        });
        renderDualChats();
      }
    });
  });
}

function renderDualChats() {
  const dmHtml = logEntries.map((e, i) => renderEntryHtml(e, i, "gm")).filter(Boolean);
  const playerHtml = logEntries.map((e, i) => renderEntryHtml(e, i, "player")).filter(Boolean);

  dmCountEl.textContent = String(dmHtml.length);
  playerCountEl.textContent = String(playerHtml.length);

  dmScrollEl.innerHTML = dmHtml.length
    ? dmHtml.join("")
    : `<div class="empty-state">Select a hero or monster and cast spells or roll attacks.</div>`;

  playerScrollEl.innerHTML = playerHtml.length
    ? playerHtml.join("")
    : `<div class="empty-state">Player view mirrors public rolls, ally saves, and concentration checks.</div>`;

  bindChatHandlers(dmScrollEl, "gm");
  bindChatHandlers(playerScrollEl, "player");

  dmScrollEl.scrollTop = dmScrollEl.scrollHeight;
  playerScrollEl.scrollTop = playerScrollEl.scrollHeight;
}

function handleConcentrationRoll(conc) {
  if (!conc || conc.status !== "pending") return;
  const caster = sandbox.getToken(conc.casterId);
  const mod = getEffectiveSaveMod(caster, "con");
  const blessedBonus = sandbox.hasTokenStatus(conc.casterId, "blessed") ? (1 + Math.floor(Math.random() * 4)) : 0;
  const d20 = 1 + Math.floor(Math.random() * 20);
  const total = d20 + mod + blessedBonus;
  conc.rollTotal = total;
  conc.rollDetail = `d20:${d20} ${formatSigned(mod)}${blessedBonus ? ` +1d4(${blessedBonus})` : ""}`;
  if (total >= conc.dc) {
    conc.status = "held";
    sandbox.setHud(`${conc.casterName} held concentration on ${conc.spellName} (${total} vs DC ${conc.dc})`, "ok");
  } else {
    conc.status = "broken";
    breakConcentration(conc.casterId, `failed DC ${conc.dc} CON save`);
    sandbox.setHud(`${conc.casterName} lost concentration on ${conc.spellName}!`, "bad");
  }
  renderDualChats();
}

function handleStandardAction({ action, spellId, casterId, targetId, damage, damageType, eventName }) {
  const sp = spells.find((s) => s.id === spellId) || lastTetherSpell;
  const caster = sandbox.getToken(casterId) || sandbox.getToken("caster");

  if (action === "applyDamage") {
    const amt = damage > 0 ? damage : sp?.mechanics?.defaultDamage || 8;
    const updated = applyDamagePipeline(targetId, amt, damageType);
    if (sp) {
      sandbox.playEvent(sp, "onDamage", {
        casterId: caster?.id || "caster",
        targetId,
        tag: `dmg:${Date.now()}:${targetId}`,
        damage: amt,
        damageType
      });
    }
    pushSystem(
      `Applied ${amt} ${damageType || "damage"} to ${updated?.name || targetId} (HP: ${updated?.hp ?? "?"}/${updated?.maxHp ?? "?"}).`,
      "danger"
    );
  } else if (action === "breakEffect") {
    if (sp && activeConcSpells.get(casterId)?.spell?.id === sp.id) {
      breakConcentration(casterId, "ended by chat button");
    } else if (sp) {
      freeTargetStatus(targetId, sp.id, casterId);
      sandbox.clearEffects(sp.id);
    }
    pushSystem(`Ended active effect for ${sp?.name || spellId}.`, "warn");
  } else if (action === "allowLos") {
    sandbox.clearLosOverride(targetId);
    pushSystem(`DM allowed line of sight override for ${sandbox.getToken(targetId)?.name || targetId}.`, "success");
  } else if (action === "triggerEvent" && eventName && sp) {
    sandbox.playEvent(sp, eventName, { casterId: caster?.id || "caster", targetId: targetId || "caster" });
    pushCard({
      sender: caster?.name || "Wizard",
      eventName,
      chatConfig: sp.events?.[eventName]?.chat,
      vars: buildVars(sp, { caster, target: sandbox.getToken(targetId), damage, damageType }),
      meta: { spellId: sp.id, casterId: caster?.id || "caster", targetId, damage, damageType }
    });
  }
}

function handleResolutionAction({ action, resolution, targetId, mode, spellId, viewRole }) {
  if (!resolution || !Array.isArray(resolution.targets)) return;
  const sp = spells.find((s) => s.id === spellId);
  const caster = sandbox.getToken(resolution.casterId) || sandbox.getToken("caster");
  const isHealing = Boolean(resolution.isHealing);
  const isSaveOnly = Boolean(resolution.isSaveOnly);

  function rollOneSave(t) {
    if (!t || t.saveOutcome !== "pending" || isHealing) return false;
    if (viewRole === "player" && !t.isAlly) return false;
    const tk = sandbox.getToken(t.tokenId);
    const mod = getEffectiveSaveMod(tk, resolution.saveAbility);
    const blessedBonus = sandbox.hasTokenStatus(t.tokenId, "blessed") ? (1 + Math.floor(Math.random() * 4)) : 0;
    const d20 = 1 + Math.floor(Math.random() * 20);
    const total = d20 + mod + blessedBonus;
    const dc = Number(resolution.saveDc || 15);
    t.saveRollTotal = total;
    t.saveRollDetail = `d20:${d20} ${formatSigned(mod)}${blessedBonus ? ` +1d4(${blessedBonus})` : ""}`;
    t.saveOutcome = total >= dc ? "saved" : "failed";

    if (t.saveOutcome === "failed") {
      if (resolution.applyDisadvantageOnFail) {
        sandbox.addTokenStatus(t.tokenId, {
          id: "disadvantage",
          label: "Disadvantage",
          spellId: sp?.id || spellId,
          casterId: caster?.id || "caster",
          tag: "",
          repeatSaveEndOfTurn: false,
          saveDc: dc
        });
      }
      if (isSaveOnly && sp?.mechanics?.statusEffect?.enabled) {
        applyStatusToToken({
          targetId: t.tokenId,
          spell: sp,
          casterId: caster?.id || "caster",
          saveDc: dc,
          castLevel: resolution.castLevel
        });
        t.statusApplied = true;
      }
      renderActorStrip();
      renderActionDock();
    }

    if (!isSaveOnly) {
      t.calculatedDamage = computeTargetDamage({
        totalDamage: resolution.rollTotal,
        saveOutcome: t.saveOutcome,
        halfOnSave: resolution.halfOnSave !== false,
        protection: t.protection || "none"
      });
    }
    return true;
  }

  function applyOneTarget(t, amtVal) {
    // Hard Fireball Sculpt Spells safety guard: sculpted allies NEVER take damage!
    if (!t || t.applied || t.protection === "sculpt" || isSaveOnly) return;
    const amt = Math.max(0, Math.round(Number(amtVal) || 0));
    t.applied = true;
    t.appliedDamage = amt;
    if (amt <= 0) return;

    if (isHealing) {
      sandbox.healToken(t.tokenId, amt);
      renderActorStrip();
      renderInitiativeBar();
    } else {
      applyDamagePipeline(t.tokenId, amt, resolution.damageType);
      if (sp) {
        sandbox.playEvent(sp, "onDamage", {
          casterId: caster?.id || "caster",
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
    if (rollOneSave(t)) renderDualChats();
  } else if (action === "rollAllSaves") {
    if (viewRole !== "gm") return;
    let rolled = 0;
    for (const t of resolution.targets) if (rollOneSave(t)) rolled += 1;
    if (rolled > 0) renderDualChats();
  } else if (action === "applyTargetDamage") {
    if (viewRole !== "gm") return;
    const t = resolution.targets.find((item) => item.tokenId === targetId);
    if (t && !t.applied && t.protection !== "sculpt") {
      const baseDmg = resolution.isMultiHit ? (Number(t.calculatedDamage) || 0) : (Number(resolution.rollTotal) || 0);
      let amt = t.calculatedDamage;
      if (mode === "full") amt = baseDmg;
      else if (mode === "half") amt = Math.floor(baseDmg / 2);
      else if (mode === "skip") amt = 0;
      applyOneTarget(t, amt);
      renderDualChats();
    }
  } else if (action === "applyAllDamage") {
    if (viewRole !== "gm" || isSaveOnly) return;
    for (const t of resolution.targets) {
      if (!t.applied && t.protection !== "sculpt") applyOneTarget(t, t.calculatedDamage);
    }
    renderDualChats();
    const hits = resolution.targets.filter((t) => t.protection !== "sculpt" && (t.appliedDamage || 0) > 0).length;
    sandbox.setHud(
      isHealing
        ? `Healed ${hits} ally/allies with ${resolution.spellName}`
        : `Applied ${resolution.spellName} damage to ${hits} target(s)`,
      isHealing ? "ok" : "bad"
    );
  }
}

// Weapon / Spell Attack Execution (with real 5e Advantage/Disadvantage/Bless/Paralyzed/Guided math!)
function executeAttackRoll({ attacker, target, attack, spell = null, castLevel = slotLevel }) {
  const isMelee = (spell?.mechanics?.attackRoll?.type || attack?.type) === "melee";
  const effectiveAc = (Number(target.ac) || 10) + (Number(target.acBonus) || 0);
  const toHit = spell
    ? Number(spell.mechanics?.attackRoll?.bonus ?? attacker.spellAttackBonus ?? 7)
    : Number(attack.toHit ?? 0);
  const baseFormula = spell
    ? computeUpcastFormula(spell.mechanics.dice, spell.mechanics.baseLevel ?? spell.level ?? 1, castLevel) || spell.mechanics.dice.formula
    : attack.damageFormula;
  const dmgType = spell
    ? (spell.mechanics?.dice?.damageType || spell.mechanics?.damageType || "radiant")
    : (attack.damageType || "slashing");

  const hasDisadv = Boolean(
    attacker.disadvantaged ||
    sandbox.hasTokenStatus(attacker.id, "disadvantage") ||
    sandbox.hasTokenStatus(attacker.id, "restrained")
  );
  const targetParalyzed = sandbox.hasTokenStatus(target.id, "paralyzed");
  const targetRestrained = sandbox.hasTokenStatus(target.id, "restrained");
  const targetGuided = sandbox.hasTokenStatus(target.id, "guided");
  const hasAdv = targetParalyzed || targetRestrained || targetGuided;

  const atkRoll = rollAttackRoll({
    toHit,
    targetAc: effectiveAc,
    advantage: hasAdv,
    disadvantage: hasDisadv
  });

  // Bless +1d4 attack bonus
  const attackerBlessed = sandbox.hasTokenStatus(attacker.id, "blessed");
  if (attackerBlessed) {
    const b = 1 + Math.floor(Math.random() * 4);
    atkRoll.total += b;
    atkRoll.detail = `${atkRoll.detail} +1d4(${b})`;
    if (!atkRoll.fumble && !atkRoll.crit) {
      atkRoll.hit = atkRoll.total >= effectiveAc;
    }
  }

  // Paralyzed auto-crit on melee hit
  if (atkRoll.hit && targetParalyzed && isMelee) {
    atkRoll.crit = true;
  }

  // Consume one-shot attack modifiers
  if (sandbox.hasTokenStatus(attacker.id, "disadvantage")) {
    sandbox.removeTokenStatus(attacker.id, "disadvantage");
    sandbox.setTokenDisadvantage(attacker.id, false);
  }
  if (targetGuided) {
    freeTargetStatus(target.id, "guiding-bolt", attacker.id);
    sandbox.removeTokenStatus(target.id, "guided");
  }

  const finalFormula = atkRoll.crit ? doubleDiceFormulaForCrit(baseFormula) : baseFormula;
  const dmgRoll = atkRoll.hit ? rollDiceFormula(finalFormula) : { total: 0, breakdown: "" };

  const stub = spell || createAttackSpellStub(attack);
  sandbox.playEvent(stub, "onCast", {
    casterId: attacker.id,
    targetId: target.id,
    tag: `atk:${attacker.id}:${Date.now()}`,
    castLevel,
    damage: dmgRoll.total,
    damageType: dmgType
  });

  if (atkRoll.hit && spell?.mechanics?.statusEffect?.enabled && spell.mechanics.statusEffect.applyOn === "hit") {
    applyStatusToToken({
      targetId: target.id,
      spell,
      casterId: attacker.id,
      castLevel
    });
  }

  if (spell?.mechanics?.concentration && atkRoll.hit) {
    const tag = statusTagFor(spell.id, attacker.id, target.id);
    startConcentration(attacker.id, spell, [target.id], [tag]);
    if (spell.mechanics?.preset === "tether") {
      activeTethers.set(target.id, { spell, casterId: attacker.id, tag });
      applyStatusToToken({ targetId: target.id, spell, casterId: attacker.id, castLevel, tag });
    }
  }

  renderActorStrip();
  pushAttack({
    attackerId: attacker.id,
    attackerName: attacker.name,
    targetId: target.id,
    targetName: target.name,
    actionName: spell ? spell.name : attack.name,
    attackRoll: atkRoll,
    damageFormula: finalFormula,
    damageTotal: dmgRoll.total,
    damageBreakdown: dmgRoll.breakdown || "",
    damageType: dmgType,
    isSpell: Boolean(spell),
    applied: false
  });

  sandbox.setHud(
    `${attacker.name} ${spell ? spell.name : attack.name} vs ${target.name} (AC ${effectiveAc}): ${atkRoll.crit ? "CRIT!" : atkRoll.hit ? `HIT (${dmgRoll.total})` : "MISS"}`,
    atkRoll.hit ? "ok" : "warn"
  );
}

// Save-Only Resolution Helper (Hold Person, Web, Life Tether)
function postSaveOnlyResolution({ spell, origin, targets, sizePx = 0, castLevel }) {
  const m = spell.mechanics || {};
  const caster = getActiveActor() || sandbox.getToken("caster");
  const se = m.statusEffect || {};
  const saveCfg = m.save || { enabled: true, ability: "wis", defaultDc: 15 };
  const saveDc = Number(saveCfg.defaultDc || 15);

  if (m.concentration) {
    startConcentration(caster.id, spell, targets.map((t) => t.id), []);
  }

  if (m.aoe?.enabled && origin) {
    sandbox.playEvent(spell, "onCast", {
      casterId: caster.id,
      casterPos: { x: caster.x, y: caster.y },
      targetPos: origin,
      aoeRadiusPx: sizePx > 0 ? sizePx : undefined,
      tag: `aoe:${spell.id}:${Date.now()}`,
      castLevel
    });
  }

  pushResolution({
    spellId: spell.id,
    spellName: spell.name,
    accentColor: spell.events?.onCast?.chat?.accentColor || m.aoe?.color || "#a855f7",
    icon: spell.events?.onCast?.chat?.icon || "",
    castLevel,
    casterId: caster.id,
    casterName: caster.name,
    rollFormula: "",
    rollTotal: 0,
    rollBreakdown: "",
    damageType: "",
    saveAbility: saveCfg.ability || "wis",
    saveDc,
    halfOnSave: false,
    protectionMode: "none",
    isSaveOnly: true,
    statusId: se.id || "",
    statusLabel: se.label || se.id || "Affected",
    repeatSaveEndOfTurn: Boolean(se.repeatSaveEndOfTurn),
    repeatSaveAbility: se.repeatSaveAbility || saveCfg.ability || "wis",
    targets: targets.map((tk) => ({
      tokenId: tk.id,
      name: tk.name,
      isAlly: Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster" || tk.disposition === "friendly"),
      protection: "none",
      saveOutcome: "pending",
      saveRollTotal: null,
      saveRollDetail: null,
      calculatedDamage: 0,
      applied: false,
      appliedDamage: null,
      statusApplied: false,
      broken: false
    }))
  });

  renderActorStrip();
  sandbox.setHud(`Cast ${spell.name}: roll ${saveCfg.ability.toUpperCase()} DC ${saveDc} save(s)`, "warn");
}

// Cast & Roll Modal (AoE Sculpt/Careful, Multi-Hit Allocation, Multi-Target Review, Cantrip Tier 1, Healing, Phrase Reroll)
function openCastRollModal({ spell, origin, enemies = [], allies = [], allocations = null, sizePx = 0, castLevel }) {
  if (!spell) return;
  const m = spell.mechanics || {};
  const isHealing = Boolean(m.healing?.enabled);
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
  let selectedLevel = isCantrip ? 0 : Math.max(baseLevel, Number(castLevel || baseLevel));
  let formula = computeUpcastFormula(diceCfg, baseLevel, selectedLevel) || diceCfg.formula || (isCantrip ? "1d4" : "8d6");
  let saveDc = Number(saveCfg.defaultDc || 15);
  let protectionMode = "none";
  const protectedIds = new Set();
  const hasPool = Boolean(m.phrasePool?.enabled);
  let lastPickedPhrase = "";
  let phrase = hasPool ? (pickRandomPhrase(m.phrasePool, { lastPhrase: lastPickedPhrase }) || "") : "";
  lastPickedPhrase = phrase;

  const allAllies = allies || [];
  const allEnemies = enemies || [];
  const allCandidates = [...allEnemies, ...allAllies];
  const selectedIds = new Set(allCandidates.map((t) => t.id));
  const caster = getActiveActor() || sandbox.getToken("caster");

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
    return sandbox.getTokens().filter((tk) => {
      if (!tk || tk.id === caster?.id && filter !== "self" && filter !== "ally" && filter !== "any") return false;
      const isAllyTk = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster" || tk.disposition === "friendly");
      if (filter === "enemy" && isAllyTk) return false;
      if (filter === "ally" && !isAllyTk) return false;
      return !allocMap.has(tk.id);
    });
  }

  const ffOptions = [{ value: "none", label: "None (All targets affected)" }];
  if (!isHealing && ffCfg.allowSculptSpells) {
    ffOptions.push({ value: "sculpt", label: "Sculpt Spells - Allies take 0 damage (Evocation Wizard)" });
  }
  if (!isHealing && ffCfg.allowCarefulSpell) {
    ffOptions.push({ value: "careful", label: "Careful Spell - Allies auto-save for half damage (Sorcerer)" });
  }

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
          const label = isMultiHit
            ? `Tier ${tier + 1} (${tHits} ${tHits === 1 ? unitLabel : `${unitLabel}s`}, ${tFormula})`
            : `Tier ${tier + 1} (${tFormula})`;
          return { value: tier, label };
        })
      : Array.from({ length: 10 - baseLevel }, (_, i) => {
          const lvl = baseLevel + i;
          const lHits = isMultiHit ? calculateHitCount(m, lvl) : 0;
          return {
            value: lvl,
            label: isMultiHit ? `Level ${lvl} (${lHits} ${lHits === 1 ? unitLabel : `${unitLabel}s`})` : `Level ${lvl}`
          };
        });

    const rollBtnLabel = isHealing
      ? "Roll Healing"
      : isMultiAttack
        ? `Roll ${totalAllocated} ${totalAllocated === 1 ? unitLabel : `${unitLabel}s`}`
        : isMultiHit
          ? `Fire ${totalAllocated} ${totalAllocated === 1 ? unitLabel : `${unitLabel}s`}`
          : "Roll Damage";

    dialogRoot.innerHTML = `
      <div class="modal-backdrop" id="cr-backdrop">
        <div class="modal" style="max-width:500px;" role="dialog" aria-modal="true">
          <div class="modal-header">
            <span class="modal-title">${isHealing ? "Cast &amp; Heal" : "Cast &amp; Roll"}: ${escHtml(spell.name)}</span>
            <button id="cr-close" class="btn btn-ghost btn-xs" type="button">Cancel</button>
          </div>
          <div class="modal-body">
            <div class="roll-preview-bar">
              ${
                isMultiHit
                  ? `<span>Allocated: <strong>${totalAllocated} / ${hitBudget}</strong> ${escHtml(pluralUnit)}</span>
                     <span>${isMultiAttack ? `Spell Atk +${m.attackRoll?.bonus ?? 7}` : "Auto-Hit"}</span>`
                  : `<span>Enemies: <strong>${allEnemies.length}</strong> | Allies: <strong style="color:#245f73">${allAllies.length}</strong></span>
                     <span>${sizePx > 0 ? `${Math.round(sizePx / 10)} ft ${escHtml(m.aoe?.shape || "sphere")}` : isHealing ? "Healing" : m.autoHit ? "Auto-Hit" : "Multi-Target"}</span>`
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
                    <input id="cr-dc" type="number" min="1" max="30" value="${saveDc}" ${!isHealing && saveCfg.enabled && !m.autoHit && !isMultiAttack ? "" : "disabled"} />
                  </div>
                `
              }
              <div class="field field-full">
                <label class="field-label">${isHealing ? "Healing Formula" : `${isMultiHit ? `Per-${unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1)} ` : ""}Damage Formula (${escHtml(diceCfg.damageType || m.damageType || "fire")})`}</label>
                <input id="cr-formula" class="mono" type="text" value="${escHtml(formula)}" />
              </div>
              ${
                hasPool
                  ? `
                  <div class="field field-full">
                    <label class="field-label">Thrown Insult / Phrase</label>
                    <div style="display:flex;gap:5px;align-items:center;">
                      <input id="cr-phrase" name="phrase" type="text" value="${escHtml(phrase)}" placeholder="Type or reroll an insult..." style="flex:1 1 auto;min-width:0;font-family:var(--font-serif);" />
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
                              const effAc = (Number(tk.ac) || 10) + (Number(tk.acBonus) || 0);
                              const maxForRow = allowDupTargets ? hitBudget : 1;
                              const plusDisabled = totalAllocated >= hitBudget || cnt >= maxForRow;
                              return `
                                <div class="ally-check-row" style="justify-content:space-between;gap:8px;">
                                  <span style="display:flex;align-items:center;gap:6px;min-width:0;">
                                    <strong style="font-size:12px;">${escHtml(tk.name)}</strong>
                                    <span class="pill ${isAllyTk ? "pill-cyan" : "pill-amber"}">${isMultiAttack ? `AC ${effAc} | ` : ""}${tk.hp}/${tk.maxHp}</span>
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
                    <div class="ally-check-list">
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
                    <span class="field-val">${protectionMode === "none" ? "" : `Max ${limit} ally/allies`}</span>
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
                    : `<div class="dim" style="font-size:11px;padding:2px 4px;">No allies inside this AoE.</div>`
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
    dialogRoot.querySelector("#cr-backdrop")?.addEventListener("click", (e) => { if (e.target.id === "cr-backdrop") close(); });
    dialogRoot.querySelector("#cr-close")?.addEventListener("click", close);
    dialogRoot.querySelector("#cr-cancel")?.addEventListener("click", close);

    dialogRoot.querySelector("#cr-level")?.addEventListener("change", (e) => {
      selectedLevel = Number(e.target.value);
      if (!Number.isFinite(selectedLevel)) selectedLevel = baseLevel;
      formula = computeUpcastFormula(diceCfg, baseLevel, selectedLevel) || diceCfg.formula || formula;
      if (isMultiHit) {
        trimAllocationsToBudget();
      }
      const lim = getLimit();
      if (protectedIds.size > lim) {
        const keep = Array.from(protectedIds).slice(0, lim);
        protectedIds.clear();
        for (const id of keep) protectedIds.add(id);
      }
      renderModal();
    });
    dialogRoot.querySelector("#cr-roll-mode")?.addEventListener("change", (e) => {
      rollMode = e.target.value === "singleShared" ? "singleShared" : "perHit";
    });
    dialogRoot.querySelector("#cr-dc")?.addEventListener("input", (e) => { saveDc = Math.max(1, Math.min(30, Number(e.target.value) || 15)); });
    dialogRoot.querySelector("#cr-formula")?.addEventListener("input", (e) => { formula = e.target.value; });
    dialogRoot.querySelector("#cr-phrase")?.addEventListener("input", (e) => { phrase = e.target.value; });
    dialogRoot.querySelector("#cr-reroll-phrase")?.addEventListener("click", () => {
      const next = pickRandomPhrase(m.phrasePool, { lastPhrase: phrase || lastPickedPhrase });
      if (next) {
        phrase = next;
        lastPickedPhrase = next;
        const pInp = dialogRoot.querySelector("#cr-phrase");
        if (pInp) pInp.value = next;
      }
    });

    // Multi-hit stepper & add target bindings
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

    dialogRoot.querySelectorAll("[data-review-id]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) selectedIds.add(cb.dataset.reviewId);
        else selectedIds.delete(cb.dataset.reviewId);
        renderModal();
      });
    });
    dialogRoot.querySelector("#cr-ff-mode")?.addEventListener("change", (e) => {
      protectionMode = e.target.value;
      protectedIds.clear();
      if (protectionMode !== "none") {
        for (const a of allAllies.slice(0, getLimit())) protectedIds.add(a.id);
      }
      renderModal();
    });
    dialogRoot.querySelectorAll("[data-ally-id]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.dataset.allyId;
        if (cb.checked) {
          if (protectionMode === "none" && ffCfg.allowSculptSpells) protectionMode = "sculpt";
          else if (protectionMode === "none" && ffCfg.allowCarefulSpell) protectionMode = "careful";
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
      const dmgType = isHealing ? "healing" : (diceCfg.damageType || m.damageType || "fire");

      // Multi-hit firing pipeline (Magic Missile, Scorching Ray, Eldritch Blast)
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
            casterId: caster.id,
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
          const toHit = Number(m.attackRoll?.bonus ?? caster.spellAttackBonus ?? 7);
          const isMelee = m.attackRoll?.type === "melee";
          const resTargets = [];
          let grandTotal = 0;
          let hitsLanded = 0;
          let totalShots = 0;

          for (const entry of allocList) {
            const tk = entry.token;
            const isAllyTk = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster" || tk.disposition === "friendly");
            const effAc = (Number(tk.ac) || 10) + (Number(tk.acBonus) || 0);
            const attackHits = [];
            let targetSubtotal = 0;
            let targetHits = 0;

            for (let i = 0; i < entry.count; i++) {
              totalShots += 1;
              const hasDisadv = Boolean(
                caster.disadvantaged ||
                sandbox.hasTokenStatus(caster.id, "disadvantage") ||
                sandbox.hasTokenStatus(caster.id, "restrained")
              );
              const targetParalyzed = sandbox.hasTokenStatus(tk.id, "paralyzed");
              const targetRestrained = sandbox.hasTokenStatus(tk.id, "restrained");
              const targetGuided = sandbox.hasTokenStatus(tk.id, "guided");
              const hasAdv = targetParalyzed || targetRestrained || targetGuided;

              const atkRoll = rollAttackRoll({
                toHit,
                targetAc: effAc,
                advantage: hasAdv,
                disadvantage: hasDisadv
              });

              if (sandbox.hasTokenStatus(caster.id, "blessed")) {
                const b = 1 + Math.floor(Math.random() * 4);
                atkRoll.total += b;
                atkRoll.detail = `${atkRoll.detail} +1d4(${b})`;
                if (!atkRoll.fumble && !atkRoll.crit) atkRoll.hit = atkRoll.total >= effAc;
              }
              if (atkRoll.hit && targetParalyzed && isMelee) atkRoll.crit = true;

              if (sandbox.hasTokenStatus(caster.id, "disadvantage")) {
                sandbox.removeTokenStatus(caster.id, "disadvantage");
                sandbox.setTokenDisadvantage(caster.id, false);
              }
              if (targetGuided) {
                freeTargetStatus(tk.id, "guiding-bolt", caster.id);
                sandbox.removeTokenStatus(tk.id, "guided");
              }

              let dmgVal = 0;
              if (atkRoll.hit) {
                const fUse = atkRoll.crit ? doubleDiceFormulaForCrit(safeFormula) : safeFormula;
                try {
                  dmgVal = rollDiceFormula(fUse).total;
                } catch (err) {
                  showToast(`Invalid formula: ${err.message}`, "error");
                  return;
                }
                targetHits += 1;
                hitsLanded += 1;
                targetSubtotal += dmgVal;
              }
              attackHits.push({
                hit: Boolean(atkRoll.hit),
                crit: Boolean(atkRoll.crit),
                damage: dmgVal
              });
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

          pushResolution({
            spellId: spell.id,
            spellName: spell.name,
            accentColor: spell.events?.onCast?.chat?.accentColor || m.aoe?.color || "#f97316",
            icon: spell.events?.onCast?.chat?.icon || "",
            castLevel: selectedLevel,
            casterId: caster.id,
            casterName: caster.name,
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
            isHealing: false,
            targets: resTargets
          });

          renderActorStrip();
          close();
          sandbox.setHud(`${spell.name}: ${hitsLanded}/${totalShots} hit for ${grandTotal} ${dmgType}`, hitsLanded > 0 ? "ok" : "warn");
          return;
        }

        // Auto-hit multi-hit (Magic Missile)
        let multiRes;
        try {
          multiRes = rollMultiHitDamage({ allocations: allocList, formula: safeFormula, rollMode });
        } catch (err) {
          showToast(`Invalid formula: ${err.message}`, "error");
          return;
        }

        const totalHits = expanded.length;
        const resTargets = multiRes.perTarget.map((pt) => {
          const tk = sandbox.getToken(pt.tokenId);
          const isAllyTk = Boolean(tk?.isAlly || tk?.role === "ally" || tk?.role === "caster" || tk?.disposition === "friendly");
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

        pushResolution({
          spellId: spell.id,
          spellName: spell.name,
          accentColor: spell.events?.onCast?.chat?.accentColor || m.aoe?.color || "#e879f9",
          icon: spell.events?.onCast?.chat?.icon || "",
          castLevel: selectedLevel,
          casterId: caster.id,
          casterName: caster.name,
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
          isHealing: false,
          targets: resTargets
        });

        close();
        sandbox.setHud(`${spell.name}: fired ${totalHits} ${unitLabel}(s) for ${multiRes.totalDamage} ${dmgType}`, "ok");
        return;
      }

      let rolled;
      try {
        rolled = rollDiceFormula(safeFormula);
      } catch (err) {
        showToast(`Invalid formula: ${err.message}`, "error");
        return;
      }

      const halfOnSave = saveCfg.halfOnSave !== false;
      const activePool = !m.aoe?.enabled ? allCandidates.filter((tk) => selectedIds.has(tk.id)) : allCandidates;
      if (!activePool.length && !m.aoe?.enabled) {
        showToast("Select at least one target.", "warn");
        return;
      }

      if (m.concentration) {
        startConcentration(caster.id, spell, activePool.map((t) => t.id), []);
      }

      const targets = activePool.map((tk) => {
        const isAlly = Boolean(tk.isAlly || tk.role === "ally" || tk.role === "caster" || tk.disposition === "friendly");
        const isProtected = !isHealing && isAlly && protectedIds.has(tk.id) && protectionMode !== "none";
        const protection = isProtected ? protectionMode : "none";
        const isSculpted = protection === "sculpt";
        const saveOutcome = isHealing
          ? "auto-saved"
          : isProtected
            ? "auto-saved"
            : saveCfg.enabled && !m.autoHit
              ? "pending"
              : "failed";
        const calcDmg = isHealing
          ? rolled.total
          : isSculpted
            ? 0
            : computeTargetDamage({ totalDamage: rolled.total, saveOutcome, halfOnSave, protection });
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

      const playVars = phrase ? { phrase } : undefined;
      if (m.aoe?.enabled || origin) {
        sandbox.playEvent(spell, "onCast", {
          casterId: caster.id,
          casterPos: { x: caster.x, y: caster.y },
          targetPos: origin || { x: activePool[0].x, y: activePool[0].y },
          aoeRadiusPx: sizePx > 0 ? sizePx : undefined,
          tag: m.concentration ? `aura:${spell.id}:${caster.id}` : `aoe:${spell.id}:${Date.now()}`,
          castLevel: selectedLevel,
          damage: rolled.total,
          damageType: dmgType,
          vars: playVars
        });
      } else {
        for (const tk of activePool) {
          sandbox.playEvent(spell, "onCast", {
            casterId: caster.id,
            targetId: tk.id,
            tag: `cast:${spell.id}:${tk.id}:${Date.now()}`,
            castLevel: selectedLevel,
            damage: rolled.total,
            damageType: dmgType,
            vars: playVars
          });
        }
      }

      pushResolution({
        spellId: spell.id,
        spellName: spell.name,
        accentColor: spell.events?.onCast?.chat?.accentColor || (isHealing ? "#10b981" : m.aoe?.color || "#ff6a1a"),
        icon: spell.events?.onCast?.chat?.icon || "",
        castLevel: selectedLevel,
        casterId: caster.id,
        casterName: caster.name,
        rollFormula: rolled.formula || safeFormula,
        rollTotal: rolled.total,
        rollBreakdown: rolled.breakdown || String(rolled.total),
        damageType: dmgType,
        saveAbility: !isHealing && saveCfg.enabled && !m.autoHit ? (saveCfg.ability || "dex") : "",
        saveDc: !isHealing && saveCfg.enabled && !m.autoHit ? saveDc : null,
        halfOnSave,
        protectionMode,
        phrase: phrase || "",
        applyDisadvantageOnFail: Boolean(m.applyDisadvantageOnFail),
        isAutoHit: Boolean(m.autoHit),
        isHealing,
        targets
      });

      if (!isHealing && saveCfg.enabled && !m.autoHit) {
        pushWhisper({
          title: `${spell.name} DC Check`,
          body: `**${caster.name}** rolled **${rolled.total} ${dmgType}** (${rolled.formula}). Save DC **${saveDc} ${(saveCfg.ability || "dex").toUpperCase()}**.`,
          accentColor: "#f59e0b",
          badge: "DM ONLY"
        });
      }

      close();
      sandbox.setHud(`${spell.name} rolled ${rolled.total} ${dmgType} (${rolled.formula})`, "ok");
    });
  }

  renderModal();
}

// Spell Casting Entrypoint
function castHotbarSpell(sp) {
  const m = sp.mechanics || {};
  const caster = getActiveActor() || sandbox.getToken("caster");
  const isCantrip = Number(sp.level ?? m.baseLevel ?? 1) === 0;
  const effLevel = isCantrip ? 0 : slotLevel;
  const isSelf = isSelfTargetSpell(sp);
  const maxTargets = Math.max(1, calculateMaxTargets(m, effLevel));

  // Self-centered AoE (e.g. Spirit Guardians: targetFilter "self" + aoe.enabled + rangeFt === 0)
  if (m.aoe?.enabled && isSelf) {
    const sizeFt = Number(m.aoe.sizeFt || 15);
    const sizePx = sizeFt * 10;
    const hits = findTokensInAoe({
      tokens: sandbox.getTokens(),
      origin: { x: caster.x, y: caster.y },
      casterPos: { x: caster.x, y: caster.y },
      casterId: caster.id,
      shape: m.aoe.shape || "sphere",
      sizePx,
      widthPx: (Number(m.aoe.widthFt) || 5) * 10,
      includeCaster: false
    });
    if (m.concentration) startConcentration(caster.id, sp, [], [`aura:${sp.id}:${caster.id}`]);
    sandbox.playEvent(sp, "onCast", {
      casterId: caster.id,
      targetId: caster.id,
      casterPos: { x: caster.x, y: caster.y },
      targetPos: { x: caster.x, y: caster.y },
      aoeRadiusPx: sizePx,
      tag: `aura:${sp.id}:${caster.id}`,
      castLevel: effLevel
    });
    if (hits.enemies.length === 0 && hits.allies.length === 0) {
      pushCard({
        sender: caster.name,
        eventName: "onCast",
        chatConfig: sp.events?.onCast?.chat,
        vars: buildVars(sp, { caster, target: caster, targets: [], castLevel: effLevel }),
        meta: { spellId: sp.id, casterId: caster.id, targetId: caster.id }
      });
      pushSystem(`${sp.name} active around ${caster.name} - 0 creatures currently within ${sizeFt} ft.`, "success");
      renderActorStrip();
      sandbox.setHud(`${sp.name} active - 0 creatures currently within ${sizeFt} ft`, "ok");
      return;
    }
    openCastRollModal({
      spell: sp,
      origin: { x: caster.x, y: caster.y },
      enemies: hits.enemies,
      allies: hits.allies,
      sizePx,
      castLevel: effLevel
    });
    return;
  }

  // Targeted AoE (Fireball, Web, Cone of Cold, Lightning Bolt)
  if (m.aoe?.enabled) {
    sandbox.setSpell(sp, "onCast");
    sandbox.startAoeTargeting(sp, effLevel);
    return;
  }

  // Single-Target Spell Attack Roll (Guiding Bolt, Witch Bolt) — multi-hit attack spells (Scorching Ray, Eldritch Blast) go to picker below!
  if (m.attackRoll?.enabled && !isMultiHitSpell(sp)) {
    const fakeAtk = {
      name: sp.name,
      rangeFt: Number(m.rangeFt || 60),
      type: m.attackRoll.type || "ranged"
    };
    sandbox.startSingleAttackTargeting(caster, fakeAtk, {
      color: sp.events?.onCast?.chat?.accentColor || "#38bdf8",
      onPick: (target) => executeAttackRoll({ attacker: caster, target, attack: fakeAtk, spell: sp, castLevel: effLevel })
    });
    return;
  }

  // Pure self buff (Arcane Shield)
  if (isSelf && !m.dice?.enabled) {
    if (m.concentration) startConcentration(caster.id, sp, [caster.id], [`aura:${sp.id}:${caster.id}`]);
    if (m.statusEffect?.enabled && m.statusEffect.applyOn === "cast") {
      applyStatusToToken({ targetId: caster.id, spell: sp, casterId: caster.id, castLevel: effLevel, tag: `aura:${sp.id}:${caster.id}` });
    } else if ((m.acBonus || 0) > 0) {
      sandbox.setTokenAcBonus(caster.id, m.acBonus);
    }
    sandbox.playEvent(sp, "onCast", {
      casterId: caster.id,
      targetId: caster.id,
      tag: `aura:${sp.id}:${caster.id}`,
      castLevel: effLevel
    });
    pushCard({
      sender: caster.name,
      eventName: "onCast",
      chatConfig: sp.events?.onCast?.chat,
      vars: buildVars(sp, { caster, target: caster, castLevel: effLevel }),
      meta: { spellId: sp.id, casterId: caster.id, targetId: caster.id }
    });
    renderActorStrip();
    sandbox.setHud(`Cast ${sp.name} on ${caster.name}`, "ok");
    return;
  }

  // Target-filtered Multi/Single Target Picker (Hold Person, Bless, Haste, Healing Word, Cure Wounds, Life Tether, Magic Missile, Chain Lightning, Vicious Mockery)
  sandbox.setSpell(sp, "onCast");
  sandbox.startMultiTargetPicking(sp, {
    castLevel: effLevel,
    maxTargets,
    targetFilter: m.targetFilter || "any",
    allowDuplicates: isMultiHitSpell(sp) && m.multiHit?.allowDuplicateTargets !== false,
    unitLabel: m.multiHit?.unitLabel || "target",
    onConfirm: ({ targets: picked, allocations }) => {
      // Save-Only Effect Spells (Hold Person, Life Tether)
      if (isSaveOnlyEffectSpell(sp)) {
        postSaveOnlyResolution({ spell: sp, origin: null, targets: picked, sizePx: 0, castLevel: effLevel });
        return;
      }

      // Dice spells (Healing Word, Cure Wounds, Magic Missile, Scorching Ray, Eldritch Blast, Chain Lightning, Vicious Mockery)
      if (m.dice?.enabled || isMultiHitSpell(sp)) {
        const pickedEnemies = picked.filter((t) => !(t.isAlly || t.role === "ally" || t.role === "caster"));
        const pickedAllies = picked.filter((t) => t.isAlly || t.role === "ally" || t.role === "caster");
        openCastRollModal({
          spell: sp,
          origin: null,
          enemies: pickedEnemies,
          allies: pickedAllies,
          allocations: allocations || null,
          sizePx: 0,
          castLevel: effLevel
        });
        return;
      }

      // Buff / applyOn:"cast" spells (Bless, Haste) — post ONE combined card listing all chosen targets!
      if (m.concentration) startConcentration(caster.id, sp, picked.map((t) => t.id), []);
      for (const t of picked) {
        if (m.statusEffect?.enabled && m.statusEffect.applyOn === "cast") {
          applyStatusToToken({ targetId: t.id, spell: sp, casterId: caster.id, castLevel: effLevel });
        } else {
          sandbox.playEvent(sp, "onCast", {
            casterId: caster.id,
            targetId: t.id,
            tag: statusTagFor(sp.id, caster.id, t.id),
            castLevel: effLevel
          });
        }
      }
      const namesList = picked.map((t) => t.name).join(", ");
      pushCard({
        sender: caster.name,
        eventName: "onCast",
        chatConfig: sp.events?.onCast?.chat,
        vars: buildVars(sp, {
          caster,
          target: { name: namesList, x: picked[0]?.x ?? caster.x, y: picked[0]?.y ?? caster.y },
          targets: picked,
          castLevel: effLevel
        }),
        meta: {
          spellId: sp.id,
          casterId: caster.id,
          targetId: picked[0]?.id || "",
          damage: m.defaultDamage ?? 0,
          damageType: m.damageType || ""
        }
      });
      renderActorStrip();
      sandbox.setHud(`Cast ${sp.name} (${isCantrip ? "Cantrip" : `L${effLevel}`}) on ${namesList}`, "ok");
    }
  });
}

// UI Renderers
function renderInitiativeBar() {
  if (!initEntries.length) {
    roundBadgeEl.textContent = "R-";
    btnNextTurn.disabled = true;
    initChipsEl.innerHTML = `<span class="dim" style="font-size:11px;">Roll initiative to track turn order, or click any token freely.</span>`;
    return;
  }
  roundBadgeEl.textContent = `R${roundNumber}`;
  btnNextTurn.disabled = false;
  initChipsEl.innerHTML = initEntries
    .map((entry, idx) => {
      const tk = sandbox.getToken(entry.tokenId);
      const dead = !tk || tk.hp <= 0;
      const isTurn = idx === initIndex;
      return `<button class="pt-init-chip ${entry.isAlly ? "is-ally" : "is-enemy"} ${isTurn ? "active" : ""} ${dead ? "dead" : ""}" data-init-tid="${escHtml(entry.tokenId)}" type="button">${escHtml(entry.name)} (${entry.total})</button>`;
    })
    .join("");

  initChipsEl.querySelectorAll("[data-init-tid]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tid = btn.dataset.initTid;
      sandbox.setSelectedActor(tid);
      selectedActorId = tid;
      renderActorStrip();
      renderActionDock();
      renderInitiativeBar();
    });
  });
}

function renderActorStrip() {
  const tk = getActiveActor();
  if (!tk) return;
  const isMonster = !(tk.isAlly || tk.role === "caster" || tk.role === "ally");
  const effAc = (Number(tk.ac) || 10) + (Number(tk.acBonus) || 0);
  const conc = activeConcSpells.get(tk.id);
  const statuses = sandbox.getTokenStatuses(tk.id);
  const repeatBreak = statuses.find((s) => s.repeatSaveEndOfTurn);

  actorStripEl.classList.toggle("is-monster", isMonster);
  actorStripEl.innerHTML = `
    <div class="pt-actor-info">
      <span class="pt-actor-name">${escHtml(tk.name)}</span>
      <span class="pill ${isMonster ? "pill-amber" : "pill-cyan"}">${isMonster ? "DM CONTROL" : tk.role === "caster" ? "CASTER" : "ALLY"}</span>
      <span class="pt-actor-stat">AC <strong>${effAc}</strong>${tk.acBonus > 0 ? ` (+${tk.acBonus})` : ""}</span>
      <span class="pt-actor-stat">HP <strong>${tk.hp}/${tk.maxHp}</strong></span>
      <span class="pt-actor-stat">CON <strong>${formatSigned(tk.conSaveMod ?? 0)}</strong></span>
      ${
        conc?.spell
          ? `<span class="pt-conc-strip">CONC: ${escHtml(conc.spell.name)} <button id="pt-drop-conc" class="btn btn-ghost btn-xs" style="padding:0 4px;color:#9f2d2d;font-weight:700;" type="button">Drop Conc</button></span>`
          : ""
      }
      ${statuses
        .map((st) => `<span class="pill pill-amber">${escHtml(st.label || st.id)}</span>`)
        .join("")}
      ${
        repeatBreak
          ? `<button id="pt-strip-break" class="btn btn-primary btn-xs" type="button">Roll Break Save</button>`
          : ""
      }
    </div>
    <span class="dim" style="font-size:10.5px;">Click any token on the map to switch actor</span>
  `;

  actorStripEl.querySelector("#pt-drop-conc")?.addEventListener("click", () => {
    breakConcentration(tk.id, "dropped voluntarily");
  });
  actorStripEl.querySelector("#pt-strip-break")?.addEventListener("click", () => {
    if (!repeatBreak) return;
    rollBreakSaveCheck({
      targetId: tk.id,
      spellId: repeatBreak.spellId,
      casterId: repeatBreak.casterId || "caster",
      ability: repeatBreak.repeatSaveAbility || "wis",
      dc: repeatBreak.saveDc || 15
    });
  });
}

function getHotbarBadge(sp, lvl) {
  const m = sp.mechanics || {};
  const baseLvl = Number(m.baseLevel ?? sp.level ?? 1);
  const isCantrip = baseLvl === 0;
  const effLvl = isCantrip ? 0 : lvl;
  const formula = m.dice?.enabled ? (computeUpcastFormula(m.dice, baseLvl, effLvl) || m.dice.formula) : "";
  if (m.healing?.enabled) return { text: `Pick 1 Ally | ${formula}`, cls: "is-heal" };
  if (isMultiHitSpell(sp)) {
    const unit = String(m.multiHit?.unitLabel || "hit").trim() || "hit";
    const count = calculateHitCount(m, effLvl);
    const label = isCantrip ? `1-4 ${unit}s` : `${count} ${count === 1 ? unit : `${unit}s`}`;
    return {
      text: `${label}${formula ? ` | ${formula}` : ""}`,
      cls: m.attackRoll?.enabled ? "is-atk" : ""
    };
  }
  if (m.attackRoll?.enabled) return { text: `Atk +${m.attackRoll.bonus ?? 7}${formula ? ` | ${formula}` : ""}`, cls: "is-atk" };
  if (m.aoe?.enabled && isSelfTargetSpell(sp)) {
    return { text: `Self ${m.aoe.sizeFt || 15}ft`, cls: "" };
  }
  if (m.aoe?.enabled) {
    const sh = m.aoe.shape || "sphere";
    return { text: `${m.aoe.sizeFt || 20}ft ${sh.charAt(0).toUpperCase() + sh.slice(1)}${formula ? ` | ${formula}` : ""}`, cls: "" };
  }
  if (isSelfTargetSpell(sp)) {
    return { text: (m.acBonus || 0) > 0 ? `Self +${m.acBonus} AC` : "Self Aura", cls: "" };
  }
  const maxT = calculateMaxTargets(m, effLvl);
  const allyHint = m.targetFilter === "ally" ? " Ally" : "";
  return { text: `Pick ${maxT}${allyHint}${formula ? ` | ${formula}` : ""}`, cls: "" };
}

function renderActionDock() {
  const tk = getActiveActor();
  const isMonster = tk && !(tk.isAlly || tk.role === "caster" || tk.role === "ally");
  actionDockEl.classList.toggle("is-monster", Boolean(isMonster));

  if (isMonster) {
    const isParalyzed = sandbox.hasTokenStatus(tk.id, "paralyzed");
    const statuses = sandbox.getTokenStatuses(tk.id);
    const repeatBreak = statuses.find((s) => s.repeatSaveEndOfTurn);

    if (isParalyzed) {
      actionDockEl.innerHTML = `
        <div class="pt-filter-row">
          <span class="sf-dm-badge">DM</span>
          <strong style="color:#7e226e;font-size:12px;">${escHtml(tk.name)} — PARALYZED (Incapacitated)</strong>
          <span class="dim" style="font-size:11px;">Cannot attack or take actions. Melee hits auto-Crit!</span>
          ${
            repeatBreak
              ? `<button id="pt-dock-break" class="btn btn-primary btn-xs" type="button" style="margin-left:auto;">Roll Break Save (${escHtml((repeatBreak.repeatSaveAbility || "wis").toUpperCase())} DC ${repeatBreak.saveDc || 15})</button>`
              : ""
          }
        </div>
      `;
      actionDockEl.querySelector("#pt-dock-break")?.addEventListener("click", () => {
        if (!repeatBreak) return;
        rollBreakSaveCheck({
          targetId: tk.id,
          spellId: repeatBreak.spellId,
          casterId: repeatBreak.casterId || "caster",
          ability: repeatBreak.repeatSaveAbility || "wis",
          dc: repeatBreak.saveDc || 15
        });
      });
      return;
    }

    const attacks = Array.isArray(tk.attacks) ? tk.attacks : [];
    actionDockEl.innerHTML = `
      <div class="pt-filter-row">
        <span class="sf-dm-badge">DM</span>
        <strong style="color:#7c3f0a;font-size:12px;">${escHtml(tk.name)} Basic Attacks</strong>
        <span class="dim" style="font-size:11px;">Click an attack, then click a target inside its range ring.</span>
        ${
          repeatBreak
            ? `<button id="pt-dock-break" class="btn btn-primary btn-xs" type="button" style="margin-left:auto;">Roll Break Save (${escHtml((repeatBreak.repeatSaveAbility || "str").toUpperCase())} DC ${repeatBreak.saveDc || 15})</button>`
            : ""
        }
      </div>
      <div class="pt-monster-attacks">
        ${attacks
          .map(
            (atk, i) => `
            <button class="pt-monster-atk-btn" data-matk-idx="${i}" type="button">
              <span class="pt-monster-atk-name">${escHtml(atk.name)}</span>
              <span class="pt-monster-atk-stats">${formatSigned(atk.toHit)} to hit | ${escHtml(atk.damageFormula)} ${escHtml(atk.damageType)} | ${atk.rangeFt} ft</span>
            </button>
          `
          )
          .join("")}
      </div>
    `;
    actionDockEl.querySelector("#pt-dock-break")?.addEventListener("click", () => {
      if (!repeatBreak) return;
      rollBreakSaveCheck({
        targetId: tk.id,
        spellId: repeatBreak.spellId,
        casterId: repeatBreak.casterId || "caster",
        ability: repeatBreak.repeatSaveAbility || "str",
        dc: repeatBreak.saveDc || 15
      });
    });
    actionDockEl.querySelectorAll("[data-matk-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const atk = attacks[Number(btn.dataset.matkIdx)];
        if (!atk) return;
        sandbox.startSingleAttackTargeting(tk, atk, {
          color: "#f59e0b",
          onPick: (target) => executeAttackRoll({ attacker: tk, target, attack: atk })
        });
      });
    });
    return;
  }

  // Hero / Ally mode: 17-spell 5e hotbar with filters + compact weapon attacks
  const heroAttacks = Array.isArray(tk?.attacks) ? tk.attacks : [];
  const filtered = spells.filter((sp) => {
    const m = sp.mechanics || {};
    if (hotbarFilter === "conc" && !m.concentration) return false;
    if (hotbarFilter === "aoe" && !m.aoe?.enabled) return false;
    if (hotbarFilter === "attack" && !m.attackRoll?.enabled) return false;
    if (hotbarFilter === "heal" && !m.healing?.enabled) return false;
    if (hotbarSearch) {
      const hay = `${sp.name} ${sp.school} ${sp.id}`.toLowerCase();
      if (!hay.includes(hotbarSearch)) return false;
    }
    return true;
  });

  actionDockEl.innerHTML = `
    <div class="pt-filter-row">
      <div class="pt-slot-inline">
        <span>Slot</span>
        <select id="pt-slot-level">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => `<option value="${l}" ${l === slotLevel ? "selected" : ""}>L${l}</option>`).join("")}
        </select>
      </div>

      <div class="pt-filter-pills">
        ${[
          ["all", `All (${spells.length})`],
          ["conc", "Conc (C)"],
          ["aoe", "AoE"],
          ["attack", "Attack"],
          ["heal", "Heal"]
        ].map(([k, lbl]) => `<button class="pt-filter-pill ${hotbarFilter === k ? "active" : ""}" data-filter="${k}" type="button">${escHtml(lbl)}</button>`).join("")}
      </div>

      <input id="pt-spell-search" class="pt-hotbar-search" type="search" placeholder="Filter spells..." value="${escHtml(hotbarSearch)}" />

      <div class="pt-weapon-row">
        ${heroAttacks
          .map(
            (atk, i) => `
            <button class="pt-weapon-btn" data-hatk-idx="${i}" type="button" title="${escHtml(atk.name)} (${atk.rangeFt} ft)">
              <span>${escHtml(atk.name)}</span>
              <span class="mono">${formatSigned(atk.toHit)}</span>
            </button>
          `
          )
          .join("")}
      </div>
    </div>

    <div class="pt-hotbar-grid">
      ${
        filtered.length
          ? filtered
              .map((sp) => {
                const m = sp.mechanics || {};
                const accent = sp.events?.onCast?.chat?.accentColor || m.aoe?.color || "#141413";
                const badge = getHotbarBadge(sp, slotLevel);
                const ct = m.castingTime === "bonus" ? "Bonus" : m.castingTime === "reaction" ? "React" : "";
                return `
                  <button class="pt-spell-btn" data-spell-id="${escHtml(sp.id)}" style="--spell-accent:${escHtml(accent)}" type="button">
                    <div class="pt-spell-top">
                      <span class="pt-spell-name">${escHtml(sp.name)}</span>
                      <span class="pt-spell-flags">
                        ${m.concentration ? `<span class="pt-flag-c" title="Concentration">C</span>` : ""}
                        ${ct ? `<span class="pt-flag-time">${ct}</span>` : ""}
                      </span>
                    </div>
                    <div class="pt-spell-meta">
                      <span class="pt-spell-lvl">${(sp.level ?? m.baseLevel ?? 1) === 0 ? "Cantrip" : `L${escHtml(sp.level ?? m.baseLevel ?? 1)}`}</span>
                      <span class="pt-spell-badge ${badge.cls}">${escHtml(badge.text)}</span>
                    </div>
                  </button>
                `;
              })
              .join("")
          : `<div class="dim" style="padding:6px 8px;font-size:11px;">No spells match current filter.</div>`
      }
    </div>
  `;

  actionDockEl.querySelector("#pt-slot-level")?.addEventListener("change", (e) => {
    slotLevel = Number(e.target.value) || 3;
    renderActionDock();
  });

  actionDockEl.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      hotbarFilter = btn.dataset.filter;
      renderActionDock();
    });
  });

  actionDockEl.querySelector("#pt-spell-search")?.addEventListener("input", (e) => {
    hotbarSearch = e.target.value.trim().toLowerCase();
    renderActionDock();
    const s = actionDockEl.querySelector("#pt-spell-search");
    if (s) {
      s.focus();
      s.setSelectionRange(s.value.length, s.value.length);
    }
  });

  actionDockEl.querySelectorAll("[data-hatk-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const atk = heroAttacks[Number(btn.dataset.hatkIdx)];
      if (!atk) return;
      sandbox.startSingleAttackTargeting(tk, atk, {
        color: atk.color || "#38bdf8",
        onPick: (target) => executeAttackRoll({ attacker: tk, target, attack: atk })
      });
    });
  });

  actionDockEl.querySelectorAll(".pt-spell-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sp = spells.find((s) => s.id === btn.dataset.spellId);
      if (sp) castHotbarSpell(sp);
    });
  });
}

// Initiative Controls (auto-posts End-of-Turn Break Save Cards!)
btnRollInit.addEventListener("click", () => {
  const living = sandbox.getTokens().filter((t) => t.hp > 0);
  initEntries = living
    .map((tk) => {
      const d20 = 1 + Math.floor(Math.random() * 20);
      const mod = Number(tk.initMod) || 0;
      return {
        tokenId: tk.id,
        name: tk.name,
        roll: d20,
        initMod: mod,
        total: d20 + mod,
        isAlly: Boolean(tk.isAlly || tk.role === "caster" || tk.role === "ally")
      };
    })
    .sort((a, b) => b.total - a.total || b.initMod - a.initMod);
  initIndex = 0;
  roundNumber = 1;
  if (initEntries.length) {
    selectedActorId = initEntries[0].tokenId;
    sandbox.setSelectedActor(selectedActorId);
  }
  renderInitiativeBar();
  renderActorStrip();
  renderActionDock();
  pushSystem(`Initiative rolled (Round 1): ${initEntries.map((e) => `${e.name} (${e.total})`).join(", ")}`, "success");
});

btnNextTurn.addEventListener("click", () => {
  if (!initEntries.length) return;

  // Check departing combatant for End-of-Turn Repeat Saves (Hold Person / Web)
  const leavingEntry = initEntries[initIndex];
  if (leavingEntry) {
    const leavingTk = sandbox.getToken(leavingEntry.tokenId);
    if (leavingTk && leavingTk.hp > 0) {
      for (const st of sandbox.getTokenStatuses(leavingTk.id)) {
        if (st.repeatSaveEndOfTurn) {
          pushBreakSave({
            targetId: leavingTk.id,
            targetName: leavingTk.name,
            spellId: st.spellId,
            spellName: spells.find((s) => s.id === st.spellId)?.name || st.spellId,
            statusLabel: st.label || st.id,
            ability: st.repeatSaveAbility || "wis",
            dc: st.saveDc || 15,
            status: "pending",
            rollTotal: null,
            rollDetail: "",
            isAlly: Boolean(leavingTk.isAlly || leavingTk.role === "caster" || leavingTk.role === "ally")
          });
        }
      }
    }
  }

  let attempts = 0;
  do {
    initIndex += 1;
    if (initIndex >= initEntries.length) {
      initIndex = 0;
      roundNumber += 1;
    }
    attempts += 1;
  } while ((sandbox.getToken(initEntries[initIndex].tokenId)?.hp ?? 0) <= 0 && attempts < initEntries.length);

  selectedActorId = initEntries[initIndex].tokenId;
  sandbox.setSelectedActor(selectedActorId);
  renderInitiativeBar();
  renderActorStrip();
  renderActionDock();
  sandbox.setHud(`Round ${roundNumber} - ${initEntries[initIndex].name}'s turn`, "ok");
});

// Top Bar Controls
btnTextFx.addEventListener("click", () => {
  const on = sandbox.toggleTextFx();
  btnTextFx.classList.toggle("is-active", on);
  btnTextFx.innerHTML = `<span>Text FX: ${on ? "ON" : "OFF"}</span>`;
});

btnWall.addEventListener("click", () => {
  sandbox.toggleWall();
  btnWall.classList.toggle("is-active", sandbox.isWallEnabled());
});

btnDmgWizard.addEventListener("click", () => {
  const dmg = Math.max(1, Math.min(999, Number(dmgInput.value) || 16));
  const updated = applyDamagePipeline("caster", dmg, "bludgeoning");
  if (!updated) return;
  if (activeTethers.size === 0 && !activeConcSpells.has("caster")) {
    pushSystem(`${updated.name} took ${dmg} damage (HP: ${updated.hp}/${updated.maxHp}).`, "danger");
  }
  sandbox.setHud(`${updated.name} took ${dmg} damage (${updated.hp}/${updated.maxHp})`, "bad");
});

btnAddAlly.addEventListener("click", () => {
  const tk = sandbox.addToken("ally");
  showToast(`Added ${tk.name} (Ally)`, "info");
});

btnAddEnemy.addEventListener("click", () => {
  const tk = sandbox.addToken("enemy");
  showToast(`Added ${tk.name} (Enemy)`, "info");
});

btnStopFx.addEventListener("click", () => {
  sandbox.stopAllEffects();
  activeTethers.clear();
  for (const cid of activeConcSpells.keys()) {
    sandbox.clearTokenConcentration(cid);
  }
  activeConcSpells.clear();
  sandbox.clearStatuses();
  for (const tk of sandbox.getTokens()) {
    if (tk.acBonus > 0) sandbox.setTokenAcBonus(tk.id, 0);
  }
  renderActorStrip();
  renderActionDock();
});

btnReset.addEventListener("click", () => {
  sandbox.resetEncounter();
  btnWall.classList.remove("is-active");
  activeTethers.clear();
  activeConcSpells.clear();
  initEntries = [];
  initIndex = 0;
  roundNumber = 0;
  selectedActorId = "caster";
  logEntries = [];
  renderInitiativeBar();
  renderActorStrip();
  renderActionDock();
  renderDualChats();
  showToast("Encounter reset.", "success");
});

btnClearChats.addEventListener("click", () => {
  logEntries = [];
  renderDualChats();
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && dialogRoot.innerHTML) {
    dialogRoot.innerHTML = "";
  }
});

// Boot
async function init() {
  try {
    const res = await fetch("/api/spells");
    const data = await res.json();
    spells = (Array.isArray(data.spells) ? data.spells : []).map((s) => normalizeSpell(s));
    lastTetherSpell = spells.find((s) => s.mechanics?.preset === "tether") || null;
  } catch (err) {
    showToast(`Failed to load spells: ${err.message}`, "error");
  }
  renderInitiativeBar();
  renderActorStrip();
  renderActionDock();
  renderDualChats();
  sandbox.setHud("Ready - Click any token or cast a spell from the 17-spell hotbar", "ok");
}

init();
