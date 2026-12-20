/**
 * Native Foundry VTT Cast & Roll Dialog with upcast formula preview, Save DC,
 * and Sculpt Spells / Careful Spell friendly-fire protection controls.
 */

import {
  computeUpcastFormula,
  computeFriendlyFireLimit,
  detectActorProtection,
  pickRandomPhrase
} from "../shared/targeting-math.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getActorSaveDc(casterActor, spell) {
  const attrs = casterActor?.system?.attributes;
  // Support both D&D 5e v3 (attributes.spelldc) and v4 (attributes.spell.dc)
  const v3Dc = Number(attrs?.spelldc);
  if (Number.isFinite(v3Dc) && v3Dc > 0) return v3Dc;
  const v4Dc = Number(attrs?.spell?.dc);
  if (Number.isFinite(v4Dc) && v4Dc > 0) return v4Dc;
  const fallback = Number(spell?.mechanics?.save?.defaultDc ?? 14);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 14;
}

/**
 * Opens a native Foundry Dialog allowing the caster/GM to pick cast level,
 * adjust damage formula and save DC, and select Sculpt Spells / Careful Spell allies.
 * Resolves with { castLevel, formula, saveDc, protectionMode, protectedIds } or null on cancel.
 */
export function openCastRollDialog({
  spell,
  casterToken,
  casterActor,
  castLevel = null,
  placement = null,
  autoDetectFriendlyFire = true,
  initialPhrase = "",
  lastPhrase = ""
}) {
  if (typeof globalThis.Dialog !== "function" || !spell) {
    return Promise.resolve(null);
  }

  const mechanics = spell.mechanics ?? {};
  const aoeCfg = mechanics.aoe ?? {};
  const diceCfg = mechanics.dice ?? {};
  const saveCfg = mechanics.save ?? {};
  const ffCfg = mechanics.friendlyFire ?? {};
  const phrasePool = mechanics.phrasePool ?? {};
  const rawBaseLevel = Number(mechanics.baseLevel ?? 1);
  const isCantrip = Number.isFinite(rawBaseLevel) && rawBaseLevel === 0;
  const baseLevel = isCantrip ? 0 : Math.max(1, Number.isFinite(rawBaseLevel) ? rawBaseLevel : 1);
  const maxOptionLevel = isCantrip ? 3 : 9;
  const rawInitial = castLevel ?? baseLevel;
  const initialLevel = Math.max(baseLevel, Math.min(maxOptionLevel, Number(rawInitial)));
  const initialFormula = computeUpcastFormula(diceCfg, baseLevel, initialLevel) || diceCfg.formula || "1d6";
  const initialDc = getActorSaveDc(casterActor, spell);
  const startingPhrase = phrasePool.enabled
    ? (String(initialPhrase || "").trim() || pickRandomPhrase(phrasePool, { lastPhrase }))
    : "";
  const allTargets = Array.isArray(placement?.targets) ? placement.targets : [];
  const allies = Array.isArray(placement?.allies) ? placement.allies : [];
  const enemies = Array.isArray(placement?.enemies) ? placement.enemies : [];

  const detected = autoDetectFriendlyFire
    ? detectActorProtection(casterActor, spell)
    : { hasSculpt: false, hasCareful: false, defaultMode: "none", chaMod: 1 };

  const allowSculpt = Boolean(ffCfg.allowSculptSpells);
  const allowCareful = Boolean(ffCfg.allowCarefulSpell);
  let initialMode = "none";
  if (detected.defaultMode === "sculpt" && allowSculpt) {
    initialMode = "sculpt";
  } else if (detected.defaultMode === "careful" && allowCareful) {
    initialMode = "careful";
  }

  const levelOptions = [];
  if (isCantrip) {
    for (let tierIdx = 0; tierIdx <= 3; tierIdx += 1) {
      const tierFormula = computeUpcastFormula(diceCfg, 0, tierIdx) || diceCfg.formula || "1d4";
      const sel = tierIdx === initialLevel ? " selected" : "";
      levelOptions.push(`<option value="${tierIdx}"${sel}>Tier ${tierIdx + 1} (${escapeHtml(tierFormula)})</option>`);
    }
  } else {
    for (let lvl = baseLevel; lvl <= 9; lvl += 1) {
      const sel = lvl === initialLevel ? " selected" : "";
      levelOptions.push(`<option value="${lvl}"${sel}>Level ${lvl}</option>`);
    }
  }

  const detectedNotes = [];
  if (detected.hasSculpt && allowSculpt) detectedNotes.push("Sculpt Spells detected");
  if (detected.hasCareful && allowCareful) detectedNotes.push("Careful Spell detected");
  const detectedHtml = detectedNotes.length > 0
    ? `<p class="sf-dlg-note">${escapeHtml(detectedNotes.join(" | "))}</p>`
    : "";

  const allyRowsHtml = allies.length > 0
    ? allies.map((tok) => {
      const checked = initialMode !== "none" ? " checked" : "";
      return (
        `<label class="sf-dlg-ally">` +
          `<input type="checkbox" class="sf-dlg-ally-cb" value="${escapeHtml(tok.id)}"${checked} />` +
          `<span>${escapeHtml(tok.name)}</span>` +
        `</label>`
      );
    }).join("")
    : `<p class="sf-dlg-muted">No allies inside the AoE.</p>`;

  const showProtection = allowSculpt || allowCareful;
  const protectionHtml = showProtection
    ? (
      `<div class="sf-dlg-section">` +
        `<label class="sf-dlg-label">Friendly-Fire Protection` +
          `<select name="protectionMode" class="sf-dlg-select">` +
            `<option value="none"${initialMode === "none" ? " selected" : ""}>None</option>` +
            (allowSculpt ? `<option value="sculpt"${initialMode === "sculpt" ? " selected" : ""}>Sculpt Spells (0 damage, auto-save)</option>` : "") +
            (allowCareful ? `<option value="careful"${initialMode === "careful" ? " selected" : ""}>Careful Spell (auto-save)</option>` : "") +
          `</select>` +
        `</label>` +
        detectedHtml +
        `<div class="sf-dlg-allies-header">Protected Allies <span class="sf-dlg-limit"></span></div>` +
        `<div class="sf-dlg-allies">${allyRowsHtml}</div>` +
      `</div>`
    )
    : "";

  const showSelectedTargets = !aoeCfg.enabled && allTargets.length > 0;
  const selectedTargetsHtml = showSelectedTargets
    ? (
      `<div class="sf-dlg-section">` +
        `<div class="sf-dlg-allies-header">Selected Targets (${allTargets.length})</div>` +
        `<div class="sf-dlg-allies">` +
          allTargets.map((tok) => (
            `<label class="sf-dlg-ally">` +
              `<input type="checkbox" class="sf-dlg-target-cb" value="${escapeHtml(tok.id)}" checked />` +
              `<span>${escapeHtml(tok.name)}</span>` +
            `</label>`
          )).join("") +
        `</div>` +
      `</div>`
    )
    : "";

  const phraseHtml = phrasePool.enabled
    ? (
      `<div class="sf-dlg-section">` +
        `<label class="sf-dlg-label">Thrown Insult / Phrase</label>` +
        `<div class="sf-dlg-phrase-row">` +
          `<input type="text" name="phrase" value="${escapeHtml(startingPhrase)}" placeholder="Type or reroll a phrase..." />` +
          `<button type="button" class="sf-ui-btn sf-dlg-reroll-phrase">Reroll</button>` +
        `</div>` +
      `</div>`
    )
    : "";

  const targetSummary = `${enemies.length} ${enemies.length === 1 ? "enemy" : "enemies"}, ${allies.length} ${allies.length === 1 ? "ally" : "allies"}`;

  const content = (
    `<form class="sf-foundry-ui sf-cast-dialog">` +
      `<p class="sf-dlg-summary">Casting <strong>${escapeHtml(spell.name)}</strong> from <strong>${escapeHtml(casterToken?.name ?? "Caster")}</strong> (${escapeHtml(targetSummary)}).</p>` +
      `<div class="sf-dlg-grid">` +
        `<label class="sf-dlg-label">${isCantrip ? "Cantrip Tier" : "Spell Level"}` +
          `<select name="castLevel" class="sf-dlg-select">${levelOptions.join("")}</select>` +
        `</label>` +
        `<label class="sf-dlg-label">Save DC${saveCfg.ability ? ` (${escapeHtml(saveCfg.ability.toUpperCase())})` : ""}` +
          `<input type="number" name="saveDc" min="1" max="40" value="${escapeHtml(initialDc)}" />` +
        `</label>` +
      `</div>` +
      `<label class="sf-dlg-label">Damage Formula` +
        `<input type="text" name="formula" value="${escapeHtml(initialFormula)}" />` +
      `</label>` +
      phraseHtml +
      selectedTargetsHtml +
      protectionHtml +
    `</form>`
  );

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const dlg = new globalThis.Dialog({
      title: `Cast ${spell.name}`,
      content,
      buttons: {
        roll: {
          icon: '<i class="fas fa-dice-d20"></i>',
          label: "Roll Damage",
          callback: (html) => {
            const root = html instanceof HTMLElement ? html : html?.[0];
            if (!root) return finish(null);
            const chosenLevel = Number(root.querySelector('select[name="castLevel"]')?.value || initialLevel);
            const formula = String(root.querySelector('input[name="formula"]')?.value || initialFormula).trim();
            const saveDc = Number(root.querySelector('input[name="saveDc"]')?.value || initialDc);
            const protectionMode = String(root.querySelector('select[name="protectionMode"]')?.value || "none");
            const protectedIds = protectionMode === "none"
              ? []
              : Array.from(root.querySelectorAll(".sf-dlg-ally-cb:checked")).map((cb) => cb.value);

            const targetCbs = Array.from(root.querySelectorAll(".sf-dlg-target-cb"));
            const selectedTargetIds = targetCbs.length > 0
              ? targetCbs.filter((cb) => cb.checked).map((cb) => cb.value)
              : allTargets.map((t) => t.id);
            const phrase = String(root.querySelector('input[name="phrase"]')?.value || "").trim();

            finish({
              castLevel: chosenLevel,
              formula,
              saveDc,
              protectionMode,
              protectedIds,
              selectedTargetIds,
              phrase
            });
          }
        },
        cancel: {
          icon: '<i class="fas fa-times"></i>',
          label: "Cancel",
          callback: () => finish(null)
        }
      },
      default: "roll",
      close: () => finish(null),
      render: (html) => {
        const root = html instanceof HTMLElement ? html : html?.[0];
        if (!root) return;

        const levelEl = root.querySelector('select[name="castLevel"]');
        const formulaEl = root.querySelector('input[name="formula"]');
        const modeEl = root.querySelector('select[name="protectionMode"]');
        const limitEl = root.querySelector(".sf-dlg-limit");
        const allyCbs = Array.from(root.querySelectorAll(".sf-dlg-ally-cb"));
        const phraseEl = root.querySelector('input[name="phrase"]');
        const rerollBtn = root.querySelector(".sf-dlg-reroll-phrase");

        rerollBtn?.addEventListener("click", (evt) => {
          evt.preventDefault();
          if (!phraseEl) return;
          const nextPhrase = pickRandomPhrase(phrasePool, { lastPhrase: phraseEl.value });
          if (nextPhrase) {
            phraseEl.value = nextPhrase;
          }
        });

        const updateLimitState = (autoCheck = false) => {
          const mode = modeEl?.value || "none";
          const lvl = Number(levelEl?.value || initialLevel);
          const limit = computeFriendlyFireLimit(mode, { castLevel: lvl, chaMod: detected.chaMod });

          if (limitEl) {
            limitEl.textContent = mode === "none" ? "(disabled)" : `(max ${limit})`;
          }

          if (mode === "none") {
            for (const cb of allyCbs) {
              cb.disabled = true;
              cb.checked = false;
            }
            return;
          }

          for (const cb of allyCbs) {
            cb.disabled = false;
            if (autoCheck) {
              cb.checked = false;
            }
          }

          if (autoCheck) {
            for (let i = 0; i < Math.min(limit, allyCbs.length); i += 1) {
              allyCbs[i].checked = true;
            }
          } else {
            let kept = 0;
            for (const cb of allyCbs) {
              if (cb.checked) {
                kept += 1;
                if (kept > limit) cb.checked = false;
              }
            }
          }
        };

        levelEl?.addEventListener("change", () => {
          const lvl = Number(levelEl.value || initialLevel);
          const nextFormula = computeUpcastFormula(diceCfg, baseLevel, lvl);
          if (formulaEl && nextFormula) {
            formulaEl.value = nextFormula;
          }
          updateLimitState(false);
        });

        modeEl?.addEventListener("change", () => updateLimitState(true));

        for (const cb of allyCbs) {
          cb.addEventListener("change", () => {
            const mode = modeEl?.value || "none";
            const lvl = Number(levelEl?.value || initialLevel);
            const limit = computeFriendlyFireLimit(mode, { castLevel: lvl, chaMod: detected.chaMod });
            const checkedCount = allyCbs.filter((el) => el.checked).length;
            if (checkedCount > limit) {
              cb.checked = false;
              globalThis.ui?.notifications?.warn?.(`You can protect at most ${limit} ally token(s) with this feature.`);
            }
          });
        }

        updateLimitState(false);
      }
    });

    dlg.render(true);
  });
}
