import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  FOUNDRY_RUNTIME_DIRS,
  buildZipBuffer,
  collectFoundryFiles,
  listFoundryRelativeFiles,
} from "./zip-builder.mjs";

const MODULE_ID = "life-tether-spell";
const MAX_TEXTURE_BYTES = 8 * 1024 * 1024; // 8 MB decoded
const MAX_TEXTURE_REQUEST_BYTES = 12 * 1024 * 1024; // base64 overhead
const MAX_JSON_REQUEST_BYTES = 2 * 1024 * 1024; // 2 MB JSON payload

const ALLOWED_TEXTURE_EXTS = new Set([".png", ".webp", ".svg", ".jpg", ".jpeg", ".gif"]);

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".wasm": "application/wasm",
});

const DEFAULT_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function createHttpError(statusCode, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details !== undefined) {
    err.details = details;
  }
  return err;
}

function isSameOrInside(baseResolved, targetResolved) {
  if (process.platform === "win32") {
    const b = baseResolved.toLowerCase();
    const t = targetResolved.toLowerCase();
    return t === b || t.startsWith(b + path.sep);
  }
  return targetResolved === baseResolved || targetResolved.startsWith(baseResolved + path.sep);
}

function resolveInside(baseDir, rawRelPath) {
  if (typeof rawRelPath !== "string" || rawRelPath.length === 0) {
    return null;
  }
  if (rawRelPath.includes("\0")) {
    return null;
  }
  const normalizedInput = rawRelPath.replace(/\\/g, "/");
  if (normalizedInput.startsWith("/") || /^[a-zA-Z]:/.test(normalizedInput)) {
    return null;
  }
  const segments = normalizedInput.split("/");
  if (segments.some((seg) => seg === "..")) {
    return null;
  }

  const baseResolved = path.resolve(baseDir);
  const targetResolved = path.resolve(baseResolved, ...segments);
  if (!isSameOrInside(baseResolved, targetResolved)) {
    return null;
  }
  return targetResolved;
}

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw createHttpError(400, "Malformed URL encoding.");
  }
}

function sanitizeSpellId(rawId) {
  if (typeof rawId !== "string") return "";
  if (rawId.includes("..") || rawId.includes("/") || rawId.includes("\\") || rawId.includes("\0")) {
    return "";
  }
  const cleaned = rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
  return cleaned;
}

function sanitizeTextureFilename(rawName) {
  if (typeof rawName !== "string") return null;
  if (rawName.includes("\0")) return null;
  const baseName = path.posix.basename(rawName.replace(/\\/g, "/")).trim();
  if (!baseName || baseName === "." || baseName === ".." || baseName.includes("..")) {
    return null;
  }
  const ext = path.extname(baseName).toLowerCase();
  if (!ALLOWED_TEXTURE_EXTS.has(ext)) {
    return null;
  }
  const stemRaw = baseName.slice(0, baseName.length - ext.length);
  const stemClean = stemRaw
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  if (!stemClean) {
    return null;
  }
  return { name: `${stemClean}${ext}`, ext };
}

function sendJson(res, statusCode, payload, headOnly = false) {
  const body = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(headOnly ? undefined : body);
}

function sendText(res, statusCode, text, headOnly = false) {
  const body = Buffer.from(text, "utf8");
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(headOnly ? undefined : body);
}

