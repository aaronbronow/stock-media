---
name: stock-media
description: >-
  Unified stock photo, vector, illustration, video, and Creative Commons audio search and download skill + MCP server.
  Queries Unsplash, Pexels (photos & HD/4K/vertical videos), Pixabay (photos, vectors & videos),
  Freepik, Openverse (800M+ CC0/CC-BY images + Freesound/Wikimedia/Jamendo audio), Wikimedia Commons (photos, SVGs, videos & field recordings), and Freesound API v2 simultaneously.
  Activate whenever searching for, previewing, or downloading free stock photos, B-roll video clips,
  vertical loop videos, vector illustrations, or Creative Commons audio samples/field recordings/stems.
version: 1
---

# Stock Media Skill & MCP Server (`stock-media`)

## Overview & Unified Multi-Provider Architecture

The `stock-media` skill provides both a **Model Context Protocol (MCP) server** (`stock-mcp-server.js`) and a **zero-dependency Node.js CLI** (`stock-cli.js`) that act as a unified bridge across the major free stock photo, vector, and video APIs:

| Provider | Media Types | Key Required? | Env Variable / Cache Key | Strengths |
| :--- | :--- | :--- | :--- | :--- |
| **Unsplash** | Photos | Yes | `UNSPLASH_ACCESS_KEY` (`unsplash`) | High-quality, artistic, editorial, and modern photography |
| **Pexels** | Photos & Videos | Yes | `PEXELS_API_KEY` (`pexels`) | Free stock photos and HD/4K horizontal & 9:16 vertical loop videos |
| **Pixabay** | Photos, Vectors, Illustrations & Videos | Yes | `PIXABAY_API_KEY` (`pixabay`) | Massive library of photos, SVG/AI vector graphics, illustrations, and video clips |
| **Freepik** | Photos, Vectors & PSDs | Yes | `FREEPIK_API_KEY` (`freepik`) | Vectors, illustrations, photos, and design templates |
| **Openverse** | Photos, Illustrations & **Audio** | **No (Keyless)** | Built-in | 800M+ CC0/PD/CC-BY images + Freesound/Wikimedia/Jamendo/ccMixter audio samples |
| **Wikimedia Commons** | Photos, SVG Vectors, Videos & **Audio** | **No (Keyless)** | Built-in | Free-use photographs, SVG vectors, WebM/OGV videos, and OGG/WAV field recordings |
| **Freesound** | **Audio Samples, Foley & Stems** | Optional (`FREESOUND_API_KEY`) | `FREESOUND_API_KEY` (`freesound`) | Direct Freesound API v2 (Openverse already indexes Freesound keyless) |

