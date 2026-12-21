/**
 * Native Foundry VTT v11/v12 and D&D 5e hook bindings for Spell Forge.
 * Zero external module dependencies: uses only core Foundry APIs (Hooks, ActiveEffect,
 * ChatMessage, Roll, CONFIG.Canvas.polygonBackends, actor.applyDamage) and D&D 5e v3/v4 hooks.
 */

import {
  MODULE_ID,
  calculateMaxTargets,
  calculateTransferDamage,
  isSelfTargetSpell,
  isSaveOnlyEffectSpell,
  isMultiHitSpell,
  calculateHitCount
} from "../shared/spell-schema.js";
import {
  computeTargetDamage,
  computeUpcastFormula,
  computeConcentrationDc,
  expandHitAllocations,
  findTokensInAoe,
  rollAttackRoll,
  rollMultiHitDamage,
  doubleDiceFormulaForCrit,
  pickRandomPhrase,
  rollDiceFormula
} from "../shared/targeting-math.js";
import {
  renderChatCardHtml,
  renderResolutionCardHtml,
  renderConcentrationCheckHtml,
  renderAttackCardHtml,
  renderBreakSaveCardHtml
} from "../shared/chat-renderer.js";
import {
  getGlobalConfig,
  getClientPrefs,
  getEffectiveSpell,
  isTextEffectivelyEnabled
} from "./settings.js";
import {
  startInteractiveTargeting,
  startMultiTargetPicking
} from "./aoe-targeting.js";
import { openCastRollDialog } from "./cast-dialog.js";

const CAST_DEDUP_MS = 1500;
const ASSET_BASE_PATH = `modules/${MODULE_ID}/assets/textures/`;

/**
 * Generates a stable effect tag for a spell instance between caster and target.
 */
function buildEffectTag(spellId, casterTokenId, targetTokenId) {
  return `sf-${spellId}-${casterTokenId || "caster"}-${targetTokenId || casterTokenId || "self"}`;
}

/**
 * Returns true when a spell creates persistent ActiveEffect documents and visuals.
 */
function isPersistentSpell(spell) {
  const m = spell?.mechanics ?? {};
  if (m.preset === "tether" || m.preset === "aura") return true;
  if (m.concentration) return true;
  if ((m.durationSeconds ?? 0) > 0 || (m.durationRounds ?? 0) > 0) return true;
  const visuals = spell?.events?.onCast?.visuals ?? [];
  return visuals.some((v) => v?.enabled !== false && v?.persist === true);
}

/**
 * Collects visible scene tokens shaped for shared findTokensInAoe.
 */
function collectSceneTokensForAoe() {
  const placeables = globalThis.canvas?.tokens?.placeables ?? [];
  const gridSize = Number(globalThis.canvas?.scene?.grid?.size ?? 100);
  return placeables
    .filter((t) => t?.center && !t.document?.hidden)
    .map((t) => {
      const doc = t.document ?? t;
      const disp = doc.disposition ?? 0;
      const isAlly = disp === 1 || disp === "friendly";
      return {
        id: t.id,
        name: t.name,
        token: t,
        x: t.center.x,
        y: t.center.y,
        center: { x: t.center.x, y: t.center.y },
        radius: ((Number(doc.width) || 1) * gridSize) / 2,
        disposition: disp,
        isAlly
      };
    });
}

/**
 * Checks whether a spell is strictly self-targeted (delegating to shared schema helper).
 */
function canDefaultToSelf(spell) {
  return isSelfTargetSpell(spell);
}

/**
 * Resolves a token placeable from a token, token document, token id, or actor.
 */
function resolveToken(ref, fallbackActor = null) {
  const tokensLayer = globalThis.canvas?.tokens;
  if (ref) {
    if (ref.center && ref.id) return ref;
    if (ref.object?.center) return ref.object;
    if (typeof ref === "string" && tokensLayer?.get) {
      return tokensLayer.get(ref) ?? null;
    }
    if (ref.id && tokensLayer?.get) {
      return tokensLayer.get(ref.id) ?? null;
    }
  }
  if (fallbackActor) {
    if (fallbackActor.token?.object) return fallbackActor.token.object;
    const active = fallbackActor.getActiveTokens?.() ?? [];
    if (active.length > 0) return active[0];
  }
  return null;
}

/**
 * Normalizes a target list into unique Foundry Token placeables.
 */
function normalizeTargets(rawTargets) {
  const list = [];
  const seen = new Set();
  if (!rawTargets) return list;

  const iterable = rawTargets instanceof Set || Array.isArray(rawTargets)
    ? Array.from(rawTargets)
    : [rawTargets];

  for (const entry of iterable) {
    const token = resolveToken(entry);
    if (!token || seen.has(token.id)) continue;
    seen.add(token.id);
    list.push(token);
  }
  return list;
}

/**
 * Builds ActiveEffect data including real Foundry statuses (e.g. ["paralyzed"], ["restrained"])
 * when configured on the spell's mechanics.statusEffect.
 */
function buildStatusEffectData({
  spell,
  casterToken,
  casterActor,
  targetToken,
  effectTag,
  castLevel,
  originUuid = undefined,
  isCaster = false,
  isTarget = false,
  iconPath = `${ASSET_BASE_PATH}spark-orb.svg`
}) {
  const mech = spell?.mechanics ?? {};
  const statusCfg = mech.statusEffect ?? {};
  const durationSeconds = Number(mech.durationSeconds ?? 0);
  const durationRounds = Number(mech.durationRounds ?? 0);
  const duration = (durationSeconds > 0 || durationRounds > 0)
    ? {
        seconds: durationSeconds > 0 ? durationSeconds : undefined,
        rounds: durationRounds > 0 ? durationRounds : undefined
      }
    : {};

  const applyStatusOnThisDoc = Boolean(statusCfg.enabled && statusCfg.foundryStatusId) &&
    (isTarget || (isCaster && targetToken?.id === casterToken?.id));

  const label = statusCfg.label || spell.name;
  const name = targetToken?.id === casterToken?.id
    ? label
    : (isCaster ? `${spell.name} (${targetToken?.name ?? "Target"})` : `${label} (${casterToken?.name ?? "Caster"})`);

  const data = {
    name,
    img: iconPath,
    icon: iconPath,
    origin: originUuid,
    duration,
    flags: {
      [MODULE_ID]: {
        spellId: spell.id,
        statusId: statusCfg.id || "",
        isCaster,
        isTarget,
        casterTokenId: casterToken?.id ?? null,
        casterActorId: casterActor?.id ?? null,
        targetTokenId: targetToken?.id ?? null,
        targetActorId: targetToken?.actor?.id ?? null,
        effectTag,
        castLevel
      }
    }
  };

  if (applyStatusOnThisDoc) {
    data.statuses = [statusCfg.foundryStatusId];
  }

  return data;
}

/**
 * Checks if a Foundry Token is friendly / an ally.
 */
function isTokenAlly(token) {
  const disp = token?.document?.disposition ?? token?.disposition ?? 0;
  return disp === 1 || disp === "friendly";
}

/**
 * Computes approximate world distance in feet between two tokens/points.
 */
function computeDistanceFt(casterToken, targetPos) {
  if (!casterToken?.center || !targetPos) return 0;
  const gridSize = Number(globalThis.canvas?.scene?.grid?.size ?? 100);
  const gridDistance = Number(globalThis.canvas?.scene?.grid?.distance ?? 5);
  const pxPerFt = gridSize > 0 && gridDistance > 0 ? gridSize / gridDistance : 20;
  const distPx = Math.hypot(targetPos.x - casterToken.center.x, targetPos.y - casterToken.center.y);
  return Math.round(distPx / pxPerFt);
}

/**
 * Checks if the current user should handle world-state side effects (ActiveEffects, LoS chat).
 */
function shouldHandleAuthority(userId = null) {
  const user = globalThis.game?.user;
  if (!user) return false;
  if (user.isGM) return true;
  const activeGm = globalThis.game?.users?.some?.((u) => u.isGM && u.active);
  if (activeGm) return false;
  return userId ? user.id === userId : true;
}

/**
 * Extracts a numeric saving throw modifier across D&D 5e v3 (number) and v4 ({ value, total } object).
 */
function getActorSaveMod(actor, ability = "dex") {
  const safeAbility = String(ability || "dex").toLowerCase();
  const abilData = actor?.system?.abilities?.[safeAbility];
  if (!abilData) return 0;

  const rawSave = abilData.save;
  if (typeof rawSave === "number" && Number.isFinite(rawSave)) return rawSave;
  if (rawSave && typeof rawSave === "object") {
    const val = Number(rawSave.value ?? rawSave.total ?? rawSave.bonus);
    if (Number.isFinite(val)) return val;
  }

  const mod = Number(abilData.mod);
  return Number.isFinite(mod) ? mod : 0;
}

/**
 * Extracts spell save DC across D&D 5e v3 (attributes.spelldc) and v4 (attributes.spell.dc).
 */
function getActorSpellDc(actor, fallback = 14) {
  const attrs = actor?.system?.attributes;
  const v3Dc = Number(attrs?.spelldc);
  if (Number.isFinite(v3Dc) && v3Dc > 0) return v3Dc;
  const v4Dc = Number(attrs?.spell?.dc);
  if (Number.isFinite(v4Dc) && v4Dc > 0) return v4Dc;
  const fb = Number(fallback);
  return Number.isFinite(fb) && fb > 0 ? fb : 14;
}

/**
 * Resolves an Actor document by UUID, ID, or scene token actor.
 */
async function resolveActorForRpc({ actorUuid = null, actorId = null } = {}) {
  if (actorUuid && typeof globalThis.fromUuid === "function") {
    try {
      const doc = await globalThis.fromUuid(actorUuid);
      if (doc?.actor) return doc.actor;
      if (doc?.createEmbeddedDocuments) return doc;
    } catch (_err) {
      // Fallback below
    }
  }
  if (actorId && globalThis.game?.actors?.get) {
    const found = globalThis.game.actors.get(actorId);
    if (found) return found;
  }
  if (actorId && globalThis.canvas?.tokens?.placeables) {
    const tok = globalThis.canvas.tokens.placeables.find((t) => t?.actor?.id === actorId);
    if (tok?.actor) return tok.actor;
  }
  return null;
}

/**
 * Safely creates an ActiveEffect document on an actor, delegating to an active GM via socket when needed.
 */
async function createEffectSafely(actor, effectData, overlay = null) {
  if (!actor?.createEmbeddedDocuments) return null;
  const canModify = typeof actor.canUserModify !== "function" || actor.canUserModify(globalThis.game?.user, "update");

  if (!canModify) {
    if (overlay?.requestAsGM) {
      try {
        return await overlay.requestAsGM("createEffects", {
          actorUuid: actor.uuid ?? null,
          actorId: actor.id ?? null,
          effects: [effectData]
        });
      } catch (err) {
        console.warn(`[${MODULE_ID}] GM-delegated createEffects failed for "${actor.name}":`, err);
        return null;
      }
    }
    console.warn(`[${MODULE_ID}] User lacks permission to create ActiveEffect on "${actor.name}".`);
    return null;
  }

  try {
    const created = await actor.createEmbeddedDocuments("ActiveEffect", [effectData]);
    return created?.[0] ?? null;
  } catch (err) {
    console.warn(`[${MODULE_ID}] Failed to create ActiveEffect on "${actor.name}":`, err);
    return null;
  }
}

/**
 * Safely deletes an ActiveEffect document from an actor, delegating to an active GM via socket when needed.
 */
