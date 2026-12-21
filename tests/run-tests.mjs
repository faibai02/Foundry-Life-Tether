import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const STARTER_SPELLS = [
  "life-tether",
  "fireball",
  "arcane-shield",
  "chain-lightning",
  "bless",
  "hold-person",
  "witch-bolt",
  "magic-missile",
  "guiding-bolt",
  "healing-word",
  "cure-wounds",
  "cone-of-cold",
  "lightning-bolt",
  "spirit-guardians",
  "web",
  "haste",
  "vicious-mockery",
  "scorching-ray",
  "eldritch-blast"
];
const EMOJI_RE = /\p{Extended_Pictographic}/u;

function walkFiles(dir, { excludeDirs = new Set() } = {}) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (excludeDirs.has(entry.name)) continue;
      results.push(...walkFiles(full, { excludeDirs }));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function rawHttpGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: rawPath,
        method: "GET"
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks)
          });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

function parseZipEntries(buf) {
  assert.ok(Buffer.isBuffer(buf) && buf.length >= 22, "ZIP buffer too small");
  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, "ZIP missing EOCD signature (0x06054b50)");

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const entries = [];
  let offset = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(
      buf.readUInt32LE(offset),
      0x02014b50,
      `Central directory header ${i} missing signature 0x02014b50`
    );
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");

    // Verify corresponding local file header
    assert.equal(
      buf.readUInt32LE(localHeaderOffset),
      0x04034b50,
      `Local file header for ${name} missing signature 0x04034b50`
    );
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawData = buf.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) {
      data = rawData;
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawData);
    } else {
      assert.fail(`Unsupported compression method ${method} for ${name}`);
    }
    assert.equal(data.length, uncompressedSize, `Uncompressed size mismatch for ${name}`);

    entries.push({ name, method, data });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function importProjectModule(relPath) {
  return import(pathToFileURL(path.join(ROOT_DIR, relPath)).href);
}

describe("1. Zero dependencies, manifest, and syntax checks", () => {
  it("has no third-party dependencies and no node_modules directory", () => {
    const nmPath = path.join(ROOT_DIR, "node_modules");
    assert.equal(fs.existsSync(nmPath), false, "node_modules directory must not exist");

    const pkgPath = path.join(ROOT_DIR, "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = readJson(pkgPath);
      const deps = Object.keys(pkg.dependencies || {});
      const devDeps = Object.keys(pkg.devDependencies || {});
      assert.deepEqual(deps, [], "package.json must have zero dependencies");
      assert.deepEqual(devDeps, [], "package.json must have zero devDependencies");
    }
  });

  it("validates module.json manifest fields and zero external module deps", () => {
    const manifestPath = path.join(ROOT_DIR, "module.json");
    const raw = fs.readFileSync(manifestPath, "utf8");
    const manifest = JSON.parse(raw);

    assert.equal(manifest.id, "life-tether-spell");
    assert.equal(manifest.socket, true);
    assert.ok(Array.isArray(manifest.esmodules) && manifest.esmodules.includes("scripts/main.js"));
    assert.ok(Array.isArray(manifest.styles) && manifest.styles.includes("styles/spell-forge.css"));

    const requires = manifest.relationships?.requires;
    assert.ok(
      requires === undefined || (Array.isArray(requires) && requires.length === 0),
      "relationships.requires must be empty or absent"
    );

    const forbidden = /midi-qol|sequencer|jb2a/i;
    assert.equal(forbidden.test(raw), false, "module.json must not reference midi-qol/sequencer/jb2a");
  });

  it("contains zero Midi-QOL / Sequencer / JB2A references in scripts/", () => {
    const foundryFiles = walkFiles(path.join(ROOT_DIR, "scripts", "foundry"));
    assert.ok(foundryFiles.length > 0, "scripts/foundry/ must contain files");
    for (const file of foundryFiles) {
      const text = fs.readFileSync(file, "utf8");
      assert.equal(
        /midi-qol|sequencer|jb2a/i.test(text),
        false,
        `${path.relative(ROOT_DIR, file)} must not reference midi-qol/sequencer/jb2a`
      );
    }

    const allScripts = walkFiles(path.join(ROOT_DIR, "scripts")).filter((f) => /\.(m?js)$/.test(f));
    for (const file of allScripts) {
      const text = fs.readFileSync(file, "utf8");
      assert.equal(
        /\bMidiQOL\b|\bSequencer\b/.test(text),
        false,
        `${path.relative(ROOT_DIR, file)} must not reference MidiQOL or Sequencer`
      );
    }
  });

  it("parses all .js and .mjs files with no syntax errors", () => {
    const files = walkFiles(ROOT_DIR, {
      excludeDirs: new Set([".git", "node_modules", "dist"])
    }).filter((f) => /\.(m?js)$/.test(f));

    assert.ok(files.length > 0, "Expected .js/.mjs files in repository");
    for (const file of files) {
      execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    }
  });
});

describe("2. Spell library schema & starter assets", () => {
  it("validates spells/index.json and all starter spells", async () => {
    const schema = await importProjectModule("scripts/shared/spell-schema.js");
    assert.equal(schema.MODULE_ID, "life-tether-spell");

    const indexPath = path.join(ROOT_DIR, "spells", "index.json");
    const indexRaw = fs.readFileSync(indexPath, "utf8");
    assert.equal(EMOJI_RE.test(indexRaw), false, "spells/index.json must not contain emojis");

    const index = JSON.parse(indexRaw);
    assert.equal(index.schemaVersion, 1);
    assert.ok(Array.isArray(index.spells));
    for (const id of STARTER_SPELLS) {
      assert.ok(index.spells.includes(id), `spells/index.json missing starter spell: ${id}`);
    }

    const textureDir = path.join(ROOT_DIR, "assets", "textures");
    for (const id of index.spells) {
      const spellPath = path.join(ROOT_DIR, "spells", `${id}.json`);
      assert.ok(fs.existsSync(spellPath), `Missing spell JSON: ${spellPath}`);
      const rawText = fs.readFileSync(spellPath, "utf8");
      assert.equal(EMOJI_RE.test(rawText), false, `Spell ${id}.json must not contain emojis`);

      const rawSpell = JSON.parse(rawText);
      const normalized = schema.normalizeSpell(rawSpell);
      const validation = schema.validateSpell(normalized);
      if (typeof validation === "boolean") {
        assert.equal(validation, true, `Spell ${id} failed validateSpell`);
      } else {
        assert.equal(
          validation.valid,
          true,
          `Spell ${id} failed validateSpell: ${JSON.stringify(validation.errors)}`
        );
      }

      // Check referenced textures exist in assets/textures/ and texts default OFF (except alwaysShow spells like Vicious Mockery)
      for (const [eventName, ev] of Object.entries(normalized.events || {})) {
        for (const textLayer of ev.texts || []) {
          if (id === "vicious-mockery" && eventName === "onCast" && textLayer.preset === "throw") {
            assert.equal(textLayer.alwaysShow, true, "Vicious Mockery throw text must have alwaysShow: true");
            assert.equal(textLayer.enabled, true, "Vicious Mockery throw text must be enabled");
          } else {
            assert.equal(
              textLayer.enabled,
              false,
              `Spell ${id} (${eventName}) text layer "${textLayer.name}" must default to enabled: false`
            );
          }
        }
        for (const layer of ev.visuals || []) {
          if (layer.type === "texture" && layer.textureFile) {
            const texPath = path.join(textureDir, layer.textureFile);
            assert.ok(
              fs.existsSync(texPath),
              `Spell ${id} (${eventName}) references missing texture: ${layer.textureFile}`
            );
          }
        }
        if (ev.chat?.icon) {
          const iconPath = path.join(textureDir, ev.chat.icon);
          assert.ok(
            fs.existsSync(iconPath),
            `Spell ${id} (${eventName}) references missing chat icon: ${ev.chat.icon}`
          );
        }
      }

      // Check Milestone 2 & 4 mechanics fields
      const m = normalized.mechanics;
      assert.equal(typeof m.rangeFt, "number", `${id} missing numeric rangeFt`);
      assert.ok(schema.AOE_SHAPES.includes(m.aoe.shape), `${id} invalid aoe.shape`);
      assert.equal(typeof m.aoe.enabled, "boolean", `${id} invalid aoe.enabled`);
      assert.equal(typeof m.dice.enabled, "boolean", `${id} invalid dice.enabled`);
      assert.ok(schema.SAVE_ABILITIES.includes(m.save.ability), `${id} invalid save.ability`);
      assert.equal(typeof m.friendlyFire.allowSculptSpells, "boolean");
      assert.equal(typeof m.friendlyFire.allowCarefulSpell, "boolean");
      assert.ok(schema.CASTING_TIMES.includes(m.castingTime), `${id} invalid castingTime`);
      assert.equal(typeof m.concentration, "boolean", `${id} invalid concentration`);
      assert.equal(typeof m.components?.verbal, "boolean", `${id} invalid components.verbal`);
      assert.equal(typeof m.components?.somatic, "boolean", `${id} invalid components.somatic`);
      assert.equal(typeof m.components?.material, "boolean", `${id} invalid components.material`);
    }

    assert.equal(index.spells.length, 19, "Expected 19 SRD spells in spells/index.json");

    // Spot-check Vicious Mockery cantrip config
    const vm = readJson(path.join(ROOT_DIR, "spells", "vicious-mockery.json"));
    assert.equal(vm.level, 0);
    assert.equal(vm.mechanics.baseLevel, 0);
    assert.equal(vm.mechanics.phrasePool.enabled, true);
    assert.ok(vm.mechanics.phrasePool.phrases.length >= 10);
    assert.equal(vm.mechanics.applyDisadvantageOnFail, true);

    // Spot-check Milestone 8 multi-hit spells
    const mm = readJson(path.join(ROOT_DIR, "spells", "magic-missile.json"));
    assert.equal(mm.mechanics.multiHit.enabled, true);
    assert.equal(mm.mechanics.multiHit.unitLabel, "dart");
    const sr = readJson(path.join(ROOT_DIR, "spells", "scorching-ray.json"));
    assert.equal(sr.mechanics.multiHit.enabled, true);
    assert.equal(sr.mechanics.multiHit.unitLabel, "ray");
    assert.equal(sr.mechanics.attackRoll.enabled, true);
    const eb = readJson(path.join(ROOT_DIR, "spells", "eldritch-blast.json"));
    assert.equal(eb.level, 0);
    assert.equal(eb.mechanics.baseLevel, 0);
    assert.equal(eb.mechanics.multiHit.enabled, true);
    assert.equal(eb.mechanics.multiHit.unitLabel, "beam");
    assert.equal(eb.mechanics.attackRoll.enabled, true);

    // Spot-check starter Fireball config
    const fireball = readJson(path.join(ROOT_DIR, "spells", "fireball.json"));
    assert.equal(fireball.mechanics.rangeFt, 150);
    assert.equal(fireball.mechanics.aoe.enabled, true);
    assert.equal(fireball.mechanics.aoe.shape, "sphere");
    assert.equal(fireball.mechanics.aoe.sizeFt, 20);
    assert.equal(fireball.mechanics.dice.formula, "8d6");
    assert.equal(fireball.mechanics.save.ability, "dex");
    assert.equal(fireball.mechanics.friendlyFire.allowSculptSpells, true);
    assert.equal(fireball.mechanics.friendlyFire.allowCarefulSpell, true);
  });

  it("checks starter SVG textures exist and contain no emojis", () => {
    const texDir = path.join(ROOT_DIR, "assets", "textures");
    for (const name of ["rune-circle.svg", "spark-orb.svg"]) {
      const p = path.join(texDir, name);
      assert.ok(fs.existsSync(p), `Missing starter texture: ${name}`);
      const content = fs.readFileSync(p, "utf8");
      assert.equal(EMOJI_RE.test(content), false, `${name} must not contain emojis`);
    }
  });
});

