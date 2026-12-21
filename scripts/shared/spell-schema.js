export const MODULE_ID = "life-tether-spell";

export const EVENT_NAMES = [
  "onCast",
  "onNoTargets",
  "onTargetLimit",
  "onDamage",
  "onLosBreak",
  "onLosRestore",
  "onEnd"
];

export const EVENT_LABELS = {
  onCast: "Cast",
  onDamage: "Damage",
  onLosBreak: "LoS Lost",
  onLosRestore: "LoS Clear",
  onEnd: "End",
  onNoTargets: "No Target",
  onTargetLimit: "Limit"
};

export const VISUAL_TYPES = [
  "beam",
  "projectile",
  "burst",
  "aura",
  "cone",
  "slash",
  "texture"
];

export const TEXT_PRESETS = [
  "floatUp",
  "popScale",
  "typewriter",
  "wave",
  "shake",
  "glitch",
  "fadeGlow",
  "throw"
];

export const CHAT_TEXT_EFFECTS = [
  "none",
  "glow-pulse",
  "typewriter",
  "shimmer",
  "shake",
  "fade-slide"
];

export const AOE_SHAPES = [
  "sphere",
  "cone",
  "line",
  "cube"
];

export const SAVE_ABILITIES = [
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha"
];

export const FRIENDLY_FIRE_MODES = [
  "none",
  "sculpt",
  "careful"
];

export const CASTING_TIMES = [
  "action",
  "bonus",
  "reaction",
  "minute"
];

export const STATUS_EFFECT_IDS = [
  "paralyzed",
  "restrained",
  "blessed",
  "hasted",
  "guided",
  "disadvantage",
  "tethered",
  "shielded"
];

export const MULTI_HIT_ROLL_MODES = [
  "perHit",
  "singleShared"
];

export const PLACEHOLDERS = [
  "{{caster}}",
  "{{target}}",
  "{{targets}}",
  "{{spell}}",
  "{{level}}",
  "{{maxTargets}}",
  "{{damage}}",
  "{{incomingDamage}}",
  "{{damageType}}",
  "{{duration}}",
  "{{distance}}",
  "{{phrase}}"
];

const VALID_ANCHORS = new Set(["caster", "target", "midpoint"]);
const VALID_TO = new Set(["target", "caster"]);
const VALID_BLEND_MODES = new Set(["lighter", "screen", "source-over"]);
const VALID_TEXT_ANCHORS = new Set(["caster", "target", "midpoint", "canvasTop"]);
const VALID_BUTTON_ACTIONS = new Set([
  "applyDamage",
  "breakEffect",
  "allowLos",
  "triggerEvent",
  "rollSave",
  "rollAllSaves",
  "applyTargetDamage",
  "applyAllDamage",
  "rollConcentration",
  "applyAttackDamage",
  "rollBreakSave",
  "removeTargetStatus"
]);
const VALID_BUTTON_STYLES = new Set(["primary", "danger", "success", "neutral"]);
const VALID_PRESETS = new Set(["tether", "projectile", "burst", "aura", "custom"]);
const VALID_FIT_MODES = new Set(["anchor", "stretch"]);
const VALID_AOE_SHAPES = new Set(AOE_SHAPES);
const VALID_SAVE_ABILITIES = new Set(SAVE_ABILITIES);
const VALID_CASTING_TIMES = new Set(CASTING_TIMES);
const VALID_ATTACK_TYPES = new Set(["melee", "ranged"]);
const VALID_TARGET_FILTERS = new Set(["any", "enemy", "ally", "self"]);
const VALID_STATUS_APPLY_ON = new Set(["fail", "hit", "cast"]);
const VALID_MULTI_HIT_MODES = new Set(MULTI_HIT_ROLL_MODES);

let _idCounter = 1;

