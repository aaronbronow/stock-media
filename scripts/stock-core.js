#!/usr/bin/env node

/**
 * Stock Media Unified Core Engine (Photos, Vectors, & Videos)
 * Zero external dependencies — uses Node.js built-in modules (https, http, fs, path, os, url, child_process).
 *
 * Supported Providers:
 *   - Unsplash (Photos — requires UNSPLASH_ACCESS_KEY)
 *   - Pexels (Photos & HD/4K/Vertical Videos — requires PEXELS_API_KEY)
 *   - Pixabay (Photos, Illustrations, Vectors & Videos — requires PIXABAY_API_KEY)
 *   - Freepik (Photos, Vectors, PSDs — requires FREEPIK_API_KEY)
 *   - Openverse (800M+ CC0/PD/CC-BY Photos — keyless, works out-of-the-box)
 *   - Wikimedia Commons (Free Photos, Vectors & Video clips — keyless, works out-of-the-box)
 */

const https = require("https");
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { URL } = require("url");
const { execSync, spawnSync } = require("child_process");

const CONFIG_PATH = path.join(__dirname, "..", "config", "providers.json");
const CACHE_DIR = path.join(os.homedir(), ".gemini", "cache");
const CACHE_FILE = path.join(CACHE_DIR, "stock-media-keys.json");
const VAULT_CONFIG_FILE = path.join(CACHE_DIR, "stock-media-vault.json");
const USER_AGENT = "Antigravity-StockMedia-Skill/1.0 (https://github.com/google-deepmind)";

function loadProvidersConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

function loadDotEnvFromCwd() {
  const envFile = path.join(process.cwd(), ".env");
  const vars = {};
  if (!fs.existsSync(envFile)) return vars;
  try {
    const lines = fs.readFileSync(envFile, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && val) vars[key] = val;
    }
  } catch (_) {
    // ignore .env read errors
  }
  return vars;
}

function readCachedKeys() {
  if (!fs.existsSync(CACHE_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
    return parsed && typeof parsed.keys === "object" ? parsed.keys : parsed;
  } catch (_) {
    return {};
  }
}

function writeCachedKeys(keysObj) {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
  }
  const existing = readCachedKeys();
  const merged = { ...existing, ...keysObj };
  const payload = {
    updated_at: new Date().toISOString(),
    keys: merged,
  };
  fs.writeFileSync(CACHE_FILE, JSON.stringify(payload, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  return merged;
}

function resolveApiKeys() {
  const cfg = loadProvidersConfig();
  const dotEnv = loadDotEnvFromCwd();
  const cached = readCachedKeys();
  const resolved = {};

  for (const [providerId, meta] of Object.entries(cfg.providers)) {
    if (!meta.requires_key) {
      resolved[providerId] = {
        configured: true,
        source: "keyless",
        key: null,
      };
      continue;
    }

    const envName = meta.env_key;
    const envVal = process.env[envName] || dotEnv[envName];
    const cacheVal = cached[providerId] || cached[envName] || cached[meta.op_field];

    if (envVal && envVal.trim()) {
      resolved[providerId] = {
        configured: true,
        source: process.env[envName] ? `env:${envName}` : `.env:${envName}`,
        key: envVal.trim(),
      };
    } else if (cacheVal && String(cacheVal).trim()) {
      resolved[providerId] = {
        configured: true,
        source: "cache:~/.gemini/cache/stock-media-keys.json",
        key: String(cacheVal).trim(),
      };
    } else {
      resolved[providerId] = {
        configured: false,
        source: null,
        key: null,
      };
    }
  }

  return resolved;
}

function getProvidersStatus() {
  const cfg = loadProvidersConfig();
  const resolved = resolveApiKeys();
  const status = {};

  for (const [providerId, meta] of Object.entries(cfg.providers)) {
    const info = resolved[providerId];
    status[providerId] = {
      name: meta.name,
      configured: info.configured,
      requires_key: meta.requires_key,
      source: info.source,
      env_key: meta.env_key,
      supports: meta.supports,
      signup_url: meta.signup_url,
      license: meta.license,
      description: meta.description,
    };
  }

  return {
    cache_file: CACHE_FILE,
    op_item: `op://${cfg.vault}/${cfg.op_item_title}`,
    providers: status,
  };
}

function pullKeysFrom1Password() {
  const cfg = loadProvidersConfig();
  const raw = execSync(
    `op item get "${cfg.op_item_title}" --vault "${cfg.vault}" --format json`,
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30000,
    }
  );
  const itemObj = JSON.parse(raw);
  const extracted = {};

  if (itemObj && Array.isArray(itemObj.fields)) {
    for (const [providerId, meta] of Object.entries(cfg.providers)) {
      if (!meta.requires_key) continue;
      const found = itemObj.fields.find(
        (f) =>
          f.id === meta.op_field ||
          f.label === meta.op_field ||
          f.label === meta.env_key ||
          f.label?.toLowerCase() === providerId
      );
      if (found && found.value && String(found.value).trim()) {
        extracted[providerId] = String(found.value).trim();
      }
    }
  }

  const saved = writeCachedKeys(extracted);
  return { pulled_providers: Object.keys(extracted), cache_file: CACHE_FILE, keys_present: Object.keys(saved) };
}

function syncKeysTo1Password() {
  const cfg = loadProvidersConfig();
  const resolved = resolveApiKeys();
  const fieldArgs = [];

  for (const [providerId, meta] of Object.entries(cfg.providers)) {
    if (!meta.requires_key) continue;
    const key = resolved[providerId]?.key;
    if (key) {
      fieldArgs.push(`${meta.op_field}[password]=${key}`);
    }
  }

  if (fieldArgs.length === 0) {
    throw new Error("No configured API keys found in environment or local cache to sync to 1Password.");
  }

  // Interactive stdio: 'inherit' as required by user rules for 1Password writes on Windows
  const checkRes = spawnSync("op", ["item", "get", cfg.op_item_title, "--vault", cfg.vault, "--format", "json"], {
    encoding: "utf8",
    stdio: ["inherit", "pipe", "pipe"],
  });

  if (checkRes.status === 0) {
    const editRes = spawnSync(
      "op",
      ["item", "edit", cfg.op_item_title, "--vault", cfg.vault, ...fieldArgs],
      { stdio: "inherit" }
    );
    if (editRes.status !== 0) {
      throw new Error(`op item edit exited with status ${editRes.status}`);
    }
    return { action: "updated", vault: cfg.vault, item: cfg.op_item_title, fields: fieldArgs.length };
  } else {
    const createRes = spawnSync(
      "op",
      [
        "item",
        "create",
        "--category",
        "API Credential",
        "--title",
        cfg.op_item_title,
        "--vault",
        cfg.vault,
        ...fieldArgs,
      ],
      { stdio: "inherit" }
    );
    if (createRes.status !== 0) {
      throw new Error(`op item create exited with status ${createRes.status}`);
    }
    return { action: "created", vault: cfg.vault, item: cfg.op_item_title, fields: fieldArgs.length };
  }
}

function httpGetJson(urlStr, headers = {}, timeoutMs = 12000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(urlStr);
    } catch (e) {
      return reject(new Error(`Invalid URL: ${urlStr}`));
    }

    const client = parsedUrl.protocol === "http:" ? http : https;
    const reqHeaders = {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      ...headers,
    };

    const req = client.get(
      parsedUrl,
      { headers: reqHeaders, timeout: timeoutMs, family: 4 },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsedUrl).toString();
          return resolve(httpGetJson(nextUrl, headers, timeoutMs, redirectsLeft - 1));
        }

        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(body || "{}");
          } catch (_) {
            parsed = { raw: body.slice(0, 500) };
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const err = new Error(
              parsed.errors?.join(", ") ||
                parsed.error ||
                parsed.detail ||
                parsed.message ||
                `HTTP ${res.statusCode} from ${parsedUrl.hostname}`
            );
            err.statusCode = res.statusCode;
            err.response = parsed;
            reject(err);
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Request timeout (${timeoutMs}ms) for ${parsedUrl.hostname}`));
    });
    req.on("error", (err) => reject(err));
  });
}

function stripHtml(html) {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

// ============================================================================
// IMAGE PROVIDERS
// ============================================================================

async function searchUnsplashImages(apiKey, { query, orientation, color, perPage = 5, page = 1 }) {
  const params = new URLSearchParams({
    query,
    per_page: String(Math.min(Math.max(perPage, 1), 30)),
    page: String(page),
  });
  if (orientation && ["landscape", "portrait", "squarish"].includes(orientation)) {
    params.set("orientation", orientation);
  } else if (orientation === "square") {
    params.set("orientation", "squarish");
  }
  if (color) {
    params.set("color", color);
  }

  const data = await httpGetJson(`https://api.unsplash.com/search/photos?${params.toString()}`, {
    Authorization: `Client-ID ${apiKey}`,
    "Accept-Version": "v1",
  });

  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((item) => ({
    id: `unsplash:${item.id}`,
    providerId: String(item.id),
    provider: "unsplash",
    type: "photo",
    title: item.description || item.alt_description || query,
    description: item.alt_description || item.description || "",
    tags: Array.isArray(item.tags) ? item.tags.map((t) => t.title).filter(Boolean) : [],
    width: item.width || null,
    height: item.height || null,
    color: item.color || null,
    downloadUrl: item.urls?.full || item.urls?.raw || item.urls?.regular,
    regularUrl: item.urls?.regular || item.urls?.small,
    previewUrl: item.urls?.small || item.urls?.thumb,
    thumbUrl: item.urls?.thumb || item.urls?.small,
    pageUrl: item.links?.html || `https://unsplash.com/photos/${item.id}`,
    unsplashDownloadLocation: item.links?.download_location || null,
    author: item.user?.name || item.user?.username || "Unsplash Photographer",
    authorUrl: item.user?.links?.html || null,
    license: "Unsplash License",
    attribution: `Photo by ${item.user?.name || "Unknown"} on Unsplash (${item.links?.html || "https://unsplash.com"})`,
  }));
}

