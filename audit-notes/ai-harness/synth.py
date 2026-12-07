#!/usr/bin/env python3
"""Tiny formant speech for the audit phrase set (no espeak in this VM).

Writes 16 kHz mono wavs under --out. Real EdAcc / fixture clips are copied.
Mixing with site noise is mix-audio.sh (ffmpeg).
"""
from __future__ import annotations

import argparse
import json
import os
import wave

import numpy as np

RATE = 16000

FORMANTS = {
    "a": (700, 1200, 2500),
    "e": (400, 2000, 2600),
    "i": (300, 2300, 3000),
    "o": (500, 900, 2400),
    "u": (350, 800, 2200),
    "y": (320, 2100, 2700),
}


def write_wav(path: str, data: np.ndarray) -> None:
    pcm = (np.clip(data, -1, 1) * 32767).astype(np.int16)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())


def read_wav(path: str) -> np.ndarray:
    with wave.open(path) as w:
        raw = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        rate = w.getframerate()
        ch = w.getnchannels()
    if ch > 1:
        raw = raw.reshape(-1, ch).mean(axis=1)
    if rate != RATE:
        idx = np.arange(0, len(raw), rate / RATE)
        raw = np.interp(idx, np.arange(len(raw)), raw).astype(np.float32)
    return raw


def vowel(ch: str, n: int, f0: float) -> np.ndarray:
    t = np.arange(n) / RATE
    f1, f2, f3 = FORMANTS.get(ch, (500, 1500, 2500))
    glot = np.sin(2 * np.pi * f0 * t)
    env = np.hanning(n)
    return env * (
        0.5 * np.sin(2 * np.pi * f1 * t) * glot
        + 0.3 * np.sin(2 * np.pi * f2 * t)
        + 0.15 * np.sin(2 * np.pi * f3 * t)
    )


def consonant(n: int, bright: bool) -> np.ndarray:
    rng = np.random.default_rng(3)
    noise = rng.standard_normal(n).astype(np.float32)
    spec = np.fft.rfft(noise)
    f = np.fft.rfftfreq(n, 1 / RATE)
    centre = 3500 if bright else 1200
    spec *= np.exp(-((f - centre) ** 2) / (2 * (900**2)))
    out = np.fft.irfft(spec, n).astype(np.float32)
    return out * np.hanning(n) * 0.35


def synth_text(text: str, f0: float = 120.0) -> np.ndarray:
    chunks = [np.zeros(int(RATE * 0.15), dtype=np.float32)]
    for word in text.lower().split():
        for ch in word:
            if ch in "aeiouy":
                chunks.append(vowel(ch, int(RATE * 0.09), f0))
            elif ch.isalpha():
                chunks.append(consonant(int(RATE * 0.05), ch in "sxfcth"))
            elif ch.isdigit():
                chunks.append(vowel("e", int(RATE * 0.08), f0 + 20))
            elif ch in ".-":
                chunks.append(np.zeros(int(RATE * 0.04), dtype=np.float32))
        chunks.append(np.zeros(int(RATE * 0.08), dtype=np.float32))
    chunks.append(np.zeros(int(RATE * 0.2), dtype=np.float32))
    out = np.concatenate(chunks)
    peak = np.max(np.abs(out)) + 1e-9
    return (out / peak * 0.5).astype(np.float32)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--phrases", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--fixtures", default="")
    args = ap.parse_args()
    data = json.load(open(args.phrases))
    os.makedirs(args.out, exist_ok=True)
    manifest = []
    for p in data["phrases"]:
        dest = os.path.join(args.out, f"{p['id']}_clean.wav")
        src = p.get("audio")
        copied = False
        if src and args.fixtures:
            full = os.path.join(args.fixtures, src)
            if os.path.isfile(full):
                speech = read_wav(full)
                write_wav(dest, speech)
                copied = True
        if not copied:
            write_wav(dest, synth_text(p["said"], f0=110 if p.get("lang") == "es" else 125))
        manifest.append({
            "id": p["id"],
            "file": os.path.basename(dest),
            "said": p["said"],
            "source": "fixture" if copied else "synth",
            "accent": p.get("accent"),
        })
    json.dump(manifest, open(os.path.join(args.out, "clean-manifest.json"), "w"), indent=2)
    print(len(manifest), "clean clips")


if __name__ == "__main__":
    main()
