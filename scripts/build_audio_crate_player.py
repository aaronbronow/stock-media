#!/usr/bin/env python3
"""
build_audio_crate_player.py — Generates a self-contained HTML Audio Crate & Audition Player
with Base64-encoded 64kbps MP3 previews (up to 12s each) for instant in-chat playback via <agent-embed>.
"""
import argparse
import base64
import html
import json
import subprocess
import tempfile
from pathlib import Path

DEFAULT_CATALOG = Path("./audio_vault/catalog.json")


def make_preview_b64(src_path: Path, max_sec: float = 12.0) -> str:
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(src_path),
            "-t", f"{max_sec:.2f}",
            "-ac", "2", "-ar", "44100", "-b:a", "64k",
            "-f", "mp3", str(tmp_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            return ""
        raw = tmp_path.read_bytes()
        return base64.b64encode(raw).decode("ascii")
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


def build_html(samples: list, out_path: Path):
    groups = []
    for s in samples:
        g = s.get("group", "Other")
        if g not in groups:
            groups.append(g)

    payload = []
    for idx, s in enumerate(samples):
        local_file = Path(s["localFile"])
        if not local_file.exists():
            continue
        b64 = make_preview_b64(local_file, max_sec=12.0)
        if not b64:
            continue
        payload.append({
            "idx": idx + 1,
            "group": s.get("group", "Other"),
            "category": s.get("category", ""),
            "title": s.get("title", local_file.stem),
            "author": s.get("author", "Unknown"),
            "license": s.get("license", "CC"),
            "licenseCode": (s.get("licenseCode") or "cc").lower(),
            "duration": s.get("duration") or 0,
            "source": s.get("upstreamSource") or s.get("provider") or "audio",
            "pageUrl": s.get("pageUrl") or "",
            "fileName": local_file.name,
            "dataUri": f"data:audio/mpeg;base64,{b64}",
        })

    data_json = json.dumps(payload)
    tabs_html = '<button class="tab active" data-group="ALL">All (' + str(len(payload)) + ')</button>'
    for g in groups:
        cnt = sum(1 for p in payload if p["group"] == g)
        tabs_html += f'<button class="tab" data-group="{html.escape(g)}">{html.escape(g)} ({cnt})</button>'

    doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Audio Sample Crate — Audition Deck</title>
<style>
  :root {{
    --bg: #0b0f17;
    --panel: #131a26;
    --panel-hover: #1a2436;
    --border: #253247;
    --text: #e6edf7;
    --muted: #8ea0b8;
    --cyan: #22d3ee;
    --green: #34d399;
    --amber: #fbbf24;
    --purple: #a78bfa;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    padding: 12px;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 13px;
  }}
  .header {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
    flex-wrap: wrap;
  }}
  .title {{
    font-weight: 700;
    font-size: 15px;
    letter-spacing: 0.2px;
    display: flex;
    align-items: center;
    gap: 8px;
  }}
  .dot {{
    width: 9px; height: 9px; border-radius: 50%;
    background: var(--cyan);
    box-shadow: 0 0 8px var(--cyan);
  }}
  .controls-right {{
    display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px;
  }}
  .loop-toggle {{
    background: var(--panel);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 4px 9px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 11px;
    font-weight: 600;
  }}
  .loop-toggle.on {{
    border-color: var(--cyan);
    color: var(--cyan);
    background: rgba(34,211,238,0.12);
  }}
  .tabs {{
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }}
  .tab {{
    background: var(--panel);
    border: 1px solid var(--border);
    color: var(--muted);
    padding: 5px 10px;
    border-radius: 999px;
    cursor: pointer;
    font-size: 11.5px;
    font-weight: 600;
    transition: all 0.15s ease;
  }}
  .tab:hover {{ color: var(--text); border-color: #3b4f6e; }}
  .tab.active {{
    background: rgba(34,211,238,0.14);
    border-color: var(--cyan);
    color: var(--cyan);
  }}
  .grid {{
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 8px;
    max-height: 390px;
    overflow-y: auto;
    padding-right: 4px;
  }}
  .card {{
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 9px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: border-color 0.15s, background 0.15s;
  }}
  .card:hover {{ background: var(--panel-hover); }}
  .card.playing {{
    border-color: var(--cyan);
    box-shadow: 0 0 0 1px rgba(34,211,238,0.25);
  }}
  .top-row {{
    display: flex;
    align-items: center;
    gap: 8px;
  }}
  .play-btn {{
    width: 30px; height: 30px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: #0e1420;
    color: var(--text);
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    font-size: 12px;
    flex-shrink: 0;
  }}
  .card.playing .play-btn {{
    background: var(--cyan);
    color: #061018;
    border-color: var(--cyan);
  }}
  .meta {{
    min-width: 0;
    flex: 1;
  }}
  .clip-title {{
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 12.5px;
  }}
  .clip-sub {{
    color: var(--muted);
    font-size: 11px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  .badges {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 10.5px;
  }}
  .badge {{
    padding: 2px 6px;
    border-radius: 4px;
    font-weight: 700;
    letter-spacing: 0.3px;
    text-transform: uppercase;
  }}
  .badge.cc0 {{ background: rgba(52,211,153,0.16); color: var(--green); }}
  .badge.by {{ background: rgba(251,191,36,0.16); color: var(--amber); }}
  .badge.personal {{ background: rgba(167,139,250,0.18); color: var(--purple); }}
  .cat-pill {{
    color: var(--muted);
    font-size: 10.5px;
  }}
  .bar-wrap {{
    height: 6px;
    background: #0b1019;
    border-radius: 999px;
    overflow: hidden;
    cursor: pointer;
    border: 1px solid #1e2a3d;
  }}
  .bar-fill {{
    height: 100%;
    width: 0%;
    background: linear-gradient(90deg, var(--cyan), #60a5fa);
    transition: width 0.08s linear;
  }}
  .foot-row {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 10.5px;
    color: var(--muted);
  }}
  .foot-row a {{
    color: var(--cyan);
    text-decoration: none;
  }}
  .foot-row a:hover {{ text-decoration: underline; }}
</style>
</head>
<body>
  <div class="header">
    <div class="title"><span class="dot"></span> Audio Sample Crate — Audition Deck ({len(payload)} Stems)</div>
    <div class="controls-right">
      <button id="loopBtn" class="loop-toggle">Loop: OFF</button>
      <span id="statusTxt">Click ▶ to audition (12s previews)</span>
    </div>
  </div>
  <div class="tabs" id="tabs">{tabs_html}</div>
  <div class="grid" id="grid"></div>
  <audio id="player" preload="none"></audio>

<script>
const SAMPLES = {data_json};
const grid = document.getElementById("grid");
const tabs = document.getElementById("tabs");
const player = document.getElementById("player");
const loopBtn = document.getElementById("loopBtn");
const statusTxt = document.getElementById("statusTxt");

let activeGroup = "ALL";
let activeIdx = null;
let isLoop = false;

loopBtn.addEventListener("click", () => {{
  isLoop = !isLoop;
  player.loop = isLoop;
  loopBtn.textContent = isLoop ? "Loop: ON" : "Loop: OFF";
  loopBtn.classList.toggle("on", isLoop);
}});

tabs.addEventListener("click", (e) => {{
  const btn = e.target.closest(".tab");
  if (!btn) return;
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  btn.classList.add("active");
  activeGroup = btn.dataset.group;
  render();
}});

function badgeClass(code) {{
  if (code === "cc0" || code === "pdm") return "cc0";
  if (code === "personal") return "personal";
  return "by";
}}
function badgeLabel(code) {{
  if (code === "cc0" || code === "pdm") return "CC0 / PD";
  if (code === "personal") return "CASSETTE";
  return "CC-BY";
}}

function render() {{
  const filtered = activeGroup === "ALL" ? SAMPLES : SAMPLES.filter(s => s.group === activeGroup);
  grid.innerHTML = filtered.map(s => `
    <div class="card ${{activeIdx === s.idx && !player.paused ? 'playing' : ''}}" data-idx="${{s.idx}}">
      <div class="top-row">
        <button class="play-btn" data-idx="${{s.idx}}">${{activeIdx === s.idx && !player.paused ? '❚❚' : '▶'}}</button>
        <div class="meta">
          <div class="clip-title" title="${{s.title}}">#${{s.idx}} ${{s.title}}</div>
          <div class="clip-sub">${{s.category}} · by ${{s.author}}</div>
        </div>
      </div>
      <div class="bar-wrap" data-idx="${{s.idx}}"><div class="bar-fill" id="bar-${{s.idx}}"></div></div>
      <div class="badges">
        <span class="badge ${{badgeClass(s.licenseCode)}}">${{badgeLabel(s.licenseCode)}}</span>
        <span class="cat-pill">${{s.duration ? s.duration + 's' : ''}} · ${{s.source}}</span>
        ${{s.pageUrl ? `<a href="${{s.pageUrl}}" target="_blank" style="color:var(--cyan);text-decoration:none;font-weight:600;">Source ↗</a>` : ''}}
      </div>
    </div>
  `).join("");
}}

grid.addEventListener("click", (e) => {{
  const btn = e.target.closest(".play-btn");
  if (btn) {{
    const idx = Number(btn.dataset.idx);
    const sample = SAMPLES.find(s => s.idx === idx);
    if (!sample) return;
    if (activeIdx === idx && !player.paused) {{
      player.pause();
      statusTxt.textContent = "Paused #" + idx;
      render();
      return;
    }}
    activeIdx = idx;
    player.src = sample.dataUri;
    player.loop = isLoop;
    player.play();
    statusTxt.textContent = "Playing #" + idx + " — " + sample.title;
    render();
    return;
  }}
  const bar = e.target.closest(".bar-wrap");
  if (bar && Number(bar.dataset.idx) === activeIdx && player.duration) {{
    const rect = bar.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    player.currentTime = pct * player.duration;
  }}
}});

player.addEventListener("timeupdate", () => {{
  if (!activeIdx || !player.duration) return;
  const fill = document.getElementById("bar-" + activeIdx);
  if (fill) fill.style.width = ((player.currentTime / player.duration) * 100).toFixed(1) + "%";
}});

player.addEventListener("ended", () => {{
  if (!isLoop) {{
    statusTxt.textContent = "Finished #" + activeIdx;
    render();
  }}
}});

render();
</script>
</body>
</html>
"""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(doc, encoding="utf-8")
    print(f"Wrote {out_path} ({out_path.stat().st_size / 1024:.1f} KB, {len(payload)} clips)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--catalog", default=str(DEFAULT_CATALOG))
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    cat_path = Path(args.catalog)
    raw = json.loads(cat_path.read_text(encoding="utf-8"))
    samples = raw["samples"] if isinstance(raw, dict) and "samples" in raw else raw
    build_html(samples, Path(args.out))


if __name__ == "__main__":
    main()
