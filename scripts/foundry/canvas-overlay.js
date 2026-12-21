/**
 * Transparent HTML5 Canvas overlay synced to Foundry VTT v11/v12 worldTransform.
 * Hosts the shared SpellAnimationEngine, resolves live token centers,
 * broadcasts/receives events and dynamic tag colors over game.socket,
 * provides GM-delegated socket RPC, and restores persistent effects on canvasReady.
 */

import { MODULE_ID } from "../shared/spell-schema.js";
import { SpellAnimationEngine } from "../engine/animation-engine.js";

const SOCKET_CHANNEL = `module.${MODULE_ID}`;
const CANVAS_ID = "spell-forge-canvas";

export class CanvasOverlay {
  constructor({ registry = null, assetBasePath = `modules/${MODULE_ID}/assets/textures` } = {}) {
    this.registry = registry;
    this.assetBasePath = assetBasePath;
    this.canvas = null;
    this.ctx = null;
    this.rafId = null;
    this.lastFrameTime = 0;
    this.attached = false;
    this.socketBound = false;
    this.targetingRenderer = null;
    this.gmRequestHandler = null;
    this._pendingGmRequests = new Map();
    this._gmReqCounter = 1;

    this._onSocketMessage = this._handleSocketMessage.bind(this);
    this._tick = this._renderFrame.bind(this);

    this.engine = new SpellAnimationEngine({
      assetBasePath: this.assetBasePath,
      tokenResolver: (tokenId) => this.resolveTokenCenter(tokenId),
      enableText: false
    });
  }

  /**
   * Registers or clears a world-space overlay renderer callback used by interactive targeting.
   */
  setTargetingRenderer(fn) {
    this.targetingRenderer = typeof fn === "function" ? fn : null;
  }

  /**
   * Synchronizes whether battlemap floating text layers render on this client.
   */
  syncTextSetting(enabled) {
    if (typeof this.engine?.setTextEnabled === "function") {
      this.engine.setTextEnabled(Boolean(enabled));
    }
  }

  /**
   * Registers the handler invoked on GM clients for delegated socket RPC operations.
   */
  setGmRequestHandler(fn) {
    this.gmRequestHandler = typeof fn === "function" ? fn : null;
  }

