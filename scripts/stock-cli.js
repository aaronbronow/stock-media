#!/usr/bin/env node

/**
 * Stock Media CLI Helper for Antigravity & Buzz Agents
 * Supports searching and downloading free stock photos, vectors, and videos across:
 * Unsplash, Pexels, Pixabay, Freepik, Openverse, and Wikimedia Commons.
 */

const path = require("path");
const {
  writeCachedKeys,
  readVaultConfig,
  writeVaultConfig,
  getProvidersStatus,
  pullKeysFrom1Password,
  syncKeysTo1Password,
  searchStockImages,
  searchStockVideos,
  searchStockAudio,
  downloadStockMedia,
  saveAudioToVault,
} = require("./stock-core");

function parseArgs(argv) {
  const args = {
    command: null,
    query: null,
    providers: "all",
    orientation: "all",
    color: null,
    imageType: "all",
    size: "all",
    minDuration: undefined,
    maxDuration: undefined,
    license: "commercial",
    category: "all",
    length: "all",
    source: null,
    perPage: 5,
    page: 1,
    url: null,
    outputPath: null,
    outputDir: process.cwd(),
    filename: null,
    unsplashDownloadLocation: null,
    saveMetadata: false,
    provider: null,
    key: null,
    index: 0,
    mediaType: "image",
    sshHost: null,
    remotePath: null,
    localPath: null,
    group: null,
    label: null,
  };

  const positional = [];
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--query" || arg === "-q") {
      args.query = argv[++i];
    } else if (arg === "--providers" || arg === "-p") {
      args.providers = argv[++i];
    } else if (arg === "--provider") {
      args.provider = argv[++i];
    } else if (arg === "--key" || arg === "-k") {
      args.key = argv[++i];
    } else if (arg === "--orientation" || arg === "-o") {
      args.orientation = argv[++i];
    } else if (arg === "--color" || arg === "-c") {
      args.color = argv[++i];
    } else if (arg === "--type" || arg === "--image-type" || arg === "-t") {
      args.imageType = argv[++i];
    } else if (arg === "--media-type" || arg === "-m") {
      args.mediaType = argv[++i];
    } else if (arg === "--size" || arg === "-s") {
      args.size = argv[++i];
    } else if (arg === "--min-duration") {
      args.minDuration = parseFloat(argv[++i]);
    } else if (arg === "--max-duration") {
      args.maxDuration = parseFloat(argv[++i]);
    } else if (arg === "--license" || arg === "-l") {
      args.license = argv[++i];
    } else if (arg === "--category") {
      args.category = argv[++i];
    } else if (arg === "--length") {
      args.length = argv[++i];
    } else if (arg === "--source") {
      args.source = argv[++i];
    } else if (arg === "--per-page" || arg === "--limit" || arg === "-n") {
      args.perPage = parseInt(argv[++i], 10);
    } else if (arg === "--page") {
      args.page = parseInt(argv[++i], 10);
    } else if (arg === "--url" || arg === "-u") {
      args.url = argv[++i];
    } else if (arg === "--out" || arg === "--output") {
      args.outputPath = argv[++i];
    } else if (arg === "--dir" || arg === "--output-dir") {
      args.outputDir = argv[++i];
    } else if (arg === "--filename" || arg === "-f") {
      args.filename = argv[++i];
    } else if (arg === "--unsplash-download-location") {
      args.unsplashDownloadLocation = argv[++i];
    } else if (arg === "--save-meta" || arg === "--save-metadata") {
      args.saveMetadata = true;
    } else if (arg === "--index" || arg === "-i") {
      args.index = parseInt(argv[++i], 10);
    } else if (arg === "--ssh") {
      args.sshHost = argv[++i];
    } else if (arg === "--path" || arg === "--remote-path") {
      args.remotePath = argv[++i];
    } else if (arg === "--local" || arg === "--local-path") {
      args.localPath = argv[++i];
    } else if (arg === "--group") {
      args.group = argv[++i];
    } else if (arg === "--label") {
      args.label = argv[++i];
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    }
  }

  if (positional.length > 0) {
    args.command = positional[0];
    if (!args.query && positional.length > 1) {
      args.query = positional.slice(1).join(" ");
    }
  }

  return args;
}