async function searchPexelsImages(apiKey, { query, orientation, color, perPage = 5, page = 1 }) {
  const params = new URLSearchParams({
    query,
    per_page: String(Math.min(Math.max(perPage, 1), 80)),
    page: String(page),
  });
  if (orientation && ["landscape", "portrait", "square"].includes(orientation)) {
    params.set("orientation", orientation);
  }
  if (color) {
    params.set("color", color);
  }

  const data = await httpGetJson(`https://api.pexels.com/v1/search?${params.toString()}`, {
    Authorization: apiKey,
  });

  const photos = Array.isArray(data.photos) ? data.photos : [];
  return photos.map((item) => ({
    id: `pexels:${item.id}`,
    providerId: String(item.id),
    provider: "pexels",
    type: "photo",
    title: item.alt || `Pexels Photo ${item.id}`,
    description: item.alt || "",
    tags: [],
    width: item.width || null,
    height: item.height || null,
    color: item.avg_color || null,
    downloadUrl: item.src?.original || item.src?.large2x || item.src?.large,
    regularUrl: item.src?.large2x || item.src?.large || item.src?.medium,
    previewUrl: item.src?.medium || item.src?.small,
    thumbUrl: item.src?.tiny || item.src?.small || item.src?.medium,
    pageUrl: item.url || `https://www.pexels.com/photo/${item.id}/`,
    author: item.photographer || "Pexels Photographer",
    authorUrl: item.photographer_url || null,
    license: "Pexels License (Free commercial & personal use)",
    attribution: `Photo by ${item.photographer || "Unknown"} on Pexels (${item.url || "https://www.pexels.com"})`,
  }));
}

async function searchPixabayImages(
  apiKey,
  { query, orientation, color, imageType = "all", perPage = 5, page = 1 }
) {
  // Pixabay API strictly requires per_page >= 3 and <= 200
  const pixabayPerPage = Math.min(Math.max(perPage, 3), 200);
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    image_type: ["all", "photo", "illustration", "vector"].includes(imageType) ? imageType : "all",
    per_page: String(pixabayPerPage),
    page: String(page),
    safesearch: "true",
  });
  if (orientation === "landscape") params.set("orientation", "horizontal");
  if (orientation === "portrait") params.set("orientation", "vertical");
  if (color) params.set("colors", color);

  const data = await httpGetJson(`https://pixabay.com/api/?${params.toString()}`);
  const hits = Array.isArray(data.hits) ? data.hits.slice(0, perPage) : [];

  return hits.map((item) => ({
    id: `pixabay:${item.id}`,
    providerId: String(item.id),
    provider: "pixabay",
    type: item.type || "photo",
    title: item.tags ? `Pixabay ${item.type || "image"}: ${item.tags}` : `Pixabay ${item.id}`,
    description: item.tags || "",
    tags: item.tags ? item.tags.split(",").map((s) => s.trim()).filter(Boolean) : [],
    width: item.imageWidth || null,
    height: item.imageHeight || null,
    color: null,
    downloadUrl: item.fullHDURL || item.largeImageURL || item.imageURL || item.webformatURL,
    regularUrl: item.largeImageURL || item.webformatURL,
    previewUrl: item.webformatURL || item.previewURL,
    thumbUrl: item.previewURL || item.webformatURL,
    pageUrl: item.pageURL || `https://pixabay.com/photos/id-${item.id}/`,
    author: item.user || "Pixabay Contributor",
    authorUrl: item.user_id ? `https://pixabay.com/users/${item.user}-${item.user_id}/` : null,
    license: "Pixabay Content License",
    attribution: `Image by ${item.user || "Unknown"} on Pixabay (${item.pageURL || "https://pixabay.com"})`,
  }));
}

async function searchFreepikImages(apiKey, { query, orientation, imageType = "all", perPage = 5, page = 1 }) {
  const params = new URLSearchParams({
    term: query,
    limit: String(Math.min(Math.max(perPage, 1), 50)),
    page: String(page),
  });
  if (orientation && ["landscape", "portrait", "square"].includes(orientation)) {
    params.set(" filters[orientation][${orientation}]", "1");
  }
  if (imageType === "vector") {
    params.set("filters[content_type][vector]", "1");
  } else if (imageType === "photo") {
    params.set("filters[content_type][photo]", "1");
  }

  const data = await httpGetJson(`https://api.freepik.com/v1/resources?${params.toString()}`, {
    "x-freepik-api-key": apiKey,
    Accept: "application/json",
  });

  const items = Array.isArray(data.data) ? data.data : [];
  return items.map((item) => {
    const srcUrl = item.image?.source?.url || item.preview?.url || null;
    const sizeParts = (item.image?.source?.size || "").split("x").map((n) => parseInt(n, 10));
    return {
      id: `freepik:${item.id}`,
      providerId: String(item.id),
      provider: "freepik",
      type: item.image?.type || "photo",
      title: item.title || `Freepik ${item.id}`,
      description: item.title || "",
      tags: [],
      width: sizeParts[0] || null,
      height: sizeParts[1] || null,
      color: null,
      downloadUrl: srcUrl,
      regularUrl: srcUrl,
      previewUrl: srcUrl,
      pageUrl: item.url || `https://www.freepik.com`,
      author: item.author?.name || "Freepik Contributor",
      authorUrl: item.author?.url || null,
      license: "Freepik License",
      attribution: `Designed by ${item.author?.name || "Freepik"} (${item.url || "https://www.freepik.com"})`,
    };
  });
}