function sendStaticFile(res, baseDir, relPath, headOnly = false) {
  const candidate = resolveInside(baseDir, relPath);
  if (!candidate) {
    sendText(res, 403, "Forbidden", headOnly);
    return;
  }
  if (!fs.existsSync(candidate)) {
    sendText(res, 404, "Not found", headOnly);
    return;
  }

  let realBase;
  let realTarget;
  let stat;
  try {
    realBase = fs.realpathSync(path.resolve(baseDir));
    realTarget = fs.realpathSync(candidate);
    if (!isSameOrInside(realBase, realTarget)) {
      sendText(res, 403, "Forbidden", headOnly);
      return;
    }
    stat = fs.statSync(realTarget);
  } catch {
    sendText(res, 404, "Not found", headOnly);
    return;
  }

  if (!stat.isFile()) {
    sendText(res, 404, "Not found", headOnly);
    return;
  }

  const ext = path.extname(realTarget).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });

  if (headOnly) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(realTarget);
  stream.on("error", () => {
    if (!res.headersSent) {
      sendText(res, 500, "Failed to read file");
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

function readJsonBody(req, maxBytes = MAX_JSON_REQUEST_BYTES, allowEmpty = false) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on("data", (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(createHttpError(413, `Request payload exceeds limit of ${maxBytes} bytes.`));
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        if (allowEmpty) {
          resolve({});
        } else {
          reject(createHttpError(400, "Request body cannot be empty."));
        }
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(createHttpError(400, "Invalid JSON payload."));
      }
    });

    req.on("error", () => {
      if (!aborted) {
        aborted = true;
        reject(createHttpError(400, "Failed to read request body."));
      }
    });
  });
}

function readJsonFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function writeJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function readSpellIndex(spellsDir) {
  const indexPath = path.join(spellsDir, "index.json");
  try {
    const parsed = readJsonFile(indexPath, null);
    if (parsed && typeof parsed === "object") {
      return {
        schemaVersion: Number.isFinite(parsed.schemaVersion) ? parsed.schemaVersion : 1,
        spells: Array.isArray(parsed.spells)
          ? parsed.spells.filter((id) => typeof id === "string" && id.trim().length > 0)
          : [],
      };
    }
  } catch {
    // Recover below with default structure
  }
  return { schemaVersion: 1, spells: [] };
}

