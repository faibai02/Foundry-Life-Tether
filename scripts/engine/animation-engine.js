import { computeEnvelopeAlpha, midpoint, parseColor } from "./math-noise.js";
import { TextureCache } from "./texture-cache.js";
import { PCG_RENDERERS } from "./pcg-renderers.js";
import { renderTextLayer } from "./text-animator.js";

const DEFAULT_START = { x: 200, y: 260 };
const DEFAULT_END = { x: 520, y: 260 };

function clonePoint(pt, fallback) {
  if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
    return { x: pt.x, y: pt.y };
  }
  return { x: fallback.x, y: fallback.y };
}

export class SpellAnimationEngine {
  constructor(options = {}) {
    const opts = options && typeof options === "object" ? options : {};
    this._assetBasePath = opts.assetBasePath || "modules/life-tether-spell/assets/textures/";
    this._tokenResolver = typeof opts.tokenResolver === "function" ? opts.tokenResolver : null;
    this._textureCache = new TextureCache(this._assetBasePath);
    this._enableText = Boolean(opts.enableText);
    this.tagColorOverrides = new Map();
    this._instances = [];
    this._clockMs = 0;
    this._seq = 0;
  }

  setTokenResolver(fn) {
    this._tokenResolver = typeof fn === "function" ? fn : null;
  }

  setAssetBasePath(path) {
    this._assetBasePath = path || "";
    this._textureCache.setAssetBasePath(this._assetBasePath);
  }

  setTextEnabled(enabled) {
    this._enableText = Boolean(enabled);
  }

  isTextEnabled() {
    return this._enableText;
  }

  _normalizeColorOverride(input) {
    if (!input) return null;
    if (typeof input === "string") {
      const c = input.trim();
      if (!c) return null;
      const p = parseColor(c);
      const sec = `rgb(${Math.round(p.r * 0.48)}, ${Math.round(p.g * 0.48)}, ${Math.round(p.b * 0.48)})`;
      return { color: c, secondaryColor: sec };
    }
    if (typeof input === "object") {
      const c = typeof input.color === "string" && input.color.trim() ? input.color.trim() : "";
      if (!c) return null;
      let sec =
        typeof input.secondaryColor === "string" && input.secondaryColor.trim()
          ? input.secondaryColor.trim()
          : "";
      if (!sec) {
        const p = parseColor(c);
        sec = `rgb(${Math.round(p.r * 0.48)}, ${Math.round(p.g * 0.48)}, ${Math.round(p.b * 0.48)})`;
      }
      return { color: c, secondaryColor: sec };
    }
    return null;
  }

  setTagColorOverride(tag, colorOverride) {
    if (!tag) return false;
    const key = String(tag);
    const norm = this._normalizeColorOverride(colorOverride);
    if (!norm) {
      this.tagColorOverrides.delete(key);
      return false;
    }
    this.tagColorOverrides.set(key, norm);
    return true;
  }

  clearTagColorOverride(tag) {
    if (!tag) return false;
    return this.tagColorOverrides.delete(String(tag));
  }

  getTagColorOverride(tag) {
    if (!tag) return null;
    const entry = this.tagColorOverrides.get(String(tag));
    return entry ? { color: entry.color, secondaryColor: entry.secondaryColor } : null;
  }

  _resolveEndpoint(tokenId, staticPoint, fallback) {
    if (tokenId && this._tokenResolver) {
      try {
        const resolved = this._tokenResolver(tokenId);
        if (resolved && Number.isFinite(resolved.x) && Number.isFinite(resolved.y)) {
          return { x: resolved.x, y: resolved.y };
        }
      } catch (_err) {
        // Ignore resolver exceptions so rendering stays resilient
      }
    }
    return clonePoint(staticPoint, fallback);
  }