function nextId(prefix) {
  _idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${_idCounter.toString(36)}`;
}

function toFiniteNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function sanitizeId(raw, fallback = "custom-spell") {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

function toStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item ?? "")).filter((s) => s.length > 0);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createDefaultVisualLayer(type = "beam") {
  const safeType = VISUAL_TYPES.includes(type) ? type : "beam";
  const base = {
    id: nextId("vis"),
    name: `${safeType.charAt(0).toUpperCase()}${safeType.slice(1)} Layer`,
    type: safeType,
    enabled: true,
    anchor: "caster",
    to: "target",
    delay: 0,
    duration: 1200,
    persist: false,
    fadeIn: 180,
    fadeOut: 280,
    opacity: 1,
    blendMode: "lighter",
    color: "#39ff88",
    secondaryColor: "#0e8a4a",
    scale: 1,
    speed: 1,
    seed: 101,
    zIndex: 10
  };

  switch (safeType) {
    case "beam":
      return {
        ...base,
        name: "Energy Beam",
        anchor: "caster",
        to: "target",
        persist: true,
        width: 8,
        strands: 3,
        turbulence: 0.45,
        particles: 22,
        pulseSpeed: 3.2,
        pulseAmount: 0.25,
        glow: 18
      };
    case "projectile":
      return {
        ...base,
        name: "Spell Projectile",
        anchor: "caster",
        to: "target",
        duration: 650,
        fadeIn: 60,
        fadeOut: 120,
        color: "#ff8c2b",
        secondaryColor: "#ffd86b",
        radius: 14,
        trailLength: 0.35,
        arcHeight: 42,
        particles: 26,
        glow: 22
      };
    case "burst":
      return {
        ...base,
        name: "Radial Burst",
        anchor: "target",
        duration: 850,
        fadeIn: 40,
        fadeOut: 400,
        color: "#ff6b2b",
        secondaryColor: "#ffe07a",
        radius: 95,
        rings: 3,
        particles: 36,
        sparks: 20,
        glow: 24
      };
    case "aura":
      return {
        ...base,
        name: "Arcane Aura",
        anchor: "caster",
        persist: true,
        duration: 1800,
        color: "#38d9ff",
        secondaryColor: "#6e7bff",
        radius: 48,
        rings: 2,
        runes: 12,
        rotationSpeed: 1.1,
        particles: 16,
        pulseAmount: 0.14,
        glow: 16
      };
    case "cone":
      return {
        ...base,
        name: "Energy Cone",
        anchor: "caster",
        to: "target",
        duration: 950,
        color: "#ff7a2b",
        secondaryColor: "#ffd25a",
        length: 190,
        angleDeg: 52,
        waves: 4,
        particles: 34,
        glow: 20
      };
    case "slash":
      return {
        ...base,
        name: "Arc Slash",
        anchor: "target",
        to: "target",
        duration: 520,
        fadeIn: 30,
        fadeOut: 220,
        color: "#e6f4ff",
        secondaryColor: "#4fc3ff",
        radius: 62,
        arcDeg: 135,
        thickness: 14,
        sparks: 18,
        glow: 18
      };
    case "texture":
      return {
        ...base,
        name: "Texture Sprite",
        anchor: "caster",
        to: "target",
        duration: 1600,
        persist: false,
        blendMode: "screen",
        color: "#7be8ff",
        secondaryColor: "#3a6eff",
        textureFile: "rune-circle.svg",
        fitMode: "anchor",
        width: 112,
        height: 112,
        rotationSpeed: 0.65,
        scaleStart: 0.85,
        scaleEnd: 1.08,
        pulseAmount: 0.08,
        scrollX: 0,
        scrollY: 0,
        tint: "#7be8ff",
        spriteCols: 1,
        spriteRows: 1,
        spriteFps: 8
      };
    default:
      return base;
  }
}

export function createDefaultTextLayer(overrides = {}) {
  return {
    id: nextId("txt"),
    name: "Battlemap Text",
    enabled: false,
    alwaysShow: false,
    text: "{{spell}}",
    preset: "floatUp",
    anchor: "caster",
    offsetX: 0,
    offsetY: -54,
    delay: 0,
    duration: 1500,
    fadeIn: 160,
    fadeOut: 380,
    fontFamily: "Georgia, serif",
    fontSize: 22,
    fontWeight: "700",
    color: "#e8fff0",
    strokeColor: "#06110b",
    strokeWidth: 3,
    glowColor: "#39ff88",
    glowBlur: 12,
    letterSpacing: 2,
    floatDistance: 36,
    intensity: 1,
    ...overrides
  };
}

export function createDefaultChatConfig(title = "Spell Effect") {
  return {
    enabled: true,
    title: String(title || "Spell Effect"),
    accentColor: "#39ff88",
    icon: "",
    textEffect: "none",
    body: ["**{{caster}}** invokes **{{spell}}**."],
    buttons: []
  };
}

function createEmptyEvent(title = "") {
  return {
    visuals: [],
    texts: [],
    chat: title ? createDefaultChatConfig(title) : { ...createDefaultChatConfig("Spell Effect"), enabled: false, body: [] }
  };
}

export function createDefaultSpell(id = "new-spell", name = "New Spell") {
  const safeId = sanitizeId(id, "new-spell");
  const safeName = String(name || "New Spell").trim() || "New Spell";
  const events = {};
  for (const eventName of EVENT_NAMES) {
    events[eventName] = createEmptyEvent(eventName === "onCast" ? safeName : "");
  }

  events.onCast.visuals = [createDefaultVisualLayer("beam")];
  events.onCast.texts = [];
  events.onCast.chat = {
    enabled: true,
    title: safeName,
    accentColor: "#39ff88",
    icon: "",
    textEffect: "glow-pulse",
    body: ["**{{caster}}** casts **{{spell}}** at level {{level}} targeting **{{targets}}**."],
    buttons: []
  };

  return {
    id: safeId,
    name: safeName,
    aliases: [],
    school: "evocation",
    level: 1,
    description: "A custom animated spell.",
    mechanics: {
      preset: "custom",
      baseLevel: 1,
      upcastBaseTargets: 1,
      upcastStepLevels: 1,
      upcastExtraTargets: 0,
      durationSeconds: 0,
      durationRounds: 0,
      concentration: false,
      trackLineOfSight: false,
      castingTime: "action",
      components: {
        verbal: true,
        somatic: true,
        material: false,
        materialText: ""
      },
      attackRoll: {
        enabled: false,
        type: "ranged",
        bonus: 7
      },
      healing: {
        enabled: false
      },
      acBonus: 0,
      autoHit: false,
      applyDisadvantageOnFail: false,
      phrasePool: {
        enabled: false,
        phrases: [],
        avoidRepeat: true
      },
      statusEffect: {
        enabled: false,
        id: "",
        label: "",
        foundryStatusId: "",
        applyOn: "fail",
        repeatSaveEndOfTurn: false,
        repeatSaveAbility: "wis",
        persistVisualUntilBreak: true
      },
      multiHit: {
        enabled: false,
        allowDuplicateTargets: true,
        unitLabel: "missile",
        rollMode: "perHit",
        staggerMs: 120,
        arcSpread: 55
      },
      targetFilter: "any",
      overlayColors: {
        losBlockedColor: "#ff6b2b",
        rangeRingColor: "#38bdf8",
        targetPickColor: "#39ff88"
      },
      rangeFt: 60,
      aoe: {
        enabled: false,
        shape: "sphere",
        sizeFt: 20,
        widthFt: 5,
        color: "#ff6a1a"
      },
      dice: {
        enabled: false,
        formula: "",
        upcastDice: "",
        upcastStepLevels: 1,
        damageType: "force",
        bonus: 0
      },
      save: {
        enabled: false,
        ability: "dex",
        halfOnSave: false,
        defaultDc: 14
      },
      friendlyFire: {
        allowSculptSpells: false,
        allowCarefulSpell: false
      },
      damageTransfer: {
        enabled: false,
        percent: 50,
        damageType: "necrotic",
        requireDmApproval: true
      },
      defaultDamage: 0,
      damageType: "force",
      customHook: ""
    },
    events
  };
}

function normalizeVisualLayer(raw, index = 0) {
  const src = raw && typeof raw === "object" ? raw : {};
  const type = VISUAL_TYPES.includes(src.type) ? src.type : "beam";
  const defaults = createDefaultVisualLayer(type);
  const layer = {
    ...defaults,
    id: src.id ? String(src.id) : `${defaults.id}-${index}`,
    name: src.name !== undefined ? String(src.name) : defaults.name,
    type,
    enabled: src.enabled !== false,
    anchor: VALID_ANCHORS.has(src.anchor) ? src.anchor : defaults.anchor,
    to: VALID_TO.has(src.to) ? src.to : defaults.to,
    delay: Math.max(0, toFiniteNumber(src.delay, defaults.delay)),
    duration: Math.max(50, toFiniteNumber(src.duration, defaults.duration)),
    persist: Boolean(src.persist ?? defaults.persist),
    fadeIn: Math.max(0, toFiniteNumber(src.fadeIn, defaults.fadeIn)),
    fadeOut: Math.max(0, toFiniteNumber(src.fadeOut, defaults.fadeOut)),
    opacity: clamp(toFiniteNumber(src.opacity, defaults.opacity), 0, 1),
    blendMode: VALID_BLEND_MODES.has(src.blendMode) ? src.blendMode : defaults.blendMode,
    color: typeof src.color === "string" && src.color.trim() ? src.color.trim() : defaults.color,
    secondaryColor:
      typeof src.secondaryColor === "string" && src.secondaryColor.trim()
        ? src.secondaryColor.trim()
        : defaults.secondaryColor,
    scale: clamp(toFiniteNumber(src.scale, defaults.scale), 0.1, 10),
    speed: clamp(toFiniteNumber(src.speed, defaults.speed), 0.05, 10),
    seed: Math.round(toFiniteNumber(src.seed, defaults.seed)),
    zIndex: Math.round(toFiniteNumber(src.zIndex, defaults.zIndex))
  };

  if (type === "beam") {
    layer.width = clamp(toFiniteNumber(src.width, defaults.width), 1, 80);
    layer.strands = Math.round(clamp(toFiniteNumber(src.strands, defaults.strands), 1, 12));
    layer.turbulence = clamp(toFiniteNumber(src.turbulence, defaults.turbulence), 0, 3);
    layer.particles = Math.round(clamp(toFiniteNumber(src.particles, defaults.particles), 0, 150));
    layer.pulseSpeed = clamp(toFiniteNumber(src.pulseSpeed, defaults.pulseSpeed), 0, 20);
    layer.pulseAmount = clamp(toFiniteNumber(src.pulseAmount, defaults.pulseAmount), 0, 1.5);
    layer.glow = clamp(toFiniteNumber(src.glow, defaults.glow), 0, 60);
  } else if (type === "projectile") {
    layer.radius = clamp(toFiniteNumber(src.radius, defaults.radius), 2, 80);
    layer.trailLength = clamp(toFiniteNumber(src.trailLength, defaults.trailLength), 0.05, 1);
    layer.arcHeight = clamp(toFiniteNumber(src.arcHeight, defaults.arcHeight), -220, 220);
    layer.particles = Math.round(clamp(toFiniteNumber(src.particles, defaults.particles), 0, 150));
    layer.glow = clamp(toFiniteNumber(src.glow, defaults.glow), 0, 60);
  } else if (type === "burst") {
    layer.radius = clamp(toFiniteNumber(src.radius, defaults.radius), 10, 400);
    layer.rings = Math.round(clamp(toFiniteNumber(src.rings, defaults.rings), 1, 10));
    layer.particles = Math.round(clamp(toFiniteNumber(src.particles, defaults.particles), 0, 180));
    layer.sparks = Math.round(clamp(toFiniteNumber(src.sparks, defaults.sparks), 0, 120));
    layer.glow = clamp(toFiniteNumber(src.glow, defaults.glow), 0, 60);
  } else if (type === "aura") {
    layer.radius = clamp(toFiniteNumber(src.radius, defaults.radius), 10, 300);
    layer.rings = Math.round(clamp(toFiniteNumber(src.rings, defaults.rings), 1, 8));
    layer.runes = Math.round(clamp(toFiniteNumber(src.runes, defaults.runes), 0, 48));
    layer.rotationSpeed = clamp(toFiniteNumber(src.rotationSpeed, defaults.rotationSpeed), -10, 10);
    layer.particles = Math.round(clamp(toFiniteNumber(src.particles, defaults.particles), 0, 120));
    layer.pulseAmount = clamp(toFiniteNumber(src.pulseAmount, defaults.pulseAmount), 0, 0.8);
    layer.glow = clamp(toFiniteNumber(src.glow, defaults.glow), 0, 60);
  } else if (type === "cone") {
    layer.length = clamp(toFiniteNumber(src.length, defaults.length), 20, 600);
    layer.angleDeg = clamp(toFiniteNumber(src.angleDeg, defaults.angleDeg), 10, 170);
    layer.waves = Math.round(clamp(toFiniteNumber(src.waves, defaults.waves), 1, 12));
    layer.particles = Math.round(clamp(toFiniteNumber(src.particles, defaults.particles), 0, 180));
    layer.glow = clamp(toFiniteNumber(src.glow, defaults.glow), 0, 60);
  } else if (type === "slash") {
    layer.radius = clamp(toFiniteNumber(src.radius, defaults.radius), 12, 300);
    layer.arcDeg = clamp(toFiniteNumber(src.arcDeg, defaults.arcDeg), 20, 320);
    layer.thickness = clamp(toFiniteNumber(src.thickness, defaults.thickness), 2, 60);
    layer.sparks = Math.round(clamp(toFiniteNumber(src.sparks, defaults.sparks), 0, 120));
    layer.glow = clamp(toFiniteNumber(src.glow, defaults.glow), 0, 60);
  } else if (type === "texture") {
    layer.textureFile = typeof src.textureFile === "string" ? src.textureFile.trim() : defaults.textureFile;
    layer.fitMode = VALID_FIT_MODES.has(src.fitMode) ? src.fitMode : defaults.fitMode;
    layer.width = clamp(toFiniteNumber(src.width, defaults.width), 8, 800);
    layer.height = clamp(toFiniteNumber(src.height, defaults.height), 8, 800);
    layer.rotationSpeed = clamp(toFiniteNumber(src.rotationSpeed, defaults.rotationSpeed), -15, 15);
    layer.scaleStart = clamp(toFiniteNumber(src.scaleStart, defaults.scaleStart), 0.05, 8);
    layer.scaleEnd = clamp(toFiniteNumber(src.scaleEnd, defaults.scaleEnd), 0.05, 8);
    layer.pulseAmount = clamp(toFiniteNumber(src.pulseAmount, defaults.pulseAmount), 0, 0.8);
    layer.scrollX = clamp(toFiniteNumber(src.scrollX, defaults.scrollX), -10, 10);
    layer.scrollY = clamp(toFiniteNumber(src.scrollY, defaults.scrollY), -10, 10);
    layer.tint = typeof src.tint === "string" ? src.tint.trim() : defaults.tint;
    layer.spriteCols = Math.round(clamp(toFiniteNumber(src.spriteCols, defaults.spriteCols), 1, 32));
    layer.spriteRows = Math.round(clamp(toFiniteNumber(src.spriteRows, defaults.spriteRows), 1, 32));
    layer.spriteFps = clamp(toFiniteNumber(src.spriteFps, defaults.spriteFps), 0.1, 60);
  }

  return layer;
}

function normalizeTextLayer(raw, index = 0) {
  const src = raw && typeof raw === "object" ? raw : {};
  const defaults = createDefaultTextLayer();
  return {
    id: src.id ? String(src.id) : `${defaults.id}-${index}`,
    name: src.name !== undefined ? String(src.name) : defaults.name,
    enabled: src.enabled === true,
    alwaysShow: src.alwaysShow === true,
    text: src.text !== undefined ? String(src.text) : defaults.text,
    preset: TEXT_PRESETS.includes(src.preset) ? src.preset : defaults.preset,
    anchor: VALID_TEXT_ANCHORS.has(src.anchor) ? src.anchor : defaults.anchor,
    offsetX: clamp(toFiniteNumber(src.offsetX, defaults.offsetX), -600, 600),
    offsetY: clamp(toFiniteNumber(src.offsetY, defaults.offsetY), -600, 600),
    delay: Math.max(0, toFiniteNumber(src.delay, defaults.delay)),
    duration: Math.max(100, toFiniteNumber(src.duration, defaults.duration)),
    fadeIn: Math.max(0, toFiniteNumber(src.fadeIn, defaults.fadeIn)),
    fadeOut: Math.max(0, toFiniteNumber(src.fadeOut, defaults.fadeOut)),
    fontFamily: typeof src.fontFamily === "string" && src.fontFamily.trim() ? src.fontFamily.trim() : defaults.fontFamily,
    fontSize: clamp(toFiniteNumber(src.fontSize, defaults.fontSize), 8, 96),
    fontWeight: src.fontWeight !== undefined ? String(src.fontWeight) : defaults.fontWeight,
    color: typeof src.color === "string" && src.color.trim() ? src.color.trim() : defaults.color,
    strokeColor:
      typeof src.strokeColor === "string" && src.strokeColor.trim() ? src.strokeColor.trim() : defaults.strokeColor,
    strokeWidth: clamp(toFiniteNumber(src.strokeWidth, defaults.strokeWidth), 0, 16),
    glowColor: typeof src.glowColor === "string" && src.glowColor.trim() ? src.glowColor.trim() : defaults.glowColor,
    glowBlur: clamp(toFiniteNumber(src.glowBlur, defaults.glowBlur), 0, 48),
    letterSpacing: clamp(toFiniteNumber(src.letterSpacing, defaults.letterSpacing), -4, 24),
    floatDistance: clamp(toFiniteNumber(src.floatDistance, defaults.floatDistance), -240, 240),
    intensity: clamp(toFiniteNumber(src.intensity, defaults.intensity), 0, 4)
  };
}

function normalizeButton(raw, index = 0) {
  const src = raw && typeof raw === "object" ? raw : {};
  const action = VALID_BUTTON_ACTIONS.has(src.action) ? src.action : "triggerEvent";
  const btn = {
    id: src.id ? String(src.id) : `btn-${index + 1}`,
    label: src.label !== undefined ? String(src.label) : "Action",
    action,
    style: VALID_BUTTON_STYLES.has(src.style) ? src.style : "primary",
    gmOnly: Boolean(src.gmOnly)
  };
  if (src.eventName !== undefined && String(src.eventName).trim()) {
    btn.eventName = String(src.eventName).trim();
  }
  return btn;
}

function normalizeChatConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const body = Array.isArray(src.body)
    ? src.body.map((line) => String(line ?? ""))
    : typeof src.body === "string" && src.body.length > 0
      ? src.body.split(/\r?\n/)
      : [];
  return {
    enabled: src.enabled === true,
    title: src.title !== undefined ? String(src.title) : "",
    accentColor: typeof src.accentColor === "string" && src.accentColor.trim() ? src.accentColor.trim() : "#39ff88",
    icon: typeof src.icon === "string" ? src.icon.trim() : "",
    textEffect: CHAT_TEXT_EFFECTS.includes(src.textEffect) ? src.textEffect : "none",
    body,
    buttons: Array.isArray(src.buttons) ? src.buttons.map((b, i) => normalizeButton(b, i)) : []
  };
}

export function normalizeSpell(raw) {
  const src = raw && typeof raw === "object" ? cloneJson(raw) : {};
  const id = sanitizeId(src.id || src.name, "custom-spell");
  const name = typeof src.name === "string" && src.name.trim() ? src.name.trim() : id;
  const level = Math.round(clamp(toFiniteNumber(src.level, src.mechanics?.baseLevel ?? 1), 0, 9));

  const mSrc = src.mechanics && typeof src.mechanics === "object" ? src.mechanics : {};
  const dtSrc = mSrc.damageTransfer && typeof mSrc.damageTransfer === "object" ? mSrc.damageTransfer : {};
  const aoeSrc = mSrc.aoe && typeof mSrc.aoe === "object" ? mSrc.aoe : {};
  const diceSrc = mSrc.dice && typeof mSrc.dice === "object" ? mSrc.dice : {};
  const saveSrc = mSrc.save && typeof mSrc.save === "object" ? mSrc.save : {};
  const ffSrc = mSrc.friendlyFire && typeof mSrc.friendlyFire === "object" ? mSrc.friendlyFire : {};
  const compSrc = mSrc.components && typeof mSrc.components === "object" ? mSrc.components : {};
  const atkSrc = mSrc.attackRoll && typeof mSrc.attackRoll === "object" ? mSrc.attackRoll : {};
  const healSrc = mSrc.healing && typeof mSrc.healing === "object" ? mSrc.healing : {};
  const ovSrc = mSrc.overlayColors && typeof mSrc.overlayColors === "object" ? mSrc.overlayColors : {};
  const ppSrc = mSrc.phrasePool && typeof mSrc.phrasePool === "object" ? mSrc.phrasePool : {};
  const seSrc = mSrc.statusEffect && typeof mSrc.statusEffect === "object" ? mSrc.statusEffect : {};
  const mhSrc = mSrc.multiHit && typeof mSrc.multiHit === "object" ? mSrc.multiHit : {};

  const defaultDamageType =
    typeof mSrc.damageType === "string" && mSrc.damageType.trim() ? mSrc.damageType.trim() : "force";

  const mechanics = {
    preset: VALID_PRESETS.has(mSrc.preset) ? mSrc.preset : "custom",
    baseLevel: Math.round(clamp(toFiniteNumber(mSrc.baseLevel, level), 0, 9)),
    upcastBaseTargets: Math.max(0, Math.round(toFiniteNumber(mSrc.upcastBaseTargets, 1))),
    upcastStepLevels: Math.max(1, Math.round(toFiniteNumber(mSrc.upcastStepLevels, 1))),
    upcastExtraTargets: Math.max(0, Math.round(toFiniteNumber(mSrc.upcastExtraTargets, 0))),
    durationSeconds: Math.max(0, toFiniteNumber(mSrc.durationSeconds, 0)),
    durationRounds: Math.max(0, Math.round(toFiniteNumber(mSrc.durationRounds, 0))),
    concentration: Boolean(mSrc.concentration),
    trackLineOfSight: Boolean(mSrc.trackLineOfSight),
    castingTime: VALID_CASTING_TIMES.has(mSrc.castingTime) ? mSrc.castingTime : "action",
    components: {
      verbal: compSrc.verbal !== false,
      somatic: compSrc.somatic !== false,
      material: Boolean(compSrc.material),
      materialText: typeof compSrc.materialText === "string" ? compSrc.materialText.trim() : ""
    },
    attackRoll: {
      enabled: Boolean(atkSrc.enabled),
      type: VALID_ATTACK_TYPES.has(atkSrc.type) ? atkSrc.type : "ranged",
      bonus: Math.round(clamp(toFiniteNumber(atkSrc.bonus, 7), -10, 30))
    },
    healing: {
      enabled: Boolean(healSrc.enabled)
    },
    acBonus: Math.round(clamp(toFiniteNumber(mSrc.acBonus, 0), -10, 20)),
    autoHit: Boolean(mSrc.autoHit),
    applyDisadvantageOnFail: Boolean(mSrc.applyDisadvantageOnFail),
    phrasePool: {
      enabled: Boolean(ppSrc.enabled),
      phrases: Array.isArray(ppSrc.phrases)
        ? ppSrc.phrases.map((p) => String(p ?? "").trim()).filter((p) => p.length > 0)
        : [],
      avoidRepeat: ppSrc.avoidRepeat !== false
    },
    statusEffect: {
      enabled: Boolean(seSrc.enabled),
      id: typeof seSrc.id === "string" ? seSrc.id.trim().toLowerCase() : "",
      label: typeof seSrc.label === "string" ? seSrc.label.trim() : "",
      foundryStatusId: typeof seSrc.foundryStatusId === "string" ? seSrc.foundryStatusId.trim().toLowerCase() : "",
      applyOn: VALID_STATUS_APPLY_ON.has(seSrc.applyOn) ? seSrc.applyOn : "fail",
      repeatSaveEndOfTurn: Boolean(seSrc.repeatSaveEndOfTurn),
      repeatSaveAbility: VALID_SAVE_ABILITIES.has(seSrc.repeatSaveAbility) ? seSrc.repeatSaveAbility : "wis",
      persistVisualUntilBreak: seSrc.persistVisualUntilBreak !== false
    },
    multiHit: {
      enabled: Boolean(mhSrc.enabled),
      allowDuplicateTargets: mhSrc.allowDuplicateTargets !== false,
      unitLabel: typeof mhSrc.unitLabel === "string" && mhSrc.unitLabel.trim() ? mhSrc.unitLabel.trim() : "missile",
      rollMode: VALID_MULTI_HIT_MODES.has(mhSrc.rollMode) ? mhSrc.rollMode : "perHit",
      staggerMs: Math.round(clamp(toFiniteNumber(mhSrc.staggerMs, 120), 0, 1000)),
      arcSpread: Math.round(clamp(toFiniteNumber(mhSrc.arcSpread, 55), 0, 200))
    },
    targetFilter: VALID_TARGET_FILTERS.has(mSrc.targetFilter) ? mSrc.targetFilter : "any",
    overlayColors: {
      losBlockedColor:
        typeof ovSrc.losBlockedColor === "string" && ovSrc.losBlockedColor.trim()
          ? ovSrc.losBlockedColor.trim()
          : "#ff6b2b",
      rangeRingColor:
        typeof ovSrc.rangeRingColor === "string" && ovSrc.rangeRingColor.trim()
          ? ovSrc.rangeRingColor.trim()
          : "#38bdf8",
      targetPickColor:
        typeof ovSrc.targetPickColor === "string" && ovSrc.targetPickColor.trim()
          ? ovSrc.targetPickColor.trim()
          : "#39ff88"
    },
    rangeFt: clamp(toFiniteNumber(mSrc.rangeFt, 60), 0, 1000),
    aoe: {
      enabled: Boolean(aoeSrc.enabled),
      shape: VALID_AOE_SHAPES.has(aoeSrc.shape) ? aoeSrc.shape : "sphere",
      sizeFt: clamp(toFiniteNumber(aoeSrc.sizeFt, 20), 5, 300),
      widthFt: clamp(toFiniteNumber(aoeSrc.widthFt, 5), 5, 120),
      color: typeof aoeSrc.color === "string" && aoeSrc.color.trim() ? aoeSrc.color.trim() : "#ff6a1a"
    },
    dice: {
      enabled: Boolean(diceSrc.enabled),
      formula: typeof diceSrc.formula === "string" ? diceSrc.formula.trim() : "",
      upcastDice: typeof diceSrc.upcastDice === "string" ? diceSrc.upcastDice.trim() : "",
      upcastStepLevels: Math.max(1, Math.round(toFiniteNumber(diceSrc.upcastStepLevels, 1))),
      damageType:
        typeof diceSrc.damageType === "string" && diceSrc.damageType.trim()
          ? diceSrc.damageType.trim()
          : defaultDamageType,
      bonus: Math.round(clamp(toFiniteNumber(diceSrc.bonus, 0), -100, 200))
    },
    save: {
      enabled: Boolean(saveSrc.enabled),
      ability: VALID_SAVE_ABILITIES.has(saveSrc.ability) ? saveSrc.ability : "dex",
      halfOnSave: Boolean(saveSrc.halfOnSave),
      defaultDc: Math.round(clamp(toFiniteNumber(saveSrc.defaultDc, 14), 1, 35))
    },
    friendlyFire: {
      allowSculptSpells: Boolean(ffSrc.allowSculptSpells),
      allowCarefulSpell: Boolean(ffSrc.allowCarefulSpell)
    },
    damageTransfer: {
      enabled: Boolean(dtSrc.enabled),
      percent: clamp(toFiniteNumber(dtSrc.percent, 0), 0, 200),
      damageType: typeof dtSrc.damageType === "string" && dtSrc.damageType.trim() ? dtSrc.damageType.trim() : "necrotic",
      requireDmApproval: dtSrc.requireDmApproval !== false
    },
    defaultDamage: Math.max(0, toFiniteNumber(mSrc.defaultDamage, 0)),
    damageType: defaultDamageType,
    customHook: typeof mSrc.customHook === "string" ? mSrc.customHook.trim() : ""
  };

  const rawEvents = src.events && typeof src.events === "object" ? src.events : {};
  const events = {};
  const keys = new Set([...EVENT_NAMES, ...Object.keys(rawEvents)]);

  for (const key of keys) {
    const evSrc = rawEvents[key] && typeof rawEvents[key] === "object" ? rawEvents[key] : {};
    events[key] = {
      visuals: Array.isArray(evSrc.visuals) ? evSrc.visuals.map((v, i) => normalizeVisualLayer(v, i)) : [],
      texts: Array.isArray(evSrc.texts) ? evSrc.texts.map((t, i) => normalizeTextLayer(t, i)) : [],
      chat: normalizeChatConfig(evSrc.chat)
    };
  }

  return {
    id,
    name,
    aliases: toStringArray(src.aliases),
    school: typeof src.school === "string" && src.school.trim() ? src.school.trim().toLowerCase() : "evocation",
    level,
    description: typeof src.description === "string" ? src.description : "",
    mechanics,
    events
  };
}

export function validateSpell(spell) {
  const errors = [];
  if (!spell || typeof spell !== "object") {
    return { valid: false, errors: ["Spell must be an object."] };
  }

  if (!spell.id || typeof spell.id !== "string" || !/^[a-z0-9][a-z0-9-_]*$/.test(spell.id)) {
    errors.push("Spell id must match /^[a-z0-9][a-z0-9-_]*$/.");
  }
  if (!spell.name || typeof spell.name !== "string" || !spell.name.trim()) {
    errors.push("Spell name is required.");
  }
  if (!Array.isArray(spell.aliases)) {
    errors.push("Spell aliases must be an array of strings.");
  }
  if (typeof spell.level !== "number" || spell.level < 0 || spell.level > 9) {
    errors.push("Spell level must be between 0 and 9.");
  }

  const m = spell.mechanics;
  if (!m || typeof m !== "object") {
    errors.push("Spell mechanics object is required.");
  } else {
    if (!VALID_PRESETS.has(m.preset)) {
      errors.push(`Invalid mechanics.preset: ${m.preset}`);
    }
    if (m.upcastStepLevels < 1) {
      errors.push("mechanics.upcastStepLevels must be at least 1.");
    }
    if (m.rangeFt !== undefined && (typeof m.rangeFt !== "number" || !Number.isFinite(m.rangeFt) || m.rangeFt < 0)) {
      errors.push("mechanics.rangeFt must be a non-negative number.");
    }
    if (m.aoe !== undefined) {
      if (!m.aoe || typeof m.aoe !== "object") {
        errors.push("mechanics.aoe must be an object.");
      } else {
        if (!VALID_AOE_SHAPES.has(m.aoe.shape)) {
          errors.push(`Invalid mechanics.aoe.shape: ${m.aoe.shape}`);
        }
        if (typeof m.aoe.sizeFt !== "number" || !Number.isFinite(m.aoe.sizeFt) || m.aoe.sizeFt < 0) {
          errors.push("mechanics.aoe.sizeFt must be a non-negative number.");
        }
        if (typeof m.aoe.widthFt !== "number" || !Number.isFinite(m.aoe.widthFt) || m.aoe.widthFt < 0) {
          errors.push("mechanics.aoe.widthFt must be a non-negative number.");
        }
      }
    }
    if (m.dice !== undefined) {
      if (!m.dice || typeof m.dice !== "object") {
        errors.push("mechanics.dice must be an object.");
      } else if (m.dice.upcastStepLevels < 1) {
        errors.push("mechanics.dice.upcastStepLevels must be at least 1.");
      }
    }
    if (m.save !== undefined) {
      if (!m.save || typeof m.save !== "object") {
        errors.push("mechanics.save must be an object.");
      } else if (!VALID_SAVE_ABILITIES.has(m.save.ability)) {
        errors.push(`Invalid mechanics.save.ability: ${m.save.ability}`);
      }
    }
    if (m.friendlyFire !== undefined && (!m.friendlyFire || typeof m.friendlyFire !== "object")) {
      errors.push("mechanics.friendlyFire must be an object.");
    }
    if (m.castingTime !== undefined && !VALID_CASTING_TIMES.has(m.castingTime)) {
      errors.push(`Invalid mechanics.castingTime: ${m.castingTime}`);
    }
    if (m.components !== undefined && (!m.components || typeof m.components !== "object")) {
      errors.push("mechanics.components must be an object.");
    }
    if (m.attackRoll !== undefined) {
      if (!m.attackRoll || typeof m.attackRoll !== "object") {
        errors.push("mechanics.attackRoll must be an object.");
      } else if (!VALID_ATTACK_TYPES.has(m.attackRoll.type)) {
        errors.push(`Invalid mechanics.attackRoll.type: ${m.attackRoll.type}`);
      }
    }
    if (m.healing !== undefined && (!m.healing || typeof m.healing !== "object")) {
      errors.push("mechanics.healing must be an object.");
    }
    if (m.targetFilter !== undefined && !VALID_TARGET_FILTERS.has(m.targetFilter)) {
      errors.push(`Invalid mechanics.targetFilter: ${m.targetFilter}`);
    }
    if (m.overlayColors !== undefined && (!m.overlayColors || typeof m.overlayColors !== "object")) {
      errors.push("mechanics.overlayColors must be an object.");
    }
    if (m.phrasePool !== undefined) {
      if (!m.phrasePool || typeof m.phrasePool !== "object") {
        errors.push("mechanics.phrasePool must be an object.");
      } else if (!Array.isArray(m.phrasePool.phrases)) {
        errors.push("mechanics.phrasePool.phrases must be an array of strings.");
      }
    }
    if (m.statusEffect !== undefined) {
      if (!m.statusEffect || typeof m.statusEffect !== "object") {
        errors.push("mechanics.statusEffect must be an object.");
      } else {
        if (!VALID_STATUS_APPLY_ON.has(m.statusEffect.applyOn)) {
          errors.push(`Invalid mechanics.statusEffect.applyOn: ${m.statusEffect.applyOn}`);
        }
        if (!VALID_SAVE_ABILITIES.has(m.statusEffect.repeatSaveAbility)) {
          errors.push(`Invalid mechanics.statusEffect.repeatSaveAbility: ${m.statusEffect.repeatSaveAbility}`);
        }
      }
    }
    if (m.multiHit !== undefined) {
      if (!m.multiHit || typeof m.multiHit !== "object") {
        errors.push("mechanics.multiHit must be an object.");
      } else if (!VALID_MULTI_HIT_MODES.has(m.multiHit.rollMode)) {
        errors.push(`Invalid mechanics.multiHit.rollMode: ${m.multiHit.rollMode}`);
      }
    }
    if (!m.damageTransfer || typeof m.damageTransfer !== "object") {
      errors.push("mechanics.damageTransfer object is required.");
    }
  }

  if (!spell.events || typeof spell.events !== "object") {
    errors.push("Spell events object is required.");
  } else {
    for (const [evName, ev] of Object.entries(spell.events)) {
      if (!ev || typeof ev !== "object") {
        errors.push(`Event "${evName}" must be an object.`);
        continue;
      }
      if (!Array.isArray(ev.visuals)) {
        errors.push(`Event "${evName}".visuals must be an array.`);
      } else {
        ev.visuals.forEach((v, idx) => {
          if (!VISUAL_TYPES.includes(v?.type)) {
            errors.push(`Event "${evName}".visuals[${idx}] has invalid type "${v?.type}".`);
          }
          if (v?.type === "texture" && !v.textureFile) {
            errors.push(`Event "${evName}".visuals[${idx}] texture layer is missing textureFile.`);
          }
        });
      }
      if (!Array.isArray(ev.texts)) {
        errors.push(`Event "${evName}".texts must be an array.`);
      } else {
        ev.texts.forEach((t, idx) => {
          if (!TEXT_PRESETS.includes(t?.preset)) {
            errors.push(`Event "${evName}".texts[${idx}] has invalid preset "${t?.preset}".`);
          }
        });
      }
      if (!ev.chat || typeof ev.chat !== "object") {
        errors.push(`Event "${evName}".chat must be an object.`);
      } else {
        if (!CHAT_TEXT_EFFECTS.includes(ev.chat.textEffect)) {
          errors.push(`Event "${evName}".chat has invalid textEffect "${ev.chat.textEffect}".`);
        }
        if (Array.isArray(ev.chat.buttons)) {
          ev.chat.buttons.forEach((b, idx) => {
            if (!VALID_BUTTON_ACTIONS.has(b?.action)) {
              errors.push(`Event "${evName}".chat.buttons[${idx}] has invalid action "${b?.action}".`);
            }
            if (!VALID_BUTTON_STYLES.has(b?.style)) {
              errors.push(`Event "${evName}".chat.buttons[${idx}] has invalid style "${b?.style}".`);
            }
          });
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function calculateMaxTargets(mechanics, castLevel) {
  const m = mechanics && typeof mechanics === "object" ? mechanics : {};
  const baseLevel = toFiniteNumber(m.baseLevel, 1);
  const effectiveLevel = Number.isFinite(Number(castLevel)) ? Number(castLevel) : baseLevel;
  const baseTargets = Math.max(0, Math.round(toFiniteNumber(m.upcastBaseTargets, 1)));
  const stepLevels = Math.max(1, Math.round(toFiniteNumber(m.upcastStepLevels, 1)));
  const extraTargets = Math.max(0, Math.round(toFiniteNumber(m.upcastExtraTargets, 0)));

  if (effectiveLevel <= baseLevel || extraTargets === 0) {
    return baseTargets;
  }
  const steps = Math.floor((effectiveLevel - baseLevel) / stepLevels);
  return baseTargets + steps * extraTargets;
}

export function calculateTransferDamage(mechanics, incomingDamage) {
  const m = mechanics && typeof mechanics === "object" ? mechanics : {};
  const dt = m.damageTransfer && typeof m.damageTransfer === "object" ? m.damageTransfer : {};
  if (!dt.enabled) return 0;
  const dmg = Number(incomingDamage);
  if (!Number.isFinite(dmg) || dmg <= 0) return 0;
  const percent = clamp(toFiniteNumber(dt.percent, 0), 0, 200);
  if (percent <= 0) return 0;
  return Math.max(0, Math.floor((dmg * percent) / 100));
}

export function isSelfTargetSpell(spell) {
  return spell?.mechanics?.targetFilter === "self";
}

export function isSaveOnlyEffectSpell(spell) {
  const m = spell?.mechanics;
  if (!m || typeof m !== "object") return false;
  return Boolean(
    m?.save?.enabled &&
    !m?.dice?.enabled &&
    (m?.statusEffect?.enabled || m?.damageTransfer?.enabled)
  );
}

export function isMultiHitSpell(spell) {
  return Boolean(spell?.mechanics?.multiHit?.enabled);
}

export function calculateHitCount(mechanics, castLevel) {
  return calculateMaxTargets(mechanics, castLevel);
}
