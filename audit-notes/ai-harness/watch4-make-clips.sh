#!/usr/bin/env bash
# Watch 4 probe 1: 10 made-up construction clips (espeak-ng + jobsite noise).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$ROOT/results/watch4-clips"
mkdir -p "$OUT"
cd "$OUT"

# id|voice|gold
clips=(
  "c01|en-us|Pull Cat6A to the IDF on level 2."
  "c02|en-gb|Camera CAM-2-14 is mounted on the mullion."
  "c03|en-us|D-117 lock installed yes."
  "c04|en-GB-scotland|Confirm power at door D-117."
  "c05|en-029|CAM-2-14 on the west mullion is aimed."
  "c06|en-us|The Cat6A run in the IDF is labeled CAM-2-14."
  "c07|en-gb|The mullion at Door 4.2 is cracked."
  "c08|en-us|310H-R1409 reader is kind of loose."
  "c09|de|Need to replace the lock at Door 4.2."
  "c10|en-us|VAV-12 on floor 2 is noisy."
)

for row in "${clips[@]}"; do
  IFS='|' read -r id voice gold <<<"$row"
  espeak-ng -v "$voice" -s 145 -w "${id}_raw.wav" "$gold"
  ffmpeg -y -hide_banner -loglevel error -i "${id}_raw.wav" \
    -ac 1 -ar 16000 -c:a pcm_s16le "${id}_clean.wav"
done

# Jobsite noise on c03 (generator) and c08 (hammer), plus mix of c01.
"$ROOT/mix-audio.sh" "$OUT" "$OUT" >/dev/null
# Keep a named jobsite pair for the 10-clip set:
cp -f c03_generator10.wav c03_jobsite.wav
cp -f c08_hammer10.wav c08_jobsite.wav
cp -f c01_generator5.wav c01_jobsite.wav

python3 - <<'PY'
import json, wave, contextlib
from pathlib import Path
out = Path('.')
rows = []
meta = [
  ("c01","en-us","Pull Cat6A to the IDF on level 2.","c01_jobsite.wav",["Cat6A","IDF"],"jobsite 5 dB generator"),
  ("c02","en-gb","Camera CAM-2-14 is mounted on the mullion.","c02_clean.wav",["CAM-2-14","mullion"],"GB accent"),
  ("c03","en-us","D-117 lock installed yes.","c03_jobsite.wav",["D-117"],"jobsite 10 dB generator"),
  ("c04","en-GB-scotland","Confirm power at door D-117.","c04_clean.wav",["D-117"],"Scottish accent"),
  ("c05","en-029","CAM-2-14 on the west mullion is aimed.","c05_clean.wav",["CAM-2-14","mullion"],"Caribbean accent"),
  ("c06","en-us","The Cat6A run in the IDF is labeled CAM-2-14.","c06_clean.wav",["Cat6A","IDF","CAM-2-14"],"trade terms + tag"),
  ("c07","en-gb","The mullion at Door 4.2 is cracked.","c07_clean.wav",["mullion","Door 4.2"],"GB accent"),
  ("c08","en-us","310H-R1409 reader is kind of loose.","c08_jobsite.wav",["310H-R1409"],"jobsite 10 dB hammer"),
  ("c09","en-german-2","Need to replace the lock at Door 4.2.","c09_clean.wav",["Door 4.2"],"German-English accent"),
  ("c10","en-us","VAV-12 on floor 2 is noisy.","c10_clean.wav",["VAV-12"],"US"),
]
for cid, voice, gold, wav, tags, note in meta:
    p = Path(wav)
    with contextlib.closing(wave.open(str(p))) as w:
        dur = w.getnframes() / float(w.getframerate())
    rows.append({"id": cid, "voice": voice, "gold": gold, "wav": str(p.resolve()), "sec": round(dur, 2), "tags": tags, "note": note})
Path("clips.json").write_text(json.dumps({"clips": rows}, indent=2))
print("wrote", len(rows), "clips, total sec", round(sum(r["sec"] for r in rows), 2))
PY
ls -la c0*_clean.wav c0*_jobsite.wav clips.json
