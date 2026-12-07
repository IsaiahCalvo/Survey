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

def strip_prompt(text: str, prompt: str) -> str:
    raw = (text or "").strip()
    if not prompt:
        return raw
    head = prompt.strip().rstrip(".")
    low = raw.lower()
    if low.startswith(head.lower()):
        return raw[len(head) :].lstrip(" .,:;-")
    # whisper.cpp sometimes emits the first few hint words then the clip.
    marker = "words and item names:"
    if marker in low:
        after = raw[low.index(marker) + len(marker) :].strip(" .,")
        # drop a leading copy of the hint list if it is still there
        return after
    return raw

def transcribe(model_path: str, wav: Path, threads: int = 4, prompt: str = "") -> tuple[str, float]:
    env = os.environ.copy()
    env["LD_LIBRARY_PATH"] = "/tmp/whisper.cpp/build/bin:" + env.get("LD_LIBRARY_PATH", "")
    cmd = [CLI, "-m", model_path, "-f", str(wav), "-l", "en", "-nt", "-np", "-t", str(threads)]
    if prompt:
        cmd.extend(["--prompt", prompt])
    t0 = time.perf_counter()
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        env=env,
        timeout=120,
    )
    ms = (time.perf_counter() - t0) * 1000
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    text = strip_prompt(lines[-1] if lines else "", prompt)
    return text, ms

def main():
    wanted = sorted(CLIPS.glob("*.wav"))
    clips = [p for p in wanted if clip_meta(p)[1] in {"clean", "generator10", "generator5", "hammer10"}]
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    hinted = "--hinted" in sys.argv or os.environ.get("WHISPER_HINTED") == "1"
    prompt = ""
    if hinted:
        prompt = (ROOT / "hint-prompt.txt").read_text().strip()
    models = args or (["base", "small"] if hinted else ["tiny", "base", "small"])
    print(f"{len(clips)} clips, models={models}, hinted={hinted}", flush=True)
    for model in models:
        path = MODELS[model]
        out = OUT / (f"whisper-{model}-hinted.jsonl" if hinted else f"whisper-{model}.jsonl")
        done = set()
        if out.exists():
            done = {json.loads(l)["file"] for l in out.read_text().splitlines() if l.strip()}
        with out.open("a") as f:
            for i, wav in enumerate(clips, 1):
                if wav.name in done:
                    continue
                pid, cond = clip_meta(wav)
                text, ms = transcribe(path, wav, prompt=prompt)
                row = {
                    "id": pid,
                    "file": wav.name,
                    "cond": cond,
                    "model": model,
                    "hinted": hinted,
                    "text": text,
                    "ms": round(ms, 1),
                    "source": "edacc" if pid.startswith("a") else "synth",
                    "said": BY_ID.get(pid, {}).get("said"),
                }
                f.write(json.dumps(row) + "\n")
                f.flush()
                if i % 20 == 0 or i == len(clips):
                    print(f"{model}{' hinted' if hinted else ''} {i}/{len(clips)} last={wav.name} {ms:.0f}ms", flush=True)

if __name__ == "__main__":
    main()
