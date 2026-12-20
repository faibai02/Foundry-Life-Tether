// Shared D&D 5e starter encounter roster & basic attack animation stub helper.
// Pure JS, Node.js and browser compatible (no DOM globals).

export const HERO_PRESETS = [
  {
    id: "wizard",
    name: "Wizard",
    role: "caster",
    disposition: "friendly",
    isAlly: true,
    ac: 12,
    maxHp: 45,
    initMod: 2,
    saveMod: 2,
    conSaveMod: 2,
    spellAttackBonus: 7,
    spellSaveDc: 15,
    color: "#38d9ff",
    attacks: [
      {
        id: "wiz-quarterstaff",
        name: "Quarterstaff",
        type: "melee",
        toHit: 2,
        damageFormula: "1d6",
        damageType: "bludgeoning",
        rangeFt: 5,
        color: "#cbd5e1",
        secondaryColor: "#64748b"
      },
      {
        id: "wiz-fire-bolt",
        name: "Fire Bolt",
        type: "ranged",
        toHit: 7,
        damageFormula: "2d10",
        damageType: "fire",
        rangeFt: 120,
        color: "#ff6a1a",
        secondaryColor: "#ffd86b"
      }
    ]
  },
  {
    id: "fighter",
    name: "Fighter",
    role: "ally",
    disposition: "friendly",
    isAlly: true,
    ac: 17,
    maxHp: 52,
    initMod: 2,
    saveMod: 4,
    conSaveMod: 4,
    spellAttackBonus: 0,
    spellSaveDc: 10,
    color: "#60a5fa",
    attacks: [
      {
        id: "ftr-longsword",
        name: "Longsword",
        type: "melee",
        toHit: 6,
        damageFormula: "1d8 + 4",
        damageType: "slashing",
        rangeFt: 5,
        color: "#e2e8f0",
        secondaryColor: "#38bdf8"
      },
      {
        id: "ftr-longbow",
        name: "Longbow",
        type: "ranged",
        toHit: 5,
        damageFormula: "1d8 + 3",
        damageType: "piercing",
        rangeFt: 150,
        color: "#fcd34d",
        secondaryColor: "#b45309"
      }
    ]
  },
  {
    id: "cleric",
    name: "Cleric",
    role: "ally",
    disposition: "friendly",
    isAlly: true,
    ac: 18,
    maxHp: 38,
    initMod: 1,
    saveMod: 3,
    conSaveMod: 3,
    spellAttackBonus: 6,
    spellSaveDc: 14,
    color: "#22d3ee",
    attacks: [
      {
        id: "clr-mace",
        name: "Mace",
        type: "melee",
        toHit: 4,
        damageFormula: "1d6 + 2",
        damageType: "bludgeoning",
        rangeFt: 5,
        color: "#fde68a",
        secondaryColor: "#f59e0b"
      },
      {
        id: "clr-sacred-flame",
        name: "Sacred Flame",
        type: "ranged",
        toHit: 6,
        damageFormula: "2d8",
        damageType: "radiant",
        rangeFt: 60,
        color: "#fff5b8",
        secondaryColor: "#fbbf24"
      }
    ]
  }
];

