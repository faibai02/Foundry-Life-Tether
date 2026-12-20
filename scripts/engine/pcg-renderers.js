import {
  clamp,
  lerp,
  easeOutCubic,
  easeInOutCubic,
  fbm1D,
  hashInt,
  rgba,
  mixColor,
  pointDistance
} from "./math-noise.js";

function drawGlowDot(ctx, x, y, radius, color, secondaryColor, alpha = 1) {
  if (radius <= 0.5 || alpha <= 0.01) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, rgba("#ffffff", alpha * 0.95));
  g.addColorStop(0.24, rgba(color, alpha * 0.88));
  g.addColorStop(0.6, rgba(secondaryColor || color, alpha * 0.34));
  g.addColorStop(1, rgba(secondaryColor || color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawStarFlare(ctx, x, y, radius, color, alpha, rotation = 0) {
  if (radius <= 1 || alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.fillStyle = rgba(color, alpha);
  const inner = radius * 0.16;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? radius : inner;
    const a = (i * Math.PI) / 4;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRuneGlyph(ctx, index, size) {
  const s = size;
  const variant = Math.abs(index) % 8;
  ctx.beginPath();
  switch (variant) {
    case 0:
      ctx.moveTo(0, -s);
      ctx.lineTo(0, s);
      ctx.moveTo(-s * 0.55, -s * 0.35);
      ctx.lineTo(s * 0.55, -s * 0.75);
      break;
    case 1:
      ctx.moveTo(-s * 0.5, -s);
      ctx.lineTo(s * 0.5, 0);
      ctx.lineTo(-s * 0.5, s);
      ctx.moveTo(-s * 0.5, -s);
      ctx.lineTo(-s * 0.5, s);
      break;
    case 2:
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.55, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.55, 0);
      ctx.closePath();
      break;
    case 3:
      ctx.moveTo(-s * 0.5, -s);
      ctx.lineTo(0, 0);
      ctx.lineTo(s * 0.5, -s);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, s);
      break;
    case 4:
      ctx.moveTo(-s * 0.5, -s * 0.7);
      ctx.lineTo(s * 0.5, s * 0.7);
      ctx.moveTo(s * 0.5, -s * 0.7);
      ctx.lineTo(-s * 0.5, s * 0.7);
      ctx.moveTo(0, -s);
      ctx.lineTo(0, s);
      break;
    case 5:
      ctx.moveTo(-s * 0.45, -s);
      ctx.lineTo(s * 0.45, -s);
      ctx.lineTo(-s * 0.45, s);
      ctx.lineTo(s * 0.45, s);
      break;
    case 6:
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.55, s * 0.45);
      ctx.lineTo(-s * 0.55, s * 0.45);
      ctx.closePath();
      ctx.moveTo(0, s * 0.45);
      ctx.lineTo(0, s);
      break;
    default:
      ctx.moveTo(-s * 0.5, -s);
      ctx.lineTo(-s * 0.5, s);
      ctx.moveTo(-s * 0.5, -s * 0.15);
      ctx.lineTo(s * 0.5, -s * 0.65);
      ctx.moveTo(-s * 0.5, s * 0.35);
      ctx.lineTo(s * 0.5, s * 0.75);
      break;
  }
  ctx.stroke();
}

export function renderBeam(ctx, layer, geom, state) {
  const { start, end } = geom;
  const dist = pointDistance(start, end);
  if (dist < 2) return;

  const t = state.timeSec * layer.speed;
  const alpha = state.alpha;
  const scale = layer.scale;
  const pulse = 1 + Math.sin(t * layer.pulseSpeed * Math.PI * 0.5) * layer.pulseAmount;
  const width = layer.width * scale * pulse;
  const strands = Math.max(1, layer.strands);
  const turbulence = layer.turbulence;
  const glow = layer.glow * scale;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const nx = -dy / dist;
  const ny = dx / dist;
  const segments = Math.max(16, Math.min(56, Math.round(dist / 10)));
  const isElectric = turbulence >= 0.9;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Soft wide halo along spine
  ctx.shadowBlur = 0;
  ctx.strokeStyle = rgba(layer.secondaryColor, alpha * 0.28);
  ctx.lineWidth = width * 2.8 + glow * 0.4;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  // Energy strands
  for (let s = 0; s < strands; s += 1) {
    const strandFrac = strands === 1 ? 0 : s / (strands - 1) - 0.5;
    const isCore = s === Math.floor(strands / 2);
    const amp = (isCore ? 10 : 22) * turbulence * scale * (0.65 + Math.abs(strandFrac) * 0.9);
    const freq = isElectric ? 7.5 : 3.2;
    const phaseSpeed = isElectric ? 9.5 : 2.6;
    const strandColor = isCore ? mixColor(layer.color, "#ffffff", 0.52) : s % 2 === 0 ? layer.color : layer.secondaryColor;

    const pts = [];
    for (let i = 0; i <= segments; i += 1) {
      const u = i / segments;
      const env = Math.sin(u * Math.PI);
      const wave =
        Math.sin(u * (3 + s) * Math.PI + t * phaseSpeed + s * 1.9) * (isElectric ? 0.25 : 0.42);
      const n = isElectric
        ? (hashInt(i * 31 + s * 97 + Math.floor(t * 22) * 17) * 2 - 1) * 0.95 +
          fbm1D(u * freq - t * 4.5, layer.seed + s * 41, 2) * 0.65
        : fbm1D(u * freq - t * 2.2, layer.seed + s * 53, 3);
      const offset = (n + wave) * amp * env;
      pts.push({
        x: start.x + dx * u + nx * offset,
        y: start.y + dy * u + ny * offset
      });
    }

    // Outer colored glow pass
    ctx.strokeStyle = rgba(strandColor, alpha * (isCore ? 0.72 : 0.55));
    ctx.lineWidth = Math.max(1.2, width * (isCore ? 1.15 : 0.52));
    ctx.shadowColor = rgba(layer.color, alpha * 0.9);
    ctx.shadowBlur = glow * (isCore ? 1.15 : 0.75);
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    // Hot white filament core
    ctx.shadowBlur = glow * 0.25;
    ctx.strokeStyle = rgba("#ffffff", alpha * (isCore ? 0.9 : 0.58));
    ctx.lineWidth = Math.max(0.8, width * (isCore ? 0.34 : 0.16));
    ctx.stroke();

    // Branching lightning forks on high turbulence
    if (isElectric && s === 0) {
      const tick = Math.floor(t * 16);
      const branches = Math.min(5, Math.max(2, Math.round(turbulence * 2.5)));
      ctx.strokeStyle = rgba(layer.color, alpha * 0.62);
      ctx.lineWidth = Math.max(1, width * 0.22);
      for (let b = 0; b < branches; b += 1) {
        const pick = Math.floor(lerp(0.15, 0.85, hashInt(tick * 13 + b * 43 + layer.seed)) * segments);
        const origin = pts[clamp(pick, 1, pts.length - 2)];
        const side = hashInt(tick * 29 + b * 19 + layer.seed) > 0.5 ? 1 : -1;
        let bx = origin.x;
        let by = origin.y;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        for (let k = 1; k <= 3; k += 1) {
          const jitter = (hashInt(tick * 71 + b * 11 + k * 7) * 2 - 1) * 14 * scale;
          bx += (dx / dist) * 14 * scale + nx * (side * 16 * scale + jitter);
          by += (dy / dist) * 14 * scale + ny * (side * 16 * scale + jitter);
          ctx.lineTo(bx, by);
        }
        ctx.stroke();
      }
    }
  }

  // Flowing energy motes along the beam
  ctx.shadowBlur = 0;
  const count = layer.particles;
  for (let i = 0; i < count; i += 1) {
    const h = hashInt(layer.seed + i * 73);
    const h2 = hashInt(layer.seed + i * 199 + 11);
    const spd = lerp(0.45, 1.15, h2);
    const u = (h + t * spd * 0.55) % 1;
    const env = Math.sin(u * Math.PI);
    const spread = (h2 * 2 - 1) * width * 1.9 * env;
    const swirl = Math.sin(u * 10 + t * 5 + i) * 7 * turbulence * scale * env;
    const px = start.x + dx * u + nx * (spread + swirl);
    const py = start.y + dy * u + ny * (spread + swirl);
    const pr = lerp(2.2, 6.2, hashInt(layer.seed + i * 31)) * scale * (0.65 + 0.55 * env);
    drawGlowDot(
      ctx,
      px,
      py,
      pr * 2.1,
      mixColor(layer.color, "#ffffff", 0.45),
      layer.secondaryColor,
      alpha * env * 0.9
    );
  }

  // Endpoint flares
  const flareBase = Math.max(18, width * 3.6) * (0.9 + 0.14 * pulse);
  drawGlowDot(ctx, start.x, start.y, flareBase * 1.05, layer.color, layer.secondaryColor, alpha * 0.92);
  drawGlowDot(ctx, end.x, end.y, flareBase * 1.25, layer.color, layer.secondaryColor, alpha * 0.98);
  drawStarFlare(ctx, start.x, start.y, flareBase * 0.62, "#ffffff", alpha * 0.68, t * 0.8);
  drawStarFlare(ctx, end.x, end.y, flareBase * 0.78, "#ffffff", alpha * 0.82, -t * 1.1);

  ctx.restore();
}

export function renderProjectile(ctx, layer, geom, state) {
  const { start, end } = geom;
  const dist = pointDistance(start, end);
  if (dist < 1) return;

  const progress = clamp(state.progress, 0, 1);
  const eased = easeInOutCubic(progress);
  const alpha = state.alpha;
  const scale = layer.scale;
  const radius = layer.radius * scale;
  const trailLen = clamp(layer.trailLength, 0.08, 0.95);
  const arcH = layer.arcHeight * scale;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const nx = -dy / dist;
  const ny = dx / dist;

  const samplePos = (u) => ({
    x: start.x + dx * u + nx * (-Math.sin(u * Math.PI) * arcH),
    y: start.y + dy * u + ny * (-Math.sin(u * Math.PI) * arcH)
  });

  const head = samplePos(eased);

  ctx.save();
  ctx.lineCap = "round";

  // Glowing tapered ribbon trail
  const trailSteps = 22;
  const tailStart = Math.max(0, eased - trailLen);
  for (let i = 0; i < trailSteps; i += 1) {
    const f0 = i / trailSteps;
    const f1 = (i + 1) / trailSteps;
    const p0 = samplePos(lerp(tailStart, eased, f0));
    const p1 = samplePos(lerp(tailStart, eased, f1));
    const segColor = mixColor(layer.secondaryColor, layer.color, f1);
    const segAlpha = alpha * Math.pow(f1, 1.55) * 0.82;
    ctx.strokeStyle = rgba(segColor, segAlpha);
    ctx.lineWidth = Math.max(1.5, radius * (0.2 + 1.15 * f1));
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();

    ctx.strokeStyle = rgba("#fff6dc", segAlpha * 0.65);
    ctx.lineWidth = Math.max(0.8, radius * 0.48 * f1);
    ctx.stroke();
  }

  // Trailing sparks / embers
  for (let i = 0; i < layer.particles; i += 1) {
    const h = hashInt(layer.seed + i * 59);
    const h2 = hashInt(layer.seed + i * 131 + 3);
    const u = eased - h * trailLen * 1.18;
    if (u < 0 || u > eased) continue;
    const age = (eased - u) / trailLen;
    const bp = samplePos(u);
    const drift = (h2 * 2 - 1) * radius * 1.9 * age;
    const swirl = Math.sin(state.timeSec * 8 + i * 2.1) * 6 * scale * age;
    const px = bp.x + nx * (drift + swirl);
    const py = bp.y + ny * (drift + swirl) - age * 10 * scale;
    const pr = lerp(1.5, 5.5, hashInt(layer.seed + i * 17)) * scale * (1 - age * 0.65);
    drawGlowDot(
      ctx,
      px,
      py,
      pr * 2.2,
      mixColor(layer.color, layer.secondaryColor, h2),
      layer.color,
      alpha * (1 - age) * 0.92
    );
  }

  // Projectile head flare & core
  ctx.shadowColor = rgba(layer.color, alpha);
  ctx.shadowBlur = layer.glow * scale;
  drawGlowDot(ctx, head.x, head.y, radius * 2.7, layer.secondaryColor, layer.color, alpha);
  ctx.shadowBlur = 0;
  drawStarFlare(ctx, head.x, head.y, radius * 1.55, "#fff8e0", alpha * 0.85, state.timeSec * 4.5);

  ctx.fillStyle = rgba("#ffffff", alpha);
  ctx.beginPath();
  ctx.arc(head.x, head.y, Math.max(2, radius * 0.45), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function renderBurst(ctx, layer, geom, state) {
  const origin = geom.origin;
  const p = clamp(state.progress, 0, 1);
  const eased = easeOutCubic(p);
  const alpha = state.alpha;
  const scale = layer.scale;
  const maxR = layer.radius * scale;
  const rings = Math.max(1, layer.rings);

  ctx.save();

  // Central flash sphere
  const flashAlpha = alpha * Math.pow(1 - p, 1.35);
  drawGlowDot(
    ctx,
    origin.x,
    origin.y,
    maxR * (0.42 + 0.72 * eased),
    layer.secondaryColor,
    layer.color,
    flashAlpha * 0.95
  );

  // Expanding shockwave rings
  for (let r = 0; r < rings; r += 1) {
    const stagger = r * 0.14;
    const rp = clamp((p - stagger) / (1 - stagger * 0.65), 0, 1);
    if (rp <= 0) continue;
    const re = easeOutCubic(rp);
    const radius = Math.max(2, maxR * (0.12 + 0.95 * re));
    const ra = alpha * (1 - rp) * (r === 0 ? 0.95 : 0.7);
    ctx.strokeStyle = rgba(r % 2 === 0 ? layer.secondaryColor : layer.color, ra);
    ctx.lineWidth = Math.max(1.2, (11 - r * 2) * scale * (1 - rp * 0.68));
    ctx.shadowColor = rgba(layer.color, ra);
    ctx.shadowBlur = layer.glow * 0.75 * scale;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.shadowBlur = 0;

  // Radial billowing embers / particles
  for (let i = 0; i < layer.particles; i += 1) {
    const h1 = hashInt(layer.seed + i * 37);
    const h2 = hashInt(layer.seed + i * 83 + 5);
    const h3 = hashInt(layer.seed + i * 149 + 9);
    const angle = h1 * Math.PI * 2 + (h2 - 0.5) * 0.35;
    const speedFactor = lerp(0.35, 1.18, h2);
    const dist = maxR * speedFactor * easeOutCubic(p);
    const px = origin.x + Math.cos(angle) * dist;
    const py = origin.y + Math.sin(angle) * dist;
    const pr = lerp(3.5, 13, h3) * scale * (1 - p * 0.55);
    const pc = mixColor(layer.secondaryColor, layer.color, clamp(p * 1.1 + h2 * 0.25, 0, 1));
    drawGlowDot(ctx, px, py, pr, pc, layer.color, alpha * (1 - p * 0.82) * 0.85);
  }

  // Fast directional spark streaks
  ctx.lineCap = "round";
  for (let i = 0; i < layer.sparks; i += 1) {
    const h1 = hashInt(layer.seed + 500 + i * 61);
    const h2 = hashInt(layer.seed + 500 + i * 107 + 7);
    const angle = h1 * Math.PI * 2;
    const dist = maxR * lerp(0.55, 1.38, h2) * easeOutCubic(p);
    const tail = lerp(12, 34, h2) * scale * (1 - p * 0.6);
    const x1 = origin.x + Math.cos(angle) * dist;
    const y1 = origin.y + Math.sin(angle) * dist;
    const x0 = origin.x + Math.cos(angle) * Math.max(0, dist - tail);
    const y0 = origin.y + Math.sin(angle) * Math.max(0, dist - tail);
    ctx.strokeStyle = rgba(mixColor("#ffffff", layer.secondaryColor, h2), alpha * (1 - p) * 0.95);
    ctx.lineWidth = Math.max(1, 2.6 * scale * (1 - p * 0.5));
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  ctx.restore();
}

export function renderAura(ctx, layer, geom, state) {
  const origin = geom.origin;
  const t = state.timeSec * layer.speed;
  const alpha = state.alpha;
  const scale = layer.scale;
  const pulse = 1 + Math.sin(t * 2.6) * layer.pulseAmount;
  const baseR = layer.radius * scale * pulse;
  const rings = Math.max(1, layer.rings);
  const runeCount = Math.max(0, layer.runes);

  ctx.save();
  ctx.translate(origin.x, origin.y);

  // Inner soft radial wash
  const wash = ctx.createRadialGradient(0, 0, baseR * 0.1, 0, 0, baseR * 1.28);
  wash.addColorStop(0, rgba(layer.color, alpha * 0.18));
  wash.addColorStop(0.65, rgba(layer.secondaryColor, alpha * 0.12));
  wash.addColorStop(1, rgba(layer.secondaryColor, 0));
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(0, 0, baseR * 1.28, 0, Math.PI * 2);
  ctx.fill();

  // Concentric rotating arcane rings
  ctx.shadowColor = rgba(layer.color, alpha * 0.85);
  ctx.shadowBlur = layer.glow * 0.65 * scale;

  for (let r = 0; r < rings; r += 1) {
    const frac = rings === 1 ? 1 : lerp(0.62, 1.04, r / (rings - 1));
    const rr = baseR * frac;
    const rot = t * layer.rotationSpeed * (r % 2 === 0 ? 1 : -1.25);

    ctx.save();
    ctx.rotate(rot);
    ctx.strokeStyle = rgba(r % 2 === 0 ? layer.color : layer.secondaryColor, alpha * 0.85);
    ctx.lineWidth = Math.max(1.2, (r === rings - 1 ? 2.6 : 1.7) * scale);
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, Math.PI * 2);
    ctx.stroke();

    // Segmented outer arc accents
    const segs = 3 + r;
    ctx.setLineDash([rr * 0.32, rr * 0.28]);
    ctx.strokeStyle = rgba("#e8fbff", alpha * 0.62);
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    ctx.arc(0, 0, rr + 6 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Geometric inscribed polygon on primary ring
    if (r === rings - 1 && segs >= 3) {
      const sides = 6;
      ctx.strokeStyle = rgba(layer.secondaryColor, alpha * 0.42);
      ctx.lineWidth = Math.max(1, 1.2 * scale);
      ctx.beginPath();
      for (let k = 0; k <= sides; k += 1) {
        const a = (k * Math.PI * 2) / sides;
        const px = Math.cos(a) * rr * 0.92;
        const py = Math.sin(a) * rr * 0.92;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Orbiting rune glyphs
  if (runeCount > 0) {
    const runeR = baseR * 0.84;
    const runeSize = Math.max(3.5, baseR * 0.1);
    ctx.save();
    ctx.rotate(t * layer.rotationSpeed * 0.7);
    ctx.strokeStyle = rgba(mixColor("#ffffff", layer.color, 0.5), alpha * 0.9);
    ctx.lineWidth = Math.max(1.1, 1.5 * scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 0; i < runeCount; i += 1) {
      const a = (i / runeCount) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.translate(runeR, 0);
      ctx.rotate(Math.PI / 2);
      drawRuneGlyph(ctx, i + layer.seed, runeSize);
      ctx.restore();
    }
    ctx.restore();
  }

  // Orbiting energy wisps
  ctx.shadowBlur = 0;
  for (let i = 0; i < layer.particles; i += 1) {
    const h1 = hashInt(layer.seed + i * 47);
    const h2 = hashInt(layer.seed + i * 113 + 3);
    const orbitR = baseR * lerp(0.55, 1.16, h1);
    const dir = h2 > 0.5 ? 1 : -1;
    const angle = h1 * Math.PI * 2 + t * dir * lerp(0.7, 1.8, h2);
    const px = Math.cos(angle) * orbitR;
    const py = Math.sin(angle) * orbitR;
    const pr = lerp(2.2, 5.2, h2) * scale;
    drawGlowDot(
      ctx,
      px,
      py,
      pr * 2.1,
      mixColor(layer.color, "#ffffff", 0.4),
      layer.secondaryColor,
      alpha * (0.55 + 0.4 * Math.sin(t * 4 + i))
    );
  }

  ctx.restore();
}

export function renderCone(ctx, layer, geom, state) {
  const { start, end } = geom;
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const halfRad = (clamp(layer.angleDeg, 10, 170) * Math.PI) / 360;
  const length = layer.length * layer.scale;
  const p = clamp(state.progress, 0, 1);
  const reach = length * easeOutCubic(Math.min(1, p * 1.35));
  const alpha = state.alpha;
  const scale = layer.scale;

  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(angle);

  // Volumetric cone gradient wash
  const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, Math.max(12, reach));
  grad.addColorStop(0, rgba("#fff6dc", alpha * 0.85));
  grad.addColorStop(0.28, rgba(layer.secondaryColor, alpha * 0.62));
  grad.addColorStop(0.75, rgba(layer.color, alpha * 0.32));
  grad.addColorStop(1, rgba(layer.color, 0));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, Math.max(8, reach), -halfRad, halfRad);
  ctx.closePath();
  ctx.fill();

  // Advancing energy wave arcs inside the cone
  const waves = Math.max(1, layer.waves);
  ctx.lineCap = "round";
  for (let w = 0; w < waves; w += 1) {
    const wp = (state.timeSec * layer.speed * 1.35 + w / waves) % 1;
    const wr = Math.max(8, wp * reach);
    const wa = alpha * Math.sin(wp * Math.PI) * 0.85;
    ctx.strokeStyle = rgba(mixColor(layer.secondaryColor, layer.color, wp), wa);
    ctx.lineWidth = Math.max(1.5, (8 - wp * 4) * scale);
    ctx.shadowColor = rgba(layer.color, wa);
    ctx.shadowBlur = layer.glow * 0.6 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, wr, -halfRad * 0.94, halfRad * 0.94);
    ctx.stroke();
  }

  // Streaming cone particles
  ctx.shadowBlur = 0;
  for (let i = 0; i < layer.particles; i += 1) {
    const h1 = hashInt(layer.seed + i * 41);
    const h2 = hashInt(layer.seed + i * 89 + 13);
    const up = (h1 + state.timeSec * layer.speed * lerp(0.8, 1.5, h2)) % 1;
    const pa = (h2 * 2 - 1) * halfRad * 0.92;
    const pr = up * reach;
    const px = Math.cos(pa) * pr;
    const py = Math.sin(pa) * pr;
    const size = lerp(3, 10, hashInt(layer.seed + i * 19)) * scale * (0.65 + up * 0.65);
    drawGlowDot(
      ctx,
      px,
      py,
      size,
      mixColor("#ffffff", layer.secondaryColor, up),
      layer.color,
      alpha * (1 - up * 0.72) * 0.88
    );
  }

  // Origin nozzle flare
  drawGlowDot(ctx, 0, 0, 26 * scale, layer.secondaryColor, layer.color, alpha * 0.9);
  ctx.restore();
}

export function renderSlash(ctx, layer, geom, state) {
  const origin = geom.origin;
  const p = clamp(state.progress, 0, 1);
  const eased = easeOutCubic(p);
  const alpha = state.alpha;
  const scale = layer.scale;
  const radius = layer.radius * scale * (0.86 + eased * 0.24);
  const arcRad = (clamp(layer.arcDeg, 20, 320) * Math.PI) / 180;
  const dirAngle = Math.atan2(geom.end.y - geom.start.y, geom.end.x - geom.start.x);
  const thickness = layer.thickness * scale * (1 - p * 0.35);

  const sweepStart = dirAngle - arcRad * 0.55 + eased * arcRad * 0.18;
  const sweepEnd = sweepStart + arcRad * clamp(0.18 + eased * 0.82, 0.1, 1);

  ctx.save();
  ctx.translate(origin.x, origin.y);
  ctx.lineCap = "round";

  // Draw tapered crescent blade using stacked smooth arc segments
  const drawCrescent = (offsetAngle, thicknessMul, col, op, blur) => {
    const steps = 24;
    ctx.shadowColor = rgba(layer.secondaryColor, op);
    ctx.shadowBlur = blur;
    for (let i = 0; i < steps; i += 1) {
      const f0 = i / steps;
      const f1 = (i + 1) / steps;
      const a0 = lerp(sweepStart, sweepEnd, f0) + offsetAngle;
      const a1 = lerp(sweepStart, sweepEnd, f1) + offsetAngle;
      const taper = Math.sin(f1 * Math.PI);
      const w = Math.max(0.8, thickness * thicknessMul * taper);
      ctx.strokeStyle = rgba(col, op * (0.25 + taper * 0.75));
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(0, 0, radius, a0, a1);
      ctx.stroke();
    }
  };

  // Trailing ghost blade
  drawCrescent(-0.16, 1.35, layer.secondaryColor, alpha * 0.45 * (1 - p * 0.5), layer.glow * 0.8 * scale);
  // Main blade edge
  drawCrescent(0, 1.0, layer.color, alpha * 0.92, layer.glow * scale);
  // Razor white core
  drawCrescent(0.01, 0.36, "#ffffff", alpha * 0.95, layer.glow * 0.3 * scale);

  // Leading edge flare
  const tipX = Math.cos(sweepEnd) * radius;
  const tipY = Math.sin(sweepEnd) * radius;
  ctx.shadowBlur = 0;
  drawGlowDot(ctx, tipX, tipY, thickness * 1.9, layer.color, layer.secondaryColor, alpha * (1 - p * 0.5));
  drawStarFlare(ctx, tipX, tipY, thickness * 1.35, "#ffffff", alpha * (1 - p * 0.6), sweepEnd);

  // Sparks peeling off the blade
  for (let i = 0; i < layer.sparks; i += 1) {
    const h1 = hashInt(layer.seed + i * 53);
    const h2 = hashInt(layer.seed + i * 127 + 7);
    const a = lerp(sweepStart, sweepEnd, h1);
    const out = radius + (h2 * 2 - 0.6) * 28 * scale * eased;
    const px = Math.cos(a) * out;
    const py = Math.sin(a) * out;
    drawGlowDot(ctx, px, py, lerp(2.2, 5.2, h2) * scale, "#ffffff", layer.secondaryColor, alpha * (1 - p * 0.85));
  }

  ctx.restore();
}

export function renderTexture(ctx, layer, geom, state, textureCache) {
  const img = textureCache ? textureCache.get(layer.textureFile) : null;
  const alpha = state.alpha;
  const t = state.timeSec * layer.speed;
  const p = clamp(state.progress, 0, 1);

  if (!img) {
    // Graceful placeholder ring while loading or in headless environments
    ctx.save();
    ctx.translate(geom.origin.x, geom.origin.y);
    ctx.strokeStyle = rgba(layer.tint || layer.color, alpha * 0.45);
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(layer.width, layer.height) * 0.4 * layer.scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const cols = Math.max(1, layer.spriteCols || 1);
  const rows = Math.max(1, layer.spriteRows || 1);
  const totalFrames = cols * rows;
  const frameIndex =
    totalFrames > 1 ? Math.floor(state.timeSec * (layer.spriteFps || 8)) % totalFrames : 0;
  const col = frameIndex % cols;
  const row = Math.floor(frameIndex / cols);
  const sw = img.naturalWidth / cols;
  const sh = img.naturalHeight / rows;
  const sx = col * sw;
  const sy = row * sh;

  const drawable =
    layer.tint && textureCache
      ? textureCache.getTinted(layer.textureFile, layer.tint, sw, sh, sx, sy) || img
      : img;
  const useFullDrawable = drawable !== img;

  ctx.save();
  ctx.globalAlpha *= alpha;

  if (layer.fitMode === "stretch") {
    const dist = Math.max(4, pointDistance(geom.start, geom.end));
    const angle = Math.atan2(geom.end.y - geom.start.y, geom.end.x - geom.start.x);
    const pulse = 1 + Math.sin(t * 3) * layer.pulseAmount;
    const drawH = layer.height * layer.scale * pulse;
    const scrollOffset = ((t * layer.scrollX) % 1) * dist;

    ctx.translate(geom.start.x, geom.start.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.rect(0, -drawH * 0.5, dist, drawH);
    ctx.clip();

    const drawX = scrollOffset > 0 ? scrollOffset - dist : scrollOffset;
    if (useFullDrawable) {
      ctx.drawImage(drawable, drawX, -drawH * 0.5, dist, drawH);
      ctx.drawImage(drawable, drawX + dist, -drawH * 0.5, dist, drawH);
    } else {
      ctx.drawImage(img, sx, sy, sw, sh, drawX, -drawH * 0.5, dist, drawH);
      ctx.drawImage(img, sx, sy, sw, sh, drawX + dist, -drawH * 0.5, dist, drawH);
    }
  } else {
    const animScale = layer.persist ? lerp(layer.scaleStart, layer.scaleEnd, Math.min(1, p)) : lerp(layer.scaleStart, layer.scaleEnd, p);
    const pulse = 1 + Math.sin(t * 2.4) * layer.pulseAmount;
    const finalScale = layer.scale * animScale * pulse;
    const dw = layer.width * finalScale;
    const dh = layer.height * finalScale;
    const rot = t * layer.rotationSpeed;

    ctx.translate(geom.origin.x, geom.origin.y);
    ctx.rotate(rot);
    if (useFullDrawable) {
      ctx.drawImage(drawable, -dw * 0.5, -dh * 0.5, dw, dh);
    } else {
      ctx.drawImage(img, sx, sy, sw, sh, -dw * 0.5, -dh * 0.5, dw, dh);
    }
  }

  ctx.restore();
}

export const PCG_RENDERERS = {
  beam: renderBeam,
  projectile: renderProjectile,
  burst: renderBurst,
  aura: renderAura,
  cone: renderCone,
  slash: renderSlash,
  texture: renderTexture
};
