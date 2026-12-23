// Puts every gesture on one page and scores what the page did. `put` moves the
// fingers (run.mjs: on an iPhone), `heard` waits for the page's next line.
import { checks, gestures, score } from "./gestures.mjs";

export async function walk({ name, at, put, heard, plain }) {
  const rows = [];
  for (const gesture of gestures(at)) {
    if (plain && gesture.app) continue;
    await put(gesture.fingers);
    const line = await heard("fingers", 20000);
    const got = line ? score(line) : { missing: true };
    const wants = line && gesture.target ? checks[gesture.target](got) : {};
    rows.push({ on: name, gesture: gesture.name, target: gesture.target || null, got, wants, raw: line });
    const missed = Object.keys(wants).filter((want) => !wants[want]);
    console.log(`${name} | ${gesture.name} | ${!gesture.target ? "-" : !line ? "NOT HEARD" : missed.length ? `MISS: ${missed.join("; ")}` : "ok"} | ${JSON.stringify(got)}`);
  }
  return rows;
}
