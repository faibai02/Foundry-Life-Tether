export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function invLerp(a, b, v) {
  if (a === b) return 0;
  return clamp((v - a) / (b - a), 0, 1);
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t) {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t) {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutBack(t, overshoot = 1.70158) {
  const c = clamp(t, 0, 1);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + overshoot * Math.pow(c - 1, 2);
}

export function hashInt(n) {
  let x = n | 0;
  x = ((x >> 16) ^ x) * 0x45d9f3b;
  x = ((x >> 16) ^ x) * 0x45d9f3b;
  x = (x >> 16) ^ x;
  return (x >>> 0) / 4294967296;
}

export function createRng(seed = 1) {
  let s = (Math.round(seed) | 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function noise1D(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hashInt(i * 374761393 + seed * 668265263);
  const b = hashInt((i + 1) * 374761393 + seed * 668265263);
  return lerp(a, b, u) * 2 - 1;
}

export function fbm1D(x, seed = 0, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += noise1D(x * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return norm > 0 ? sum / norm : 0;
}

export function noise2D(x, y, seed = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const s = seed * 1013904223;
  const n00 = hashInt(ix * 374761393 + iy * 668265263 + s);
  const n10 = hashInt((ix + 1) * 374761393 + iy * 668265263 + s);
  const n01 = hashInt(ix * 374761393 + (iy + 1) * 668265263 + s);
  const n11 = hashInt((ix + 1) * 374761393 + (iy + 1) * 668265263 + s);

  const nx0 = lerp(n00, n10, ux);
  const nx1 = lerp(n01, n11, ux);
  return lerp(nx0, nx1, uy) * 2 - 1;
}

export function parseColor(input, fallback = { r: 57, g: 255, b: 136, a: 1 }) {
  if (typeof input !== "string") return { ...fallback };
  const s = input.trim();
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1
      };
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
      };
    }
  }
  const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbMatch) {
    return {
      r: clamp(Number(rgbMatch[1]), 0, 255),
      g: clamp(Number(rgbMatch[2]), 0, 255),
      b: clamp(Number(rgbMatch[3]), 0, 255),
      a: rgbMatch[4] !== undefined ? clamp(Number(rgbMatch[4]), 0, 1) : 1
    };
  }
  return { ...fallback };
}

export function rgba(color, alpha = 1) {
  const c = typeof color === "string" ? parseColor(color) : color || { r: 255, g: 255, b: 255, a: 1 };
  const a = clamp(alpha * (c.a ?? 1), 0, 1);
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a.toFixed(3)})`;
}

export function mixColor(colorA, colorB, t) {
  const a = typeof colorA === "string" ? parseColor(colorA) : colorA;
  const b = typeof colorB === "string" ? parseColor(colorB) : colorB;
  const f = clamp(t, 0, 1);
  return {
    r: lerp(a.r, b.r, f),
    g: lerp(a.g, b.g, f),
    b: lerp(a.b, b.b, f),
    a: lerp(a.a ?? 1, b.a ?? 1, f)
  };
}

export function computeEnvelopeAlpha(localMs, duration, fadeIn, fadeOut, persist = false) {
  if (localMs < 0) return 0;
  if (!persist && localMs > duration) return 0;
  let alpha = 1;
  if (fadeIn > 0 && localMs < fadeIn) {
    alpha *= smoothstep(0, fadeIn, localMs);
  }
  if (!persist && fadeOut > 0 && localMs > duration - fadeOut) {
    alpha *= 1 - smoothstep(duration - fadeOut, duration, localMs);
  }
  return clamp(alpha, 0, 1);
}

export function pointDistance(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

export function midpoint(a, b) {
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}