export const MONSTER_PRESETS = [
  {
    id: "goblin",
    name: "Goblin",
    role: "enemy",
    disposition: "hostile",
    isAlly: false,
    ac: 15,
    maxHp: 30,
    initMod: 2,
    saveMod: 2,
    conSaveMod: 0,
    color: "#f97316",
    attacks: [
      {
        id: "gob-scimitar",
        name: "Scimitar",
        type: "melee",
        toHit: 4,
        damageFormula: "1d6 + 2",
        damageType: "slashing",
        rangeFt: 5,
        color: "#f8fafc",
        secondaryColor: "#f97316"
      },
      {
        id: "gob-shortbow",
        name: "Shortbow",
        type: "ranged",
        toHit: 4,
        damageFormula: "1d6 + 2",
        damageType: "piercing",
        rangeFt: 80,
        color: "#fb923c",
        secondaryColor: "#c2410c"
      }
    ]
  },
  {
    id: "orc",
    name: "Orc",
    role: "enemy",
    disposition: "hostile",
    isAlly: false,
    ac: 13,
    maxHp: 42,
    initMod: 1,
    saveMod: 1,
    conSaveMod: 3,
    color: "#ef4444",
    attacks: [
      {
        id: "orc-greataxe",
        name: "Greataxe",
        type: "melee",
        toHit: 5,
        damageFormula: "1d12 + 3",
        damageType: "slashing",
        rangeFt: 5,
        color: "#fee2e2",
        secondaryColor: "#dc2626"
      },
      {
        id: "orc-javelin",
        name: "Javelin",
        type: "ranged",
        toHit: 5,
        damageFormula: "1d6 + 3",
        damageType: "piercing",
        rangeFt: 30,
        color: "#fca5a5",
        secondaryColor: "#991b1b"
      }
    ]
  },
  {
    id: "bandit",
    name: "Bandit",
    role: "enemy",
    disposition: "hostile",
    isAlly: false,
    ac: 12,
    maxHp: 28,
    initMod: 2,
    saveMod: 2,
    conSaveMod: 1,
    color: "#e11d48",
    attacks: [
      {
        id: "bnd-scimitar",
        name: "Scimitar",
        type: "melee",
        toHit: 3,
        damageFormula: "1d6 + 1",
        damageType: "slashing",
        rangeFt: 5,
        color: "#f1f5f9",
        secondaryColor: "#e11d48"
      },
      {
        id: "bnd-crossbow",
        name: "Light Crossbow",
        type: "ranged",
        toHit: 3,
        damageFormula: "1d8 + 1",
        damageType: "piercing",
        rangeFt: 80,
        color: "#fb7185",
        secondaryColor: "#9f1239"
      }
    ]
  },
  {
    id: "skeleton",
    name: "Skeleton",
    role: "enemy",
    disposition: "hostile",
    isAlly: false,
    ac: 13,
    maxHp: 24,
    initMod: 2,
    saveMod: 1,
    conSaveMod: 2,
    color: "#a855f7",
    attacks: [
      {
        id: "skl-shortsword",
        name: "Shortsword",
        type: "melee",
        toHit: 4,
        damageFormula: "1d6 + 2",
        damageType: "piercing",
        rangeFt: 5,
        color: "#f3e8ff",
        secondaryColor: "#9333ea"
      },
      {
        id: "skl-shortbow",
        name: "Shortbow",
        type: "ranged",
        toHit: 4,
        damageFormula: "1d6 + 2",
        damageType: "piercing",
        rangeFt: 80,
        color: "#d8b4fe",
        secondaryColor: "#6b21a8"
      }
    ]
  }
];

export function createAttackSpellStub(attack = {}) {
  const atk = attack && typeof attack === "object" ? attack : {};
  const isMelee = String(atk.type || "melee").toLowerCase() === "melee";
  const color = typeof atk.color === "string" && atk.color.trim() ? atk.color.trim() : isMelee ? "#f8fafc" : "#ff8c2b";
  const secondaryColor =
    typeof atk.secondaryColor === "string" && atk.secondaryColor.trim()
      ? atk.secondaryColor.trim()
      : isMelee
        ? "#ef4444"
        : "#ffd86b";
  const id = String(atk.id || "basic-attack").toLowerCase().replace(/[^a-z0-9-_]+/g, "-");
  const name = String(atk.name || (isMelee ? "Melee Attack" : "Ranged Attack"));

  const visuals = isMelee
    ? [
        {
          id: `${id}-slash`,
          name: `${name} Slash`,
          type: "slash",
          enabled: true,
          anchor: "target",
          to: "target",
          delay: 0,
          duration: 420,
          persist: false,
          fadeIn: 25,
          fadeOut: 190,
          opacity: 0.96,
          blendMode: "lighter",
          color,
          secondaryColor,
          scale: 1,
          speed: 1.35,
          seed: 911,
          zIndex: 30,
          radius: 56,
          arcDeg: 145,
          thickness: 12,
          sparks: 16,
          glow: 18
        }
      ]
    : [
        {
          id: `${id}-proj`,
          name: `${name} Projectile`,
          type: "projectile",
          enabled: true,
          anchor: "caster",
          to: "target",
          delay: 0,
          duration: 380,
          persist: false,
          fadeIn: 25,
          fadeOut: 70,
          opacity: 0.98,
          blendMode: "lighter",
          color,
          secondaryColor,
          scale: 0.85,
          speed: 1.5,
          seed: 929,
          zIndex: 28,
          radius: 10,
          trailLength: 0.38,
          arcHeight: 24,
          particles: 16,
          glow: 16
        },
        {
          id: `${id}-impact`,
          name: `${name} Impact`,
          type: "burst",
          enabled: true,
          anchor: "target",
          to: "target",
          delay: 340,
          duration: 420,
          persist: false,
          fadeIn: 20,
          fadeOut: 220,
          opacity: 0.9,
          blendMode: "lighter",
          color,
          secondaryColor,
          scale: 0.72,
          speed: 1.3,
          seed: 937,
          zIndex: 32,
          radius: 46,
          rings: 2,
          particles: 14,
          sparks: 12,
          glow: 14
        }
      ];

  return {
    id: `atk-${id}`,
    name,
    school: "evocation",
    level: 0,
    mechanics: {
      rangeFt: Number(atk.rangeFt) || (isMelee ? 5 : 80),
      damageType: atk.damageType || "slashing"
    },
    events: {
      onCast: {
        visuals,
        texts: [],
        chat: { enabled: false, title: "", accentColor: color, icon: "", textEffect: "none", body: [], buttons: [] }
      }
    }
  };
}
