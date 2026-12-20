import { clamp, lerp, easeOutBack, easeOutCubic, easeInOutCubic, hashInt, rgba } from "./math-noise.js";
import { interpolateTemplate } from "../shared/chat-renderer.js";

function wrapTextTwoLines(text, maxChars = 26) {
  const clean = String(text || "").trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  if (words.length <= 1) return [clean];

  const targetMid = Math.ceil(clean.length / 2);
  let bestSplit = 1;
  let bestDiff = Infinity;
  let running = 0;

  for (let i = 0; i < words.length - 1; i += 1) {
    running += words[i].length + (i > 0 ? 1 : 0);
    const diff = Math.abs(running - targetMid);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i + 1;
    }
  }

  return [
    words.slice(0, bestSplit).join(" "),
    words.slice(bestSplit).join(" ")
  ];
}

function drawStyledMultilineText(ctx, lines, x, y, layer, alpha, lineHeight) {
  if (!Array.isArray(lines) || lines.length === 0) return;
  const totalH = (lines.length - 1) * lineHeight;
  lines.forEach((line, idx) => {
    drawStyledText(ctx, line, x, y - totalH * 0.5 + idx * lineHeight, layer, alpha);
  });
}

function drawStyledText(ctx, text, x, y, layer, alpha) {
  if (!text) return;
  const strokeWidth = Math.max(0, layer.strokeWidth || 0);
  const glowBlur = Math.max(0, layer.glowBlur || 0);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  if (typeof ctx.letterSpacing === "string") {
    ctx.letterSpacing = `${layer.letterSpacing || 0}px`;
  }

  if (glowBlur > 0 && layer.glowColor) {
    ctx.shadowColor = layer.glowColor;
    ctx.shadowBlur = glowBlur;
  } else {
    ctx.shadowBlur = 0;
  }

  if (strokeWidth > 0 && layer.strokeColor) {
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = layer.strokeColor;
    ctx.lineJoin = "round";
    ctx.strokeText(text, x, y);
  }

  ctx.fillStyle = layer.color || "#ffffff";
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function renderTextLayer(ctx, layer, anchorPoint, localMs, vars = {}, geom = null) {
  const duration = Math.max(100, layer.duration || 1500);
  if (localMs < 0 || localMs > duration) return;

  const progress = clamp(localMs / duration, 0, 1);
  const t = localMs / 1000;
  const intensity = layer.intensity ?? 1;

  let alpha = 1;
  if (layer.fadeIn > 0 && localMs < layer.fadeIn) {
    alpha *= clamp(localMs / layer.fadeIn, 0, 1);
  }
  if (layer.fadeOut > 0 && localMs > duration - layer.fadeOut) {
    alpha *= clamp((duration - localMs) / layer.fadeOut, 0, 1);
  }

  const rawText = interpolateTemplate(layer.text || "", vars);
  if (!rawText) return;

  const baseX = anchorPoint.x + (layer.offsetX || 0);
  const baseY = anchorPoint.y + (layer.offsetY || 0);
  const fontSize = layer.fontSize || 22;
  const fontWeight = layer.fontWeight || "700";
  const fontFamily = layer.fontFamily || "Georgia, serif";

  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  switch (layer.preset) {
    case "floatUp": {
      const dy = -(layer.floatDistance || 36) * easeOutCubic(progress);
      drawStyledText(ctx, rawText, baseX, baseY + dy, layer, alpha);
      break;
    }

    case "popScale": {
      const popT = clamp(progress * 3.4, 0, 1);
      const s = 0.25 + easeOutBack(popT, 1.9 * clamp(intensity, 0.3, 2)) * 0.85;
      const dy = -(layer.floatDistance || 24) * 0.35 * progress;
      ctx.translate(baseX, baseY + dy);
      ctx.scale(s, s);
      drawStyledText(ctx, rawText, 0, 0, layer, alpha);
      break;
    }

    case "typewriter": {
      const revealFrac = clamp(progress * 1.8, 0, 1);
      const chars = Math.max(1, Math.ceil(rawText.length * revealFrac));
      const shown = rawText.slice(0, chars);
      const cursor = revealFrac < 1 && Math.floor(t * 8) % 2 === 0 ? "_" : "";
      drawStyledText(ctx, shown + cursor, baseX, baseY, layer, alpha);
      break;
    }

    case "wave": {
      const spacing = layer.letterSpacing || 0;
      const chars = Array.from(rawText);
      const widths = chars.map((ch) => ctx.measureText(ch).width + spacing);
      const totalWidth = widths.reduce((sum, w) => sum + w, 0) - spacing;
      let cursorX = baseX - totalWidth * 0.5;
      const dyFloat = -(layer.floatDistance || 18) * 0.3 * progress;

      chars.forEach((ch, idx) => {
        const w = widths[idx];
        const amp = 7 * intensity;
        const wy = Math.sin(t * 7 + idx * 0.55) * amp;
        drawStyledText(ctx, ch, cursorX + (w - spacing) * 0.5, baseY + dyFloat + wy, layer, alpha);
        cursorX += w;
      });
      break;
    }

    case "shake": {
      const decay = 1 - progress * 0.55;
      const tick = Math.floor(t * 36);
      const jx = (hashInt(tick * 17 + 3) * 2 - 1) * 5.5 * intensity * decay;
      const jy = (hashInt(tick * 29 + 11) * 2 - 1) * 4.5 * intensity * decay;
      drawStyledText(ctx, rawText, baseX + jx, baseY + jy, layer, alpha);
      break;
    }

    case "glitch": {
      const tick = Math.floor(t * 22);
      const activeGlitch = hashInt(tick * 43 + 7) > 0.35;
      const shift = activeGlitch ? (hashInt(tick * 71 + 5) * 2 - 1) * 7 * intensity : 0;
      const shiftY = activeGlitch ? (hashInt(tick * 19 + 13) * 2 - 1) * 2.5 * intensity : 0;

      if (activeGlitch) {
        const redLayer = { ...layer, color: "#ff3b6b", glowColor: "#ff3b6b", strokeWidth: 0 };
        const cyanLayer = { ...layer, color: "#38f5ff", glowColor: "#38f5ff", strokeWidth: 0 };
        drawStyledText(ctx, rawText, baseX - shift, baseY + shiftY, redLayer, alpha * 0.72);
        drawStyledText(ctx, rawText, baseX + shift, baseY - shiftY, cyanLayer, alpha * 0.72);
      }
      drawStyledText(ctx, rawText, baseX, baseY, layer, alpha);
      break;
    }

    case "throw": {
      const startPt = geom?.caster || anchorPoint;
      const rawTarget = geom?.target || anchorPoint;
      const landX = rawTarget.x + (layer.offsetX || 0);
      const landY = rawTarget.y - 34 + (layer.offsetY && layer.offsetY !== -54 ? layer.offsetY + 34 : 0);
      const lines = wrapTextTwoLines(rawText, 26);
      const lineHeight = fontSize * 1.18;
      const sparkColor = layer.glowColor || "#c084fc";

      const sampleArc = (u) => {
        const lift = Math.sin(u * Math.PI) * 62;
        return {
          x: lerp(startPt.x, landX, u),
          y: lerp(startPt.y - 18, landY, u) - lift
        };
      };

      if (progress < 0.38) {
        const u = easeInOutCubic(progress / 0.38);
        const pos = sampleArc(u);
        const s = lerp(0.55, 1.15, u);
        const dx = landX - startPt.x;
        const tilt = clamp(dx / 600, -1, 1) * Math.sin(u * Math.PI) * 0.22;

        // Trailing psychic sparks behind the thrown phrase
        ctx.save();
        for (let i = 1; i <= 6; i += 1) {
          const tu = clamp(u - i * 0.065, 0, 1);
          const sp = sampleArc(tu);
          const jitter = (hashInt(Math.floor(t * 24) * 13 + i * 31) * 2 - 1) * 7;
          const sr = Math.max(1.5, 5.5 - i * 0.65);
          ctx.fillStyle = rgba(sparkColor, alpha * (1 - i * 0.14) * 0.85);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y + jitter, sr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        ctx.translate(pos.x, pos.y);
        ctx.rotate(tilt);
        ctx.scale(s, s);
        drawStyledMultilineText(ctx, lines, 0, 0, layer, alpha, lineHeight);
      } else if (progress < 0.52) {
        const ip = (progress - 0.38) / 0.14;
        const s = lerp(1.22, 1.0, easeOutCubic(ip));
        const tick = Math.floor(t * 42);
        const jDecay = 1 - ip;
        const jx = (hashInt(tick * 19 + 7) * 2 - 1) * 6 * intensity * jDecay;
        const jy = (hashInt(tick * 29 + 13) * 2 - 1) * 5 * intensity * jDecay;

        // Impact radial psychic ring
        ctx.save();
        const ringR = lerp(14, 58, easeOutCubic(ip));
        ctx.strokeStyle = rgba(sparkColor, alpha * (1 - ip) * 0.9);
        ctx.lineWidth = Math.max(1.2, 4 * (1 - ip));
        ctx.beginPath();
        ctx.arc(landX, landY + 20, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.translate(landX + jx, landY + jy);
        ctx.scale(s, s);
        drawStyledMultilineText(ctx, lines, 0, 0, layer, alpha, lineHeight);
      } else {
        const hp = (progress - 0.52) / 0.48;
        const hoverY = landY - 10 * hp + Math.sin(hp * Math.PI * 2) * 2.5;
        drawStyledMultilineText(ctx, lines, landX, hoverY, layer, alpha, lineHeight);
      }
      break;
    }

    case "fadeGlow":
    default: {
      const pulse = 1 + Math.sin(t * 5.5) * 0.35 * intensity;
      const glowingLayer = {
        ...layer,
        glowBlur: (layer.glowBlur || 12) * pulse
      };
      const dy = -(layer.floatDistance || 14) * 0.25 * progress;
      drawStyledText(ctx, rawText, baseX, baseY + dy, glowingLayer, alpha);
      break;
    }
  }

  ctx.restore();
}
