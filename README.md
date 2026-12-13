# stock-media

Zero-dependency unified **Agent Skill**, **MCP Server**, and **CLI** for searching, previewing, and downloading free stock **photos**, **vectors**, **HD/4K & vertical videos**, and **Creative Commons audio samples / field recordings / stems**.

Works **out-of-the-box with zero API keys** via **Openverse** (800M+ CC0/CC-BY images + Freesound/Wikimedia/Jamendo/ccMixter audio) and **Wikimedia Commons**, and optionally scales up with API keys for **Unsplash**, **Pexels**, **Pixabay**, **Freepik**, and **Freesound API v2**.

## Providers

| Provider | Media Types | Key Required? | License |
| :--- | :--- | :--- | :--- |
| **Openverse** | Photos, Illustrations, **Audio** (Freesound, Wikimedia Audio, Jamendo, ccMixter) | **No (Keyless)** | CC0 / Public Domain / CC-BY |
| **Wikimedia Commons** | Photos, SVG Vectors, Videos, **Audio** | **No (Keyless)** | CC0 / Public Domain / CC-BY-SA |
| **Freesound** | **Audio** (field recordings, foley, synth stabs, stems) | Optional (`FREESOUND_API_KEY`) | CC0 / CC-BY |
| **Unsplash** | Photos | Optional (`UNSPLASH_ACCESS_KEY`) | Unsplash License |
| **Pexels** | Photos & HD/4K/Vertical Videos | Optional (`PEXELS_API_KEY`) | Pexels License |
| **Pixabay** | Photos, Vectors, Illustrations, Videos | Optional (`PIXABAY_API_KEY`) | Pixabay Content License |
| **Freepik** | Photos, Vectors, PSDs | Optional (`FREEPIK_API_KEY`) | Freepik License |

## Quick Start (CLI)

Requires Node.js 18+ (zero `npm install` dependencies).

```bash
# Check configured & keyless providers
node scripts/stock-cli.js status

# Search Creative Commons audio samples / field recordings / stems (keyless!)
node scripts/stock-cli.js search-audio \
  --query "wind in trees|forest wind" \
  --license commercial \
  --max-duration 45 \
  --per-page 8

# Strict CC0 / Public Domain only (zero attribution required)
node scripts/stock-cli.js search-audio \
  --query "synth stab|analog chord stab" \
  --license cc0 \
  --max-duration 15

# Search stock photos (pipe-separated multi-query fan-out)
node scripts/stock-cli.js search-images \
  --query "pacific northwest misty coastline|olympic peninsula fog" \
  --orientation landscape \
  --per-page 6

# Search stock videos (9:16 portrait or 16:9 landscape)
node scripts/stock-cli.js search-videos \
  --query "ocean waves aerial" \
  --orientation portrait \
  --max-duration 20

# Download with .meta.json attribution sidecar
node scripts/stock-cli.js download \
  --query "diesel generator engine" \
  --media-type audio \
  --license cc0 \
  --out "./audio_vault/generator.mp3" \
  --save-meta
```

## MCP Server Configuration

Add to your `mcp_config.json`:

```json
{
  "mcpServers": {
    "stock-media": {
      "command": "node",
      "args": ["/path/to/stock-media/scripts/stock-mcp-server.js"]
    }
  }
}
```

### Exposed MCP Tools
- `search_stock_images`
- `search_stock_videos`
- `search_stock_audio`
- `download_stock_media`
- `get_stock_providers_status`
- `configure_stock_api_key`

## Audio Crate Audition Deck & Cassette Stem Slicer

Requires `python3` and `ffmpeg` on `PATH`:

- **Build an interactive self-contained HTML Audition Deck** (Base64 MP3 previews, category tabs, loop toggle, license badges):
  ```bash
  python scripts/build_audio_crate_player.py --catalog ./audio_vault/catalog.json --out ./audio_crate_player.html
  ```
- **Ingest & auto-slice personal cassette tape captures** into `-16 LUFS` 48kHz WAV stems with `.meta.json` sidecars:
  ```bash
  python scripts/ingest_cassette.py ./raw/tape01.wav --vault ./audio_vault --tag "tape-synth"
  ```

## Skill Documentation

See [`SKILL.md`](./SKILL.md) for the full 5-Stage Iterative Curation Workflow, Hero Background Selection Rubric ("Masthead Rule"), and in-chat preview standards.