async function searchOpenverseImages({ query, orientation, imageType = "all", perPage = 5, page = 1 }) {
  const params = new URLSearchParams({
    q: query,
    page_size: String(Math.min(Math.max(perPage, 1), 20)),
    page: String(page),
  });
  if (orientation === "landscape") params.set("aspect_ratio", "wide");
  if (orientation === "portrait") params.set("aspect_ratio", "tall");
  if (orientation === "square") params.set("aspect_ratio", "square");
  if (imageType === "illustration" || imageType === "vector") {
    params.set("category", "illustration");
  } else if (imageType === "photo") {
    params.set("category", "photograph");
  }

  const data = await httpGetJson(`https://api.openverse.org/v1/images/?${params.toString()}`, {}, 3500);
  const results = Array.isArray(data.results) ? data.results : [];

  return results.map((item) => ({
    id: `openverse:${item.id}`,
    providerId: String(item.id),
    provider: "openverse",
    type: item.category === "illustration" ? "illustration" : "photo",
    title: item.title || query,
    description: item.title || "",
    tags: Array.isArray(item.tags) ? item.tags.map((t) => t.name).filter(Boolean) : [],
    width: item.width || null,
    height: item.height || null,
    color: null,
    downloadUrl: item.url,
    regularUrl: item.url,
    previewUrl: item.thumbnail || item.url,
    pageUrl: item.foreign_landing_url || item.detail_url || item.url,
    author: item.creator || "Openverse Contributor",
    authorUrl: item.creator_url || null,
    license: `${(item.license || "cc0").toUpperCase()} ${item.license_version || ""}`.trim(),
    attribution:
      item.attribution ||
      `"${item.title || "Image"}" by ${item.creator || "Unknown"} (${(item.license || "CC").toUpperCase()})`,
  }));
}

async function searchWikimediaImages({ query, imageType = "all", perPage = 5 }) {
  const fileTypeFilter = imageType === "vector" ? "filetype:drawing" : "filetype:bitmap|drawing";
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `${fileTypeFilter} ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(Math.min(Math.max(perPage, 1), 25)),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata|mime",
    iiurlwidth: "320",
    format: "json",
  });

  const data = await httpGetJson(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  const pages = data.query?.pages ? Object.values(data.query.pages) : [];

  return pages
    .filter((p) => Array.isArray(p.imageinfo) && p.imageinfo.length > 0)
    .map((p) => {
      const info = p.imageinfo[0];
      const ext = info.extmetadata || {};
      const cleanTitle = (p.title || "").replace(/^File:/i, "");
      const artist = stripHtml(ext.Artist?.value || "Wikimedia Commons Contributor");
      const license = stripHtml(ext.LicenseShortName?.value || "CC / Public Domain");
      const desc = stripHtml(ext.ImageDescription?.value || cleanTitle);
      const isVector = (info.mime || "").includes("svg");
      const thumb320 = info.thumburl || info.url;
      const regular1280 = thumb320.replace("/320px-", "/1280px-");
      return {
        id: `wikimedia:${p.pageid}`,
        providerId: String(p.pageid),
        provider: "wikimedia",
        type: isVector ? "vector" : "photo",
        title: cleanTitle,
        description: desc,
        tags: [],
        width: info.width || null,
        height: info.height || null,
        color: null,
        downloadUrl: info.url,
        regularUrl: regular1280,
        previewUrl: regular1280,
        thumbUrl: thumb320,
        pageUrl: info.descriptionurl || `https://commons.wikimedia.org/?curid=${p.pageid}`,
        author: artist,
        authorUrl: null,
        license,
        attribution: `"${cleanTitle}" by ${artist} via Wikimedia Commons (${license})`,
      };
    });
}

// ============================================================================
// VIDEO PROVIDERS
// ============================================================================

function selectBestPexelsVideoFile(videoFiles, preferredSize = "all") {
  if (!Array.isArray(videoFiles) || videoFiles.length === 0) return null;
  const mp4s = videoFiles.filter((f) => (f.file_type || "").includes("mp4") && f.link);
  const candidates = mp4s.length > 0 ? mp4s : videoFiles;

  // Sort by width descending
  const sorted = [...candidates].sort((a, b) => (b.width || 0) - (a.width || 0));

  if (preferredSize === "large") {
    return sorted[0];
  }
  if (preferredSize === "small") {
    return sorted.find((f) => (f.height || 0) <= 720 && (f.height || 0) >= 480) || sorted[sorted.length - 1];
  }
  // Default: prefer 1080p HD (ideal balance of broadcast quality and download speed), fallback to highest
  return (
    sorted.find((f) => (f.height >= 1080 && f.height <= 1920) || (f.width >= 1080 && f.width <= 1920)) ||
    sorted[0]
  );
}

async function searchPexelsVideos(
  apiKey,
  { query, orientation, size = "all", minDuration, maxDuration, perPage = 5, page = 1 }
) {
  const params = new URLSearchParams({
    query,
    per_page: String(Math.min(Math.max(perPage, 1), 80)),
    page: String(page),
  });
  if (orientation && ["landscape", "portrait", "square"].includes(orientation)) {
    params.set("orientation", orientation);
  }
  if (size && ["large", "medium", "small"].includes(size)) {
    params.set("size", size);
  }

  const data = await httpGetJson(`https://api.pexels.com/videos/search?${params.toString()}`, {
    Authorization: apiKey,
  });

  let videos = Array.isArray(data.videos) ? data.videos : [];
  if (typeof minDuration === "number") {
    videos = videos.filter((v) => (v.duration || 0) >= minDuration);
  }
  if (typeof maxDuration === "number") {
    videos = videos.filter((v) => (v.duration || 0) <= maxDuration);
  }

  return videos.map((item) => {
    const bestFile = selectBestPexelsVideoFile(item.video_files, size);
    return {
      id: `pexels:${item.id}`,
      providerId: String(item.id),
      provider: "pexels",
      type: "video",
      title: `Pexels Video ${item.id} (${item.width}x${item.height}, ${item.duration}s)`,
      description: query,
      tags: [],
      width: bestFile?.width || item.width || null,
      height: bestFile?.height || item.height || null,
      duration: item.duration || null,
      fps: bestFile?.fps || null,
      quality: bestFile?.quality || "hd",
      downloadUrl: bestFile?.link || null,
      previewUrl: item.image || (item.video_pictures?.[0]?.picture ?? null),
      pageUrl: item.url || `https://www.pexels.com/video/${item.id}/`,
      videoFiles: (item.video_files || []).map((vf) => ({
        quality: vf.quality,
        width: vf.width,
        height: vf.height,
        fps: vf.fps,
        fileType: vf.file_type,
        url: vf.link,
      })),
      author: item.user?.name || "Pexels Videographer",
      authorUrl: item.user?.url || null,
      license: "Pexels License (Free commercial & personal use)",
      attribution: `Video by ${item.user?.name || "Unknown"} on Pexels (${item.url || "https://www.pexels.com"})`,
    };
  });
}

