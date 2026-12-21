// Right Inspector Tab 4: Spell Metadata & Mechanics Editor

import {
  calculateMaxTargets,
  AOE_SHAPES,
  SAVE_ABILITIES,
  CASTING_TIMES
} from "/scripts/shared/spell-schema.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

const SCHOOLS = [
  "Abjuration", "Conjuration", "Divination", "Enchantment",
  "Evocation", "Illusion", "Necromancy", "Transmutation"
];

const PRESETS = ["tether", "projectile", "burst", "aura", "custom"];

const DAMAGE_TYPES = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning",
  "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"
];

export function renderMechanicsEditor(container, state, callbacks) {
  const { spell, isNewSpell } = state;
  if (!spell) {
    container.innerHTML = `<div class="empty-state">Select or create a spell to configure mechanics.</div>`;
    return;
  }

  if (!spell.mechanics) spell.mechanics = {};
  const m = spell.mechanics;
  if (!m.damageTransfer) {
    m.damageTransfer = { enabled: false, percent: 50, damageType: "necrotic", requireDmApproval: true };
  }
  if (!m.aoe) {
    m.aoe = { enabled: false, shape: "sphere", sizeFt: 20, widthFt: 5, color: "#ff6a1a" };
  }
  if (!m.dice) {
    m.dice = { enabled: false, formula: "", upcastDice: "", upcastStepLevels: 1, damageType: m.damageType || "fire", bonus: 0 };
  }
  if (!m.save) {
    m.save = { enabled: false, ability: "dex", halfOnSave: true, defaultDc: 15 };
  }
  if (!m.friendlyFire) {
    m.friendlyFire = { allowSculptSpells: false, allowCarefulSpell: false };
  }
  if (!m.components) {
    m.components = { verbal: true, somatic: true, material: false, materialText: "" };
  }
  if (!m.attackRoll) {
    m.attackRoll = { enabled: false, type: "ranged", bonus: 7 };
  }
  if (!m.healing) {
    m.healing = { enabled: false };
  }
  if (!m.overlayColors) {
    m.overlayColors = { losBlockedColor: "#ff6b2b", rangeRingColor: "#38bdf8", targetPickColor: "#39ff88" };
  }
  if (!m.phrasePool) {
    m.phrasePool = { enabled: false, phrases: [], avoidRepeat: true };
  }
  if (!m.statusEffect) {
    m.statusEffect = {
      enabled: false,
      id: "",
      label: "",
      foundryStatusId: "",
      applyOn: "fail",
      repeatSaveEndOfTurn: false,
      repeatSaveAbility: "wis",
      persistVisualUntilBreak: true
    };
  }
  if (!m.multiHit) {
    m.multiHit = {
      enabled: false,
      allowDuplicateTargets: true,
      unitLabel: "missile",
      rollMode: "perHit",
      staggerMs: 120,
      arcSpread: 55
    };
  }
  const se = m.statusEffect;
  const mh = m.multiHit;
  const statusIds = ["", "paralyzed", "restrained", "blessed", "hasted", "guided", "disadvantage", "tethered", "shielded"];
  const dt = m.damageTransfer;
  const aoe = m.aoe;
  const dice = m.dice;
  const save = m.save;
  const ff = m.friendlyFire;
  const comp = m.components;
  const atk = m.attackRoll;
  const heal = m.healing;
  const ov = m.overlayColors;
  const safeHex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? v : fb);
  const castingTimes = Array.isArray(CASTING_TIMES) ? CASTING_TIMES : ["action", "bonus", "reaction", "minute"];
  const aoeShapes = Array.isArray(AOE_SHAPES) ? AOE_SHAPES : ["sphere", "cone", "line", "cube"];
  const saveAbilities = Array.isArray(SAVE_ABILITIES) ? SAVE_ABILITIES : ["str", "dex", "con", "int", "wis", "cha"];
  const aoeHex = /^#[0-9a-f]{6}$/i.test(String(aoe.color || "")) ? aoe.color : "#ff6a1a";

  function renderReadout() {
    const grid = container.querySelector("#me-upcast-readout");
    if (!grid) return;
    const baseLvl = Math.max(0, safeNum(m.baseLevel, spell.level ?? 0));
    const levels = [];
    for (let l = baseLvl; l <= 9 && levels.length < 8; l++) levels.push(l);
    grid.innerHTML = levels
      .map(
        (lvl) => `
        <div class="readout-cell">
          <span class="dim">${lvl === 0 ? "Can" : `L${lvl}`}</span>
          <strong>${calculateMaxTargets(m, lvl)}</strong>
        </div>
      `
      )
      .join("");
  }

  container.innerHTML = `
    <div class="inspector-card">
      <div class="inspector-card-title">Spell Identity</div>
      <div class="field-grid">
        <div class="field field-full">
          <label class="field-label">Spell Name</label>
          <input id="me-name" type="text" value="${escapeHtml(spell.name || "")}" />
        </div>
        <div class="field field-full">
          <label class="field-label">
            <span>Spell ID</span>
            <span class="dim mono">${isNewSpell ? "editable" : "locked"}</span>
          </label>
          <input id="me-id" class="mono" type="text" value="${escapeHtml(spell.id || "")}" ${isNewSpell ? "" : "disabled"} />
        </div>
        <div class="field field-full">
          <label class="field-label">Aliases (comma-separated)</label>
          <input id="me-aliases" type="text" value="${escapeHtml(Array.isArray(spell.aliases) ? spell.aliases.join(", ") : "")}" placeholder="e.g. Blood Bond, Soul Link" />
        </div>
        <div class="field">
          <label class="field-label">School</label>
          <select id="me-school">
            ${SCHOOLS.map((s) => `<option value="${s}" ${spell.school === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Base Level (0 = Cantrip)</label>
          <input id="me-level" type="number" min="0" max="9" value="${safeNum(spell.level ?? m.baseLevel, 0)}" />
        </div>
        <div class="field field-full">
          <label class="field-label">Description</label>
          <textarea id="me-desc" placeholder="Describe the spell effect...">${escapeHtml(spell.description || "")}</textarea>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">Behavior &amp; Duration</div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Preset</label>
          <select id="me-preset">
            ${PRESETS.map((p) => `<option value="${p}" ${m.preset === p ? "selected" : ""}>${p}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Custom Hook ID</label>
          <input id="me-hook" class="mono" type="text" value="${escapeHtml(m.customHook || "")}" placeholder="optional" />
        </div>
        <div class="field">
          <label class="field-label">Duration (seconds)</label>
          <input id="me-dur-sec" type="number" min="0" max="86400" value="${safeNum(m.durationSeconds, 0)}" />
        </div>
        <div class="field">
          <label class="field-label">Duration (rounds)</label>
          <input id="me-dur-rnd" type="number" min="0" max="14400" value="${safeNum(m.durationRounds, 0)}" />
        </div>
        <div class="field">
          <label class="check-row">
            <input id="me-conc" type="checkbox" ${m.concentration ? "checked" : ""} />
            <span>Concentration</span>
          </label>
        </div>
        <div class="field">
          <label class="check-row">
            <input id="me-los" type="checkbox" ${m.trackLineOfSight ? "checked" : ""} />
            <span>Track Line of Sight</span>
          </label>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">5e Casting &amp; Resolution</div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Casting Time</label>
          <select id="me-cast-time">
            ${castingTimes.map((ct) => `<option value="${escapeHtml(ct)}" ${(m.castingTime || "action") === ct ? "selected" : ""}>${escapeHtml(ct)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Target Filter</label>
          <select id="me-target-filter">
            ${["any", "enemy", "ally", "self"].map((tf) => `<option value="${tf}" ${(m.targetFilter || "any") === tf ? "selected" : ""}>${tf}</option>`).join("")}
          </select>
        </div>
        <div class="field field-full">
          <label class="field-label">Components</label>
          <div style="display:flex;gap:12px;align-items:center;padding:2px 0;">
            <label class="check-row"><input id="me-comp-v" type="checkbox" ${comp.verbal !== false ? "checked" : ""} /><span>V</span></label>
            <label class="check-row"><input id="me-comp-s" type="checkbox" ${comp.somatic !== false ? "checked" : ""} /><span>S</span></label>
            <label class="check-row"><input id="me-comp-m" type="checkbox" ${comp.material ? "checked" : ""} /><span>M</span></label>
          </div>
        </div>
        <div class="field field-full">
          <input id="me-comp-mat" type="text" value="${escapeHtml(comp.materialText || "")}" placeholder="Material component (optional)" />
        </div>
        <div class="field">
          <label class="field-label">AC Bonus</label>
          <input id="me-ac-bonus" type="number" min="0" max="10" value="${safeNum(m.acBonus, 0)}" />
        </div>
        <div class="field" style="justify-content:flex-end;gap:4px;">
          <label class="check-row"><input id="me-heal-enabled" type="checkbox" ${heal.enabled ? "checked" : ""} /><span>Healing Spell</span></label>
          <label class="check-row"><input id="me-auto-hit" type="checkbox" ${m.autoHit ? "checked" : ""} /><span>Auto-Hit</span></label>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-atk-enabled" type="checkbox" ${atk.enabled ? "checked" : ""} />
            <span>Spell Attack Roll</span>
          </label>
        </div>
        <div class="field">
          <label class="field-label">Attack Type</label>
          <select id="me-atk-type">
            <option value="ranged" ${atk.type !== "melee" ? "selected" : ""}>ranged</option>
            <option value="melee" ${atk.type === "melee" ? "selected" : ""}>melee</option>
          </select>
        </div>
        <div class="field">
          <label class="field-label">Attack Bonus</label>
          <input id="me-atk-bonus" type="number" min="-5" max="20" value="${safeNum(atk.bonus, 7)}" />
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Range &amp; AoE</span>
        <label class="check-row">
          <input id="me-aoe-enabled" type="checkbox" ${aoe.enabled ? "checked" : ""} />
          <span>AoE Enabled</span>
        </label>
      </div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Range (ft)</label>
          <input id="me-range-ft" type="number" min="0" max="1000" step="5" value="${safeNum(m.rangeFt, 60)}" />
        </div>
        <div class="field">
          <label class="field-label">AoE Shape</label>
          <select id="me-aoe-shape">
            ${aoeShapes.map((s) => `<option value="${escapeHtml(s)}" ${aoe.shape === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Size / Radius (ft)</label>
          <input id="me-aoe-size" type="number" min="5" max="300" step="5" value="${safeNum(aoe.sizeFt, 20)}" />
        </div>
        <div class="field">
          <label class="field-label">Line Width (ft)</label>
          <input id="me-aoe-width" type="number" min="5" max="100" step="5" value="${safeNum(aoe.widthFt, 5)}" />
        </div>
        <div class="field field-full">
          <label class="field-label">AoE Preview Color</label>
          <div class="color-input-row">
            <input id="me-aoe-color-picker" type="color" value="${escapeHtml(aoeHex)}" />
            <input id="me-aoe-color-text" type="text" value="${escapeHtml(aoe.color || aoeHex)}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label">LoS Blocked Color</label>
          <div class="color-input-row">
            <input type="color" data-me-ov="losBlockedColor" value="${escapeHtml(safeHex(ov.losBlockedColor, "#ff6b2b"))}" />
            <input type="text" data-me-ov="losBlockedColor" value="${escapeHtml(ov.losBlockedColor || "#ff6b2b")}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label">Range Ring Color</label>
          <div class="color-input-row">
            <input type="color" data-me-ov="rangeRingColor" value="${escapeHtml(safeHex(ov.rangeRingColor, "#38bdf8"))}" />
            <input type="text" data-me-ov="rangeRingColor" value="${escapeHtml(ov.rangeRingColor || "#38bdf8")}" />
          </div>
        </div>
        <div class="field field-full">
          <label class="field-label">Target Pick Color</label>
          <div class="color-input-row">
            <input type="color" data-me-ov="targetPickColor" value="${escapeHtml(safeHex(ov.targetPickColor, "#39ff88"))}" />
            <input type="text" data-me-ov="targetPickColor" value="${escapeHtml(ov.targetPickColor || "#39ff88")}" />
          </div>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Dice &amp; Saving Throw</span>
        <label class="check-row">
          <input id="me-dice-enabled" type="checkbox" ${dice.enabled ? "checked" : ""} />
          <span>Roll Dice</span>
        </label>
      </div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Base Formula</label>
          <input id="me-dice-formula" class="mono" type="text" value="${escapeHtml(dice.formula || "")}" placeholder="8d6" />
        </div>
        <div class="field">
          <label class="field-label">Upcast Dice</label>
          <input id="me-dice-upcast" class="mono" type="text" value="${escapeHtml(dice.upcastDice || "")}" placeholder="1d6" />
        </div>
        <div class="field">
          <label class="field-label">Upcast Step Lvl</label>
          <input id="me-dice-step" type="number" min="1" max="9" value="${safeNum(dice.upcastStepLevels, 1)}" />
        </div>
        <div class="field">
          <label class="field-label">Flat Bonus</label>
          <input id="me-dice-bonus" type="number" min="-50" max="100" value="${safeNum(dice.bonus, 0)}" />
        </div>
        <div class="field field-full">
          <label class="field-label">Dice Damage Type</label>
          <select id="me-dice-type">
            ${DAMAGE_TYPES.map((t) => `<option value="${t}" ${(dice.damageType || m.damageType) === t ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-save-enabled" type="checkbox" ${save.enabled ? "checked" : ""} />
            <span>Require Saving Throw</span>
          </label>
        </div>
        <div class="field">
          <label class="field-label">Save Ability</label>
          <select id="me-save-ability">
            ${saveAbilities.map((ab) => `<option value="${escapeHtml(ab)}" ${save.ability === ab ? "selected" : ""}>${escapeHtml(ab.toUpperCase())}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Default DC</label>
          <input id="me-save-dc" type="number" min="1" max="30" value="${safeNum(save.defaultDc, 15)}" />
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-save-half" type="checkbox" ${save.halfOnSave !== false ? "checked" : ""} />
            <span>Half Damage on Successful Save</span>
          </label>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-disadv-fail" type="checkbox" ${m.applyDisadvantageOnFail ? "checked" : ""} />
            <span>Apply Disadvantage on Failed Save (next attack)</span>
          </label>
        </div>
        <div class="field field-full">
          <div class="status-box" style="display:flex;align-items:center;justify-content:space-between;padding:5px 8px;">
            <span>Phrase Pool: <strong>${m.phrasePool?.enabled ? `Enabled (${m.phrasePool?.phrases?.length || 0} phrases)` : "Disabled"}</strong></span>
            <span class="dim mono">Text Anim tab</span>
          </div>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">Friendly-Fire Protection</div>
      <div class="field-grid">
        <div class="field field-full">
          <label class="check-row">
            <input id="me-ff-sculpt" type="checkbox" ${ff.allowSculptSpells ? "checked" : ""} />
            <span>Allow Sculpt Spells (0 dmg to protected allies)</span>
          </label>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-ff-careful" type="checkbox" ${ff.allowCarefulSpell ? "checked" : ""} />
            <span>Allow Careful Spell (auto-save for protected allies)</span>
          </label>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Status Effect / Condition</span>
        <label class="check-row">
          <input id="me-se-enabled" type="checkbox" ${se.enabled ? "checked" : ""} />
          <span>Enabled</span>
        </label>
      </div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Status ID</label>
          <select id="me-se-id">
            ${statusIds.map((id) => `<option value="${escapeHtml(id)}" ${se.id === id ? "selected" : ""}>${escapeHtml(id || "-- none --")}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Apply On</label>
          <select id="me-se-apply">
            ${["fail", "hit", "cast"].map((a) => `<option value="${a}" ${(se.applyOn || "fail") === a ? "selected" : ""}>${a}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label class="field-label">Display Label</label>
          <input id="me-se-label" type="text" value="${escapeHtml(se.label || "")}" placeholder="Paralyzed" />
        </div>
        <div class="field">
          <label class="field-label">Foundry Status ID</label>
          <input id="me-se-foundry" class="mono" type="text" value="${escapeHtml(se.foundryStatusId || "")}" placeholder="paralyzed" />
        </div>
        <div class="field">
          <label class="check-row">
            <input id="me-se-repeat" type="checkbox" ${se.repeatSaveEndOfTurn ? "checked" : ""} />
            <span>End-of-Turn Repeat Save</span>
          </label>
        </div>
        <div class="field">
          <label class="field-label">Repeat Save Ability</label>
          <select id="me-se-ability">
            ${saveAbilities.map((ab) => `<option value="${escapeHtml(ab)}" ${(se.repeatSaveAbility || "wis") === ab ? "selected" : ""}>${escapeHtml(ab.toUpperCase())}</option>`).join("")}
          </select>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-se-persist" type="checkbox" ${se.persistVisualUntilBreak !== false ? "checked" : ""} />
            <span>Keep Visual Persistent Until Broken</span>
          </label>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">
        <span>Multi-Hit / Charge Allocation</span>
        <label class="check-row">
          <input id="me-mh-enabled" type="checkbox" ${mh.enabled ? "checked" : ""} />
          <span>Enabled</span>
        </label>
      </div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Unit Label</label>
          <input id="me-mh-unit" type="text" value="${escapeHtml(mh.unitLabel || "missile")}" placeholder="dart / ray / beam" />
        </div>
        <div class="field">
          <label class="field-label">Roll Mode</label>
          <select id="me-mh-rollmode">
            <option value="perHit" ${mh.rollMode !== "singleShared" ? "selected" : ""}>perHit (roll each)</option>
            <option value="singleShared" ${mh.rollMode === "singleShared" ? "selected" : ""}>singleShared (RAW)</option>
          </select>
        </div>
        <div class="field">
          <label class="field-label">Stagger (ms)</label>
          <input id="me-mh-stagger" type="number" min="0" max="1000" step="10" value="${safeNum(mh.staggerMs, 120)}" />
        </div>
        <div class="field">
          <label class="field-label">Arc Spread (px)</label>
          <input id="me-mh-spread" type="number" min="0" max="200" step="5" value="${safeNum(mh.arcSpread, 55)}" />
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-mh-dup" type="checkbox" ${mh.allowDuplicateTargets !== false ? "checked" : ""} />
            <span>Allow stacking multiple hits on same target</span>
          </label>
        </div>
      </div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">Upcasting Target Formula</div>
      <div class="field-grid-3">
        <div class="field">
          <label class="field-label">Base Targets</label>
          <input id="me-up-base" type="number" min="0" max="20" value="${safeNum(m.upcastBaseTargets, 1)}" />
        </div>
        <div class="field">
          <label class="field-label">Step Levels</label>
          <input id="me-up-step" type="number" min="1" max="9" value="${safeNum(m.upcastStepLevels, 1)}" />
        </div>
        <div class="field">
          <label class="field-label">Extra Targets</label>
          <input id="me-up-extra" type="number" min="0" max="10" value="${safeNum(m.upcastExtraTargets, 0)}" />
        </div>
      </div>
      <div class="field-label" style="margin-top:2px;">Max targets by slot level</div>
      <div id="me-upcast-readout" class="readout-grid"></div>
    </div>

    <div class="inspector-card">
      <div class="inspector-card-title">Damage &amp; Transfer</div>
      <div class="field-grid">
        <div class="field">
          <label class="field-label">Default Damage</label>
          <input id="me-def-dmg" type="number" min="0" max="999" value="${safeNum(m.defaultDamage, 0)}" />
        </div>
        <div class="field">
          <label class="field-label">Damage Type</label>
          <select id="me-dmg-type">
            ${DAMAGE_TYPES.map((t) => `<option value="${t}" ${m.damageType === t ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-dt-enabled" type="checkbox" ${dt.enabled ? "checked" : ""} />
            <span>Enable Damage Transfer to Tethered Target</span>
          </label>
        </div>
        <div class="field">
          <div class="field-label">
            <span>Transfer %</span>
            <span class="field-val" id="me-dt-pct-val">${safeNum(dt.percent, 50)}%</span>
          </div>
          <input id="me-dt-pct" type="range" min="0" max="100" step="5" value="${safeNum(dt.percent, 50)}" />
        </div>
        <div class="field">
          <label class="field-label">Transfer Type</label>
          <select id="me-dt-type">
            ${DAMAGE_TYPES.map((t) => `<option value="${t}" ${dt.damageType === t ? "selected" : ""}>${t}</option>`).join("")}
          </select>
        </div>
        <div class="field field-full">
          <label class="check-row">
            <input id="me-dt-approval" type="checkbox" ${dt.requireDmApproval !== false ? "checked" : ""} />
            <span>Require DM approval button in Chat</span>
          </label>
        </div>
      </div>
    </div>
  `;

  renderReadout();

  const notify = (opts = {}) => callbacks.onSpellChange?.({ preview: false, rerender: false, ...opts });

  container.querySelector("#me-name")?.addEventListener("input", (e) => {
    spell.name = e.target.value;
    notify({ headerRefresh: true });
  });

  container.querySelector("#me-id")?.addEventListener("input", (e) => {
    if (!isNewSpell) return;
    const sanitized = e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, "-");
    if (sanitized !== e.target.value) e.target.value = sanitized;
    callbacks.onRenameNewSpellId?.(sanitized);
  });

  container.querySelector("#me-aliases")?.addEventListener("input", (e) => {
    spell.aliases = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
    notify();
  });

  container.querySelector("#me-school")?.addEventListener("change", (e) => {
    spell.school = e.target.value;
    notify({ headerRefresh: true });
  });

  container.querySelector("#me-level")?.addEventListener("input", (e) => {
    const lvl = Math.max(0, Math.min(9, safeNum(e.target.value, 1)));
    spell.level = lvl;
    m.baseLevel = lvl;
    renderReadout();
    notify({ headerRefresh: true });
  });

  container.querySelector("#me-desc")?.addEventListener("input", (e) => {
    spell.description = e.target.value;
    notify();
  });

  container.querySelector("#me-preset")?.addEventListener("change", (e) => {
    m.preset = e.target.value;
    notify({ headerRefresh: true });
  });

  container.querySelector("#me-hook")?.addEventListener("input", (e) => {
    m.customHook = e.target.value.trim();
    notify();
  });

  container.querySelector("#me-dur-sec")?.addEventListener("input", (e) => {
    m.durationSeconds = Math.max(0, safeNum(e.target.value, 0));
    notify();
  });

  container.querySelector("#me-dur-rnd")?.addEventListener("input", (e) => {
    m.durationRounds = Math.max(0, safeNum(e.target.value, 0));
    notify();
  });

  container.querySelector("#me-conc")?.addEventListener("change", (e) => {
    m.concentration = e.target.checked;
    notify();
  });

  container.querySelector("#me-los")?.addEventListener("change", (e) => {
    m.trackLineOfSight = e.target.checked;
    notify();
  });

  for (const [id, key, min] of [
    ["#me-up-base", "upcastBaseTargets", 0],
    ["#me-up-step", "upcastStepLevels", 1],
    ["#me-up-extra", "upcastExtraTargets", 0]
  ]) {
    container.querySelector(id)?.addEventListener("input", (e) => {
      m[key] = Math.max(min, safeNum(e.target.value, min));
      renderReadout();
      notify();
    });
  }

  container.querySelector("#me-def-dmg")?.addEventListener("input", (e) => {
    m.defaultDamage = Math.max(0, safeNum(e.target.value, 0));
    notify();
  });

  container.querySelector("#me-dmg-type")?.addEventListener("change", (e) => {
    m.damageType = e.target.value;
    notify();
  });

  container.querySelector("#me-dt-enabled")?.addEventListener("change", (e) => {
    dt.enabled = e.target.checked;
    notify();
  });

  container.querySelector("#me-dt-pct")?.addEventListener("input", (e) => {
    dt.percent = Math.max(0, Math.min(100, safeNum(e.target.value, 50)));
    const label = container.querySelector("#me-dt-pct-val");
    if (label) label.textContent = `${dt.percent}%`;
    notify();
  });

  container.querySelector("#me-dt-type")?.addEventListener("change", (e) => {
    dt.damageType = e.target.value;
    notify();
  });

  container.querySelector("#me-dt-approval")?.addEventListener("change", (e) => {
    dt.requireDmApproval = e.target.checked;
    notify();
  });

  // Range & AoE
  container.querySelector("#me-range-ft")?.addEventListener("input", (e) => {
    m.rangeFt = Math.max(0, safeNum(e.target.value, 60));
    notify();
  });
  container.querySelector("#me-aoe-enabled")?.addEventListener("change", (e) => {
    aoe.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-aoe-shape")?.addEventListener("change", (e) => {
    aoe.shape = e.target.value;
    notify();
  });
  container.querySelector("#me-aoe-size")?.addEventListener("input", (e) => {
    aoe.sizeFt = Math.max(5, safeNum(e.target.value, 20));
    notify();
  });
  container.querySelector("#me-aoe-width")?.addEventListener("input", (e) => {
    aoe.widthFt = Math.max(5, safeNum(e.target.value, 5));
    notify();
  });
  const aoePicker = container.querySelector("#me-aoe-color-picker");
  const aoeText = container.querySelector("#me-aoe-color-text");
  aoePicker?.addEventListener("input", () => {
    aoe.color = aoePicker.value;
    if (aoeText) aoeText.value = aoePicker.value;
    notify();
  });
  aoeText?.addEventListener("input", () => {
    aoe.color = aoeText.value;
    if (aoePicker && /^#[0-9a-f]{6}$/i.test(aoeText.value)) aoePicker.value = aoeText.value;
    notify();
  });

  // Dice & Save
  container.querySelector("#me-dice-enabled")?.addEventListener("change", (e) => {
    dice.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-dice-formula")?.addEventListener("input", (e) => {
    dice.formula = e.target.value.trim();
    notify();
  });
  container.querySelector("#me-dice-upcast")?.addEventListener("input", (e) => {
    dice.upcastDice = e.target.value.trim();
    notify();
  });
  container.querySelector("#me-dice-step")?.addEventListener("input", (e) => {
    dice.upcastStepLevels = Math.max(1, safeNum(e.target.value, 1));
    notify();
  });
  container.querySelector("#me-dice-bonus")?.addEventListener("input", (e) => {
    dice.bonus = safeNum(e.target.value, 0);
    notify();
  });
  container.querySelector("#me-dice-type")?.addEventListener("change", (e) => {
    dice.damageType = e.target.value;
    notify();
  });
  container.querySelector("#me-save-enabled")?.addEventListener("change", (e) => {
    save.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-save-ability")?.addEventListener("change", (e) => {
    save.ability = e.target.value;
    notify();
  });
  container.querySelector("#me-save-dc")?.addEventListener("input", (e) => {
    save.defaultDc = Math.max(1, Math.min(30, safeNum(e.target.value, 15)));
    notify();
  });
  container.querySelector("#me-save-half")?.addEventListener("change", (e) => {
    save.halfOnSave = e.target.checked;
    notify();
  });
  container.querySelector("#me-disadv-fail")?.addEventListener("change", (e) => {
    m.applyDisadvantageOnFail = e.target.checked;
    notify();
  });

  // Friendly-Fire Protection
  container.querySelector("#me-ff-sculpt")?.addEventListener("change", (e) => {
    ff.allowSculptSpells = e.target.checked;
    notify();
  });
  container.querySelector("#me-ff-careful")?.addEventListener("change", (e) => {
    ff.allowCarefulSpell = e.target.checked;
    notify();
  });

  // 5e Casting & Resolution metadata
  container.querySelector("#me-cast-time")?.addEventListener("change", (e) => {
    m.castingTime = e.target.value;
    notify();
  });
  container.querySelector("#me-target-filter")?.addEventListener("change", (e) => {
    m.targetFilter = e.target.value;
    notify();
  });
  container.querySelector("#me-comp-v")?.addEventListener("change", (e) => {
    comp.verbal = e.target.checked;
    notify();
  });
  container.querySelector("#me-comp-s")?.addEventListener("change", (e) => {
    comp.somatic = e.target.checked;
    notify();
  });
  container.querySelector("#me-comp-m")?.addEventListener("change", (e) => {
    comp.material = e.target.checked;
    notify();
  });
  container.querySelector("#me-comp-mat")?.addEventListener("input", (e) => {
    comp.materialText = e.target.value;
    notify();
  });
  container.querySelector("#me-ac-bonus")?.addEventListener("input", (e) => {
    m.acBonus = Math.max(0, Math.min(10, safeNum(e.target.value, 0)));
    notify();
  });
  container.querySelector("#me-heal-enabled")?.addEventListener("change", (e) => {
    heal.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-auto-hit")?.addEventListener("change", (e) => {
    m.autoHit = e.target.checked;
    notify();
  });
  container.querySelector("#me-atk-enabled")?.addEventListener("change", (e) => {
    atk.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-atk-type")?.addEventListener("change", (e) => {
    atk.type = e.target.value;
    notify();
  });
  container.querySelector("#me-atk-bonus")?.addEventListener("input", (e) => {
    atk.bonus = safeNum(e.target.value, 7);
    notify();
  });

  container.querySelectorAll("[data-me-ov]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const key = inp.dataset.meOv;
      ov[key] = inp.value;
      container.querySelectorAll(`[data-me-ov="${key}"]`).forEach((peer) => {
        if (peer === inp) return;
        if (peer.type === "color") {
          if (/^#[0-9a-f]{6}$/i.test(inp.value)) peer.value = inp.value;
        } else {
          peer.value = inp.value;
        }
      });
      notify();
    });
  });

  // Status Effect / Condition handlers
  container.querySelector("#me-se-enabled")?.addEventListener("change", (e) => {
    se.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-se-id")?.addEventListener("change", (e) => {
    se.id = e.target.value;
    notify();
  });
  container.querySelector("#me-se-apply")?.addEventListener("change", (e) => {
    se.applyOn = e.target.value;
    notify();
  });
  container.querySelector("#me-se-label")?.addEventListener("input", (e) => {
    se.label = e.target.value;
    notify();
  });
  container.querySelector("#me-se-foundry")?.addEventListener("input", (e) => {
    se.foundryStatusId = e.target.value.trim();
    notify();
  });
  container.querySelector("#me-se-repeat")?.addEventListener("change", (e) => {
    se.repeatSaveEndOfTurn = e.target.checked;
    notify();
  });
  container.querySelector("#me-se-ability")?.addEventListener("change", (e) => {
    se.repeatSaveAbility = e.target.value;
    notify();
  });
  container.querySelector("#me-se-persist")?.addEventListener("change", (e) => {
    se.persistVisualUntilBreak = e.target.checked;
    notify();
  });

  // Multi-Hit / Charge Allocation handlers
  container.querySelector("#me-mh-enabled")?.addEventListener("change", (e) => {
    mh.enabled = e.target.checked;
    notify();
  });
  container.querySelector("#me-mh-unit")?.addEventListener("input", (e) => {
    mh.unitLabel = e.target.value.trim() || "missile";
    notify();
  });
  container.querySelector("#me-mh-rollmode")?.addEventListener("change", (e) => {
    mh.rollMode = e.target.value;
    notify();
  });
  container.querySelector("#me-mh-stagger")?.addEventListener("input", (e) => {
    mh.staggerMs = Math.max(0, Math.min(1000, safeNum(e.target.value, 120)));
    notify();
  });
  container.querySelector("#me-mh-spread")?.addEventListener("input", (e) => {
    mh.arcSpread = Math.max(0, Math.min(200, safeNum(e.target.value, 55)));
    notify();
  });
  container.querySelector("#me-mh-dup")?.addEventListener("change", (e) => {
    mh.allowDuplicateTargets = e.target.checked;
    notify();
  });
}