async function deleteEffectSafely(actor, effectId, overlay = null) {
  if (!actor || !effectId) return false;
  const effect = actor.effects?.get?.(effectId);
  if (!effect) return false;
  const canModify = typeof actor.canUserModify !== "function" || actor.canUserModify(globalThis.game?.user, "update");

  if (!canModify) {
    if (overlay?.requestAsGM) {
      try {
        await overlay.requestAsGM("deleteEffects", {
          actorUuid: actor.uuid ?? null,
          actorId: actor.id ?? null,
          effectIds: [effectId]
        });
        return true;
      } catch (err) {
        console.warn(`[${MODULE_ID}] GM-delegated deleteEffects failed for "${actor.name}":`, err);
        return false;
      }
    }
    console.warn(`[${MODULE_ID}] User lacks permission to delete ActiveEffect "${effectId}" on "${actor.name}".`);
    return false;
  }

  try {
    await effect.delete();
    return true;
  } catch (err) {
    console.warn(`[${MODULE_ID}] Failed to delete ActiveEffect "${effectId}" on "${actor.name}":`, err);
    return false;
  }
}

/**
 * Builds rich template variables matching both shared PLACEHOLDERS and extended aliases.
 */
function buildContextVars({
  spell,
  casterToken,
  targetToken,
  castLevel,
  maxTargets,
  targetCount,
  incomingDamage,
  transferDamage,
  damageType,
  distanceFt
} = {}) {
  const m = spell?.mechanics ?? {};
  const resolvedDamageType = damageType ?? m.damageTransfer?.damageType ?? m.damageType ?? "untyped";
  const resolvedDamage = transferDamage ?? m.defaultDamage ?? 0;
  const resolvedIncoming = incomingDamage ?? resolvedDamage;
  const resolvedLevel = castLevel ?? m.baseLevel ?? 1;
  const resolvedMax = maxTargets ?? 1;
  const resolvedTargets = targetCount ?? 1;
  const resolvedPercent = m.damageTransfer?.percent ?? 0;
  const durationRounds = m.durationRounds ?? 0;
  const durationSeconds = m.durationSeconds ?? 0;
  const durationText = durationRounds > 0
    ? `${durationRounds} rounds`
    : (durationSeconds > 0 ? `${durationSeconds}s` : "Instant");
  const resolvedDistance = distanceFt ?? computeDistanceFt(casterToken, targetToken?.center);
  const casterName = casterToken?.name ?? "Caster";
  const targetName = targetToken?.name ?? "Target";

  return {
    // Standard PLACEHOLDERS keys from spell-schema.js
    spell: spell?.name ?? "",
    caster: casterName,
    target: targetName,
    targets: resolvedTargets,
    level: resolvedLevel,
    maxTargets: resolvedMax,
    damage: resolvedDamage,
    incomingDamage: resolvedIncoming,
    damageType: resolvedDamageType,
    transferPercent: resolvedPercent,
    duration: durationText,
    distance: resolvedDistance,
    // Compatibility aliases
    spellName: spell?.name ?? "",
    spellId: spell?.id ?? "",
    casterName,
    targetName,
    casterId: casterToken?.id ?? "",
    targetId: targetToken?.id ?? "",
    castLevel: resolvedLevel,
    targetCount: resolvedTargets,
    transferDamage: resolvedDamage,
    percent: resolvedPercent,
    durationSeconds,
    durationRounds
  };
}

/**
 * Renders and posts a Spell Forge chat card if the event's chat config is enabled.
 */
async function postEventChatCard({
  spell,
  eventName,
  casterToken = null,
  targetToken = null,
  contextVars = {},
  extraMeta = {}
}) {
  const chatConfig = spell?.events?.[eventName]?.chat;
  if (!chatConfig || !chatConfig.enabled) return null;

  const meta = {
    spellId: spell.id,
    casterId: casterToken?.id ?? "",
    targetId: targetToken?.id ?? "",
    casterTokenId: casterToken?.id ?? "",
    targetTokenId: targetToken?.id ?? "",
    damage: contextVars.damage ?? 0,
    damageType: contextVars.damageType ?? "",
    eventName,
    assetBasePath: ASSET_BASE_PATH,
    ...extraMeta
  };

  // Store with enabled buttons in ChatMessage; renderChatMessage enforces GM-only state per client.
  const html = renderChatCardHtml(chatConfig, contextVars, meta, { isGM: true });
  if (!html) return null;

  const speaker = casterToken && globalThis.ChatMessage?.getSpeaker
    ? globalThis.ChatMessage.getSpeaker({ token: casterToken })
    : undefined;

  return globalThis.ChatMessage.create({
    speaker,
    content: html,
    flags: {
      [MODULE_ID]: {
        spellId: spell.id,
        eventName,
        casterTokenId: casterToken?.id ?? null,
        targetTokenId: targetToken?.id ?? null
      }
    }
  });
}

/**
 * Evaluates a dice roll using native Foundry Roll (showing Dice So Nice if installed)
 * with pure-JS fallback when running outside a live Foundry runtime.
 */
async function evaluateRoll(formula) {
  const clean = String(formula || "1d6").trim();
  if (typeof globalThis.Roll === "function") {
    const roll = new globalThis.Roll(clean);
    const evalResult = roll.evaluate();
    if (evalResult && typeof evalResult.then === "function") {
      await evalResult;
    }
    if (globalThis.game?.dice3d?.showForRoll) {
      try {
        await globalThis.game.dice3d.showForRoll(roll, globalThis.game.user, true);
      } catch (_err) {
        // Ignore optional 3D dice errors
      }
    }
    const breakdown = roll.terms
      ?.map((t) => (Array.isArray(t.results) ? `[${t.results.map((r) => r.result).join(", ")}]` : String(t.formula ?? t.number ?? "")))
      .join(" ") || String(roll.result ?? roll.total);
    return {
      formula: roll.formula || clean,
      total: Number(roll.total) || 0,
      breakdown
    };
  }
  return rollDiceFormula(clean);
}

/**
 * Rolls a D&D 5e saving throw for a target actor using native Roll (v3 & v4 compatible).
 */
async function rollActorSave(actor, ability = "dex") {
  const saveMod = getActorSaveMod(actor, ability);
  const sign = saveMod >= 0 ? "+" : "-";
  const formula = saveMod === 0 ? "1d20" : `1d20 ${sign} ${Math.abs(saveMod)}`;
  const rolled = await evaluateRoll(formula);
  const natural = rolled.total - saveMod;
  const modSuffix = saveMod === 0 ? "" : ` ${sign}${Math.abs(saveMod)}`;
  return {
    ...rolled,
    detail: `d20:${natural}${modSuffix}`
  };
}

/**
 * Applies damage directly to an actor using native actor.applyDamage with HP update fallback.
 */
async function applyDamageToActor(targetToken, amount, damageType) {
  const targetActor = targetToken?.actor;
  const numericAmount = Math.floor(Number(amount) || 0);
  if (!targetActor || numericAmount <= 0) return false;

  const transferOptions = {
    [MODULE_ID]: { isDamageTransfer: true }
  };

  if (typeof targetActor.applyDamage === "function") {
    try {
      await targetActor.applyDamage([{ value: numericAmount, type: damageType }], transferOptions);
      return true;
    } catch (err) {
      console.warn(`[${MODULE_ID}] Native actor.applyDamage failed, trying HP update fallback:`, err);
    }
  }

  const currentHp = Number(targetActor.system?.attributes?.hp?.value ?? 0);
  const nextHp = Math.max(0, currentHp - numericAmount);
  if (typeof targetActor.canUserModify === "function" && !targetActor.canUserModify(globalThis.game.user, "update")) {
    globalThis.ui?.notifications?.warn?.(`Spell Forge: You lack permission to apply damage to ${targetToken.name}.`);
    return false;
  }

  try {
    await targetActor.update({ "system.attributes.hp.value": nextHp }, transferOptions);
    return true;
  } catch (err) {
    console.warn(`[${MODULE_ID}] Fallback HP update failed on "${targetToken.name}":`, err);
    return false;
  }
}

/**
 * Applies healing directly to an actor up to hp.max using native actor.update.
 */
async function applyHealingToActor(targetToken, amount) {
  const targetActor = targetToken?.actor;
  const numericAmount = Math.floor(Number(amount) || 0);
  if (!targetActor || numericAmount <= 0) return false;

  const hp = targetActor.system?.attributes?.hp ?? {};
  const currentHp = Number(hp.value ?? 0);
  const maxHp = Number(hp.max ?? currentHp);
  const nextHp = Math.min(maxHp, currentHp + numericAmount);

  if (typeof targetActor.canUserModify === "function" && !targetActor.canUserModify(globalThis.game.user, "update")) {
    globalThis.ui?.notifications?.warn?.(`Spell Forge: You lack permission to heal ${targetToken.name}.`);
    return false;
  }

  try {
    await targetActor.update(
      { "system.attributes.hp.value": nextHp },
      { [MODULE_ID]: { isHealing: true } }
    );
    return true;
  } catch (err) {
    console.warn(`[${MODULE_ID}] Failed to apply healing to "${targetToken.name}":`, err);
    return false;
  }
}

/**
 * Evaluates a spell attack roll via native Foundry Roll (1d20) if available,
 * delegating hit/crit/fumble calculation to shared rollAttackRoll.
 */
async function evaluateAttackRoll(toHit, targetAc) {
  if (typeof globalThis.Roll === "function") {
    const d20Roll = new globalThis.Roll("1d20");
    const evalResult = d20Roll.evaluate();
    if (evalResult && typeof evalResult.then === "function") {
      await evalResult;
    }
    if (globalThis.game?.dice3d?.showForRoll) {
      try {
        await globalThis.game.dice3d.showForRoll(d20Roll, globalThis.game.user, true);
      } catch (_err) {
        // Ignore optional 3D dice errors
      }
    }
    const nat = Math.max(1, Math.min(20, Number(d20Roll.total) || 1));
    return rollAttackRoll({
      toHit,
      targetAc,
      rng: () => (nat - 0.5) / 20
    });
  }
  return rollAttackRoll({ toHit, targetAc });
}

/**
 * Tests line-of-sight wall collision between two tokens using native Foundry backends.
 */
function checkSightCollision(tokenA, tokenB) {
  if (!tokenA?.center || !tokenB?.center) return false;
  const a = tokenA.center;
  const b = tokenB.center;

  if (globalThis.CONFIG?.Canvas?.polygonBackends?.sight?.testCollision) {
    return Boolean(
      globalThis.CONFIG.Canvas.polygonBackends.sight.testCollision(a, b, {
        mode: "any",
        type: "sight"
      })
    );
  }

  if (globalThis.canvas?.walls?.checkCollision && typeof globalThis.Ray === "function") {
    const ray = new globalThis.Ray(a, b);
    return Boolean(globalThis.canvas.walls.checkCollision(ray, { type: "sight" }));
  }

  return false;
}

/**
 * Checks whether animations should play locally for the current user.
 */
function areAnimationsEnabled() {
  const globalCfg = getGlobalConfig();
  const clientPrefs = getClientPrefs();
  return Boolean(globalCfg.enableAnimations && clientPrefs.showAnimations);
}

/**
 * Registers all native Foundry VTT and D&D 5e hooks for Spell Forge.
 */
