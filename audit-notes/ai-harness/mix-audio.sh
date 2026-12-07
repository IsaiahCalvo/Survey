#!/usr/bin/env bash
# Mix each clean clip with generator hum and hammer blows using ffmpeg.
# SNR is speech-over-noise in dB. 16 kHz mono.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
CLEAN="${1:-$ROOT/results/clips}"
OUT="${2:-$ROOT/results/clips}"
mkdir -p "$OUT"

gen="$OUT/_noise_generator.wav"
ham="$OUT/_noise_hammer.wav"

# Generator: 60 Hz hum + brown noise.
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "sine=frequency=60:sample_rate=16000:duration=12" \
  -f lavfi -i "anoisesrc=color=brown:sample_rate=16000:duration=12:seed=7" \
  -filter_complex "[0]volume=0.7[a];[1]volume=0.5[b];[a][b]amix=inputs=2:duration=longest:normalize=0,aformat=sample_fmts=s16:channel_layouts=mono" \
  "$gen"

# Hammer: pink noise plus a 90 Hz bang every 0.45 s (comma in mod() must be escaped).
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "anoisesrc=color=pink:sample_rate=16000:duration=12:seed=11" \
  -f lavfi -i "aevalsrc=sin(2*PI*90*t)*exp(-18*mod(t\,0.45)):s=16000:d=12" \
  -filter_complex "[0]volume=0.25[a];[1]volume=0.9[b];[a][b]amix=inputs=2:duration=longest:normalize=0,aformat=sample_fmts=s16:channel_layouts=mono" \
  "$ham"

# volume = speech/noise ≈ 10^(-SNR/20) for the noise input when both are similar RMS.
# 10 dB → 0.316; 5 dB → 0.562.
mix_one() {
  local src="$1" kind="$2" snr="$3" dest="$4" noise="$5" vol="$6"
  ffmpeg -y -hide_banner -loglevel error -i "$src" -i "$noise" -filter_complex \
    "[0]aformat=sample_rates=16000:channel_layouts=mono[s]; \
     [1]aformat=sample_rates=16000:channel_layouts=mono,volume=${vol}[n]; \
     [s][n]amix=inputs=2:duration=first:dropout_transition=0:normalize=0" \
    "$dest"
}

n=0
for src in "$CLEAN"/*_clean.wav; do
  [ -f "$src" ] || continue
  base="$(basename "$src" _clean.wav)"
  mix_one "$src" generator 10 "$OUT/${base}_generator10.wav" "$gen" 0.316
  mix_one "$src" generator 5 "$OUT/${base}_generator5.wav" "$gen" 0.562
  mix_one "$src" hammer 10 "$OUT/${base}_hammer10.wav" "$ham" 0.316
  n=$((n + 4)) # clean already present
done

echo "mixed $n noisy clips into $OUT"
