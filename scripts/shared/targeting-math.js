// Pure-JS shared targeting, AoE geometry, dice formula, and friendly-fire math.
// Compatible with both Node.js and browsers (no DOM globals).

const CONE_HALF_ANGLE_RAD = Math.atan(0.5); // 53.13 deg full cone (~26.565 deg half-angle)

function parseFormulaTerms(formula) {
  const clean = String(formula || "").replace(/\s+/g, "");
  if (!clean) return [];

  const tokens = clean.match(/[+-]?(?:\d*d\d+|\d+)/gi);
  if (!tokens) return [];

  const terms = [];
  for (const token of tokens) {
    const sign = token.startsWith("-") ? -1 : 1;
    const body = token.replace(/^[+-]/, "");
    const diceMatch = body.match(/^(\d*)d(\d+)$/i);
    if (diceMatch) {
      const count = diceMatch[1] ? Math.max(0, parseInt(diceMatch[1], 10)) : 1;
      const faces = Math.max(1, parseInt(diceMatch[2], 10));
      if (count > 0) {
        terms.push({ kind: "dice", sign, count, faces });
      }
    } else if (/^\d+$/.test(body)) {
      const flat = parseInt(body, 10);
      if (flat !== 0) {
        terms.push({ kind: "flat", sign, flat });
      }
    }
  }
  return terms;
}

function formatDiceTerms(terms) {
  const diceOrder = [];
  const diceMap = new Map();
  let flatTotal = 0;

  for (const term of terms) {
    if (term.kind === "dice") {
      const key = `${term.sign < 0 ? "-" : "+"}d${term.faces}`;
      if (!diceMap.has(key)) {
        diceMap.set(key, { sign: term.sign, faces: term.faces, count: 0 });
        diceOrder.push(key);
      }
      diceMap.get(key).count += term.count;
    } else if (term.kind === "flat") {
      flatTotal += term.sign * term.flat;
    }
  }

  const parts = [];
  for (const key of diceOrder) {
    const entry = diceMap.get(key);
    if (entry.count <= 0) continue;
    const piece = `${entry.count}d${entry.faces}`;
    if (parts.length === 0) {
      parts.push(entry.sign < 0 ? `-${piece}` : piece);
    } else {
      parts.push(entry.sign < 0 ? `- ${piece}` : `+ ${piece}`);
    }
  }

  if (flatTotal !== 0) {
    const absFlat = Math.abs(flatTotal);
    if (parts.length === 0) {
      parts.push(flatTotal < 0 ? `-${absFlat}` : `${absFlat}`);
    } else {
      parts.push(flatTotal < 0 ? `- ${absFlat}` : `+ ${absFlat}`);
    }
  }

  return parts.join(" ") || "0";
}

export function computeUpcastFormula(diceConfig, baseLevel = 1, castLevel = baseLevel) {
  const cfg = diceConfig && typeof diceConfig === "object" ? diceConfig : {};
  const terms = parseFormulaTerms(cfg.formula);

  const base = Number.isFinite(Number(baseLevel)) ? Number(baseLevel) : 1;
  const cast = Number.isFinite(Number(castLevel)) ? Number(castLevel) : base;
  const step = Math.max(1, Math.round(Number(cfg.upcastStepLevels) || 1));
  const steps = Math.max(0, Math.floor((cast - base) / step));

  if (steps > 0 && cfg.upcastDice) {
    const extraTerms = parseFormulaTerms(cfg.upcastDice);
    for (let i = 0; i < steps; i += 1) {
      for (const t of extraTerms) {
        terms.push({ ...t });
      }
    }
  }

  const bonus = Math.round(Number(cfg.bonus) || 0);
  if (bonus !== 0) {
    terms.push({ kind: "flat", sign: bonus < 0 ? -1 : 1, flat: Math.abs(bonus) });
  }

  if (terms.length === 0) return "";
  return formatDiceTerms(terms);
}