async function searchPixabayVideos(
  apiKey,
  { query, minDuration, maxDuration, perPage = 5, page = 1 }
) {
  const pixabayPerPage = Math.min(Math.max(perPage, 3), 200);
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    video_type: "all",
    per_page: String(pixabayPerPage),
    page: String(page),
    safesearch: "true",
  });

  const data = await httpGetJson(`https://pixabay.com/api/videos/?${params.toString()}`);
  let hits = Array.isArray(data.hits) ? data.hits : [];
  if (typeof minDuration === "number") {
    hits = hits.filter((v) => (v.duration || 0) >= minDuration);
  }
  if (typeof maxDuration === "number") {
    hits = hits.filter((v) => (v.duration || 0) <= maxDuration);
  }
  hits = hits.slice(0, perPage);

  return hits.map((item) => {
    const vids = item.videos || {};
    const best = vids.large?.url ? vids.large : vids.medium?.url ? vids.medium : vids.small || vids.tiny || {};
    return {
      id: `pixabay:${item.id}`,
      providerId: String(item.id),
      provider: "pixabay",
      type: "video",
      title: item.tags ? `Pixabay Video: ${item.tags}` : `Pixabay Video ${item.id}`,
      description: item.tags || "",
      tags: item.tags ? item.tags.split(",").map((s) => s.trim()).filter(Boolean) : [],
      width: best.width || null,
      height: best.height || null,
      duration: item.duration || null,
      fps: null,
      quality: vids.large?.url ? "hd" : "sd",
      downloadUrl: best.url || null,
      previewUrl: best.thumbnail || null,
      pageUrl: item.pageURL || `https://pixabay.com/videos/id-${item.id}/`,
      videoFiles: Object.entries(vids)
        .filter(([, v]) => v && v.url)
        .map(([qualityKey, v]) => ({
          quality: qualityKey,
          width: v.width,
          height: v.height,
          sizeBytes: v.size,
          url: v.url,
        })),
      author: item.user || "Pixabay Contributor",
      authorUrl: item.user_id ? `https://pixabay.com/users/${item.user}-${item.user_id}/` : null,
      license: "Pixabay Content License",
      attribution: `Video by ${item.user || "Unknown"} on Pixabay (${item.pageURL || "https://pixabay.com"})`,
    };
  });
}

async function searchWikimediaVideos({ query, perPage = 5 }) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:video ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(Math.min(Math.max(perPage, 1), 20)),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata|mime",
    iiurlwidth: "640",
    format: "json",
  });

  const data = await httpGetJson(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  const pages = data.query?.pages ? Object.values(data.query.pages) : [];

  return pages
    .filter((p) => Array.isArray(p.imageinfo) && p.imageinfo.length > 0)
    .map((p) => {
      const info = p.imageinfo[0];
      const ext = info.extmetadata || {};
      const cleanTitle = (p.title || "").replace(/^File:/i, "");
      const artist = stripHtml(ext.Artist?.value || "Wikimedia Commons Contributor");
      const license = stripHtml(ext.LicenseShortName?.value || "CC / Public Domain");
      const desc = stripHtml(ext.ImageDescription?.value || cleanTitle);
      return {
        id: `wikimedia:${p.pageid}`,
        providerId: String(p.pageid),
        provider: "wikimedia",
        type: "video",
        title: cleanTitle,
        description: desc,
        tags: [],
        width: info.width || null,
        height: info.height || null,
        duration: null,
        fps: null,
        quality: "original",
        downloadUrl: info.url,
        previewUrl: info.thumburl || null,
        pageUrl: info.descriptionurl || `https://commons.wikimedia.org/?curid=${p.pageid}`,
        videoFiles: [
          {
            quality: "original",
            width: info.width || null,
            height: info.height || null,
            fileType: info.mime || "video/webm",
            url: info.url,
          },
        ],
        author: artist,
        authorUrl: null,
        license,
        attribution: `"${cleanTitle}" by ${artist} via Wikimedia Commons (${license})`,
      };
    });
}

// ============================================================================
// AUDIO PROVIDERS (Openverse Audio, Wikimedia Commons Audio, Freesound)
// ============================================================================

async function searchOpenverseAudio({
  query,
  license = "commercial",
  category = "all",
  length = "all",
  source = null,
  minDuration,
  maxDuration,
  perPage = 10,
  page = 1,
}) {
  const params = new URLSearchParams({
    q: query,
    page_size: String(Math.min(Math.max(perPage, 1), 20)),
    page: String(page),
  });

  if (license === "cc0") {
    params.set("license", "cc0,pdm");
  } else if (license === "commercial") {
    params.set("license", "cc0,pdm,by,by-sa");
  } else if (license && license !== "all") {
    params.set("license", license);
  }

  if (category && category !== "all") {
    params.set("category", category);
  }
  if (length && length !== "all") {
    params.set("length", length);
  }
  if (source) {
    params.set("source", source);
  }

  const data = await httpGetJson(`https://api.openverse.org/v1/audio/?${params.toString()}`);
  let items = data.results || [];

  items = items.filter((item) => {
    const durSec = typeof item.duration === "number" ? item.duration / 1000 : null;
    if (minDuration && durSec !== null && durSec < minDuration) return false;
    if (maxDuration && durSec !== null && durSec > maxDuration) return false;
    return Boolean(item.url);
  });

  return items.map((item) => {
    const durSec = typeof item.duration === "number" ? Math.round((item.duration / 1000) * 10) / 10 : null;
    const licCode = String(item.license || "cc").toUpperCase();
    const licVersion = item.license_version ? ` ${item.license_version}` : "";
    const licenseLabel = licCode === "CC0" ? "CC0 1.0 (Public Domain)" : licCode === "PDM" ? "Public Domain" : `CC-${licCode}${licVersion}`;
    const tags = Array.isArray(item.tags) ? item.tags.map((t) => t.name).filter(Boolean) : [];
    const creator = item.creator || "Unknown Creator";
    return {
      id: `openverse-audio:${item.id}`,
      providerId: String(item.id),
      provider: "openverse",
      upstreamSource: item.source || "openverse",
      type: "audio",
      category: item.category || "audio",
      title: item.title || query,
      description: item.audio_set?.title ? `Pack: ${item.audio_set.title}` : item.title || "",
      tags,
      duration: durSec,
      sampleRate: item.sample_rate || null,
      bitRate: item.bit_rate || null,
      filetype: item.filetype || "mp3",
      downloadUrl: item.url,
      previewUrl: item.url,
      waveformUrl: item.waveform || null,
      pageUrl: item.foreign_landing_url || item.url,
      author: creator,
      authorUrl: item.creator_url || null,
      license: licenseLabel,
      licenseCode: item.license || "cc",
      licenseUrl: item.license_url || null,
      attribution:
        licCode === "CC0" || licCode === "PDM"
          ? `"${item.title || "Audio"}" by ${creator} (${licenseLabel}, no attribution required)`
          : `"${item.title || "Audio"}" by ${creator} via ${item.source || "Openverse"} (${licenseLabel})`,
    };
  });
}

async function searchWikimediaAudio({
  query,
  license = "commercial",
  minDuration,
  maxDuration,
  perPage = 8,
}) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:audio ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(Math.min(Math.max(perPage * 2, 1), 25)),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata|mime|metadata",
    format: "json",
  });

  const data = await httpGetJson(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  const pages = data.query?.pages ? Object.values(data.query.pages) : [];

  return pages
    .filter((p) => Array.isArray(p.imageinfo) && p.imageinfo.length > 0)
    .map((p) => {
      const info = p.imageinfo[0];
      const ext = info.extmetadata || {};
      const cleanTitle = (p.title || "").replace(/^File:/i, "");
      const artist = stripHtml(ext.Artist?.value || "Wikimedia Commons Contributor");
      const lic = stripHtml(ext.LicenseShortName?.value || "CC / Public Domain");
      const desc = stripHtml(ext.ImageDescription?.value || cleanTitle);
      const durSec = typeof info.duration === "number" ? Math.round(info.duration * 10) / 10 : null;
      return {
        id: `wikimedia-audio:${p.pageid}`,
        providerId: String(p.pageid),
        provider: "wikimedia",
        upstreamSource: "wikimedia",
        type: "audio",
        category: "field_recording",
        title: cleanTitle,
        description: desc,
        tags: [],
        duration: durSec,
        sampleRate: null,
        bitRate: null,
        filetype: path.extname(cleanTitle).replace(".", "").toLowerCase() || "ogg",
        downloadUrl: info.url,
        previewUrl: info.url,
        waveformUrl: null,
        pageUrl: info.descriptionurl || `https://commons.wikimedia.org/?curid=${p.pageid}`,
        author: artist,
        authorUrl: null,
        license: lic,
        licenseCode: /cc0|public domain/i.test(lic) ? "cc0" : "by",
        licenseUrl: stripHtml(ext.LicenseUrl?.value || "") || null,
        attribution: `"${cleanTitle}" by ${artist} via Wikimedia Commons (${lic})`,
      };
    })
    .filter((item) => {
      if (license === "cc0" && !/cc0|public domain/i.test(item.license)) return false;
      if (license === "commercial" && /nc|non-commercial|nd|no-derivatives/i.test(item.license)) return false;
      if (minDuration && item.duration !== null && item.duration < minDuration) return false;
      if (maxDuration && item.duration !== null && item.duration > maxDuration) return false;
      return true;
    })
    .slice(0, perPage);
}