describe("3. Chat renderer", () => {
  it("interpolates templates and formats inline markdown safely against XSS", async () => {
    const chat = await importProjectModule("scripts/shared/chat-renderer.js");

    assert.equal(
      chat.interpolateTemplate("{{caster}} links to {{target}} for {{damage}} dmg", {
        caster: "Wizard",
        target: "Goblin",
        damage: 8
      }),
      "Wizard links to Goblin for 8 dmg"
    );

    const formatted = chat.formatInlineMarkdown(
      "**Bold** and *italic* <script>alert('xss')</script> <img src=x onerror=alert(1)>"
    );
    assert.ok(formatted.includes("<strong>Bold</strong>"));
    assert.ok(formatted.includes("<em>italic</em>"));
    assert.equal(formatted.includes("<script>"), false, "Must escape <script>");
    assert.equal(formatted.includes("<img"), false, "Must escape <img>");
    assert.ok(formatted.includes("&lt;script&gt;"));
  });

  it("renders chat card with accent color, animation classes, data attrs, and gmOnly state", async () => {
    const chat = await importProjectModule("scripts/shared/chat-renderer.js");

    const chatConfig = {
      enabled: true,
      title: "Life Tether <script>x</script>",
      accentColor: "#10b981",
      icon: "rune-circle.svg",
      textEffect: "glow-pulse",
      body: ["**{{caster}}** links to *{{target}}* for {{damage}} {{damageType}}."],
      buttons: [
        {
          id: "btn-apply",
          label: "Apply Damage",
          action: "applyDamage",
          style: "danger",
          gmOnly: true
        },
        {
          id: "btn-event",
          label: "Pulse",
          action: "triggerEvent",
          style: "primary",
          gmOnly: false,
          eventName: "onDamage"
        }
      ]
    };

    const meta = {
      spellId: "life-tether",
      casterId: "caster-1",
      targetId: "target-1",
      damage: 8,
      damageType: "necrotic",
      assetBasePath: "/assets/textures/"
    };

    const playerHtml = chat.renderChatCardHtml(
      chatConfig,
      { caster: "Wizard", target: "Goblin", damage: 8, damageType: "necrotic" },
      meta,
      { isGM: false }
    );

    assert.ok(playerHtml.includes("spell-forge-card"));
    assert.ok(playerHtml.includes("#10b981"));
    assert.ok(playerHtml.includes("sf-anim-glow-pulse"));
    assert.equal(playerHtml.includes("<script>"), false, "Title must be XSS-escaped");
    assert.ok(playerHtml.includes("rune-circle.svg"));
    assert.ok(playerHtml.includes("sf-chat-btn"));
    assert.ok(playerHtml.includes('data-sf-action="applyDamage"'));
    assert.ok(playerHtml.includes('data-sf-spell-id="life-tether"'));
    assert.ok(playerHtml.includes('data-sf-caster-id="caster-1"'));
    assert.ok(playerHtml.includes('data-sf-target-id="target-1"'));
    assert.ok(playerHtml.includes('data-sf-damage="8"'));
    assert.ok(playerHtml.includes('data-sf-damage-type="necrotic"'));
    assert.ok(playerHtml.includes('data-sf-event="onDamage"'));
    assert.ok(playerHtml.includes('data-sf-gm-only="true"'));
    assert.match(playerHtml, /data-sf-action="applyDamage"[^>]*disabled|disabled[^>]*data-sf-action="applyDamage"/);

    const gmHtml = chat.renderChatCardHtml(
      chatConfig,
      { caster: "Wizard", target: "Goblin", damage: 8, damageType: "necrotic" },
      meta,
      { isGM: true }
    );
    const applyBtnMatch = gmHtml.match(/<button[^>]*data-sf-action="applyDamage"[^>]*>/);
    assert.ok(applyBtnMatch, "GM HTML must include applyDamage button");
    assert.equal(/\bdisabled\b/.test(applyBtnMatch[0]), false, "GM button must not be disabled for GM");

    for (const effect of ["glow-pulse", "typewriter", "shimmer", "shake", "fade-slide"]) {
      const html = chat.renderChatCardHtml(
        { ...chatConfig, textEffect: effect },
        { caster: "A", target: "B", damage: 1, damageType: "fire" },
        meta,
        { isGM: true }
      );
      assert.ok(html.includes(`sf-anim-${effect}`), `Expected class sf-anim-${effect}`);
    }
  });
});

describe("4. Animation engine lifecycle", () => {
  it("handles playEvent, step, persistent tag retention, stopByTag, clearAll, seek, getTimelineDuration", async () => {
    const { SpellAnimationEngine } = await importProjectModule("scripts/engine/animation-engine.js");
    const spell = readJson(path.join(ROOT_DIR, "spells", "life-tether.json"));

    const engine = new SpellAnimationEngine({
      assetBasePath: "/assets/textures/",
      tokenResolver: (id) => (id === "c1" ? { x: 100, y: 200 } : { x: 400, y: 200 })
    });

    assert.equal(engine.getActiveCount(), 0);

    const duration = engine.getTimelineDuration(spell, "onCast");
    assert.ok(typeof duration === "number" && duration > 0, "Expected positive timeline duration");

    const tag = "tether-c1-t1";
    engine.playEvent(spell, "onCast", {
      casterId: "c1",
      targetId: "t1",
      tag,
      casterName: "Wizard",
      targetName: "Goblin"
    });
    const afterPlay = engine.getActiveCount();
    assert.ok(afterPlay > 0, "Expected active layers after playEvent");

    // Step far past non-persistent durations; persistent layers must remain
    engine.step(500);
    assert.ok(engine.getActiveCount() > 0, "Layers should still be active at 500ms");

    engine.step(60000);
    const afterLongStep = engine.getActiveCount();
    assert.ok(afterLongStep > 0, "Persistent layers must remain active after long step");
    assert.ok(afterLongStep <= afterPlay, "Non-persistent layers should expire");

    // Stop by tag removes persistent layers for that tag
    engine.stopByTag(tag);
    assert.equal(engine.getActiveCount(), 0, "stopByTag must clear layers for that tag");

    // Seek works deterministically without throwing
    engine.playEvent(spell, "onCast", { casterId: "c1", targetId: "t1", tag: "seek-tag" });
    engine.seek(350);
    assert.ok(engine.getActiveCount() > 0, "Active layers expected at seek(350)");

    engine.clearAll();
    assert.equal(engine.getActiveCount(), 0, "clearAll must remove all layers");

    // Render with omitted ctx must not throw in Node
    assert.doesNotThrow(() => engine.render(null, 800, 600));
  });
});

describe("5. Upcasting & damage transfer math", () => {
  it("calculates max targets and damage transfer accurately", async () => {
    const { calculateMaxTargets, calculateTransferDamage } = await importProjectModule(
      "scripts/shared/spell-schema.js"
    );

    const mechanics = {
      baseLevel: 2,
      upcastBaseTargets: 1,
      upcastStepLevels: 1,
      upcastExtraTargets: 1,
      damageTransfer: {
        enabled: true,
        percent: 50,
        damageType: "necrotic",
        requireDmApproval: true
      }
    };

    assert.equal(calculateMaxTargets(mechanics, 1), 1);
    assert.equal(calculateMaxTargets(mechanics, 2), 1);
    assert.equal(calculateMaxTargets(mechanics, 3), 2);
    assert.equal(calculateMaxTargets(mechanics, 5), 4);

    assert.equal(calculateMaxTargets({ ...mechanics, upcastStepLevels: 2, upcastExtraTargets: 1 }, 4), 2);
    assert.equal(calculateMaxTargets({ ...mechanics, upcastStepLevels: 2, upcastExtraTargets: 1 }, 6), 3);

    const half = calculateTransferDamage(mechanics, 16);
    assert.equal(half, 8);
    assert.equal(calculateTransferDamage(mechanics, 0), 0);
    assert.equal(
      calculateTransferDamage({ ...mechanics, damageTransfer: { enabled: false, percent: 50 } }, 20),
      0
    );
  });
});

describe("6. Pure-Node ZIP builder", () => {
  it("collects only Foundry runtime files and produces a valid ZIP buffer", async () => {
    const { buildZipBuffer, collectFoundryFiles } = await importProjectModule("studio/zip-builder.mjs");

    const entries = collectFoundryFiles(ROOT_DIR, "life-tether-spell");
    const paths = new Set(entries.map((e) => e.path));

    assert.ok(paths.has("life-tether-spell/module.json"));
    assert.ok(paths.has("life-tether-spell/scripts/main.js"));
    assert.ok(paths.has("life-tether-spell/scripts/shared/encounter-roster.js"));
    assert.ok(paths.has("life-tether-spell/styles/spell-forge.css"));
    assert.ok(paths.has("life-tether-spell/spells/life-tether.json"));
    for (const id of STARTER_SPELLS) {
      assert.ok(paths.has(`life-tether-spell/spells/${id}.json`), `ZIP missing spell: ${id}.json`);
    }
    assert.ok(paths.has("life-tether-spell/assets/textures/rune-circle.svg"));

    for (const p of paths) {
      assert.equal(p.includes("\\"), false, `ZIP entry must use forward slashes: ${p}`);
      assert.equal(/\/(studio|tests|\.github|\.git|node_modules|dist)\//.test(p), false, `Excluded dir leaked: ${p}`);
      assert.equal(/playtest\.(html|css|js)$/i.test(p), false, `playtest asset leaked into ZIP: ${p}`);
      assert.equal(p.endsWith("/task.md"), false, "task.md must be excluded");
      assert.equal(p.endsWith("/start-studio.bat"), false, "start-studio.bat must be excluded");
    }

    const zipBuf = buildZipBuffer(entries);
    const parsed = parseZipEntries(zipBuf);
    assert.equal(parsed.length, entries.length);

    const parsedNames = new Set(parsed.map((e) => e.name));
    assert.ok(parsedNames.has("life-tether-spell/module.json"));
    assert.ok(parsedNames.has("life-tether-spell/scripts/main.js"));
  });
});

describe("7. Studio HTTP API integration tests", () => {
  let server;
  let port;
  let tempDir;
  let tempConfigPath;
  let originalIndexBytes;
  const tempSpellId = "temp-verify-spell";
  const tempTexName = "temp-verify-icon.svg";

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    // Safety cleanup in case a test failed mid-flight
    const tempSpellPath = path.join(ROOT_DIR, "spells", `${tempSpellId}.json`);
    if (fs.existsSync(tempSpellPath)) fs.unlinkSync(tempSpellPath);
    const tempTexPath = path.join(ROOT_DIR, "assets", "textures", tempTexName);
    if (fs.existsSync(tempTexPath)) fs.unlinkSync(tempTexPath);
    if (originalIndexBytes) {
      fs.writeFileSync(path.join(ROOT_DIR, "spells", "index.json"), originalIndexBytes);
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("starts createStudioServer on ephemeral port and serves full REST & static contract", async () => {
    const { createStudioServer } = await importProjectModule("studio/server.mjs");
    originalIndexBytes = fs.readFileSync(path.join(ROOT_DIR, "spells", "index.json"));

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-verify-"));
    tempConfigPath = path.join(tempDir, "studio-config.json");

    server = createStudioServer({ rootDir: ROOT_DIR, configPath: tempConfigPath });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    // Static smoke checks
    for (const staticPath of [
      "/",
      "/studio.css",
      "/app.js",
      "/playtest",
      "/playtest.html",
      "/playtest.css",
      "/playtest.js",
      "/styles/spell-forge.css",
      "/scripts/shared/spell-schema.js"
    ]) {
      const res = await fetch(`${base}${staticPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${staticPath}`);
      if (staticPath === "/playtest" || staticPath === "/playtest.html") {
        assert.ok((res.headers.get("content-type") || "").includes("text/html"));
      }
    }

    // GET /api/spells
    const listRes = await fetch(`${base}/api/spells`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.ok(Array.isArray(listJson.spells) && listJson.spells.length >= 4);

    // GET /api/spells/life-tether
    const ltRes = await fetch(`${base}/api/spells/life-tether`);
    assert.equal(ltRes.status, 200);
    const ltJson = await ltRes.json();
    assert.equal(ltJson.id, "life-tether");

    // GET nonexistent spell -> 404
    const missRes = await fetch(`${base}/api/spells/does-not-exist-verify`);
    assert.equal(missRes.status, 404);

    // PUT / GET / DELETE round-trip for temp spell
    const tempSpell = {
      ...ltJson,
      id: tempSpellId,
      name: "Temp Verify Spell"
    };
    const putRes = await fetch(`${base}/api/spells/${tempSpellId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tempSpell)
    });
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.equal(putJson.ok, true);
    assert.equal(putJson.spell.id, tempSpellId);

    const getTempRes = await fetch(`${base}/api/spells/${tempSpellId}`);
    assert.equal(getTempRes.status, 200);
    assert.equal((await getTempRes.json()).name, "Temp Verify Spell");

    const delRes = await fetch(`${base}/api/spells/${tempSpellId}`, { method: "DELETE" });
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).ok, true);
    assert.equal(fs.existsSync(path.join(ROOT_DIR, "spells", `${tempSpellId}.json`)), false);

    // Restore exact original spells/index.json formatting
    fs.writeFileSync(path.join(ROOT_DIR, "spells", "index.json"), originalIndexBytes);

    // GET /api/textures
    const texListRes = await fetch(`${base}/api/textures`);
    assert.equal(texListRes.status, 200);
    const texListJson = await texListRes.json();
    const texNames = texListJson.textures.map((t) => t.name);
    assert.ok(texNames.includes("rune-circle.svg"));
    assert.ok(texNames.includes("spark-orb.svg"));

    // POST / DELETE temp SVG texture
    const svgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>').toString("base64");
    const postTexRes = await fetch(`${base}/api/textures`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: tempTexName,
        dataBase64: `data:image/svg+xml;base64,${svgB64}`
      })
    });
    assert.equal(postTexRes.status, 200);
    const postTexJson = await postTexRes.json();
    assert.equal(postTexJson.ok, true);
    assert.equal(postTexJson.texture.name, tempTexName);

    const delTexRes = await fetch(`${base}/api/textures/${tempTexName}`, { method: "DELETE" });
    assert.equal(delTexRes.status, 200);
    assert.equal(fs.existsSync(path.join(ROOT_DIR, "assets", "textures", tempTexName)), false);

    // GET / PUT /api/config (isolated temp configPath)
    const getCfgRes = await fetch(`${base}/api/config`);
    assert.equal(getCfgRes.status, 200);
    const targetPushDir = path.join(tempDir, "foundry-push");
    const putCfgRes = await fetch(`${base}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localFoundryPath: targetPushDir })
    });
    assert.equal(putCfgRes.status, 200);
    const getCfg2 = await (await fetch(`${base}/api/config`)).json();
    assert.equal(getCfg2.localFoundryPath, targetPushDir);

    // POST /api/push/local
    const pushRes = await fetch(`${base}/api/push/local`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetDir: targetPushDir })
    });
    assert.equal(pushRes.status, 200);
    const pushJson = await pushRes.json();
    assert.equal(pushJson.ok, true);
    assert.ok(pushJson.fileCount > 0);
    assert.ok(fs.existsSync(path.join(targetPushDir, "module.json")));
    assert.ok(fs.existsSync(path.join(targetPushDir, "scripts", "main.js")));
    assert.ok(fs.existsSync(path.join(targetPushDir, "styles", "spell-forge.css")));
    assert.ok(fs.existsSync(path.join(targetPushDir, "spells", "life-tether.json")));
    assert.ok(fs.existsSync(path.join(targetPushDir, "assets", "textures", "rune-circle.svg")));
    assert.equal(fs.existsSync(path.join(targetPushDir, "studio")), false);
    assert.equal(fs.existsSync(path.join(targetPushDir, "tests")), false);
    assert.equal(fs.existsSync(path.join(targetPushDir, ".github")), false);
    assert.equal(fs.existsSync(path.join(targetPushDir, "task.md")), false);

    // GET /api/export/zip
    const zipRes = await fetch(`${base}/api/export/zip`);
    assert.equal(zipRes.status, 200);
    assert.ok((zipRes.headers.get("content-type") || "").includes("application/zip"));
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const parsedZip = parseZipEntries(zipBuf);
    assert.ok(parsedZip.some((e) => e.name === "life-tether-spell/module.json"));

    // Path traversal rejection (raw HTTP so '..' is not normalized away by fetch)
    for (const badPath of [
      "/assets/../../module.json",
      "/assets/%2e%2e/%2e%2e/module.json",
      "/scripts/../studio/server.mjs",
      "/spells/../../task.md"
    ]) {
      const r = await rawHttpGet(port, badPath);
      assert.ok(
        [400, 403, 404].includes(r.statusCode),
        `Expected 400/403/404 for traversal ${badPath}, got ${r.statusCode}`
      );
    }
  });
});

