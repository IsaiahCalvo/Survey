// Two real fingers on the iPhone simulator. Maestro can't pinch, so this asks
// Apple's own test runner (WebDriverAgent, the piece Appium uses) to put both
// fingers down, on a plain page the iPhone scrolls by itself and then on the
// app's page. Pages say what they did through page.js; gestures.mjs scores it.
//
//   UDID=... MEASURE_LOG=... OUT=... node run.mjs <app address>
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { walk } from "./walk.mjs";

const { UDID, MEASURE_LOG, OUT, WDA = "http://127.0.0.1:8100" } = process.env;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const simctl = (...args) => execFileSync("xcrun", ["simctl", ...args], { stdio: ["ignore", "pipe", "pipe"] });
const picture = (name) => { try { simctl("io", UDID, "screenshot", `${OUT}/${name}.png`); } catch { /* a picture is only a help */ } };

const plain = createServer((req, res) => {
  if (req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    return req.on("end", () => { appendFileSync(MEASURE_LOG, `${body}\n`); res.end("ok"); });
  }
  const script = req.url === "/fingers.js";
  res.writeHead(200, { "Content-Type": script ? "text/javascript" : "text/html; charset=utf-8" });
  return res.end(readFileSync(new URL(script ? "./page.js" : "./plain.html", import.meta.url)));
}).listen(4199, "127.0.0.1");

const ask = async (method, path, body) => {
  const answer = await fetch(WDA + path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(120000) });
  const { value, sessionId } = await answer.json();
  if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
  return { value, sessionId };
};

let lines = 0;
const newLines = () => {
  const all = existsSync(MEASURE_LOG) ? readFileSync(MEASURE_LOG, "utf8").split("\n").filter(Boolean) : [];
  const fresh = all.slice(lines);
  return fresh.map((line) => JSON.parse(line));
};
const heard = async (kind, ms) => {
  for (const until = Date.now() + ms; Date.now() < until; await wait(200)) {
    const fresh = newLines();
    const at = fresh.findIndex((line) => line.kind === kind);
    if (at < 0) continue;
    lines += at + 1;
    return fresh[at];
  }
  return null;
};

simctl("launch", UDID, "com.apple.mobilesafari");
const { sessionId } = await ask("POST", "/session", { capabilities: { alwaysMatch: { bundleId: "com.apple.mobilesafari", forceAppLaunch: false, shouldWaitForQuiescence: false, waitForIdleTimeout: 0 } } });
const session = `/session/${sessionId}`;
await ask("POST", `${session}/appium/settings`, { settings: { waitForIdleTimeout: 0, animationCoolOffTimeout: 0 } });

// WebDriver's way to say it: every finger is a pointer with its own timed moves.
const put = (fingers, shift) => ask("POST", `${session}/actions`, {
  actions: fingers.map((points, i) => {
    const spot = ([, x, y]) => ({ x: x + shift.x, y: y + shift.y });
    const actions = [];
    if (points[0][0]) actions.push({ type: "pause", duration: points[0][0] });
    actions.push({ type: "pointerMove", duration: 0, ...spot(points[0]) }, { type: "pointerDown", button: 0 });
    points.slice(1).forEach((point, n) => actions.push({ type: "pointerMove", duration: point[0] - points[n][0], ...spot(point) }));
    actions.push({ type: "pointerUp", button: 0 });
    return { type: "pointer", id: `finger${i + 1}`, parameters: { pointerType: "touch" }, actions };
  }),
});

