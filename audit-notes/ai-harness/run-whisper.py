#!/usr/bin/env python3
"""Run whisper.cpp tiny/base/small on the 216 mixed clips. Notes-only."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CLIPS = ROOT / "results" / "clips"
OUT = ROOT / "results"
PHRASES = json.loads((ROOT / "phrases.json").read_text())
BY_ID = {p["id"]: p for p in PHRASES["phrases"]}
CLI = os.environ.get("WHISPER_CLI", "/tmp/whisper.cpp/build/bin/whisper-cli")
MODELS = {
    "tiny": "/tmp/whisper-models/ggml-tiny.bin",
    "base": "/tmp/whisper-models/ggml-base.bin",
    "small": "/tmp/whisper-models/ggml-small.bin",
}

def clip_meta(path: Path):
    name = path.stem  # p01_clean / a03_generator10
    if "_hammer" in name:
        pid, cond = name.split("_hammer", 1)
        return pid, "hammer" + cond
    if "_generator" in name:
        pid, cond = name.split("_generator", 1)
        return pid, "generator" + cond
    if name.endswith("_clean"):
        return name[: -len("_clean")], "clean"
    return name, "other"

def transcribe(model_path: str, wav: Path, threads: int = 4) -> tuple[str, float]:
    env = os.environ.copy()
    env["LD_LIBRARY_PATH"] = "/tmp/whisper.cpp/build/bin:" + env.get("LD_LIBRARY_PATH", "")
    t0 = time.perf_counter()
    proc = subprocess.run(
        [CLI, "-m", model_path, "-f", str(wav), "-l", "en", "-nt", "-np", "-t", str(threads)],
        capture_output=True,
        text=True,
        env=env,
        timeout=120,
    )
    ms = (time.perf_counter() - t0) * 1000
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    text = lines[-1] if lines else ""
    return text, ms

def main():
    wanted = sorted(CLIPS.glob("*.wav"))
    clips = [p for p in wanted if clip_meta(p)[1] in {"clean", "generator10", "generator5", "hammer10"}]
    models = sys.argv[1:] or ["tiny", "base", "small"]
    print(f"{len(clips)} clips, models={models}", flush=True)
    for model in models:
        path = MODELS[model]
        out = OUT / f"whisper-{model}.jsonl"
        done = set()
        if out.exists():
            done = {json.loads(l)["file"] for l in out.read_text().splitlines() if l.strip()}
        with out.open("a") as f:
            for i, wav in enumerate(clips, 1):
                if wav.name in done:
                    continue
                pid, cond = clip_meta(wav)
                text, ms = transcribe(path, wav)
                row = {
                    "id": pid,
                    "file": wav.name,
                    "cond": cond,
                    "model": model,
                    "text": text,
                    "ms": round(ms, 1),
                    "source": "edacc" if pid.startswith("a") else "synth",
                    "said": BY_ID.get(pid, {}).get("said"),
                }
                f.write(json.dumps(row) + "\n")
                f.flush()
                if i % 20 == 0 or i == len(clips):
                    print(f"{model} {i}/{len(clips)} last={wav.name} {ms:.0f}ms", flush=True)

if __name__ == "__main__":
    main()