export function rollDiceFormula(formula, rng = Math.random) {
  const rawFormula = String(formula || "").trim();
  const parsed = parseFormulaTerms(rawFormula);
  const rand = typeof rng === "function" ? rng : Math.random;

  let total = 0;
  const terms = [];
  const breakdownParts = [];

  for (const t of parsed) {
    if (t.kind === "dice") {
      const rolls = [];
      let sum = 0;
      for (let i = 0; i < t.count; i += 1) {
        const val = Math.floor(rand() * t.faces) + 1;
        const clamped = Math.min(t.faces, Math.max(1, val));
        rolls.push(clamped);
        sum += clamped;
      }
      const subtotal = t.sign * sum;
      total += subtotal;
      terms.push({ sign: t.sign, count: t.count, faces: t.faces, rolls, subtotal });
      const groupText = `${t.count}d${t.faces}[${rolls.join(", ")}]`;
      if (breakdownParts.length === 0) {
        breakdownParts.push(t.sign < 0 ? `-${groupText}` : groupText);
      } else {
        breakdownParts.push(t.sign < 0 ? `- ${groupText}` : `+ ${groupText}`);
      }
    } else {
      const signed = t.sign * t.flat;
      total += signed;
      terms.push({ sign: t.sign, flat: t.flat });
      if (breakdownParts.length === 0) {
        breakdownParts.push(`${signed}`);
      } else {
        breakdownParts.push(t.sign < 0 ? `- ${t.flat}` : `+ ${t.flat}`);
      }
    }
  }

  return {
    formula: rawFormula || "0",
    total,
    breakdown: breakdownParts.join(" ") || "0",
    terms
  };
}

function pointToSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export function isPointInAoe({
  point,
  origin,
  casterPos,
  shape = "sphere",
  sizePx = 100,
  widthPx = 25,
  tokenRadius = 0
} = {}) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) return false;

  const size = Math.max(0, Number(sizePx) || 0);
  const width = Math.max(0, Number(widthPx) || 0);
  const pad = Math.max(0, Number(tokenRadius) || 0);
  const normShape = String(shape || "sphere").toLowerCase();

  if (normShape === "sphere") {
    return Math.hypot(point.x - origin.x, point.y - origin.y) <= size + pad;
  }

  if (normShape === "cube") {
    const half = size * 0.5 + pad;
    return Math.abs(point.x - origin.x) <= half && Math.abs(point.y - origin.y) <= half;
  }

  const base =
    casterPos && Number.isFinite(casterPos.x) && Number.isFinite(casterPos.y)
      ? casterPos
      : origin;
  const dirX = origin.x - base.x;
  const dirY = origin.y - base.y;
  const dirLen = Math.hypot(dirX, dirY);
  const ux = dirLen > 1e-6 ? dirX / dirLen : 1;
  const uy = dirLen > 1e-6 ? dirY / dirLen : 0;

  if (normShape === "line") {
    const endX = base.x + ux * size;
    const endY = base.y + uy * size;
    const dist = pointToSegmentDistance(point.x, point.y, base.x, base.y, endX, endY);
    return dist <= width * 0.5 + pad;
  }

  if (normShape === "cone") {
    const vx = point.x - base.x;
    const vy = point.y - base.y;
    const dist = Math.hypot(vx, vy);
    if (dist > size + pad) return false;
    if (dist <= pad || dist <= 1e-6) return true;
    const dot = (vx * ux + vy * uy) / dist;
    const clampedDot = Math.min(1, Math.max(-1, dot));
    const angle = Math.acos(clampedDot);
    const angularPad = pad > 0 ? Math.asin(Math.min(1, pad / dist)) : 0;
    return angle <= CONE_HALF_ANGLE_RAD + angularPad;
  }

  return Math.hypot(point.x - origin.x, point.y - origin.y) <= size + pad;
}

export function findTokensInAoe({
  tokens = [],
  origin,
  casterPos,
  casterId = null,
  shape = "sphere",
  sizePx = 100,
  widthPx = 25,
  includeCaster = false
} = {}) {
  const inside = [];
  const enemies = [];
  const allies = [];

  if (!Array.isArray(tokens)) return { inside, enemies, allies };

  for (const token of tokens) {
    if (!token) continue;
    const tokenId = token.id ?? token.tokenId ?? null;
    if (!includeCaster && casterId !== null && tokenId === casterId) continue;

    const pt =
      token.center && Number.isFinite(token.center.x)
        ? token.center
        : Number.isFinite(token.x) && Number.isFinite(token.y)
          ? { x: token.x, y: token.y }
          : null;
    if (!pt) continue;

    const tokenRadius = Number.isFinite(token.radius) ? token.radius : 0;
    const hit = isPointInAoe({
      point: pt,
      origin,
      casterPos,
      shape,
      sizePx,
      widthPx,
      tokenRadius
    });
    if (!hit) continue;

    const isAlly =
      token.disposition === "friendly" ||
      token.disposition === 1 ||
      token.isAlly === true;

    inside.push(token);
    if (isAlly) {
      allies.push(token);
    } else {
      enemies.push(token);
    }
  }

  return { inside, enemies, allies };
}