  /**
   * Executes a privileged operation locally if GM, or delegates it to an active GM over game.socket.
   */
  requestAsGM(op, payload = {}, { timeoutMs = 4000 } = {}) {
    if (globalThis.game?.user?.isGM) {
      if (typeof this.gmRequestHandler !== "function") {
        return Promise.reject(new Error(`No GM request handler registered for "${op}".`));
      }
      return Promise.resolve().then(() => this.gmRequestHandler(op, payload, globalThis.game.user.id));
    }

    if (!globalThis.game?.socket?.emit) {
      return Promise.reject(new Error(`Socket unavailable to delegate GM operation "${op}".`));
    }

    const reqId = `sf-rpc-${Date.now().toString(36)}-${(this._gmReqCounter++).toString(36)}`;
    const userId = globalThis.game?.user?.id ?? null;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this._pendingGmRequests.has(reqId)) {
          this._pendingGmRequests.delete(reqId);
          reject(new Error(`Timed out waiting for GM response to "${op}".`));
        }
      }, timeoutMs);

      this._pendingGmRequests.set(reqId, { resolve, reject, timer });

      try {
        globalThis.game.socket.emit(SOCKET_CHANNEL, {
          action: "gmRequest",
          payload: { reqId, op, payload, userId }
        });
      } catch (err) {
        clearTimeout(timer);
        this._pendingGmRequests.delete(reqId);
        reject(err);
      }
    });
  }

  /**
   * Returns the underlying SpellAnimationEngine instance.
   */
  getEngine() {
    return this.engine;
  }

  /**
   * Resolves a Foundry Token's world-space center coordinates.
   */
  resolveTokenCenter(tokenId) {
    if (!tokenId) return null;
    const token = globalThis.canvas?.tokens?.get?.(tokenId);
    if (!token) return null;

    if (token.center && typeof token.center.x === "number" && typeof token.center.y === "number") {
      return { x: token.center.x, y: token.center.y };
    }

    const doc = token.document ?? token;
    const gridSize = globalThis.canvas?.grid?.size ?? globalThis.canvas?.scene?.grid?.size ?? 100;
    const width = (doc.width ?? 1) * gridSize;
    const height = (doc.height ?? 1) * gridSize;
    if (typeof doc.x === "number" && typeof doc.y === "number") {
      return { x: doc.x + width / 2, y: doc.y + height / 2 };
    }

    return null;
  }

  /**
   * Attaches the transparent overlay canvas over #board, binds socket listener,
   * and starts the requestAnimationFrame render loop.
   */
  attach() {
    if (typeof document !== "undefined") {
      let overlayEl = document.getElementById(CANVAS_ID);
      if (!overlayEl) {
        overlayEl = document.createElement("canvas");
        overlayEl.id = CANVAS_ID;
        overlayEl.style.position = "fixed";
        overlayEl.style.left = "0px";
        overlayEl.style.top = "0px";
        overlayEl.style.width = "100vw";
        overlayEl.style.height = "100vh";
        overlayEl.style.pointerEvents = "none";
        overlayEl.style.background = "transparent";
        overlayEl.style.zIndex = "2";
        overlayEl.setAttribute("aria-hidden", "true");

        const board = document.getElementById("board");
        if (board?.parentElement) {
          board.insertAdjacentElement("afterend", overlayEl);
        } else {
          document.body.appendChild(overlayEl);
        }
      }

      this.canvas = overlayEl;
      this.ctx = overlayEl.getContext("2d");
      this._syncCanvasBounds();
    }

    if (!this.socketBound && globalThis.game?.socket?.on) {
      globalThis.game.socket.on(SOCKET_CHANNEL, this._onSocketMessage);
      this.socketBound = true;
    }

    this.engine.setTokenResolver((tokenId) => this.resolveTokenCenter(tokenId));
    this.engine.setAssetBasePath(this.assetBasePath);

    this.attached = true;

    if (typeof requestAnimationFrame === "function" && this.rafId === null) {
      this.lastFrameTime = typeof performance !== "undefined" ? performance.now() : Date.now();
      this.rafId = requestAnimationFrame(this._tick);
    }

    return this;
  }

  /**
   * Detaches the overlay canvas, stops the render loop, clears pending RPCs,
   * and unbinds the socket listener.
   */
  detach() {
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    for (const [reqId, pending] of this._pendingGmRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("CanvasOverlay detached."));
      this._pendingGmRequests.delete(reqId);
    }

    if (this.socketBound && globalThis.game?.socket?.off) {
      try {
        globalThis.game.socket.off(SOCKET_CHANNEL, this._onSocketMessage);
      } catch (_err) {
        // Ignore socket teardown errors during shutdown
      }
      this.socketBound = false;
    }

    if (this.canvas?.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
    this.canvas = null;
    this.ctx = null;
    this.attached = false;
  }

  /**
   * Plays a spell event animation locally and optionally broadcasts to other clients via game.socket.
   */
  playEvent(spell, eventName, context = {}, { broadcast = true } = {}) {
    if (!spell || !eventName) return;

    const resolvedContext = this._enrichContext(context);
    this.engine.playEvent(spell, eventName, resolvedContext);

    if (broadcast && globalThis.game?.socket?.emit) {
      try {
        globalThis.game.socket.emit(SOCKET_CHANNEL, {
          action: "playEvent",
          payload: {
            spellId: spell.id,
            spell: this.registry?.getSpell?.(spell.id) ? undefined : spell,
            eventName,
            context: this._serializeContext(resolvedContext)
          }
        });
      } catch (err) {
        console.warn(`[${MODULE_ID}] Socket emit failed for playEvent:`, err);
      }
    }
  }

  /**
   * Dynamically tints all active visual layers matching tag (e.g. LoS blocked warning color).
   */
  setTagColor(tag, colorOverride, { broadcast = true } = {}) {
    if (!tag || !colorOverride) return;
    if (typeof this.engine?.setTagColorOverride === "function") {
      this.engine.setTagColorOverride(tag, colorOverride);
    }

    if (broadcast && globalThis.game?.socket?.emit) {
      try {
        globalThis.game.socket.emit(SOCKET_CHANNEL, {
          action: "setTagColor",
          payload: { tag, colorOverride }
        });
      } catch (err) {
        console.warn(`[${MODULE_ID}] Socket emit failed for setTagColor:`, err);
      }
    }
  }

  /**
   * Clears a dynamic tag color override, restoring original layer colors immediately.
   */
  clearTagColor(tag, { broadcast = true } = {}) {
    if (!tag) return;
    if (typeof this.engine?.clearTagColorOverride === "function") {
      this.engine.clearTagColorOverride(tag);
    }

    if (broadcast && globalThis.game?.socket?.emit) {
      try {
        globalThis.game.socket.emit(SOCKET_CHANNEL, {
          action: "clearTagColor",
          payload: { tag }
        });
      } catch (err) {
        console.warn(`[${MODULE_ID}] Socket emit failed for clearTagColor:`, err);
      }
    }
  }

  /**
   * Stops persistent/active animations matching tag locally and optionally across clients.
   */
  stopTag(tag, { broadcast = true } = {}) {
    if (!tag) return;
    this.engine.stopByTag(tag);

    if (broadcast && globalThis.game?.socket?.emit) {
      try {
        globalThis.game.socket.emit(SOCKET_CHANNEL, {
          action: "stopTag",
          payload: { tag }
        });
      } catch (err) {
        console.warn(`[${MODULE_ID}] Socket emit failed for stopTag:`, err);
      }
    }
  }

  /**
   * Clears all running animations locally and optionally across clients.
   */
  clearAll({ broadcast = true } = {}) {
    this.engine.clearAll();

    if (broadcast && globalThis.game?.socket?.emit) {
      try {
        globalThis.game.socket.emit(SOCKET_CHANNEL, {
          action: "clearAll",
          payload: {}
        });
      } catch (err) {
        console.warn(`[${MODULE_ID}] Socket emit failed for clearAll:`, err);
      }
    }
  }

  /**
   * Restores persistent spell animations by inspecting ActiveEffect flags on scene tokens.
   * Called on canvasReady so beams and auras survive reloads and scene changes.
   */
  restoreFromScene() {
    const tokens = globalThis.canvas?.tokens?.placeables;
    if (!Array.isArray(tokens) || !this.registry) return 0;

    const restoredTags = new Set();
    let count = 0;

    for (const token of tokens) {
      const effects = token?.actor?.effects;
      if (!effects) continue;

      for (const effect of effects) {
        if (effect.disabled) continue;
        const flag = effect.flags?.[MODULE_ID];
        if (!flag?.spellId) continue;

        if (flag.isTarget && !flag.isCaster) continue;

        const spell = this.registry.getSpell(flag.spellId);
        if (!spell) continue;

        const casterTokenId = flag.casterTokenId || token.id;
        const targetTokenId = flag.targetTokenId || casterTokenId;
        const tag = flag.effectTag || `sf-${spell.id}-${casterTokenId}-${targetTokenId}`;

        if (restoredTags.has(tag)) continue;
        restoredTags.add(tag);

        this.engine.stopByTag(tag);
        this.playEvent(
          spell,
          "onCast",
          {
            tag,
            casterTokenId,
            targetTokenId,
            castLevel: flag.castLevel ?? spell.mechanics?.baseLevel ?? 1,
            persistOnly: true,
            restored: true
          },
          { broadcast: false }
        );
        count += 1;
      }
    }

    if (count > 0) {
      console.log(`[${MODULE_ID}] Restored ${count} persistent spell animation(s) from scene.`);
    }
    return count;
  }

  /**
   * Handles incoming socket messages from other Foundry clients.
   */
  _handleSocketMessage(message) {
    if (!message || typeof message !== "object") return;
    const { action, payload } = message;

    switch (action) {
      case "playEvent": {
        const spellId = payload?.spellId;
        const spell = this.registry?.getSpell?.(spellId) ?? payload?.spell ?? null;
        if (!spell || !payload?.eventName) return;
        const context = this._enrichContext(payload.context ?? {});
        this.engine.playEvent(spell, payload.eventName, context);
        break;
      }
      case "setTagColor": {
        if (payload?.tag && payload?.colorOverride) {
          this.engine.setTagColorOverride?.(payload.tag, payload.colorOverride);
        }
        break;
      }
      case "clearTagColor": {
        if (payload?.tag) {
          this.engine.clearTagColorOverride?.(payload.tag);
        }
        break;
      }
      case "stopTag": {
        if (payload?.tag) {
          this.engine.stopByTag(payload.tag);
        }
        break;
      }
      case "clearAll": {
        this.engine.clearAll();
        break;
      }
      case "gmRequest": {
        if (!globalThis.game?.user?.isGM) return;
        // If multiple active GMs exist, only the primary GM responds
        const users = globalThis.game?.users;
        const primaryGm = typeof users?.find === "function"
          ? users.find((u) => u.isGM && u.active)
          : null;
        if (primaryGm && primaryGm.id && primaryGm.id !== globalThis.game.user.id) return;

        const { reqId, op, payload: reqPayload, userId } = payload ?? {};
        if (!reqId || typeof this.gmRequestHandler !== "function") return;

        Promise.resolve()
          .then(() => this.gmRequestHandler(op, reqPayload, userId))
          .then((result) => {
            globalThis.game?.socket?.emit?.(SOCKET_CHANNEL, {
              action: "gmResponse",
              payload: { reqId, ok: true, result }
            });
          })
          .catch((err) => {
            globalThis.game?.socket?.emit?.(SOCKET_CHANNEL, {
              action: "gmResponse",
              payload: { reqId, ok: false, error: err?.message || String(err) }
            });
          });
        break;
      }
      case "gmResponse": {
        const { reqId, ok, result, error } = payload ?? {};
        const pending = reqId ? this._pendingGmRequests.get(reqId) : null;
        if (!pending) return;
        clearTimeout(pending.timer);
        this._pendingGmRequests.delete(reqId);
        if (ok) {
          pending.resolve(result);
        } else {
          pending.reject(new Error(error || "GM request failed."));
        }
        break;
      }
      default:
        break;
    }
  }

  /**
   * Enriches animation context with resolved world-space token coordinates.
   */
  _enrichContext(context = {}) {
    const casterTokenId = context.casterTokenId ?? null;
    const targetTokenId = context.targetTokenId ?? casterTokenId ?? null;
    const casterPos = context.casterPos ?? this.resolveTokenCenter(casterTokenId);
    const targetPos = context.targetPos ?? this.resolveTokenCenter(targetTokenId) ?? casterPos;

    return {
      ...context,
      casterTokenId,
      targetTokenId,
      casterPos,
      targetPos
    };
  }

  /**
   * Produces a JSON-serializable subset of context for game.socket transmission.
   */
  _serializeContext(context = {}) {
    return {
      tag: context.tag ?? null,
      casterTokenId: context.casterTokenId ?? null,
      targetTokenId: context.targetTokenId ?? null,
      casterPos: context.casterPos ? { x: context.casterPos.x, y: context.casterPos.y } : null,
      targetPos: context.targetPos ? { x: context.targetPos.x, y: context.targetPos.y } : null,
      castLevel: context.castLevel ?? null,
      damage: context.damage ?? null,
      damageType: context.damageType ?? null,
      aoeRadiusPx: context.aoeRadiusPx ?? null,
      delayOffsetMs: Number.isFinite(Number(context.delayOffsetMs)) ? Number(context.delayOffsetMs) : 0,
      arcOffsetPx: Number.isFinite(Number(context.arcOffsetPx)) ? Number(context.arcOffsetPx) : 0,
      persistOnly: Boolean(context.persistOnly),
      forceText: Boolean(context.forceText),
      vars: context.vars && typeof context.vars === "object" ? context.vars : undefined
    };
  }

  /**
   * Syncs overlay canvas bounds and backing buffer resolution to #board and devicePixelRatio.
   */
  _syncCanvasBounds() {
    if (!this.canvas || typeof document === "undefined") return { width: 0, height: 0, dpr: 1 };

    const board = document.getElementById("board");
    const rect = board?.getBoundingClientRect?.() ?? {
      left: 0,
      top: 0,
      width: globalThis.innerWidth ?? 0,
      height: globalThis.innerHeight ?? 0
    };

    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.max(1, globalThis.devicePixelRatio || 1);

    const backingW = Math.round(width * dpr);
    const backingH = Math.round(height * dpr);

    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }

    const leftPx = `${Math.round(rect.left)}px`;
    const topPx = `${Math.round(rect.top)}px`;
    const widthPx = `${width}px`;
    const heightPx = `${height}px`;

    if (this.canvas.style.left !== leftPx) this.canvas.style.left = leftPx;
    if (this.canvas.style.top !== topPx) this.canvas.style.top = topPx;
    if (this.canvas.style.width !== widthPx) this.canvas.style.width = widthPx;
    if (this.canvas.style.height !== heightPx) this.canvas.style.height = heightPx;

    return { width, height, dpr };
  }

  /**
   * Main requestAnimationFrame loop synced to Foundry's PIXI worldTransform.
   */
  _renderFrame(now) {
    if (!this.attached) return;

    const dtMs = Math.min(100, Math.max(0, now - this.lastFrameTime));
    this.lastFrameTime = now;

    this.engine.step(dtMs);

    if (this.canvas && this.ctx) {
      const { width, height, dpr } = this._syncCanvasBounds();
      const ctx = this.ctx;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (this.engine.getActiveCount() > 0 || this.targetingRenderer) {
        const wt = globalThis.canvas?.stage?.worldTransform;
        ctx.save();
        if (wt && typeof wt.a === "number") {
          ctx.transform(wt.a, wt.b, wt.c, wt.d, wt.tx, wt.ty);
        }
        if (this.engine.getActiveCount() > 0) {
          try {
            this.engine.render(ctx, width, height);
          } catch (err) {
            console.error(`[${MODULE_ID}] Error during overlay render:`, err);
          }
        }
        if (this.targetingRenderer) {
          try {
            this.targetingRenderer(ctx, width, height);
          } catch (err) {
            console.error(`[${MODULE_ID}] Error during targeting overlay render:`, err);
          }
        }
        ctx.restore();
      }
    }

    this.rafId = requestAnimationFrame(this._tick);
  }
}