describe("8. Milestone 2: Engine text toggle & repo emoji check", () => {
  it("defaults SpellAnimationEngine text rendering to OFF and supports setTextEnabled/forceText", async () => {
    const { SpellAnimationEngine } = await importProjectModule("scripts/engine/animation-engine.js");
    const engine = new SpellAnimationEngine({
      assetBasePath: "/assets/textures/",
      tokenResolver: (id) => (id === "c1" ? { x: 100, y: 200 } : { x: 300, y: 200 })
    });

    assert.equal(engine.isTextEnabled(), false, "Text must default to OFF");
    engine.setTextEnabled(true);
    assert.equal(engine.isTextEnabled(), true);
    engine.setTextEnabled(false);
    assert.equal(engine.isTextEnabled(), false);

    // Mock 2D canvas context to verify fillText is skipped when OFF and called when forced/ON
    let fillTextCalls = 0;
    const mockCtx = {
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      scale() {},
      beginPath() {},
      arc() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fill() {},
      fillRect() {},
      clearRect() {},
      strokeText() {},
      measureText(t) { return { width: String(t).length * 8 }; },
      fillText() { fillTextCalls += 1; },
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; },
      setLineDash() {}
    };

    const spell = {
      id: "text-toggle-test",
      events: {
        onCast: {
          visuals: [],
          texts: [
            {
              id: "t1",
              name: "Banner",
              enabled: true,
              text: "TEST",
              preset: "popScale",
              anchor: "target",
              delay: 0,
              duration: 1000,
              fadeIn: 10,
              fadeOut: 10,
              fontSize: 20,
              color: "#ffffff"
            }
          ]
        }
      }
    };

    engine.playEvent(spell, "onCast", { casterId: "c1", targetId: "t1" });
    engine.seek(200);
    engine.render(mockCtx, 600, 400);
    assert.equal(fillTextCalls, 0, "Text must not render when isTextEnabled() is false");

    engine.setTextEnabled(true);
    engine.render(mockCtx, 600, 400);
    assert.ok(fillTextCalls > 0, "Text must render when setTextEnabled(true)");

    engine.setTextEnabled(false);
    engine.clearAll();
    fillTextCalls = 0;
    engine.playEvent(spell, "onCast", { casterId: "c1", targetId: "t1", forceText: true });
    engine.seek(200);
    engine.render(mockCtx, 600, 400);
    assert.ok(fillTextCalls > 0, "forceText: true must render even when global text is OFF");
  });

  it("contains zero emojis across scripts, styles, studio, spells, assets, and README", () => {
    const checkFiles = [
      ...walkFiles(path.join(ROOT_DIR, "scripts")),
      ...walkFiles(path.join(ROOT_DIR, "styles")),
      ...walkFiles(path.join(ROOT_DIR, "studio")),
      ...walkFiles(path.join(ROOT_DIR, "spells")),
      ...walkFiles(path.join(ROOT_DIR, "assets")),
      path.join(ROOT_DIR, "README.md"),
      path.join(ROOT_DIR, "module.json")
    ].filter((f) => fs.existsSync(f) && /\.(js|mjs|json|css|html|svg|md)$/i.test(f));

    for (const file of checkFiles) {
      const text = fs.readFileSync(file, "utf8");
      assert.equal(EMOJI_RE.test(text), false, `Emoji found in ${path.relative(ROOT_DIR, file)}`);
    }
  });
});

describe("9. Milestone 2: Targeting, dice, and friendly-fire math", () => {
  it("computes upcast formulas and rolls dice deterministically", async () => {
    const tm = await importProjectModule("scripts/shared/targeting-math.js");

    assert.equal(
      tm.computeUpcastFormula({ formula: "8d6", upcastDice: "1d6", upcastStepLevels: 1, bonus: 0 }, 3, 3),
      "8d6"
    );
    assert.equal(
      tm.computeUpcastFormula({ formula: "8d6", upcastDice: "1d6", upcastStepLevels: 1, bonus: 0 }, 3, 5),
      "10d6"
    );
    assert.equal(
      tm.computeUpcastFormula({ formula: "8d6", upcastDice: "1d8", upcastStepLevels: 1, bonus: 2 }, 3, 4),
      "8d6 + 1d8 + 2"
    );

    const roll = tm.rollDiceFormula("2d6 + 4", () => 0.5); // floor(0.5*6)+1 = 4 per die
    assert.equal(roll.total, 12);
    assert.ok(roll.breakdown.includes("4"));
    assert.ok(Array.isArray(roll.terms) && roll.terms.length === 2);
  });

  it("checks AoE geometry for sphere, cube, cone, and line, plus ally/enemy classification", async () => {
    const tm = await importProjectModule("scripts/shared/targeting-math.js");
    const casterPos = { x: 100, y: 200 };
    const origin = { x: 300, y: 200 };

    // Sphere
    assert.equal(tm.isPointInAoe({ point: { x: 340, y: 200 }, origin, casterPos, shape: "sphere", sizePx: 100 }), true);
    assert.equal(tm.isPointInAoe({ point: { x: 460, y: 200 }, origin, casterPos, shape: "sphere", sizePx: 100 }), false);

    // Cube (centered at origin, side 100 => +/-50)
    assert.equal(tm.isPointInAoe({ point: { x: 340, y: 240 }, origin, casterPos, shape: "cube", sizePx: 100 }), true);
    assert.equal(tm.isPointInAoe({ point: { x: 370, y: 200 }, origin, casterPos, shape: "cube", sizePx: 100 }), false);

    // Cone (from casterPos toward origin, length 200)
    assert.equal(tm.isPointInAoe({ point: { x: 220, y: 200 }, origin, casterPos, shape: "cone", sizePx: 200 }), true);
    assert.equal(tm.isPointInAoe({ point: { x: 50, y: 200 }, origin, casterPos, shape: "cone", sizePx: 200 }), false);
    assert.equal(tm.isPointInAoe({ point: { x: 200, y: 360 }, origin, casterPos, shape: "cone", sizePx: 200 }), false);

    // Line (from casterPos through origin, width 30, length 250)
    assert.equal(tm.isPointInAoe({ point: { x: 250, y: 205 }, origin, casterPos, shape: "line", sizePx: 250, widthPx: 30 }), true);
    assert.equal(tm.isPointInAoe({ point: { x: 250, y: 260 }, origin, casterPos, shape: "line", sizePx: 250, widthPx: 30 }), false);

    // findTokensInAoe
    const tokens = [
      { id: "wizard", x: 100, y: 200, disposition: "friendly", isAlly: true },
      { id: "cleric", x: 310, y: 220, disposition: "friendly", isAlly: true },
      { id: "goblin", x: 290, y: 190, disposition: "hostile" },
      { id: "far-orc", x: 700, y: 200, disposition: "hostile" }
    ];
    const res = tm.findTokensInAoe({
      tokens,
      origin,
      casterPos,
      casterId: "wizard",
      shape: "sphere",
      sizePx: 100,
      includeCaster: false
    });
    assert.equal(res.inside.length, 2);
    assert.equal(res.enemies.length, 1);
    assert.equal(res.enemies[0].id, "goblin");
    assert.equal(res.allies.length, 1);
    assert.equal(res.allies[0].id, "cleric");
  });

  it("computes friendly-fire limits, target damage, and actor feature detection", async () => {
    const tm = await importProjectModule("scripts/shared/targeting-math.js");

    assert.equal(tm.computeFriendlyFireLimit("sculpt", { castLevel: 3 }), 4);
    assert.equal(tm.computeFriendlyFireLimit("careful", { chaMod: 3 }), 3);
    assert.equal(tm.computeFriendlyFireLimit("careful", { chaMod: 0 }), 1);
    assert.equal(tm.computeFriendlyFireLimit("none", { castLevel: 5, chaMod: 5 }), 0);

    assert.equal(tm.computeTargetDamage({ totalDamage: 29, saveOutcome: "failed", halfOnSave: true, protection: "sculpt" }), 0);
    assert.equal(tm.computeTargetDamage({ totalDamage: 29, saveOutcome: "failed", halfOnSave: true, protection: "careful" }), 14);
    assert.equal(tm.computeTargetDamage({ totalDamage: 29, saveOutcome: "saved", halfOnSave: true, protection: "none" }), 14);
    assert.equal(tm.computeTargetDamage({ totalDamage: 29, saveOutcome: "saved", halfOnSave: false, protection: "none" }), 0);
    assert.equal(tm.computeTargetDamage({ totalDamage: 29, saveOutcome: "failed", halfOnSave: true, protection: "none" }), 29);

    const evoker = {
      items: [{ name: "Sculpt Spells" }],
      system: { abilities: { cha: { mod: 2 } } }
    };
    const evokerDet = tm.detectActorProtection(evoker, { school: "evocation" });
    assert.equal(evokerDet.hasSculpt, true);
    assert.equal(evokerDet.hasCareful, false);
    assert.equal(evokerDet.defaultMode, "sculpt");

    const sorc = {
      items: new Map([["1", { name: "Careful Spell" }]]),
      system: { abilities: { cha: { mod: 4 } } }
    };
    const sorcDet = tm.detectActorProtection(sorc, { school: "evocation" });
    assert.equal(sorcDet.hasCareful, true);
    assert.equal(sorcDet.defaultMode, "careful");
    assert.equal(sorcDet.chaMod, 4);
  });
});

describe("10. Milestone 2: Resolution Chat Card renderer", () => {
  it("renders dice total/breakdown, target rows, actions, and gmOnly state", async () => {
    const { renderResolutionCardHtml } = await importProjectModule("scripts/shared/chat-renderer.js");

    const resolution = {
      spellId: "fireball",
      spellName: "Fireball",
      accentColor: "#ff6a1a",
      icon: "spark-orb.svg",
      castLevel: 3,
      casterId: "caster",
      casterName: "Wizard",
      rollFormula: "8d6",
      rollTotal: 28,
      rollBreakdown: "[4, 3, 5, 2, 4, 3, 4, 3]",
      damageType: "fire",
      saveAbility: "dex",
      saveDc: 15,
      halfOnSave: true,
      protectionMode: "sculpt",
      targets: [
        {
          tokenId: "cleric",
          name: "Cleric",
          isAlly: true,
          protection: "sculpt",
          saveOutcome: "auto-saved",
          saveRollTotal: null,
          calculatedDamage: 0,
          applied: false,
          appliedDamage: null
        },
        {
          tokenId: "goblin",
          name: "Goblin <script>x</script>",
          isAlly: false,
          protection: "none",
          saveOutcome: "pending",
          saveRollTotal: null,
          calculatedDamage: 28,
          applied: false,
          appliedDamage: null
        }
      ]
    };

    const playerHtml = renderResolutionCardHtml(resolution, { isGM: false, assetBasePath: "/assets/textures/" });
    assert.ok(playerHtml.includes("sf-resolution-card"));
    assert.ok(playerHtml.includes("28"));
    assert.ok(playerHtml.includes("8d6"));
    assert.ok(playerHtml.includes("Cleric"));
    assert.equal(playerHtml.includes("<script>"), false, "Target name must be XSS-escaped");
    assert.ok(playerHtml.includes('data-sf-action="rollSave"'));
    assert.ok(playerHtml.includes('data-sf-action="rollAllSaves"'));
    assert.ok(playerHtml.includes('data-sf-action="applyTargetDamage"'));
    assert.ok(playerHtml.includes('data-sf-action="applyAllDamage"'));

    // gmOnly buttons must be disabled for player view
    const applyAllMatch = playerHtml.match(/<button[^>]*data-sf-action="applyAllDamage"[^>]*>/);
    assert.ok(applyAllMatch && /\bdisabled\b/.test(applyAllMatch[0]), "applyAllDamage must be disabled for player");
    const gmHtml = renderResolutionCardHtml(resolution, { isGM: true, assetBasePath: "/assets/textures/" });
    const applyAllGm = gmHtml.match(/<button[^>]*data-sf-action="applyAllDamage"[^>]*>/);
    assert.ok(applyAllGm && !/\bdisabled\b/.test(applyAllGm[0]), "applyAllDamage must be enabled for GM");
  });
});