async function searchFreesoundAudio(
  apiKey,
  { query, license = "commercial", minDuration, maxDuration, perPage = 10, page = 1 }
) {
  const filters = [];
  if (license === "cc0") {
    filters.push('license:"Creative Commons 0"');
  } else if (license === "commercial") {
    filters.push('(license:"Creative Commons 0" OR license:"Attribution")');
  }
  if (minDuration !== undefined || maxDuration !== undefined) {
    const minD = minDuration !== undefined ? minDuration : 0;
    const maxD = maxDuration !== undefined ? maxDuration : "*";
    filters.push(`duration:[${minD} TO ${maxD}]`);
  }

  const params = new URLSearchParams({
    query,
    page_size: String(Math.min(Math.max(perPage, 1), 30)),
    page: String(page),
    fields: "id,name,tags,description,duration,license,username,url,previews,samplerate,channels,type",
  });
  if (filters.length > 0) {
    params.set("filter", filters.join(" "));
  }

  const data = await httpGetJson(`https://freesound.org/apiv2/search/text/?${params.toString()}`, {
    Authorization: `Token ${apiKey}`,
  });

  return (data.results || []).map((item) => {
    const previewMp3 = item.previews?.["preview-hq-mp3"] || item.previews?.["preview-lq-mp3"] || null;
    const isCC0 = /zero|cc0/i.test(item.license || "");
    const licenseLabel = isCC0 ? "CC0 1.0 (Public Domain)" : "CC-BY";
    return {
      id: `freesound:${item.id}`,
      providerId: String(item.id),
      provider: "freesound",
      upstreamSource: "freesound",
      type: "audio",
      category: "sample",
      title: item.name || query,
      description: stripHtml(item.description || "").slice(0, 240),
      tags: Array.isArray(item.tags) ? item.tags : [],
      duration: typeof item.duration === "number" ? Math.round(item.duration * 10) / 10 : null,
      sampleRate: item.samplerate || null,
      bitRate: null,
      filetype: "mp3",
      downloadUrl: previewMp3,
      previewUrl: previewMp3,
      waveformUrl: null,
      pageUrl: item.url || `https://freesound.org/s/${item.id}/`,
      author: item.username || "Freesound Contributor",
      authorUrl: item.username ? `https://freesound.org/people/${item.username}/` : null,
      license: licenseLabel,
      licenseCode: isCC0 ? "cc0" : "by",
      licenseUrl: item.license || null,
      attribution: isCC0
        ? `"${item.name}" by ${item.username} (CC0 1.0, no attribution required)`
        : `"${item.name}" by ${item.username} via Freesound (CC-BY)`,
    };
  });
}

// ============================================================================
// UNIFIED PARALLEL SEARCH ORCHESTRATORS
// ============================================================================

function interleaveArrays(arrays) {
  const result = [];
  const maxLen = Math.max(0, ...arrays.map((a) => a.length));
  for (let i = 0; i < maxLen; i++) {
    for (const arr of arrays) {
      if (i < arr.length) {
        result.push(arr[i]);
      }
    }
  }
  return result;
}

async function searchStockImages(options = {}) {
  const {
    query,
    queries = null,
    providers = "all",
    orientation = "all",
    color = null,
    imageType = "all",
    perPage = 5,
    page = 1,
    includeKeylessFallback = true,
    excludeIds = [],
    minWidth = 0,
    minHeight = 0,
  } = options;

  // Support multi-query fan-out (e.g. ["sailboat spinnaker", "voilier spinnaker", "segelboot gennaker"])
  const queryList = Array.isArray(queries) && queries.length > 0
    ? queries
    : String(query || "")
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean);

  if (queryList.length === 0) {
    throw new Error("A search 'query' (or pipe-separated 'q1|q2') is required.");
  }

  if (queryList.length > 1) {
    const subSearches = await Promise.all(
      queryList.map((q) =>
        searchStockImages({
          ...options,
          query: q,
          queries: null,
        })
      )
    );
    const seen = new Set(excludeIds);
    const combinedArrays = subSearches.map((s) =>
      (s.results || []).filter((item) => {
        if (seen.has(item.id)) return false;
        if (minWidth && (item.width || 0) < minWidth) return false;
        if (minHeight && (item.height || 0) < minHeight) return false;
        seen.add(item.id);
        return true;
      })
    );
    const mergedResults = interleaveArrays(combinedArrays);
    return {
      query: queryList.join(" | "),
      queries: queryList,
      mediaType: "image",
      totalReturned: mergedResults.length,
      activeProviders: subSearches[0]?.activeProviders || [],
      providerSummary: subSearches[0]?.providerSummary || {},
      skippedProviders: subSearches[0]?.skippedProviders || [],
      results: mergedResults,
    };
  }

  const singleQuery = queryList[0];

  const keys = resolveApiKeys();
  const requestedList =
    providers === "all" || !providers
      ? ["unsplash", "pexels", "pixabay", "freepik", "wikimedia"]
      : (Array.isArray(providers) ? providers : String(providers).split(",")).map((s) =>
          s.trim().toLowerCase()
        );

  const tasks = [];
  const skippedProviders = [];

  for (const prov of requestedList) {
    if (prov === "unsplash") {
      if (keys.unsplash?.configured) {
        tasks.push({
          provider: "unsplash",
          promise: searchUnsplashImages(keys.unsplash.key, { query, orientation, color, perPage, page }),
        });
      } else {
        skippedProviders.push({ provider: "unsplash", reason: "missing_key", env_key: "UNSPLASH_ACCESS_KEY" });
      }
    } else if (prov === "pexels") {
      if (keys.pexels?.configured) {
        tasks.push({
          provider: "pexels",
          promise: searchPexelsImages(keys.pexels.key, { query, orientation, color, perPage, page }),
        });
      } else {
        skippedProviders.push({ provider: "pexels", reason: "missing_key", env_key: "PEXELS_API_KEY" });
      }
    } else if (prov === "pixabay") {
      if (keys.pixabay?.configured) {
        tasks.push({
          provider: "pixabay",
          promise: searchPixabayImages(keys.pixabay.key, {
            query,
            orientation,
            color,
            imageType,
            perPage,
            page,
          }),
        });
      } else {
        skippedProviders.push({ provider: "pixabay", reason: "missing_key", env_key: "PIXABAY_API_KEY" });
      }
    } else if (prov === "freepik") {
      if (keys.freepik?.configured) {
        tasks.push({
          provider: "freepik",
          promise: searchFreepikImages(keys.freepik.key, { query, orientation, imageType, perPage, page }),
        });
      } else {
        skippedProviders.push({ provider: "freepik", reason: "missing_key", env_key: "FREEPIK_API_KEY" });
      }
    } else if (prov === "openverse" && includeKeylessFallback) {
      tasks.push({
        provider: "openverse",
        promise: searchOpenverseImages({ query, orientation, imageType, perPage, page }),
      });
    } else if (prov === "wikimedia" && includeKeylessFallback) {
      tasks.push({
        provider: "wikimedia",
        promise: searchWikimediaImages({ query, imageType, perPage }),
      });
    }
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.promise));
  const successfulArrays = [];
  const providerSummary = {};

  settled.forEach((outcome, idx) => {
    const prov = tasks[idx].provider;
    if (outcome.status === "fulfilled") {
      successfulArrays.push(outcome.value);
      providerSummary[prov] = { status: "ok", count: outcome.value.length };
    } else {
      providerSummary[prov] = {
        status: "error",
        error: outcome.reason?.message || String(outcome.reason),
      };
    }
  });

  let results = interleaveArrays(successfulArrays);
  if ((Array.isArray(excludeIds) && excludeIds.length > 0) || minWidth > 0 || minHeight > 0) {
    const ex = new Set(excludeIds);
    results = results.filter((item) => {
      if (ex.has(item.id)) return false;
      if (minWidth && (item.width || 0) < minWidth) return false;
      if (minHeight && (item.height || 0) < minHeight) return false;
      return true;
    });
  }

  return {
    query: singleQuery,
    mediaType: "image",
    totalReturned: results.length,
    activeProviders: Object.keys(providerSummary),
    providerSummary,
    skippedProviders,
    results,
  };
}

