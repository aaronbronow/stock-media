#!/usr/bin/env python3
"""
ingest_cassette.py — Ingest, normalize, and slice personal cassette tape recordings
into loopable stems / short samples for the Audio Sample Vault.

Usage:
  # Auto-slice a raw cassette capture on silence gaps into individual samples:
  python scripts/ingest_cassette.py "audio_vault/cassette-rips/raw/tape01.wav" --tag "tape-synth"

  # Slice a continuous ambient tape into fixed 12-second stems with 0.5s fades:
  python scripts/ingest_cassette.py "audio_vault/cassette-rips/raw/ambient_side_a.wav" --mode fixed --chunk-sec 12 --tag "tape-ambient"

  # Preserve raw tape hiss (default keeps authentic analog character; add --denoise for mild hiss reduction):
  python scripts/ingest_cassette.py "audio_vault/cassette-rips/raw/tape02.wav" --denoise --tag "tape-found-sound"
"""

import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

VAULT_ROOT = Path("./audio_vault")
SLICED_DIR = VAULT_ROOT / "cassette-rips" / "sliced"
CATALOG_PATH = VAULT_ROOT / "catalog.json"


def run_cmd(cmd):
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd)}\n{res.stderr}")
    return res


def get_duration(path: Path) -> float:
    res = run_cmd([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(path)
    ])
    return float(res.stdout.strip())