describe("11. Milestone 3: DM vs Player resolution view & whisper cards", () => {
  it("differentiates viewRole gm vs player for saveRollDetail and ally/enemy Roll Save buttons", async () => {
    const { renderResolutionCardHtml, renderWhisperCardHtml } = await importProjectModule(
      "scripts/shared/chat-renderer.js"
    );

    const resolution = {
      spellId: "fireball",
      spellName: "Fireball",
      accentColor: "#ff6a1a",
      castLevel: 3,
      casterId: "caster",
      casterName: "Wizard",
      rollFormula: "8d6",
      rollTotal: 28,
      rollBreakdown: "[4, 3, 5, 2, 4, 3, 4, 3]",
      damageType: "fire",
      saveAbility: "dex",
      saveDc: 15,
      halfOnSave: true,
      protectionMode: "none",
      targets: [
        {
          tokenId: "cleric",
          name: "Cleric",
          isAlly: true,
          protection: "none",
          saveOutcome: "pending",
          saveRollTotal: null,
          saveRollDetail: null,
          calculatedDamage: 28,
          applied: false,
          appliedDamage: null
        },
        {
          tokenId: "goblin",
          name: "Goblin",
          isAlly: false,
          protection: "none",
          saveOutcome: "pending",
          saveRollTotal: null,
          saveRollDetail: null,
          calculatedDamage: 28,
          applied: false,
          appliedDamage: null
        },
        {
          tokenId: "orc",
          name: "Orc",
          isAlly: false,
          protection: "none",
          saveOutcome: "failed",
          saveRollTotal: 4,
          saveRollDetail: "d20:3 +1",
          calculatedDamage: 28,
          applied: false,
          appliedDamage: null
        }
      ]
    };

    const dmHtml = renderResolutionCardHtml(resolution, { viewRole: "gm", showDmBadges: true });
    assert.ok(dmHtml.includes("d20:3 +1"), "DM view must show NPC saveRollDetail math");
    assert.ok(dmHtml.includes("sf-dm-badge"), "DM view must show DM badge when showDmBadges is true");
    const dmGoblinSave = dmHtml.match(/<button[^>]*data-sf-action="rollSave"[^>]*data-sf-target-id="goblin"[^>]*>/);
    assert.ok(dmGoblinSave && !/\bdisabled\b/.test(dmGoblinSave[0]), "DM can roll enemy saves");

    const playerHtml = renderResolutionCardHtml(resolution, { viewRole: "player" });
    assert.equal(playerHtml.includes("d20:3 +1"), false, "Player view must hide NPC saveRollDetail math");
    const plGoblinSave = playerHtml.match(/<button[^>]*data-sf-action="rollSave"[^>]*data-sf-target-id="goblin"[^>]*>/);
    const plClericSave = playerHtml.match(/<button[^>]*data-sf-action="rollSave"[^>]*data-sf-target-id="cleric"[^>]*>/);
    const plRollAll = playerHtml.match(/<button[^>]*data-sf-action="rollAllSaves"[^>]*>/);
    const plApplyAll = playerHtml.match(/<button[^>]*data-sf-action="applyAllDamage"[^>]*>/);
    assert.ok(plGoblinSave && /\bdisabled\b/.test(plGoblinSave[0]), "Player enemy Roll Save must be disabled");
    assert.ok(plClericSave && !/\bdisabled\b/.test(plClericSave[0]), "Player ally Roll Save must remain enabled");
    assert.ok(plRollAll && /\bdisabled\b/.test(plRollAll[0]), "Player Roll All Saves must be disabled");
    assert.ok(plApplyAll && /\bdisabled\b/.test(plApplyAll[0]), "Player Apply All Damage must be disabled");

    // Whisper card XSS + markdown + DM ONLY badge
    const whisper = renderWhisperCardHtml({
      title: "Secret Note <script>bad()</script>",
      body: ["**Goblin** rolled *3* on save.", "<img src=x onerror=alert(1)>"],
      accentColor: "#f59e0b",
      badge: "DM ONLY"
    });
    assert.ok(whisper.includes("sf-whisper-card"));
    assert.ok(whisper.includes("sf-dm-badge"));
    assert.ok(whisper.includes("DM ONLY"));
    assert.ok(whisper.includes("<strong>Goblin</strong>"));
    assert.ok(whisper.includes("<em>3</em>"));
    assert.equal(whisper.includes("<script>"), false, "Whisper title must be XSS-escaped");
    assert.equal(whisper.includes("<img"), false, "Whisper body must be XSS-escaped");
  });
});

describe("12. Milestone 4: Concentration, Attack Rolls, Roster, and Healing", () => {
  it("computes concentration DC, attack hits/misses/crits/fumbles, and crit formula doubling", async () => {
    const tm = await importProjectModule("scripts/shared/targeting-math.js");

    assert.equal(tm.computeConcentrationDc(0), 10);
    assert.equal(tm.computeConcentrationDc(16), 10);
    assert.equal(tm.computeConcentrationDc(22), 11);
    assert.equal(tm.computeConcentrationDc(35), 17);

    // Hit (nat 12 -> 12+5=17 vs AC 15)
    const hit = tm.rollAttackRoll({ toHit: 5, targetAc: 15, rng: () => 0.55 }); // floor(0.55*20)+1 = 12
    assert.equal(hit.nat, 12);
    assert.equal(hit.hit, true);
    assert.equal(hit.crit, false);
    assert.equal(hit.fumble, false);

    // Miss (nat 5 -> 5+5=10 vs AC 15)
    const miss = tm.rollAttackRoll({ toHit: 5, targetAc: 15, rng: () => 0.2 }); // 5
    assert.equal(miss.nat, 5);
    assert.equal(miss.hit, false);

    // Nat 20 crit always hits
    const crit = tm.rollAttackRoll({ toHit: -5, targetAc: 30, rng: () => 0.99 }); // 20
    assert.equal(crit.nat, 20);
    assert.equal(crit.crit, true);
    assert.equal(crit.hit, true);

    // Nat 1 fumble always misses
    const fumble = tm.rollAttackRoll({ toHit: 20, targetAc: 5, rng: () => 0 }); // 1
    assert.equal(fumble.nat, 1);
    assert.equal(fumble.fumble, true);
    assert.equal(fumble.hit, false);

    assert.equal(tm.doubleDiceFormulaForCrit("1d6 + 2"), "2d6 + 2");
    assert.equal(tm.doubleDiceFormulaForCrit("4d6"), "8d6");
    assert.equal(tm.doubleDiceFormulaForCrit("2d8 + 1d6 + 3"), "4d8 + 2d6 + 3");
  });

  it("validates HERO_PRESETS, MONSTER_PRESETS, and createAttackSpellStub", async () => {
    const roster = await importProjectModule("scripts/shared/encounter-roster.js");
    assert.ok(roster.HERO_PRESETS.length >= 3);
    assert.ok(roster.MONSTER_PRESETS.length >= 4);

    const wiz = roster.HERO_PRESETS.find((h) => h.name === "Wizard");
    const gob = roster.MONSTER_PRESETS.find((m) => m.name === "Goblin");
    assert.ok(wiz && gob);
    assert.ok(Array.isArray(wiz.attacks) && wiz.attacks.length >= 2);
    assert.ok(Array.isArray(gob.attacks) && gob.attacks.length >= 2);

    const meleeStub = roster.createAttackSpellStub(gob.attacks[0]);
    assert.ok(meleeStub.events?.onCast?.visuals?.some((v) => v.type === "slash"));
    assert.deepEqual(meleeStub.events?.onCast?.texts, []);

    const rangedStub = roster.createAttackSpellStub(gob.attacks[1]);
    assert.ok(rangedStub.events?.onCast?.visuals?.some((v) => v.type === "projectile"));
    assert.deepEqual(rangedStub.events?.onCast?.texts, []);
  });

  it("renders concentration, attack, and healing cards for DM vs Player views", async () => {
    const chat = await importProjectModule("scripts/shared/chat-renderer.js");

    // Concentration pending -> enabled in both DM and Player views
    const concDm = chat.renderConcentrationCheckHtml({
      casterId: "caster",
      casterName: "Wizard",
      spellId: "life-tether",
      spellName: "Life Tether",
      damage: 24,
      dc: 12,
      status: "pending",
      viewRole: "gm"
    });
    const concPl = chat.renderConcentrationCheckHtml({
      casterId: "caster",
      casterName: "Wizard",
      spellId: "life-tether",
      spellName: "Life Tether",
      damage: 24,
      dc: 12,
      status: "pending",
      viewRole: "player"
    });
    assert.ok(concDm.includes("sf-conc-card"));
    assert.ok(concDm.includes("DC 12"));
    assert.ok(!/\bdisabled\b/.test(concDm.match(/<button[^>]*data-sf-action="rollConcentration"[^>]*>/)[0]));
    assert.ok(!/\bdisabled\b/.test(concPl.match(/<button[^>]*data-sf-action="rollConcentration"[^>]*>/)[0]));

    const concHeld = chat.renderConcentrationCheckHtml({
      casterId: "caster",
      casterName: "Wizard",
      spellId: "life-tether",
      spellName: "Life Tether",
      damage: 24,
      dc: 12,
      status: "held",
      rollTotal: 16,
      rollDetail: "d20:14 +2",
      viewRole: "gm"
    });
    assert.ok(/HELD/i.test(concHeld));
    const concBroken = chat.renderConcentrationCheckHtml({
      casterId: "caster",
      casterName: "Wizard",
      spellId: "life-tether",
      spellName: "Life Tether",
      damage: 24,
      dc: 12,
      status: "broken",
      rollTotal: 7,
      rollDetail: "d20:5 +2",
      viewRole: "gm"
    });
    assert.ok(/BROKEN/i.test(concBroken));

    // Attack card: hit enabled in DM, disabled in Player; miss disabled
    const atkHitDm = chat.renderAttackCardHtml({
      attackerId: "gob",
      attackerName: "Goblin",
      targetId: "wiz",
      targetName: "Wizard",
      actionName: "Shortbow",
      attackRoll: { nat: 14, toHit: 4, total: 18, targetAc: 12, hit: true, crit: false, fumble: false, detail: "d20:14 +4" },
      damageFormula: "1d6+2",
      damageTotal: 7,
      damageBreakdown: "[5]+2",
      damageType: "piercing",
      viewRole: "gm"
    });
    const atkHitPl = chat.renderAttackCardHtml({
      attackerId: "gob",
      attackerName: "Goblin",
      targetId: "wiz",
      targetName: "Wizard",
      actionName: "Shortbow",
      attackRoll: { nat: 14, toHit: 4, total: 18, targetAc: 12, hit: true, crit: false, fumble: false, detail: "d20:14 +4" },
      damageFormula: "1d6+2",
      damageTotal: 7,
      damageBreakdown: "[5]+2",
      damageType: "piercing",
      viewRole: "player"
    });
    const atkCrit = chat.renderAttackCardHtml({
      attackerId: "gob",
      attackerName: "Goblin",
      targetId: "wiz",
      targetName: "Wizard",
      actionName: "Shortbow",
      attackRoll: { nat: 20, toHit: 4, total: 24, targetAc: 12, hit: true, crit: true, fumble: false, detail: "d20:20 +4" },
      damageFormula: "2d6+2",
      damageTotal: 11,
      damageBreakdown: "[4,5]+2",
      damageType: "piercing",
      viewRole: "gm"
    });
    const atkMiss = chat.renderAttackCardHtml({
      attackerId: "gob",
      attackerName: "Goblin",
      targetId: "wiz",
      targetName: "Wizard",
      actionName: "Shortbow",
      attackRoll: { nat: 3, toHit: 4, total: 7, targetAc: 12, hit: false, crit: false, fumble: false, detail: "d20:3 +4" },
      damageFormula: "1d6+2",
      damageTotal: 0,
      damageBreakdown: "",
      damageType: "piercing",
      viewRole: "gm"
    });
    assert.ok(atkHitDm.includes("sf-hit-pill"));
    assert.ok(atkCrit.includes("sf-crit-pill"));
    assert.ok(atkMiss.includes("sf-miss-pill"));
    assert.ok(!/\bdisabled\b/.test(atkHitDm.match(/<button[^>]*data-sf-action="applyAttackDamage"[^>]*>/)[0]));
    assert.ok(/\bdisabled\b/.test(atkHitPl.match(/<button[^>]*data-sf-action="applyAttackDamage"[^>]*>/)[0]));
    const missBtn = atkMiss.match(/<button[^>]*data-sf-action="applyAttackDamage"[^>]*>/);
    assert.ok(!missBtn || /\bdisabled\b/.test(missBtn[0]));

    // Healing resolution card
    const healHtml = chat.renderResolutionCardHtml(
      {
        spellId: "healing-word",
        spellName: "Healing Word",
        isHealing: true,
        accentColor: "#10b981",
        castLevel: 1,
        casterId: "cleric",
        casterName: "Cleric",
        rollFormula: "1d4+4",
        rollTotal: 7,
        rollBreakdown: "[3]+4",
        damageType: "healing",
        targets: [
          {
            tokenId: "wiz",
            name: "Wizard",
            isAlly: true,
            protection: "none",
            saveOutcome: "none",
            saveRollTotal: null,
            calculatedDamage: 7,
            applied: false,
            appliedDamage: null
          }
        ]
      },
      { viewRole: "gm" }
    );
    assert.ok(healHtml.includes("sf-heal-pill") || /HEAL/i.test(healHtml));
    assert.ok(/Healing/i.test(healHtml));
  });
});