async function searchStockVideos(options = {}) {
  const {
    query,
    providers = "all",
    orientation = "all",
    size = "all",
    minDuration,
    maxDuration,
    perPage = 5,
    page = 1,
    includeKeylessFallback = true,
  } = options;

  if (!query || !String(query).trim()) {
    throw new Error("A search 'query' is required.");
  }

  const keys = resolveApiKeys();
  const requestedList =
    providers === "all" || !providers
      ? ["pexels", "pixabay", "wikimedia"]
      : (Array.isArray(providers) ? providers : String(providers).split(",")).map((s) =>
          s.trim().toLowerCase()
        );

  const tasks = [];
  const skippedProviders = [];

  for (const prov of requestedList) {
    if (prov === "pexels") {
      if (keys.pexels?.configured) {
        tasks.push({
          provider: "pexels",
          promise: searchPexelsVideos(keys.pexels.key, {
            query,
            orientation,
            size,
            minDuration,
            maxDuration,
            perPage,
            page,
          }),
        });
      } else {
        skippedProviders.push({ provider: "pexels", reason: "missing_key", env_key: "PEXELS_API_KEY" });
      }
    } else if (prov === "pixabay") {
      if (keys.pixabay?.configured) {
        tasks.push({
          provider: "pixabay",
          promise: searchPixabayVideos(keys.pixabay.key, {
            query,
            minDuration,
            maxDuration,
            perPage,
            page,
          }),
        });
      } else {
        skippedProviders.push({ provider: "pixabay", reason: "missing_key", env_key: "PIXABAY_API_KEY" });
      }
    } else if (prov === "wikimedia" && includeKeylessFallback) {
      tasks.push({
        provider: "wikimedia",
        promise: searchWikimediaVideos({ query, perPage }),
      });
    }
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.promise));
  const successfulArrays = [];
  const providerSummary = {};

  settled.forEach((outcome, idx) => {
    const prov = tasks[idx].provider;
    if (outcome.status === "fulfilled") {
      successfulArrays.push(outcome.value);
      providerSummary[prov] = { status: "ok", count: outcome.value.length };
    } else {
      providerSummary[prov] = {
        status: "error",
        error: outcome.reason?.message || String(outcome.reason),
      };
    }
  });

  const results = interleaveArrays(successfulArrays);

  return {
    query,
    mediaType: "video",
    totalReturned: results.length,
    activeProviders: Object.keys(providerSummary),
    providerSummary,
    skippedProviders,
    results,
  };
}

async function searchStockAudio(options = {}) {
  const {
    query,
    queries = null,
    providers = "all",
    license = "commercial",
    category = "all",
    length = "all",
    source = null,
    minDuration,
    maxDuration,
    perPage = 8,
    page = 1,
    excludeIds = [],
  } = options;

  const queryList =
    Array.isArray(queries) && queries.length > 0
      ? queries
      : String(query || "")
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean);

  if (queryList.length === 0) {
    throw new Error("A search 'query' (or pipe-separated 'q1|q2') is required.");
  }

  if (queryList.length > 1) {
    const subSearches = await Promise.all(
      queryList.map((q) =>
        searchStockAudio({
          ...options,
          query: q,
          queries: null,
        })
      )
    );
    const seen = new Set(excludeIds);
    const combinedArrays = subSearches.map((s) =>
      (s.results || []).filter((item) => {
        if (seen.has(item.id) || seen.has(item.downloadUrl)) return false;
        seen.add(item.id);
        seen.add(item.downloadUrl);
        return true;
      })
    );
    const mergedResults = interleaveArrays(combinedArrays);
    return {
      query: queryList.join(" | "),
      queries: queryList,
      mediaType: "audio",
      totalReturned: mergedResults.length,
      activeProviders: subSearches[0]?.activeProviders || [],
      providerSummary: subSearches[0]?.providerSummary || {},
      skippedProviders: subSearches[0]?.skippedProviders || [],
      results: mergedResults,
    };
  }

  const singleQuery = queryList[0];
  const keys = resolveApiKeys();
  const requestedList =
    providers === "all" || !providers
      ? ["openverse", "wikimedia", "freesound"]
      : (Array.isArray(providers) ? providers : String(providers).split(",")).map((s) =>
          s.trim().toLowerCase()
        );

  const tasks = [];
  const skippedProviders = [];

  for (const prov of requestedList) {
    if (prov === "openverse") {
      tasks.push({
        provider: "openverse",
        promise: searchOpenverseAudio({
          query: singleQuery,
          license,
          category,
          length,
          source,
          minDuration,
          maxDuration,
          perPage,
          page,
        }),
      });
    } else if (prov === "wikimedia") {
      tasks.push({
        provider: "wikimedia",
        promise: searchWikimediaAudio({
          query: singleQuery,
          license,
          minDuration,
          maxDuration,
          perPage,
        }),
      });
    } else if (prov === "freesound") {
      if (keys.freesound?.configured) {
        tasks.push({
          provider: "freesound",
          promise: searchFreesoundAudio(keys.freesound.key, {
            query: singleQuery,
            license,
            minDuration,
            maxDuration,
            perPage,
            page,
          }),
        });
      } else {
        skippedProviders.push({
          provider: "freesound",
          reason: "FREESOUND_API_KEY not configured (Openverse already indexes Freesound keyless)",
        });
      }
    }
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.promise));
  const providerSummary = {};
  const perProviderResults = [];

  settled.forEach((outcome, idx) => {
    const prov = tasks[idx].provider;
    if (outcome.status === "fulfilled") {
      providerSummary[prov] = { ok: true, count: outcome.value.length };
      perProviderResults.push(outcome.value);
    } else {
      providerSummary[prov] = { ok: false, error: outcome.reason?.message || String(outcome.reason) };
    }
  });

  const seen = new Set(excludeIds);
  const results = interleaveArrays(perProviderResults).filter((item) => {
    if (!item.downloadUrl) return false;
    if (seen.has(item.id) || seen.has(item.downloadUrl)) return false;
    seen.add(item.id);
    seen.add(item.downloadUrl);
    return true;
  });

  return {
    query: singleQuery,
    mediaType: "audio",
    totalReturned: results.length,
    activeProviders: Object.keys(providerSummary),
    providerSummary,
    skippedProviders,
    results,
  };
}

