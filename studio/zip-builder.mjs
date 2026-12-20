import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const FOUNDRY_RUNTIME_FILES = Object.freeze(["module.json", "README.md"]);
export const FOUNDRY_RUNTIME_DIRS = Object.freeze(["scripts", "styles", "spells", "assets"]);

const EXCLUDED_NAMES = new Set([
  "studio",
  "tests",
  ".git",
  ".github",
  "node_modules",
  "dist",
  "start-studio.bat",
  ".gitignore",
  "task.md",
  ".DS_Store",
  "Thumbs.db",
]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(dateInput) {
  const d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime())
    ? dateInput
    : new Date();
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = Math.floor(d.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function normalizeEntryPath(rawPath) {
  if (typeof rawPath !== "string" || rawPath.length === 0) {
    throw new Error("ZIP entry path must be a non-empty string.");
  }
  if (rawPath.includes("\0")) {
    throw new Error("ZIP entry path contains invalid null byte.");
  }
  const slashPath = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = slashPath.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    throw new Error(`Invalid ZIP entry path: ${rawPath}`);
  }
  return segments.join("/");
}

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") return Buffer.from(data, "utf8");
  throw new TypeError("ZIP entry data must be a Buffer, Uint8Array, or string.");
}

/**
 * Builds a standard ZIP archive buffer using only Node.js built-ins.
 * Uses UTF-8 filename flag (0x0800), CRC32, and Deflate (method 8) when smaller
 * than raw size, falling back to Store (method 0) otherwise.
 *
 * @param {Array<{ path: string, data: Buffer | Uint8Array | string, mtime?: Date }>} entries
 * @returns {Buffer}
 */
export function buildZipBuffer(entries) {
  if (!Array.isArray(entries)) {
    throw new TypeError("entries must be an array.");
  }

  const localParts = [];
  const centralParts = [];
  const seenPaths = new Set();
  let localOffset = 0;
  let centralSize = 0;

  for (const entry of entries) {
    const entryPath = normalizeEntryPath(entry.path);
    if (seenPaths.has(entryPath)) {
      throw new Error(`Duplicate ZIP entry path: ${entryPath}`);
    }
    seenPaths.add(entryPath);

    const nameBuf = Buffer.from(entryPath, "utf8");
    const rawBuf = toBuffer(entry.data);
    const checksum = crc32(rawBuf);
    const { dosTime, dosDate } = toDosDateTime(entry.mtime);

    let method = 0;
    let payloadBuf = rawBuf;
    if (rawBuf.length > 0) {
      const deflated = zlib.deflateRawSync(rawBuf);
      if (deflated.length < rawBuf.length) {
        method = 8;
        payloadBuf = deflated;
      }
    }

    const flags = 0x0800; // UTF-8 encoded filename
    const versionNeeded = 20;
    const versionMadeBy = 20;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.allocUnsafe(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(versionNeeded, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payloadBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, payloadBuf);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.allocUnsafe(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(versionMadeBy, 4);
    centralHeader.writeUInt16LE(versionNeeded, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payloadBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    centralHeader.writeUInt32LE(0, 38); // external file attributes
    centralHeader.writeUInt32LE(localOffset, 42);

    centralParts.push(centralHeader, nameBuf);

    localOffset += localHeader.length + nameBuf.length + payloadBuf.length;
    centralSize += centralHeader.length + nameBuf.length;
  }

  // End of central directory record (22 bytes)
  const eocd = Buffer.allocUnsafe(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk with central dir
  eocd.writeUInt16LE(seenPaths.size, 8);
  eocd.writeUInt16LE(seenPaths.size, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function isInsideRoot(rootResolved, targetResolved) {
  if (process.platform === "win32") {
    const r = rootResolved.toLowerCase();
    const t = targetResolved.toLowerCase();
    return t === r || t.startsWith(r + path.sep);
  }
  return targetResolved === rootResolved || targetResolved.startsWith(rootResolved + path.sep);
}

function walkDirectory(rootReal, currentDir, relPrefix, outList) {
  const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
  dirEntries.sort((a, b) => a.name.localeCompare(b.name));

  for (const dirent of dirEntries) {
    if (EXCLUDED_NAMES.has(dirent.name)) {
      continue;
    }
    const fullPath = path.join(currentDir, dirent.name);
    const relPath = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;

    let realPath;
    let stat;
    try {
      realPath = fs.realpathSync(fullPath);
      if (!isInsideRoot(rootReal, realPath)) {
        continue;
      }
      stat = fs.statSync(realPath);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      walkDirectory(rootReal, realPath, relPath, outList);
    } else if (stat.isFile()) {
      outList.push({
        relPath,
        fullPath: realPath,
        mtime: stat.mtime,
      });
    }
  }
}

/**
 * Lists Foundry runtime files using the strict whitelist:
 * module.json, README.md, scripts/, styles/, spells/, assets/.
 *
 * @param {string} rootDir
 * @returns {Array<{ relPath: string, fullPath: string, mtime: Date }>}
 */
export function listFoundryRelativeFiles(rootDir) {
  const rootReal = fs.realpathSync(path.resolve(rootDir));
  const files = [];

  for (const fileName of FOUNDRY_RUNTIME_FILES) {
    const candidate = path.join(rootReal, fileName);
    if (!fs.existsSync(candidate)) continue;
    try {
      const realPath = fs.realpathSync(candidate);
      if (!isInsideRoot(rootReal, realPath)) continue;
      const stat = fs.statSync(realPath);
      if (stat.isFile()) {
        files.push({
          relPath: fileName,
          fullPath: realPath,
          mtime: stat.mtime,
        });
      }
    } catch {
      // Skip unreadable file
    }
  }

  for (const dirName of FOUNDRY_RUNTIME_DIRS) {
    const candidate = path.join(rootReal, dirName);
    if (!fs.existsSync(candidate)) continue;
    try {
      const realPath = fs.realpathSync(candidate);
      if (!isInsideRoot(rootReal, realPath)) continue;
      const stat = fs.statSync(realPath);
      if (stat.isDirectory()) {
        walkDirectory(rootReal, realPath, dirName, files);
      }
    } catch {
      // Skip unreadable directory
    }
  }

  return files;
}

/**
 * Collects Foundry runtime files from rootDir and prepares ZIP entries
 * prefixed with moduleFolderName (e.g. "life-tether-spell/module.json").
 *
 * @param {string} rootDir
 * @param {string} [moduleFolderName="life-tether-spell"]
 * @returns {Array<{ path: string, data: Buffer, mtime: Date }>}
 */
export function collectFoundryFiles(rootDir, moduleFolderName = "life-tether-spell") {
  const folder = normalizeEntryPath(moduleFolderName);
  const files = listFoundryRelativeFiles(rootDir);
  return files.map((file) => ({
    path: `${folder}/${file.relPath}`,
    data: fs.readFileSync(file.fullPath),
    mtime: file.mtime,
  }));
}
