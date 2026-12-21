// Center Stage: Interactive Battlemap Sandbox & Timeline Scrubber

import { EVENT_NAMES } from "/scripts/shared/spell-schema.js";
import { SpellAnimationEngine } from "/scripts/engine/animation-engine.js";
import { findTokensInAoe, pickRandomPhrase } from "/scripts/shared/targeting-math.js";

const GRID_SIZE = 50;
const PX_PER_FT = 10; // 50px grid square = 5ft
const TOKEN_RADIUS = 22;

const ICONS = {
  cast: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  damage: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4-3 7-7 7-11a7 7 0 0 0-14 0c0 4 3 8 7 11z"/><path d="M12 11v4"/><circle cx="12" cy="8" r="0.8" fill="currentColor"/></svg>`,
  wall: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="1"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="12" y1="4" x2="12" y2="10"/><line x1="8" y1="10" x2="8" y2="15"/><line x1="16" y1="10" x2="16" y2="15"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`,
  replay: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
  stop: `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>`,
  reset: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/></svg>`
};

function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const cross = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = cross(ax, ay, bx, by, cx, cy);
  const d2 = cross(ax, ay, bx, by, dx, dy);
  const d3 = cross(cx, cy, dx, dy, ax, ay);
  const d4 = cross(cx, cy, dx, dy, bx, by);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (px, py, qx, qy, rx, ry) =>
    Math.min(px, rx) <= qx && qx <= Math.max(px, rx) && Math.min(py, ry) <= qy && qy <= Math.max(py, ry);
  if (d1 === 0 && onSeg(ax, ay, cx, cy, bx, by)) return true;
  if (d2 === 0 && onSeg(ax, ay, dx, dy, bx, by)) return true;
  if (d3 === 0 && onSeg(cx, cy, ax, ay, dx, dy)) return true;
  if (d4 === 0 && onSeg(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

function pointToSegmentDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function createInitialTokens() {
  return [
    {
      id: "caster",
      name: "Wizard",
      role: "caster",
      disposition: "friendly",
      isAlly: true,
      short: "WZ",
      x: 165,
      y: 200,
      hp: 45,
      maxHp: 45,
      ringColor: "#22d3ee",
      fillColor: "#132c3d",
      tethered: false,
      shielded: false,
      losBlocked: false
    },
    {
      id: "ally-1",
      name: "Cleric",
      role: "ally",
      disposition: "friendly",
      isAlly: true,
      short: "CL",
      x: 410,
      y: 255,
      hp: 38,
      maxHp: 38,
      ringColor: "#38bdf8",
      fillColor: "#102a43",
      tethered: false,
      shielded: false,
      losBlocked: false
    },
    {
      id: "target-1",
      name: "Goblin",
      role: "target",
      disposition: "hostile",
      isAlly: false,
      short: "GB",
      x: 470,
      y: 175,
      hp: 30,
      maxHp: 30,
      ringColor: "#ef4444",
      fillColor: "#38181b",
      tethered: false,
      shielded: false,
      losBlocked: false
    },
    {
      id: "target-2",
      name: "Orc",
      role: "target",
      disposition: "hostile",
      isAlly: false,
      short: "OR",
      x: 545,
      y: 295,
      hp: 52,
      maxHp: 52,
      ringColor: "#f59e0b",
      fillColor: "#382714",
      tethered: false,
      shielded: false,
      losBlocked: false
    },
    {
      id: "target-3",
      name: "Bandit",
      role: "target",
      disposition: "hostile",
      isAlly: false,
      short: "BN",
      x: 420,
      y: 345,
      hp: 26,
      maxHp: 26,
      ringColor: "#f97316",
      fillColor: "#382115",
      tethered: false,
      shielded: false,
      losBlocked: false
    },
    {
      id: "target-4",
      name: "Skeleton",
      role: "target",
      disposition: "hostile",
      isAlly: false,
      short: "SK",
      x: 585,
      y: 110,
      hp: 22,
      maxHp: 22,
      ringColor: "#a78bfa",
      fillColor: "#251c3d",
      tethered: false,
      shielded: false,
      losBlocked: false
    }
  ];
}

export function createBattlemapSandbox(container, callbacks, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const cloneRoster = (list) => list.map((t) => ({ ...t }));
  const baseRoster = Array.isArray(opts.initialTokens) && opts.initialTokens.length
    ? cloneRoster(opts.initialTokens)
    : createInitialTokens();
  let tokens = cloneRoster(baseRoster);
  let extraTokenSeq = 0;

  let wall = {
    enabled: false,
    x1: opts.wall?.x1 ?? 325,
    y1: opts.wall?.y1 ?? 95,
    x2: opts.wall?.x2 ?? 325,
    y2: opts.wall?.y2 ?? 295
  };

  let activeSpell = null;
  let activeEventName = "onCast";
  let castLevel = opts.castLevel ?? 3;
  let targetCount = opts.showAllTargets ? 99 : 1;
  let damageAmount = 16;

  let isPlaying = true;
  let isScrubbing = false;
  let timelineMs = 0;
  let timelineDurationMs = 2400;
  let lastFrameTs = 0;
  let rafId = 0;
  let viewWidth = 700;
  let viewHeight = 400;

  let dragState = null; // { kind: "token"|"wall-p1"|"wall-p2"|"wall-body", id?, offX, offY, startX?, startY?, moved?, lastX?, lastY? }
  let targetingState = null; // { spell, castLevel, cursorX, cursorY, shape, sizeFt, widthFt, rangeFt, color }
  let pickingState = null; // { spell, castLevel, maxTargets, rangeFt, rangePx, selectedIds, hoverId, onConfirm, onCancel }
  let attackState = null; // { attackerId, label, rangeFt, rangePx, color, hoverId, onPick, onCancel }
  let selectedActorId = opts.selectedActorId || (tokens[0]?.id ?? null);
  let textFxEnabled = false;
  const losStateMap = new Map(); // targetId -> boolean (true = blocked)

  container.innerHTML = `
    <div class="sandbox-toolbar ${opts.compactToolbar ? "hidden" : ""}">
      <button id="sb-cast" class="btn btn-primary btn-xs" type="button" title="Cast active spell on selected targets">
        ${ICONS.cast}<span>Cast Spell</span>
      </button>

      <div class="toolbar-sep"></div>

      <label class="toolbar-field" title="Simulated incoming damage">
        <span>Dmg</span>
        <input id="sb-dmg-input" type="number" min="1" max="999" value="16" />
      </label>
      <button id="sb-sim-dmg" class="btn btn-danger btn-xs" type="button" title="Simulate damage on caster">
        ${ICONS.damage}<span>Sim Damage</span>
      </button>

      <div class="toolbar-sep"></div>

      <label class="toolbar-field" title="Spell slot level">
        <span>Lvl</span>
        <select id="sb-level">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => `<option value="${l}" ${l === 3 ? "selected" : ""}>${l}</option>`).join("")}
        </select>
      </label>

      <label class="toolbar-field" title="Active target tokens">
        <span>Targets</span>
        <select id="sb-targets">
          ${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${n === 1 ? "selected" : ""}>${n}</option>`).join("")}
        </select>
      </label>

      <div class="toolbar-sep"></div>

      <label class="toolbar-field" title="Event to trigger manually">
        <select id="sb-event-select"></select>
      </label>
      <button id="sb-trigger-event" class="btn btn-cyan btn-xs" type="button">Trigger</button>

      <div class="grow"></div>

      <button id="sb-toggle-text" class="btn btn-secondary btn-xs btn-text-fx" type="button" title="Toggle battlemap floating text animations (default OFF)">
        <span>Text FX: OFF</span>
      </button>
      <button id="sb-toggle-wall" class="btn btn-secondary btn-xs" type="button" title="Toggle line-of-sight wall">
        ${ICONS.wall}<span>Wall</span>
      </button>
      <button id="sb-replay" class="btn btn-ghost btn-xs" type="button" title="Replay current event">
        ${ICONS.replay}
      </button>
      <button id="sb-stop" class="btn btn-ghost btn-xs" type="button" title="Stop all effects">
        ${ICONS.stop}
      </button>
      <button id="sb-reset-hp" class="btn btn-ghost btn-xs" type="button" title="Reset token HP and statuses">
        ${ICONS.reset}<span>Reset HP</span>
      </button>
    </div>

    <div class="canvas-wrap" id="sb-canvas-wrap">
      <canvas id="sb-canvas" class="battlemap-canvas"></canvas>
      <div class="canvas-hud">
        <div class="hud-chip" id="sb-hud-status">
          <span class="hud-dot" id="sb-hud-dot"></span>
          <span id="sb-hud-text">Ready - Drag tokens or wall handles</span>
        </div>
        <div class="hud-chip" id="sb-hud-fx">FX: 0 active</div>
      </div>
      <div id="sb-picker-root" class="sf-picker-bar hidden"></div>
    </div>

    <div class="timeline-bar ${opts.compactToolbar ? "hidden" : ""}">
      <button id="sb-play-toggle" class="btn btn-secondary btn-icon" type="button" title="Play / Pause">
        ${ICONS.pause}
      </button>
      <span id="sb-event-tag" class="timeline-event-tag">onCast</span>
      <div class="timeline-track">
        <input id="sb-scrubber" type="range" min="0" max="2400" step="10" value="0" />
      </div>
      <span id="sb-time-readout" class="timeline-readout">0.00s / 2.40s</span>
    </div>
  `;

  const canvasWrap = container.querySelector("#sb-canvas-wrap");
  const canvas = container.querySelector("#sb-canvas");
  const ctx = canvas.getContext("2d");

  const btnCast = container.querySelector("#sb-cast");
  const dmgInput = container.querySelector("#sb-dmg-input");
  const btnSimDmg = container.querySelector("#sb-sim-dmg");
  const levelSelect = container.querySelector("#sb-level");
  const targetsSelect = container.querySelector("#sb-targets");
  const eventSelect = container.querySelector("#sb-event-select");
  const btnTrigger = container.querySelector("#sb-trigger-event");
  const btnTextFx = container.querySelector("#sb-toggle-text");
  const btnWall = container.querySelector("#sb-toggle-wall");
  const btnReplay = container.querySelector("#sb-replay");
  const btnStop = container.querySelector("#sb-stop");
  const btnResetHp = container.querySelector("#sb-reset-hp");

  const btnPlayToggle = container.querySelector("#sb-play-toggle");
  const eventTagEl = container.querySelector("#sb-event-tag");
  const scrubber = container.querySelector("#sb-scrubber");
  const timeReadout = container.querySelector("#sb-time-readout");
  const hudDot = container.querySelector("#sb-hud-dot");
  const hudText = container.querySelector("#sb-hud-text");
  const hudFx = container.querySelector("#sb-hud-fx");
  const pickerRoot = container.querySelector("#sb-picker-root");

  const engine = new SpellAnimationEngine({
    assetBasePath: "/assets/textures/",
    enableText: false,
    tokenResolver: (tokenId) => {
      const t = tokens.find((tk) => tk.id === tokenId);
      return t ? { x: t.x, y: t.y, radius: TOKEN_RADIUS } : null;
    }
  });

  function setTextEnabled(enabled) {
    textFxEnabled = Boolean(enabled);
    engine.setTextEnabled?.(textFxEnabled);
    if (btnTextFx) {
      btnTextFx.classList.toggle("is-active", textFxEnabled);
      btnTextFx.innerHTML = `<span>Text FX: ${textFxEnabled ? "ON" : "OFF"}</span>`;
    }
    callbacks.onTextEnabledChange?.(textFxEnabled);
  }

  function isEnemyToken(t) {
    return Boolean(t && (t.role === "target" || t.role === "enemy"));
  }

  function getActiveTargets() {
    const enemies = tokens.filter(isEnemyToken);
    return opts.showAllTargets ? enemies : enemies.slice(0, Math.max(0, targetCount));
  }

  function getVisibleTokens() {
    const caster = tokens.find((t) => t.role === "caster");
    const allies = tokens.filter((t) => t.role === "ally");
    return [caster, ...allies, ...getActiveTargets()].filter(Boolean);
  }

  function getCaster() {
    return tokens.find((t) => t.role === "caster") || tokens[0];
  }

  function getPrimaryTarget() {
    return tokens.find(isEnemyToken) || tokens[1];
  }

  function getToken(id) {
    return tokens.find((t) => t.id === id) || null;
  }

  function populateEventSelect() {
    const spellEvents = activeSpell?.events ? Object.keys(activeSpell.events) : [];
    const names = Array.from(new Set([...EVENT_NAMES, ...spellEvents]));
    eventSelect.innerHTML = names
      .map((name) => `<option value="${name}" ${name === activeEventName ? "selected" : ""}>${name}</option>`)
      .join("");
  }

  function refreshDuration() {
    if (!activeSpell) {
      timelineDurationMs = 2000;
    } else {
      const d = Number(engine.getTimelineDuration?.(activeSpell, activeEventName) || 0);
      timelineDurationMs = Math.max(600, Math.round(d || 2400));
    }
    scrubber.max = String(timelineDurationMs);
    eventTagEl.textContent = activeEventName;
    updateTimelineUI();
  }

  function updateTimelineUI() {
    const clamped = Math.max(0, Math.min(timelineDurationMs, Math.round(timelineMs)));
    if (!isScrubbing) scrubber.value = String(clamped);
    timeReadout.textContent = `${(clamped / 1000).toFixed(2)}s / ${(timelineDurationMs / 1000).toFixed(2)}s`;
    btnPlayToggle.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
  }

  function setHud(text, mode = "ok") {
    hudText.textContent = text;
    hudDot.className = "hud-dot" + (mode === "warn" ? " warn" : mode === "bad" ? " bad" : "");
  }

  function resizeCanvas() {
    const rect = canvasWrap.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(180, Math.floor(rect.height));
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    viewWidth = w;
    viewHeight = h;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const resizeObs = new ResizeObserver(() => resizeCanvas());
  resizeObs.observe(canvasWrap);
  resizeCanvas();

  function checkLosForTarget(target) {
    const caster = getCaster();
    if (!wall.enabled) return false;
    return segmentsIntersect(caster.x, caster.y, target.x, target.y, wall.x1, wall.y1, wall.x2, wall.y2);
  }

  function evaluateLosChanges(emitEvents = true) {
    const caster = getCaster();
    const activeTargets = getActiveTargets();
    let anyBlocked = false;

    for (const target of tokens.filter(isEnemyToken)) {
      const blocked = wall.enabled && segmentsIntersect(caster.x, caster.y, target.x, target.y, wall.x1, wall.y1, wall.x2, wall.y2);
      const isVisible = activeTargets.includes(target);
      const prev = losStateMap.get(target.id) ?? false;
      target.losBlocked = isVisible && target.tethered && blocked;
      if (target.losBlocked) anyBlocked = true;

      if (emitEvents && isVisible && target.tethered && activeSpell?.mechanics?.trackLineOfSight !== false) {
        if (blocked && !prev) {
          losStateMap.set(target.id, true);
          const losColor = activeSpell?.mechanics?.overlayColors?.losBlockedColor || "#ff6b2b";
          if (activeSpell?.id) {
            engine.setTagColorOverride?.(`spell:${activeSpell.id}:${target.id}`, { color: losColor });
            engine.setTagColorOverride?.(`preview:${activeSpell.id}:${target.id}`, { color: losColor });
          }
          playEvent(activeSpell, "onLosBreak", {
            casterId: caster.id,
            targetId: target.id,
            tag: `los:${activeSpell.id}:${target.id}`
          });
          callbacks.onLosChange?.({
            blocked: true,
            caster: { ...caster },
            target: { ...target }
          });
          setHud(`Line of sight broken: ${caster.name} -> ${target.name}`, "warn");
        } else if (!blocked && prev) {
          losStateMap.set(target.id, false);
          if (activeSpell?.id) {
            engine.clearTagColorOverride?.(`spell:${activeSpell.id}:${target.id}`);
            engine.clearTagColorOverride?.(`preview:${activeSpell.id}:${target.id}`);
          }
          playEvent(activeSpell, "onLosRestore", {
            casterId: caster.id,
            targetId: target.id,
            tag: `los:${activeSpell.id}:${target.id}`
          });
          callbacks.onLosChange?.({
            blocked: false,
            caster: { ...caster },
            target: { ...target }
          });
          setHud(`Line of sight restored: ${caster.name} -> ${target.name}`, "ok");
        }
      } else {
        losStateMap.set(target.id, blocked);
      }
    }

    if (!anyBlocked && emitEvents && hudDot.classList.contains("warn")) {
      setHud("Line of sight clear", "ok");
    }
  }

  const lastPhraseMap = new Map(); // spellId -> last phrase

  function resolvePhraseVars(spell, inputVars) {
    const vars = { ...(inputVars || {}) };
    if (!vars.phrase && spell?.mechanics?.phrasePool?.enabled) {
      const picked = pickRandomPhrase(spell.mechanics.phrasePool, {
        lastPhrase: lastPhraseMap.get(spell.id) || ""
      });
      if (picked) {
        lastPhraseMap.set(spell.id, picked);
        vars.phrase = picked;
      }
    }
    return vars;
  }

  function playEvent(spell, eventName, opts = {}) {
    if (!spell) return;
    const targetIds = opts.targetPos
      ? [opts.targetId || getPrimaryTarget().id]
      : (opts.targetIds || (opts.targetId ? [opts.targetId] : [getPrimaryTarget().id]));
    const casterId = opts.casterId || getCaster().id;
    const casterTk = getToken(casterId) || getCaster();
    const resolvedVars = resolvePhraseVars(spell, opts.vars);

    if (opts.clearTag) engine.stopByTag(opts.clearTag);

    for (const tid of targetIds) {
      const targetTk = getToken(tid) || getPrimaryTarget();
      engine.playEvent(spell, eventName, {
        casterId,
        targetId: opts.targetPos ? null : tid,
        casterPos: opts.casterPos || { x: casterTk.x, y: casterTk.y },
        targetPos: opts.targetPos || { x: targetTk.x, y: targetTk.y },
        casterName: casterTk?.name || "Wizard",
        targetName: targetTk?.name || "Goblin",
        targetsLabel: opts.targetsLabel || targetTk?.name || "Goblin",
        tag: opts.tag || `${spell.id}:${eventName}:${tid}`,
        castLevel: opts.castLevel ?? castLevel,
        damage: opts.damage ?? damageAmount,
        incomingDamage: opts.incomingDamage ?? damageAmount,
        damageType: opts.damageType || spell?.mechanics?.damageType || "",
        aoeRadiusPx: opts.aoeRadiusPx,
        delayOffsetMs: Number.isFinite(Number(opts.delayOffsetMs)) ? Number(opts.delayOffsetMs) : undefined,
        arcOffsetPx: Number.isFinite(Number(opts.arcOffsetPx)) ? Number(opts.arcOffsetPx) : undefined,
        forceText: Boolean(opts.forceText),
        vars: resolvedVars
      });
    }

    if (eventName !== "onLosBreak" && eventName !== "onLosRestore") {
      activeEventName = eventName;
      populateEventSelect();
      refreshDuration();
    }
    timelineMs = 0;
    isPlaying = true;
    updateTimelineUI();
  }

  function previewCurrentEvent(spell, eventName) {
    if (!spell) {
      engine.clearAll();
      return;
    }
    activeSpell = spell;
    if (eventName) activeEventName = eventName;
    populateEventSelect();
    refreshDuration();

    const caster = getCaster();
    const activeTargets = getActiveTargets();
    const previewTargets = activeTargets.length ? activeTargets : [getPrimaryTarget()];
    engine.clearAll();

    const resolvedVars = resolvePhraseVars(spell, null);
    for (const t of previewTargets) {
      engine.playEvent(spell, activeEventName, {
        casterId: caster.id,
        targetId: t.id,
        casterName: caster.name,
        targetName: t.name,
        targetsLabel: previewTargets.map((tk) => tk.name).join(", "),
        tag: `preview:${spell.id}:${t.id}`,
        castLevel,
        damage: damageAmount,
        vars: resolvedVars
      });
    }
    if (!isPlaying) {
      engine.seek(timelineMs);
    } else {
      timelineMs = 0;
    }
    updateTimelineUI();
  }

  function applyStatusForCast(spell, targets) {
    const preset = spell?.mechanics?.preset || "custom";
    const isPersistent = preset === "tether" || preset === "aura" || (spell?.mechanics?.durationSeconds > 0);
    for (const t of tokens) {
      if (t.role === "caster") {
        t.shielded = preset === "aura" && isPersistent;
      } else {
        t.tethered = false;
        t.shielded = false;
        t.losBlocked = false;
      }
    }
    if (isPersistent) {
      if (preset === "tether") {
        for (const t of targets) {
          const live = getToken(t?.id);
          if (!live) continue;
          live.tethered = true;
          const blocked = checkLosForTarget(live);
          losStateMap.set(live.id, blocked);
          live.losBlocked = blocked;
        }
      } else if (preset === "aura") {
        getCaster().shielded = true;
        for (const t of targets) {
          const live = getToken(t?.id);
          if (live) live.shielded = true;
        }
      }
    }
  }

  function clearEffects(spellId) {
    if (spellId) {
      engine.stopByTag(`spell:${spellId}`);
      for (const t of tokens) {
        engine.stopByTag(`spell:${spellId}:${t.id}`);
        engine.stopByTag(`${spellId}:onCast:${t.id}`);
        engine.stopByTag(`dmg:${spellId}:${t.id}`);
        engine.stopByTag(`los:${spellId}:${t.id}`);
        engine.stopByTag(`preview:${spellId}:${t.id}`);
      }
    } else {
      engine.clearAll();
    }
    for (const t of tokens) {
      t.tethered = false;
      t.shielded = false;
      t.losBlocked = false;
    }
    losStateMap.clear();
  }

  function applyDamageToToken(tokenId, amount) {
    const tk = getToken(tokenId);
    if (!tk) return null;
    const dmg = Math.max(0, Math.round(Number(amount) || 0));
    tk.hp = Math.max(0, tk.hp - dmg);
    return { ...tk };
  }

  function clearLosOverride(targetId) {
    const tk = getToken(targetId);
    if (tk) {
      tk.losBlocked = false;
      losStateMap.set(targetId, false);
    }
    if (activeSpell?.id) {
      engine.clearTagColorOverride?.(`spell:${activeSpell.id}:${targetId}`);
      engine.clearTagColorOverride?.(`preview:${activeSpell.id}:${targetId}`);
    }
    setHud(`LoS allowed by DM for ${tk?.name || targetId}`, "ok");
  }

  function resetTokens() {
    for (const tk of tokens) {
      tk.hp = tk.maxHp;
      tk.tethered = false;
      tk.shielded = false;
      tk.losBlocked = false;
    }
    losStateMap.clear();
    engine.clearAll();
    setHud("Token HP and effects reset", "ok");
  }

  // Controls
  btnCast.addEventListener("click", () => {
    if (!activeSpell) return;
    callbacks.onCastSpell?.({
      caster: { ...getCaster() },
      targets: getActiveTargets().map((t) => ({ ...t })),
      allTargets: tokens.filter(isEnemyToken).map((t) => ({ ...t })),
      castLevel,
      targetCount,
      damage: damageAmount
    });
  });

  dmgInput.addEventListener("input", () => {
    damageAmount = Math.max(1, Math.min(999, Number(dmgInput.value) || 1));
    callbacks.onSandboxParamChange?.({ damageAmount });
  });

  btnSimDmg.addEventListener("click", () => {
    if (!activeSpell) return;
    const dmg = Math.max(1, Math.min(999, Number(dmgInput.value) || 16));
    damageAmount = dmg;
    const caster = getCaster();
    caster.hp = Math.max(0, caster.hp - dmg);
    const activeTargets = getActiveTargets();
    const primary = activeTargets[0] || getPrimaryTarget();
    callbacks.onSimulateDamage?.({
      caster: { ...caster },
      target: { ...primary },
      targets: activeTargets.map((t) => ({ ...t })),
      incomingDamage: dmg,
      castLevel
    });
  });

  levelSelect.addEventListener("change", () => {
    castLevel = Number(levelSelect.value) || 3;
    callbacks.onSandboxParamChange?.({ castLevel });
  });

  targetsSelect.addEventListener("change", () => {
    targetCount = Number(targetsSelect.value);
    callbacks.onSandboxParamChange?.({ targetCount });
  });

  eventSelect.addEventListener("change", () => {
    activeEventName = eventSelect.value;
    callbacks.onSelectEvent?.(activeEventName);
    refreshDuration();
  });

  btnTrigger.addEventListener("click", () => {
    if (!activeSpell) return;
    const ev = eventSelect.value;
    const targets = getActiveTargets();
    callbacks.onTriggerEvent?.({
      eventName: ev,
      caster: { ...getCaster() },
      targets: (targets.length ? targets : [getPrimaryTarget()]).map((t) => ({ ...t })),
      castLevel,
      damage: damageAmount
    });
  });

  btnTextFx?.addEventListener("click", () => {
    setTextEnabled(!textFxEnabled);
    setHud(`Battlemap text animations ${textFxEnabled ? "enabled" : "disabled"}`, "ok");
  });

  btnWall.addEventListener("click", () => {
    wall.enabled = !wall.enabled;
    btnWall.classList.toggle("is-active", wall.enabled);
    setHud(wall.enabled ? "Line-of-sight wall enabled" : "Line-of-sight wall disabled", "ok");
    evaluateLosChanges(true);
  });

  btnReplay.addEventListener("click", () => {
    if (!activeSpell) return;
    isPlaying = true;
    timelineMs = 0;
    previewCurrentEvent(activeSpell, activeEventName);
    setHud(`Replaying ${activeEventName}`, "ok");
  });

  btnStop.addEventListener("click", () => {
    clearEffects();
    setHud("All effects stopped", "ok");
  });

  btnResetHp.addEventListener("click", () => {
    resetTokens();
  });

  btnPlayToggle.addEventListener("click", () => {
    isPlaying = !isPlaying;
    updateTimelineUI();
  });

  scrubber.addEventListener("pointerdown", () => {
    isScrubbing = true;
    isPlaying = false;
    updateTimelineUI();
  });

  scrubber.addEventListener("input", () => {
    timelineMs = Number(scrubber.value) || 0;
    if (engine.getActiveCount() === 0 && activeSpell) {
      previewCurrentEvent(activeSpell, activeEventName);
    }
    engine.seek(timelineMs);
    timeReadout.textContent = `${(timelineMs / 1000).toFixed(2)}s / ${(timelineDurationMs / 1000).toFixed(2)}s`;
  });

  scrubber.addEventListener("pointerup", () => {
    isScrubbing = false;
  });
  scrubber.addEventListener("change", () => {
    isScrubbing = false;
  });

  // Pointer dragging for tokens & wall
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(12, Math.min(viewWidth - 12, e.clientX - rect.left)),
      y: Math.max(12, Math.min(viewHeight - 12, e.clientY - rect.top))
    };
  }

  // Interactive Range Ring + Cursor AoE Targeting
  function startAoeTargeting(spell, level) {
    const aoe = spell?.mechanics?.aoe;
    if (!aoe || !aoe.enabled) return false;
    const caster = getCaster();
    const primary = getPrimaryTarget();
    const shape = aoe.shape || "sphere";
    const sizeFt = Number(aoe.sizeFt) || 20;
    const widthFt = Number(aoe.widthFt) || 5;
    const rangeFt = Number(spell?.mechanics?.rangeFt) || 60;
    const color = aoe.color || "#ff6a1a";
    targetingState = {
      spell,
      castLevel: level ?? castLevel,
      shape,
      sizeFt,
      widthFt,
      rangeFt,
      color,
      sizePx: sizeFt * PX_PER_FT,
      widthPx: widthFt * PX_PER_FT,
      rangePx: rangeFt * PX_PER_FT,
      cursorX: primary ? (primary.x + (tokens[1]?.x || primary.x)) / 2 : caster.x + 220,
      cursorY: primary ? primary.y + 35 : caster.y
    };
    canvas.style.cursor = "crosshair";
    setHud(`Click map to place ${spell.name} (${sizeFt} ft ${shape}) - Right-click or Esc to cancel`, "warn");
    return true;
  }

  function cancelAoeTargeting(silent = false) {
    if (!targetingState) return;
    targetingState = null;
    canvas.style.cursor = "default";
    if (!silent) setHud("Targeting cancelled", "ok");
  }

  function getTargetingHits() {
    if (!targetingState) return { inside: [], enemies: [], allies: [] };
    const caster = getCaster();
    const isSelfOriginShape = targetingState.shape === "cone" || targetingState.shape === "line";
    const includeCaster = !isSelfOriginShape && targetingState.rangeFt > 0;
    return findTokensInAoe({
      tokens: getVisibleTokens(),
      origin: { x: targetingState.cursorX, y: targetingState.cursorY },
      casterPos: { x: caster.x, y: caster.y },
      casterId: caster.id,
      shape: targetingState.shape,
      sizePx: targetingState.sizePx,
      widthPx: targetingState.widthPx,
      includeCaster
    });
  }

  function drawTargetingOverlay() {
    if (!targetingState) return;
    const caster = getCaster();
    const ts = targetingState;
    const ox = ts.cursorX;
    const oy = ts.cursorY;
    const distPx = Math.hypot(ox - caster.x, oy - caster.y);
    const distFt = Math.round(distPx / PX_PER_FT);
    const rangeExceeded = ts.rangeFt > 0 && distFt > ts.rangeFt;

    ctx.save();

    // Dashed Spell Range Ring around caster (uses spell.mechanics.overlayColors.rangeRingColor)
    if (ts.rangePx > 0) {
      const rangeColor = ts.spell?.mechanics?.overlayColors?.rangeRingColor || "#38bdf8";
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = rangeExceeded ? "rgba(239, 68, 68, 0.78)" : rangeColor;
      ctx.beginPath();
      ctx.arc(caster.x, caster.y, ts.rangePx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // If range ring extends beyond canvas, show compact edge pill
      if (caster.x + ts.rangePx > viewWidth || caster.y + ts.rangePx > viewHeight || caster.x - ts.rangePx < 0 || caster.y - ts.rangePx < 0) {
        ctx.fillStyle = "rgba(8, 13, 22, 0.88)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = 1;
        const label = `RANGE ${ts.rangeFt} FT`;
        ctx.font = 'bold 9.5px ui-monospace, Consolas, monospace';
        const tw = ctx.measureText(label).width + 12;
        const px = Math.max(8, Math.min(viewWidth - tw - 8, caster.x - tw / 2));
        const py = Math.max(36, caster.y + TOKEN_RADIUS + 34);
        ctx.fillRect(px, py, tw, 16);
        ctx.strokeRect(px, py, tw, 16);
        ctx.fillStyle = "#7dd3fc";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, px + tw / 2, py + 8);
      }
    }

    // Subtle aim line from caster to cursor
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(caster.x, caster.y);
    ctx.lineTo(ox, oy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glowing AoE Shape
    ctx.fillStyle = ts.color;
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = ts.color;
    ctx.lineWidth = 2.2;

    if (ts.shape === "sphere") {
      ctx.beginPath();
      ctx.arc(ox, oy, ts.sizePx, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.stroke();
    } else if (ts.shape === "cube") {
      const half = ts.sizePx / 2;
      ctx.beginPath();
      ctx.rect(ox - half, oy - half, ts.sizePx, ts.sizePx);
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.stroke();
    } else if (ts.shape === "cone") {
      const angle = Math.atan2(oy - caster.y, ox - caster.x);
      const halfSpread = (53.13 / 2) * (Math.PI / 180);
      ctx.beginPath();
      ctx.moveTo(caster.x, caster.y);
      ctx.arc(caster.x, caster.y, ts.sizePx, angle - halfSpread, angle + halfSpread);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.stroke();
    } else if (ts.shape === "line") {
      const angle = Math.atan2(oy - caster.y, ox - caster.x);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const hw = ts.widthPx / 2;
      const ex = caster.x + cos * ts.sizePx;
      const ey = caster.y + sin * ts.sizePx;
      ctx.beginPath();
      ctx.moveTo(caster.x - sin * hw, caster.y + cos * hw);
      ctx.lineTo(ex - sin * hw, ey + cos * hw);
      ctx.lineTo(ex + sin * hw, ey - cos * hw);
      ctx.lineTo(caster.x + sin * hw, caster.y - cos * hw);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.stroke();
    }

    ctx.globalAlpha = 1;

    // Highlight tokens inside AoE (amber/red for enemies, cyan/blue for allies)
    const hits = getTargetingHits();
    for (const tk of hits.enemies) {
      ctx.beginPath();
      ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 7, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#f59e0b";
      ctx.stroke();
    }
    for (const tk of hits.allies) {
      ctx.beginPath();
      ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 7, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#38bdf8";
      ctx.stroke();
    }

    // Center crosshair dot
    ctx.beginPath();
    ctx.arc(ox, oy, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();

    // Compact readout label near cursor
    const shapeLabel = ts.shape.charAt(0).toUpperCase() + ts.shape.slice(1);
    const eCount = hits.enemies.length;
    const aCount = hits.allies.length;
    const info = `${ts.sizeFt} ft ${shapeLabel} | ${eCount} ${eCount === 1 ? "Enemy" : "Enemies"}, ${aCount} ${aCount === 1 ? "Ally" : "Allies"} | ${distFt} ft`;
    ctx.font = 'bold 10.5px ui-monospace, Consolas, monospace';
    const tw = ctx.measureText(info).width + 14;
    const rx = Math.max(8, Math.min(viewWidth - tw - 8, ox - tw / 2));
    const ry = oy > 42 ? oy - 30 : oy + 16;
    ctx.fillStyle = "rgba(8, 12, 20, 0.92)";
    ctx.fillRect(rx, ry, tw, 20);
    ctx.strokeStyle = rangeExceeded ? "#ef4444" : ts.color;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(rx, ry, tw, 20);
    ctx.fillStyle = rangeExceeded ? "#fca5a5" : "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(info, rx + tw / 2, ry + 10);

    ctx.restore();
  }

  function isTokenFriendly(tk) {
    return Boolean(tk && (tk.isAlly || tk.role === "caster" || tk.role === "ally" || tk.disposition === "friendly"));
  }

  function isTokenValidForFilter(tk, filter, caster) {
    if (!tk) return false;
    const f = String(filter || "any").toLowerCase();
    if (f === "ally") return isTokenFriendly(tk);
    if (f === "enemy") return !isTokenFriendly(tk);
    if (f === "self") return caster && tk.id === caster.id;
    return caster ? tk.id !== caster.id : true;
  }

  function startMultiTargetPicking(spell, pickOpts = {}) {
    if (!spell) return false;
    cancelAoeTargeting(true);
    cancelMultiTargetPicking(true);

    const lvl = pickOpts.castLevel ?? castLevel;
    const maxTargets = Math.max(1, Math.round(Number(pickOpts.maxTargets) || 1));
    const rangeFt = Math.max(0, Number(spell.mechanics?.rangeFt ?? 60));
    const rangePx = rangeFt * PX_PER_FT;
    const targetFilter = String(pickOpts.targetFilter || spell.mechanics?.targetFilter || "any").toLowerCase();
    const allowDuplicates = Boolean(pickOpts.allowDuplicates ?? (spell.mechanics?.multiHit?.enabled && spell.mechanics?.multiHit?.allowDuplicateTargets !== false));
    const unitLabel = String(pickOpts.unitLabel || spell.mechanics?.multiHit?.unitLabel || "target");
    const caster = getCaster();
    const initialIds = Array.isArray(pickOpts.initialTargetIds)
      ? pickOpts.initialTargetIds
          .filter((id) => {
            const tk = tokens.find((t) => t.id === id);
            return tk && isTokenValidForFilter(tk, targetFilter, caster);
          })
          .slice(0, maxTargets)
      : [];

    const allocMap = new Map();
    for (const id of initialIds) {
      allocMap.set(id, (allocMap.get(id) || 0) + 1);
    }

    pickingState = {
      spell,
      castLevel: lvl,
      maxTargets,
      rangeFt,
      rangePx,
      targetFilter,
      allowDuplicates,
      unitLabel,
      selectedIds: allowDuplicates ? Array.from(allocMap.keys()) : initialIds,
      allocMap,
      hoverId: null,
      onConfirm: pickOpts.onConfirm,
      onCancel: pickOpts.onCancel
    };
    canvas.style.cursor = "pointer";
    renderPickerHud();
    const filterLabel = targetFilter === "ally" ? " ally" : targetFilter === "enemy" ? " enemy" : "";
    const lvlTag = Number(spell.level ?? spell.mechanics?.baseLevel ?? 1) === 0 ? "Cantrip" : `L${lvl}`;
    if (allowDuplicates) {
      setHud(`Allocate ${maxTargets} ${unitLabel}(s) for ${spell.name} (${lvlTag}) - Click to stack, Shift/Right-click to remove`, "warn");
    } else {
      setHud(`Pick up to ${maxTargets}${filterLabel} target(s) for ${spell.name} (${lvlTag})`, "warn");
    }
    return true;
  }

  function getTotalAllocated(ps) {
    if (!ps) return 0;
    if (!ps.allowDuplicates) return ps.selectedIds.length;
    let sum = 0;
    for (const v of ps.allocMap.values()) sum += v;
    return sum;
  }

  function renderPickerHud() {
    if (!pickerRoot) return;
    if (!pickingState) {
      pickerRoot.classList.add("hidden");
      pickerRoot.innerHTML = "";
      return;
    }
    const { spell, castLevel: lvl, maxTargets, allowDuplicates, unitLabel } = pickingState;
    const count = getTotalAllocated(pickingState);
    pickerRoot.classList.remove("hidden");
    const lvlTag = Number(spell.level ?? spell.mechanics?.baseLevel ?? 1) === 0 ? "Cantrip" : `L${lvl}`;
    const labelText = allowDuplicates
      ? `Allocate <strong class="mono">${count} / ${maxTargets}</strong> ${escapeHtmlSafe(unitLabel)}(s) for <strong>${escapeHtmlSafe(spell.name)}</strong> (${lvlTag}) - Click to stack, Shift/Right-click to remove`
      : `Pick Targets for <strong>${escapeHtmlSafe(spell.name)}</strong> (${lvlTag}): <strong class="mono">${count} / ${maxTargets}</strong>`;
    pickerRoot.innerHTML = `
      <div class="sf-target-picker-hud">
        <span class="sf-tp-label">${labelText}</span>
        <button id="sb-tp-confirm" class="btn btn-primary btn-xs" type="button" ${count < 1 ? "disabled" : ""}>Confirm Cast</button>
        <button id="sb-tp-clear" class="btn btn-secondary btn-xs" type="button" ${count < 1 ? "disabled" : ""}>Clear</button>
        <button id="sb-tp-cancel" class="btn btn-ghost btn-xs" type="button">Cancel</button>
      </div>
    `;
    pickerRoot.querySelector("#sb-tp-confirm")?.addEventListener("click", () => confirmMultiTargetPicking());
    pickerRoot.querySelector("#sb-tp-clear")?.addEventListener("click", () => {
      if (!pickingState) return;
      pickingState.selectedIds = [];
      pickingState.allocMap?.clear();
      renderPickerHud();
    });
    pickerRoot.querySelector("#sb-tp-cancel")?.addEventListener("click", () => cancelMultiTargetPicking(false));
  }

  function escapeHtmlSafe(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function confirmMultiTargetPicking() {
    if (!pickingState) return;
    const total = getTotalAllocated(pickingState);
    if (total === 0) return;
    const ps = pickingState;
    const allocations = [];
    const selectedTokens = [];
    if (ps.allowDuplicates) {
      for (const [id, count] of ps.allocMap.entries()) {
        if (count <= 0) continue;
        const tk = getToken(id);
        if (!tk) continue;
        const clone = { ...tk };
        allocations.push({ tokenId: id, count, token: clone });
        selectedTokens.push(clone);
      }
    } else {
      for (const id of ps.selectedIds) {
        const tk = getToken(id);
        if (!tk) continue;
        const clone = { ...tk };
        allocations.push({ tokenId: id, count: 1, token: clone });
        selectedTokens.push(clone);
      }
    }
    pickingState = null;
    canvas.style.cursor = "default";
    renderPickerHud();
    ps.onConfirm?.({
      spell: ps.spell,
      targets: selectedTokens,
      allocations,
      castLevel: ps.castLevel
    });
  }

  function cancelMultiTargetPicking(silent = false) {
    if (!pickingState) return;
    const ps = pickingState;
    pickingState = null;
    canvas.style.cursor = "default";
    renderPickerHud();
    if (!silent) {
      setHud("Target selection cancelled", "ok");
      ps.onCancel?.();
    }
  }

  function isTokenInPickRange(tk) {
    if (!pickingState || pickingState.rangePx <= 0) return true;
    const caster = getCaster();
    if (tk.id === caster.id) {
      return pickingState.targetFilter === "ally" || pickingState.targetFilter === "self";
    }
    return Math.hypot(tk.x - caster.x, tk.y - caster.y) <= pickingState.rangePx + TOKEN_RADIUS;
  }

  function drawPickingOverlay() {
    if (!pickingState) return;
    const caster = getCaster();
    const ps = pickingState;
    ctx.save();

    // Dashed Spell Range Ring around caster (uses spell.mechanics.overlayColors)
    const rangeColor = ps.spell?.mechanics?.overlayColors?.rangeRingColor || "#38bdf8";
    const pickColor = ps.spell?.mechanics?.overlayColors?.targetPickColor || "#39ff88";
    if (ps.rangePx > 0) {
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = rangeColor;
      ctx.beginPath();
      ctx.arc(caster.x, caster.y, ps.rangePx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (caster.x + ps.rangePx > viewWidth || caster.y + ps.rangePx > viewHeight || caster.x - ps.rangePx < 0 || caster.y - ps.rangePx < 0) {
        ctx.fillStyle = "rgba(20, 20, 19, 0.92)";
        ctx.strokeStyle = rangeColor;
        ctx.lineWidth = 1;
        const label = `RANGE ${ps.rangeFt} FT`;
        ctx.font = 'bold 9.5px ui-monospace, Consolas, monospace';
        const tw = ctx.measureText(label).width + 12;
        const px = Math.max(8, Math.min(viewWidth - tw - 8, caster.x - tw / 2));
        const py = Math.max(36, caster.y + TOKEN_RADIUS + 34);
        ctx.fillRect(px, py, tw, 16);
        ctx.strokeRect(px, py, tw, 16);
        ctx.fillStyle = rangeColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, px + tw / 2, py + 8);
      }
    }

    // Highlight valid/hover/out-of-range/filtered/selected tokens
    for (const tk of getVisibleTokens()) {
      const validFilter = isTokenValidForFilter(tk, ps.targetFilter, caster);
      if (tk.id === caster.id && !validFilter) continue;
      const selIdx = ps.selectedIds.indexOf(tk.id);
      const inRange = isTokenInPickRange(tk);

      if (!validFilter || !inRange) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(6, 10, 16, 0.62)";
        ctx.fill();
        if (!inRange && validFilter) {
          ctx.font = 'bold 8.5px ui-monospace, Consolas, monospace';
          ctx.fillStyle = "#94a3b8";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("OUT", tk.x, tk.y - TOKEN_RADIUS - 10);
        }
        ctx.restore();
        continue;
      }

      if (tk.id === ps.hoverId) {
        ctx.beginPath();
        ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 9, 0, Math.PI * 2);
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = "#fde68a";
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (selIdx >= 0) {
        // Bold selection ring using overlayColors.targetPickColor
        ctx.beginPath();
        ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 6, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = pickColor;
        ctx.stroke();

        // Subtle arc preview line from caster
        ctx.save();
        ctx.setLineDash([4, 5]);
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = pickColor;
        ctx.beginPath();
        ctx.moveTo(caster.x, caster.y);
        ctx.lineTo(tk.x, tk.y);
        ctx.stroke();
        ctx.restore();

        // Bold numbered badge (1, 2, 3...) OR stacked charge badge (x1, x2, x3...)
        const bx = tk.x + TOKEN_RADIUS - 2;
        const by = tk.y - TOKEN_RADIUS + 2;
        const badgeCount = ps.allowDuplicates ? (ps.allocMap?.get(tk.id) || 1) : (selIdx + 1);
        const badgeLabel = ps.allowDuplicates ? `x${badgeCount}` : String(badgeCount);
        ctx.beginPath();
        ctx.arc(bx, by, ps.allowDuplicates ? 12 : 10, 0, Math.PI * 2);
        ctx.fillStyle = pickColor;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#141413";
        ctx.stroke();
        ctx.fillStyle = "#141413";
        ctx.font = 'bold 10.5px ui-monospace, Consolas, monospace';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(badgeLabel, bx, by + 0.5);
      }
    }

    ctx.restore();
  }

  function startSingleAttackTargeting(attackerToken, attack, atkOpts = {}) {
    if (!attackerToken || !attack) return false;
    cancelAoeTargeting(true);
    cancelMultiTargetPicking(true);
    cancelSingleAttackTargeting(true);

    const rangeFt = Math.max(5, Number(attack.rangeFt) || 5);
    const rangePx = rangeFt * PX_PER_FT;
    attackState = {
      attackerId: attackerToken.id,
      label: attack.name || "Attack",
      rangeFt,
      rangePx,
      color: atkOpts.color || "#f59e0b",
      hoverId: null,
      onPick: atkOpts.onPick,
      onCancel: atkOpts.onCancel
    };
    canvas.style.cursor = "crosshair";
    setHud(`Pick target for ${attackerToken.name}: ${attackState.label} (${rangeFt} ft) - Esc to cancel`, "warn");
    return true;
  }

  function cancelSingleAttackTargeting(silent = false) {
    if (!attackState) return;
    const as = attackState;
    attackState = null;
    canvas.style.cursor = "default";
    if (!silent) {
      setHud("Attack targeting cancelled", "ok");
      as.onCancel?.();
    }
  }

  function drawAttackOverlay() {
    if (!attackState) return;
    const attacker = getToken(attackState.attackerId);
    if (!attacker) return;
    const as = attackState;
    ctx.save();

    // Dashed range ring around attacker
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = as.color;
    ctx.beginPath();
    ctx.arc(attacker.x, attacker.y, as.rangePx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (attacker.x + as.rangePx > viewWidth || attacker.y + as.rangePx > viewHeight || attacker.x - as.rangePx < 0 || attacker.y - as.rangePx < 0) {
      const label = `RANGE ${as.rangeFt} FT`;
      ctx.font = 'bold 9.5px ui-monospace, Consolas, monospace';
      const tw = ctx.measureText(label).width + 12;
      const px = Math.max(8, Math.min(viewWidth - tw - 8, attacker.x - tw / 2));
      const py = Math.max(36, attacker.y + TOKEN_RADIUS + 34);
      ctx.fillStyle = "rgba(8, 13, 22, 0.9)";
      ctx.fillRect(px, py, tw, 16);
      ctx.strokeStyle = as.color;
      ctx.lineWidth = 1;
      ctx.strokeRect(px, py, tw, 16);
      ctx.fillStyle = "#fde68a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, px + tw / 2, py + 8);
    }

    // Highlight valid targets vs out-of-range
    for (const tk of getVisibleTokens()) {
      if (tk.id === attacker.id) continue;
      const dist = Math.hypot(tk.x - attacker.x, tk.y - attacker.y);
      const inRange = dist <= as.rangePx + TOKEN_RADIUS * 1.6;
      if (tk.hp <= 0 || !inRange) {
        ctx.beginPath();
        ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(6, 10, 16, 0.5)";
        ctx.fill();
        continue;
      }
      if (tk.id === as.hoverId) {
        ctx.beginPath();
        ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 8, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = as.color;
        ctx.stroke();

        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(attacker.x, attacker.y);
        ctx.lineTo(tk.x, tk.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.restore();
  }

  canvas.addEventListener("contextmenu", (e) => {
    if (attackState) {
      e.preventDefault();
      cancelSingleAttackTargeting(false);
      return;
    }
    if (pickingState) {
      e.preventDefault();
      cancelMultiTargetPicking(false);
      return;
    }
    if (targetingState) {
      e.preventDefault();
      cancelAoeTargeting(false);
    }
  });

  window.addEventListener("keydown", (e) => {
    if (attackState && e.key === "Escape") {
      e.preventDefault();
      cancelSingleAttackTargeting(false);
      return;
    }
    if (pickingState) {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelMultiTargetPicking(false);
      } else if (e.key === "Enter" && pickingState.selectedIds.length > 0) {
        e.preventDefault();
        confirmMultiTargetPicking();
      }
      return;
    }
    if (e.key === "Escape" && targetingState) {
      e.preventDefault();
      cancelAoeTargeting(false);
    }
  });

  canvas.addEventListener("pointerdown", (e) => {
    const p = getCanvasPos(e);

    if (attackState) {
      if (e.button === 2) {
        cancelSingleAttackTargeting(false);
        return;
      }
      if (e.button === 0) {
        const attacker = getToken(attackState.attackerId);
        const vis = getVisibleTokens();
        for (let i = vis.length - 1; i >= 0; i--) {
          const tk = vis[i];
          if (tk.id === attackState.attackerId) continue;
          if (Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 8) {
            const as = attackState;
            if (attacker && Math.hypot(tk.x - attacker.x, tk.y - attacker.y) > as.rangePx + TOKEN_RADIUS * 1.6) {
              setHud(`${tk.name} is outside ${as.rangeFt} ft range! (Tip: drag closer or use ranged)`, "bad");
              return;
            }
            cancelSingleAttackTargeting(true);
            as.onPick?.({ ...tk });
            return;
          }
        }
      }
      return;
    }

    if (pickingState) {
      const caster = getCaster();
      const vis = getVisibleTokens();
      if (e.button === 2) {
        // Right-clicking an allocated token in multi-hit mode decrements -1; empty canvas cancels!
        if (pickingState.allowDuplicates) {
          for (let i = vis.length - 1; i >= 0; i--) {
            const tk = vis[i];
            if (Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 8) {
              const cur = pickingState.allocMap.get(tk.id) || 0;
              if (cur > 0) {
                if (cur <= 1) {
                  pickingState.allocMap.delete(tk.id);
                  pickingState.selectedIds = pickingState.selectedIds.filter((id) => id !== tk.id);
                } else {
                  pickingState.allocMap.set(tk.id, cur - 1);
                }
                renderPickerHud();
                return;
              }
            }
          }
        }
        cancelMultiTargetPicking(false);
        return;
      }
      if (e.button === 0) {
        for (let i = vis.length - 1; i >= 0; i--) {
          const tk = vis[i];
          const validFilter = isTokenValidForFilter(tk, pickingState.targetFilter, caster);
          if (!validFilter) continue;
          if (Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 8) {
            if (!isTokenInPickRange(tk)) {
              setHud(`${tk.name} is out of range (${pickingState.rangeFt} ft)`, "bad");
              return;
            }
            if (pickingState.allowDuplicates) {
              const cur = pickingState.allocMap.get(tk.id) || 0;
              if (e.shiftKey) {
                if (cur > 0) {
                  if (cur <= 1) {
                    pickingState.allocMap.delete(tk.id);
                    pickingState.selectedIds = pickingState.selectedIds.filter((id) => id !== tk.id);
                  } else {
                    pickingState.allocMap.set(tk.id, cur - 1);
                  }
                }
              } else {
                const used = getTotalAllocated(pickingState);
                if (used >= pickingState.maxTargets) {
                  setHud(`Max ${pickingState.maxTargets} ${pickingState.unitLabel}(s) allocated. Confirm or Shift/Right-click to remove.`, "warn");
                  return;
                }
                pickingState.allocMap.set(tk.id, cur + 1);
                if (!pickingState.selectedIds.includes(tk.id)) {
                  pickingState.selectedIds.push(tk.id);
                }
              }
              renderPickerHud();
              setHud(`Allocated ${getTotalAllocated(pickingState)} / ${pickingState.maxTargets} ${pickingState.unitLabel}(s) for ${pickingState.spell.name}`, "warn");
              return;
            }
            const existingIdx = pickingState.selectedIds.indexOf(tk.id);
            if (existingIdx >= 0) {
              pickingState.selectedIds.splice(existingIdx, 1);
            } else if (pickingState.selectedIds.length >= pickingState.maxTargets) {
              setHud(`Max ${pickingState.maxTargets} target(s) reached. Confirm or deselect one.`, "warn");
              return;
            } else {
              pickingState.selectedIds.push(tk.id);
            }
            renderPickerHud();
            setHud(`Selected ${pickingState.selectedIds.length} / ${pickingState.maxTargets} target(s) for ${pickingState.spell.name}`, "warn");
            return;
          }
        }
      }
      return;
    }

    if (targetingState) {
      if (e.button === 2) {
        cancelAoeTargeting(false);
        return;
      }
      if (e.button === 0) {
        targetingState.cursorX = p.x;
        targetingState.cursorY = p.y;
        const hits = getTargetingHits();
        const placed = {
          spell: targetingState.spell,
          origin: { x: p.x, y: p.y },
          enemies: hits.enemies.map((t) => ({ ...t })),
          allies: hits.allies.map((t) => ({ ...t })),
          sizePx: targetingState.sizePx,
          widthPx: targetingState.widthPx,
          castLevel: targetingState.castLevel
        };
        cancelAoeTargeting(true);
        callbacks.onAoePlaced?.(placed);
        return;
      }
    }

    // Check wall endpoints first
    if (wall.enabled) {
      if (Math.hypot(p.x - wall.x1, p.y - wall.y1) <= 12) {
        dragState = { kind: "wall-p1" };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = "grabbing";
        return;
      }
      if (Math.hypot(p.x - wall.x2, p.y - wall.y2) <= 12) {
        dragState = { kind: "wall-p2" };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = "grabbing";
        return;
      }
    }

    // Check visible tokens (top-most first)
    const vis = getVisibleTokens();
    for (let i = vis.length - 1; i >= 0; i--) {
      const tk = vis[i];
      if (Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 4) {
        dragState = {
          kind: "token",
          id: tk.id,
          offX: tk.x - p.x,
          offY: tk.y - p.y,
          startX: p.x,
          startY: p.y,
          moved: false
        };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = "grabbing";
        return;
      }
    }

    // Check wall body
    if (wall.enabled && pointToSegmentDist(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2) <= 10) {
      dragState = { kind: "wall-body", lastX: p.x, lastY: p.y };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const p = getCanvasPos(e);

    if (attackState) {
      let found = null;
      const vis = getVisibleTokens();
      for (let i = vis.length - 1; i >= 0; i--) {
        const tk = vis[i];
        if (tk.id === attackState.attackerId) continue;
        if (Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 8) {
          found = tk.id;
          break;
        }
      }
      attackState.hoverId = found;
      canvas.style.cursor = found ? "pointer" : "crosshair";
      return;
    }

    if (pickingState) {
      const caster = getCaster();
      let found = null;
      const vis = getVisibleTokens();
      for (let i = vis.length - 1; i >= 0; i--) {
        const tk = vis[i];
        if (!isTokenValidForFilter(tk, pickingState.targetFilter, caster)) continue;
        if (Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 8) {
          found = tk.id;
          break;
        }
      }
      pickingState.hoverId = found;
      canvas.style.cursor = found ? "pointer" : "crosshair";
      return;
    }

    if (targetingState) {
      targetingState.cursorX = p.x;
      targetingState.cursorY = p.y;
      canvas.style.cursor = "crosshair";
      return;
    }

    if (!dragState) {
      let hover = "default";
      if (wall.enabled && (Math.hypot(p.x - wall.x1, p.y - wall.y1) <= 12 || Math.hypot(p.x - wall.x2, p.y - wall.y2) <= 12)) {
        hover = "move";
      } else if (getVisibleTokens().some((tk) => Math.hypot(p.x - tk.x, p.y - tk.y) <= TOKEN_RADIUS + 4)) {
        hover = "grab";
      } else if (wall.enabled && pointToSegmentDist(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2) <= 10) {
        hover = "grab";
      }
      canvas.style.cursor = hover;
      return;
    }

    if (dragState.kind === "token") {
      if (Math.hypot(p.x - (dragState.startX ?? p.x), p.y - (dragState.startY ?? p.y)) > 5) {
        dragState.moved = true;
      }
      const tk = getToken(dragState.id);
      if (tk && dragState.moved) {
        tk.x = Math.max(TOKEN_RADIUS + 6, Math.min(viewWidth - TOKEN_RADIUS - 6, p.x + dragState.offX));
        tk.y = Math.max(TOKEN_RADIUS + 6, Math.min(viewHeight - TOKEN_RADIUS - 6, p.y + dragState.offY));
        evaluateLosChanges(true);
      }
    } else if (dragState.kind === "wall-p1") {
      wall.x1 = p.x;
      wall.y1 = p.y;
      evaluateLosChanges(true);
    } else if (dragState.kind === "wall-p2") {
      wall.x2 = p.x;
      wall.y2 = p.y;
      evaluateLosChanges(true);
    } else if (dragState.kind === "wall-body") {
      const dx = p.x - dragState.lastX;
      const dy = p.y - dragState.lastY;
      wall.x1 = Math.max(12, Math.min(viewWidth - 12, wall.x1 + dx));
      wall.y1 = Math.max(12, Math.min(viewHeight - 12, wall.y1 + dy));
      wall.x2 = Math.max(12, Math.min(viewWidth - 12, wall.x2 + dx));
      wall.y2 = Math.max(12, Math.min(viewHeight - 12, wall.y2 + dy));
      dragState.lastX = p.x;
      dragState.lastY = p.y;
      evaluateLosChanges(true);
    }
  });

  function endDrag(e) {
    if (dragState) {
      const wasClick = dragState.kind === "token" && !dragState.moved;
      const clickedId = dragState.id;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      dragState = null;
      canvas.style.cursor = "default";
      if (wasClick && clickedId) {
        const tk = getToken(clickedId);
        if (tk) {
          selectedActorId = tk.id;
          callbacks.onSelectToken?.({ ...tk });
        }
      }
    }
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  // Rendering helpers
  function drawGrid() {
    ctx.fillStyle = "#080c12";
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    // Subtle warm charcoal tabletop gradient matching DESIGN.md surface-dark (#141413)
    const grad = ctx.createRadialGradient(
      viewWidth * 0.5,
      viewHeight * 0.5,
      24,
      viewWidth * 0.5,
      viewHeight * 0.5,
      Math.max(viewWidth, viewHeight) * 0.7
    );
    grad.addColorStop(0, "#1c1c1a");
    grad.addColorStop(1, "#111110");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    // Minor grid lines (25px)
    ctx.strokeStyle = "rgba(61, 61, 58, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 25; x < viewWidth; x += GRID_SIZE) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, viewHeight);
    }
    for (let y = 25; y < viewHeight; y += GRID_SIZE) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(viewWidth, y + 0.5);
    }
    ctx.stroke();

    // Major 50px D&D grid lines
    ctx.strokeStyle = "rgba(85, 84, 79, 0.42)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= viewWidth; x += GRID_SIZE) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, viewHeight);
    }
    for (let y = 0; y <= viewHeight; y += GRID_SIZE) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(viewWidth, y + 0.5);
    }
    ctx.stroke();

    // Coordinates along top/left edges
    ctx.fillStyle = "rgba(176, 174, 165, 0.48)";
    ctx.font = '9px ui-monospace, Consolas, monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (let x = 0, col = 1; x < viewWidth; x += GRID_SIZE, col++) {
      ctx.fillText(String.fromCharCode(64 + ((col - 1) % 26) + 1), x + 4, 3);
    }
    for (let y = GRID_SIZE, row = 2; y < viewHeight; y += GRID_SIZE, row++) {
      ctx.fillText(String(row), 4, y + 3);
    }
  }

  function drawLosRays() {
    const caster = getCaster();
    for (const tk of getActiveTargets()) {
      const blocked = checkLosForTarget(tk);
      ctx.save();
      ctx.setLineDash(blocked ? [5, 5] : [3, 6]);
      ctx.lineWidth = blocked ? 1.6 : 1;
      ctx.strokeStyle = blocked
        ? "rgba(245, 158, 11, 0.58)"
        : "rgba(56, 189, 248, 0.22)";
      ctx.beginPath();
      ctx.moveTo(caster.x, caster.y);
      ctx.lineTo(tk.x, tk.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawWall() {
    if (!wall.enabled) return;
    ctx.save();
    // Outer stone shadow
    ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(wall.x1, wall.y1);
    ctx.lineTo(wall.x2, wall.y2);
    ctx.stroke();

    // Wall beam
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(wall.x1, wall.y1);
    ctx.lineTo(wall.x2, wall.y2);
    ctx.stroke();

    // Crisp amber sight-blocker core
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.moveTo(wall.x1, wall.y1);
    ctx.lineTo(wall.x2, wall.y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Label
    const mx = (wall.x1 + wall.x2) / 2;
    const my = (wall.y1 + wall.y2) / 2;
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.fillRect(mx - 19, my - 8, 38, 16);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.65)";
    ctx.lineWidth = 1;
    ctx.strokeRect(mx - 19, my - 8, 38, 16);
    ctx.fillStyle = "#fde68a";
    ctx.font = 'bold 9px ui-monospace, Consolas, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("WALL", mx, my);

    // Drag handles
    for (const [hx, hy] of [
      [wall.x1, wall.y1],
      [wall.x2, wall.y2]
    ]) {
      ctx.beginPath();
      ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = "#0f172a";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fbbf24";
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawToken(tk) {
    ctx.save();
    // Drop shadow
    ctx.beginPath();
    ctx.arc(tk.x, tk.y + 3, TOKEN_RADIUS + 1, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fill();

    // Active actor gold/white outer selection ring
    if (selectedActorId && tk.id === selectedActorId) {
      ctx.beginPath();
      ctx.arc(tk.x, tk.y, TOKEN_RADIUS + 4.5, 0, Math.PI * 2);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = tk.isAlly || tk.role === "caster" || tk.role === "ally" ? "#f8fafc" : "#fbbf24";
      ctx.stroke();
    }

    // Base fill
    ctx.beginPath();
    ctx.arc(tk.x, tk.y, TOKEN_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = tk.fillColor;
    ctx.fill();

    // Outer ring
    ctx.lineWidth = tk.role === "caster" ? 3 : 2.5;
    ctx.strokeStyle = tk.losBlocked ? "#f59e0b" : tk.ringColor;
    ctx.stroke();

    // Inner subtle ring
    ctx.beginPath();
    ctx.arc(tk.x, tk.y, TOKEN_RADIUS - 4, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.stroke();

    // Monogram
    ctx.fillStyle = "#f1f5f9";
    ctx.font = 'bold 12px system-ui, "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tk.short, tk.x, tk.y);

    // HP Bar beneath token
    const bw = 44;
    const bh = 5;
    const bx = tk.x - bw / 2;
    const by = tk.y + TOKEN_RADIUS + 5;
    const ratio = tk.maxHp > 0 ? Math.max(0, Math.min(1, tk.hp / tk.maxHp)) : 0;

    ctx.fillStyle = "rgba(5, 8, 14, 0.9)";
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = ratio > 0.5 ? "#10b981" : ratio > 0.25 ? "#f59e0b" : "#ef4444";
    ctx.fillRect(bx, by, Math.round(bw * ratio), bh);

    // Nameplate + HP text
    ctx.font = '600 10.5px system-ui, "Segoe UI", sans-serif';
    ctx.fillStyle = "#e2e8f0";
    ctx.textBaseline = "top";
    ctx.fillText(`${tk.name} ${tk.hp}/${tk.maxHp}`, tk.x, by + bh + 3);

    // Status badges above token (clean non-overlapping vertical stack)
    const badges = [];
    if (tk.concentratingSpellName) badges.push({ label: "CONC", bg: "#4a2c0a", fg: "#fde68a", border: "#f59e0b" });
    if ((tk.acBonus || 0) > 0) badges.push({ label: `+${tk.acBonus} AC`, bg: "#0c3548", fg: "#bae6fd", border: "#38bdf8" });
    if (tk.role === "ally") badges.push({ label: "ALLY", bg: "#142f3f", fg: "#bae6fd", border: "#38bdf8" });
    const statusPalette = {
      paralyzed: { label: "PARALYZED", bg: "#4a1942", fg: "#f5d0fe", border: "#e879f9" },
      restrained: { label: "RESTRAINED", bg: "#3f2e16", fg: "#fde68a", border: "#d97706" },
      blessed: { label: "BLESSED", bg: "#42330c", fg: "#fef08a", border: "#facc15" },
      hasted: { label: "HASTED", bg: "#0f3d3e", fg: "#99f6e4", border: "#2dd4bf" },
      guided: { label: "GUIDED", bg: "#4a3908", fg: "#fef08a", border: "#eab308" },
      disadvantage: { label: "DISADV", bg: "#4c1d45", fg: "#f5d0fe", border: "#e879f9" },
      tethered: { label: "TETHERED", bg: "#0a3326", fg: "#6ee7b7", border: "#10b981" },
      shielded: { label: "SHIELDED", bg: "#0c3849", fg: "#7dd3fc", border: "#22d3ee" }
    };
    const seenIds = new Set();
    if (Array.isArray(tk.statuses)) {
      for (const st of tk.statuses) {
        const sid = String(st?.id || "").toLowerCase();
        if (!sid || seenIds.has(sid)) continue;
        seenIds.add(sid);
        const pal = statusPalette[sid] || { label: String(st.label || sid).toUpperCase().slice(0, 11), bg: "#262624", fg: "#faf9f5", border: "#a8a29e" };
        badges.push({ ...pal });
      }
    }
    if (tk.tethered && !seenIds.has("tethered")) badges.push(statusPalette.tethered);
    if (tk.shielded && !seenIds.has("shielded")) badges.push(statusPalette.shielded);
    if (tk.losBlocked) badges.push({ label: "NO LOS", bg: "#57250e", fg: "#fed7aa", border: "#ff6b2b" });
    if (tk.disadvantaged && !seenIds.has("disadvantage")) badges.push(statusPalette.disadvantage);

    if (badges.length) {
      let cy = tk.y - TOKEN_RADIUS - 13;
      const badgeH = 13;
      const badgeGap = 4;
      for (const b of badges) {
        ctx.font = 'bold 8.5px ui-monospace, Consolas, monospace';
        const tw = ctx.measureText(b.label).width + 9;
        ctx.fillStyle = b.bg;
        ctx.fillRect(tk.x - tw / 2, cy - badgeH / 2, tw, badgeH);
        ctx.strokeStyle = b.border;
        ctx.lineWidth = 1;
        ctx.strokeRect(tk.x - tw / 2, cy - badgeH / 2, tw, badgeH);
        ctx.fillStyle = b.fg;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(b.label, tk.x, cy + 0.5);
        cy -= badgeH + badgeGap;
      }
    }

    ctx.restore();
  }

  function frame(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const dt = Math.min(80, Math.max(0, ts - lastFrameTs));
    lastFrameTs = ts;

    if (isPlaying && !isScrubbing) {
      engine.step(dt);
      timelineMs = Math.min(timelineDurationMs, timelineMs + dt);
      if (!isScrubbing) {
        scrubber.value = String(Math.round(timelineMs));
        timeReadout.textContent = `${(timelineMs / 1000).toFixed(2)}s / ${(timelineDurationMs / 1000).toFixed(2)}s`;
      }
    }

    drawGrid();
    drawLosRays();
    drawWall();
    for (const tk of getVisibleTokens()) {
      drawToken(tk);
    }

    // Render pure-code animation engine overlay
    engine.render(ctx, viewWidth, viewHeight);
    drawTargetingOverlay();
    drawPickingOverlay();
    drawAttackOverlay();

    hudFx.textContent = `FX: ${engine.getActiveCount()} active`;
    rafId = requestAnimationFrame(frame);
  }

  function addToken(role = "enemy") {
    extraTokenSeq += 1;
    const isAlly = role === "ally";
    const id = `${isAlly ? "ally" : "enemy"}-extra-${extraTokenSeq}`;
    const num = extraTokenSeq;
    const baseX = isAlly ? 290 + ((num * 47) % 150) : 500 + ((num * 53) % 150);
    const baseY = 95 + ((num * 67) % Math.max(120, viewHeight - 160));
    const tk = {
      id,
      name: isAlly ? `Ally ${num}` : `Raider ${num}`,
      role: isAlly ? "ally" : "target",
      disposition: isAlly ? "friendly" : "hostile",
      isAlly,
      saveMod: isAlly ? 2 : 1,
      short: isAlly ? `A${num}` : `R${num}`,
      x: Math.min(viewWidth - 40, Math.max(50, baseX)),
      y: Math.min(viewHeight - 50, Math.max(50, baseY)),
      hp: isAlly ? 34 : 26,
      maxHp: isAlly ? 34 : 26,
      ringColor: isAlly ? "#38bdf8" : "#f97316",
      fillColor: isAlly ? "#102a43" : "#3a1e16",
      tethered: false,
      shielded: false,
      losBlocked: false,
      isExtra: true
    };
    tokens.push(tk);
    return { ...tk };
  }

  function removeLastExtraToken() {
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (tokens[i].isExtra) {
        return tokens.splice(i, 1)[0];
      }
    }
    return null;
  }

  function clearStatuses() {
    for (const tk of tokens) {
      tk.tethered = false;
      tk.shielded = false;
      tk.losBlocked = false;
      tk.disadvantaged = false;
      tk.statuses = [];
    }
    losStateMap.clear();
  }

  function syncLegacyStatusMirrors(tk) {
    const list = Array.isArray(tk.statuses) ? tk.statuses : [];
    const ids = new Set(list.map((s) => String(s?.id || "").toLowerCase()));
    tk.tethered = ids.has("tethered");
    tk.shielded = ids.has("shielded");
    tk.disadvantaged = ids.has("disadvantage");
  }

  function addTokenStatus(tokenId, statusObj) {
    const tk = getToken(tokenId);
    if (!tk || !statusObj?.id) return null;
    if (!Array.isArray(tk.statuses)) tk.statuses = [];
    const sid = String(statusObj.id).toLowerCase();
    // Replace existing status from same spell/id so duplicates never stack
    tk.statuses = tk.statuses.filter(
      (s) => !(String(s.id).toLowerCase() === sid && (!statusObj.spellId || s.spellId === statusObj.spellId))
    );
    tk.statuses.push({ ...statusObj, id: sid });
    syncLegacyStatusMirrors(tk);
    return { ...tk };
  }

  function removeTokenStatus(tokenId, predicate) {
    const tk = getToken(tokenId);
    if (!tk || !Array.isArray(tk.statuses)) return [];
    const removed = [];
    const kept = [];
    for (const st of tk.statuses) {
      const match = typeof predicate === "function"
        ? predicate(st)
        : String(st.id).toLowerCase() === String(predicate || "").toLowerCase();
      if (match) removed.push(st);
      else kept.push(st);
    }
    tk.statuses = kept;
    syncLegacyStatusMirrors(tk);
    return removed;
  }

  function getTokenStatuses(tokenId) {
    const tk = getToken(tokenId);
    return tk && Array.isArray(tk.statuses) ? tk.statuses.map((s) => ({ ...s })) : [];
  }

  function hasTokenStatus(tokenId, statusId) {
    const tk = getToken(tokenId);
    if (!tk) return false;
    const sid = String(statusId || "").toLowerCase();
    if (sid === "disadvantage" && tk.disadvantaged) return true;
    if (sid === "tethered" && tk.tethered) return true;
    if (sid === "shielded" && tk.shielded) return true;
    return Array.isArray(tk.statuses) && tk.statuses.some((s) => String(s.id).toLowerCase() === sid);
  }

  function stopEffectTag(tag) {
    if (!tag) return 0;
    return engine.stopByTag(tag);
  }

  function resetEncounter() {
    cancelAoeTargeting(true);
    cancelMultiTargetPicking(true);
    cancelSingleAttackTargeting(true);
    tokens = cloneRoster(baseRoster);
    selectedActorId = tokens[0]?.id ?? null;
    extraTokenSeq = 0;
    wall.enabled = false;
    if (btnWall) btnWall.classList.remove("is-active");
    losStateMap.clear();
    engine.clearAll();
    setHud("Encounter reset", "ok");
  }

  function healToken(tokenId, amount) {
    const tk = getToken(tokenId);
    if (!tk) return null;
    const heal = Math.max(0, Math.round(Number(amount) || 0));
    tk.hp = Math.min(tk.maxHp, tk.hp + heal);
    return { ...tk };
  }

  function setTokenConcentration(tokenId, spell) {
    const tk = getToken(tokenId);
    if (!tk) return null;
    tk.concentratingSpellId = spell?.id || "";
    tk.concentratingSpellName = spell?.name || "";
    return { ...tk };
  }

  function clearTokenConcentration(tokenId) {
    const tk = getToken(tokenId);
    if (!tk) return null;
    tk.concentratingSpellId = "";
    tk.concentratingSpellName = "";
    return { ...tk };
  }

  function setTokenAcBonus(tokenId, bonus) {
    const tk = getToken(tokenId);
    if (!tk) return null;
    tk.acBonus = Math.max(0, Math.round(Number(bonus) || 0));
    return { ...tk };
  }

  function setTokenDisadvantage(tokenId, enabled) {
    const tk = getToken(tokenId);
    if (!tk) return null;
    tk.disadvantaged = Boolean(enabled);
    return { ...tk };
  }

  function setWallEnabled(enabled) {
    wall.enabled = Boolean(enabled);
    if (btnWall) btnWall.classList.toggle("is-active", wall.enabled);
    setHud(wall.enabled ? "Line-of-sight wall enabled" : "Line-of-sight wall disabled", "ok");
    evaluateLosChanges(true);
  }

  populateEventSelect();
  refreshDuration();
  rafId = requestAnimationFrame(frame);

  return {
    setSpell(spell, eventName) {
      activeSpell = spell || null;
      if (eventName) activeEventName = eventName;
      populateEventSelect();
      refreshDuration();
    },
    setEvent(eventName) {
      activeEventName = eventName || "onCast";
      populateEventSelect();
      refreshDuration();
    },
    playEvent,
    previewCurrentEvent,
    applyStatusForCast,
    clearEffects,
    clearStatuses,
    applyDamageToToken,
    damageToken: applyDamageToToken,
    healToken,
    setTokenConcentration,
    clearTokenConcentration,
    setTokenAcBonus,
    setTokenDisadvantage,
    addTokenStatus,
    removeTokenStatus,
    getTokenStatuses,
    hasTokenStatus,
    stopEffectTag,
    setSelectedActor: (id) => {
      if (getToken(id)) selectedActorId = id;
    },
    getSelectedActorId: () => selectedActorId,
    startSingleAttackTargeting,
    cancelSingleAttackTargeting,
    isAttackTargeting: () => Boolean(attackState),
    setTagColorOverride: (tag, override) => engine.setTagColorOverride?.(tag, override),
    clearTagColorOverride: (tag) => engine.clearTagColorOverride?.(tag),
    getTagColorOverride: (tag) => engine.getTagColorOverride?.(tag) ?? null,
    applyLosTintToAll: (enabled, color) => {
      const spId = activeSpell?.id;
      for (const tk of tokens) {
        const tags = [
          spId ? `spell:${spId}:${tk.id}` : null,
          spId ? `preview:${spId}:${tk.id}` : null,
          spId ? `${spId}:${activeEventName}:${tk.id}` : null
        ].filter(Boolean);
        for (const tag of tags) {
          if (enabled) engine.setTagColorOverride?.(tag, { color: color || "#ff6b2b" });
          else engine.clearTagColorOverride?.(tag);
        }
      }
    },
    clearLosOverride,
    resetTokens,
    resetEncounter,
    addToken,
    removeLastExtraToken,
    setWallEnabled,
    toggleWall: () => setWallEnabled(!wall.enabled),
    isWallEnabled: () => wall.enabled,
    stopAllEffects: () => {
      clearEffects();
      setHud("All effects stopped", "ok");
    },
    setHud,
    setTextEnabled,
    toggleTextFx: () => {
      setTextEnabled(!textFxEnabled);
      setHud(`Battlemap text animations ${textFxEnabled ? "enabled" : "disabled"}`, "ok");
      return textFxEnabled;
    },
    isTextEnabled: () => textFxEnabled,
    startAoeTargeting,
    cancelAoeTargeting,
    isTargeting: () => Boolean(targetingState),
    startMultiTargetPicking,
    cancelMultiTargetPicking,
    isPicking: () => Boolean(pickingState),
    getToken: (id) => {
      const t = getToken(id);
      return t ? { ...t } : null;
    },
    getTokens: () => getVisibleTokens().map((t) => ({ ...t })),
    getAllTokens: () => getVisibleTokens().map((t) => ({ ...t })),
    getState() {
      return {
        castLevel,
        targetCount,
        damageAmount,
        activeEventName,
        caster: { ...getCaster() },
        targets: getActiveTargets().map((t) => ({ ...t })),
        primaryTarget: { ...getPrimaryTarget() }
      };
    },
    destroy() {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
    }
  };
}