### 4-Tier Authentication & Zero Biometric Prompt Design
1. **Environment Variable / `.env` Bypass (0 prompts)**: Checks `UNSPLASH_ACCESS_KEY`, `PEXELS_API_KEY`, `PIXABAY_API_KEY`, and `FREEPIK_API_KEY` in `process.env` and the workspace `.env` file.
2. **Local Machine Cache (0 prompts)**: Reads `0600` restricted keys from [`~/.gemini/cache/stock-media-keys.json`](file:///~/.gemini/cache/stock-media-keys.json). Searches and MCP tool calls execute in parallel with **zero** 1Password or Windows Hello prompts.
3. **1Password Sync (`pull-from-op` / `sync-to-op`)**: Uses a single `op item get "stock media api keys" --vault dev --format json` call when pulling or syncing keys across machines (`stdio: 'inherit'` for interactive writes).
4. **Keyless Always-On Providers**: **Openverse** and **Wikimedia Commons** work out-of-the-box with zero configuration, and run alongside keyed providers so searches always return usable assets.

---

## 1. MCP Server Tools (`stock-media`)

Registered in [`~/.gemini/config/mcp_config.json`](file:///~/.gemini/config/mcp_config.json) under `stock-media` (`node ~/.gemini/config/skills/stock-media/scripts/stock-mcp-server.js`).

Exposes standardized MCP tools:
- `search_stock_images`: Parallel search across Unsplash, Pexels, Pixabay, Freepik, Openverse, and Wikimedia Commons with `orientation` (`landscape`, `portrait`, `square`), `imageType` (`photo`, `illustration`, `vector`), and `color` filters.
- `search_stock_videos`: Parallel search across Pexels Videos, Pixabay Videos, and Wikimedia Videos with `orientation` (`landscape`, `portrait`, `square`), `size` (`large` 4K, `medium` 1080p, `small` 720p), `minDuration`, and `maxDuration` filters.
- `search_stock_audio`: Parallel search for Creative Commons (`commercial` = CC0/PDM/CC-BY, or `cc0` only) audio samples, field recordings, foley, synth stabs, arps, and stems across Openverse Audio (Freesound + Wikimedia Audio + Jamendo + ccMixter), Wikimedia Commons Audio, and Freesound API v2 with `minDuration`, `maxDuration`, `category`, and `length` filters.
- `download_stock_media`: Streams any photo, vector, video, or audio clip directly to disk, automatically triggers Unsplash's `/photos/:id/download` tracking endpoint when `unsplashDownloadLocation` is provided, and optionally writes a `.meta.json` attribution sidecar.
- `save_audio_to_vault`: Persists an approved audio pick (+ `.meta.json` sidecar + `catalog.json` upsert) directly into the user's configured Audio Vault (local directory or remote SSH NAS stored in `~/.gemini/cache/stock-media-vault.json`).
- `configure_audio_vault`: Configures the default local or SSH NAS target for `save_audio_to_vault`.
- `get_stock_providers_status`: Inspects which providers are active in Env or `~/.gemini/cache/stock-media-keys.json`.
- `configure_stock_api_key`: Saves an API key for `unsplash`, `pexels`, `pixabay`, or `freepik` directly to `~/.gemini/cache/stock-media-keys.json`.

---

## 2. Direct CLI Usage (`stock-cli.js`)

Run directly in PowerShell or bash via [`~/.gemini/config/skills/stock-media/scripts/stock-cli.js`](file:///~/.gemini/config/skills/stock-media/scripts/stock-cli.js):

### A. Check Provider & API Key Status
```powershell
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" status
```

### B. Configure API Keys & 1Password Sync
```powershell
# Cache API keys locally (0600 ~/.gemini/cache/stock-media-keys.json)
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" set-key --provider unsplash --key "<ACCESS_KEY>"
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" set-key --provider pexels --key "<API_KEY>"
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" set-key --provider pixabay --key "<API_KEY>"
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" set-key --provider freepik --key "<API_KEY>"

# Pull keys from 1Password (`op://dev/stock media api keys`) into local cache
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" pull-from-op

# Interactive foreground command to persist cached keys to 1Password `dev` vault
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" sync-to-op
```

### C. Search Stock Photos, Illustrations & Vectors
```powershell
# Query all configured providers simultaneously
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" search-images `
  --query "pacific northwest misty coastline" `
  --orientation landscape `
  --per-page 5

# Search specific providers or vector graphics
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" search-images `
  --query "isometric cloud server" `
  --type vector `
  --providers "pixabay,freepik,wikimedia"
```

### D. Search Stock Videos (Horizontal B-Roll & Vertical Loops)
```powershell
# Search 16:9 HD/4K B-roll videos
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" search-videos `
  --query "ocean waves aerial" `
  --orientation landscape `
  --size medium `
  --max-duration 30

# Search 9:16 vertical loop videos for Shorts / Reels
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" search-videos `
  --query "coffee pour slow motion" `
  --orientation portrait `
  --max-duration 15
```

### D2. Search Creative Commons Audio Samples, Field Recordings & Stems
```powershell
# Search commercial-safe (CC0/PDM/CC-BY) short samples & field recordings (keyless!)
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" search-audio `
  --query "old generator engine|diesel generator" `
  --license commercial `
  --max-duration 45 `
  --per-page 8

# Strict CC0 / Public Domain only (zero attribution required)
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" search-audio `
  --query "synth stab|arp sci fi" `
  --license cc0 `
  --max-duration 20

# Configure default audio vault persistence target (SSH NAS or local path)
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" set-vault `
  --ssh nas `
  --path "/volume1/media/sounds"

# Persist an approved pick directly to the vault + auto-update catalog.json
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" save-audio `
  --url "<downloadUrl>" `
  --category "stems/scifi-tomorrowland"
```

### E. Download Photos, Videos, or Audio (with Optional Attribution Sidecar)
```powershell
# Download by direct URL from search results
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" download `
  --url "<downloadUrl>" `
  --out "./public/images/hero-coast.jpg" `
  --save-meta

# One-step search & download (fetches top match directly to target path)
node "~/.gemini/config/skills/stock-media/scripts/stock-cli.js" download `
  --query " turquoise lagoon aerial" `
  --media-type image `
  --orientation landscape `
  --out "./public/images/lagoon.jpg" `
  --save-meta
```

---

## 3. Iterative Multi-Round Curation Workflow (Best Practice for Hero & Campaign Assets)

Stock APIs index **text metadata** (titles and tags), not visual composition. Raw keyword searches inevitably mix in black-and-white archival scans, cluttered marinas, overcast skies, or awkward crops. When exploring options across multiple iterations to find a final hero image or video, always execute this **5-Stage Curation Funnel**:

```mermaid
flowchart LR
  S1["1. Seed & Visual Rubric"] --> S2["2. Multi-Axis & Multilingual Expansion"]
  S2 --> S3["3. Over-Fetch & Multimodal Pre-Screen"]
  S3 --> S4["4. Pinned Shortlist + 12-Option Gallery"]
  S4 --> S5["5. Live UI Hero Mockup & Full-Res Pull"]
  S4 -- "User picks favorites / refines" --> S2
```

### Stage 1: Seed Batch & Explicit Visual Rubric
- Start with a 12-option compressed preview gallery (`thumbUrl` at `320px`, ~12–30 KB per image).
- When the user identifies 1–2 promising anchors (e.g., *"I like #4 and #6"*), immediately inspect those thumbnails via `read_file` and extract:
  - **Positive Visual Anchors**: Subject action (e.g., *inflated billowing spinnaker*), color palette (*high-saturation warm/striped sailcloth against deep azure water*), lighting (*sunny high contrast*), framing (*single vessel, medium-close*).
  - **Negative Exclusion Rules**: What to reject (*no B&W/vintage scans, no docked/stationary harbor clutter, no overcast grey water, no distant tiny horizon dots*).
  - **Container Geometry**: Target aspect ratio and negative-space zones required for headline/CTA overlays.

### Stage 2: Multi-Axis & Multilingual Query Expansion + Stateful Deduplication
- Never repeat a single literal keyword. Fan out using pipe-separated multi-queries (`--query "q1|q2|q3|q4"`):
  - **Technical/Domain Synonyms**: e.g., `"spinnaker|gennaker|parasailor|downwind sailing|regatta spinnaker"`
  - **Multilingual Queries (Critical for Wikimedia/Pixabay)**: Many of the highest-quality European photography uploads are titled in German, French, Italian, or Spanish (e.g., `"Segelboot Spinnaker|Segelboot Gennaker|voilier spinnaker|régate spinnaker|barca a vela spinnaker"`).
- **Stateful Deduplication (`curation-session.json`)**: Track `seenIds`, `rejectedIds`, and `pinnedShortlist` in `<appDataDir>/brain/<conversation-id>/scratch/curation-session.json` and pass `excludeIds` to `searchStockImages` so no candidate is ever shown twice across rounds.

### Stage 3: Over-Fetch & Agent Multimodal Pre-Screening (Zero-Noise Guarantee)
- **Never dump raw API search results directly into the user's gallery.**
- Over-fetch **30–48 compressed `320px` thumbnails** (`thumbUrl`) into `<brain_dir>/scratch/round-N-pool/`.
- Have the agent **visually inspect the candidate thumbnails via `read_file`** (either individually in batches or assembled into a numbered contact sheet image) and discard any image that violates the Stage 1 visual rubric (e.g., B&W photos, illustrations/stamps, grey water, crowded docks).
- Select only the **top 12 visually verified matches** for the user's gallery.

### Stage 4: Interactive Gallery with Pinned Shortlist Comparison
- Render the 12 visually verified options in a compact `<agent-embed>` HTML gallery (`<500px` height) with:
  - **Tab 1 — New Round Candidates (12 options)**: `320px` compressed Base64 previews (`~15–30 KB` each) with dimensions, license, and click-to-enlarge detail modal.
  - **Tab 2 — Pinned Shortlist**: Carries forward the user's favorite picks from previous rounds (e.g., `#4`, `#6`) so the user can compare new contenders directly against the current leaders without scrolling up the chat.

### Stage 5: Live Target-UI Hero Preview & Full-Resolution Download
- Once narrowed to 2–4 finalists, render an interactive **Hero Switcher Preview** using the project's actual design tokens (e.g., headline typography, gradient scrim, CTA buttons) so the user can toggle between finalists in context before pulling the multi-megabyte full-resolution file (`downloadUrl`) and `.meta.json` attribution sidecar.

---

## 4. Generalized Hero Background Selection Rubric (The "Masthead Rule")

When selecting or pre-screening stock photos and videos specifically for **website hero backgrounds, title slides, or full-bleed banners**, standard "pretty subject" snapshots fail because they fight the UI overlay. Always evaluate and score candidates against these **5 Hero Composition Principles**:

1. **Horizon-Free / Immersive Camera Angles Over Eye-Level Snapshots**:
   - *Rule*: Prefer **top-down (bird's-eye / masthead / drone nadir)**, **extreme low-angle**, or **tight architectural crops** that eliminate cluttered horizontal shorelines, buildings, trees, and mid-frame horizon lines.
   - *Why*: A horizon line cuts a hero banner in half and introduces background distractions. Shooting down into a continuous surface (deep ocean water, forest canopy, architectural grid, textured stone) turns the environment into an uninterrupted, full-bleed design canvas.

2. **Asymmetrical Rule-of-Thirds Split (Dedicated Typography & CTA Zone)**:
   - *Rule*: Reject centered vertical subjects that bisect the middle of the 16:9 frame. Select compositions where the high-energy focal geometry occupies **one side or corner (left third or right third)** while the opposite side provides a low-frequency "quiet zone."
   - *Why*: Hero sections require unobstructed real estate for headlines, subcopy, and primary CTAs without covering the subject's focal point.

3. **Natural Low-Luminance Backdrop + High-Saturation Focal Accent**:
   - *Rule*: Favor images where the background field is naturally dark and rich (`10–25%` luminance—e.g., deep navy ocean, shadowed slate, twilight sky) paired with a vibrant, high-saturation focal element.
   - *Why*: High-key daytime skies and bright mid-tone water wash out light hero text and require heavy, muddy CSS dark overlays. A naturally dark backdrop provides native WCAG text contrast while the saturated subject supplies chromatic energy.

4. **Bold Graphic Geometry Contrasted with Organic Micro-Texture**:
   - *Rule*: Look for a clean interplay between **smooth, sweeping geometric shapes** (e.g., curved sailcloth arcs, architectural lines, light beams) and **tactile natural micro-texture** (rippled dark water, wake foam, grain, fog).
   - *Why*: Pure micro-texture looks flat and noisy; pure clutter looks chaotic. Bold geometric arcs act as visual leading lines that guide the eye toward the hero CTA, and they survive responsive cropping from desktop `16:9` down to mobile `9:16`.

5. **First-Person Visceral Immersion ("In the Action" vs. "Spectator on Shore")**:
   - *Rule*: Choose perspectives that place the viewer *inside* the experience (e.g., looking down from the masthead over the bow wake, or over the helm) rather than watching from a distant pier or chase boat.
   - *Why*: First-person kinetic tension (wind in the sheets, bow spray, motion blur) creates immediate emotional pull in the first 500ms of page load.

---

## 5. Visual QA & In-Chat Preview Rules

When presenting downloaded stock photos or videos to the user in chat:
- **In-Chat Image Previews**: Copy the downloaded image to `<appDataDir>/brain/<conversation-id>/` and call `read_file` (`view_file`) so the user can inspect the photo inline in chat without opening the side panel.
- **In-Chat Video Previews**: Transcode a lightweight preview clip (e.g., 360p/540p, `-preset fast`) with `ffmpeg`, encode it as a self-contained Base64 Data URI (`<video controls src="data:video/mp4;base64,...">`) inside an `<agent-embed>` widget, and always include a clickable `[video.mp4](file:///absolute/path/to/video.mp4)` link for full-resolution playback.
- **In-Chat Audio Crate & Audition Previews**: Download candidate clips, transcode short 8–15s audition previews (`64kbps` mono/stereo MP3 via `ffmpeg`), embed them as self-contained Base64 Data URIs (`data:audio/mpeg;base64,...`) inside an interactive `<agent-embed>` HTML Audio Crate (with category tabs, license badges, duration, play/pause + progress scrub), and link full downloaded files via `file://`.
