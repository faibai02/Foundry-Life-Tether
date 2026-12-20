const EFFECT_CLASSES = {
  none: "",
  "glow-pulse": "sf-anim-glow-pulse",
  typewriter: "sf-anim-typewriter",
  shimmer: "sf-anim-shimmer",
  shake: "sf-anim-shake",
  "fade-slide": "sf-anim-fade-slide"
};

const VALID_STYLES = new Set(["primary", "danger", "success", "neutral"]);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function sanitizeColor(color, fallback = "#39ff88") {
  const str = String(color ?? "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(str)) return str;
  if (/^rgba?\(\s*[\d.\s,%]+\)$/.test(str)) return str;
  if (/^hsla?\(\s*[\d.\s,%]+\)$/.test(str)) return str;
  return fallback;
}

function sanitizeAssetPath(basePath, icon) {
  const cleanIcon = String(icon ?? "").trim();
  if (!cleanIcon) return "";
  if (/^(https?:|javascript:|data:)/i.test(cleanIcon)) return "";
  if (cleanIcon.includes("..")) return "";
  const base = String(basePath ?? "modules/life-tether-spell/assets/textures/");
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${cleanIcon.replace(/^\/+/, "")}`;
}

function resolveViewRole(opts) {
  if (opts?.viewRole === "player" || opts?.viewRole === "gm") return opts.viewRole;
  return opts?.isGM === false ? "player" : "gm";
}

export function interpolateTemplate(str, vars = {}) {
  const source = String(str ?? "");
  const map = vars && typeof vars === "object" ? vars : {};
  return source.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(map, key) && map[key] !== undefined && map[key] !== null) {
      return String(map[key]);
    }
    return match;
  });
}

export function formatInlineMarkdown(str) {
  const escaped = escapeHtml(str);
  return escaped
    .replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+?)\*/g, "<em>$1</em>");
}

export function renderChatCardHtml(chatConfig, contextVars = {}, meta = {}, options = {}) {
  const cfg = chatConfig && typeof chatConfig === "object" ? chatConfig : {};
  const vars = contextVars && typeof contextVars === "object" ? contextVars : {};
  const m = meta && typeof meta === "object" ? meta : {};
  const opts = options && typeof options === "object" ? options : {};

  const isGM = resolveViewRole(opts) === "gm";
  const accentColor = sanitizeColor(cfg.accentColor, "#39ff88");
  const titleText = interpolateTemplate(cfg.title || vars.spell || "Spell Effect", vars);
  const effectClass = EFFECT_CLASSES[cfg.textEffect] || "";

  const iconSrc = sanitizeAssetPath(m.assetBasePath, cfg.icon);
  const iconHtml = iconSrc
    ? `<img class="sf-card-icon" src="${escapeAttr(iconSrc)}" alt="" />`
    : "";

  const bodyLines = Array.isArray(cfg.body) ? cfg.body : [];
  const bodyHtml = bodyLines
    .map((line) => {
      const interpolated = interpolateTemplate(line, vars);
      return `<p class="sf-card-line">${formatInlineMarkdown(interpolated)}</p>`;
    })
    .join("");

  const buttons = Array.isArray(cfg.buttons) ? cfg.buttons : [];
  const buttonsHtml = buttons
    .map((btn, idx) => {
      const style = VALID_STYLES.has(btn?.style) ? btn.style : "primary";
      const gmOnly = Boolean(btn?.gmOnly);
      const disabled = gmOnly && !isGM;
      const label = escapeHtml(interpolateTemplate(btn?.label || "Action", vars));
      const action = escapeAttr(btn?.action || "triggerEvent");
      const spellId = escapeAttr(m.spellId ?? vars.spellId ?? "");
      const casterId = escapeAttr(m.casterId ?? vars.casterId ?? "");
      const targetId = escapeAttr(m.targetId ?? vars.targetId ?? "");
      const damage = escapeAttr(m.damage ?? vars.damage ?? "0");
      const damageType = escapeAttr(m.damageType ?? vars.damageType ?? "");
      const eventName = escapeAttr(btn?.eventName ?? m.eventName ?? "");
      const gmAttr = gmOnly ? "true" : "false";
      const titleAttr = disabled ? ' title="GM only action"' : "";
      const disabledAttr = disabled ? ' disabled="disabled"' : "";
      const disabledClass = disabled ? " sf-btn-disabled" : "";
      const btnId = escapeAttr(btn?.id || `btn-${idx + 1}`);

      return (
        `<button type="button" class="sf-chat-btn sf-btn-${style}${disabledClass}"` +
        ` data-sf-btn-id="${btnId}"` +
        ` data-sf-action="${action}"` +
        ` data-sf-spell-id="${spellId}"` +
        ` data-sf-caster-id="${casterId}"` +
        ` data-sf-target-id="${targetId}"` +
        ` data-sf-damage="${damage}"` +
        ` data-sf-damage-type="${damageType}"` +
        ` data-sf-event="${eventName}"` +
        ` data-sf-gm-only="${gmAttr}"` +
        `${disabledAttr}${titleAttr}>${label}</button>`
      );
    })
    .join("");

  const footerHtml = buttonsHtml ? `<div class="sf-card-buttons">${buttonsHtml}</div>` : "";
  const titleClasses = effectClass ? `sf-card-title ${effectClass}` : "sf-card-title";
  const bodyClasses = effectClass ? `sf-card-body ${effectClass}` : "sf-card-body";

  return (
    `<div class="dnd5e chat-card spell-forge-card" style="--sf-accent: ${accentColor}; border-left-color: ${accentColor};">` +
      `<header class="sf-card-header">` +
        iconHtml +
        `<h3 class="${titleClasses}">${escapeHtml(titleText)}</h3>` +
      `</header>` +
      `<div class="${bodyClasses}">${bodyHtml}</div>` +
      footerHtml +
    `</div>`
  );
}

export function renderWhisperCardHtml({
  title = "DM Whisper",
  body = "",
  accentColor = "#f59e0b",
  badge = "DM ONLY"
} = {}) {
  const safeColor = sanitizeColor(accentColor, "#f59e0b");
  const safeTitle = escapeHtml(String(title ?? "DM Whisper"));
  const safeBadge = escapeHtml(String(badge ?? "DM ONLY"));
  const lines = Array.isArray(body)
    ? body.map((line) => String(line ?? ""))
    : typeof body === "string" && body.length > 0
      ? [body]
      : [];

  const bodyHtml = lines
    .map((line) => `<p class="sf-card-line">${formatInlineMarkdown(line)}</p>`)
    .join("");

  return (
    `<div class="dnd5e chat-card spell-forge-card sf-whisper-card" style="--sf-accent: ${safeColor}; border-left-color: ${safeColor};">` +
      `<header class="sf-card-header">` +
        `<h3 class="sf-card-title">${safeTitle}</h3>` +
        `<span class="sf-dm-badge">${safeBadge}</span>` +
      `</header>` +
      `<div class="sf-card-body">${bodyHtml}</div>` +
    `</div>`
  );
}

export function renderConcentrationCheckHtml({
  casterId = "",
  casterName = "Caster",
  spellId = "",
  spellName = "Spell",
  damage = 0,
  dc = 10,
  status = "pending",
  rollTotal = null,
  rollDetail = "",
  viewRole = "gm",
  isGM = true
} = {}) {
  const normStatus = String(status || "pending").toLowerCase();
  const safeDc = Math.max(10, Math.round(Number(dc) || 10));
  const safeDmg = Math.max(0, Math.round(Number(damage) || 0));
  const safeCaster = escapeHtml(casterName || "Caster");
  const safeSpell = escapeHtml(spellName || "Spell");
  const casterAttr = escapeAttr(casterId || "");
  const spellAttr = escapeAttr(spellId || "");
  const role = resolveViewRole({ viewRole, isGM });
  const accent = normStatus === "broken" ? "#ef4444" : normStatus === "held" ? "#22c55e" : "#f59e0b";

  let statusPill = '<span class="sf-pill sf-conc-badge">DC ' + safeDc + '</span>';
  if (normStatus === "held") {
    statusPill = '<span class="sf-pill sf-pill-saved">HELD</span>';
  } else if (normStatus === "broken") {
    statusPill = '<span class="sf-pill sf-pill-failed">BROKEN</span>';
  }

  let detailLine = "";
  if (normStatus === "held" || normStatus === "broken") {
    const rollText = Number.isFinite(Number(rollTotal)) ? `${rollTotal}` : "";
    const extra = role === "gm" && rollDetail ? ` (${escapeHtml(rollDetail)})` : "";
    const outcomeText = normStatus === "held" ? "maintains" : "loses";
    detailLine =
      `<p class="sf-card-line"><strong>${safeCaster}</strong> ${outcomeText} concentration on <em>${safeSpell}</em>` +
      (rollText ? ` (CON Save: <strong>${escapeHtml(rollText)}</strong> vs DC ${safeDc}${extra})` : "") +
      `.</p>`;
  } else {
    detailLine =
      `<p class="sf-card-line"><strong>${safeCaster}</strong> took <strong>${safeDmg}</strong> damage while concentrating on <em>${safeSpell}</em>.</p>` +
      `<p class="sf-card-line">Roll a <strong>DC ${safeDc} Constitution</strong> saving throw to hold concentration.</p>`;
  }

  const footerHtml =
    normStatus === "pending"
      ? `<div class="sf-card-buttons sf-res-actions">` +
          `<button type="button" class="sf-chat-btn sf-btn-primary"` +
          ` data-sf-action="rollConcentration"` +
          ` data-sf-caster-id="${casterAttr}"` +
          ` data-sf-spell-id="${spellAttr}"` +
          ` data-sf-dc="${escapeAttr(safeDc)}"` +
          ` data-sf-gm-only="false">Roll Concentration Save</button>` +
        `</div>`
      : "";

  return (
    `<div class="dnd5e chat-card spell-forge-card sf-conc-card" style="--sf-accent: ${accent}; border-left-color: ${accent};">` +
      `<header class="sf-card-header">` +
        `<h3 class="sf-card-title">Concentration Check</h3>` +
        statusPill +
      `</header>` +
      `<div class="sf-card-body">${detailLine}</div>` +
      footerHtml +
    `</div>`
  );
}

export function renderAttackCardHtml({
  attackerId = "",
  attackerName = "Attacker",
  targetId = "",
  targetName = "Target",
  actionName = "Attack",
  attackRoll = null,
  damageFormula = "",
  damageTotal = 0,
  damageBreakdown = "",
  damageType = "",
  isSpell = false,
  applied = false,
  viewRole = "gm",
  isGM = true
} = {}) {
  const role = resolveViewRole({ viewRole, isGM });
  const gmAllowed = role === "gm";
  const atk = attackRoll && typeof attackRoll === "object" ? attackRoll : {};
  const isCrit = Boolean(atk.crit);
  const isHit = Boolean(atk.hit || isCrit);
  const dmgTotal = Math.max(0, Math.round(Number(damageTotal) || 0));
  const safeAttacker = escapeHtml(attackerName || "Attacker");
  const safeTarget = escapeHtml(targetName || "Target");
  const safeAction = escapeHtml(actionName || "Attack");
  const safeType = escapeHtml(damageType || "");
  const safeFormula = escapeHtml(damageFormula || "");
  const safeBreakdown = escapeHtml(damageBreakdown || "");
  const safeDetail = escapeHtml(
    atk.detail || (Number.isFinite(Number(atk.total)) ? `${atk.total} vs AC ${atk.targetAc ?? "?"}` : "")
  );

  const pillHtml = isCrit
    ? '<span class="sf-pill sf-crit-pill">CRIT!</span>'
    : isHit
      ? '<span class="sf-pill sf-hit-pill">HIT</span>'
      : '<span class="sf-pill sf-miss-pill">MISS</span>';
  const disadvPillHtml = atk.disadvantage
    ? '<span class="sf-pill sf-pill-disadv">DISADV</span>'
    : "";
  const accent = isCrit ? "#fbbf24" : isHit ? "#ef4444" : "#64748b";
  const tagText = isSpell ? "Spell Attack" : "Attack Roll";

  const bodyLines = [
    `<p class="sf-card-line"><strong>${safeAttacker}</strong> uses <strong>${safeAction}</strong> on <strong>${safeTarget}</strong>.</p>`,
    safeDetail ? `<p class="sf-card-line">${tagText}: <strong>${safeDetail}</strong></p>` : ""
  ];

  const bannerHtml = isHit
    ? `<div class="sf-roll-banner">` +
        `<div class="sf-roll-main">` +
          `<span class="sf-roll-total">${dmgTotal}</span>` +
          `<span class="sf-roll-type">${safeType || "damage"}</span>` +
        `</div>` +
        `<div class="sf-roll-detail">` +
          `<div class="sf-roll-formula">${safeFormula || "0"}${isCrit ? " (CRIT)" : ""}</div>` +
          (safeBreakdown ? `<div class="sf-roll-breakdown">${safeBreakdown}</div>` : "") +
        `</div>` +
      `</div>`
    : `<p class="sf-card-line"><em>The attack misses harmlessly.</em></p>`;

  const btnDisabled = !isHit || applied || !gmAllowed;
  const btnTitle = !gmAllowed ? ' title="GM only action"' : "";
  const btnLabel = applied
    ? `Applied (${dmgTotal})`
    : !isHit
      ? "Missed"
      : `Apply ${dmgTotal} Damage`;

  const footerHtml =
    `<div class="sf-card-buttons sf-res-actions">` +
      `<button type="button" class="sf-chat-btn ${applied ? "sf-btn-neutral" : "sf-btn-danger"}${btnDisabled ? " sf-btn-disabled" : ""}"` +
      ` data-sf-action="applyAttackDamage"` +
      ` data-sf-caster-id="${escapeAttr(attackerId)}"` +
      ` data-sf-target-id="${escapeAttr(targetId)}"` +
      ` data-sf-damage="${escapeAttr(dmgTotal)}"` +
      ` data-sf-damage-type="${escapeAttr(damageType)}"` +
      ` data-sf-gm-only="true"${btnDisabled ? ' disabled="disabled"' : ""}${btnTitle}>${escapeHtml(btnLabel)}</button>` +
    `</div>`;

  return (
    `<div class="dnd5e chat-card spell-forge-card sf-attack-card" style="--sf-accent: ${accent}; border-left-color: ${accent};">` +
      `<header class="sf-card-header">` +
        `<h3 class="sf-card-title">${safeAction}</h3>` +
        disadvPillHtml +
        pillHtml +
      `</header>` +
      `<div class="sf-card-body">${bodyLines.join("")}${bannerHtml}</div>` +
      footerHtml +
    `</div>`
  );
}

function getTargetStatusInfo(target, isGM) {
  const prot = String(target?.protection || "none").toLowerCase();
  const outcome = String(target?.saveOutcome || "pending").toLowerCase();
  const isAlly = Boolean(target?.isAlly);
  const dmg = Number.isFinite(Number(target?.calculatedDamage)) ? Number(target.calculatedDamage) : 0;
  const hasTotal = Number.isFinite(Number(target?.saveRollTotal));
  const detail = typeof target?.saveRollDetail === "string" ? target.saveRollDetail.trim() : "";

  if (prot === "sculpt") {
    return { label: "Sculpted (0)", pillClass: "sf-pill-sculpt", showDmDetail: false };
  }
  if (prot === "careful") {
    return { label: "Careful Save", pillClass: "sf-pill-careful", showDmDetail: false };
  }
  if (outcome === "auto-saved") {
    return { label: "Auto-Saved", pillClass: "sf-pill-saved", showDmDetail: false };
  }
  if (outcome === "saved" || outcome === "failed") {
    const baseWord = outcome === "saved" ? "Saved" : "Failed";
    const pillClass = outcome === "saved" ? "sf-pill-saved" : "sf-pill-failed";
    if (isGM) {
      if (detail && hasTotal) {
        return { label: `${baseWord} (${target.saveRollTotal} = ${detail})`, pillClass, showDmDetail: true };
      }
      if (hasTotal) {
        return { label: `${baseWord} (${target.saveRollTotal})`, pillClass, showDmDetail: !isAlly };
      }
      return { label: baseWord, pillClass, showDmDetail: false };
    }
    if (isAlly && hasTotal) {
      return { label: `${baseWord} (${target.saveRollTotal})`, pillClass, showDmDetail: false };
    }
    return { label: baseWord, pillClass, showDmDetail: false };
  }
  if (target?.applied) {
    return { label: `Applied (${target.appliedDamage ?? dmg})`, pillClass: "sf-pill-applied", showDmDetail: false };
  }
  return { label: "Pending", pillClass: "sf-pill-pending", showDmDetail: false };
}

export function renderResolutionCardHtml(resolution, options = {}) {
  const res = resolution && typeof resolution === "object" ? resolution : {};
  const opts = options && typeof options === "object" ? options : {};
  const isGM = resolveViewRole(opts) === "gm";
  const showDmBadges = Boolean(opts.showDmBadges) && isGM;
  const allowPlayerRollAll = Boolean(opts.allowPlayerRollAll);
  const assetBasePath = opts.assetBasePath ?? "modules/life-tether-spell/assets/textures/";
  const isHealing = Boolean(res.isHealing);

  const accentColor = sanitizeColor(res.accentColor, isHealing ? "#22c55e" : "#ff6a1a");
  const spellId = escapeAttr(res.spellId || "");
  const spellName = escapeHtml(res.spellName || res.spellId || "Spell");
  const casterId = escapeAttr(res.casterId || "");
  const casterName = escapeHtml(res.casterName || "Caster");
  const castLevel = Number.isFinite(Number(res.castLevel)) ? Number(res.castLevel) : 1;
  const rollFormula = escapeHtml(res.rollFormula || "0");
  const rollTotal = Number.isFinite(Number(res.rollTotal)) ? Number(res.rollTotal) : 0;
  const rollBreakdown = escapeHtml(res.rollBreakdown || "");
  const damageType = String(res.damageType || "").trim();
  const safeDamageType = escapeHtml(isHealing ? "healing" : damageType);
  const damageTypeAttr = escapeAttr(isHealing ? "healing" : damageType);
  const saveAbility = isHealing ? "" : String(res.saveAbility || "").trim().toUpperCase();
  const saveDc = !isHealing && Number.isFinite(Number(res.saveDc)) ? Number(res.saveDc) : null;
  const protectionMode = String(res.protectionMode || "none").toLowerCase();
  const phraseText = typeof res.phrase === "string" ? res.phrase.trim() : "";
  const phraseHtml = phraseText
    ? `<blockquote class="sf-phrase-quote">&ldquo;${escapeHtml(phraseText)}&rdquo;</blockquote>`
    : "";
  const applyDisadvOnFail = Boolean(res.applyDisadvantageOnFail);

  const iconSrc = sanitizeAssetPath(assetBasePath, res.icon);
  const iconHtml = iconSrc
    ? `<img class="sf-card-icon" src="${escapeAttr(iconSrc)}" alt="" />`
    : "";

  const metaBits = [`Level ${castLevel}`, `Caster: ${casterName}`];
  if (saveAbility && saveDc !== null) {
    metaBits.push(`DC ${saveDc} ${saveAbility}${res.halfOnSave ? " (Half)" : ""}`);
  }
  if (!isHealing && protectionMode === "sculpt") metaBits.push("Sculpt Spells");
  if (!isHealing && protectionMode === "careful") metaBits.push("Careful Spell");

  const targets = Array.isArray(res.targets) ? res.targets : [];
  let hasPendingSaves = false;
  let hasUnapplied = false;

  const rowsHtml = targets
    .map((t, idx) => {
      const tokenId = escapeAttr(t?.tokenId || `t-${idx + 1}`);
      const name = escapeHtml(t?.name || `Target ${idx + 1}`);
      const isAlly = Boolean(t?.isAlly);
      const rolePill = isAlly
        ? '<span class="sf-pill sf-pill-ally">Ally</span>'
        : '<span class="sf-pill sf-pill-enemy">Enemy</span>';

      const status = isHealing
        ? {
            label: t?.applied ? `Healed (+${t.appliedDamage ?? t.calculatedDamage ?? rollTotal})` : "HEAL",
            pillClass: t?.applied ? "sf-pill-applied" : "sf-heal-pill",
            showDmDetail: false
          }
        : getTargetStatusInfo(t, isGM);
      const dmDetailBadge = showDmBadges && status.showDmDetail
        ? '<span class="sf-dm-badge">DM</span>'
        : "";
      const disadvBadge = applyDisadvOnFail && String(t?.saveOutcome || "").toLowerCase() === "failed"
        ? '<span class="sf-pill sf-pill-disadv">DISADV</span>'
        : "";
      const calcDmg = Number.isFinite(Number(t?.calculatedDamage)) ? Number(t.calculatedDamage) : rollTotal;
      const applied = Boolean(t?.applied);
      const appliedDmg = Number.isFinite(Number(t?.appliedDamage)) ? Number(t.appliedDamage) : calcDmg;
      const outcome = String(t?.saveOutcome || "pending").toLowerCase();
      const prot = String(t?.protection || "none").toLowerCase();
      const canRollSave =
        !isHealing && Boolean(saveAbility) && outcome === "pending" && prot !== "sculpt" && prot !== "careful";

      if (canRollSave) hasPendingSaves = true;
      if (!applied) hasUnapplied = true;

      const gmDisabledAttr = !isGM ? ' disabled="disabled" title="GM only action"' : "";
      const gmDisabledClass = !isGM ? " sf-btn-disabled" : "";
      const applyDisabledAttr = applied ? ' disabled="disabled"' : gmDisabledAttr;
      const applyDisabledClass = applied ? " sf-btn-disabled" : gmDisabledClass;

      const enemySaveBlocked = !isGM && !isAlly;
      const saveDisabledAttr = enemySaveBlocked
        ? ' disabled="disabled" title="DM rolls enemy saves"'
        : "";
      const saveDisabledClass = enemySaveBlocked ? " sf-btn-disabled" : "";
      const saveGmAttr = isAlly ? "false" : "true";

      const saveBtnHtml = canRollSave
        ? `<button type="button" class="sf-chat-btn sf-btn-primary sf-res-btn${saveDisabledClass}"` +
          ` data-sf-action="rollSave"` +
          ` data-sf-spell-id="${spellId}"` +
          ` data-sf-caster-id="${casterId}"` +
          ` data-sf-target-id="${tokenId}"` +
          ` data-sf-damage="${escapeAttr(calcDmg)}"` +
          ` data-sf-damage-type="${damageTypeAttr}"` +
          ` data-sf-gm-only="${saveGmAttr}"${saveDisabledAttr}>Roll Save</button>`
        : "";

      let applyButtonsHtml = "";
      if (applied) {
        applyButtonsHtml = isHealing
          ? `<span class="sf-pill sf-pill-applied">Healed (+${appliedDmg})</span>`
          : `<span class="sf-pill sf-pill-applied">Applied (${appliedDmg})</span>`;
      } else if (isHealing) {
        applyButtonsHtml =
          `<button type="button" class="sf-chat-btn sf-btn-success sf-res-btn${applyDisabledClass}"` +
          ` data-sf-action="applyTargetDamage" data-sf-mode="full"` +
          ` data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
          ` data-sf-target-id="${tokenId}" data-sf-damage="${escapeAttr(rollTotal)}"` +
          ` data-sf-damage-type="healing" data-sf-gm-only="true"${applyDisabledAttr}>Apply ${rollTotal} Healing</button>` +
          `<button type="button" class="sf-chat-btn sf-btn-neutral sf-res-btn${applyDisabledClass}"` +
          ` data-sf-action="applyTargetDamage" data-sf-mode="skip"` +
          ` data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
          ` data-sf-target-id="${tokenId}" data-sf-damage="0"` +
          ` data-sf-damage-type="healing" data-sf-gm-only="true"${applyDisabledAttr}>Skip</button>`;
      } else {
        applyButtonsHtml =
          `<button type="button" class="sf-chat-btn sf-btn-danger sf-res-btn${applyDisabledClass}"` +
            ` data-sf-action="applyTargetDamage" data-sf-mode="full"` +
            ` data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
            ` data-sf-target-id="${tokenId}" data-sf-damage="${escapeAttr(rollTotal)}"` +
            ` data-sf-damage-type="${damageTypeAttr}" data-sf-gm-only="true"${applyDisabledAttr}>Full</button>` +
          `<button type="button" class="sf-chat-btn sf-btn-primary sf-res-btn${applyDisabledClass}"` +
            ` data-sf-action="applyTargetDamage" data-sf-mode="half"` +
            ` data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
            ` data-sf-target-id="${tokenId}" data-sf-damage="${escapeAttr(Math.floor(rollTotal / 2))}"` +
            ` data-sf-damage-type="${damageTypeAttr}" data-sf-gm-only="true"${applyDisabledAttr}>Half</button>` +
          `<button type="button" class="sf-chat-btn sf-btn-neutral sf-res-btn${applyDisabledClass}"` +
            ` data-sf-action="applyTargetDamage" data-sf-mode="skip"` +
            ` data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
            ` data-sf-target-id="${tokenId}" data-sf-damage="0"` +
            ` data-sf-damage-type="${damageTypeAttr}" data-sf-gm-only="true"${applyDisabledAttr}>Skip</button>`;
      }

      return (
        `<div class="sf-res-row${applied ? " is-applied" : ""}" data-sf-target-row="${tokenId}">` +
          `<div class="sf-res-row-top">` +
            `<span class="sf-res-name">${name}</span>` +
            rolePill +
            `<span class="sf-pill ${status.pillClass}">${escapeHtml(status.label)}</span>` +
            disadvBadge +
            dmDetailBadge +
            `<span class="sf-res-dmg">${isHealing ? `+${calcDmg}` : calcDmg} ${safeDamageType}</span>` +
          `</div>` +
          `<div class="sf-res-row-actions sf-res-actions">` +
            saveBtnHtml +
            applyButtonsHtml +
          `</div>` +
        `</div>`
      );
    })
    .join("");

  const emptyTargetsHtml =
    targets.length === 0 ? `<p class="sf-card-line sf-res-empty">No creatures caught in area.</p>` : "";

  const rollAllBlockedByRole = !isGM && !allowPlayerRollAll;
  const rollAllDisabled = !hasPendingSaves || rollAllBlockedByRole;
  const rollAllTitle = rollAllBlockedByRole ? ' title="GM only action"' : "";
  const applyAllDisabled = !hasUnapplied || !isGM;
  const applyAllTitle = !isGM ? ' title="GM only action"' : "";

  const healHeaderPill = isHealing ? '<span class="sf-pill sf-heal-pill">HEAL</span>' : "";
  const rollAllBtnHtml = isHealing
    ? ""
    : `<button type="button" class="sf-chat-btn sf-btn-primary${rollAllDisabled ? " sf-btn-disabled" : ""}"` +
        ` data-sf-action="rollAllSaves" data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
        ` data-sf-damage="${escapeAttr(rollTotal)}" data-sf-damage-type="${damageTypeAttr}"` +
        ` data-sf-gm-only="${allowPlayerRollAll ? "false" : "true"}"` +
        `${rollAllDisabled ? ' disabled="disabled"' : ""}${rollAllTitle}>Roll All Saves</button>`;

  return (
    `<div class="dnd5e chat-card spell-forge-card sf-resolution-card${isHealing ? " sf-healing-card" : ""}" style="--sf-accent: ${accentColor}; border-left-color: ${accentColor};">` +
      `<header class="sf-card-header">` +
        iconHtml +
        `<div class="sf-res-header-text">` +
          `<h3 class="sf-card-title">${spellName}</h3>` +
          `<div class="sf-res-meta">${metaBits.map((b) => `<span>${b}</span>`).join(" &middot; ")}</div>` +
        `</div>` +
        healHeaderPill +
      `</header>` +
      phraseHtml +
      `<div class="sf-roll-banner">` +
        `<div class="sf-roll-main">` +
          `<span class="sf-roll-total">${isHealing ? `+${rollTotal}` : rollTotal}</span>` +
          `<span class="sf-roll-type">${safeDamageType || (isHealing ? "healing" : "damage")}</span>` +
        `</div>` +
        `<div class="sf-roll-detail">` +
          `<div class="sf-roll-formula">${rollFormula}</div>` +
          (rollBreakdown ? `<div class="sf-roll-breakdown">${rollBreakdown}</div>` : "") +
        `</div>` +
      `</div>` +
      `<div class="sf-res-list">${rowsHtml}${emptyTargetsHtml}</div>` +
      `<div class="sf-card-buttons sf-res-footer sf-res-actions">` +
        rollAllBtnHtml +
        `<button type="button" class="sf-chat-btn ${isHealing ? "sf-btn-success" : "sf-btn-danger"}${applyAllDisabled ? " sf-btn-disabled" : ""}"` +
          ` data-sf-action="applyAllDamage" data-sf-spell-id="${spellId}" data-sf-caster-id="${casterId}"` +
          ` data-sf-damage="${escapeAttr(rollTotal)}" data-sf-damage-type="${damageTypeAttr}"` +
          ` data-sf-gm-only="true"${applyAllDisabled ? ' disabled="disabled"' : ""}${applyAllTitle}>${isHealing ? "Apply All Healing" : "Apply All Damage"}</button>` +
      `</div>` +
    `</div>`
  );
}