export function registerFoundryHooks({ registry, overlay, apiHelpers = {} }) {
  const recentCasts = new Map();
  const losWarningTracker = new Map();
  const deletingPairs = new Set();
  const lastPhraseBySpell = new Map();

  // Register GM-delegated socket RPC handler for non-GM clients
  overlay.setGmRequestHandler?.(async (op, payload = {}) => {
    switch (op) {
      case "createEffects": {
        const actor = await resolveActorForRpc(payload);
        if (!actor?.createEmbeddedDocuments) {
          throw new Error("Target actor could not be resolved for createEffects.");
        }
        const effects = Array.isArray(payload.effects) ? payload.effects : [];
        const created = await actor.createEmbeddedDocuments("ActiveEffect", effects);
        return Array.isArray(created) ? created.map((e) => e?.id ?? e) : [];
      }
      case "deleteEffects": {
        const actor = await resolveActorForRpc(payload);
        if (!actor) return false;
        const ids = Array.isArray(payload.effectIds) ? payload.effectIds : [];
        for (const id of ids) {
          const eff = actor.effects?.get?.(id);
          if (eff) {
            await eff.delete();
          }
        }
        return true;
      }
      case "updateMessage": {
        const message = globalThis.game?.messages?.get?.(payload.messageId);
        if (!message?.update) {
          throw new Error(`ChatMessage "${payload.messageId}" not found for updateMessage.`);
        }
        await message.update({
          content: payload.content,
          flags: payload.flags
        });
        return true;
      }
      default:
        throw new Error(`Unknown GM RPC op "${op}".`);
    }
  });

  function pruneRecentCasts(now) {
    for (const [key, timestamp] of recentCasts.entries()) {
      if (now - timestamp > CAST_DEDUP_MS) {
        recentCasts.delete(key);
      }
    }
  }

  function pairKeyFor(spellId, tokenIdA, tokenIdB) {
    return `${spellId}:${[tokenIdA, tokenIdB].sort().join("-")}`;
  }

  /**
   * Plays a spell event visually (broadcasting across clients) and optionally posts its chat card.
   */
  async function playSpellEvent(spell, eventName, opts = {}) {
    if (!spell || !eventName) return;

    const effective = getEffectiveSpell(spell);
    const casterToken = resolveToken(opts.casterToken ?? opts.casterTokenId);
    const targetToken = resolveToken(opts.targetToken ?? opts.targetTokenId) ?? casterToken;
    const tag = opts.tag ?? buildEffectTag(effective.id, casterToken?.id, targetToken?.id);
    const contextVars = {
      ...buildContextVars({
        spell: effective,
        casterToken,
        targetToken,
        castLevel: opts.castLevel,
        maxTargets: opts.maxTargets,
        targetCount: opts.targetCount,
        incomingDamage: opts.incomingDamage,
        transferDamage: opts.transferDamage,
        damageType: opts.damageType,
        distanceFt: opts.distanceFt
      }),
      ...(opts.vars ?? {})
    };

    if (areAnimationsEnabled()) {
      overlay.syncTextSetting?.(isTextEffectivelyEnabled(effective));
      overlay.playEvent(
        effective,
        eventName,
        {
          tag,
          casterTokenId: casterToken?.id ?? null,
          targetTokenId: targetToken?.id ?? null,
          casterPos: opts.casterPos ?? undefined,
          targetPos: opts.targetPos ?? undefined,
          aoeRadiusPx: opts.aoeRadiusPx ?? undefined,
          delayOffsetMs: Number.isFinite(Number(opts.delayOffsetMs)) ? Number(opts.delayOffsetMs) : 0,
          arcOffsetPx: Number.isFinite(Number(opts.arcOffsetPx)) ? Number(opts.arcOffsetPx) : 0,
          castLevel: contextVars.castLevel,
          damage: contextVars.damage,
          damageType: contextVars.damageType,
          forceText: Boolean(opts.forceText),
          vars: contextVars
        },
        { broadcast: opts.broadcast !== false }
      );
    }

    if (opts.chat !== false) {
      await postEventChatCard({
        spell: effective,
        eventName,
        casterToken,
        targetToken,
        contextVars,
        extraMeta: opts.meta
      });
    }
  }

  /**
   * Applies transfer damage to a target and triggers the spell's onDamage visual pulse.
   */
  async function applyTransferDamage(targetToken, amount, damageType, casterToken, spell = null) {
    const targetActor = targetToken?.actor;
    const numericAmount = Math.floor(Number(amount) || 0);
    if (!targetActor || numericAmount <= 0) return false;

    const resolvedSpell = spell ?? (() => {
      const targetEffect = targetActor.effects?.find?.((e) => !e.disabled && e.flags?.[MODULE_ID]?.isTarget);
      return registry.getSpell(targetEffect?.flags?.[MODULE_ID]?.spellId);
    })();

    const resolvedType = damageType || resolvedSpell?.mechanics?.damageTransfer?.damageType || "necrotic";

    if (resolvedSpell && casterToken && areAnimationsEnabled()) {
      const effective = getEffectiveSpell(resolvedSpell);
      overlay.syncTextSetting?.(isTextEffectivelyEnabled(effective));
      overlay.playEvent(
        effective,
        "onDamage",
        {
          tag: `${buildEffectTag(effective.id, casterToken.id, targetToken.id)}-pulse`,
          casterTokenId: casterToken.id,
          targetTokenId: targetToken.id,
          damage: numericAmount,
          damageType: resolvedType
        },
        { broadcast: true }
      );
    }

    return applyDamageToActor(targetToken, numericAmount, resolvedType);
  }

  /**
   * Breaks a persistent spell effect pair between caster and target, stops animations,
   * clears LoS tracker state, and plays onEnd.
   */
  async function breakEffect(spellId, casterTokenId, targetTokenId, { postChat = true } = {}) {
    const casterToken = resolveToken(casterTokenId);
    const targetToken = resolveToken(targetTokenId);
    const spell = registry.getSpell(spellId);
    const tag = buildEffectTag(spellId, casterTokenId, targetTokenId);
    const pairKey = pairKeyFor(spellId, casterTokenId, targetTokenId);

    if (deletingPairs.has(pairKey)) return;
    deletingPairs.add(pairKey);

    try {
      if (casterToken?.actor?.effects) {
        const casterEffects = casterToken.actor.effects.filter((e) => {
          const f = e.flags?.[MODULE_ID];
          return f && f.spellId === spellId && f.isCaster && f.targetTokenId === targetTokenId;
        });
        for (const eff of casterEffects) {
          await deleteEffectSafely(casterToken.actor, eff.id, overlay);
        }

        if (spell?.mechanics?.concentration) {
          const remaining = casterToken.actor.effects.filter((e) => {
            const f = e.flags?.[MODULE_ID];
            return f && f.spellId === spellId && f.isCaster;
          });
          if (remaining.length === 0) {
            const concEffect = casterToken.actor.effects.find((e) =>
              e.statuses?.has?.("concentrating") ||
              e.getFlag?.("dnd5e", "concentration") ||
              String(e.name ?? "").toLowerCase().includes("concentration")
            );
            if (concEffect) {
              await deleteEffectSafely(casterToken.actor, concEffect.id, overlay);
            }
          }
        }
      }

      if (targetToken?.actor?.effects && targetTokenId !== casterTokenId) {
        const targetEffects = targetToken.actor.effects.filter((e) => {
          const f = e.flags?.[MODULE_ID];
          return f && f.spellId === spellId && f.isTarget && f.casterTokenId === casterTokenId;
        });
        for (const eff of targetEffects) {
          await deleteEffectSafely(targetToken.actor, eff.id, overlay);
        }
      }

      overlay.stopTag(tag, { broadcast: true });
      losWarningTracker.delete(pairKey);

      if (spell) {
        await playSpellEvent(spell, "onEnd", {
          tag: `${tag}-end`,
          casterToken,
          targetToken,
          chat: postChat
        });
      }
    } finally {
      deletingPairs.delete(pairKey);
    }
  }

  /**
   * Breaks all active Concentration Spell Forge effects held by a caster
   * (optionally limited to a single spellId).
   */
  async function breakCasterConcentration(casterToken, casterActor, { onlySpellId = null, postChat = true } = {}) {
    const actor = casterActor ?? casterToken?.actor;
    if (!actor?.effects) return;

    const pairsToBreak = [];
    const seen = new Set();

    for (const eff of actor.effects) {
      if (eff.disabled) continue;
      const flag = eff.flags?.[MODULE_ID];
      if (!flag?.isCaster || !flag?.spellId) continue;
      if (onlySpellId && flag.spellId !== onlySpellId) continue;

      const spell = registry.getSpell(flag.spellId);
      if (!spell?.mechanics?.concentration) continue;

      const pairId = `${flag.spellId}:${flag.casterTokenId}:${flag.targetTokenId}`;
      if (seen.has(pairId)) continue;
      seen.add(pairId);
      pairsToBreak.push({
        spellId: flag.spellId,
        casterTokenId: flag.casterTokenId || casterToken?.id,
        targetTokenId: flag.targetTokenId || flag.casterTokenId || casterToken?.id
      });
    }

    for (const pair of pairsToBreak) {
      await breakEffect(pair.spellId, pair.casterTokenId, pair.targetTokenId, { postChat });
    }
  }

  /**
   * Executes the full spell cast workflow:
   *   1. Applies world/per-spell overrides (getEffectiveSpell)
   *   2. Interactive Range Ring + Cursor AoE placement (when enabled)
   *   3. Cast & Roll Dialog with Sculpt Spells / Careful Spell + real Foundry Roll + DM Resolution Card
   *   4. Standard target limit validation, ActiveEffects, animations, and chat cards
   */
  async function executeSpellCast(baseSpell, opts = {}) {
    if (!baseSpell) return null;

    const spell = getEffectiveSpell(baseSpell);
    if (spell.enabled === false) {
      return null;
    }

    const globalCfg = getGlobalConfig();
    const casterToken = resolveToken(
      opts.casterToken ?? opts.casterTokenId ?? globalThis.canvas?.tokens?.controlled?.[0],
      opts.casterActor ?? opts.item?.actor
    );
    const casterActor = opts.casterActor ?? casterToken?.actor ?? opts.item?.actor ?? null;

    if (!casterToken) {
      globalThis.ui?.notifications?.warn?.(`Spell Forge: No caster token found for "${spell.name}".`);
      return null;
    }

    const mech = spell.mechanics ?? {};
    const aoeCfg = mech.aoe ?? {};
    const diceCfg = mech.dice ?? {};
    const saveCfg = mech.save ?? {};
    const attackCfg = mech.attackRoll ?? {};
    const healingCfg = mech.healing ?? {};
    const statusCfg = mech.statusEffect ?? {};
    const isHealing = Boolean(healingCfg.enabled);
    const isSaveOnly = isSaveOnlyEffectSpell(spell);
    const isMultiHit = isMultiHitSpell(spell);
    const multiHitCfg = mech.multiHit ?? {};
    const rawBaseLevel = Number(mech.baseLevel ?? 1);
    let castLevel = Number(
      rawBaseLevel === 0 && opts.castLevel === undefined
        ? 0
        : (opts.castLevel ?? opts.item?.system?.level ?? rawBaseLevel)
    );
    if (!Number.isFinite(castLevel)) castLevel = rawBaseLevel === 0 ? 0 : 1;

    const maxTargets = isMultiHit ? calculateHitCount(mech, castLevel) : calculateMaxTargets(mech, castLevel);

    // Step 1: Optional Interactive Range Ring + Cursor AoE Placement OR Self-Centered AoE OR Multi-Target Picking
    let placement = null;
    let pickedTargets = null;
    let pickedAllocations = null;
    const isSelfCenteredAoe = Boolean(aoeCfg.enabled && Number(mech.rangeFt ?? 0) === 0);

    if (isSelfCenteredAoe) {
      const gridSize = Number(globalThis.canvas?.scene?.grid?.size ?? 100);
      const gridDist = Number(globalThis.canvas?.scene?.grid?.distance ?? 5);
      const pxPerFt = gridSize > 0 && gridDist > 0 ? gridSize / gridDist : 20;
      const sizePx = Math.max(10, Number(aoeCfg.sizeFt ?? 15) * pxPerFt);
      const widthPx = Math.max(5, Number(aoeCfg.widthFt ?? 5) * pxPerFt);
      const res = findTokensInAoe({
        tokens: collectSceneTokensForAoe(),
        origin: casterToken.center,
        casterPos: casterToken.center,
        casterId: casterToken.id,
        shape: aoeCfg.shape || "sphere",
        sizePx,
        widthPx,
        includeCaster: false
      });
      placement = {
        origin: casterToken.center,
        targets: res.enemies.map((e) => e.token),
        enemies: res.enemies.map((e) => e.token),
        allies: res.allies.map((e) => e.token),
        sizePx,
        widthPx,
        distanceFt: 0,
        rangeExceeded: false
      };
    } else if (aoeCfg.enabled && globalCfg.enableInteractiveTargeting && !opts.skipTargeting) {
      placement = await startInteractiveTargeting({
        spell,
        casterToken,
        overlay,
        castLevel
      });
      if (!placement) {
        return null; // User cancelled targeting
      }
    } else if (!aoeCfg.enabled && !canDefaultToSelf(spell) && globalCfg.enableInteractiveTargeting && !opts.skipTargeting) {
      const preTargets = normalizeTargets(
        opts.targets ?? (opts.targetToken ? [opts.targetToken] : globalThis.game?.user?.targets)
      );
      if (isMultiHit || maxTargets > 1 || preTargets.length === 0) {
        const picked = await startMultiTargetPicking({
          spell,
          casterToken,
          overlay,
          castLevel,
          maxTargets,
          initialTargetIds: preTargets.map((t) => t.id),
          allowDuplicates: isMultiHit && multiHitCfg.allowDuplicateTargets !== false,
          unitLabel: multiHit ? multiHitCfg.unitLabel : undefined
        });
        if (!picked) {
          return null; // User cancelled multi-target picking
        }
        pickedTargets = normalizeTargets(picked.targets);
        pickedAllocations = Array.isArray(picked.allocations) ? picked.allocations : null;
      }
    }

    // Enforce 5e rule: only 1 active Concentration spell per caster
    if (mech.concentration && casterActor) {
      await breakCasterConcentration(casterToken, casterActor, { postChat: true });
    }

    // Step 1a: Multi-Hit / Charge Allocation workflow (Magic Missile, Scorching Ray, Eldritch Blast)
    if (isMultiHit) {
      const baseTargets = pickedTargets ?? normalizeTargets(
        opts.targets ?? (opts.targetToken ? [opts.targetToken] : globalThis.game?.user?.targets)
      );
      const initialAllocs = pickedAllocations ?? (() => {
        const list = [];
        const budget = Math.max(1, calculateHitCount(mech, castLevel));
        for (let i = 0; i < Math.min(baseTargets.length, budget); i += 1) {
          list.push({ tokenId: baseTargets[i].id, count: 1, token: baseTargets[i] });
        }
        return list;
      })();

      if (initialAllocs.length === 0) {
        await playSpellEvent(spell, "onNoTargets", {
          casterToken,
          targetToken: casterToken,
          castLevel,
          maxTargets,
          targetCount: 0,
          chat: opts.chat !== false
        });
        return { spell, casterToken, targets: [], maxTargets, castLevel };
      }

      const unitLabel = String(multiHitCfg.unitLabel || "hit").trim() || "hit";
      const staggerMs = Math.max(0, Number(multiHitCfg.staggerMs ?? 120));
      const arcSpread = Number(multiHitCfg.arcSpread ?? 55);
      let finalAllocations = initialAllocs.map((a) => ({
        tokenId: a.tokenId,
        count: a.count,
        token: a.token ?? resolveToken(a.tokenId)
      })).filter((a) => a.token && a.count > 0);
      let chosenFormula = computeUpcastFormula(diceCfg, rawBaseLevel, castLevel) || diceCfg.formula || "1d4+1";
      let rollMode = multiHitCfg.rollMode === "singleShared" ? "singleShared" : "perHit";

      if (globalCfg.enableDiceDialog && !opts.skipDiceDialog && typeof globalThis.Dialog === "function") {
        const sceneAvailable = collectSceneTokensForAoe()
          .filter((entry) => {
            if (mech.targetFilter === "enemy") return entry.id !== casterToken.id && !entry.isAlly;
            if (mech.targetFilter === "ally") return entry.isAlly || entry.id === casterToken.id;
            return entry.id !== casterToken.id;
          })
          .map((entry) => entry.token);

        const dialogResult = await openCastRollDialog({
          spell,
          casterToken,
          casterActor,
          castLevel,
          placement: {
            origin: baseTargets[0]?.center ?? casterToken.center,
            targets: baseTargets,
            enemies: baseTargets.filter((t) => !isTokenAlly(t)),
            allies: baseTargets.filter((t) => isTokenAlly(t))
          },
          autoDetectFriendlyFire: false,
          initialAllocations: finalAllocations,
          availableTargets: sceneAvailable
        });
        if (!dialogResult) return null;

        castLevel = dialogResult.castLevel;
        chosenFormula = dialogResult.formula || chosenFormula;
        rollMode = dialogResult.rollMode || rollMode;
        if (Array.isArray(dialogResult.allocations) && dialogResult.allocations.length > 0) {
          finalAllocations = dialogResult.allocations
            .map((a) => ({ tokenId: a.tokenId, count: a.count, token: resolveToken(a.tokenId) }))
            .filter((a) => a.token && a.count > 0);
        }
      }

      if (finalAllocations.length === 0) return null;

      const expanded = expandHitAllocations(finalAllocations);
      const damageType = diceCfg.damageType || mech.damageType || "force";
      const toHit = Number(attackCfg.bonus ?? casterActor?.system?.attributes?.spellatk ?? 7);
      const unitTitle = unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1);
      let grandTotal = 0;
      let resTargets = [];
      let rollBreakdownSummary = "";

      if (attackCfg.enabled) {
        // Attack-Roll Multi-Hit (Scorching Ray, Eldritch Blast)
        const byTarget = new Map();
        for (const entry of finalAllocations) {
          byTarget.set(entry.tokenId, {
            token: entry.token,
            hitCount: entry.count,
            attackHits: [],
            subtotal: 0
          });
        }

        for (const hit of expanded) {
          const targetToken = hit.token ?? resolveToken(hit.tokenId);
          if (!targetToken) continue;
          const targetAc = Number(targetToken.actor?.system?.attributes?.ac?.value ?? 10);
          const atk = await evaluateAttackRoll(toHit, targetAc);
          const hitFormula = atk.crit ? doubleDiceFormulaForCrit(chosenFormula) : chosenFormula;
          const dmg = await evaluateRoll(hitFormula);
          const dealt = atk.hit ? dmg.total : 0;

          await playSpellEvent(spell, "onCast", {
            casterToken,
            targetToken,
            castLevel,
            damage: dealt,
            damageType,
            delayOffsetMs: hit.globalHitIndex * staggerMs,
            arcOffsetPx: hit.arcOffset * arcSpread,
            chat: false
          });

          const bucket = byTarget.get(hit.tokenId);
          if (bucket) {
            bucket.subtotal += dealt;
            grandTotal += dealt;
            bucket.attackHits.push({
              label: `${unitTitle} ${hit.hitIndex + 1}`,
              hit: atk.hit,
              crit: atk.crit,
              total: atk.total,
              detail: atk.detail,
              damage: dealt,
              damageType,
              formula: hitFormula,
              breakdown: dmg.breakdown
            });
          }
        }

        resTargets = Array.from(byTarget.values()).map((bucket) => ({
          tokenId: bucket.token.id,
          name: bucket.token.name,
          isAlly: isTokenAlly(bucket.token),
          protection: "none",
          saveOutcome: "failed",
          saveRollTotal: null,
          saveRollDetail: "",
          hitCount: bucket.hitCount,
          attackHits: bucket.attackHits,
          calculatedDamage: bucket.subtotal,
          applied: bucket.subtotal <= 0,
          appliedDamage: bucket.subtotal <= 0 ? 0 : null
        }));
        rollBreakdownSummary = `${expanded.length} ${unitLabel}(s) rolled vs AC`;
      } else {
        // Auto-Hit Multi-Hit (Magic Missile)
        const mhResult = rollMultiHitDamage({
          allocations: finalAllocations,
          formula: chosenFormula,
          rollMode
        });
        grandTotal = mhResult.totalDamage;

        for (const hit of expanded) {
          const targetToken = hit.token ?? resolveToken(hit.tokenId);
          if (!targetToken) continue;
          await playSpellEvent(spell, "onCast", {
            casterToken,
            targetToken,
            castLevel,
            damage: grandTotal,
            damageType,
            delayOffsetMs: hit.globalHitIndex * staggerMs,
            arcOffsetPx: hit.arcOffset * arcSpread,
            chat: false
          });
        }

        resTargets = mhResult.perTarget.map((pt) => {
          const tok = resolveToken(pt.tokenId);
          const breakdown = rollMode === "singleShared" && mhResult.sharedRoll
            ? `${pt.count} x ${mhResult.sharedRoll.total} (${mhResult.sharedRoll.breakdown})`
            : `[${pt.hits.map((h) => h.total).join(" + ")}]`;
          return {
            tokenId: pt.tokenId,
            name: tok?.name || pt.tokenId,
            isAlly: tok ? isTokenAlly(tok) : false,
            protection: "none",
            saveOutcome: "failed",
            saveRollTotal: null,
            saveRollDetail: "",
            hitCount: pt.count,
            hitBreakdown: breakdown,
            calculatedDamage: pt.subtotal,
            applied: false,
            appliedDamage: null
          };
        });
        rollBreakdownSummary = rollMode === "singleShared" && mhResult.sharedRoll
          ? `Shared ${chosenFormula}: ${mhResult.sharedRoll.breakdown}`
          : `${expanded.length} x ${chosenFormula}`;
      }

      const resolution = {
        spellId: spell.id,
        spellName: spell.name,
        accentColor: spell.events?.onCast?.chat?.accentColor || "#a855f7",
        icon: spell.events?.onCast?.chat?.icon || "",
        castLevel,
        casterId: casterToken.id,
        casterName: casterToken.name,
        rollFormula: `${expanded.length} x ${chosenFormula}`,
        rollTotal: grandTotal,
        rollBreakdown: rollBreakdownSummary,
        damageType,
        isMultiHit: true,
        isAutoHit: Boolean(mech.autoHit),
        unitLabel,
        saveAbility: "",
        saveDc: null,
        halfOnSave: false,
        protectionMode: "none",
        targets: resTargets
      };

      const html = renderResolutionCardHtml(resolution, {
        isGM: true,
        viewRole: "gm",
        showDmBadges: true,
        assetBasePath: ASSET_BASE_PATH
      });
      const speaker = globalThis.ChatMessage?.getSpeaker
        ? globalThis.ChatMessage.getSpeaker({ token: casterToken })
        : undefined;

      await globalThis.ChatMessage.create({
        speaker,
        content: html,
        flags: {
          [MODULE_ID]: {
            spellId: spell.id,
            resolution
          }
        }
      });

      return { spell, casterToken, targets: finalAllocations.map((a) => a.token), allocations: finalAllocations, resolution, castLevel };
    }

    // Step 1b: Save-Only Condition / Tether Effect Spells (e.g. Hold Person, Web, Life Tether)
    if (isSaveOnly) {
      const saveTargets = placement?.targets ?? pickedTargets ?? normalizeTargets(
        opts.targets ?? (opts.targetToken ? [opts.targetToken] : globalThis.game?.user?.targets)
      );

      if (saveTargets.length === 0) {
        await playSpellEvent(spell, "onNoTargets", {
          casterToken,
          targetToken: casterToken,
          castLevel,
          maxTargets,
          targetCount: 0,
          chat: opts.chat !== false
        });
        return { spell, casterToken, targets: [], maxTargets, castLevel };
      }

      const saveDc = getActorSpellDc(casterActor, saveCfg.defaultDc ?? 14);
      const resTargets = saveTargets.map((tok) => ({
        tokenId: tok.id,
        name: tok.name,
        isAlly: isTokenAlly(tok),
        protection: "none",
        saveOutcome: "pending",
        saveRollTotal: null,
        saveRollDetail: "",
        calculatedDamage: 0,
        statusApplied: false,
        broken: false,
        applied: false,
        appliedDamage: null
      }));

      const resolution = {
        spellId: spell.id,
        spellName: spell.name,
        accentColor: spell.events?.onCast?.chat?.accentColor || aoeCfg.color || "#9333ea",
        icon: spell.events?.onCast?.chat?.icon || "",
        castLevel,
        casterId: casterToken.id,
        casterName: casterToken.name,
        rollFormula: "",
        rollTotal: 0,
        rollBreakdown: "",
        damageType: "",
        isSaveOnly: true,
        statusId: statusCfg.id || "",
        statusLabel: statusCfg.label || spell.name,
        repeatSaveEndOfTurn: Boolean(statusCfg.repeatSaveEndOfTurn),
        repeatSaveAbility: statusCfg.repeatSaveAbility || saveCfg.ability || "wis",
        saveAbility: saveCfg.ability || "wis",
        saveDc,
        halfOnSave: false,
        protectionMode: "none",
        targets: resTargets
      };

      const html = renderResolutionCardHtml(resolution, {
        isGM: true,
        viewRole: "gm",
        showDmBadges: true,
        assetBasePath: ASSET_BASE_PATH
      });
      const speaker = globalThis.ChatMessage?.getSpeaker
        ? globalThis.ChatMessage.getSpeaker({ token: casterToken })
        : undefined;

      await globalThis.ChatMessage.create({
        speaker,
        content: html,
        flags: {
          [MODULE_ID]: {
            spellId: spell.id,
            resolution
          }
        }
      });

      return { spell, casterToken, targets: saveTargets, resolution, castLevel };
    }

    // Step 2a: Spell Attack Roll workflow (e.g. Guiding Bolt, Witch Bolt)
    if (attackCfg.enabled && globalCfg.enableDiceDialog && !opts.skipDiceDialog) {
      const attackTargets = placement?.targets ?? pickedTargets ?? normalizeTargets(
        opts.targets ?? (opts.targetToken ? [opts.targetToken] : globalThis.game?.user?.targets)
      );
      if (attackTargets.length === 0) {
        await playSpellEvent(spell, "onNoTargets", {
          casterToken,
          targetToken: casterToken,
          castLevel,
          maxTargets,
          targetCount: 0,
          chat: opts.chat !== false
        });
        return { spell, casterToken, targets: [], maxTargets, castLevel };
      }

      const baseLevel = Math.max(1, Number(mech.baseLevel ?? 1));
      const baseFormula = computeUpcastFormula(diceCfg, baseLevel, castLevel) || diceCfg.formula || "1d6";
      const toHit = Number(attackCfg.bonus ?? casterActor?.system?.attributes?.spellatk ?? 7);
      const damageType = diceCfg.damageType || mech.damageType || "radiant";
      const persistent = isPersistentSpell(spell);
      const effectIcon = opts.item?.img || `${ASSET_BASE_PATH}spark-orb.svg`;
      const durationSeconds = Number(mech.durationSeconds ?? 0);
      const durationRounds = Number(mech.durationRounds ?? 0);
      const durationData = (durationSeconds > 0 || durationRounds > 0)
        ? {
            seconds: durationSeconds > 0 ? durationSeconds : undefined,
            rounds: durationRounds > 0 ? durationRounds : undefined
          }
        : {};

      const cards = [];
      for (const targetToken of attackTargets) {
        const targetAc = Number(targetToken.actor?.system?.attributes?.ac?.value ?? 10);
        const attackRoll = await evaluateAttackRoll(toHit, targetAc);
        const finalFormula = attackRoll.crit ? doubleDiceFormulaForCrit(baseFormula) : baseFormula;
        const dmgRoll = await evaluateRoll(finalFormula);
        const tag = buildEffectTag(spell.id, casterToken.id, targetToken.id);

        if (persistent && attackRoll.hit && casterActor) {
          await createEffectSafely(casterActor, buildStatusEffectData({
            spell,
            casterToken,
            casterActor,
            targetToken,
            effectTag: tag,
            castLevel,
            originUuid: opts.item?.uuid ?? undefined,
            isCaster: true,
            isTarget: false,
            iconPath: effectIcon
          }), overlay);
          if (targetToken.actor) {
            await createEffectSafely(targetToken.actor, buildStatusEffectData({
              spell,
              casterToken,
              casterActor,
              targetToken,
              effectTag: tag,
              castLevel,
              originUuid: opts.item?.uuid ?? undefined,
              isCaster: false,
              isTarget: true,
              iconPath: effectIcon
            }), overlay);
          }
        }

        await playSpellEvent(spell, "onCast", {
          tag,
          casterToken,
          targetToken,
          castLevel,
          damage: dmgRoll.total,
          damageType,
          chat: false
        });

        const attackData = {
          attackerId: casterToken.id,
          attackerName: casterToken.name,
          targetId: targetToken.id,
          targetName: targetToken.name,
          actionName: spell.name,
          spellId: spell.id,
          attackRoll,
          damageFormula: finalFormula,
          damageTotal: dmgRoll.total,
          damageBreakdown: dmgRoll.breakdown,
          damageType,
          isSpell: true,
          applied: false
        };
        cards.push(attackData);

        const html = renderAttackCardHtml({
          ...attackData,
          viewRole: "gm",
          isGM: true
        });
        const speaker = globalThis.ChatMessage?.getSpeaker
          ? globalThis.ChatMessage.getSpeaker({ token: casterToken })
          : undefined;
        await globalThis.ChatMessage.create({
          speaker,
          content: html,
          flags: {
            [MODULE_ID]: {
              spellId: spell.id,
              attack: attackData
            }
          }
        });
      }

      return { spell, casterToken, targets: attackTargets, attacks: cards, castLevel };
    }

    // Step 2b: Optional Cast & Roll Dialog with Selected Targets / Sculpt Spells / Careful Spell / Healing
    if (diceCfg.enabled && globalCfg.enableDiceDialog && !opts.skipDiceDialog) {
      const baseTargets = placement?.targets ?? pickedTargets ?? normalizeTargets(
        opts.targets ?? (opts.targetToken ? [opts.targetToken] : globalThis.game?.user?.targets)
      );
      const effectivePlacement = placement ?? {
        origin: baseTargets[0]?.center ?? casterToken.center,
        targets: baseTargets,
        enemies: baseTargets.filter((t) => !isTokenAlly(t)),
        allies: baseTargets.filter((t) => isTokenAlly(t)),
        sizePx: undefined,
        distanceFt: 0
      };

      const dialogResult = await openCastRollDialog({
        spell,
        casterToken,
        casterActor,
        castLevel,
        placement: effectivePlacement,
        autoDetectFriendlyFire: globalCfg.autoDetectFriendlyFire,
        lastPhrase: lastPhraseBySpell.get(spell.id) || ""
      });
      if (!dialogResult) {
        return null; // User cancelled dialog
      }

      const phrasePool = mech.phrasePool;
      const chosenPhrase = String(dialogResult.phrase || "").trim() ||
        (phrasePool?.enabled
          ? pickRandomPhrase(phrasePool, { lastPhrase: lastPhraseBySpell.get(spell.id) || "" })
          : "");
      if (chosenPhrase) {
        lastPhraseBySpell.set(spell.id, chosenPhrase);
      }

      castLevel = dialogResult.castLevel;
      const selectedSet = Array.isArray(dialogResult.selectedTargetIds)
        ? new Set(dialogResult.selectedTargetIds)
        : null;
      const activeTargets = selectedSet
        ? effectivePlacement.targets.filter((t) => selectedSet.has(t.id))
        : effectivePlacement.targets;

      if (activeTargets.length === 0) {
        globalThis.ui?.notifications?.warn?.("Spell Forge: No targets selected.");
        return null;
      }

      const protectedSet = new Set(dialogResult.protectedIds ?? []);

      // Untarget Sculpted allies in Foundry UI
      if (dialogResult.protectionMode === "sculpt" && protectedSet.size > 0) {
        const remainingIds = activeTargets
          .filter((t) => !protectedSet.has(t.id))
          .map((t) => t.id);
        if (typeof globalThis.game?.user?.updateTokenTargets === "function") {
          globalThis.game.user.updateTokenTargets(remainingIds);
        }
      }

      const rollResult = await evaluateRoll(dialogResult.formula);
      const damageType = diceCfg.damageType || mech.damageType || "fire";
      const halfOnSave = saveCfg.halfOnSave !== false;

      if (placement) {
        // AoE spell: play animation once to placed origin with AoE radius
        await playSpellEvent(spell, "onCast", {
          casterToken,
          targetToken: activeTargets[0] ?? casterToken,
          targetPos: placement.origin,
          aoeRadiusPx: placement.sizePx,
          castLevel,
          damage: rollResult.total,
          damageType,
          distanceFt: placement.distanceFt,
          vars: chosenPhrase ? { phrase: chosenPhrase } : undefined,
          chat: false
        });
      } else {
        // Multi-target / targeted dice spell (e.g. Chain Lightning, Vicious Mockery)
        for (const targetToken of activeTargets) {
          await playSpellEvent(spell, "onCast", {
            casterToken,
            targetToken,
            castLevel,
            damage: rollResult.total,
            damageType,
            vars: chosenPhrase ? { phrase: chosenPhrase } : undefined,
            chat: false
          });
        }
      }

      const resTargets = activeTargets.map((tok) => {
        const isProtected = !isHealing && protectedSet.has(tok.id);
        const protection = isProtected ? dialogResult.protectionMode : "none";
        const isSculpted = protection === "sculpt";
        const saveOutcome = isHealing
          ? "auto-saved"
          : (isProtected ? "auto-saved" : (saveCfg.enabled ? "pending" : "failed"));
        const calculatedDamage = isHealing
          ? rollResult.total
          : (isSculpted
            ? 0
            : computeTargetDamage({
                totalDamage: rollResult.total,
                saveOutcome,
                halfOnSave,
                protection
              }));
        return {
          tokenId: tok.id,
          name: tok.name,
          isAlly: isTokenAlly(tok),
          protection,
          saveOutcome,
          saveRollTotal: null,
          saveRollDetail: "",
          calculatedDamage,
          applied: isSculpted,
          appliedDamage: isSculpted ? 0 : null
        };
      });

      const resolution = {
        spellId: spell.id,
        spellName: spell.name,
        accentColor: spell.events?.onCast?.chat?.accentColor || (isHealing ? "#34d399" : aoeCfg.color || "#ff6a1a"),
        icon: spell.events?.onCast?.chat?.icon || "",
        castLevel,
        casterId: casterToken.id,
        casterName: casterToken.name,
        rollFormula: rollResult.formula,
        rollTotal: rollResult.total,
        rollBreakdown: rollResult.breakdown,
        damageType: isHealing ? "healing" : damageType,
        isHealing,
        isAutoHit: Boolean(mech.autoHit),
        phrase: chosenPhrase,
        applyDisadvantageOnFail: Boolean(mech.applyDisadvantageOnFail),
        saveAbility: !isHealing && saveCfg.enabled ? (saveCfg.ability || "dex") : "",
        saveDc: dialogResult.saveDc,
        halfOnSave,
        protectionMode: isHealing ? "none" : dialogResult.protectionMode,
        targets: resTargets
      };

      const html = renderResolutionCardHtml(resolution, {
        isGM: true,
        viewRole: "gm",
        showDmBadges: true,
        assetBasePath: ASSET_BASE_PATH
      });
      const speaker = globalThis.ChatMessage?.getSpeaker
        ? globalThis.ChatMessage.getSpeaker({ token: casterToken })
        : undefined;

      await globalThis.ChatMessage.create({
        speaker,
        content: html,
        flags: {
          [MODULE_ID]: {
            spellId: spell.id,
            resolution
          }
        }
      });

      return { spell, casterToken, targets: activeTargets, resolution, castLevel };
    }

    // Standard / persistent spell workflow
    let targets = placement?.targets
      ? normalizeTargets(placement.targets)
      : (pickedTargets ?? normalizeTargets(
          opts.targets ?? (opts.targetToken ? [opts.targetToken] : globalThis.game?.user?.targets)
        ));

    if (targets.length === 0) {
      if (placement) {
        await playSpellEvent(spell, "onCast", {
          casterToken,
          targetToken: casterToken,
          targetPos: placement.origin,
          aoeRadiusPx: placement.sizePx,
          castLevel,
          maxTargets,
          targetCount: 0,
          distanceFt: placement.distanceFt,
          chat: opts.chat !== false
        });
        return { spell, casterToken, targets: [], maxTargets, castLevel };
      }

      if (canDefaultToSelf(spell)) {
        targets = [casterToken];
      } else {
        await playSpellEvent(spell, "onNoTargets", {
          casterToken,
          targetToken: casterToken,
          castLevel,
          maxTargets,
          targetCount: 0,
          chat: opts.chat !== false
        });
        return { spell, casterToken, targets: [], maxTargets, castLevel };
      }
    }

    if (!placement && targets.length > maxTargets) {
      await playSpellEvent(spell, "onTargetLimit", {
        casterToken,
        targetToken: targets[0],
        castLevel,
        maxTargets,
        targetCount: targets.length,
        chat: opts.chat !== false
      });
      targets = targets.slice(0, maxTargets);
    }

    const persistent = isPersistentSpell(spell);
    const effectIcon = opts.item?.img || `${ASSET_BASE_PATH}spark-orb.svg`;
    const durationSeconds = Number(mech.durationSeconds ?? 0);
    const durationRounds = Number(mech.durationRounds ?? 0);
    const durationData = (durationSeconds > 0 || durationRounds > 0)
      ? {
          seconds: durationSeconds > 0 ? durationSeconds : undefined,
          rounds: durationRounds > 0 ? durationRounds : undefined
        }
      : {};

    for (const targetToken of targets) {
      const targetActor = targetToken.actor;
      const tag = buildEffectTag(spell.id, casterToken.id, targetToken.id);

      if (persistent && casterActor) {
        const isSelf = targetToken.id === casterToken.id;

        if (isSelf) {
          await createEffectSafely(casterActor, buildStatusEffectData({
            spell,
            casterToken,
            casterActor,
            targetToken,
            effectTag: tag,
            castLevel,
            originUuid: opts.item?.uuid ?? undefined,
            isCaster: true,
            isTarget: false,
            iconPath: effectIcon
          }), overlay);
        } else {
          await createEffectSafely(casterActor, buildStatusEffectData({
            spell,
            casterToken,
            casterActor,
            targetToken,
            effectTag: tag,
            castLevel,
            originUuid: opts.item?.uuid ?? undefined,
            isCaster: true,
            isTarget: false,
            iconPath: effectIcon
          }), overlay);

          if (targetActor) {
            await createEffectSafely(targetActor, buildStatusEffectData({
              spell,
              casterToken,
              casterActor,
              targetToken,
              effectTag: tag,
              castLevel,
              originUuid: opts.item?.uuid ?? undefined,
              isCaster: false,
              isTarget: true,
              iconPath: effectIcon
            }), overlay);
          }
        }
      }

      if (persistent) {
        overlay.stopTag(tag, { broadcast: true });
      }

      await playSpellEvent(spell, "onCast", {
        tag,
        casterToken,
        targetToken,
        targetPos: placement?.origin ?? undefined,
        aoeRadiusPx: placement?.sizePx ?? undefined,
        castLevel,
        maxTargets,
        targetCount: targets.length,
        distanceFt: placement?.distanceFt ?? undefined,
        chat: opts.chat !== false
      });

      const customHook = registry.getCustomHook(spell.id);
      if (typeof customHook?.onCast === "function") {
        try {
          await customHook.onCast({ spell, casterToken, targetToken, castLevel, overlay, registry });
        } catch (err) {
          console.warn(`[${MODULE_ID}] Custom hook onCast error for "${spell.id}":`, err);
        }
      }
    }

    return { spell, casterToken, targets, maxTargets, castLevel };
  }

  // Expose reusable helpers for main.js Macro API
  apiHelpers.executeSpellCast = executeSpellCast;
  apiHelpers.playSpellEvent = playSpellEvent;
  apiHelpers.breakEffect = breakEffect;
  apiHelpers.applyTransferDamage = applyTransferDamage;

  /**
   * Updates a ChatMessage holding a DM Resolution Card after save rolls or damage application.
   */
  async function updateMessageSafely(message, content, nextFlags) {
    if (!message) return;
    const canModify = globalThis.game?.user?.isGM ||
      (typeof message.canUserModify === "function" && message.canUserModify(globalThis.game?.user, "update"));

    if (!canModify && overlay?.requestAsGM && message.id) {
      try {
        await overlay.requestAsGM("updateMessage", {
          messageId: message.id,
          content,
          flags: nextFlags
        });
        return;
      } catch (err) {
        console.warn(`[${MODULE_ID}] GM-delegated updateMessage failed:`, err);
      }
    }

    if (typeof message.update === "function") {
      try {
        await message.update({ content, flags: nextFlags });
      } catch (err) {
        globalThis.ui?.notifications?.warn?.("Spell Forge: Unable to update chat card.");
        console.warn(`[${MODULE_ID}] Failed to update ChatMessage:`, err);
      }
    }
  }

  async function updateResolutionMessage(message, resolution) {
    const html = renderResolutionCardHtml(resolution, {
      isGM: true,
      viewRole: "gm",
      showDmBadges: true,
      assetBasePath: ASSET_BASE_PATH
    });
    await updateMessageSafely(message, html, {
      [MODULE_ID]: {
        ...(message?.flags?.[MODULE_ID] ?? {}),
        resolution
      }
    });
  }

  async function updateConcentrationMessage(message, concentrationCheck) {
    const html = renderConcentrationCheckHtml({
      ...concentrationCheck,
      viewRole: "gm",
      isGM: true
    });
    await updateMessageSafely(message, html, {
      [MODULE_ID]: {
        ...(message?.flags?.[MODULE_ID] ?? {}),
        concentrationCheck
      }
    });
  }

  async function updateAttackMessage(message, attackData) {
    const html = renderAttackCardHtml({
      ...attackData,
      viewRole: "gm",
      isGM: true
    });
    await updateMessageSafely(message, html, {
      [MODULE_ID]: {
        ...(message?.flags?.[MODULE_ID] ?? {}),
        attack: attackData
      }
    });
  }

  async function updateBreakSaveMessage(message, breakSaveData) {
    const html = renderBreakSaveCardHtml({
      ...breakSaveData,
      viewRole: "gm",
      isGM: true
    });
    await updateMessageSafely(message, html, {
      [MODULE_ID]: {
        ...(message?.flags?.[MODULE_ID] ?? {}),
        breakSave: breakSaveData
      }
    });
  }

  async function applyFailedSaveStatusAndVisual(resolution, row, tok) {
    const baseSpell = registry.getSpell(resolution.spellId);
    if (!baseSpell || !tok) return;
    const eff = getEffectiveSpell(baseSpell);
    const casterToken = resolveToken(resolution.casterId);
    const casterActor = casterToken?.actor ?? null;
    const tag = buildEffectTag(eff.id, resolution.casterId, tok.id);

    if (casterActor) {
      await createEffectSafely(casterActor, buildStatusEffectData({
        spell: eff,
        casterToken,
        casterActor,
        targetToken: tok,
        effectTag: tag,
        castLevel: resolution.castLevel,
        isCaster: true,
        isTarget: false
      }), overlay);
    }

    if (tok.actor) {
      await createEffectSafely(tok.actor, buildStatusEffectData({
        spell: eff,
        casterToken,
        casterActor,
        targetToken: tok,
        effectTag: tag,
        castLevel: resolution.castLevel,
        isCaster: false,
        isTarget: true
      }), overlay);
    }

    row.statusApplied = true;

    if (areAnimationsEnabled()) {
      overlay.syncTextSetting?.(isTextEffectivelyEnabled(eff));
      overlay.playEvent(eff, "onCast", {
        tag,
        casterTokenId: resolution.casterId,
        targetTokenId: tok.id,
        castLevel: resolution.castLevel
      }, { broadcast: true });
    }
  }

  /**
   * Deduplicated cast handler shared by dnd5e.useItem (v3.x) and dnd5e.postUseActivity (v4.x).
   */
  async function handleItemCast(item, { castLevel = null, targets = null } = {}) {
    if (!item) return;
    const spell = registry.matchItem(item);
    if (!spell) return;

    const actor = item.actor ?? null;
    const casterToken = resolveToken(null, actor);
    const dedupKey = `${actor?.id ?? "no-actor"}:${item.id ?? spell.id}:${casterToken?.id ?? ""}`;
    const now = Date.now();

    pruneRecentCasts(now);
    if (recentCasts.has(dedupKey)) return;
    recentCasts.set(dedupKey, now);

    const resolvedLevel = Number(
      castLevel ?? item.system?.level ?? spell.mechanics?.baseLevel ?? 1
    );

    await executeSpellCast(spell, {
      item,
      casterActor: actor,
      casterToken,
      castLevel: resolvedLevel,
      targets
    });
  }

  // 1a. D&D 5e v3.x cast detection
  globalThis.Hooks.on("dnd5e.useItem", (item, config, options) => {
    const castLevel = config?.slotLevel ??
      config?.spellLevel ??
      options?.flags?.dnd5e?.use?.spellLevel ??
      item?.system?.level;
    handleItemCast(item, { castLevel });
  });

  // 1b. D&D 5e v4.x activity cast detection
  globalThis.Hooks.on("dnd5e.postUseActivity", (activity, usageConfig, results) => {
    const item = activity?.item;
    if (!item) return;
    const castLevel = results?.message?.flags?.dnd5e?.use?.spellLevel ??
      usageConfig?.scaling ??
      usageConfig?.spell?.slot ??
      item.system?.level;
    handleItemCast(item, { castLevel });
  });

  // 2a. Native damage transfer detection before damage commits
  globalThis.Hooks.on("dnd5e.preApplyDamage", (actor, amount, updates, options) => {
    if (!actor || options?.[MODULE_ID]?.isDamageTransfer) return;
    if (!shouldHandleAuthority()) return;

    const incomingDamage = typeof amount === "number" ? amount : Number(amount) || 0;
    if (incomingDamage <= 0) return;

    const casterEffects = (actor.effects ?? []).filter((e) => {
      if (e.disabled) return false;
      const flag = e.flags?.[MODULE_ID];
      return Boolean(flag?.isCaster && flag?.spellId);
    });
    if (casterEffects.length === 0) return;

    const promptedConcSpells = new Set();

    for (const effect of casterEffects) {
      const flag = effect.flags[MODULE_ID];
      const baseSpell = registry.getSpell(flag.spellId);
      const spell = baseSpell ? getEffectiveSpell(baseSpell) : null;
      if (!spell || spell.enabled === false) continue;

      const casterToken = resolveToken(flag.casterTokenId, actor);

      // 5e Concentration Check prompt (once per spell on damage taken)
      if (spell.mechanics?.concentration && !promptedConcSpells.has(spell.id)) {
        promptedConcSpells.add(spell.id);
        const dc = computeConcentrationDc(incomingDamage);
        const concCheck = {
          casterId: casterToken?.id ?? "",
          casterName: casterToken?.name ?? actor.name,
          spellId: spell.id,
          spellName: spell.name,
          damage: incomingDamage,
          dc,
          status: "pending",
          rollTotal: null,
          rollDetail: ""
        };
        const html = renderConcentrationCheckHtml({
          ...concCheck,
          viewRole: "gm",
          isGM: true
        });
        const speaker = casterToken && globalThis.ChatMessage?.getSpeaker
          ? globalThis.ChatMessage.getSpeaker({ token: casterToken })
          : undefined;
        globalThis.ChatMessage.create({
          speaker,
          content: html,
          flags: {
            [MODULE_ID]: {
              spellId: spell.id,
              concentrationCheck: concCheck
            }
          }
        });
      }

      if (!spell.mechanics?.damageTransfer?.enabled) continue;

      const transferDamage = calculateTransferDamage(spell.mechanics, incomingDamage);
      if (transferDamage <= 0) continue;

      const targetToken = resolveToken(flag.targetTokenId);
      if (!targetToken || !targetToken.actor) continue;

      const damageType = spell.mechanics.damageTransfer.damageType || "necrotic";
      const requireApproval = spell.mechanics.damageTransfer.requireDmApproval !== false;

      if (!requireApproval) {
        applyTransferDamage(targetToken, transferDamage, damageType, casterToken, spell);
      } else {
        const contextVars = buildContextVars({
          spell,
          casterToken,
          targetToken,
          castLevel: flag.castLevel,
          incomingDamage,
          transferDamage,
          damageType
        });

        postEventChatCard({
          spell,
          eventName: "onDamage",
          casterToken,
          targetToken,
          contextVars,
          extraMeta: {
            damage: transferDamage,
            damageType
          }
        });
      }
    }
  });

  // 2b. Visual surge pulse when transfer damage finishes applying via native actor.applyDamage
  globalThis.Hooks.on("dnd5e.applyDamage", (actor, amount, options) => {
    if (!actor || !options?.[MODULE_ID]?.isDamageTransfer) return;

    const targetToken = resolveToken(null, actor);
    if (!targetToken) return;

    const targetEffect = actor.effects?.find?.((e) => !e.disabled && e.flags?.[MODULE_ID]?.isTarget);
    if (!targetEffect) return;

    const flag = targetEffect.flags[MODULE_ID];
    const baseSpell = registry.getSpell(flag.spellId);
    const casterToken = resolveToken(flag.casterTokenId);
    if (!baseSpell || !casterToken || !areAnimationsEnabled()) return;

    const effective = getEffectiveSpell(baseSpell);
    overlay.syncTextSetting?.(isTextEffectivelyEnabled(effective));
    overlay.playEvent(
      effective,
      "onDamage",
      {
        tag: `${buildEffectTag(effective.id, casterToken.id, targetToken.id)}-pulse`,
        casterTokenId: casterToken.id,
        targetTokenId: targetToken.id,
        damage: Math.abs(Number(amount) || 0),
        damageType: effective.mechanics?.damageTransfer?.damageType || "necrotic"
      },
      { broadcast: false }
    );
  });

  // 3. Line-of-Sight tracking on token movement
  globalThis.Hooks.on("updateToken", (tokenDocument, change, options, userId) => {
    if (change.x === undefined && change.y === undefined) return;
    if (!shouldHandleAuthority(userId)) return;

    const token = tokenDocument?.object ?? globalThis.canvas?.tokens?.get?.(tokenDocument?.id);
    if (!token?.actor?.effects) return;

    const activeEffects = token.actor.effects.filter((e) => !e.disabled && e.flags?.[MODULE_ID]?.spellId);
    if (activeEffects.length === 0) return;

    for (const effect of activeEffects) {
      const flag = effect.flags[MODULE_ID];
      const baseSpell = registry.getSpell(flag.spellId);
      const spell = baseSpell ? getEffectiveSpell(baseSpell) : null;
      if (!spell || spell.enabled === false || !spell.mechanics?.trackLineOfSight) continue;

      const otherTokenId = flag.isCaster ? flag.targetTokenId : flag.casterTokenId;
      if (!otherTokenId || otherTokenId === token.id) continue;

      const otherToken = resolveToken(otherTokenId);
      if (!otherToken) continue;

      const casterToken = flag.isCaster ? token : otherToken;
      const targetToken = flag.isCaster ? otherToken : token;
      const pairKey = pairKeyFor(spell.id, casterToken.id, targetToken.id);

      const hasCollision = checkSightCollision(token, otherToken);
      const wasBlocked = losWarningTracker.get(pairKey) ?? false;
      const baseTag = flag.effectTag || buildEffectTag(spell.id, casterToken.id, targetToken.id);

      if (hasCollision && !wasBlocked) {
        losWarningTracker.set(pairKey, true);
        const losBlockedColor = spell.mechanics?.overlayColors?.losBlockedColor || "#ff6b2b";
        overlay.setTagColor?.(baseTag, { color: losBlockedColor }, { broadcast: true });
        playSpellEvent(spell, "onLosBreak", {
          tag: `${baseTag}-los-break`,
          casterToken,
          targetToken,
          castLevel: flag.castLevel
        });
      } else if (!hasCollision && wasBlocked) {
        losWarningTracker.set(pairKey, false);
        overlay.clearTagColor?.(baseTag, { broadcast: true });
        playSpellEvent(spell, "onLosRestore", {
          tag: `${baseTag}-los-restore`,
          casterToken,
          targetToken,
          castLevel: flag.castLevel
        });
      }
    }
  });

  // 4. Interactive chat card button bindings with Player-safe local re-render and GM-only enforcement
  const handleRenderChatMessage = (message, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if (!root?.querySelectorAll) return;
    if (root.dataset?.sfBound === "1") return;
    if (root.dataset) root.dataset.sfBound = "1";

    const isGM = Boolean(globalThis.game?.user?.isGM);
    const msgFlags = message?.flags?.[MODULE_ID];

    // Locally re-render interactive cards as Player view so hidden NPC roll math is never leaked
    if (!isGM && msgFlags) {
      let playerCardHtml = "";
      if (msgFlags.resolution) {
        playerCardHtml = renderResolutionCardHtml(msgFlags.resolution, {
          isGM: false,
          viewRole: "player",
          showDmBadges: false,
          assetBasePath: ASSET_BASE_PATH
        });
      } else if (msgFlags.concentrationCheck) {
        playerCardHtml = renderConcentrationCheckHtml({
          ...msgFlags.concentrationCheck,
          viewRole: "player",
          isGM: false
        });
      } else if (msgFlags.attack) {
        playerCardHtml = renderAttackCardHtml({
          ...msgFlags.attack,
          viewRole: "player",
          isGM: false
        });
      } else if (msgFlags.breakSave) {
        playerCardHtml = renderBreakSaveCardHtml({
          ...msgFlags.breakSave,
          viewRole: "player",
          isGM: false
        });
      }

      if (playerCardHtml) {
        const existingCard = root.querySelector(".spell-forge-card");
        if (existingCard && typeof globalThis.document?.createElement === "function") {
          const tpl = globalThis.document.createElement("div");
          tpl.innerHTML = playerCardHtml;
          const nextCard = tpl.firstElementChild;
          if (nextCard) {
            existingCard.replaceWith(nextCard);
          }
        } else {
          root.innerHTML = playerCardHtml;
        }
      }
    }

    const buttons = root.querySelectorAll(".sf-chat-btn");
    if (!buttons || buttons.length === 0) return;

    for (const btn of buttons) {
      const gmOnly = btn.dataset.sfGmOnly === "true";
      if (gmOnly && !isGM) {
        btn.disabled = true;
        if (!btn.title) {
          btn.title = "Only the GM can perform this action.";
        }
        continue;
      }

      btn.addEventListener("click", async (event) => {
        event.preventDefault();
        if (btn.disabled) return;

        const action = btn.dataset.sfAction;
        const spellId = btn.dataset.sfSpellId;
        const casterId = btn.dataset.sfCasterId;
        const targetId = btn.dataset.sfTargetId;
        const damage = parseInt(btn.dataset.sfDamage || "0", 10);
        const damageType = btn.dataset.sfDamageType || "necrotic";
        const eventName = btn.dataset.sfEvent || "";
        const mode = btn.dataset.sfMode || "";
        const container = btn.closest(".card-buttons") ?? btn.closest(".sf-card-buttons") ?? btn.parentElement;

        const casterToken = resolveToken(casterId);
        const targetToken = resolveToken(targetId);
        const spell = registry.getSpell(spellId);

        switch (action) {
          case "applyDamage": {
            btn.disabled = true;
            if (!targetToken) {
              globalThis.ui?.notifications?.warn?.("Spell Forge: Target token is not on the active scene.");
              btn.disabled = false;
              return;
            }
            const applied = await applyTransferDamage(targetToken, damage, damageType, casterToken, spell);
            if (applied) {
              btn.textContent = `Applied ${damage} ${damageType} damage`;
              btn.classList.add("sf-btn-done");
            } else {
              btn.disabled = false;
            }
            break;
          }

          case "breakEffect": {
            btn.disabled = true;
            await breakEffect(spellId, casterId, targetId, { postChat: true });
            if (container) {
              container.innerHTML = `<div class="sf-chat-resolved sf-chat-resolved-danger">Effect ended by GM.</div>`;
            }
            break;
          }

          case "allowLos": {
            btn.disabled = true;
            const allowTag = buildEffectTag(spellId, casterId, targetId);
            overlay.clearTagColor?.(allowTag, { broadcast: true });
            if (container) {
              container.innerHTML = `<div class="sf-chat-resolved sf-chat-resolved-success">Line of sight allowed by GM.</div>`;
            }
            break;
          }

          case "triggerEvent": {
            if (spell && eventName) {
              await playSpellEvent(spell, eventName, {
                casterToken,
                targetToken,
                chat: false
              });
            }
            break;
          }

          case "rollSave": {
            const stored = message?.flags?.[MODULE_ID]?.resolution;
            if (!stored) return;
            const resolution = JSON.parse(JSON.stringify(stored));
            const row = resolution.targets.find((t) => t.tokenId === targetId);
            if (!row || row.applied) return;
            const tok = resolveToken(row.tokenId);
            const saveRoll = await rollActorSave(tok?.actor, resolution.saveAbility || "dex");
            row.saveRollTotal = saveRoll.total;
            row.saveRollDetail = saveRoll.detail;
            row.saveOutcome = saveRoll.total >= Number(resolution.saveDc || 10) ? "saved" : "failed";
            row.calculatedDamage = computeTargetDamage({
              totalDamage: resolution.rollTotal,
              saveOutcome: row.saveOutcome,
              halfOnSave: resolution.halfOnSave,
              protection: row.protection
            });
            if (resolution.isSaveOnly && row.saveOutcome === "failed" && tok) {
              await applyFailedSaveStatusAndVisual(resolution, row, tok);
            } else if (resolution.applyDisadvantageOnFail && row.saveOutcome === "failed" && tok?.actor) {
              await createEffectSafely(tok.actor, {
                name: `${resolution.spellName || "Vicious Mockery"} (Disadvantage)`,
                img: `${ASSET_BASE_PATH}spark-orb.svg`,
                icon: `${ASSET_BASE_PATH}spark-orb.svg`,
                duration: { rounds: 1 },
                flags: {
                  [MODULE_ID]: {
                    spellId: resolution.spellId,
                    isDisadvantage: true,
                    sourceCasterId: resolution.casterId ?? null
                  }
                }
              }, overlay);
            }
            await updateResolutionMessage(message, resolution);
            break;
          }

          case "rollAllSaves": {
            const stored = message?.flags?.[MODULE_ID]?.resolution;
            if (!stored) return;
            const resolution = JSON.parse(JSON.stringify(stored));
            let changed = false;
            for (const row of resolution.targets) {
              if (row.saveOutcome !== "pending" || row.applied) continue;
              const tok = resolveToken(row.tokenId);
              const saveRoll = await rollActorSave(tok?.actor, resolution.saveAbility || "dex");
              row.saveRollTotal = saveRoll.total;
              row.saveRollDetail = saveRoll.detail;
              row.saveOutcome = saveRoll.total >= Number(resolution.saveDc || 10) ? "saved" : "failed";
              row.calculatedDamage = computeTargetDamage({
                totalDamage: resolution.rollTotal,
                saveOutcome: row.saveOutcome,
                halfOnSave: resolution.halfOnSave,
                protection: row.protection
              });
              if (resolution.isSaveOnly && row.saveOutcome === "failed" && tok) {
                await applyFailedSaveStatusAndVisual(resolution, row, tok);
              } else if (resolution.applyDisadvantageOnFail && row.saveOutcome === "failed" && tok?.actor) {
                await createEffectSafely(tok.actor, {
                  name: `${resolution.spellName || "Vicious Mockery"} (Disadvantage)`,
                  img: `${ASSET_BASE_PATH}spark-orb.svg`,
                  icon: `${ASSET_BASE_PATH}spark-orb.svg`,
                  duration: { rounds: 1 },
                  flags: {
                    [MODULE_ID]: {
                      spellId: resolution.spellId,
                      isDisadvantage: true,
                      sourceCasterId: resolution.casterId ?? null
                    }
                  }
                }, overlay);
              }
              changed = true;
            }
            if (changed) {
              await updateResolutionMessage(message, resolution);
            }
            break;
          }

          case "applyTargetDamage": {
            const stored = message?.flags?.[MODULE_ID]?.resolution;
            if (!stored) return;
            const resolution = JSON.parse(JSON.stringify(stored));
            const row = resolution.targets.find((t) => t.tokenId === targetId);
            if (!row || row.applied) return;

            if (row.protection === "sculpt") {
              row.applied = true;
              row.appliedDamage = 0;
              row.calculatedDamage = 0;
              await updateResolutionMessage(message, resolution);
              return;
            }

            let amount = row.calculatedDamage;
            if (mode === "full") amount = resolution.rollTotal;
            else if (mode === "half") amount = Math.floor(resolution.rollTotal / 2);
            else if (mode === "skip") amount = 0;

            const tok = resolveToken(row.tokenId);
            const resSpell = registry.getSpell(resolution.spellId);
            if (amount > 0 && tok) {
              const ok = resolution.isHealing
                ? await applyHealingToActor(tok, amount)
                : await applyDamageToActor(tok, amount, resolution.damageType);
              if (!ok) return;
              if (!resolution.isHealing && resSpell && areAnimationsEnabled()) {
                const eff = getEffectiveSpell(resSpell);
                overlay.syncTextSetting?.(isTextEffectivelyEnabled(eff));
                overlay.playEvent(eff, "onDamage", {
                  casterTokenId: resolution.casterId,
                  targetTokenId: tok.id,
                  damage: amount,
                  damageType: resolution.damageType
                }, { broadcast: true });
              }
            }
            row.applied = true;
            row.appliedDamage = amount;
            await updateResolutionMessage(message, resolution);
            break;
          }

          case "applyAllDamage": {
            const stored = message?.flags?.[MODULE_ID]?.resolution;
            if (!stored) return;
            const resolution = JSON.parse(JSON.stringify(stored));
            const resSpell = registry.getSpell(resolution.spellId);
            let changed = false;

            for (const row of resolution.targets) {
              if (row.applied) continue;
              if (row.protection === "sculpt") {
                row.applied = true;
                row.appliedDamage = 0;
                row.calculatedDamage = 0;
                changed = true;
                continue;
              }
              const amount = Number(row.calculatedDamage) || 0;
              const tok = resolveToken(row.tokenId);
              if (amount > 0 && tok) {
                if (resolution.isHealing) {
                  await applyHealingToActor(tok, amount);
                } else {
                  await applyDamageToActor(tok, amount, resolution.damageType);
                  if (resSpell && areAnimationsEnabled()) {
                    const eff = getEffectiveSpell(resSpell);
                    overlay.syncTextSetting?.(isTextEffectivelyEnabled(eff));
                    overlay.playEvent(eff, "onDamage", {
                      casterTokenId: resolution.casterId,
                      targetTokenId: tok.id,
                      damage: amount,
                      damageType: resolution.damageType
                    }, { broadcast: true });
                  }
                }
              }
              row.applied = true;
              row.appliedDamage = amount;
              changed = true;
            }

            if (changed) {
              await updateResolutionMessage(message, resolution);
            }
            break;
          }

          case "rollConcentration": {
            const stored = message?.flags?.[MODULE_ID]?.concentrationCheck;
            if (!stored || stored.status !== "pending") return;
            const check = JSON.parse(JSON.stringify(stored));
            const concCaster = resolveToken(check.casterId || casterId);
            const concActor = concCaster?.actor;
            const saveRoll = await rollActorSave(concActor, "con");
            const held = saveRoll.total >= Number(check.dc || 10);
            check.rollTotal = saveRoll.total;
            check.rollDetail = saveRoll.detail;
            check.status = held ? "held" : "broken";
            await updateConcentrationMessage(message, check);
            if (!held) {
              await breakCasterConcentration(concCaster, concActor, {
                onlySpellId: check.spellId || spellId,
                postChat: true
              });
            }
            break;
          }

          case "applyAttackDamage": {
            const stored = message?.flags?.[MODULE_ID]?.attack;
            if (!stored || stored.applied || !stored.attackRoll?.hit) return;
            const attackData = JSON.parse(JSON.stringify(stored));
            const atkTarget = resolveToken(attackData.targetId || targetId);
            if (!atkTarget) return;
            const ok = await applyDamageToActor(atkTarget, attackData.damageTotal, attackData.damageType);
            if (!ok) return;
            const atkSpell = attackData.spellId ? registry.getSpell(attackData.spellId) : null;
            if (atkSpell && areAnimationsEnabled()) {
              const eff = getEffectiveSpell(atkSpell);
              overlay.syncTextSetting?.(isTextEffectivelyEnabled(eff));
              overlay.playEvent(eff, "onDamage", {
                casterTokenId: attackData.attackerId,
                targetTokenId: atkTarget.id,
                damage: attackData.damageTotal,
                damageType: attackData.damageType
              }, { broadcast: true });
            }
            attackData.applied = true;
            await updateAttackMessage(message, attackData);
            break;
          }

          case "rollBreakSave": {
            const storedRes = message?.flags?.[MODULE_ID]?.resolution;
            const storedBreak = message?.flags?.[MODULE_ID]?.breakSave;

            if (storedRes) {
              const resolution = JSON.parse(JSON.stringify(storedRes));
              const row = resolution.targets.find((t) => t.tokenId === targetId);
              if (!row || row.broken) return;
              const tok = resolveToken(row.tokenId);
              const ability = resolution.repeatSaveAbility || btn.dataset.sfAbility || "wis";
              const dc = Number(btn.dataset.sfDc || resolution.saveDc || 15);
              const saveRoll = await rollActorSave(tok?.actor, ability);
              row.saveRollTotal = saveRoll.total;
              row.saveRollDetail = saveRoll.detail;
              if (saveRoll.total >= dc) {
                row.broken = true;
                await breakEffect(resolution.spellId, resolution.casterId, row.tokenId, { postChat: false });
              }
              await updateResolutionMessage(message, resolution);
              return;
            }

            if (storedBreak && storedBreak.status === "pending") {
              const bs = JSON.parse(JSON.stringify(storedBreak));
              const tok = resolveToken(bs.targetId || targetId);
              const ability = bs.ability || btn.dataset.sfAbility || "wis";
              const dc = Number(bs.dc || btn.dataset.sfDc || 15);
              const saveRoll = await rollActorSave(tok?.actor, ability);
              bs.rollTotal = saveRoll.total;
              bs.rollDetail = saveRoll.detail;
              if (saveRoll.total >= dc) {
                bs.status = "freed";
                await breakEffect(bs.spellId || spellId, bs.casterId || casterId, bs.targetId || targetId, { postChat: false });
              } else {
                bs.status = "failed";
              }
              await updateBreakSaveMessage(message, bs);
            }
            break;
          }

          case "removeTargetStatus": {
            const stored = message?.flags?.[MODULE_ID]?.resolution;
            if (!stored) return;
            const resolution = JSON.parse(JSON.stringify(stored));
            const row = resolution.targets.find((t) => t.tokenId === targetId);
            if (!row || row.broken) return;
            row.broken = true;
            await breakEffect(resolution.spellId, resolution.casterId, row.tokenId, { postChat: false });
            await updateResolutionMessage(message, resolution);
            break;
          }

          default:
            break;
        }
      });
    }
  };

  const foundryGen = Number(globalThis.game?.release?.generation ?? 0);
  if (foundryGen >= 13) {
    globalThis.Hooks.on("renderChatMessageHTML", handleRenderChatMessage);
  } else {
    globalThis.Hooks.on("renderChatMessage", handleRenderChatMessage);
  }

  // 5. Cleanup on ActiveEffect deletion
  globalThis.Hooks.on("deleteActiveEffect", async (effect, options, userId) => {
    if (!shouldHandleAuthority(userId)) return;

    const flag = effect?.flags?.[MODULE_ID];
    if (!flag?.spellId) return;

    const { spellId, casterTokenId, targetTokenId, effectTag } = flag;
    const pairKey = pairKeyFor(spellId, casterTokenId, targetTokenId);
    const tag = effectTag || buildEffectTag(spellId, casterTokenId, targetTokenId);

    overlay.stopTag(tag, { broadcast: true });
    losWarningTracker.delete(pairKey);

    if (deletingPairs.has(pairKey)) return;
    deletingPairs.add(pairKey);

    try {
      const otherTokenId = flag.isCaster ? targetTokenId : casterTokenId;
      if (otherTokenId && otherTokenId !== (flag.isCaster ? casterTokenId : targetTokenId)) {
        const otherToken = resolveToken(otherTokenId);
        if (otherToken?.actor?.effects) {
          const pairedEffects = otherToken.actor.effects.filter((e) => {
            const pf = e.flags?.[MODULE_ID];
            return (
              e.id !== effect.id &&
              pf?.spellId === spellId &&
              pf?.casterTokenId === casterTokenId &&
              pf?.targetTokenId === targetTokenId
            );
          });
          for (const paired of pairedEffects) {
            await deleteEffectSafely(otherToken.actor, paired.id, overlay);
          }
        }
      }

      const spell = registry.getSpell(spellId);
      if (spell) {
        await playSpellEvent(spell, "onEnd", {
          tag: `${tag}-end`,
          casterTokenId,
          targetTokenId,
          chat: true
        });
      }
    } finally {
      deletingPairs.delete(pairKey);
    }
  });
}