def detect_non_silent_segments(path: Path, noise_db: float = -38.0, min_silence: float = 0.8, min_clip: float = 1.0):
    cmd = [
        "ffmpeg", "-hide_banner", "-i", str(path),
        "-af", f"silencedetect=noise={noise_db}dB:d={min_silence}",
        "-f", "null", "-"
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    total_dur = get_duration(path)

    starts = [float(m.group(1)) for m in re.finditer(r"silence_start:\s*([0-9.]+)", res.stderr)]
    ends = [float(m.group(1)) for m in re.finditer(r"silence_end:\s*([0-9.]+)", res.stderr)]

    segments = []
    cursor = 0.0
    for idx, s_start in enumerate(starts):
        if s_start - cursor >= min_clip:
            segments.append((cursor, s_start))
        cursor = ends[idx] if idx < len(ends) else total_dur
    if total_dur - cursor >= min_clip:
        segments.append((cursor, total_dur))

    if not segments and total_dur >= min_clip:
        segments.append((0.0, total_dur))
    return segments


def build_audio_filter(denoise: bool, normalize: bool, clip_dur: float, fade_sec: float = 0.08):
    filters = ["highpass=f=35"]
    if denoise:
        filters.append("afftdn=nf=-25:nr=8")
    if normalize:
        filters.append("loudnorm=I=-16:TP=-1.5:LRA=11")
    if fade_sec > 0 and clip_dur > fade_sec * 2.5:
        fade_out_start = max(0.0, clip_dur - fade_sec)
        filters.append(f"afade=t=in:st=0:d={fade_sec:.3f}")
        filters.append(f"afade=t=out:st={fade_out_start:.3f}:d={fade_sec:.3f}")
    return ",".join(filters)


def update_catalog(new_entries):
    if CATALOG_PATH.exists():
        data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    else:
        data = {"updatedAt": "", "totalSamples": 0, "samples": []}

    existing_paths = {s.get("localFile") for s in data.get("samples", [])}
    for entry in new_entries:
        if entry["localFile"] not in existing_paths:
            data["samples"].append(entry)

    data["updatedAt"] = datetime.now(timezone.utc).isoformat()
    data["totalSamples"] = len(data["samples"])
    CATALOG_PATH.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Ingest & slice cassette tape recordings into audio_vault.")
    parser.add_argument("input_file", help="Path to raw cassette capture (WAV, MP3, FLAC, M4A)")
    parser.add_argument("--tag", default="cassette", help="Label prefix for sliced samples (e.g. 'tape-synth')")
    parser.add_argument("--mode", choices=["silence", "fixed", "whole"], default="silence",
                        help="How to split: 'silence' (auto-detect gaps), 'fixed' (equal chunks), or 'whole'")
    parser.add_argument("--chunk-sec", type=float, default=12.0, help="Chunk length in seconds for --mode fixed")
    parser.add_argument("--noise-db", type=float, default=-38.0, help="Silence threshold in dB for --mode silence")
    parser.add_argument("--min-silence", type=float, default=0.8, help="Min silence gap (s) to split on")
    parser.add_argument("--min-clip", type=float, default=1.0, help="Ignore clips shorter than this (s)")
    parser.add_argument("--denoise", action="store_true", help="Apply mild FFT tape hiss reduction")
    parser.add_argument("--no-normalize", action="store_true", help="Skip -16 LUFS loudness normalization")
    parser.add_argument("--format", choices=["wav", "mp3"], default="wav", help="Output format (wav recommended for stems)")
    args = parser.parse_args()

    src = Path(args.input_file).resolve()
    if not src.exists():
        print(f"Error: Input file not found: {src}", file=sys.stderr)
        sys.exit(1)

    SLICED_DIR.mkdir(parents=True, exist_ok=True)
    total_dur = get_duration(src)
    print(f"Ingesting {src.name} ({total_dur:.1f}s) in '{args.mode}' mode...")

    if args.mode == "whole":
        segments = [(0.0, total_dur)]
    elif args.mode == "fixed":
        segments = []
        t = 0.0
        while t + args.min_clip <= total_dur:
            segments.append((t, min(t + args.chunk_sec, total_dur)))
            t += args.chunk_sec
    else:
        segments = detect_non_silent_segments(src, args.noise_db, args.min_silence, args.min_clip)

    print(f"Found {len(segments)} sample segment(s).")
    stem_base = re.sub(r"[^a-z0-9]+", "-", f"{args.tag}-{src.stem}".lower()).strip("-")
    new_entries = []

    for i, (start, end) in enumerate(segments, 1):
        dur = round(end - start, 2)
        out_name = f"{stem_base}_{i:02d}.{args.format}"
        out_path = SLICED_DIR / out_name
        af = build_audio_filter(args.denoise, not args.no_normalize, dur)

        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{start:.3f}", "-t", f"{dur:.3f}",
            "-i", str(src), "-af", af,
        ]
        if args.format == "wav":
            cmd += ["-c:a", "pcm_s16le", "-ar", "48000", str(out_path)]
        else:
            cmd += ["-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000", str(out_path)]

        run_cmd(cmd)
        meta_path = Path(f"{out_path}.meta.json")
        entry = {
            "id": f"cassette:{stem_base}_{i:02d}",
            "group": "Cassette Rips",
            "category": args.tag,
            "slug": "cassette-rips/sliced",
            "title": f"{args.tag} #{i:02d} ({src.stem})",
            "author": "Personal Cassette Archive",
            "license": "Personal Recording (Check source tape clearance)",
            "licenseCode": "personal",
            "duration": dur,
            "upstreamSource": "cassette-tape",
            "sourceFile": str(src).replace("\\", "/"),
            "segmentStartSec": round(start, 2),
            "segmentEndSec": round(end, 2),
            "localFile": str(out_path).replace("\\", "/"),
            "metaFile": str(meta_path).replace("\\", "/"),
            "bytes": out_path.stat().st_size,
        }
        meta_path.write_text(json.dumps(entry, indent=2) + "\n", encoding="utf-8")
        new_entries.append(entry)
        print(f"  + {out_name} ({dur:.1f}s) [{start:.1f}s -> {end:.1f}s]")

    update_catalog(new_entries)
    print(f"\nDone! Added {len(new_entries)} cassette stem(s) to {CATALOG_PATH}")


if __name__ == "__main__":
    main()