describe("13. Milestone 5: EVENT_LABELS, overlayColors, tagColorOverrides & zero CDNs", () => {
  it("exports EVENT_LABELS, validates overlayColors, and checks life-tether.json explicit colors", async () => {
    const schema = await importProjectModule("scripts/shared/spell-schema.js");
    assert.equal(schema.EVENT_LABELS.onCast, "Cast");
    assert.equal(schema.EVENT_LABELS.onDamage, "Damage");
    assert.equal(schema.EVENT_LABELS.onLosBreak, "LoS Lost");
    assert.equal(schema.EVENT_LABELS.onLosRestore, "LoS Clear");
    assert.equal(schema.EVENT_LABELS.onEnd, "End");
    assert.equal(schema.EVENT_LABELS.onNoTargets, "No Target");
    assert.equal(schema.EVENT_LABELS.onTargetLimit, "Limit");

    const lt = readJson(path.join(ROOT_DIR, "spells", "life-tether.json"));
    assert.equal(lt.mechanics.overlayColors.losBlockedColor, "#ff6b2b");
    assert.equal(lt.mechanics.overlayColors.rangeRingColor, "#39ff88");
    assert.equal(lt.mechanics.overlayColors.targetPickColor, "#39ff88");

    const normalized = schema.normalizeSpell({ id: "legacy", name: "Legacy" });
    assert.ok(normalized.mechanics.overlayColors?.losBlockedColor);
    assert.ok(normalized.mechanics.overlayColors?.rangeRingColor);
    assert.ok(normalized.mechanics.overlayColors?.targetPickColor);
  });

  it("supports SpellAnimationEngine setTagColorOverride, clearTagColorOverride, and cleanup", async () => {
    const { SpellAnimationEngine } = await importProjectModule("scripts/engine/animation-engine.js");
    const spell = readJson(path.join(ROOT_DIR, "spells", "life-tether.json"));
    const engine = new SpellAnimationEngine({
      assetBasePath: "/assets/textures/",
      tokenResolver: (id) => (id === "c1" ? { x: 100, y: 200 } : { x: 350, y: 200 })
    });

    engine.playEvent(spell, "onCast", { casterId: "c1", targetId: "t1", tag: "tether:1" });
    engine.setTagColorOverride("tether:1", "#ff00aa");
    const ov = engine.getTagColorOverride("tether:1");
    assert.ok(ov && ov.color.toLowerCase() === "#ff00aa");

    engine.setTagColorOverride("tether:1", { color: "#ff6b2b", secondaryColor: "#aa2200" });
    assert.equal(engine.getTagColorOverride("tether:1").color.toLowerCase(), "#ff6b2b");
    assert.equal(engine.getTagColorOverride("tether:1").secondaryColor.toLowerCase(), "#aa2200");

    engine.clearTagColorOverride("tether:1");
    assert.equal(engine.getTagColorOverride("tether:1"), null);

    engine.setTagColorOverride("tether:1", "#ff00aa");
    engine.stopByTag("tether:1");
    assert.equal(engine.getTagColorOverride("tether:1"), null, "stopByTag should clear tag override");

    engine.setTagColorOverride("tether:2", "#00ffaa");
    engine.clearAll();
    assert.equal(engine.getTagColorOverride("tether:2"), null, "clearAll should clear all tag overrides");
  });

  it("contains zero external CDN URLs in HTML and CSS files", () => {
    const uiFiles = [
      ...walkFiles(path.join(ROOT_DIR, "studio", "public")).filter((f) => /\.(html|css)$/i.test(f)),
      ...walkFiles(path.join(ROOT_DIR, "styles")).filter((f) => /\.css$/i.test(f))
    ];
    for (const file of uiFiles) {
      const text = fs.readFileSync(file, "utf8");
      assert.equal(
        /https?:\/\/(fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg\.|jsdelivr)/i.test(text),
        false,
        `External CDN URL found in ${path.relative(ROOT_DIR, file)}`
      );
    }
  });
});

