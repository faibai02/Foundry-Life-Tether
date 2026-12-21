# Spell Forge — Animated Spell Library for Foundry VTT (D&D 5e)

[![Release Creation](https://github.com/faibai02/Foundry-Life-Tether/actions/workflows/release.yml/badge.svg)](https://github.com/faibai02/Foundry-Life-Tether/actions/workflows/release.yml)
[![Foundry VTT](https://img.shields.io/badge/Foundry%20VTT-v11%20%7C%20v12-orange)](https://foundryvtt.com)

A zero-dependency, pure-code animated spell library for Foundry VTT v11/v12 and D&D 5e. All visual effects, text animations, and interactive chat cards run natively using HTML5 Canvas2D, CSS, and SVG. No Sequencer, JB2A, Midi-QOL, or npm packages are required.

The module keeps the ID `life-tether-spell` so existing Foundry worlds auto-update via the same manifest URL.

---

## Key Features

- **Zero External Dependencies**: Pure ES Modules, HTML5 Canvas2D, CSS keyframes, and inline SVG.
- **Native Foundry VTT + D&D 5e Hooks**: Supports both D&D 5e v3.x (`dnd5e.useItem`) and v4.x (`dnd5e.postUseActivity`), native `ActiveEffect` documents, `game.socket` multi-client sync, `dnd5e.preApplyDamage` / `dnd5e.applyDamage`, and `CONFIG.Canvas.polygonBackends.sight` line-of-sight checks.
- **Canvas Overlay Sync**: A transparent `pointer-events: none` canvas (`#spell-forge-canvas`) tracks `canvas.stage.worldTransform` and `devicePixelRatio` every frame so beams, projectiles, auras, and optional text animations stay locked to token centers while panning or zooming.
- **Battlemap Text Default OFF**: Floating canvas text layers are disabled by default at both world and client scope, and can be toggled on globally, per client, or per spell inside the in-Foundry Spell Forge Manager.
- **In-Foundry Spell Forge Manager UI**: Accessible from the Token Controls toolbar (`Spell Forge Manager`) or Module Settings (`Open Spell Forge`), allowing GMs to manage world settings and per-spell overrides, and players to tune personal preferences, search spells, Quick Cast, or Test FX.
- **Interactive Range Ring, Cursor AoE & Numbered Multi-Target Picking**: AoE spells draw a dashed spell range ring, glowing `sphere`/`cone`/`line`/`cube` templates, and live enemy vs ally highlights. Non-AoE multi-target spells (such as upcast `Life Tether` or `Chain Lightning`) launch an explicit on-canvas numbered target picker (`1`, `2`, `3`, ...) with a floating `Confirm Cast (Enter)` / `Clear` / `Cancel (Esc)` HUD bar.
- **Dice Rolling, Friendly-Fire Protection & DM Resolution Card**: Native cast dialog supports upcast formula scaling, Save DC editing, Selected Targets review checklists, and automatic detection of **Sculpt Spells** (allies take **0 damage**, pre-marked `SCULPTED (0 dmg)` and hard-guarded against accidental damage) and **Careful Spell** (allies auto-save for half damage) with ally protection caps. Rolling evaluates native Foundry `Roll` dice and posts an interactive DM Resolution Card with full DM save roll details (`saveRollDetail`), `Roll Save`, `Roll All Saves`, `Full`/`Half`/`Skip`, and `Apply All Damage` buttons.
- **Persistent Effect Restoration**: Re-attaches persistent beams and auras automatically on `canvasReady` by inspecting `ActiveEffect` flags on scene tokens.
- **Interactive GM Chat Cards**: Damage transfer approval, effect breaking, and line-of-sight override buttons with automatic GM-only enforcement.
- **Local Spell Forge Studio & Playtest Table**: Browser-based visual editor (`http://127.0.0.1:4173`) and dedicated distraction-free **Playtest Table** (`http://127.0.0.1:4173/playtest.html`) styled in a calm warm ivory/oat/ink editorial theme (zero external CDNs or drop shadows) with a 7-token skirmish roster, bottom Spell Hotbar, Event Pill Tabs with live counts, and synchronized side-by-side **DM Chat** and **Player Chat** columns.
- **GM-Delegated Socket RPC & Player-Safe Cards**: Non-GM clients safely delegate ActiveEffect creation/deletion and chat card updates to the active GM over `game.socket` (`module.life-tether-spell`). Non-GM clients automatically re-render resolution, concentration, and attack cards in player view inside `renderChatMessage` so hidden NPC roll math is never leaked.
- **Per-Event & Live LoS Blocked Colors**: Configure per-event colors (`Cast`, `Damage`, `LoS Lost`, `LoS Clear`, `End`) plus state/overlay colors (`losBlockedColor`, `rangeRingColor`, `targetPickColor`). Persistent tethers dynamically recolor across clients when line of sight is blocked and restore immediately when cleared or allowed.
- **Unified Status Effects & End-of-Turn Repeat Saves**: Save-only condition spells (`Hold Person` Paralyzed, `Web` Restrained, `Life Tether` Tethered) attach real Foundry `ActiveEffect` statuses and per-target persistent visuals only on failed saves. End-of-turn repeat save cards (`rollBreakSave`) and GM `Remove` (`removeTargetStatus`) clear only the freed target's effect and animation while leaving other affected targets restrained or paralyzed.
- **Target Filters & Self-Centered AoE**: Multi-target picking respects `targetFilter` (`enemy`, `ally`, `any`), allowing ally buffs/heals (`Bless`, `Haste`, `Healing Word`, `Cure Wounds`) to target allies including the caster. Only `targetFilter: "self"` spells (`Arcane Shield`, `Spirit Guardians`) default to self, and `Spirit Guardians` centers its 15 ft sphere directly on the caster.
- **Multi-Hit / Charge Allocation (`mechanics.multiHit`)**: Multi-hit spells (`Magic Missile`, `Scorching Ray`, `Eldritch Blast`) allow click-to-stack target allocation (`x1`, `x2`, `x3` badges, `Shift`/Right-click token to remove), `- / +` steppers and `+ Add Target` in the Cast & Roll dialog, `perHit` vs `singleShared` (RAW 5e) roll modes, staggered fanning projectile/beam animations (`delayOffsetMs`, `arcOffsetPx`), and unified Resolution Cards with `xN` pills and per-ray `HIT`/`CRIT`/`MISS` chips.
- **Thrown Phrase Pool & Vicious Mockery**: Spells can define `mechanics.phrasePool` (`enabled`, `avoidRepeat`, `phrases[]`) and a `throw` text animation layer with `alwaysShow: true` (bypassing global `Text FX: OFF`). The Cast & Roll dialog offers live phrase editing and 1-click **Reroll**, syncs the chosen phrase over `game.socket`, and applies a 1-round Disadvantage `ActiveEffect` when `applyDisadvantageOnFail` triggers on a failed save.
- **Runtime Diagnostics**: Call `SpellForge.runDiagnostics()` (or click **Run Diagnostics** in the in-Foundry Spell Forge Manager) to check module/socket flags, spell library count, overlay attachment, `worldTransform`, settings API, and D&D 5e system detection.

---

## Included 19-Spell D&D 5e SRD Library

| Spell ID | Name | Summary |
| --- | --- | --- |
| `life-tether` | Life Tether | Level 2 (Conc) persistent necrotic beam, upcast target limits, 50% damage transfer with DM approval and crimson surge pulse, and wall line-of-sight alerts. |
| `fireball` | Fireball | Level 3 20 ft Sphere (`8d6` fire, DEX half), curved projectile, radial shockwave burst, Sculpt Spells / Careful Spell support. |
| `arcane-shield` | Arcane Shield | Level 1 Reaction self aura (`+5 AC`), rotating cyan/indigo rune circle (`rune-circle.svg`). |
| `chain-lightning` | Chain Lightning | Level 6 multi-target branching electric arcs (`10d8` lightning, DEX half). |
| `bless` | Bless | Level 1 (Conc) ally radiant buff aura (Pick 3+). |
| `hold-person` | Hold Person | Level 2 (Conc) WIS save paralyzing rings (Pick 1+ enemy). |
| `witch-bolt` | Witch Bolt | Level 1 (Conc) spell attack (`1d12` lightning) with persistent crackling tether. |
| `magic-missile` | Magic Missile | Level 1 auto-hit homing force projectiles (Pick 3+, `1d4+1` each). |
| `guiding-bolt` | Guiding Bolt | Level 1 spell attack (`4d6` radiant) projectile and burst. |
| `healing-word` | Healing Word | Level 1 Bonus Action ranged ally heal (`1d4+4`). |
| `cure-wounds` | Cure Wounds | Level 1 touch ally heal (`1d8+4`). |
| `cone-of-cold` | Cone of Cold | Level 5 60 ft Cone (`8d8` cold, CON half) with Sculpt/Careful support. |
| `lightning-bolt` | Lightning Bolt | Level 3 100 ft Line (`8d6` lightning, DEX half) with Sculpt/Careful support. |
| `spirit-guardians` | Spirit Guardians | Level 3 (Conc) 15 ft Sphere orbiting radiant aura (`3d8`, WIS half). |
| `web` | Web | Level 2 (Conc) 20 ft Cube restrained web field (DEX save). |
| `haste` | Haste | Level 3 (Conc) ally temporal speed aura (`+2 AC`). |
| `vicious-mockery` | Vicious Mockery | Cantrip psychic insult (`1d4` scaling by tier, WIS save) with `throw` text animation, editable Thrown Phrase Pool, Reroll dialog, and 1-round Disadvantage ActiveEffect on failed saves. |
| `scorching-ray` | Scorching Ray | Level 2 multi-hit ranged spell attack (`3` rays + `1`/level, `2d6` fire each) with click-to-stack allocation, staggered curved projectiles, and per-ray `HIT`/`CRIT`/`MISS` chips. |
| `eldritch-blast` | Eldritch Blast | Cantrip multi-hit ranged spell attack (`1..4` beams by tier, `1d10` force each) with click-to-stack allocation, staggered violet-magenta beams, and per-beam attack chips. |

---

## 5e Rules & Playtest Table Features

- **Concentration Enforcement**: Each caster may maintain only one active Concentration spell at a time; casting a second automatically drops the first and stops its persistent visuals. Taking damage while concentrating posts a **Concentration Check** card (`DC = max(10, floor(damage / 2))`) with an interactive `Roll Concentration Save` button that breaks Concentration automatically on failure.
- **Attack Rolls & Healing**: Spell attacks (such as `Guiding Bolt` and `Witch Bolt`) roll `1d20 + bonus` against target AC, double damage dice on Nat 20 crits, and post an interactive Attack Card (`Apply Damage`). Healing spells (`Healing Word`, `Cure Wounds`) restore HP up to `hp.max`.
- **DM Monster Basic Attacks**: In the Playtest Table (`http://127.0.0.1:4173/playtest.html`), clicking any monster token (`Goblin`, `Orc`, `Bandit`, `Skeleton`) switches the bottom action bar into **DM Monster Control Mode** with that monster's authentic 5e melee and ranged attacks.
- **Initiative Tracker**: The Playtest Table includes a lightweight Initiative bar (`Roll Initiative`, ordered turn chips, `Next Turn`) that tracks rounds while still letting you click any token freely.

---

## Installation in Foundry VTT

### Option 1: Manifest URL (Recommended)

1. Open Foundry VTT and go to **Add-on Modules**.
2. Click **Install Module**.
3. Paste the manifest URL:
   ```text
   https://raw.githubusercontent.com/faibai02/Foundry-Life-Tether/main/module.json
   ```
4. Click **Install**.
5. Enable **Spell Forge — Animated Spell Library** in your world's module settings.

### Option 2: Manual ZIP Install

1. Export `life-tether-spell.zip` from the latest GitHub Release or from Local Spell Forge Studio.
2. Extract the `life-tether-spell` folder into your Foundry `Data/modules/` directory.
3. Restart Foundry or refresh the Setup screen and enable the module in your world.

---

## Local Spell Forge Studio

The repository includes a zero-dependency local web studio served by Node.js built-ins.

### Starting the Studio

- **Windows**: double-click `start-studio.bat`
- **Command line (any OS)**:
  ```text
  node studio/server.mjs
  ```
- Open `http://127.0.0.1:4173` in your browser.

Inside the studio you can:
- Edit spell metadata, mechanics, upcasting rules, damage transfer settings, and line-of-sight tracking.
- Compose visual layers (`beam`, `projectile`, `burst`, `aura`, `cone`, `slash`, `texture`), text layers, and interactive chat cards.
- Scrub the deterministic preview timeline and inspect how effects look on a dark battlemap grid.
- Upload or manage textures stored in `assets/textures/`.
- Configure your local Foundry module folder path and push updates directly.

Note: `studio/.studio-config.json` is listed in `.gitignore` so your machine-specific Foundry path is never committed.

---

## Adding Manual Textures

Place `.png`, `.webp`, `.svg`, `.jpg`, `.jpeg`, or `.gif` files in `assets/textures/`.

1. Drop the file into `assets/textures/` (or upload it via the Studio Texture Manager).
2. Add or edit a `texture` visual layer in a spell JSON file and set `textureFile` to the filename (for example `"rune-circle.svg"`).
3. Choose `fitMode: "anchor"` (for circles, halos, and spritesheets) or `fitMode: "stretch"` (for beams and tethers between caster and target).
4. Optional spritesheet parameters (`spriteCols`, `spriteRows`, `spriteFps`) animate grid-based textures automatically.

---

## Deploying Updates

### 1. Push to Local Foundry

In Spell Forge Studio, set your local target folder (for example `<FoundryData>/Data/modules/life-tether-spell`) and click **Push to Local Foundry**. Only Foundry runtime files (`module.json`, `README.md`, `scripts/`, `styles/`, `spells/`, `assets/`) are copied; `studio/` and `tests/` are strictly excluded.

### 2. Export a Module ZIP

Click **Export ZIP** in the studio (or request `GET /api/export/zip`) to generate a clean `life-tether-spell.zip` archive ready for manual distribution.

### 3. Publish via GitHub Tags

Push a version tag matching `v*`:

```text
git tag v1.1.0
git push origin v1.1.0
```

The GitHub Actions workflow (`.github/workflows/release.yml`) substitutes `{{version}}` in `module.json` if present, packages only the Foundry runtime directories (`scripts`, `styles`, `spells`, `assets`, `module.json`, `README.md`), excludes `studio/` and `tests/`, builds `life-tether-spell.zip`, and publishes the GitHub Release.

---

## Macro API

The module exposes its API at both `globalThis.SpellForge` and `game.modules.get("life-tether-spell").api`.

```js
// Cast a spell through the full workflow (targets, ActiveEffects, visuals, chat card)
await SpellForge.cast("life-tether", { castLevel: 4 });

// Play a single event animation directly
const caster = canvas.tokens.controlled[0];
const target = Array.from(game.user.targets)[0];
await SpellForge.playEvent("fireball", "onCast", {
  casterToken: caster,
  targetToken: target,
  chat: true
});

// Stop a persistent tagged effect across all connected clients
SpellForge.stop(`sf-life-tether-${caster.id}-${target.id}`);

// Clear all active animations
SpellForge.clearAll();

// Inspect and reload spell JSON definitions
const allSpells = SpellForge.listSpells();
const fireball = SpellForge.getSpell("fireball");
await SpellForge.reloadSpells();
```

---

## Custom Hook Plugins

For spell-specific logic beyond JSON mechanics, set `mechanics.customHook` to `true` (or a filename without `.js`) and add `scripts/hooks/<spellId>.js`. The registry loads it dynamically with graceful error handling if absent.
