/**
 * Interactive Range Ring, Cursor AoE placement, and Numbered Multi-Target Picking
 * for Foundry VTT v11/v12. Draws directly on #spell-forge-canvas via
 * CanvasOverlay.setTargetingRenderer() in world space.
 */

import { findTokensInAoe } from "../shared/targeting-math.js";

let _activeCancel = null;
const PICKER_HUD_ID = "sf-target-picker-hud";

function parseHexToRgba(color, alpha) {
  const hex = String(color || "#ff6a1a").trim().replace(/^#/, "");
  let r = 255;
  let g = 106;
  let b = 26;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length >= 6) {
    r = parseInt(hex.slice(0, 2), 16);
    g = parseInt(hex.slice(2, 4), 16);
    b = parseInt(hex.slice(4, 6), 16);
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(255, 106, 26, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function clientToWorld(clientX, clientY) {
  const board = globalThis.document?.getElementById?.("board");
  const rect = board?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const wt = globalThis.canvas?.stage?.worldTransform;

  if (wt && typeof wt.applyInverse === "function") {
    const pt = wt.applyInverse({ x: sx, y: sy });
    return { x: pt.x, y: pt.y };
  }

  if (wt && typeof wt.a === "number") {
    const det = wt.a * wt.d - wt.b * wt.c;
    if (Math.abs(det) > 1e-8) {
      const dx = sx - wt.tx;
      const dy = sy - wt.ty;
      return {
        x: (wt.d * dx - wt.c * dy) / det,
        y: (-wt.b * dx + wt.a * dy) / det
      };
    }
  }

  return { x: sx, y: sy };
}

function getPxPerFoot() {
  const gridSize = Number(globalThis.canvas?.scene?.grid?.size ?? globalThis.canvas?.grid?.size ?? 100);
  const gridDistance = Number(globalThis.canvas?.scene?.grid?.distance ?? globalThis.canvas?.scene?.dimensions?.distance ?? 5);
  if (gridSize > 0 && gridDistance > 0) {
    return gridSize / gridDistance;
  }
  return 20;
}

function getInvWorldScale() {
  const wt = globalThis.canvas?.stage?.worldTransform;
  return wt && wt.a > 0 ? 1 / wt.a : 1;
}

function collectSceneTokens() {
  const placeables = globalThis.canvas?.tokens?.placeables ?? [];
  const gridSize = Number(globalThis.canvas?.scene?.grid?.size ?? 100);
  return placeables
    .filter((t) => t?.center && !t.document?.hidden)
    .map((t) => {
      const doc = t.document ?? t;
      const disp = doc.disposition ?? 0;
      const isAlly = disp === 1 || disp === "friendly";
      const tokenWidthPx = (Number(doc.width) || 1) * gridSize;
      return {
        id: t.id,
        name: t.name,
        token: t,
        x: t.center.x,
        y: t.center.y,
        center: { x: t.center.x, y: t.center.y },
        radius: tokenWidthPx / 2,
        disposition: disp,
        isAlly
      };
    });
}

function syncUserTargets(tokens) {
  const targetIds = tokens.map((t) => t.id);
  if (typeof globalThis.game?.user?.updateTokenTargets === "function") {
    globalThis.game.user.updateTokenTargets(targetIds);
    return;
  }
  for (const existing of Array.from(globalThis.game?.user?.targets ?? [])) {
    existing.setTarget?.(false, { user: globalThis.game.user, releaseOthers: false });
  }
  for (const token of tokens) {
    token?.setTarget?.(true, { user: globalThis.game.user, releaseOthers: false });
  }
}

function drawAoeShape(ctx, { shape, origin, casterPos, sizePx, widthPx, color }) {
  const stroke = color || "#ff6a1a";
  const fill = parseHexToRgba(stroke, 0.22);

  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.5;

  if (shape === "cube") {
    const half = sizePx / 2;
    ctx.beginPath();
    ctx.rect(origin.x - half, origin.y - half, sizePx, sizePx);
    ctx.fill();
    ctx.stroke();
  } else if (shape === "cone") {
    const angle = Math.atan2(origin.y - casterPos.y, origin.x - casterPos.x);
    const halfSpread = Math.atan(0.5);
    ctx.beginPath();
    ctx.moveTo(casterPos.x, casterPos.y);
    ctx.arc(casterPos.x, casterPos.y, sizePx, angle - halfSpread, angle + halfSpread);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (shape === "line") {
    const angle = Math.atan2(origin.y - casterPos.y, origin.x - casterPos.x);
    const halfW = Math.max(4, widthPx / 2);
    ctx.translate(casterPos.x, casterPos.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.rect(0, -halfW, sizePx, halfW * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, sizePx, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawRangeRing(ctx, casterPos, rangePx, warning = false, color = "#38bdf8") {
  if (!(rangePx > 0)) return;
  ctx.save();
  ctx.setLineDash([12, 8]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = warning
    ? "rgba(255, 77, 109, 0.85)"
    : parseHexToRgba(color || "#38bdf8", 0.65);
  ctx.beginPath();
  ctx.arc(casterPos.x, casterPos.y, rangePx, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawTokenHighlight(ctx, entry, isAlly) {
  const color = isAlly ? "#38d9ff" : "#ff6b35";
  const fill = isAlly ? "rgba(56, 217, 255, 0.16)" : "rgba(255, 107, 53, 0.18)";
  const r = Math.max(20, (entry.radius || 30) + 6);

  ctx.save();
  ctx.beginPath();
  ctx.arc(entry.x, entry.y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function drawNumberedBadge(ctx, entry, labelText, color = "#39ff88") {
  const invScale = getInvWorldScale();
  const r = Math.max(20, (entry.radius || 30) + 6);
  const badgeR = 13 * invScale;
  const bx = entry.x + r * 0.7;
  const by = entry.y - r * 0.7;

  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2 * invScale;
  ctx.strokeStyle = "#0b111a";
  ctx.stroke();

  ctx.font = `700 ${Math.round(12 * invScale)}px "Signika", "Segoe UI", sans-serif`;
  ctx.fillStyle = "#0b111a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(labelText), bx, by + 0.5 * invScale);
  ctx.restore();
}

function drawReadout(ctx, cursor, text, rangeExceeded) {
  const invScale = getInvWorldScale();
  const fontSize = Math.round(13 * invScale);
  const padX = 10 * invScale;
  const padY = 6 * invScale;
  const offsetX = 16 * invScale;
  const offsetY = -28 * invScale;

  ctx.save();
  ctx.font = `600 ${fontSize}px "Signika", "Segoe UI", sans-serif`;
  const metrics = ctx.measureText(text);
  const boxW = metrics.width + padX * 2;
  const boxH = fontSize + padY * 2;
  const bx = cursor.x + offsetX;
  const by = cursor.y + offsetY - boxH / 2;

  ctx.fillStyle = "rgba(12, 16, 24, 0.88)";
  ctx.strokeStyle = rangeExceeded ? "#ff4d6d" : "#4ecdc4";
  ctx.lineWidth = 1.5 * invScale;
  ctx.beginPath();
  ctx.rect(bx, by, boxW, boxH);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = rangeExceeded ? "#ffd6de" : "#e8f1f8";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + padX, by + boxH / 2);
  ctx.restore();
}

function removePickerHud() {
  const existing = globalThis.document?.getElementById?.(PICKER_HUD_ID);
  if (existing?.parentElement) {
    existing.parentElement.removeChild(existing);
  }
}

/**
 * Starts interactive Range Ring + Cursor AoE targeting on the Foundry canvas.
 * Resolves with { origin, targets, enemies, allies, sizePx, widthPx, distanceFt, rangeExceeded },
 * or null if cancelled via right-click or Escape.
 */
export function startInteractiveTargeting({ spell, casterToken, overlay, castLevel = null }) {
  if (_activeCancel) {
    _activeCancel();
    _activeCancel = null;
  }

  if (!spell || !casterToken?.center || !overlay) {
    return Promise.resolve(null);
  }

  const mechanics = spell.mechanics ?? {};
  const aoe = mechanics.aoe ?? {};
  const overlayColors = mechanics.overlayColors ?? {};
  const rangeRingColor = overlayColors.rangeRingColor || "#38bdf8";
  const shape = aoe.shape || "sphere";
  const rangeFt = Number(mechanics.rangeFt ?? 0);
  const sizeFt = Number(aoe.sizeFt ?? 20);
  const widthFt = Number(aoe.widthFt ?? 5);
  const aoeColor = aoe.color || "#ff6a1a";
  const pxPerFt = getPxPerFoot();
  const rangePx = rangeFt > 0 ? rangeFt * pxPerFt : 0;
  const sizePx = Math.max(10, sizeFt * pxPerFt);
  const widthPx = Math.max(5, widthFt * pxPerFt);
  const casterPos = { x: casterToken.center.x, y: casterToken.center.y };
  const shapeLabel = shape.charAt(0).toUpperCase() + shape.slice(1);

  let cursor = { x: casterPos.x + Math.min(sizePx, 160), y: casterPos.y };

  globalThis.ui?.notifications?.info?.(
    `Click map to place ${spell.name} (${sizeFt} ft ${shapeLabel}) - Right-click or Esc to cancel.`
  );

  return new Promise((resolve) => {
    let finished = false;

    function computeAt(point) {
      const dx = point.x - casterPos.x;
      const dy = point.y - casterPos.y;
      const distPx = Math.hypot(dx, dy);
      const distanceFt = Math.round(distPx / pxPerFt);
      const rangeExceeded = rangeFt > 0 && distanceFt > rangeFt;
      const sceneTokens = collectSceneTokens();
      const includeCaster = (shape === "sphere" || shape === "cube") && rangeFt > 0;
      const result = findTokensInAoe({
        tokens: sceneTokens,
        origin: point,
        casterPos,
        casterId: casterToken.id,
        shape,
        sizePx,
        widthPx,
        includeCaster
      });
      return { distanceFt, rangeExceeded, ...result };
    }

    const renderer = (ctx) => {
      const state = computeAt(cursor);
      drawRangeRing(ctx, casterPos, rangePx, state.rangeExceeded, rangeRingColor);
      drawAoeShape(ctx, {
        shape,
        origin: cursor,
        casterPos,
        sizePx,
        widthPx,
        color: state.rangeExceeded ? "#ff4d6d" : aoeColor
      });

      for (const enemy of state.enemies) {
        drawTokenHighlight(ctx, enemy, false);
      }
      for (const ally of state.allies) {
        drawTokenHighlight(ctx, ally, true);
      }

      const enemyWord = state.enemies.length === 1 ? "Enemy" : "Enemies";
      const allyWord = state.allies.length === 1 ? "Ally" : "Allies";
      const rangeText = state.rangeExceeded ? `${state.distanceFt} ft (Out of Range)` : `${state.distanceFt} ft`;
      const label = `${sizeFt} ft ${shapeLabel} | ${state.enemies.length} ${enemyWord}, ${state.allies.length} ${allyWord} | ${rangeText}`;
      drawReadout(ctx, cursor, label, state.rangeExceeded);
    };

    overlay.setTargetingRenderer(renderer);

    const onPointerMove = (evt) => {
      cursor = clientToWorld(evt.clientX, evt.clientY);
    };

    const onPointerDown = (evt) => {
      if (evt.button === 2) {
        evt.preventDefault();
        evt.stopPropagation();
        finish(null);
        return;
      }
      if (evt.button !== 0) return;

      const board = globalThis.document?.getElementById?.("board");
      if (board && evt.target !== board) return;

      evt.preventDefault();
      evt.stopPropagation();

      const origin = clientToWorld(evt.clientX, evt.clientY);
      const state = computeAt(origin);
      const allInside = [...state.enemies, ...state.allies];
      syncUserTargets(allInside.map((e) => e.token));

      finish({
        origin,
        targets: allInside.map((e) => e.token),
        enemies: state.enemies.map((e) => e.token),
        allies: state.allies.map((e) => e.token),
        sizePx,
        widthPx,
        distanceFt: state.distanceFt,
        rangeExceeded: state.rangeExceeded,
        castLevel
      });
    };

    const onContextMenu = (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      finish(null);
    };

    const onKeyDown = (evt) => {
      if (evt.key === "Escape") {
        evt.preventDefault();
        finish(null);
      }
    };

    function cleanup() {
      globalThis.window?.removeEventListener?.("pointermove", onPointerMove, true);
      globalThis.window?.removeEventListener?.("pointerdown", onPointerDown, true);
      globalThis.window?.removeEventListener?.("contextmenu", onContextMenu, true);
      globalThis.window?.removeEventListener?.("keydown", onKeyDown, true);
      overlay.setTargetingRenderer(null);
      if (_activeCancel === cancel) {
        _activeCancel = null;
      }
    }

    function finish(value) {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(value);
    }

    const cancel = () => finish(null);
    _activeCancel = cancel;

    globalThis.window?.addEventListener?.("pointermove", onPointerMove, true);
    globalThis.window?.addEventListener?.("pointerdown", onPointerDown, true);
    globalThis.window?.addEventListener?.("contextmenu", onContextMenu, true);
    globalThis.window?.addEventListener?.("keydown", onKeyDown, true);
  });
}

/**
 * Starts explicit on-canvas numbered multi-target picking for targeted spells
 * (e.g. upcast Life Tether, Chain Lightning).
 * Resolves with { targets, rangeFt } on confirm, or null on right-click / Escape / Cancel.
 */
export function startMultiTargetPicking({
  spell,
  casterToken,
  overlay,
  castLevel = null,
  maxTargets = 1,
  initialTargetIds = [],
  allowDuplicates = undefined,
  unitLabel = undefined
}) {
  if (_activeCancel) {
    _activeCancel();
    _activeCancel = null;
  }

  if (!spell || !casterToken?.center || !overlay) {
    return Promise.resolve(null);
  }

  const mechanics = spell.mechanics ?? {};
  const multiHitCfg = mechanics.multiHit ?? {};
  const stackable = allowDuplicates !== undefined
    ? Boolean(allowDuplicates)
    : Boolean(multiHitCfg.enabled && multiHitCfg.allowDuplicateTargets !== false);
  const resolvedUnit = String(unitLabel || multiHitCfg.unitLabel || "target").trim() || "target";
  const overlayColors = mechanics.overlayColors ?? {};
  const rangeRingColor = overlayColors.rangeRingColor || "#38bdf8";
  const targetFilter = String(mechanics.targetFilter || "any").toLowerCase();
  const rangeFt = Number(mechanics.rangeFt ?? 0);
  const effectiveLevel = Number(castLevel ?? mechanics.baseLevel ?? 1);
  const effectiveMax = Math.max(1, Number(maxTargets) || 1);
  const pxPerFt = getPxPerFoot();
  const rangePx = rangeFt > 0 ? rangeFt * pxPerFt : 0;
  const casterPos = { x: casterToken.center.x, y: casterToken.center.y };
  const casterDisp = casterToken.document?.disposition ?? casterToken.disposition ?? 1;
  const casterIsFriendly = casterDisp === 1 || casterDisp === "friendly";
  const accentColor = overlayColors.targetPickColor || spell.events?.onCast?.chat?.accentColor || "#39ff88";

  function isTokenAllowedByFilter(entry) {
    if (targetFilter === "ally") {
      return entry.isAlly === casterIsFriendly || entry.id === casterToken.id;
    }
    if (targetFilter === "enemy") {
      return entry.id !== casterToken.id && entry.isAlly !== casterIsFriendly;
    }
    return entry.id !== casterToken.id;
  }

  function isTokenInRange(entry) {
    if (rangePx <= 0) return true;
    return Math.hypot(entry.x - casterPos.x, entry.y - casterPos.y) <= rangePx + (entry.radius || 0);
  }

  // Seed initial selection strictly within range, targetFilter, and maxTargets
  const selectedIds = [];
  const seedTokens = collectSceneTokens();
  for (const id of Array.isArray(initialTargetIds) ? initialTargetIds : []) {
    if (selectedIds.length >= effectiveMax) break;
    if (!id) continue;
    if (!stackable && selectedIds.includes(id)) continue;
    const entry = seedTokens.find((t) => t.id === id);
    if (entry && isTokenAllowedByFilter(entry) && isTokenInRange(entry)) {
      selectedIds.push(id);
    }
  }

  function countForToken(id) {
    let n = 0;
    for (const sid of selectedIds) {
      if (sid === id) n += 1;
    }
    return n;
  }

  function decrementToken(id) {
    const idx = selectedIds.lastIndexOf(id);
    if (idx >= 0) {
      selectedIds.splice(idx, 1);
      return true;
    }
    return false;
  }

  function buildAllocations(sceneTokens) {
    const byId = new Map();
    for (const id of selectedIds) {
      byId.set(id, (byId.get(id) ?? 0) + 1);
    }
    const allocations = [];
    const uniqueTokens = [];
    for (const [tokenId, count] of byId.entries()) {
      const token = sceneTokens.find((t) => t.id === tokenId)?.token ?? null;
      if (!token) continue;
      allocations.push({ tokenId, count, token });
      uniqueTokens.push(token);
    }
    return { allocations, uniqueTokens };
  }

  let cursor = { x: casterPos.x, y: casterPos.y };

  return new Promise((resolve) => {
    let finished = false;
    let hudEl = null;
    let labelEl = null;
    let confirmBtn = null;

    function updateHud() {
      if (labelEl) {
        if (stackable) {
          labelEl.textContent = `Allocate ${selectedIds.length} / ${effectiveMax} ${resolvedUnit}(s) - Click to add, Shift/Right-click token to remove`;
        } else {
          labelEl.textContent = `Pick Targets for ${spell.name} (L${effectiveLevel}): ${selectedIds.length} / ${effectiveMax}`;
        }
      }
      if (confirmBtn) {
        confirmBtn.disabled = selectedIds.length === 0;
      }
    }

    function confirmSelection() {
      if (selectedIds.length === 0) return;
      const sceneTokens = collectSceneTokens();
      const { allocations, uniqueTokens } = buildAllocations(sceneTokens);
      syncUserTargets(uniqueTokens);
      finish({ targets: uniqueTokens, allocations, rangeFt });
    }

    // Mount floating HUD bar
    if (typeof globalThis.document?.createElement === "function") {
      removePickerHud();
      hudEl = globalThis.document.createElement("div");
      hudEl.id = PICKER_HUD_ID;
      hudEl.className = "sf-target-picker-hud";

      labelEl = globalThis.document.createElement("span");
      labelEl.className = "sf-picker-label";

      confirmBtn = globalThis.document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "sf-chat-btn sf-btn-success";
      confirmBtn.textContent = "Confirm Cast (Enter)";
      confirmBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        confirmSelection();
      });

      const clearBtn = globalThis.document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "sf-chat-btn sf-btn-neutral";
      clearBtn.textContent = "Clear";
      clearBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        selectedIds.length = 0;
        updateHud();
      });

      const cancelBtn = globalThis.document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "sf-chat-btn sf-btn-danger";
      cancelBtn.textContent = "Cancel (Esc)";
      cancelBtn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        finish(null);
      });

      hudEl.appendChild(labelEl);
      hudEl.appendChild(confirmBtn);
      hudEl.appendChild(clearBtn);
      hudEl.appendChild(cancelBtn);
      globalThis.document.body.appendChild(hudEl);
      updateHud();
    }

    const renderer = (ctx) => {
      drawRangeRing(ctx, casterPos, rangePx, false, rangeRingColor);

      const sceneTokens = collectSceneTokens();
      for (const entry of sceneTokens) {
        if (entry.id === casterToken.id && targetFilter !== "ally") continue;
        const allowed = isTokenAllowedByFilter(entry);
        const inRange = isTokenInRange(entry);
        const selIdx = selectedIds.indexOf(entry.id);
        const r = Math.max(20, (entry.radius || 30) + 6);
        const dist = Math.hypot(cursor.x - entry.x, cursor.y - entry.y);
        const isHovered = dist <= Math.max(26, entry.radius || 30);

        if (!allowed || !inRange) {
          ctx.save();
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(entry.x, entry.y, r, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(180, 180, 195, 0.35)";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
          continue;
        }

        const count = countForToken(entry.id);
        if (count > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(entry.x, entry.y, r, 0, Math.PI * 2);
          ctx.fillStyle = parseHexToRgba(accentColor, 0.16);
          ctx.fill();
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = accentColor;
          ctx.stroke();
          ctx.restore();
          const badgeLabel = stackable ? `x${count}` : String(selectedIds.indexOf(entry.id) + 1);
          drawNumberedBadge(ctx, entry, badgeLabel, accentColor);
        } else if (isHovered) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(entry.x, entry.y, r, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = entry.isAlly ? "#38d9ff" : "#ffd166";
          ctx.stroke();
          ctx.restore();
        }
      }
    };

    overlay.setTargetingRenderer(renderer);

    const onPointerMove = (evt) => {
      cursor = clientToWorld(evt.clientX, evt.clientY);
    };

    function hitTestToken(clientX, clientY) {
      const worldPt = clientToWorld(clientX, clientY);
      const sceneTokens = collectSceneTokens();
      let hit = null;
      let bestDist = Infinity;
      for (const entry of sceneTokens) {
        if (entry.id === casterToken.id && targetFilter !== "ally") continue;
        const d = Math.hypot(worldPt.x - entry.x, worldPt.y - entry.y);
        const hitRadius = Math.max(26, entry.radius || 30);
        if (d <= hitRadius && d < bestDist) {
          bestDist = d;
          hit = entry;
        }
      }
      return hit;
    }

    const onPointerDown = (evt) => {
      if (hudEl && hudEl.contains(evt.target)) return;

      if (evt.button === 2) {
        const hit = hitTestToken(evt.clientX, evt.clientY);
        if (stackable && hit && countForToken(hit.id) > 0) {
          evt.preventDefault();
          evt.stopPropagation();
          decrementToken(hit.id);
          updateHud();
          return;
        }
        evt.preventDefault();
        evt.stopPropagation();
        finish(null);
        return;
      }
      if (evt.button !== 0) return;

      const board = globalThis.document?.getElementById?.("board");
      if (board && evt.target !== board) return;

      const hit = hitTestToken(evt.clientX, evt.clientY);
      if (!hit) return;

      evt.preventDefault();
      evt.stopPropagation();

      if (stackable && evt.shiftKey) {
        if (decrementToken(hit.id)) {
          updateHud();
        }
        return;
      }

      if (!isTokenAllowedByFilter(hit)) {
        globalThis.ui?.notifications?.warn?.(`${hit.name} is not a valid target for ${spell.name} (${targetFilter}).`);
        return;
      }

      if (!isTokenInRange(hit)) {
        globalThis.ui?.notifications?.warn?.(`${hit.name} is out of range for ${spell.name}.`);
        return;
      }

      if (stackable) {
        if (selectedIds.length >= effectiveMax) {
          globalThis.ui?.notifications?.warn?.(
            `All ${effectiveMax} ${resolvedUnit}(s) already allocated for ${spell.name}.`
          );
          return;
        }
        selectedIds.push(hit.id);
      } else {
        const existingIdx = selectedIds.indexOf(hit.id);
        if (existingIdx >= 0) {
          selectedIds.splice(existingIdx, 1);
        } else if (selectedIds.length >= effectiveMax) {
          globalThis.ui?.notifications?.warn?.(
            `Maximum ${effectiveMax} target(s) allowed for ${spell.name} at Level ${effectiveLevel}.`
          );
          return;
        } else {
          selectedIds.push(hit.id);
        }
      }
      updateHud();
    };

    const onContextMenu = (evt) => {
      if (hudEl && hudEl.contains(evt.target)) return;
      evt.preventDefault();
      evt.stopPropagation();
      const hit = hitTestToken(evt.clientX, evt.clientY);
      if (stackable && hit && countForToken(hit.id) > 0) {
        return; // Decremented in pointerdown
      }
      finish(null);
    };

    const onKeyDown = (evt) => {
      if (evt.key === "Escape") {
        evt.preventDefault();
        finish(null);
      } else if (evt.key === "Enter" && selectedIds.length > 0) {
        evt.preventDefault();
        confirmSelection();
      }
    };

    function cleanup() {
      globalThis.window?.removeEventListener?.("pointermove", onPointerMove, true);
      globalThis.window?.removeEventListener?.("pointerdown", onPointerDown, true);
      globalThis.window?.removeEventListener?.("contextmenu", onContextMenu, true);
      globalThis.window?.removeEventListener?.("keydown", onKeyDown, true);
      overlay.setTargetingRenderer(null);
      removePickerHud();
      if (_activeCancel === cancel) {
        _activeCancel = null;
      }
    }

    function finish(value) {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(value);
    }

    const cancel = () => finish(null);
    _activeCancel = cancel;

    globalThis.window?.addEventListener?.("pointermove", onPointerMove, true);
    globalThis.window?.addEventListener?.("pointerdown", onPointerDown, true);
    globalThis.window?.addEventListener?.("contextmenu", onContextMenu, true);
    globalThis.window?.addEventListener?.("keydown", onKeyDown, true);
  });
}
