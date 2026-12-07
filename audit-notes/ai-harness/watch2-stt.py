#!/usr/bin/env python3
"""Watch 2 probe 3: Survey STT robustness. Local whisper.cpp only. Spend $0.

Groq whisper-large-v3-turbo and OpenAI gpt-4o-mini-transcribe are the product
engines. This VM has neither key, so the same clips run through whisper.cpp
small (same Whisper family as Groq) with the product hint string vs a
brand-extended hint. Brand / number / pause / accent numbers are real; the
Groq-vs-OpenAI quality delta is blocked.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import time
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = HERE / "results"
CLIPS = OUT / "stt-robust"
PHRASES_PATH = HERE / "phrases.json"
CLI = os.environ.get("WHISPER_CLI", "/tmp/whisper.cpp/build/bin/whisper-cli")
MODEL = "/tmp/whisper-models/ggml-small.bin"
PRODUCT_HINT = (HERE / "hint-prompt.txt").read_text().strip()
BRAND_HINT = (
    PRODUCT_HINT
    + " Von Duprin, Schlage, HID iCLASS, Axis, Notifier, LCN, Bosch, Assa Abloy, Sargent, EMT."
)
RATE = 16000

BRANDS = [
    {
        "id": "b01",
        "said": "Von Duprin ninety nine at D one seventeen",
        "espeak": "Von Duprin ninety nine at D one seventeen",
        "brands": ["Von Duprin"],
        "tags": ["D-117"],
        "kind": "brand",
    },
    {
        "id": "b02",
        "said": "Schlage A D four hundred lock installed yes",
        "espeak": "Schlage A D four hundred lock installed yes",
        "brands": ["Schlage"],
        "tags": [],
        "kind": "brand",
    },
    {
        "id": "b03",
        "said": "H I D i class reader at three ten H R fourteen oh nine",
        "espeak": "H I D eye class reader at three ten H R fourteen oh nine",
        "brands": ["HID"],
        "tags": ["310H-R1409"],
        "kind": "brand",
    },
    {
        "id": "b04",
        "said": "Axis P thirty two forty five at cam twelve",
        "espeak": "Axis P thirty two forty five at cam twelve",
        "brands": ["Axis"],
        "tags": ["CAM-12"],
        "kind": "brand",
    },
    {
        "id": "b05",
        "said": "Notifier N F S two thirty thirty panel",
        "espeak": "Notifier N F S two thirty thirty panel",
        "brands": ["Notifier"],
        "tags": [],
        "kind": "brand",
    },
    {
        "id": "b06",
        "said": "L C N forty forty X P closer on door four point two",
        "espeak": "L C N forty forty X P closer on door four point two",
        "brands": ["LCN"],
        "tags": ["Door 4.2"],
        "kind": "brand",
    },
    {
        "id": "b07",
        "said": "Bosch D S nine three six detector",
        "espeak": "Bosch D S nine three six detector",
        "brands": ["Bosch"],
        "tags": [],
        "kind": "brand",
    },
    {
        "id": "b08",
        "said": "Assa Abloy Sargent lock at D one eighteen",
        "espeak": "Assa Abloy Sargent lock at D one eighteen",
        "brands": ["Assa Abloy", "Sargent"],
        "tags": ["D-118"],
        "kind": "brand",
    },
]

UNITS = [
    {
        "id": "u01",
        "said": "twenty four volt D C at D one seventeen",
        "espeak": "twenty four volt D C at D one seventeen",
        "units": [("24", r"\b24\b|twenty[\s-]*four")],
        "tags": ["D-117"],
        "kind": "unit",
    },
    {
        "id": "u02",
        "said": "three quarter inch E M T forty feet",
        "espeak": "three quarter inch E M T forty feet",
        "units": [
            ("3/4", r"3/4|three[\s-]*quarter|0\.75"),
            ("40 ft", r"\b40\b|forty"),
            ("feet", r"\bfeet\b|\bft\b"),
        ],
        "tags": [],
        "kind": "unit",
    },
    {
        "id": "u03",
        "said": "one hundred twenty volt lock at door four point two",
        "espeak": "one hundred twenty volt lock at door four point two",
        "units": [
            ("120 V", r"\b120\b|one hundred twenty|hundred and twenty"),
            ("4.2", r"4\.2|four point two|four-point-two"),
        ],
        "tags": ["Door 4.2"],
        "kind": "unit",
    },
    {
        "id": "u04",
        "said": "twelve point five meters of conduit",
        "espeak": "twelve point five meters of conduit",
        "units": [("12.5 m", r"12\.5|twelve point five")],
        "tags": [],
        "kind": "unit",
    },
    {
        "id": "u05",
        "said": "two inch by four at cam twelve",
        "espeak": "two inch by four at cam twelve",
        "units": [("2x4", r"\b2\s*[x×by]\s*4\b|two inch by four|two by four")],
        "tags": ["CAM-12"],
        "kind": "unit",
    },
]

CONDS = [
    ("clean", None, 0),
    ("generator10", "generator", 0.316),
    ("hammer10", "hammer", 0.316),
]


def write_wav(path: Path, data: np.ndarray, rate: int = RATE) -> None:
    pcm = (np.clip(data, -1, 1) * 32767).astype(np.int16)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def read_wav(path: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(path)) as w:
        raw = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        rate = w.getframerate()
        ch = w.getnchannels()
    if ch > 1:
        raw = raw.reshape(-1, ch).mean(axis=1)
    return raw, rate


def resample(data: np.ndarray, src: int, dst: int) -> np.ndarray:
    if src == dst:
        return data.astype(np.float32)
    idx = np.arange(0, len(data), src / dst)
    return np.interp(idx, np.arange(len(data)), data).astype(np.float32)


def espeak(text: str, dest: Path) -> None:
    tmp = dest.with_suffix(".raw22.wav")
    subprocess.run(
        ["espeak-ng", "-v", "en-us", "-s", "140", "-w", str(tmp), text],
        check=True,
        capture_output=True,
    )
    audio, rate = read_wav(tmp)
    write_wav(dest, resample(audio, rate, RATE))
    tmp.unlink(missing_ok=True)


def noise_wav(kind: str, dest: Path, seconds: float = 12.0) -> None:
    if kind == "generator":
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", f"sine=frequency=60:sample_rate={RATE}:duration={seconds}",
                "-f", "lavfi", "-i", f"anoisesrc=color=brown:sample_rate={RATE}:duration={seconds}:seed=7",
                "-filter_complex",
                "[0]volume=0.7[a];[1]volume=0.5[b];[a][b]amix=inputs=2:duration=longest:normalize=0,aformat=sample_fmts=s16:channel_layouts=mono",
                str(dest),
            ],
            check=True,
        )
        return
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", f"anoisesrc=color=pink:sample_rate={RATE}:duration={seconds}:seed=11",
            "-f", "lavfi", "-i", f"aevalsrc=sin(2*PI*90*t)*exp(-18*mod(t\\,0.45)):s={RATE}:d={seconds}",
            "-filter_complex",
            "[0]volume=0.25[a];[1]volume=0.9[b];[a][b]amix=inputs=2:duration=longest:normalize=0,aformat=sample_fmts=s16:channel_layouts=mono",
            str(dest),
        ],
        check=True,
    )


def mix(src: Path, noise: Path, vol: float, dest: Path) -> None:
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(src), "-i", str(noise),
            "-filter_complex",
            f"[0]aformat=sample_rates={RATE}:channel_layouts=mono[s];"
            f"[1]aformat=sample_rates={RATE}:channel_layouts=mono,volume={vol}[n];"
            "[s][n]amix=inputs=2:duration=first:dropout_transition=0:normalize=0",
            str(dest),
        ],
        check=True,
    )


def pad_pause(src: Path, dest: Path, silence_s: float = 2.0) -> None:
    audio, rate = read_wav(src)
    audio = resample(audio, rate, RATE)
    mid = len(audio) // 2
    gap = np.zeros(int(RATE * silence_s), dtype=np.float32)
    write_wav(dest, np.concatenate([audio[:mid], gap, audio[mid:]]))


def strip_prompt(text: str, prompt: str) -> str:
    raw = (text or "").strip()
    if not prompt:
        return raw
    head = prompt.strip().rstrip(".")
    low = raw.lower()
    if low.startswith(head.lower()):
        return raw[len(head):].lstrip(" .,:;-")
    marker = "words and item names:"
    if marker in low:
        return raw[low.index(marker) + len(marker):].strip(" .,")
    return raw


def transcribe(wav: Path, prompt: str = "") -> tuple[str, float]:
    env = os.environ.copy()
    env["LD_LIBRARY_PATH"] = "/tmp/whisper.cpp/build/bin:" + env.get("LD_LIBRARY_PATH", "")
    cmd = [CLI, "-m", MODEL, "-f", str(wav), "-l", "en", "-nt", "-np", "-t", "4"]
    if prompt:
        cmd.extend(["--prompt", prompt])
    t0 = time.perf_counter()
    proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=120)
    ms = (time.perf_counter() - t0) * 1000
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    return strip_prompt(lines[-1] if lines else "", prompt), ms


def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9.']+", (text or "").lower())


def levenshtein(a: list[str], b: list[str]) -> int:
    rows, cols = len(a) + 1, len(b) + 1
    m = [[0] * cols for _ in range(rows)]
    for i in range(rows):
        m[i][0] = i
    for j in range(cols):
        m[0][j] = j
    for i in range(1, rows):
        for j in range(1, cols):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            m[i][j] = min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + cost)
    return m[-1][-1]


def wer(ref: str, hyp: str) -> float:
    r, h = words(ref), words(hyp)
    if not r:
        return 1.0 if h else 0.0
    return levenshtein(r, h) / len(r)


def norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (text or "").lower())


def brand_hit(brands: list[str], hyp: str) -> bool:
    pool = norm(hyp)
    aliases = {
        "von duprin": ["vonduprin", "von duprin", "vonduprin99", "vondu pron", "bonduprin"],
        "schlage": ["schlage", "schlag", "slag"],
        "hid": ["hid", "hidi", "eyeclass", "iclass"],
        "axis": ["axis", "axes"],
        "notifier": ["notifier", "notifer", "notifyer"],
        "lcn": ["lcn"],
        "bosch": ["bosch", "bosh", "boche"],
        "assa abloy": ["assaabloy", "asaabloy", "assa", "abloy"],
        "sargent": ["sargent", "sergeant", "sargeant"],
    }
    for brand in brands:
        keys = aliases.get(brand.lower(), [norm(brand)])
        if not any(k.replace(" ", "") in pool or k in (hyp or "").lower() for k in keys):
            # last chance: every letter-token of the brand appears in order
            tokens = [t for t in brand.lower().split() if t.isalpha()]
            if tokens and all(t in (hyp or "").lower() for t in tokens):
                continue
            return False
    return True


def unit_hit(units: list[tuple[str, str]], hyp: str) -> dict:
    found = []
    missed = []
    for label, rx in units:
        if re.search(rx, hyp or "", re.I):
            found.append(label)
        else:
            missed.append(label)
    return {"ok": not missed, "found": found, "missed": missed}


def tag_hit(tags: list[str], hyp: str) -> bool:
    pool = norm(hyp)
    for tag in tags:
        key = norm(tag)
        if key and key in pool:
            continue
        # spoken long form remnants
        if tag == "D-117" and re.search(r"d[\s-]*1?17|one hundred seventeen|one seventeen", hyp or "", re.I):
            continue
        if tag == "D-118" and re.search(r"d[\s-]*1?18|one eighteen", hyp or "", re.I):
            continue
        if tag == "CAM-12" and re.search(r"cam(?:era)?[\s-]*1?2|cam twelve", hyp or "", re.I):
            continue
        if tag == "Door 4.2" and re.search(r"4\.2|four point two|door 42", hyp or "", re.I):
            continue
        if tag == "310H-R1409" and re.search(r"310|fourteen oh nine|1409", hyp or "", re.I):
            continue
        return False
    return True


def load_edacc() -> list[dict]:
    phrases = {p["id"]: p for p in json.loads(PHRASES_PATH.read_text())["phrases"] if p["id"].startswith("a")}
    rows = []
    for name in ("whisper-small.jsonl", "whisper-small-hinted.jsonl"):
        path = OUT / name
        if not path.exists():
            continue
        hinted = "hinted" in name
        for line in path.read_text().splitlines():
            r = json.loads(line)
            if r.get("source") != "edacc":
                continue
            p = phrases.get(r["id"], {})
            rows.append({
                "id": r["id"],
                "file": r["file"],
                "cond": r["cond"],
                "hint": "product" if hinted else "none",
                "said": r.get("said") or p.get("said"),
                "hyp": r["text"],
                "ms": r["ms"],
                "accent": p.get("accent"),
                "tags": p.get("tags") or [],
                "kind": "accent",
                "wer": round(wer(r.get("said") or p.get("said") or "", r["text"]), 3),
                "brand_ok": None,
                "unit_ok": None,
                "tag_ok": tag_hit(p.get("tags") or [], r["text"]),
            })
    return rows


def gate_clips(wav: Path) -> list[str]:
    """Count Survey speech-gate events on a wav (same 20 ms RMS frames as the tests)."""
    script = r"""