  playEvent(spell, eventName = "onCast", context = {}) {
    if (!spell || typeof spell !== "object" || !spell.events) return 0;
    const eventData = spell.events[eventName];
    if (!eventData || typeof eventData !== "object") return 0;

    const ctx = context && typeof context === "object" ? context : {};
    const tag = ctx.tag ? String(ctx.tag) : `${spell.id || "spell"}:${eventName}`;

    if (ctx.replaceTag) {
      this.stopByTag(tag);
    }

    const startPt = clonePoint(ctx.casterPos, DEFAULT_START);
    const endPt = clonePoint(ctx.targetPos, DEFAULT_END);
    const aoeRadiusPx = Number.isFinite(Number(ctx.aoeRadiusPx)) && Number(ctx.aoeRadiusPx) > 0
      ? Number(ctx.aoeRadiusPx)
      : null;
    const delayOffsetMs = Number.isFinite(Number(ctx.delayOffsetMs)) ? Math.max(0, Number(ctx.delayOffsetMs)) : 0;
    const arcOffsetPx = Number.isFinite(Number(ctx.arcOffsetPx)) ? Number(ctx.arcOffsetPx) : 0;
    const forceText = Boolean(ctx.forceText);

    const vars = {
      caster: ctx.casterName || "Caster",
      target: ctx.targetName || "Target",
      targets: ctx.targetsLabel || ctx.targetName || "Target",
      spell: spell.name || spell.id || "Spell",
      level: ctx.castLevel ?? spell.level ?? 1,
      maxTargets: ctx.maxTargets ?? 1,
      damage: ctx.damage ?? spell.mechanics?.defaultDamage ?? 0,
      incomingDamage: ctx.incomingDamage ?? 0,
      damageType: ctx.damageType || spell.mechanics?.damageType || "",
      duration: spell.mechanics?.durationRounds
        ? `${spell.mechanics.durationRounds} rounds`
        : spell.mechanics?.durationSeconds
          ? `${spell.mechanics.durationSeconds}s`
          : "instant",
      distance: ctx.distance ?? "",
      ...(ctx.vars && typeof ctx.vars === "object" ? ctx.vars : {})
    };

    const visuals = Array.isArray(eventData.visuals) ? eventData.visuals : [];
    const texts = Array.isArray(eventData.texts) ? eventData.texts : [];
    let added = 0;

    for (const layer of visuals) {
      if (!layer || layer.enabled === false) continue;
      let effectiveLayer = layer;
      const updates = {};
      let mutated = false;
      if (aoeRadiusPx !== null && layer.type === "burst" && Number.isFinite(layer.radius) && layer.radius > 0) {
        updates.radius = aoeRadiusPx;
        mutated = true;
      }
      if (delayOffsetMs > 0) {
        updates.delay = Math.max(0, Number(layer.delay) || 0) + delayOffsetMs;
        mutated = true;
      }
      if (arcOffsetPx !== 0 && layer.type === "projectile") {
        updates.arcHeight = (Number(layer.arcHeight) || 0) + arcOffsetPx;
        mutated = true;
      }
      if (mutated) {
        effectiveLayer = { ...layer, ...updates };
      }
      this._seq += 1;
      this._instances.push({
        kind: "visual",
        uid: this._seq,
        tag,
        spellId: spell.id || "",
        eventName,
        layer: effectiveLayer,
        casterId: ctx.casterId || null,
        targetId: ctx.targetId || null,
        casterPos: startPt,
        targetPos: endPt,
        vars,
        elapsedMs: 0,
        zIndex: Number.isFinite(layer.zIndex) ? layer.zIndex : 10
      });
      added += 1;
    }

    for (const layer of texts) {
      if (!layer) continue;
      if (!forceText && layer.enabled === false) continue;
      this._seq += 1;
      this._instances.push({
        kind: "text",
        uid: this._seq,
        tag,
        spellId: spell.id || "",
        eventName,
        layer,
        forceText,
        casterId: ctx.casterId || null,
        targetId: ctx.targetId || null,
        casterPos: startPt,
        targetPos: endPt,
        vars,
        elapsedMs: 0,
        zIndex: 1000
      });
      added += 1;
    }

    this._instances.sort((a, b) => a.zIndex - b.zIndex || a.uid - b.uid);
    return added;
  }

  stopByTag(tag) {
    if (!tag) return 0;
    const key = String(tag);
    this.tagColorOverrides.delete(key);
    const before = this._instances.length;
    this._instances = this._instances.filter((inst) => inst.tag !== key);
    return before - this._instances.length;
  }

  clearAll() {
    this._instances = [];
    this.tagColorOverrides.clear();
  }

  step(dtMs) {
    const dt = Number.isFinite(dtMs) ? Math.max(0, Math.min(250, dtMs)) : 0;
    this._clockMs += dt;

    const survivors = [];
    for (const inst of this._instances) {
      inst.elapsedMs += dt;
      const delay = Math.max(0, inst.layer.delay || 0);
      const duration = Math.max(50, inst.layer.duration || 1000);
      const persist = inst.kind === "visual" && Boolean(inst.layer.persist);
      if (persist || inst.elapsedMs <= delay + duration) {
        survivors.push(inst);
      }
    }
    this._instances = survivors;
  }