// ============================================================================
// DOWNLOAD ENGINE
// ============================================================================

function inferExtension(urlStr, contentType = "") {
  const ct = contentType.toLowerCase();
  if (ct.includes("image/jpeg") || ct.includes("image/jpg")) return ".jpg";
  if (ct.includes("image/png")) return ".png";
  if (ct.includes("image/webp")) return ".webp";
  if (ct.includes("image/svg")) return ".svg";
  if (ct.includes("image/gif")) return ".gif";
  if (ct.includes("video/mp4")) return ".mp4";
  if (ct.includes("video/webm")) return ".webm";
  if (ct.includes("video/ogg")) return ".ogv";
  if (ct.includes("video/quicktime")) return ".mov";
  if (ct.includes("audio/mpeg") || ct.includes("audio/mp3")) return ".mp3";
  if (ct.includes("audio/ogg") || ct.includes("application/ogg")) {
    try {
      const ext = path.extname(new URL(urlStr).pathname).toLowerCase();
      if (ext === ".ogv") return ".ogv";
    } catch (_) {}
    return ".ogg";
  }
  if (ct.includes("audio/wav") || ct.includes("audio/x-wav")) return ".wav";
  if (ct.includes("audio/flac")) return ".flac";
  if (ct.includes("audio/mp4") || ct.includes("audio/aac")) return ".m4a";
  if (ct.includes("audio/opus")) return ".opus";

  try {
    const pathname = new URL(urlStr).pathname;
    const ext = path.extname(pathname).toLowerCase();
    if ([".jpg", ".jpeg", ".png", ".webp", ".svg", ".gif", ".mp4", ".webm", ".ogv", ".mov", ".mp3", ".ogg", ".oga", ".wav", ".flac", ".m4a", ".opus", ".aac"].includes(ext)) {
      return ext === ".jpeg" ? ".jpg" : ext === ".oga" ? ".ogg" : ext;
    }
  } catch (_) {
    // ignore
  }
  return ".jpg";
}

function slugify(text) {
  return String(text || "stock-media")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "stock-media";
}

function downloadStreamToFile(urlStr, destPath, headers = {}, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(urlStr);
    } catch (e) {
      return reject(new Error(`Invalid download URL: ${urlStr}`));
    }

    const client = parsedUrl.protocol === "http:" ? http : https;
    const reqHeaders = {
      "User-Agent": USER_AGENT,
      Accept: "*/*",
      ...headers,
    };

    const req = client.get(parsedUrl, { headers: reqHeaders, timeout: 60000, family: 4 }, (res) => {
      if (
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        res.headers.location &&
        redirectsLeft > 0
      ) {
        res.resume();
        const nextUrl = new URL(res.headers.location, parsedUrl).toString();
        return resolve(downloadStreamToFile(nextUrl, destPath, headers, redirectsLeft - 1));
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return reject(new Error(`Download failed with HTTP ${res.statusCode} from ${parsedUrl.hostname}`));
      }

      const contentType = res.headers["content-type"] || "";
      let finalDest = destPath;
      if (!path.extname(finalDest)) {
        finalDest += inferExtension(urlStr, contentType);
      }

      const parentDir = path.dirname(finalDest);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }

      const fileStream = fs.createWriteStream(finalDest);
      let bytesWritten = 0;

      res.on("data", (chunk) => {
        bytesWritten += chunk.length;
      });

      res.pipe(fileStream);

      fileStream.on("finish", () => {
        fileStream.close(() => {
          resolve({
            outputPath: finalDest.replace(/\\/g, "/"),
            bytes: bytesWritten,
            contentType,
          });
        });
      });

      fileStream.on("error", (err) => {
        fs.unlink(finalDest, () => {});
        reject(err);
      });
    });

    req.on("timeout", () => {
      req.destroy(new Error(`Download timed out after 60s for ${parsedUrl.hostname}`));
    });
    req.on("error", (err) => reject(err));
  });
}

async function downloadStockMedia(options = {}) {
  let {
    url,
    outputPath,
    outputDir = process.cwd(),
    filename,
    unsplashDownloadLocation,
    metadata = null,
    saveMetadata = false,
  } = options;

  // Trigger Unsplash download event tracking if applicable (required by Unsplash API guidelines)
  if (unsplashDownloadLocation) {
    const keys = resolveApiKeys();
    if (keys.unsplash?.configured) {
      try {
        const trackRes = await httpGetJson(unsplashDownloadLocation, {
          Authorization: `Client-ID ${keys.unsplash.key}`,
        });
        if (!url && trackRes?.url) {
          url = trackRes.url;
        }
      } catch (_) {
        // non-fatal
      }
    }
  }

  if (!url) {
    throw new Error("A direct 'url' is required to download stock media.");
  }

  let targetPath = outputPath;
  if (!targetPath) {
    const baseSlug = filename
      ? filename
      : metadata
      ? `${metadata.provider || "stock"}-${metadata.providerId || Date.now()}-${slugify(metadata.title)}`
      : `stock-${Date.now()}`;
    targetPath = path.resolve(outputDir, baseSlug);
  } else {
    targetPath = path.resolve(targetPath);
  }

  const dlResult = await downloadStreamToFile(url, targetPath);

  let metaFilePath = null;
  if (saveMetadata && metadata) {
    metaFilePath = `${dlResult.outputPath}.meta.json`;
    fs.writeFileSync(
      metaFilePath,
      JSON.stringify(
        {
          downloadedAt: new Date().toISOString(),
          localFile: dlResult.outputPath,
          bytes: dlResult.bytes,
          contentType: dlResult.contentType,
          ...metadata,
        },
        null,
        2
      ) + "\n",
      "utf8"
    );
  }

  return {
    ...dlResult,
    metaFilePath: metaFilePath ? metaFilePath.replace(/\\/g, "/") : null,
    metadata,
  };
}

// ============================================================================
// AUDIO VAULT PERSISTENCE (Local or Remote SSH NAS + catalog.json sync)
// ============================================================================

function readVaultConfig() {
  if (!fs.existsSync(VAULT_CONFIG_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(VAULT_CONFIG_FILE, "utf8"));
  } catch (_) {
    return null;
  }
}

