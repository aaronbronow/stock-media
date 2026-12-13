#!/usr/bin/env node

/**
 * Stock Media Unified MCP Server (Stdio JSON-RPC 2.0)
 * Exposes standardized tools:
 *   - search_stock_images
 *   - search_stock_videos
 *   - download_stock_media
 *   - get_stock_providers_status
 *   - configure_stock_api_key
 */

const {
  writeCachedKeys,
  readVaultConfig,
  writeVaultConfig,
  getProvidersStatus,
  searchStockImages,
  searchStockVideos,
  searchStockAudio,
  downloadStockMedia,
  saveAudioToVault,
} = require("./stock-core");

const SERVER_INFO = {
  name: "stock-media",
  version: "1.0.0",
};

const TOOLS = [
  {
    name: "search_stock_images",
    description:
      "Search free stock photos, illustrations, and vector graphics across Unsplash, Pexels, Pixabay, Freepik, Openverse, and Wikimedia Commons simultaneously. Returns direct download URLs, preview URLs, dimensions, license, and attribution metadata.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search keywords (e.g. 'pacific northwest coastal fog', 'minimalist server room').",
        },
        providers: {
          type: "string",
          description:
            "Comma-separated list of providers to query ('unsplash,pexels,pixabay,freepik,openverse,wikimedia') or 'all' (default).",
          default: "all",
        },
        orientation: {
          type: "string",
          enum: ["all", "landscape", "portrait", "square"],
          description: "Filter by aspect orientation.",
          default: "all",
        },
        imageType: {
          type: "string",
          enum: ["all", "photo", "illustration", "vector"],
          description: "Filter by image type (Pixabay, Freepik, Openverse, Wikimedia).",
          default: "all",
        },
        color: {
          type: "string",
          description: "Optional color filter (e.g. 'blue', 'black', 'teal', 'monochrome').",
        },
        perPage: {
          type: "number",
          description: "Number of results to fetch per provider (1-30, default 5).",
          default: 5,
        },
        page: {
          type: "number",
          description: "Page number for pagination (default 1).",
          default: 1,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "search_stock_audio",
    description:
      "Search Creative Commons (CC0 / Public Domain / CC-BY) audio samples, field recordings, sound effects, synth stabs, arps, and stems across Openverse Audio (Freesound, Wikimedia Audio, Jamendo, ccMixter), Wikimedia Commons Audio, and Freesound API v2. Returns direct MP3/OGG stream & download URLs, duration in seconds, license, and attribution metadata.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Audio search keywords or pipe-separated multi-queries (e.g. 'wind in trees|forest wind', 'synth stab', 'industrial kick').",
        },
        providers: {
          type: "string",
          description: "Comma-separated list of audio providers ('openverse,wikimedia,freesound') or 'all' (default).",
          default: "all",
        },
        license: {
          type: "string",
          enum: ["commercial", "cc0", "all"],
          description: "'commercial' = CC0/PDM/CC-BY/CC-BY-SA (safe for social videos), 'cc0' = Public Domain / CC0 only (no attribution needed), 'all' = any.",
          default: "commercial",
        },
        category: {
          type: "string",
          enum: ["all", "sound_effect", "music"],
          description: "Openverse audio category filter.",
          default: "all",
        },
        length: {
          type: "string",
          enum: ["all", "shortest", "short", "medium", "long"],
          description: "Openverse duration bucket ('shortest' <30s, 'short' 30s-2m, 'medium' 2m-10m).",
          default: "all",
        },
        minDuration: {
          type: "number",
          description: "Minimum duration in seconds.",
        },
        maxDuration: {
          type: "number",
          description: "Maximum duration in seconds (use e.g. 30-60 to filter out full tracks and keep samples/stems).",
        },
        perPage: {
          type: "number",
          description: "Number of audio results per provider (1-20, default 8).",
          default: 8,
        },
        page: {
          type: "number",
          description: "Page number for pagination (default 1).",
          default: 1,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "search_stock_videos",
    description:
      "Search free HD/4K and vertical loop stock videos across Pexels Videos, Pixabay Videos, and Wikimedia Commons simultaneously. Returns direct MP4/WebM stream & download URLs, poster thumbnails, duration, FPS, and attribution metadata.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Video search keywords (e.g. 'ocean waves aerial', 'typing code dark mode').",
        },
        providers: {
          type: "string",
          description: "Comma-separated list of video providers ('pexels,pixabay,wikimedia') or 'all' (default).",
          default: "all",
        },
        orientation: {
          type: "string",
          enum: ["all", "landscape", "portrait", "square"],
          description: "Filter by video orientation ('portrait' for 9:16 vertical loops/Shorts, 'landscape' for 16:9).",
          default: "all",
        },
        size: {
          type: "string",
          enum: ["all", "large", "medium", "small"],
          description: "Preferred resolution ('large' = 4K UHD, 'medium' = Full HD 1080p, 'small' = 720p).",
          default: "all",
        },
        minDuration: {
          type: "number",
          description: "Minimum video duration in seconds.",
        },
        maxDuration: {
          type: "number",
          description: "Maximum video duration in seconds.",
        },
        perPage: {
          type: "number",
          description: "Number of video results per provider (1-30, default 5).",
          default: 5,
        },
        page: {
          type: "number",
          description: "Page number for pagination (default 1).",
          default: 1,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "search_stock_audio",
    description:
      "Search Creative Commons (CC0 / Public Domain / CC-BY) audio samples, field recordings, sound effects, synth stabs, arps, and stems across Openverse Audio (Freesound, Wikimedia Audio, Jamendo, ccMixter), Wikimedia Commons Audio, and Freesound API v2. Returns direct MP3/OGG stream & download URLs, duration in seconds, license, and attribution metadata.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Audio search keywords or pipe-separated multi-queries (e.g. 'wind in trees|forest wind', 'synth stab', 'industrial kick').",
        },
        providers: {
          type: "string",
          description: "Comma-separated list of audio providers ('openverse,wikimedia,freesound') or 'all' (default).",
          default: "all",
        },
        license: {
          type: "string",
          enum: ["commercial", "cc0", "all"],
          description: "'commercial' = CC0/PDM/CC-BY/CC-BY-SA (safe for social videos), 'cc0' = Public Domain / CC0 only (no attribution needed), 'all' = any.",
          default: "commercial",
        },
        category: {
          type: "string",
          enum: ["all", "sound_effect", "music"],
          description: "Openverse audio category filter.",
          default: "all",
        },
        length: {
          type: "string",
          enum: ["all", "shortest", "short", "medium", "long"],
          description: "Openverse duration bucket ('shortest' <30s, 'short' 30s-2m, 'medium' 2m-10m).",
          default: "all",
        },
        minDuration: {
          type: "number",
          description: "Minimum duration in seconds.",
        },
        maxDuration: {
          type: "number",
          description: "Maximum duration in seconds (use e.g. 30-60 to filter out full tracks and keep samples/stems).",
        },
        perPage: {
          type: "number",
          description: "Number of audio results per provider (1-20, default 8).",
          default: 8,
        },
        page: {
          type: "number",
          description: "Page number for pagination (default 1).",
          default: 1,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "download_stock_media",
    description:
      "Download a stock photo, vector, or video clip directly to disk by URL (or by search query + mediaType). Automatically handles redirects, infers file extensions, triggers Unsplash download tracking when unsplashDownloadLocation is provided, and optionally writes a .meta.json attribution sidecar.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Direct download URL from search_stock_images or search_stock_videos.",
        },
        outputPath: {
          type: "string",
          description: "Full destination file path (e.g. './public/hero.jpg').",
        },
        outputDir: {
          type: "string",
          description: "Destination directory when outputPath is not specified.",
        },
        filename: {
          type: "string",
          description: "Optional filename inside outputDir.",
        },
        unsplashDownloadLocation: {
          type: "string",
          description: "Optional Unsplash download_location endpoint URL for API compliance.",
        },
        saveMetadata: {
          type: "boolean",
          description: "If true, writes a <file>.meta.json sidecar with attribution and license details.",
          default: false,
        },
        metadata: {
          type: "object",
          description: "Optional result object from search to embed into the .meta.json sidecar.",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "get_stock_providers_status",
    description:
      "Check which stock photo and video providers (Unsplash, Pexels, Pixabay, Freepik, Openverse, Wikimedia) have API keys configured in the environment or local cache (~/.gemini/cache/stock-media-keys.json).",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "configure_stock_api_key",
    description:
      "Save an API key for Unsplash, Pexels, Pixabay, or Freepik into the local 0600 cache (~/.gemini/cache/stock-media-keys.json) so all subsequent searches include that provider immediately.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["unsplash", "pexels", "pixabay", "freepik", "freesound"],
          description: "Provider identifier.",
        },
        apiKey: {
          type: "string",
          description: "The API key / access key for the provider.",
        },
      },
      required: ["provider", "apiKey"],
    },
  },
  {
    name: "save_audio_to_vault",
    description:
      "Persist an approved Creative Commons audio sample (plus its .meta.json attribution sidecar and catalog.json entry) directly into the user's configured Audio Vault (local path or remote SSH NAS like nas:/volume1/media/sounds).",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Direct audio download URL from search_stock_audio.",
        },
        category: {
          type: "string",
          description:
            "Target subfolder inside the audio vault (e.g. 'field-recordings/wind-trees', 'stems/synth-stabs', 'stems/ambient-piano', 'stems/scifi-tomorrowland', 'stems/industrial-beats', 'sfx').",
        },
        group: {
          type: "string",
          description: "Optional display group for catalog.json (inferred from category if omitted).",
        },
        label: {
          type: "string",
          description: "Optional human-readable category label for catalog.json.",
        },
        filename: {
          type: "string",
          description: "Optional override filename.",
        },
        metadata: {
          type: "object",
          description: "Result object from search_stock_audio to embed in .meta.json and catalog.json.",
        },
      },
      required: ["url", "category"],
    },
  },
  {
    name: "configure_audio_vault",
    description:
      "Configure the default destination for save_audio_to_vault in ~/.gemini/cache/stock-media-vault.json (either an SSH host + remote path, or a local directory path).",
    inputSchema: {
      type: "object",
      properties: {
        sshHost: {
          type: "string",
          description: "SSH host alias from ~/.ssh/config (e.g. 'nas').",
        },
        remotePath: {
          type: "string",
          description: "Absolute remote path to the sounds vault on sshHost.",
        },
        localPath: {
          type: "string",
          description: "Local filesystem path to the sounds vault (alternative to sshHost + remotePath).",
        },
      },
    },
  },
];

function sendMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function sendResult(id, result) {
  sendMessage({
    jsonrpc: "2.0",
    id,
    result,
  });
}

function sendError(id, code, message, data) {
  sendMessage({
    jsonrpc: "2.0",
    id,
    error: { code, message, data },
  });
}

async function handleRequest(msg) {
  if (!msg || typeof msg !== "object") return;
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  try {
    switch (method) {
      case "initialize": {
        sendResult(id, {
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: {
            tools: {},
          },
          serverInfo: SERVER_INFO,
        });
        break;
      }

      case "ping": {
        sendResult(id, {});
        break;
      }

      case "tools/list": {
        sendResult(id, { tools: TOOLS });
        break;
      }

      case "tools/call": {
        const toolName = params?.name;
        const args = params?.arguments || {};

        let output;
        if (toolName === "search_stock_images") {
          output = await searchStockImages(args);
        } else if (toolName === "search_stock_videos") {
          output = await searchStockVideos(args);
        } else if (toolName === "search_stock_audio") {
          output = await searchStockAudio(args);
        } else if (toolName === "download_stock_media") {
          output = await downloadStockMedia(args);
        } else if (toolName === "get_stock_providers_status") {
          output = getProvidersStatus();
          output.audio_vault = readVaultConfig();
        } else if (toolName === "save_audio_to_vault") {
          output = await saveAudioToVault(args);
        } else if (toolName === "configure_audio_vault") {
          output = {
            action: "vault_configured",
            vault: writeVaultConfig(args),
          };
        } else if (toolName === "configure_stock_api_key") {
          const prov = String(args.provider || "").toLowerCase().trim();
          writeCachedKeys({ [prov]: String(args.apiKey || "").trim() });
          output = {
            action: "key_cached",
            provider: prov,
            status: getProvidersStatus(),
          };
        } else {
          return sendError(id, -32601, `Unknown tool: ${toolName}`);
        }

        sendResult(id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(output, null, 2),
            },
          ],
        });
        break;
      }

      default: {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    }
  } catch (err) {
    sendResult(id, {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              error: err.message || String(err),
            },
            null,
            2
          ),
        },
      ],
    });
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  while (true) {
    const newlineIdx = buffer.indexOf("\n");
    if (newlineIdx === -1) break;
    const line = buffer.slice(0, newlineIdx).trim();
    buffer = buffer.slice(newlineIdx + 1);
    if (!line || line.startsWith("Content-Length:")) continue;
    try {
      const parsed = JSON.parse(line);
      handleRequest(parsed);
    } catch (_) {
      // ignore partial/header lines
    }
  }
});
