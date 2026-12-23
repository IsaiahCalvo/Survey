// Puts every gesture on one page and scores what the page did. `put` moves the
// fingers (run.mjs: on an iPhone), `heard` waits for the page's next line.
import { checks, gestures, score, setStep, trial } from "./gestures.mjs";

// The shortest step the phone plays at its own pace: the page must hear the
// finger for as long as it moved, and hear it on the way.
async function keptStep({ name, at, put, heard }) {
  const tries = [];
  for (const step of [16, 24, 34, 50, 80, 160, 480]) {
    setStep(step);
    await put([trial(at)]);
    const line = await heard("fingers", 20000);
    const took = line ? line.touches.at(-1)[0] : 0;
    const moves = line ? line.touches.filter((t) => t[1] === "move").length : 0;
    // How far the finger strayed from its plan, in points.
    const off = line ? Math.max(...line.touches.map(([ms, , [finger]]) => (finger ? Math.abs(at.y + 100 - Math.min(200, Math.max(0, ((ms - 100) * 200) / 480)) - finger[2]) : 0))) : null;
    tries.push({ step, took, moves, off });
    console.log(`${name} | steps of ${step} ms | the finger took ${Math.round(took)} of 580 ms, ${moves} moves, at most ${Math.round(off)} points off its plan`);
    if (Math.abs(took - 580) < 60 && moves >= 12) return step;
  }
  return tries.sort((a, b) => Math.abs(a.took - 580) - Math.abs(b.took - 580))[0].step;
}

export async function walk({ name, at, put, heard, plain }) {
  const rows = [];
  if (plain) setStep(await keptStep({ name, at, put, heard }));
  for (const gesture of gestures(at)) {
    if (plain && gesture.app) continue;
    await put(gesture.fingers);
    const line = await heard("fingers", 20000);
    const got = line ? score(line, Math.max(...gesture.fingers.map((f) => f.at(-1)[0]))) : { missing: true };
    const wants = line && gesture.target ? checks[gesture.target](got) : {};
    rows.push({ on: name, gesture: gesture.name, target: gesture.target || null, got, wants, raw: line });
    const missed = Object.keys(wants).filter((want) => !wants[want]);
    console.log(`${name} | ${gesture.name} | ${!gesture.target ? "-" : !line ? "NOT HEARD" : missed.length ? `MISS: ${missed.join("; ")}` : "ok"} | ${JSON.stringify(got)}`);
  }
  return rows;
}