export function computeFriendlyFireLimit(mode = "none", { castLevel = 1, chaMod = 1 } = {}) {
  const norm = String(mode || "none").toLowerCase();
  if (norm === "sculpt") {
    return 1 + Math.max(1, Math.round(Number(castLevel) || 1));
  }
  if (norm === "careful") {
    return Math.max(1, Math.round(Number(chaMod) || 1));
  }
  return 0;
}

export function computeTargetDamage({
  totalDamage = 0,
  saveOutcome = "pending",
  halfOnSave = true,
  protection = "none"
} = {}) {
  const total = Math.max(0, Number(totalDamage) || 0);
  const prot = String(protection || "none").toLowerCase();
  const outcome = String(saveOutcome || "pending").toLowerCase();

  if (prot === "sculpt") return 0;
  if (prot === "careful" || outcome === "saved" || outcome === "auto-saved") {
    return halfOnSave ? Math.floor(total / 2) : 0;
  }
  return total;
}

function collectActorItems(actor) {
  const items = actor?.items;
  if (!items) return [];
  if (Array.isArray(items)) return items;
  if (typeof items.values === "function") return Array.from(items.values());
  if (typeof items === "object") return Object.values(items);
  return [];
}

export function detectActorProtection(actor, spell) {
  const items = collectActorItems(actor);
  let hasSculpt = false;
  let hasCareful = false;

  for (const item of items) {
    const name = String(item?.name || "");
    if (/sculpt\s*spells?/i.test(name)) hasSculpt = true;
    if (/careful\s*spell/i.test(name)) hasCareful = true;
  }

  const rawChaMod = actor?.system?.abilities?.cha?.mod;
  const chaMod = Number.isFinite(Number(rawChaMod)) ? Number(rawChaMod) : 1;
  const school = String(spell?.school || "").toLowerCase();

  let defaultMode = "none";
  if (hasSculpt && school === "evocation") {
    defaultMode = "sculpt";
  } else if (hasCareful) {
    defaultMode = "careful";
  }

  return { hasSculpt, hasCareful, defaultMode, chaMod };
}

export function computeConcentrationDc(damage) {
  const dmg = Number(damage);
  if (!Number.isFinite(dmg) || dmg <= 0) return 10;
  return Math.max(10, Math.floor(dmg / 2));
}