function writeSpellIndex(spellsDir, indexData) {
  const uniqueIds = [];
  const seen = new Set();
  for (const id of indexData.spells || []) {
    if (typeof id === "string" && id && !seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }
  writeJsonFile(path.join(spellsDir, "index.json"), {
    schemaVersion: Number.isFinite(indexData.schemaVersion) ? indexData.schemaVersion : 1,
    spells: uniqueIds,
  });
}

function removeEmptySubdirs(dirPath, stopAtPath) {
  const resolvedDir = path.resolve(dirPath);
  const resolvedStop = path.resolve(stopAtPath);
  if (resolvedDir === resolvedStop || !isSameOrInside(resolvedStop, resolvedDir)) {
    return;
  }
  try {
    const entries = fs.readdirSync(resolvedDir);
    if (entries.length === 0) {
      fs.rmdirSync(resolvedDir);
      removeEmptySubdirs(path.dirname(resolvedDir), resolvedStop);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function collectExistingFiles(dirPath, baseDir, outSet) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectExistingFiles(full, baseDir, outSet);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      outSet.add(rel);
    }
  }
}

/**
 * Creates the zero-dependency Local Spell Forge Studio HTTP server.
 * Does NOT call listen() automatically so tests can bind to an ephemeral port.
 *
 * @param {{ rootDir?: string, configPath?: string }} [options]
 * @returns {http.Server}
 */
export function createStudioServer(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_ROOT_DIR);
  const configPath = path.resolve(
    options.configPath || path.join(rootDir, "studio", ".studio-config.json")
  );
  const studioPublicDir = path.join(rootDir, "studio", "public");
  const spellsDir = path.join(rootDir, "spells");
  const texturesDir = path.join(rootDir, "assets", "textures");

  let cachedSchema = null;
  async function loadSpellSchema() {
    if (cachedSchema) return cachedSchema;
    const candidates = [
      path.join(rootDir, "scripts", "shared", "spell-schema.js"),
      path.join(DEFAULT_ROOT_DIR, "scripts", "shared", "spell-schema.js"),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const mod = await import(pathToFileURL(candidate).href);
        if (typeof mod.normalizeSpell === "function" && typeof mod.validateSpell === "function") {
          cachedSchema = mod;
          return mod;
        }
      }
    }
    throw createHttpError(500, "Spell schema module (scripts/shared/spell-schema.js) is unavailable.");
  }

  function readConfig() {
    const fallback = { localFoundryPath: "", moduleId: MODULE_ID };
    try {
      const parsed = readJsonFile(configPath, null);
      if (parsed && typeof parsed === "object") {
        return {
          localFoundryPath: typeof parsed.localFoundryPath === "string" ? parsed.localFoundryPath : "",
          moduleId: MODULE_ID,
        };
      }
    } catch {
      // Return default config if file is unreadable or malformed
    }
    return fallback;
  }

  function writeConfig(localFoundryPath) {
    const next = {
      localFoundryPath: typeof localFoundryPath === "string" ? localFoundryPath.trim() : "",
      moduleId: MODULE_ID,
    };
    writeJsonFile(configPath, next);
    return next;
  }

  async function handleApi(req, res, pathname, headOnly) {
    const method = (req.method || "GET").toUpperCase();

    // GET /api/spells
    if (pathname === "/api/spells") {
      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, { error: "Method not allowed." }, headOnly);
        return;
      }
      const indexData = readSpellIndex(spellsDir);
      const idOrder = [...indexData.spells];
      const seen = new Set(idOrder);

      if (fs.existsSync(spellsDir)) {
        const files = fs.readdirSync(spellsDir).sort((a, b) => a.localeCompare(b));
        for (const file of files) {
          if (!file.endsWith(".json") || file === "index.json") continue;
          const id = file.slice(0, -5);
          if (!seen.has(id)) {
            seen.add(id);
            idOrder.push(id);
          }
        }
      }

      const spells = [];
      for (const id of idOrder) {
        const safeId = sanitizeSpellId(id);
        if (!safeId) continue;
        const spellPath = resolveInside(spellsDir, `${safeId}.json`);
        if (!spellPath || !fs.existsSync(spellPath)) continue;
        try {
          const spell = readJsonFile(spellPath, null);
          if (spell && typeof spell === "object") {
            spells.push(spell);
          }
        } catch {
          // Skip malformed spell file rather than breaking the entire library listing
        }
      }

      sendJson(res, 200, { schemaVersion: indexData.schemaVersion, spells }, headOnly);
      return;
    }

    // /api/spells/:id
    if (pathname.startsWith("/api/spells/")) {
      const rawId = safeDecodeURIComponent(pathname.slice("/api/spells/".length));
      if (!rawId || rawId.includes("/") || rawId.includes("\\") || rawId.includes("..")) {
        sendJson(res, 400, { error: "Invalid spell ID." }, headOnly);
        return;
      }
      const spellId = sanitizeSpellId(rawId);
      if (!spellId) {
        sendJson(res, 400, { error: "Spell ID must contain only letters, numbers, hyphens, or underscores." }, headOnly);
        return;
      }
      const spellPath = resolveInside(spellsDir, `${spellId}.json`);
      if (!spellPath) {
        sendJson(res, 400, { error: "Invalid spell path." }, headOnly);
        return;
      }

      if (method === "GET" || method === "HEAD") {
        if (!fs.existsSync(spellPath)) {
          sendJson(res, 404, { error: `Spell '${spellId}' not found.` }, headOnly);
          return;
        }
        const spell = readJsonFile(spellPath, null);
        sendJson(res, 200, spell, headOnly);
        return;
      }

      if (method === "PUT") {
        const body = await readJsonBody(req, MAX_JSON_REQUEST_BYTES, false);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          sendJson(res, 400, { error: "Spell body must be a JSON object." });
          return;
        }
        const schema = await loadSpellSchema();
        const normalized = schema.normalizeSpell({ ...body, id: spellId });
        normalized.id = spellId;

        const validation = schema.validateSpell(normalized);
        const isInvalid =
          (Array.isArray(validation) && validation.length > 0) ||
          (validation && typeof validation === "object" && !Array.isArray(validation) && validation.valid === false);

        if (isInvalid) {
          const errors = Array.isArray(validation) ? validation : (validation.errors || ["Invalid spell definition."]);
          sendJson(res, 400, { error: "Spell validation failed.", errors });
          return;
        }

        writeJsonFile(spellPath, normalized);
        const indexData = readSpellIndex(spellsDir);
        if (!indexData.spells.includes(spellId)) {
          indexData.spells.push(spellId);
          writeSpellIndex(spellsDir, indexData);
        }
        sendJson(res, 200, { ok: true, spell: normalized });
        return;
      }

      if (method === "DELETE") {
        if (!fs.existsSync(spellPath)) {
          sendJson(res, 404, { error: `Spell '${spellId}' not found.` });
          return;
        }
        fs.unlinkSync(spellPath);
        const indexData = readSpellIndex(spellsDir);
        indexData.spells = indexData.spells.filter((id) => id !== spellId);
        writeSpellIndex(spellsDir, indexData);
        sendJson(res, 200, { ok: true });
        return;
      }

      sendJson(res, 405, { error: "Method not allowed." }, headOnly);
      return;
    }

    // GET/POST /api/textures
    if (pathname === "/api/textures") {
      if (method === "GET" || method === "HEAD") {
        fs.mkdirSync(texturesDir, { recursive: true });
        const entries = fs.readdirSync(texturesDir, { withFileTypes: true });
        const textures = [];
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!ALLOWED_TEXTURE_EXTS.has(ext)) continue;
          const fullPath = path.join(texturesDir, entry.name);
          const stat = fs.statSync(fullPath);
          textures.push({
            name: entry.name,
            url: `/assets/textures/${entry.name}`,
            size: stat.size,
            ext,
          });
        }
        textures.sort((a, b) => a.name.localeCompare(b.name));
        sendJson(res, 200, { textures }, headOnly);
        return;
      }

      if (method === "POST") {
        const body = await readJsonBody(req, MAX_TEXTURE_REQUEST_BYTES, false);
        if (!body || typeof body !== "object") {
          sendJson(res, 400, { error: "Request body must be a JSON object." });
          return;
        }
        const sanitized = sanitizeTextureFilename(body.name);
        if (!sanitized) {
          sendJson(res, 400, {
            error: "Invalid texture filename. Allowed extensions: .png, .webp, .svg, .jpg, .jpeg, .gif.",
          });
          return;
        }
        if (typeof body.dataBase64 !== "string" || body.dataBase64.trim().length === 0) {
          sendJson(res, 400, { error: "Missing dataBase64 field." });
          return;
        }

        let b64 = body.dataBase64.trim();
        const dataUrlMatch = b64.match(/^data:[^;,]+(?:;[^;,]+)*;base64,(.*)$/is);
        if (dataUrlMatch) {
          b64 = dataUrlMatch[1];
        }
        b64 = b64.replace(/\s+/g, "");
        if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
          sendJson(res, 400, { error: "Invalid base64 texture data." });
          return;
        }

        const decoded = Buffer.from(b64, "base64");
        if (decoded.length === 0) {
          sendJson(res, 400, { error: "Decoded texture file is empty." });
          return;
        }
        if (decoded.length > MAX_TEXTURE_BYTES) {
          sendJson(res, 413, { error: "Texture exceeds the maximum allowed size of 8 MB." });
          return;
        }

        fs.mkdirSync(texturesDir, { recursive: true });
        const targetPath = resolveInside(texturesDir, sanitized.name);
        if (!targetPath) {
          sendJson(res, 400, { error: "Invalid texture path." });
          return;
        }

        fs.writeFileSync(targetPath, decoded);
        sendJson(res, 200, {
          ok: true,
          texture: {
            name: sanitized.name,
            url: `/assets/textures/${sanitized.name}`,
            size: decoded.length,
            ext: sanitized.ext,
          },
        });
        return;
      }

      sendJson(res, 405, { error: "Method not allowed." }, headOnly);
      return;
    }

    // DELETE /api/textures/:name
    if (pathname.startsWith("/api/textures/")) {
      if (method !== "DELETE") {
        sendJson(res, 405, { error: "Method not allowed." }, headOnly);
        return;
      }
      const rawName = safeDecodeURIComponent(pathname.slice("/api/textures/".length));
      if (!rawName || rawName.includes("/") || rawName.includes("\\") || rawName.includes("..")) {
        sendJson(res, 400, { error: "Invalid texture name." });
        return;
      }
      const sanitized = sanitizeTextureFilename(rawName);
      if (!sanitized || sanitized.name !== rawName) {
        sendJson(res, 400, { error: "Invalid texture filename." });
        return;
      }
      const targetPath = resolveInside(texturesDir, sanitized.name);
      if (!targetPath || !fs.existsSync(targetPath)) {
        sendJson(res, 404, { error: `Texture '${sanitized.name}' not found.` });
        return;
      }
      fs.unlinkSync(targetPath);
      sendJson(res, 200, { ok: true });
      return;
    }

    // GET/PUT /api/config
    if (pathname === "/api/config") {
      if (method === "GET" || method === "HEAD") {
        sendJson(res, 200, readConfig(), headOnly);
        return;
      }
      if (method === "PUT") {
        const body = await readJsonBody(req, MAX_JSON_REQUEST_BYTES, false);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          sendJson(res, 400, { error: "Config payload must be a JSON object." });
          return;
        }
        if (body.localFoundryPath !== undefined && typeof body.localFoundryPath !== "string") {
          sendJson(res, 400, { error: "localFoundryPath must be a string." });
          return;
        }
        const saved = writeConfig(body.localFoundryPath ?? "");
        sendJson(res, 200, { ok: true, ...saved });
        return;
      }
      sendJson(res, 405, { error: "Method not allowed." }, headOnly);
      return;
    }

    // POST /api/push/local
    if (pathname === "/api/push/local") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed." }, headOnly);
        return;
      }
      const body = await readJsonBody(req, MAX_JSON_REQUEST_BYTES, true);
      const rawTarget =
        body && typeof body.targetDir === "string" && body.targetDir.trim().length > 0
          ? body.targetDir.trim()
          : readConfig().localFoundryPath.trim();

      if (!rawTarget) {
        sendJson(res, 400, { error: "No targetDir provided and no localFoundryPath is configured." });
        return;
      }

      const targetResolved = path.resolve(rawTarget);
      const targetRoot = path.parse(targetResolved).root;
      if (targetResolved === targetRoot) {
        sendJson(res, 400, { error: "Refusing to push directly to a filesystem root directory." });
        return;
      }
      if (isSameOrInside(targetResolved, rootDir) && targetResolved.toLowerCase() === rootDir.toLowerCase()) {
        sendJson(res, 400, { error: "Target directory cannot be the repository root itself." });
        return;
      }

      const runtimeFiles = listFoundryRelativeFiles(rootDir);
      const expectedRelSet = new Set(runtimeFiles.map((f) => f.relPath));

      fs.mkdirSync(targetResolved, { recursive: true });

      // Remove stale files only inside managed Foundry runtime subdirectories
      for (const dirName of FOUNDRY_RUNTIME_DIRS) {
        const managedDir = path.join(targetResolved, dirName);
        if (!fs.existsSync(managedDir)) continue;
        const existingFiles = new Set();
        collectExistingFiles(managedDir, targetResolved, existingFiles);
        for (const rel of existingFiles) {
          if (!expectedRelSet.has(rel)) {
            const stalePath = resolveInside(targetResolved, rel);
            if (stalePath && fs.existsSync(stalePath)) {
              fs.unlinkSync(stalePath);
              removeEmptySubdirs(path.dirname(stalePath), targetResolved);
            }
          }
        }
      }

      // Copy whitelisted Foundry runtime files
      for (const file of runtimeFiles) {
        const destPath = resolveInside(targetResolved, file.relPath);
        if (!destPath) {
          throw createHttpError(500, `Unsafe destination path: ${file.relPath}`);
        }
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.copyFileSync(file.fullPath, destPath);
      }

      sendJson(res, 200, {
        ok: true,
        targetDir: targetResolved,
        fileCount: runtimeFiles.length,
        pushedAt: new Date().toISOString(),
      });
      return;
    }

    // GET /api/export/zip
    if (pathname === "/api/export/zip") {
      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, { error: "Method not allowed." }, headOnly);
        return;
      }
      const entries = collectFoundryFiles(rootDir, MODULE_ID);
      const zipBuffer = buildZipBuffer(entries);
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${MODULE_ID}.zip"`,
        "Content-Length": zipBuffer.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(headOnly ? undefined : zipBuffer);
      return;
    }

    sendJson(res, 404, { error: "API route not found." }, headOnly);
  }

  function handleStatic(res, pathname, headOnly) {
    if (pathname === "/" || pathname === "/index.html") {
      sendStaticFile(res, studioPublicDir, "index.html", headOnly);
      return;
    }
    if (pathname === "/playtest" || pathname === "/playtest.html") {
      sendStaticFile(res, studioPublicDir, "playtest.html", headOnly);
      return;
    }
    if (
      pathname === "/studio.css" ||
      pathname === "/app.js" ||
      pathname === "/playtest.css" ||
      pathname === "/playtest.js"
    ) {
      sendStaticFile(res, studioPublicDir, pathname.slice(1), headOnly);
      return;
    }
    if (pathname.startsWith("/ui/")) {
      const rel = safeDecodeURIComponent(pathname.slice(1));
      sendStaticFile(res, studioPublicDir, rel, headOnly);
      return;
    }
    if (pathname.startsWith("/scripts/")) {
      const rel = safeDecodeURIComponent(pathname.slice("/scripts/".length));
      sendStaticFile(res, path.join(rootDir, "scripts"), rel, headOnly);
      return;
    }
    if (pathname.startsWith("/styles/")) {
      const rel = safeDecodeURIComponent(pathname.slice("/styles/".length));
      sendStaticFile(res, path.join(rootDir, "styles"), rel, headOnly);
      return;
    }
    if (pathname.startsWith("/assets/")) {
      const rel = safeDecodeURIComponent(pathname.slice("/assets/".length));
      sendStaticFile(res, path.join(rootDir, "assets"), rel, headOnly);
      return;
    }
    if (pathname.startsWith("/spells/")) {
      const rel = safeDecodeURIComponent(pathname.slice("/spells/".length));
      sendStaticFile(res, path.join(rootDir, "spells"), rel, headOnly);
      return;
    }

    sendText(res, 404, "Not found", headOnly);
  }

  return http.createServer(async (req, res) => {
    try {
      const method = (req.method || "GET").toUpperCase();
      const headOnly = method === "HEAD";
      const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
      const rawPath = parsedUrl.pathname;

      if (rawPath.startsWith("/api/")) {
        await handleApi(req, res, rawPath, headOnly);
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        sendText(res, 405, "Method not allowed");
        return;
      }

      handleStatic(res, rawPath, headOnly);
    } catch (err) {
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      const message = status >= 500 ? "Internal server error." : (err.message || "Request error.");
      if (status >= 500) {
        console.error("[Spell Forge Studio]", err);
      }
      if (!res.headersSent) {
        const payload = { error: message };
        if (err?.details !== undefined && status < 500) {
          payload.details = err.details;
        }
        sendJson(res, status, payload);
      } else {
        res.destroy();
      }
    }
  });
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const port = Number(process.env.PORT || 4173);
  const host = "127.0.0.1";
  const server = createStudioServer();
  server.listen(port, host, () => {
    console.log(`Spell Forge Studio running at http://${host}:${port}`);
    console.log("Press Ctrl+C to stop.");
  });
}