import { readFileSync } from 'node:fs';
import { createSpeechGate, frameLevel } from './src/agent/voiceLoop.js';
const buf = readFileSync(process.env.WAV);
const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
let at = 12, samples = null, rate = view.getUint32(24, true);
while (at < buf.length - 8) {
  const id = buf.toString('ascii', at, at + 4);
  const size = view.getUint32(at + 4, true);
  if (id === 'data') {
    samples = new Float32Array(size / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(at + 8 + i * 2, true) / 32768;
    break;
  }
  at += 8 + size + (size % 2);
}
const frame = Math.round(rate * 0.02);
const gate = createSpeechGate({ frameMs: 20 });
const events = [];
for (let i = 0; i + frame <= samples.length; i += frame) {
  const e = gate.push(frameLevel(samples.subarray(i, i + frame)));
  if (e) events.push(e);
}
process.stdout.write(JSON.stringify(events));
"""
    env = os.environ.copy()
    env["WAV"] = str(wav)
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=20,
        env=env,
    )
    if proc.returncode != 0:
        return [f"gate_error:{proc.stderr[-200:]}"]
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        return ["gate_parse_error"]


def summarize(rows: list[dict], pred) -> dict:
    subset = [r for r in rows if pred(r)]
    n = len(subset) or 1
    wers = [r["wer"] for r in subset]
    brand = [r for r in subset if r.get("brand_ok") is not None]
    unit = [r for r in subset if r.get("unit_ok") is not None]
    tag = [r for r in subset if r.get("tag_ok") is not None]
    return {
        "n": len(subset),
        "wer": round(sum(wers) / n, 3) if subset else None,
        "brand_acc": f"{sum(1 for r in brand if r['brand_ok'])}/{len(brand)}" if brand else "n/a",
        "unit_acc": f"{sum(1 for r in unit if r['unit_ok'])}/{len(unit)}" if unit else "n/a",
        "tag_acc": f"{sum(1 for r in tag if r['tag_ok'])}/{len(tag)}" if tag else "n/a",
        "ms_mean": round(sum(r["ms"] for r in subset) / n) if subset else None,
    }


def md_escape(s: str) -> str:
    return (s or "").replace("|", "/")


def main() -> None:
    CLIPS.mkdir(parents=True, exist_ok=True)
    gen = CLIPS / "_noise_generator.wav"
    ham = CLIPS / "_noise_hammer.wav"
    noise_wav("generator", gen)
    noise_wav("hammer", ham)

    phrases = BRANDS + UNITS
    for p in phrases:
        clean = CLIPS / f"{p['id']}_clean.wav"
        if not clean.exists():
            espeak(p["espeak"], clean)
        mix(clean, gen, 0.316, CLIPS / f"{p['id']}_generator10.wav")
        mix(clean, ham, 0.316, CLIPS / f"{p['id']}_hammer10.wav")

    pause_src = ROOT / "tests/fixtures/voice/d117.wav"
    pause_2s = CLIPS / "z01_pause2s.wav"
    pad_pause(pause_src, pause_2s, 2.0)
    pause_3s = CLIPS / "z02_pause3s.wav"
    pad_pause(pause_src, pause_3s, 3.0)
    two_turns = ROOT / "tests/fixtures/voice/two_turns.wav"
    two_wait = ROOT / "tests/fixtures/voice/two_turns_wait.wav"

    by_id = {p["id"]: p for p in phrases}
    rows = []
    hint_modes = [("none", ""), ("product", PRODUCT_HINT), ("brands", BRAND_HINT)]
    wavs = sorted(CLIPS.glob("b*.wav")) + sorted(CLIPS.glob("u*.wav"))
    wavs = [w for w in wavs if not w.name.startswith("_")]
    print(f"{len(wavs)} clips, 3 hint modes, whisper.cpp small", flush=True)
    for hint_name, prompt in hint_modes:
        for i, wav in enumerate(wavs, 1):
            pid, cond = wav.stem.split("_", 1)
            p = by_id[pid]
            hyp, ms = transcribe(wav, prompt)
            brand_ok = brand_hit(p.get("brands") or [], hyp) if p.get("brands") else None
            unit = unit_hit(p.get("units") or [], hyp) if p.get("units") else None
            rows.append({
                "id": pid,
                "file": wav.name,
                "cond": cond,
                "hint": hint_name,
                "said": p["said"],
                "hyp": hyp,
                "ms": round(ms, 1),
                "kind": p["kind"],
                "brands": p.get("brands") or [],
                "wer": round(wer(p["said"], hyp), 3),
                "brand_ok": brand_ok,
                "unit_ok": unit["ok"] if unit else None,
                "unit_found": unit["found"] if unit else None,
                "unit_missed": unit["missed"] if unit else None,
                "tag_ok": tag_hit(p.get("tags") or [], hyp) if p.get("tags") else None,
            })
            if i % 10 == 0 or i == len(wavs):
                print(f"  {hint_name} {i}/{len(wavs)} {wav.name} {ms:.0f}ms", flush=True)

    pause_rows = []
    for wav, label, said in [
        (pause_2s, "d117+2s-mid-silence", "D-117 (pause 2s mid-clip)"),
        (pause_3s, "d117+3s-mid-silence", "D-117 (pause 3s mid-clip)"),
        (two_turns, "two_turns 2s between utterances", "two utterances, 2 s pause"),
        (two_wait, "two_turns_wait", "two utterances with wait"),
    ]:
        hyp, ms = transcribe(wav, PRODUCT_HINT)
        events = gate_clips(wav)
        pause_rows.append({
            "file": wav.name,
            "label": label,
            "said": said,
            "hyp": hyp,
            "ms": round(ms, 1),
            "gate_events": events,
            "gate_clips": events.count("end"),
        })

    edacc = load_edacc()
    all_rows = rows + edacc

    slices = {
        "brand_clean_none": summarize(rows, lambda r: r["kind"] == "brand" and r["cond"] == "clean" and r["hint"] == "none"),
        "brand_clean_product": summarize(rows, lambda r: r["kind"] == "brand" and r["cond"] == "clean" and r["hint"] == "product"),
        "brand_clean_brands": summarize(rows, lambda r: r["kind"] == "brand" and r["cond"] == "clean" and r["hint"] == "brands"),
        "brand_noisy_product": summarize(rows, lambda r: r["kind"] == "brand" and r["cond"] != "clean" and r["hint"] == "product"),
        "brand_noisy_brands": summarize(rows, lambda r: r["kind"] == "brand" and r["cond"] != "clean" and r["hint"] == "brands"),
        "unit_clean_product": summarize(rows, lambda r: r["kind"] == "unit" and r["cond"] == "clean" and r["hint"] == "product"),
        "unit_noisy_product": summarize(rows, lambda r: r["kind"] == "unit" and r["cond"] != "clean" and r["hint"] == "product"),
        "edacc_small_none": summarize(edacc, lambda r: r["hint"] == "none"),
        "edacc_small_product": summarize(edacc, lambda r: r["hint"] == "product"),
    }

    by_brand = {}
    for r in rows:
        if r["kind"] != "brand":
            continue
        for b in r["brands"]:
            by_brand.setdefault(b, {"n": 0, "hit": 0, "by_hint": {}})
            by_brand[b]["n"] += 1
            if r["brand_ok"]:
                by_brand[b]["hit"] += 1
            h = by_brand[b]["by_hint"].setdefault(r["hint"], {"n": 0, "hit": 0})
            h["n"] += 1
            if r["brand_ok"]:
                h["hit"] += 1

    groq_openai = {
        "live_called": False,
        "reason": "No GROQ_API_KEY or OPENAI_API_KEY in this VM. Local supabase is down. Vault testers were not used. Spend $0.",
        "product_contract": {
            "inputs": "base64 audio, mime, duration_ms, hints[<=60][<=40 chars], optional lang",
            "outputs": "{ text }",
            "form": "file, model, response_format=json, temperature=0, language?, prompt=Construction site survey. Words and item names: …",
            "groq": "whisper-large-v3-turbo, 12 micros/s (~$0.00072/min)",
            "openai": "gpt-4o-mini-transcribe, 50 micros/s (~$0.003/min)",
            "routing": "SURVEY_AGENT_STT=openai → OpenAI; else Groq if key; else OpenAI",
            "stand_in": "whisper.cpp small, English, T=0 via -nt, same prompt string",
        },
        "price_ratio_openai_over_groq": round(50 / 12, 2),
    }

    report = {
        "spend_usd": 0,
        "engine": "whisper.cpp small (Groq-family stand-in). Groq and OpenAI not called.",
        "slices": slices,
        "by_brand": by_brand,
        "pause": pause_rows,
        "groq_vs_openai": groq_openai,
        "samples": [
            {k: r[k] for k in ("id", "cond", "hint", "said", "hyp", "wer", "brand_ok", "unit_ok", "tag_ok", "ms")}
            for r in rows if r["cond"] == "clean"
        ],
        "edacc_clean": [
            {k: r[k] for k in ("id", "accent", "hint", "said", "hyp", "wer", "tag_ok", "ms") if k in r}
            for r in edacc if r["cond"] == "clean"
        ],
        "finding": None,
    }

    # Brand finding: product hints do not list manufacturers.
    b_prod = slices["brand_clean_product"]
    b_brands = slices["brand_clean_brands"]
    b_none = slices["brand_clean_none"]
    report["finding"] = {
        "product_hints_omit_brands": True,
        "clean_brand_acc_none": b_none["brand_acc"],
        "clean_brand_acc_product_hint": b_prod["brand_acc"],
        "clean_brand_acc_brand_hint": b_brands["brand_acc"],
        "noisy_brand_acc_product_hint": slices["brand_noisy_product"]["brand_acc"],
        "noisy_brand_acc_brand_hint": slices["brand_noisy_brands"]["brand_acc"],
        "note": "transcriptionHints() takes checklist + item names only. Manufacturer names are never in the Whisper prompt unless they are the marker name.",
    }

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "watch2-stt.json").write_text(json.dumps(report | {"rows": rows}, indent=2)[:1_000_000])

    md = [
        "# Watch 2 — Survey STT robustness",
        "",
        "Spend **$0**. No Groq/OpenAI key. Local supabase not running. Engine: **whisper.cpp small** (same Whisper family as Groq `whisper-large-v3-turbo`). OpenAI `gpt-4o-mini-transcribe` was not called.",
        "",
        "## Groq vs OpenAI (product contract, not live A/B)",
        "",
        "| | Groq | OpenAI |",
        "| --- | --- | --- |",
        "| Model | `whisper-large-v3-turbo` | `gpt-4o-mini-transcribe` |",
        "| Price | 12 µs/s (~$0.00072/min) | 50 µs/s (~$0.003/min) |",
        "| Form | file + json + T=0 + same prompt | same |",
        "| Routing | default when Groq key exists | `SURVEY_AGENT_STT=openai` or Groq missing |",
        "",
        f"OpenAI is **{groq_openai['price_ratio_openai_over_groq']}×** Groq per second. Quality delta on these clips: **not measured** (blocked).",
        "",
        "## Brand-name word error (espeak-ng stand-in speech)",
        "",
        "| Hint | Set | n | WER | brand acc | tag acc |",
        "| --- | --- | --- | --- | --- | --- |",
        f"| none | clean brands | {b_none['n']} | {b_none['wer']} | **{b_none['brand_acc']}** | {b_none['tag_acc']} |",
        f"| product (item names, no manufacturers) | clean brands | {b_prod['n']} | {b_prod['wer']} | **{b_prod['brand_acc']}** | {b_prod['tag_acc']} |",
        f"| product + manufacturers | clean brands | {b_brands['n']} | {b_brands['wer']} | **{b_brands['brand_acc']}** | {b_brands['tag_acc']} |",
        f"| product | noisy brands | {slices['brand_noisy_product']['n']} | {slices['brand_noisy_product']['wer']} | **{slices['brand_noisy_product']['brand_acc']}** | {slices['brand_noisy_product']['tag_acc']} |",
        f"| product + manufacturers | noisy brands | {slices['brand_noisy_brands']['n']} | {slices['brand_noisy_brands']['wer']} | **{slices['brand_noisy_brands']['brand_acc']}** | {slices['brand_noisy_brands']['tag_acc']} |",
        "",
        "Per brand (all conds × hints):",
        "",
        "| Brand | hits | none | product hint | brand hint |",
        "| --- | --- | --- | --- | --- |",
    ]
    for name, stats in by_brand.items():
        h = stats["by_hint"]
        def acc(k):
            s = h.get(k, {"n": 0, "hit": 0})
            return f"{s['hit']}/{s['n']}"
        md.append(f"| {name} | {stats['hit']}/{stats['n']} | {acc('none')} | {acc('product')} | {acc('brands')} |")

    md += [
        "",
        "## Numbers and units",
        "",
        f"- Clean + product hint: **{slices['unit_clean_product']['unit_acc']}** unit fields, WER {slices['unit_clean_product']['wer']}",
        f"- Noisy + product hint: **{slices['unit_noisy_product']['unit_acc']}** unit fields, WER {slices['unit_noisy_product']['wer']}",
        "",
        "## Accents (real EdAcc, 6 speakers × 4 mixes, prior whisper.cpp small JSONL)",
        "",
        f"- No hint: WER {slices['edacc_small_none']['wer']}, tag acc **{slices['edacc_small_none']['tag_acc']}** (n={slices['edacc_small_none']['n']})",
        f"- Product hint: WER {slices['edacc_small_product']['wer']}, tag acc **{slices['edacc_small_product']['tag_acc']}** (n={slices['edacc_small_product']['n']})",
        "",
        "## Long pauses (Survey speech gate `endSilenceMs=1100` + turn joiner `graceMs=1400`)",
        "",
        "| Clip | gate events | clips cut | hyp |",
        "| --- | --- | --- | --- |",
    ]
    for p in pause_rows:
        md.append(
            f"| {md_escape(p['label'])} | {','.join(p['gate_events'])} | {p['gate_clips']} | {md_escape(p['hyp'])[:80]} |"
        )
    md += [
        "",
        "A 2 s mid-utterance pause already cuts a clip (gate 1.1 s). Joiner still has 1.4 s to glue the next clip onto the same turn. A 3 s pause (~2.5 s quiet after the cut) starts a **new** turn, so “D-117 … lock installed yes” can become two Talk turns.",
        "",
        "## Clean samples (brands + units)",
        "",
        "| id | hint | brand? | unit? | hyp |",
        "| --- | --- | --- | --- | --- |",
    ]
    for r in rows:
        if r["cond"] != "clean":
            continue
        md.append(
            f"| {r['id']} | {r['hint']} | {r['brand_ok']} | {r['unit_ok']} | {md_escape(r['hyp'])[:90]} |"
        )
    md += [
        "",
        "## Local-stack check",
        "",
        "- `127.0.0.1:54321` not up",
        "- `.env` has no Groq/OpenAI key names",
        "- Vault testers not used",
        "- Live spend this probe: **$0**",
    ]
    (OUT / "watch2-stt.md").write_text("\n".join(md) + "\n")

    html = f"""<!doctype html>
<meta charset="utf-8">
<title>Audit-AI watch 2 — Survey STT robustness</title>
<style>
  body {{ font: 16px/1.4 system-ui, sans-serif; max-width: 1200px; margin: 24px auto; color: #111; }}
  h1 {{ font-size: 22px; }}
  table {{ border-collapse: collapse; width: 100%; margin: 12px 0 24px; }}
  th, td {{ border: 1px solid #ccc; padding: 6px 8px; text-align: left; font-size: 13px; vertical-align: top; }}
  th {{ background: #f4f4f4; }}
  .bad {{ color: #b00; font-weight: 600; }}
  .ok {{ color: #0a5; font-weight: 600; }}
</style>
<h1>Watch 2 — Survey STT robustness (spend $0)</h1>
<p>whisper.cpp small stand-in. Groq and OpenAI not called. Brand speech is espeak-ng. Accents are real EdAcc.</p>
<table>
  <tr><th>Slice</th><th>n</th><th>WER</th><th>brand acc</th><th>tag/unit</th></tr>
  <tr><td>Brands clean, no hint</td><td>{b_none['n']}</td><td>{b_none['wer']}</td><td>{b_none['brand_acc']}</td><td>{b_none['tag_acc']}</td></tr>
  <tr><td>Brands clean, product hint (no manufacturers)</td><td>{b_prod['n']}</td><td>{b_prod['wer']}</td><td class="bad">{b_prod['brand_acc']}</td><td>{b_prod['tag_acc']}</td></tr>
  <tr><td>Brands clean, + manufacturer hint</td><td>{b_brands['n']}</td><td>{b_brands['wer']}</td><td>{b_brands['brand_acc']}</td><td>{b_brands['tag_acc']}</td></tr>
  <tr><td>Units clean, product hint</td><td>{slices['unit_clean_product']['n']}</td><td>{slices['unit_clean_product']['wer']}</td><td>—</td><td>{slices['unit_clean_product']['unit_acc']}</td></tr>
  <tr><td>EdAcc small, product hint</td><td>{slices['edacc_small_product']['n']}</td><td>{slices['edacc_small_product']['wer']}</td><td>—</td><td>{slices['edacc_small_product']['tag_acc']}</td></tr>
</table>
<p>OpenAI STT is {groq_openai['price_ratio_openai_over_groq']}× Groq per second on the product price table. Live A/B blocked.</p>
"""
    (OUT / "watch2-stt.html").write_text(html)
    print(json.dumps({"slices": slices, "by_brand": by_brand, "pause": [
        {k: p[k] for k in ("label", "gate_clips", "gate_events", "hyp")} for p in pause_rows
    ]}, indent=2))


if __name__ == "__main__":
    main()