export function pickRandomPhrase(phrasePool, { lastPhrase = "", rng = Math.random } = {}) {
  const raw = Array.isArray(phrasePool?.phrases) ? phrasePool.phrases : [];
  const cleaned = raw.map((p) => String(p ?? "").trim()).filter((p) => p.length > 0);
  if (cleaned.length === 0) return "";

  const unique = [];
  const seen = new Set();
  for (const item of cleaned) {
    if (!seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }

  const avoidRepeat = phrasePool?.avoidRepeat !== false;
  const last = String(lastPhrase ?? "").trim();
  const candidates =
    avoidRepeat && last && unique.length > 1
      ? unique.filter((p) => p !== last)
      : unique;

  const rand = typeof rng === "function" ? rng : Math.random;
  const idx = Math.min(candidates.length - 1, Math.max(0, Math.floor(rand() * candidates.length)));
  return candidates[idx];
}

export function rollAttackRoll({
  toHit = 0,
  targetAc = 10,
  disadvantage = false,
  advantage = false,
  rng = Math.random
} = {}) {
  const rand = typeof rng === "function" ? rng : Math.random;
  const bonus = Math.round(Number(toHit) || 0);
  const ac = Math.round(Number(targetAc) || 10);
  const signStr = bonus >= 0 ? ` +${bonus}` : ` ${bonus}`;
  const rollD20 = () => Math.min(20, Math.max(1, Math.floor(rand() * 20) + 1));

  const useDisadv = Boolean(disadvantage) && !advantage;
  const useAdv = Boolean(advantage) && !disadvantage;

  let nat = 1;
  let rolls = [];
  let detail = "";

  if (useDisadv) {
    const r1 = rollD20();
    const r2 = rollD20();
    nat = Math.min(r1, r2);
    rolls = [r1, r2];
    detail = `2d20kl1:[${r1},${r2}]=${nat}${signStr}`;
  } else if (useAdv) {
    const r1 = rollD20();
    const r2 = rollD20();
    nat = Math.max(r1, r2);
    rolls = [r1, r2];
    detail = `2d20kh1:[${r1},${r2}]=${nat}${signStr}`;
  } else {
    nat = rollD20();
    rolls = [nat];
    detail = `d20:${nat}${signStr} = ${nat + bonus} vs AC ${ac}`;
  }

  const total = nat + bonus;
  const crit = nat === 20;
  const fumble = nat === 1;
  const hit = crit || (!fumble && total >= ac);
  if (useDisadv || useAdv) {
    detail = `${detail} = ${total} vs AC ${ac}`;
  }

  return {
    nat,
    toHit: bonus,
    total,
    targetAc: ac,
    hit,
    crit,
    fumble,
    disadvantage: useDisadv,
    advantage: useAdv,
    rolls,
    detail
  };
}

export function doubleDiceFormulaForCrit(formula) {
  const terms = parseFormulaTerms(formula);
  if (terms.length === 0) return String(formula || "").trim() || "0";
  const doubled = terms.map((term) => {
    if (term.kind === "dice") {
      return { ...term, count: term.count * 2 };
    }
    return { ...term };
  });
  return formatDiceTerms(doubled);
}

const ARC_OFFSET_PATTERN = [0, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5];

export function expandHitAllocations(allocations = []) {
  const list = Array.isArray(allocations) ? allocations : [];
  const expanded = [];
  let globalHitIndex = 0;

  for (const alloc of list) {
    if (!alloc || typeof alloc !== "object") continue;
    const count = Math.max(0, Math.round(Number(alloc.count) || 0));
    if (count === 0) continue;
    const tokenId = alloc.tokenId ?? alloc.token?.id ?? "";
    const token = alloc.token ?? null;

    for (let hitIndex = 0; hitIndex < count; hitIndex += 1) {
      const arcOffset =
        hitIndex < ARC_OFFSET_PATTERN.length
          ? ARC_OFFSET_PATTERN[hitIndex]
          : (hitIndex % 2 === 1 ? 1 : -1) * Math.ceil((hitIndex + 1) / 2) * 0.5;
      expanded.push({
        tokenId,
        token,
        hitIndex,
        totalHitsForTarget: count,
        globalHitIndex,
        arcOffset
      });
      globalHitIndex += 1;
    }
  }

  return expanded;
}

export function rollMultiHitDamage({
  allocations = [],
  formula = "1d4+1",
  rollMode = "perHit",
  rng = Math.random
} = {}) {
  const list = Array.isArray(allocations) ? allocations : [];
  const mode = rollMode === "singleShared" ? "singleShared" : "perHit";
  const sharedRoll = mode === "singleShared" ? rollDiceFormula(formula, rng) : null;
  const perTarget = [];
  let totalDamage = 0;

  for (const alloc of list) {
    if (!alloc || typeof alloc !== "object") continue;
    const count = Math.max(0, Math.round(Number(alloc.count) || 0));
    if (count === 0) continue;
    const tokenId = alloc.tokenId ?? alloc.token?.id ?? "";
    const hits = [];
    let subtotal = 0;

    for (let i = 0; i < count; i += 1) {
      const r = mode === "singleShared"
        ? { total: sharedRoll.total, breakdown: sharedRoll.breakdown, formula: sharedRoll.formula }
        : (() => {
            const single = rollDiceFormula(formula, rng);
            return { total: single.total, breakdown: single.breakdown, formula: single.formula };
          })();
      hits.push(r);
      subtotal += r.total;
    }

    totalDamage += subtotal;
    perTarget.push({ tokenId, count, hits, subtotal });
  }

  return { totalDamage, sharedRoll, perTarget };
}