describe("14. Milestone 5: Mock Foundry VTT v11/v12 + D&D 5e v3/v4 Integration Suite", () => {
  it("exercises init/ready, diagnostics, dedup casts, LoS tint, GM socket RPC, player-safe chat, v4 saves, and overrides", async () => {
    // Save originals
    const savedGlobals = {
      game: globalThis.game,
      canvas: globalThis.canvas,
      Hooks: globalThis.Hooks,
      ChatMessage: globalThis.ChatMessage,
      Roll: globalThis.Roll,
      Application: globalThis.Application,
      FormApplication: globalThis.FormApplication,
      Dialog: globalThis.Dialog,
      CONFIG: globalThis.CONFIG,
      ui: globalThis.ui,
      document: globalThis.document,
      window: globalThis.window,
      fetch: globalThis.fetch,
      SpellForge: globalThis.SpellForge,
      fromUuid: globalThis.fromUuid,
      HTMLElement: globalThis.HTMLElement
    };

    try {
      // Minimal bidirectional socket bus
      const socketListeners = new Map();
      const makeSocket = (senderRole) => ({
        on(channel, fn) {
          if (!socketListeners.has(channel)) socketListeners.set(channel, []);
          socketListeners.get(channel).push({ senderRole, fn });
        },
        off(channel, fn) {
          if (!socketListeners.has(channel)) return;
          socketListeners.set(
            channel,
            socketListeners.get(channel).filter((e) => e.fn !== fn)
          );
        },
        emit(channel, data) {
          const list = socketListeners.get(channel) || [];
          for (const entry of [...list]) {
            if (entry.senderRole !== senderRole) {
              entry.fn(data);
            }
          }
        }
      });

      // Mock Hooks registry
      const hookMap = new Map();
      globalThis.Hooks = {
        on(name, fn) {
          if (!hookMap.has(name)) hookMap.set(name, []);
          hookMap.get(name).push(fn);
        },
        once(name, fn) {
          this.on(name, fn);
        },
        async callAll(name, ...args) {
          for (const fn of hookMap.get(name) || []) {
            await fn(...args);
          }
        }
      };

      // Mock Settings store
      const settingsStore = new Map();
      const settingsMenuStore = new Map();

      // Mock actors (D&D 5e v3 numeric & v4 object save format)
      const makeActor = (id, name, { isAlly = false, saveDex = 2, saveCon = 2, ac = 12, hp = 45, maxHp = 45 } = {}) => {
        const effects = [];
        return {
          id,
          uuid: `Actor.${id}`,
          name,
          isOwner: true,
          effects,
          system: {
            abilities: {
              str: { mod: 0, save: 0 },
              dex: { mod: 2, save: saveDex },
              con: { mod: 2, save: saveCon },
              int: { mod: 2, save: 2 },
              wis: { mod: 1, save: 1 },
              cha: { mod: 0, save: 0 }
            },
            attributes: {
              hp: { value: hp, max: maxHp },
              ac: { value: ac },
              spell: { dc: 15 }
            }
          },
          items: [],
          async createEmbeddedDocuments(type, docs) {
            if (type === "ActiveEffect") {
              const created = docs.map((d, idx) => {
                const eff = {
                  ...d,
                  id: `eff-${id}-${effects.length + idx + 1}`,
                  parent: this,
                  actor: this,
                  getFlag(mod, key) { return this.flags?.[mod]?.[key]; },
                  async delete() {
                    const i = effects.indexOf(this);
                    if (i >= 0) effects.splice(i, 1);
                  }
                };
                effects.push(eff);
                return eff;
              });
              return created;
            }
            return [];
          },
          async deleteEmbeddedDocuments(type, ids) {
            if (type === "ActiveEffect") {
              for (const eid of ids) {
                const i = effects.findIndex((e) => e.id === eid);
                if (i >= 0) effects.splice(i, 1);
              }
            }
          },
          async applyDamage(amount) {
            this.system.attributes.hp.value = Math.max(0, this.system.attributes.hp.value - amount);
          },
          async update(patch) {
            if (patch?.["system.attributes.hp.value"] !== undefined) {
              this.system.attributes.hp.value = patch["system.attributes.hp.value"];
            }
          }
        };
      };

      const wizActor = makeActor("wiz", "Wizard", { isAlly: true, saveDex: { value: 4 }, saveCon: { value: 2 }, ac: 12, hp: 45, maxHp: 45 });
      const gobActor = makeActor("gob", "Goblin", { isAlly: false, saveDex: { value: 4 }, saveCon: { value: 0 }, ac: 15, hp: 30, maxHp: 30 });

      const makeToken = (id, x, y, actor, disposition = 1) => ({
        id,
        name: actor.name,
        actor,
        x,
        y,
        center: { x, y },
        document: {
          id,
          disposition,
          x,
          y
        },
        setTarget() {}
      });

      const wizToken = makeToken("tok-wiz", 100, 200, wizActor, 1);
      const gobToken = makeToken("tok-gob", 400, 200, gobActor, -1);
      const tokenMap = new Map([
        [wizToken.id, wizToken],
        [gobToken.id, gobToken]
      ]);

      // Track chat messages
      const messages = [];
      globalThis.ChatMessage = class MockChatMessage {
        constructor(data) {
          this.id = data.id || `msg-${messages.length + 1}`;
          this.content = data.content || "";
          this.flags = data.flags || {};
          this.whisper = data.whisper || [];
          this.speaker = data.speaker || {};
        }
        async update(patch) {
          if (patch.content !== undefined) this.content = patch.content;
          if (patch.flags !== undefined) this.flags = patch.flags;
          return this;
        }
        static async create(data) {
          const m = new MockChatMessage(data);
          messages.push(m);
          return m;
        }
      };

      // Mock Roll
      globalThis.Roll = class MockRoll {
        constructor(formula, data = {}) {
          this.formula = String(formula);
          this.data = data;
          this.total = 0;
          this.terms = [];
        }
        async evaluate() {
          // Simple deterministic evaluation of "1d20 + N" or "XdY"
          const m = this.formula.match(/(\d+)d(\d+)(?:\s*([+-])\s*(\d+|@\w+))?/i);
          if (m) {
            const count = Number(m[1]);
            const dieVal = 10; // fixed deterministic die roll
            let sum = count * Math.min(dieVal, Number(m[2]));
            if (m[3] && m[4]) {
              const rhs = m[4].startsWith("@") ? Number(this.data[m[4].slice(1)] || 0) : Number(m[4]);
              sum += m[3] === "-" ? -rhs : rhs;
            }
            this.total = sum;
            this.terms = [{ results: Array.from({ length: count }, () => ({ result: Math.min(dieVal, Number(m[2])), active: true })) }];
          } else {
            this.total = 10;
          }
          return this;
        }
      };

      globalThis.Application = class MockApp {
        constructor() {}
        render() { return this; }
      };
      globalThis.FormApplication = class MockFormApp extends globalThis.Application {};
      globalThis.Dialog = class MockDialog {
        constructor() {}
        render() { return this; }
      };
      globalThis.ui = {
        notifications: {
          info() {},
          warn() {},
          error() {}
        }
      };

      let wallActive = false;
      globalThis.CONFIG = {
        Canvas: {
          polygonBackends: {
            sight: {
              testCollision() { return wallActive; }
            }
          }
        }
      };

      globalThis.canvas = {
        ready: true,
        scene: {
          grid: { size: 50, distance: 5 },
          tokens: new Map([
            [wizToken.id, wizToken.document],
            [gobToken.id, gobToken.document]
          ])
        },
        tokens: {
          controlled: [wizToken],
          placeables: [wizToken, gobToken],
          get: (id) => tokenMap.get(id) || null
        },
        stage: {
          worldTransform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
        },
        walls: {
          checkCollision: () => wallActive
        }
      };

      const gmSocket = makeSocket("gm");
      const playerSocket = makeSocket("player");
      const moduleObj = {
        id: "life-tether-spell",
        socket: true,
        active: true,
        api: null
      };

      globalThis.game = {
        system: { id: "dnd5e", version: "4.0.0" },
        release: { generation: 12 },
        version: "12.331",
        user: { id: "gm-1", isGM: true, targets: new Set([gobToken]) },
        users: new Map([["gm-1", { id: "gm-1", isGM: true, active: true }]]),
        actors: { get: (id) => (id === "wiz" ? wizActor : id === "gob" ? gobActor : null) },
        messages: { get: (id) => messages.find((m) => m.id === id) || null },
        socket: gmSocket,
        modules: { get: (id) => (id === "life-tether-spell" ? moduleObj : null) },
        settings: {
          register(ns, key, cfg) {
            if (!settingsStore.has(`${ns}.${key}`)) settingsStore.set(`${ns}.${key}`, cfg.default);
          },
          registerMenu(ns, key, cfg) {
            settingsMenuStore.set(`${ns}.${key}`, cfg);
          },
          get(ns, key) { return settingsStore.get(`${ns}.${key}`); },
          async set(ns, key, val) { settingsStore.set(`${ns}.${key}`, val); }
        }
      };

      globalThis.fromUuid = async (uuid) => {
        if (uuid === wizActor.uuid) return wizActor;
        if (uuid === gobActor.uuid) return gobActor;
        return null;
      };

      // Minimal DOM stub for canvas-overlay mount
      globalThis.document = {
        getElementById: () => null,
        createElement: () => ({
          id: "",
          className: "",
          style: {},
          width: 0,
          height: 0,
          setAttribute() {},
          getAttribute: () => null,
          addEventListener() {},
          removeEventListener() {},
          getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900 }),
          getContext: () => null,
          remove() {}
        }),
        body: { appendChild() {} }
      };
      globalThis.HTMLElement = class MockHTMLElement {};
      globalThis.window = {
        devicePixelRatio: 1,
        innerWidth: 1440,
        innerHeight: 900,
        addEventListener() {},
        removeEventListener() {},
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
      };

      // Serve real local JSON files via mocked fetch for SpellRegistry.loadAll()
      globalThis.fetch = async (url) => {
        const clean = String(url).replace(/^\/?modules\/life-tether-spell\//, "");
        const filePath = path.join(ROOT_DIR, clean);
        if (!fs.existsSync(filePath)) return { ok: false, status: 404, json: async () => ({}) };
        const text = fs.readFileSync(filePath, "utf8");
        return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
      };

      // 1) Import modules and run init + ready
      await importProjectModule("scripts/main.js");
      await globalThis.Hooks.callAll("init");
      await globalThis.Hooks.callAll("ready");

      const api = globalThis.SpellForge;
      assert.ok(api, "globalThis.SpellForge must be exposed");
      assert.equal(api.listSpells().length, 19, "SpellRegistry must load all 19 spells");

      const diag = api.runDiagnostics();
      assert.equal(diag.ok, true, `Diagnostics failed: ${JSON.stringify(diag.checks)}`);
      assert.ok(Array.isArray(diag.checks) && diag.checks.length >= 4);

      // 2) dnd5e.useItem (v3) + dnd5e.postUseActivity (v4 dedup) on Fireball (direct damage) or Life Tether (save-only)
      // In Milestone 7, Life Tether is a Save-Only Effect Spell: casting posts a Save-Only Resolution Card (no ActiveEffect until save fails).
      const ltItem = {
        id: "item-lt",
        name: "Life Tether",
        type: "spell",
        actor: wizActor,
        flags: { "life-tether-spell": { spellId: "life-tether" } },
        system: { level: 2 }
      };
      const msgsBeforeCast = messages.length;
      await globalThis.Hooks.callAll("dnd5e.useItem", ltItem, { slotLevel: 2 }, {});
      await globalThis.Hooks.callAll("dnd5e.postUseActivity", { item: ltItem }, { scaling: 0 }, {});
      await new Promise((r) => setTimeout(r, 30));

      const castMsgs = messages.slice(msgsBeforeCast);
      assert.equal(castMsgs.length, 1, "v3+v4 dedup must emit exactly 1 Save-Only card for Life Tether");
      assert.ok(castMsgs[0].flags?.["life-tether-spell"]?.resolution?.isSaveOnly === true, "Life Tether must emit Save-Only resolution card");

      // Simulate failed save attaching ActiveEffects on caster & target so preApplyDamage & updateToken LoS tests run
      await wizActor.createEmbeddedDocuments("ActiveEffect", [{
        name: "Life Tether (Caster)",
        flags: {
          "life-tether-spell": {
            spellId: "life-tether",
            isCaster: true,
            isTarget: false,
            casterTokenId: wizToken.id,
            targetTokenId: gobToken.id,
            effectTag: `sf-life-tether-${wizToken.id}-${gobToken.id}`,
            castLevel: 2,
            concentration: true,
            statusId: "tethered"
          }
        }
      }]);
      await gobActor.createEmbeddedDocuments("ActiveEffect", [{
        name: "Life Tether (Target)",
        flags: {
          "life-tether-spell": {
            spellId: "life-tether",
            isCaster: false,
            isTarget: true,
            casterTokenId: wizToken.id,
            targetTokenId: gobToken.id,
            effectTag: `sf-life-tether-${wizToken.id}-${gobToken.id}`,
            castLevel: 2,
            concentration: true,
            statusId: "tethered"
          }
        }
      }]);
      assert.equal(wizActor.effects.length, 1);
      assert.equal(gobActor.effects.length, 1);

      // 3) dnd5e.preApplyDamage emits BOTH 50% transfer card AND Concentration Check card
      const msgBeforeDmg = messages.length;
      await globalThis.Hooks.callAll("dnd5e.preApplyDamage", wizActor, 16, { damage: 16 }, {});
      await new Promise((r) => setTimeout(r, 30));
      const newMsgs = messages.slice(msgBeforeDmg);
      assert.ok(
        newMsgs.some((m) => /damage transfer/i.test(m.content)),
        "preApplyDamage must emit Life Tether damage transfer card"
      );
      assert.ok(
        newMsgs.some((m) => m.content.includes("sf-conc-card")),
        "preApplyDamage must emit Concentration Check card"
      );

      // 4) updateToken behind wall triggers onLosBreak & overlay.setTagColor with losBlockedColor
      const { CanvasOverlay } = await importProjectModule("scripts/foundry/canvas-overlay.js");
      const { registerFoundryHooks } = await importProjectModule("scripts/foundry/hooks.js");
      const { SpellRegistry } = await importProjectModule("scripts/foundry/spell-registry.js");

      // 5) GM Socket Delegation: separate player overlay sending RPC over socket bus
      const playerOverlay = new CanvasOverlay();
      const gmOverlay = new CanvasOverlay();
      gmOverlay.setGmRequestHandler(async (op, payload) => {
        if (op === "updateMessage") {
          const m = messages.find((x) => x.id === payload.messageId);
          if (m) await m.update({ content: payload.content, flags: payload.flags });
          return { ok: true, id: payload.messageId };
        }
        if (op === "createEffects") {
          const a = await globalThis.fromUuid(payload.actorUuid);
          const created = await a.createEmbeddedDocuments("ActiveEffect", payload.effects);
          return created.map((e) => e.id);
        }
        if (op === "deleteEffects") {
          const a = await globalThis.fromUuid(payload.actorUuid);
          await a.deleteEmbeddedDocuments("ActiveEffect", payload.effectIds);
          return true;
        }
        throw new Error("Unknown op");
      });

      // Clean message router simulating two separate Foundry clients (GM tab vs Player tab)
      let prevState = null;
      const gmBus = {
        on() {},
        off() {},
        emit(_channel, msg) {
          if (msg.action === "gmResponse") {
            if (prevState) {
              globalThis.game.user.isGM = prevState.isGM;
              globalThis.game.socket = prevState.sock;
              prevState = null;
            }
            playerOverlay._handleSocketMessage(msg);
          }
        }
      };
      const playerBus = {
        on() {},
        off() {},
        emit(_channel, msg) {
          if (msg.action === "gmRequest") {
            prevState = { isGM: globalThis.game.user.isGM, sock: globalThis.game.socket };
            globalThis.game.user.isGM = true;
            globalThis.game.socket = gmBus;
            gmOverlay._handleSocketMessage(msg);
          }
        }
      };

      // Switch perspective to Player when invoking requestAsGM on playerOverlay
      globalThis.game.user.isGM = false;
      globalThis.game.socket = playerBus;
      const rpcRes = await playerOverlay.requestAsGM("updateMessage", {
        messageId: messages[0].id,
        content: "<p>RPC Updated</p>",
        flags: messages[0].flags
      });
      assert.equal(rpcRes.ok, true);
      assert.equal(messages[0].content, "<p>RPC Updated</p>");

      const createdEffIds = await playerOverlay.requestAsGM("createEffects", {
        actorUuid: gobActor.uuid,
        effects: [{ name: "RPC Test Effect", flags: {} }]
      });
      assert.ok(Array.isArray(createdEffIds) && createdEffIds.length === 1);
      await playerOverlay.requestAsGM("deleteEffects", {
        actorUuid: gobActor.uuid,
        effectIds: createdEffIds
      });

      // 6) Player-safe renderChatMessage re-renders resolution card hiding NPC saveRollDetail math
      const resMsg = new globalThis.ChatMessage({
        content: '<div class="spell-forge-card">STALE d20:3 +1</div>',
        flags: {
          "life-tether-spell": {
            resolution: {
              spellId: "fireball",
              spellName: "Fireball",
              accentColor: "#ff6a1a",
              castLevel: 3,
              casterId: "tok-wiz",
              casterName: "Wizard",
              rollFormula: "8d6",
              rollTotal: 28,
              rollBreakdown: "[4,3,5,2,4,3,4,3]",
              damageType: "fire",
              saveAbility: "dex",
              saveDc: 15,
              halfOnSave: true,
              protectionMode: "none",
              targets: [
                {
                  tokenId: "tok-gob",
                  name: "Goblin",
                  isAlly: false,
                  protection: "none",
                  saveOutcome: "failed",
                  saveRollTotal: 4,
                  saveRollDetail: "d20:3 +1",
                  calculatedDamage: 28,
                  applied: false,
                  appliedDamage: null
                }
              ]
            }
          }
        }
      });
      let renderedHtml = "";
      const fakeHtml = [
        {
          querySelector: () => null,
          querySelectorAll: () => [],
          get innerHTML() { return renderedHtml; },
          set innerHTML(v) { renderedHtml = v; }
        }
      ];
      await globalThis.Hooks.callAll("renderChatMessage", resMsg, fakeHtml);
      assert.ok(renderedHtml.includes("sf-resolution-card"), "Non-GM renderChatMessage must re-render resolution card");
      assert.equal(renderedHtml.includes("d20:3 +1"), false, "Non-GM renderChatMessage must strip NPC saveRollDetail math");

      // Restore GM mode & check getEffectiveSpell per-event color override + overlayColors
      globalThis.game.user.isGM = true;
      globalThis.game.socket = gmSocket;
      const { getEffectiveSpell, setSpellOverride, resetSpellOverride } = await importProjectModule(
        "scripts/foundry/settings.js"
      );
      const baseLt = api.getSpell("life-tether");
      await setSpellOverride("life-tether", {
        eventColors: { onLosBreak: "#ff00aa" },
        overlayColors: { losBlockedColor: "#11ccff", rangeRingColor: "#22ff88", targetPickColor: "#ffaa00" }
      });
      const effLt = getEffectiveSpell(baseLt);
      assert.equal(effLt.events.onLosBreak.visuals[0].color, "#ff00aa");
      assert.equal(
        effLt.events.onCast.visuals[0].color,
        baseLt.events.onCast.visuals[0].color,
        "Per-event override must not stomp onCast color"
      );
      assert.equal(effLt.mechanics.overlayColors.losBlockedColor, "#11ccff");
      await resetSpellOverride("life-tether");

      // 7) Live LoS color tinting via updateToken behind wall
      wallActive = true;
      await globalThis.Hooks.callAll("updateToken", gobToken.document, { x: 420 }, {}, "gm-1");
      await new Promise((r) => setTimeout(r, 20));
      const losMsgCount = messages.filter((m) => /line of sight broken/i.test(m.content)).length;
      assert.ok(losMsgCount >= 1, "updateToken behind wall must fire onLosBreak");

      // Move clear -> restores
      wallActive = false;
      await globalThis.Hooks.callAll("updateToken", gobToken.document, { x: 380 }, {}, "gm-1");
      await new Promise((r) => setTimeout(r, 20));
      const restoreMsgCount = messages.filter((m) => /line of sight restored/i.test(m.content)).length;
      assert.ok(restoreMsgCount >= 1, "updateToken clear of wall must fire onLosRestore");

      // 8) Verify getEffectiveSpell merges phrasePool overrides cleanly
      await setSpellOverride("vicious-mockery", {
        phrasePool: { enabled: true, avoidRepeat: true, phrases: ["Custom One", "Custom Two"] }
      });
      const effVm = getEffectiveSpell(api.getSpell("vicious-mockery"));
      assert.deepEqual(effVm.mechanics.phrasePool.phrases, ["Custom One", "Custom Two"]);
      await resetSpellOverride("vicious-mockery");

      // 9) Verify dnd5e v4 object save format (.abilities.dex.save = { value: 4 }) produces valid numeric roll
      assert.equal(typeof gobActor.system.abilities.dex.save, "object");
      const hooksSrc = fs.readFileSync(path.join(ROOT_DIR, "scripts", "foundry", "hooks.js"), "utf8");
      assert.ok(/rawSave\.value|rawSave\.total|save\.total|save\.value/.test(hooksSrc), "hooks.js must handle dnd5e v4 save objects");
    } finally {
      Object.assign(globalThis, savedGlobals);
    }
  });
});