  seek(timeMs) {
    const targetMs = Math.max(0, Number.isFinite(timeMs) ? timeMs : 0);
    this._clockMs = targetMs;
    for (const inst of this._instances) {
      inst.elapsedMs = targetMs;
    }
  }

  getActiveCount() {
    return this._instances.length;
  }

  getTimelineDuration(spell, eventName = "onCast") {
    if (!spell || typeof spell !== "object" || !spell.events) return 1500;
    const ev = spell.events[eventName];
    if (!ev || typeof ev !== "object") return 1500;

    let maxMs = 0;
    const visuals = Array.isArray(ev.visuals) ? ev.visuals : [];
    const texts = Array.isArray(ev.texts) ? ev.texts : [];

    for (const v of visuals) {
      if (!v || v.enabled === false) continue;
      const end = Math.max(0, v.delay || 0) + Math.max(50, v.duration || 1000);
      if (end > maxMs) maxMs = end;
    }
    for (const t of texts) {
      if (!t || t.enabled === false) continue;
      const end = Math.max(0, t.delay || 0) + Math.max(100, t.duration || 1000);
      if (end > maxMs) maxMs = end;
    }
    return Math.max(600, maxMs || 1500);
  }

  _resolveGeometry(inst) {
    const caster = this._resolveEndpoint(inst.casterId, inst.casterPos, DEFAULT_START);
    const target = this._resolveEndpoint(inst.targetId, inst.targetPos, DEFAULT_END);
    const mid = midpoint(caster, target);
    const anchor = inst.layer.anchor || "caster";

    const origin = anchor === "target" ? target : anchor === "midpoint" ? mid : caster;
    const start = inst.layer.to === "caster" ? target : caster;
    const end = inst.layer.to === "caster" ? caster : target;

    return { caster, target, midpoint: mid, origin, start, end };
  }

  render(ctx, width = 800, height = 600) {
    if (!ctx || typeof ctx.save !== "function") return;

    for (const inst of this._instances) {
      const layer = inst.layer;
      const delay = Math.max(0, layer.delay || 0);
      const localMs = inst.elapsedMs - delay;
      if (localMs < 0) continue;

      const duration = Math.max(50, layer.duration || 1000);
      const geom = this._resolveGeometry(inst);

      if (inst.kind === "visual") {
        const persist = Boolean(layer.persist);
        if (!persist && localMs > duration) continue;

        const envAlpha = computeEnvelopeAlpha(localMs, duration, layer.fadeIn || 0, layer.fadeOut || 0, persist);
        const alpha = envAlpha * (layer.opacity ?? 1);
        if (alpha <= 0.005) continue;

        const renderer = PCG_RENDERERS[layer.type];
        if (!renderer) continue;

        const state = {
          localMs,
          timeSec: localMs / 1000,
          progress: persist ? (localMs % duration) / duration : Math.min(1, localMs / duration),
          alpha
        };

        ctx.save();
        const blend = layer.blendMode;
        if (blend === "lighter" || blend === "screen" || blend === "source-over") {
          ctx.globalCompositeOperation = blend;
        }
        const override = inst.tag ? this.tagColorOverrides.get(inst.tag) : null;
        const renderLayer = override
          ? {
              ...layer,
              color: override.color,
              secondaryColor: override.secondaryColor,
              tint: layer.type === "texture" ? override.color : layer.tint
            }
          : layer;
        renderer(ctx, renderLayer, geom, state, this._textureCache);
        ctx.restore();
      } else if (inst.kind === "text") {
        if (!this._enableText && !inst.forceText && layer.alwaysShow !== true) continue;
        if (localMs > duration) continue;
        let anchorPoint = geom.origin;
        if (layer.anchor === "canvasTop") {
          anchorPoint = { x: width * 0.5, y: 68 };
        } else if (layer.anchor === "midpoint") {
          anchorPoint = geom.midpoint;
        } else if (layer.anchor === "target") {
          anchorPoint = geom.target;
        } else {
          anchorPoint = geom.caster;
        }
        renderTextLayer(ctx, layer, anchorPoint, localMs, inst.vars, geom);
      }
    }
  }
}
