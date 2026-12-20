export class TextureCache {
  constructor(assetBasePath = "modules/life-tether-spell/assets/textures/") {
    this.setAssetBasePath(assetBasePath);
    this._entries = new Map();
    this._tintCache = new Map();
  }

  setAssetBasePath(basePath) {
    const raw = String(basePath || "").trim();
    if (!raw) {
      this._basePath = "";
    } else {
      this._basePath = raw.endsWith("/") ? raw : `${raw}/`;
    }
  }

  resolveUrl(file) {
    const clean = String(file || "").trim();
    if (!clean) return "";
    if (/^(https?:|data:|blob:|\/)/i.test(clean)) return clean;
    if (clean.includes("..")) return "";
    return `${this._basePath}${clean.replace(/^\/+/, "")}`;
  }

  get(file) {
    if (!file || typeof Image === "undefined") {
      return null;
    }
    const url = this.resolveUrl(file);
    if (!url) return null;

    let entry = this._entries.get(url);
    if (!entry) {
      const img = new Image();
      img.decoding = "async";
      entry = { img, loaded: false, failed: false, url };
      img.addEventListener("load", () => {
        entry.loaded = true;
      });
      img.addEventListener("error", () => {
        entry.failed = true;
      });
      img.src = url;
      this._entries.set(url, entry);
    }

    if (entry.loaded && !entry.failed && entry.img.naturalWidth > 0) {
      return entry.img;
    }
    return null;
  }

  getTinted(file, tintColor, sw, sh, sx = 0, sy = 0) {
    const img = this.get(file);
    if (!img) return null;
    if (!tintColor || typeof document === "undefined") return img;

    const w = Math.max(1, Math.round(sw || img.naturalWidth));
    const h = Math.max(1, Math.round(sh || img.naturalHeight));
    const key = `${this.resolveUrl(file)}|${tintColor}|${sx}|${sy}|${w}|${h}`;

    const cached = this._tintCache.get(key);
    if (cached) return cached;

    if (this._tintCache.size > 64) {
      const firstKey = this._tintCache.keys().next().value;
      this._tintCache.delete(firstKey);
    }

    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const octx = off.getContext("2d");
    if (!octx) return img;

    octx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
    octx.globalCompositeOperation = "source-atop";
    octx.fillStyle = tintColor;
    octx.globalAlpha = 0.65;
    octx.fillRect(0, 0, w, h);

    octx.globalCompositeOperation = "source-over";
    octx.globalAlpha = 1;
    this._tintCache.set(key, off);
    return off;
  }

  clear() {
    this._entries.clear();
    this._tintCache.clear();
  }
}