describe("15. Milestone 6: Vicious Mockery, throw text, phrasePool & Disadvantage", () => {
  it("picks random non-repeating phrases and rolls advantage/disadvantage attack dice", async () => {
    const tm = await importProjectModule("scripts/shared/targeting-math.js");

    const pool = { enabled: true, avoidRepeat: true, phrases: ["One", "Two", "Three"] };
    for (let i = 0; i < 10; i++) {
      const p = tm.pickRandomPhrase(pool, { lastPhrase: "One" });
      assert.ok(pool.phrases.includes(p));
      assert.notEqual(p, "One", "avoidRepeat must skip lastPhrase when > 1 unique phrase");
    }

    // Disadvantage picks lower of two rolls
    let seq = [0.8, 0.1]; // ceil -> 17, 3
    const disadv = tm.rollAttackRoll({ toHit: 4, targetAc: 12, disadvantage: true, rng: () => seq.shift() });
    assert.equal(disadv.disadvantage, true);
    assert.equal(disadv.rolls.length, 2);
    assert.equal(disadv.nat, Math.min(...disadv.rolls));
    assert.ok(disadv.detail.includes("2d20kl1"));

    // Advantage picks higher of two rolls
    seq = [0.1, 0.85]; // 3, 18
    const adv = tm.rollAttackRoll({ toHit: 4, targetAc: 12, advantage: true, rng: () => seq.shift() });
    assert.equal(adv.advantage, true);
    assert.equal(adv.rolls.length, 2);
    assert.equal(adv.nat, Math.max(...adv.rolls));
    assert.ok(adv.detail.includes("2d20kh1"));
  });

  it("renders alwaysShow throw text even when enableText is false", async () => {
    const { SpellAnimationEngine } = await importProjectModule("scripts/engine/animation-engine.js");
    const vm = readJson(path.join(ROOT_DIR, "spells", "vicious-mockery.json"));
    const engine = new SpellAnimationEngine({
      assetBasePath: "/assets/textures/",
      tokenResolver: (id) => (id === "c1" ? { x: 100, y: 200 } : { x: 400, y: 200 }),
      enableText: false
    });

    let fillTextCalls = 0;
    const mockCtx = {
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
      beginPath() {}, arc() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {},
      fillRect() {}, clearRect() {}, strokeText() {}, setLineDash() {},
      measureText(t) { return { width: String(t).length * 8 }; },
      fillText() { fillTextCalls += 1; },
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; }
    };

    engine.playEvent(vm, "onCast", {
      casterId: "c1",
      targetId: "t1",
      vars: { phrase: "Your boots are on backwards!" }
    });
    engine.seek(1200);
    engine.render(mockCtx, 600, 400);
    assert.ok(fillTextCalls > 0, "alwaysShow throw text must render even when enableText is false");
  });

  it("renders phrase quotes and DISADV pills on resolution and attack cards", async () => {
    const chat = await importProjectModule("scripts/shared/chat-renderer.js");

    const resHtml = chat.renderResolutionCardHtml(
      {
        spellId: "vicious-mockery",
        spellName: "Vicious Mockery",
        phrase: "Your boots are on backwards!",
        applyDisadvantageOnFail: true,
        accentColor: "#c084fc",
        castLevel: 0,
        casterId: "wiz",
        casterName: "Wizard",
        rollFormula: "1d4",
        rollTotal: 3,
        rollBreakdown: "[3]",
        damageType: "psychic",
        saveAbility: "wis",
        saveDc: 15,
        halfOnSave: false,
        targets: [
          {
            tokenId: "gob",
            name: "Goblin",
            isAlly: false,
            protection: "none",
            saveOutcome: "failed",
            saveRollTotal: 8,
            saveRollDetail: "d20:6 +2",
            calculatedDamage: 3,
            applied: false,
            appliedDamage: null
          }
        ]
      },
      { viewRole: "gm" }
    );
    assert.ok(resHtml.includes("sf-phrase-quote"));
    assert.ok(resHtml.includes("Your boots are on backwards!"));
    assert.ok(resHtml.includes("sf-pill-disadv"));

    const atkHtml = chat.renderAttackCardHtml({
      attackerId: "gob",
      attackerName: "Goblin",
      targetId: "wiz",
      targetName: "Wizard",
      actionName: "Shortbow",
      attackRoll: {
        nat: 3, toHit: 4, total: 7, targetAc: 12,
        hit: false, crit: false, fumble: false,
        disadvantage: true, rolls: [17, 3], detail: "2d20kl1:[17,3]=3 +4"
      },
      damageFormula: "1d6+2",
      damageTotal: 0,
      damageBreakdown: "",
      damageType: "piercing",
      viewRole: "gm"
    });
    assert.ok(atkHtml.includes("sf-pill-disadv"));
    assert.ok(atkHtml.includes("2d20kl1"));
  });
});

describe("16. Milestone 7: Full 17-spell 5e audit, Save-Only cards & Sculpt Spells 0-damage guard", () => {
  it("audits all 17 spells for targetFilter, isSelfTargetSpell, isSaveOnlyEffectSpell, and statusEffect", async () => {
    const schema = await importProjectModule("scripts/shared/spell-schema.js");
    const load = (id) => schema.normalizeSpell(readJson(path.join(ROOT_DIR, "spells", `${id}.json`)));

    // ONLY arcane-shield & spirit-guardians are self-target spells
    const selfSpells = STARTER_SPELLS.filter((id) => schema.isSelfTargetSpell(load(id)));
    assert.deepEqual(selfSpells.sort(), ["arcane-shield", "spirit-guardians"]);

    // Save-only effect spells
    for (const id of ["hold-person", "web", "life-tether"]) {
      assert.equal(schema.isSaveOnlyEffectSpell(load(id)), true, `${id} must be save-only`);
    }

    const hp = load("hold-person");
    assert.equal(hp.level, 2);
    assert.equal(hp.mechanics.targetFilter, "enemy");
    assert.equal(hp.mechanics.upcastBaseTargets, 1);
    assert.equal(hp.mechanics.upcastExtraTargets, 1);
    assert.equal(hp.mechanics.statusEffect.id, "paralyzed");
    assert.equal(hp.mechanics.statusEffect.foundryStatusId, "paralyzed");
    assert.equal(hp.mechanics.statusEffect.repeatSaveEndOfTurn, true);

    const web = load("web");
    assert.equal(web.mechanics.statusEffect.id, "restrained");
    assert.equal(web.mechanics.statusEffect.repeatSaveEndOfTurn, true);
    assert.equal(web.mechanics.statusEffect.repeatSaveAbility, "str");

    const bless = load("bless");
    assert.equal(bless.mechanics.targetFilter, "ally");
    assert.equal(bless.mechanics.upcastBaseTargets, 3);
    assert.equal(bless.mechanics.statusEffect.id, "blessed");

    const haste = load("haste");
    assert.equal(haste.mechanics.targetFilter, "ally");
    assert.equal(haste.mechanics.acBonus, 2);
    assert.equal(haste.mechanics.statusEffect.id, "hasted");

    const gb = load("guiding-bolt");
    assert.equal(gb.mechanics.statusEffect.id, "guided");
    assert.equal(gb.mechanics.statusEffect.applyOn, "hit");
    assert.ok(gb.events.onCast.visuals.some((v) => v.type === "aura" && v.persist));

    const cl = load("chain-lightning");
    assert.equal(cl.mechanics.upcastBaseTargets, 4);
    assert.equal(cl.mechanics.upcastExtraTargets, 1);

    const sg = load("spirit-guardians");
    assert.equal(sg.mechanics.targetFilter, "self");
    assert.equal(sg.mechanics.rangeFt, 0);

    const hw = load("healing-word");
    const cw = load("cure-wounds");
    assert.equal(hw.mechanics.targetFilter, "ally");
    assert.equal(cw.mechanics.targetFilter, "ally");

    const mm = load("magic-missile");
    assert.equal(mm.mechanics.targetFilter, "enemy");
    assert.equal(mm.mechanics.autoHit, true);
    assert.equal(mm.mechanics.upcastBaseTargets, 3);
  });

  it("renders Sculpt Spells 0-dmg with NO Full/Half/Skip buttons, Save-Only cards, and Break Save cards", async () => {
    const chat = await importProjectModule("scripts/shared/chat-renderer.js");

    // Fireball Sculpt Spells regression
    const fbHtml = chat.renderResolutionCardHtml(
      {
        spellId: "fireball",
        spellName: "Fireball",
        accentColor: "#ff6a1a",
        castLevel: 3,
        casterId: "wiz",
        casterName: "Wizard",
        rollFormula: "8d6",
        rollTotal: 30,
        rollBreakdown: "[4,4,4,4,4,4,3,3]",
        damageType: "fire",
        saveAbility: "dex",
        saveDc: 15,
        halfOnSave: true,
        protectionMode: "sculpt",
        targets: [
          {
            tokenId: "cleric",
            name: "Cleric",
            isAlly: true,
            protection: "sculpt",
            saveOutcome: "auto-saved",
            saveRollTotal: null,
            calculatedDamage: 0,
            applied: true,
            appliedDamage: 0
          },
          {
            tokenId: "goblin",
            name: "Goblin",
            isAlly: false,
            protection: "none",
            saveOutcome: "failed",
            saveRollTotal: 8,
            saveRollDetail: "d20:6 +2",
            calculatedDamage: 30,
            applied: false,
            appliedDamage: null
          }
        ]
      },
      { viewRole: "gm" }
    );
    assert.ok(fbHtml.includes("SCULPTED (0 dmg)"), "Sculpted row must display SCULPTED (0 dmg)");
    assert.ok(fbHtml.includes("sf-pill-sculpt"));
    // Only Goblin's row should contain Full/Half/Skip buttons (not Cleric's sculpted row)
    const clericButtons = fbHtml.match(/data-sf-target-id="cleric"[^>]*data-sf-mode=/g) || [];
    assert.equal(clericButtons.length, 0, "Sculpted ally row must have ZERO Full/Half/Skip buttons");

    // Save-Only Resolution Card (Hold Person)
    const hpHtml = chat.renderResolutionCardHtml(
      {
        spellId: "hold-person",
        spellName: "Hold Person",
        isSaveOnly: true,
        statusId: "paralyzed",
        statusLabel: "Paralyzed",
        repeatSaveEndOfTurn: true,
        repeatSaveAbility: "wis",
        accentColor: "#a855f7",
        castLevel: 3,
        casterId: "wiz",
        casterName: "Wizard",
        saveAbility: "wis",
        saveDc: 15,
        targets: [
          { tokenId: "gob", name: "Goblin", isAlly: false, saveOutcome: "failed", saveRollTotal: 7, statusApplied: true, broken: false },
          { tokenId: "orc", name: "Orc", isAlly: false, saveOutcome: "saved", saveRollTotal: 17, statusApplied: false, broken: false },
          { tokenId: "bnd", name: "Bandit", isAlly: false, saveOutcome: "failed", saveRollTotal: 5, statusApplied: false, broken: true }
        ]
      },
      { viewRole: "gm" }
    );
    assert.ok(hpHtml.includes("Paralyzed"));
    assert.ok(hpHtml.includes("sf-pill-status"));
    assert.ok(hpHtml.includes("RESISTED"));
    assert.ok(hpHtml.includes("FREED"));
    assert.ok(hpHtml.includes('data-sf-action="rollBreakSave"'));
    assert.ok(hpHtml.includes('data-sf-action="removeTargetStatus"'));
    assert.equal(hpHtml.includes('data-sf-action="applyAllDamage"'), false, "Save-Only card must hide Apply All Damage");

    // Break Save Card
    const brkHtml = chat.renderBreakSaveCardHtml({
      targetId: "gob",
      targetName: "Goblin",
      spellId: "hold-person",
      spellName: "Hold Person",
      statusLabel: "Paralyzed",
      ability: "wis",
      dc: 15,
      status: "pending",
      isAlly: false,
      viewRole: "gm"
    });
    assert.ok(brkHtml.includes("sf-break-save-card"));
    assert.ok(brkHtml.includes('data-sf-action="rollBreakSave"'));

    // Auto-hit badge (Magic Missile)
    const mmHtml = chat.renderResolutionCardHtml(
      {
        spellId: "magic-missile",
        spellName: "Magic Missile",
        isAutoHit: true,
        accentColor: "#ec4899",
        castLevel: 1,
        casterId: "wiz",
        casterName: "Wizard",
        rollFormula: "1d4+1",
        rollTotal: 4,
        rollBreakdown: "[3]+1",
        damageType: "force",
        targets: [{ tokenId: "gob", name: "Goblin", isAlly: false, saveOutcome: "failed", calculatedDamage: 4, applied: false }]
      },
      { viewRole: "gm" }
    );
    assert.ok(mmHtml.includes("AUTO-HIT"));
  });
});