async function main() {
  const args = parseArgs(process.argv);

  try {
    switch (args.command) {
      case "status": {
        const res = getProvidersStatus();
        res.audio_vault = readVaultConfig();
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case "set-vault": {
        if (!args.localPath && (!args.sshHost || !args.remotePath)) {
          throw new Error(
            "Usage: stock-cli.js set-vault --ssh <host> --path <remote_sounds_path>  OR  --local <local_sounds_path>"
          );
        }
        const saved = writeVaultConfig({
          sshHost: args.sshHost,
          remotePath: args.remotePath,
          localPath: args.localPath,
        });
        console.log(JSON.stringify({ action: "vault_configured", vault: saved }, null, 2));
        break;
      }

      case "vault-status": {
        console.log(JSON.stringify({ vault: readVaultConfig() }, null, 2));
        break;
      }

      case "save-audio": {
        let picked = null;
        if (!args.url && args.query) {
          const searchRes = await searchStockAudio({
            query: args.query,
            providers: args.providers,
            license: args.license,
            category: "all",
            length: args.length,
            minDuration: args.minDuration,
            maxDuration: args.maxDuration,
            perPage: Math.max(args.index + 1, 5),
          });
          if (!searchRes.results || searchRes.results.length === 0) {
            throw new Error(`No audio results found for query '${args.query}'.`);
          }
          picked = searchRes.results[Math.min(args.index, searchRes.results.length - 1)];
        }
        const saved = await saveAudioToVault({
          url: args.url || picked?.downloadUrl,
          category: args.category && args.category !== "all" ? args.category : "stems/misc",
          group: args.group,
          label: args.label,
          filename: args.filename,
          metadata: picked,
        });
        console.log(JSON.stringify(saved, null, 2));
        break;
      }

      case "set-key": {
        if (!args.provider || !args.key) {
          throw new Error("Usage: stock-cli.js set-key --provider <unsplash|pexels|pixabay|freepik> --key <API_KEY>");
        }
        const prov = args.provider.toLowerCase().trim();
        writeCachedKeys({ [prov]: args.key.trim() });
        const status = getProvidersStatus();
        console.log(
          JSON.stringify(
            {
              action: "key_cached",
              provider: prov,
              cache_file: status.cache_file,
              provider_status: status.providers[prov] || null,
            },
            null,
            2
          )
        );
        break;
      }

      case "pull-from-op": {
        const res = pullKeysFrom1Password();
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case "sync-to-op": {
        const res = syncKeysTo1Password();
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case "search-images":
      case "images": {
        const res = await searchStockImages({
          query: args.query,
          providers: args.providers,
          orientation: args.orientation,
          color: args.color,
          imageType: args.imageType,
          perPage: args.perPage,
          page: args.page,
        });
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case "search-videos":
      case "videos": {
        const res = await searchStockVideos({
          query: args.query,
          providers: args.providers,
          orientation: args.orientation,
          size: args.size,
          minDuration: args.minDuration,
          maxDuration: args.maxDuration,
          perPage: args.perPage,
          page: args.page,
        });
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case "search-audio":
      case "audio": {
        const res = await searchStockAudio({
          query: args.query,
          providers: args.providers,
          license: args.license,
          category: args.category,
          length: args.length,
          source: args.source,
          minDuration: args.minDuration,
          maxDuration: args.maxDuration,
          perPage: args.perPage,
          page: args.page,
        });
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case "download": {
        if (!args.url && args.query) {
          // Search and download the Nth match directly in one command
          const searchRes =
            args.mediaType === "video"
              ? await searchStockVideos({
                  query: args.query,
                  providers: args.providers,
                  orientation: args.orientation,
                  size: args.size,
                  minDuration: args.minDuration,
                  maxDuration: args.maxDuration,
                  perPage: Math.max(args.index + 1, 5),
                })
              : args.mediaType === "audio"
              ? await searchStockAudio({
                  query: args.query,
                  providers: args.providers,
                  license: args.license,
                  category: args.category,
                  length: args.length,
                  minDuration: args.minDuration,
                  maxDuration: args.maxDuration,
                  perPage: Math.max(args.index + 1, 5),
                })
              : await searchStockImages({
                  query: args.query,
                  providers: args.providers,
                  orientation: args.orientation,
                  color: args.color,
                  imageType: args.imageType,
                  perPage: Math.max(args.index + 1, 5),
                });

          if (!searchRes.results || searchRes.results.length === 0) {
            throw new Error(`No ${args.mediaType} results found for query '${args.query}'.`);
          }
          const picked = searchRes.results[Math.min(args.index, searchRes.results.length - 1)];
          const dl = await downloadStockMedia({
            url: picked.downloadUrl,
            outputPath: args.outputPath,
            outputDir: args.outputDir,
            filename: args.filename,
            unsplashDownloadLocation: picked.unsplashDownloadLocation,
            metadata: picked,
            saveMetadata: args.saveMetadata,
          });
          console.log(JSON.stringify(dl, null, 2));
        } else {
          const dl = await downloadStockMedia({
            url: args.url,
            outputPath: args.outputPath,
            outputDir: args.outputDir,
            filename: args.filename,
            unsplashDownloadLocation: args.unsplashDownloadLocation,
            saveMetadata: args.saveMetadata,
          });
          console.log(JSON.stringify(dl, null, 2));
        }
        break;
      }

      default: {
        console.error(
          JSON.stringify(
            {
              error: "invalid_command",
              message:
                "Valid commands: status, set-key, set-vault, vault-status, pull-from-op, sync-to-op, search-images, search-videos, search-audio, save-audio, download",
            },
            null,
            2
          )
        );
        process.exit(1);
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify(
        {
          error: "stock_cli_error",
          message: err.message || String(err),
        },
        null,
        2
      )
    );
    process.exit(1);
  }
}

main();