const rows = [];
// TEMPORARY (KAL-986): the same pinches with one thing changed at a time.
// Which part of the page costs the time: one big part taken away at a time.
// Four passes each, in turn and in changing order, so a slow spell of the Mac
// falls on all of them. The iPhone's own page shows the Mac's own stalls. The
// rule, set before the run: a part counts only if the worst frame without it
// beats today's page in at least 3 of 4 rounds and by 30% on average. Whatever
// comes of it then needs its own run.
const kinds = [
  ["today", ""],
  ["no plan picture", ".survey-pdfjs-page-canvas,.survey-pdfjs-detail-tile{visibility:hidden!important}"],
  ["no marks layers", ".survey-pdfjs-page-div>div:not(:has(.survey-pdfjs-detail-tile)){display:none!important}"],
  ["no bars", ".mobile-pdf-dock,.pinned-dock-shell,.mobile-pdf-properties-stack{visibility:hidden!important}"],
  ["iPhone's own", null],
];
const styles = Object.fromEntries([0, 1, 2, 3].flatMap((round) => kinds.map((_, i) => {
  const [name, css] = kinds[(i + round) % kinds.length];
  return [`${name} #${round + 1}`, css];
})));
const probe = process.env.PROBE;
const probes = ({ x, y }) => [["1 to 2", 80, 160], ["2 to 3", 80, 120], ["3 to 2", 120, 80], ["2 to 1.1", 145, 80], ["1.1 to 2", 80, 145], ["2 to 3 again", 80, 120]].map(([name, a, b]) => {
  const steps = Array.from({ length: 13 }, (_, i) => [i * 50, (a + ((b - a) * i) / 12) * 0.7]).concat([[800, b * 0.7]]);
  return { name, fingers: [steps.map(([t, d]) => [t, x - d, y - d]), steps.map(([t, d]) => [t, x + d, y + d])] };
});
// The app twice: a build machine stalls now and then, and one bad frame spoils a score.
for (const [name, address] of probe
  ? Object.entries(styles).map(([name, css]) => [name, css === null ? "http://127.0.0.1:4199/" : `${process.argv[2]}&fingersCss=${encodeURIComponent(css)}`])
  : [["iPhone's own", "http://127.0.0.1:4199/"], ["app", process.argv[2]], ["app again", process.argv[2]]]) {
  lines += newLines().length;
  let ready = null;
  for (let i = 0; i < 3 && !ready; i += 1) {
    try { simctl("openurl", UDID, address); } catch (error) { console.log(`openurl: ${String(error).slice(0, 200)}`); }
    ready = await heard("ready", 120000);
  }
  picture(`${name}-ready`);
  if (!ready) { console.log(`${name} | the page never opened`); continue; }
  console.log(`${name} | ready | ${JSON.stringify(ready)}`);
  // One tap says how far the page sits from the top of the glass.
  let shift = null;
  for (let i = 0; i < 4 && !shift; i += 1) {
    await put([[[0, 200, 420], [60, 200, 420]]], { x: 0, y: 0 });
    const tap = await heard("fingers", 6000);
    const [, x, y] = tap?.touches[0][2][0] || [];
    if (tap) shift = { x: 200 - x, y: 420 - y };
    // Safari's one-time tip lies over the page.
    else try { await ask("POST", `${session}/element/${(await ask("POST", `${session}/element`, { using: "accessibility id", value: "Close" })).value.ELEMENT}/click`, {}); } catch (error) { console.log(`no tip to close: ${String(error).slice(0, 160)}`); }
  }
  if (!shift) { picture(`${name}-no-tap`); console.log(`${name} | no finger reached the page`); continue; }
  const at = { x: Math.round(ready.size[0] / 2), y: Math.round(ready.size[1] / 2) };
  console.log(`${name} | fingers at ${JSON.stringify(at)}, page starts at ${JSON.stringify(shift)}`);
  if (probe) {
    for (const { name: pinch, fingers } of probes(at)) {
      await put(fingers, shift);
      const line = await heard("fingers", 20000);
      if (!line) { console.log(`${name} | ${pinch} | NOT HEARD`); continue; }
      const gaps = line.frames.slice(1).map((f, i) => [Math.round(line.frames[i][0]), Math.round(f[0] - line.frames[i][0]), Math.round(f[3])]).filter(([, ms]) => ms > 40);
      console.log(`${name} | ${pinch} | up at ${Math.round(line.touches.find((t) => t[1] === "end")[0])} | gaps ${gaps.map(([from, ms, w]) => `${from}+${ms}(w${w})`).join(" ")} | jobs ${line.jobs.map(([kind, from, ms]) => `${kind} ${from}+${ms}`).join(" ")} | ${JSON.stringify(line.drawn)}`);
      rows.push({ on: name, gesture: pinch, raw: line });
    }
    continue;
  }
  rows.push(...await walk({ name, at, heard, plain: name === "iPhone's own", put: (fingers) => put(fingers, shift) }));
  picture(`${name}-end`);
}
plain.close();
writeFileSync(`${OUT}/fingers.json`, JSON.stringify(rows));
// The whole record goes in the log too: the log can be read where files can't.
// Wait for each line: leaving the script drops what the pipe still holds.
for (const { on, gesture, raw } of rows) await new Promise((done) => process.stdout.write(`RAW ${JSON.stringify({ on, gesture, ...raw })}\n`, done));
process.exit(rows.some((row) => probe || row.on === "app") ? 0 : 1);