function writeVaultConfig(cfg) {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
  }
  const payload = {
    updatedAt: new Date().toISOString(),
    mode: cfg.sshHost ? "ssh" : "local",
    sshHost: cfg.sshHost || null,
    remotePath: cfg.remotePath || null,
    localPath: cfg.localPath || null,
  };
  fs.writeFileSync(VAULT_CONFIG_FILE, JSON.stringify(payload, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  return payload;
}

function inferVaultGroup(categorySlug) {
  const slug = String(categorySlug || "").replace(/^\/+|\/+$/g, "");
  if (slug.startsWith("field-recordings")) return "Field Recordings";
  if (slug.startsWith("sfx")) return "SFX";
  if (slug.startsWith("cassette-rips")) return "Cassette Rips";
  if (slug.includes("synth-stabs")) return "Synth Stabs";
  if (slug.includes("ambient-piano")) return "Ambient Piano";
  if (slug.includes("scifi-tomorrowland")) return "Sci-Fi Tomorrowland";
  if (slug.includes("industrial-beats")) return "Industrial Beats";
  return "Audio Stems";
}

function shellEscapeSingle(str) {
  return `'${String(str).replace(/'/g, "'\\''")}'`;
}

async function saveAudioToVault(options = {}) {
  const vault = options.vault || readVaultConfig();
  if (!vault || (!vault.sshHost && !vault.localPath)) {
    throw new Error(
      "No audio vault configured. Run: stock-cli.js set-vault --ssh <host> --path <remote_sounds_path> (or --local <path>)"
    );
  }

  const categorySlug = String(options.category || "stems/misc")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  const metadata = options.metadata || null;
  const url = options.url || metadata?.downloadUrl;
  if (!url) {
    throw new Error("A direct 'url' (or search metadata with downloadUrl) is required.");
  }

  // Download into a temporary staging dir first
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-media-vault-"));
  try {
    const dl = await downloadStockMedia({
      url,
      outputDir: tmpDir,
      filename: options.filename || null,
      metadata: metadata
        ? {
            ...metadata,
            vaultGroup: options.group || inferVaultGroup(categorySlug),
            vaultCategory: options.label || categorySlug.split("/").pop(),
            vaultSlug: categorySlug,
          }
        : null,
      saveMetadata: true,
    });

    const fileName = path.basename(dl.outputPath);
    const metaFileName = dl.metaFilePath ? path.basename(dl.metaFilePath) : null;

    if (vault.mode === "ssh" && vault.sshHost && vault.remotePath) {
      const remoteBase = vault.remotePath.replace(/\/+$/, "");
      const remoteDir = `${remoteBase}/${categorySlug}`;
      const remoteFile = `${remoteDir}/${fileName}`;
      const remoteMeta = metaFileName ? `${remoteDir}/${metaFileName}` : null;

      // 1. Ensure remote category dir exists and stream file + .meta.json via tar | ssh
      const mkdirCmd = `mkdir -p ${shellEscapeSingle(remoteDir)} && tar -xf - -C ${shellEscapeSingle(remoteDir)}`;
      const tarProc = spawnSync("tar", ["-C", tmpDir, "-cf", "-", "."], {
        maxBuffer: 100 * 1024 * 1024,
      });
      if (tarProc.status !== 0) {
        throw new Error(`Local tar failed: ${tarProc.stderr?.toString("utf8") || "unknown error"}`);
      }

      const sshPush = spawnSync(
        "ssh",
        ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", vault.sshHost, mkdirCmd],
        {
          input: tarProc.stdout,
          encoding: "utf8",
        }
      );
      if (sshPush.status !== 0) {
        throw new Error(`SSH upload to ${vault.sshHost} failed: ${sshPush.stderr || sshPush.stdout}`);
      }

      // 2. Read remote catalog.json, upsert entry, and write back
      const catalogRemote = `${remoteBase}/catalog.json`;
      const readCat = spawnSync(
        "ssh",
        ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", vault.sshHost, `cat ${shellEscapeSingle(catalogRemote)} 2>/dev/null || true`],
        { encoding: "utf8" }
      );
      let catalog = { updatedAt: "", rootPath: remoteBase, totalSamples: 0, samples: [] };
      if (readCat.status === 0 && readCat.stdout.trim()) {
        try {
          catalog = JSON.parse(readCat.stdout);
        } catch (_) {}
      }
      if (!Array.isArray(catalog.samples)) catalog.samples = [];

      const entry = {
        id: metadata?.id || `audio:${fileName}`,
        group: options.group || inferVaultGroup(categorySlug),
        category: options.label || categorySlug.split("/").pop(),
        slug: categorySlug,
        title: metadata?.title || fileName,
        author: metadata?.author || "Unknown",
        license: metadata?.license || "Creative Commons",
        licenseCode: metadata?.licenseCode || "cc",
        duration: metadata?.duration ?? null,
        upstreamSource: metadata?.upstreamSource || metadata?.provider || "stock-media",
        pageUrl: metadata?.pageUrl || url,
        localFile: remoteFile,
        metaFile: remoteMeta,
        bytes: dl.bytes,
      };

      const existingIdx = catalog.samples.findIndex((s) => s.localFile === remoteFile || (metadata?.id && s.id === metadata.id));
      if (existingIdx >= 0) {
        catalog.samples[existingIdx] = entry;
      } else {
        catalog.samples.push(entry);
      }
      catalog.updatedAt = new Date().toISOString();
      catalog.rootPath = remoteBase;
      catalog.totalSamples = catalog.samples.length;

      const writeCat = spawnSync(
        "ssh",
        ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", vault.sshHost, `cat > ${shellEscapeSingle(catalogRemote)}`],
        {
          input: JSON.stringify(catalog, null, 2) + "\n",
          encoding: "utf8",
        }
      );
      if (writeCat.status !== 0) {
        throw new Error(`Failed updating remote catalog.json: ${writeCat.stderr || writeCat.stdout}`);
      }

      return {
        persisted: true,
        mode: "ssh",
        sshHost: vault.sshHost,
        remoteFile,
        remoteMeta,
        catalogPath: catalogRemote,
        totalCatalogSamples: catalog.totalSamples,
        bytes: dl.bytes,
        entry,
      };
    } else {
      // Local filesystem vault mode
      const localBase = path.resolve(vault.localPath);
      const targetDir = path.join(localBase, categorySlug);
      fs.mkdirSync(targetDir, { recursive: true });
      const destFile = path.join(targetDir, fileName);
      fs.copyFileSync(dl.outputPath, destFile);
      let destMeta = null;
      if (dl.metaFilePath && metaFileName) {
        destMeta = path.join(targetDir, metaFileName);
        fs.copyFileSync(dl.metaFilePath, destMeta);
      }

      const catalogFile = path.join(localBase, "catalog.json");
      let catalog = { updatedAt: "", rootPath: localBase.replace(/\\/g, "/"), totalSamples: 0, samples: [] };
      if (fs.existsSync(catalogFile)) {
        try {
          catalog = JSON.parse(fs.readFileSync(catalogFile, "utf8"));
        } catch (_) {}
      }
      if (!Array.isArray(catalog.samples)) catalog.samples = [];

      const normDest = destFile.replace(/\\/g, "/");
      const entry = {
        id: metadata?.id || `audio:${fileName}`,
        group: options.group || inferVaultGroup(categorySlug),
        category: options.label || categorySlug.split("/").pop(),
        slug: categorySlug,
        title: metadata?.title || fileName,
        author: metadata?.author || "Unknown",
        license: metadata?.license || "Creative Commons",
        licenseCode: metadata?.licenseCode || "cc",
        duration: metadata?.duration ?? null,
        upstreamSource: metadata?.upstreamSource || metadata?.provider || "stock-media",
        pageUrl: metadata?.pageUrl || url,
        localFile: normDest,
        metaFile: destMeta ? destMeta.replace(/\\/g, "/") : null,
        bytes: dl.bytes,
      };

      const existingIdx = catalog.samples.findIndex((s) => s.localFile === normDest || (metadata?.id && s.id === metadata.id));
      if (existingIdx >= 0) catalog.samples[existingIdx] = entry;
      else catalog.samples.push(entry);
      catalog.updatedAt = new Date().toISOString();
      catalog.totalSamples = catalog.samples.length;
      fs.writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + "\n", "utf8");

      return {
        persisted: true,
        mode: "local",
        localFile: normDest,
        metaFile: entry.metaFile,
        catalogPath: catalogFile.replace(/\\/g, "/"),
        totalCatalogSamples: catalog.totalSamples,
        bytes: dl.bytes,
        entry,
      };
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

module.exports = {
  CACHE_FILE,
  VAULT_CONFIG_FILE,
  loadProvidersConfig,
  readCachedKeys,
  writeCachedKeys,
  readVaultConfig,
  writeVaultConfig,
  resolveApiKeys,
  getProvidersStatus,
  pullKeysFrom1Password,
  syncKeysTo1Password,
  searchStockImages,
  searchStockVideos,
  searchStockAudio,
  downloadStockMedia,
  saveAudioToVault,
};