describe("17. Milestone 8: Multi-Hit / Charge Allocation (Magic Missile, Scorching Ray, Eldritch Blast)", () => {
  it("exports MULTI_HIT_ROLL_MODES, isMultiHitSpell, and calculateHitCount including cantrip tiers", async () => {
    const schema = await importProjectModule("scripts/shared/spell-schema.js");
    assert.deepEqual(schema.MULTI_HIT_ROLL_MODES, ["perHit", "singleShared"]);

    const mm = schema.normalizeSpell(readJson(path.join(ROOT_DIR, "spells", "magic-missile.json")));
    const sr = schema.normalizeSpell(readJson(path.join(ROOT_DIR, "spells", "scorching-ray.json")));
    const eb = schema.normalizeSpell(readJson(path.join(ROOT_DIR, "spells", "eldritch-blast.json")));
    const fb = schema.normalizeSpell(readJson(path.join(ROOT_DIR, "spells", "fireball.json")));

    assert.equal(schema.isMultiHitSpell(mm), true);
    assert.equal(schema.isMultiHitSpell(sr), true);
    assert.equal(schema.isMultiHitSpell(eb), true);
    assert.equal(schema.isMultiHitSpell(fb), false);

    assert.equal(schema.calculateHitCount(mm.mechanics, 1), 3);
    assert.equal(schema.calculateHitCount(mm.mechanics, 3), 5);
    assert.equal(schema.calculateHitCount(sr.mechanics, 2), 3);
    assert.equal(schema.calculateHitCount(sr.mechanics, 4), 5);
    assert.equal(schema.calculateHitCount(eb.mechanics, 0), 1);
    assert.equal(schema.calculateHitCount(eb.mechanics, 2), 3);
    assert.equal(schema.calculateHitCount(eb.mechanics, 3), 4);
  });

  it("expands hit allocations with alternating arcOffsets and rolls perHit vs singleShared damage", async () => {
    const tm = await importProjectModule("scripts/shared/targeting-math.js");
    const expanded = tm.expandHitAllocations([
      { tokenId: "gob", count: 3, token: { id: "gob", name: "Goblin" } },
      { tokenId: "orc", count: 1, token: { id: "orc", name: "Orc" } }
    ]);

    assert.equal(expanded.length, 4);
    assert.equal(expanded[0].tokenId, "gob");
    assert.equal(expanded[0].arcOffset, 0);
    assert.notEqual(expanded[1].arcOffset, 0);
    assert.equal(expanded[1].arcOffset, -expanded[2].arcOffset, "arcOffsets should alternate symmetrically");
    assert.equal(expanded[3].tokenId, "orc");
    assert.equal(expanded[3].globalHitIndex, 3);

    // perHit: separate roll per dart
    const seq = [0, 0.25, 0.5, 0.99]; // 1d4 -> 1, 2, 3, 4 (+1 each => 2, 3, 4, 5)
    let i = 0;
    const perHit = tm.rollMultiHitDamage({
      allocations: [{ tokenId: "gob", count: 3 }, { tokenId: "orc", count: 1 }],
      formula: "1d4+1",
      rollMode: "perHit",
      rng: () => seq[i++] ?? 0.5
    });
    assert.equal(perHit.totalDamage, 14);
    assert.equal(perHit.perTarget[0].hits.length, 3);
    assert.equal(perHit.perTarget[0].subtotal, 9);
    assert.equal(perHit.perTarget[1].subtotal, 5);

    // singleShared: one shared roll multiplied by count
    const shared = tm.rollMultiHitDamage({
      allocations: [{ tokenId: "gob", count: 3 }, { tokenId: "orc", count: 1 }],
      formula: "1d4+1",
      rollMode: "singleShared",
      rng: () => 0.5 // 1d4 -> 3 (+1 => 4)
    });
    assert.equal(shared.sharedRoll.total, 4);
    assert.equal(shared.perTarget[0].subtotal, 12);
    assert.equal(shared.perTarget[1].subtotal, 4);
    assert.equal(shared.totalDamage, 16);
  });

  it("supports delayOffsetMs and arcOffsetPx without mutating source spell layers", async () => {
    const { SpellAnimationEngine } = await importProjectModule("scripts/engine/animation-engine.js");
    const mm = readJson(path.join(ROOT_DIR, "spells", "magic-missile.json"));
    const projLayer = mm.events.onCast.visuals.find((v) => v.type === "projectile");
    assert.ok(projLayer, "Magic Missile must have a projectile layer");
    const origDelay = projLayer.delay;
    const origArc = projLayer.arcHeight;

    const engine = new SpellAnimationEngine({
      assetBasePath: "/assets/textures/",
      tokenResolver: (id) => (id === "c1" ? { x: 100, y: 200 } : { x: 400, y: 200 })
    });
    engine.playEvent(mm, "onCast", {
      casterId: "c1",
      targetId: "t1",
      delayOffsetMs: 240,
      arcOffsetPx: 58
    });
    assert.equal(projLayer.delay, origDelay, "Source layer delay must not be mutated");
    assert.equal(projLayer.arcHeight, origArc, "Source layer arcHeight must not be mutated");
    assert.ok(engine.getActiveCount() > 0);
  });

  it("renders xN unitLabel pills and HIT/CRIT/MISS attackHits chips on resolution cards", async () => {
    const chat = await importProjectModule("scripts/shared/chat-renderer.js");

    const mmHtml = chat.renderResolutionCardHtml(
      {
        spellId: "magic-missile",
        spellName: "Magic Missile",
        isMultiHit: true,
        isAutoHit: true,
        unitLabel: "dart",
        accentColor: "#c084fc",
        castLevel: 1,
        casterId: "wiz",
        casterName: "Wizard",
        rollFormula: "1d4+1",
        rollTotal: 11,
        rollBreakdown: "[4 + 2 + 5]",
        damageType: "force",
        targets: [
          {
            tokenId: "gob",
            name: "Goblin",
            isAlly: false,
            hitCount: 3,
            hitRollsSummary: "[4 + 2 + 5]",
            saveOutcome: "auto-hit",
            calculatedDamage: 11,
            applied: false
          }
        ]
      },
      { viewRole: "gm" }
    );
    assert.ok(mmHtml.includes("sf-pill-hits"));
    assert.ok(mmHtml.includes("x3 dart"));
    assert.ok(mmHtml.includes("AUTO-HIT"));

    const srHtml = chat.renderResolutionCardHtml(
      {
        spellId: "scorching-ray",
        spellName: "Scorching Ray",
        isMultiHit: true,
        unitLabel: "ray",
        accentColor: "#ff6a1a",
        castLevel: 2,
        casterId: "wiz",
        casterName: "Wizard",
        rollFormula: "2d6",
        rollTotal: 22,
        rollBreakdown: "3 rays",
        damageType: "fire",
        targets: [
          {
            tokenId: "gob",
            name: "Goblin",
            isAlly: false,
            hitCount: 3,
            attackHits: [
              { label: "Ray 1", hit: true, crit: false, damage: 8, detail: "18 vs AC 15" },
              { label: "Ray 2", hit: false, crit: false, damage: 0, detail: "9 vs AC 15" },
              { label: "Ray 3", hit: true, crit: true, damage: 14, detail: "Nat 20" }
            ],
            calculatedDamage: 22,
            applied: false
          }
        ]
      },
      { viewRole: "gm" }
    );
    assert.ok(srHtml.includes("sf-hit-chips"));
    assert.ok(srHtml.includes("sf-hit-chip-hit"));
    assert.ok(srHtml.includes("sf-hit-chip-miss"));
    assert.ok(srHtml.includes("sf-hit-chip-crit"));
    assert.ok(srHtml.includes("x3 ray"));
  });
});

describe("18. Milestone 9: In-Foundry Spell Creator, customSpells & Foundry v13 compatibility", () => {
  it("shares the 4 pure-DOM editors in scripts/shared/ui/ and bundles them in the Foundry ZIP", async () => {
    const expected = [
      "scripts/shared/ui/visuals-editor.js",
      "scripts/shared/ui/text-editor.js",
      "scripts/shared/ui/chat-editor.js",
      "scripts/shared/ui/mechanics-editor.js"
    ];
    for (const rel of expected) {
      assert.ok(fs.existsSync(path.join(ROOT_DIR, rel)), `Missing shared editor: ${rel}`);
      const content = fs.readFileSync(path.join(ROOT_DIR, rel), "utf8");
      assert.equal(content.includes("/scripts/shared/"), false, `${rel} must use relative imports for Foundry`);
    }

    const { collectFoundryFiles, buildZipBuffer } = await importProjectModule("studio/zip-builder.mjs");
    const zipEntries = parseZipEntries(buildZipBuffer(collectFoundryFiles(ROOT_DIR)));
    const names = new Set(zipEntries.map((e) => e.name));
    for (const rel of expected) {
      assert.ok(names.has(`life-tether-spell/${rel}`), `ZIP missing shared editor ${rel}`);
    }
  });

  it("persists customSpells, overlays built-ins, and resets cleanly via SpellRegistry.syncCustomSpells", async () => {
    const prevGame = globalThis.game;
    const store = new Map();
    globalThis.game = {
      user: { isGM: true },
      settings: {
        get: (mod, key) => store.get(`${mod}.${key}`),
        set: async (mod, key, val) => { store.set(`${mod}.${key}`, val); }
      }
    };
    try {
      const schema = await importProjectModule("scripts/shared/spell-schema.js");
      const settings = await importProjectModule("scripts/foundry/settings.js");
      const { SpellRegistry } = await importProjectModule("scripts/foundry/spell-registry.js");

      const registry = new SpellRegistry();
      const baseFireball = readJson(path.join(ROOT_DIR, "spells", "fireball.json"));
      registry.baseSpells.set(baseFireball.id, schema.normalizeSpell(baseFireball));
      registry.syncCustomSpells({});
      assert.equal(registry.isBuiltIn("fireball"), true);
      assert.equal(registry.hasCustomVersion("fireball"), false);

      // Save a brand new custom spell
      const custom = schema.createDefaultSpell("sunburst-mini", "Mini Sunburst");
      await settings.saveCustomSpell(custom);
      registry.syncCustomSpells(settings.getCustomSpells());
      assert.equal(registry.isBuiltIn("sunburst-mini"), false);
      assert.equal(registry.hasCustomVersion("sunburst-mini"), true);
      assert.equal(registry.getSpell("sunburst-mini")?.name, "Mini Sunburst");

      // Override a built-in spell and reset it
      const editedFb = { ...baseFireball, name: "Blue Fireball" };
      await settings.saveCustomSpell(editedFb);
      registry.syncCustomSpells(settings.getCustomSpells());
      assert.equal(registry.isBuiltIn("fireball"), true);
      assert.equal(registry.hasCustomVersion("fireball"), true);
      assert.equal(registry.getSpell("fireball")?.name, "Blue Fireball");

      await settings.deleteCustomSpell("fireball");
      registry.syncCustomSpells(settings.getCustomSpells());
      assert.equal(registry.hasCustomVersion("fireball"), false);
      assert.equal(registry.getSpell("fireball")?.name, "Fireball");

      await settings.deleteCustomSpell("sunburst-mini");
      registry.syncCustomSpells(settings.getCustomSpells());
      assert.equal(registry.getSpell("sunburst-mini"), null);
    } finally {
      globalThis.game = prevGame;
    }
  });

  it("registers Foundry v13 scene controls with onChange/onClick/visible/order and updates module.json", async () => {
    const manifest = readJson(path.join(ROOT_DIR, "module.json"));
    assert.equal(manifest.version, "1.2.0");
    assert.equal(manifest.compatibility?.verified, "13");
    assert.ok(manifest.download?.includes("/v1.2.0/"));

    const css = fs.readFileSync(path.join(ROOT_DIR, "styles", "spell-forge.css"), "utf8");
    assert.ok(css.includes(".sf-creator-shell"));
    assert.ok(css.includes(".sf-foundry-ui code"));

    // Verify getSceneControlButtons hook handles Foundry v13 object form
    const prevHooks = globalThis.Hooks;
    const prevGame = globalThis.game;
    const captured = {};
    globalThis.Hooks = {
      once: () => {},
      on: (name, fn) => { captured[name] = fn; }
    };
    globalThis.game = {
      release: { generation: 13 },
      modules: { get: () => null },
      settings: { register: () => {}, registerMenu: () => {}, get: () => undefined }
    };
    try {
      await import(`${pathToFileURL(path.join(ROOT_DIR, "scripts", "main.js")).href}?v13test=${Date.now()}`);
      assert.equal(typeof captured.getSceneControlButtons, "function");

      const v13Controls = { tokens: { tools: { select: { name: "select" } } } };
      captured.getSceneControlButtons(v13Controls);
      const tool = v13Controls.tokens.tools["spell-forge-manager"];
      assert.ok(tool, "v13 controls.tokens.tools must contain spell-forge-manager");
      assert.equal(tool.button, true);
      assert.equal(tool.visible, true);
      assert.equal(typeof tool.onChange, "function");
      assert.equal(typeof tool.onClick, "function");
      assert.equal(typeof tool.order, "number");
    } finally {
      globalThis.Hooks = prevHooks;
      globalThis.game = prevGame;
    }
  });
});
