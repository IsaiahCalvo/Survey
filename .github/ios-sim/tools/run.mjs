// The every-tool walk (tools.mjs) on a test phone.
//
//   UDID=... OUT=... node run.mjs iphone <app address>   Safari on a simulator, WebDriverAgent up
//   OUT=... node run.mjs android [app address]           the app on an emulator, already open
//
// The page is asked through wire.js, which the test server puts into it. With
// DEVTOOLS set (its address), an Android page is asked through its debugger.
// APP_ID: an installed Android app; its recorder, camera and photos are tried too.
// PDF: a file to open from Home first. WORD: a word that stands in the document.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { walk } from "./tools.mjs";

const [, , phone, address] = process.argv;
const { UDID, OUT = "/tmp", WDA = "http://127.0.0.1:8100", DEVTOOLS, APP_ID } = process.env;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
mkdirSync(OUT, { recursive: true });

/** Runs code in the page and gives back its answer. */
let run;
if (DEVTOOLS) {
  const page = (await (await fetch(`${DEVTOOLS}/json`)).json()).find((one) => one.type === "page");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, failed) => { socket.onopen = done; socket.onerror = failed; });
  const waiting = new Map();
  socket.onmessage = ({ data }) => { const { id, result } = JSON.parse(data); waiting.get(id)?.(result); waiting.delete(id); };
  let last = 0;
  run = async (expression) => {
    last += 1;
    const id = last;
    const answer = await Promise.race([
      new Promise((done) => { waiting.set(id, done); socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true } })); }),
      wait(60000).then(() => { throw new Error("the page did not answer"); }),
    ]);
    if (answer?.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? "the page failed");
    return answer?.result?.value ?? null;
  };
} else {
  let asked = null;
  let listening = null;
  const offer = () => {
    if (!asked || !listening) return;
    listening.end(JSON.stringify({ id: asked.id, code: asked.code }));
    listening = null;
  };
  createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.url === "/ask") {
      listening?.writeHead(204).end();
      listening = res;
      return offer();
    }
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      res.end("ok");
      if (!body) return;
      const said = JSON.parse(body);
      if (said.id !== asked?.id) return;
      const { done, failed } = asked;
      asked = null;
      if ("error" in said) failed(new Error(said.error)); else done(said.value);
    });
  }).listen(4198, "127.0.0.1");
  let last = 0;
  run = (code) => new Promise((done, failed) => {
    last += 1;
    const id = last;
    // A page that was just opened again drops what it was asked: ask it anew.
    const again = setInterval(offer, 8000);
    const end = setTimeout(() => { asked = null; clearInterval(again); failed(new Error("the page did not answer")); }, 60000);
    const settle = (what) => (value) => { clearInterval(again); clearTimeout(end); what(value); };
    asked = { id, code, done: settle(done), failed: settle(failed) };
    offer();
  });
}

const picture = (name, file, args) => { try { writeFileSync(`${OUT}/${name}.png`, execFileSync(file, args, { maxBuffer: 3e7 })); } catch { /* a picture is only a help */ } };
/** The finger, in the screen's own points: tap, drag, type, shot. */
let hand;
if (phone === "iphone") {
  const ask = async (path, body) => {
    const answer = await fetch(WDA + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
    const { value, sessionId } = await answer.json();
    if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
    return { value, sessionId };
  };
  const { sessionId } = await ask("/session", { capabilities: { alwaysMatch: { bundleId: "com.apple.mobilesafari", forceAppLaunch: false, shouldWaitForQuiescence: false, waitForIdleTimeout: 0 } } });
  const session = `/session/${sessionId}`;
  await ask(`${session}/appium/settings`, { settings: { waitForIdleTimeout: 0, animationCoolOffTimeout: 0 } });
  const put = (points) => ask(`${session}/actions`, {
    actions: [{
      type: "pointer",
      id: "finger1",
      parameters: { pointerType: "touch" },
      actions: [
        { type: "pointerMove", duration: 0, x: points[0][1], y: points[0][2] },
        { type: "pointerDown", button: 0 },
        ...points.slice(1).map(([ms, x, y], i) => ({ type: "pointerMove", duration: ms - points[i][0], x, y })),
        { type: "pointerUp", button: 0 },
      ],
    }],
  });
  hand = {
    scale: 1,
    tap: ([x, y]) => put([[0, x, y], [60, x, y]]),
    drag: ([a, b], ms) => put([...Array.from({ length: 13 }, (_, i) => [(ms * i) / 12, a[0] + ((b[0] - a[0]) * i) / 12, a[1] + ((b[1] - a[1]) * i) / 12]), [ms + 80, ...b]]),
    type: (text) => ask(`${session}/wda/keys`, { value: [...text] }),
    shot: (name) => { try { execFileSync("xcrun", ["simctl", "io", UDID, "screenshot", `${OUT}/${name}.png`], { stdio: "ignore" }); } catch { /* a picture is only a help */ } },
    // Safari's one-time tip lies over the page.
    clear: async () => { const { value } = await ask(`${session}/element`, { using: "accessibility id", value: "Close" }); await ask(`${session}/element/${value.ELEMENT}/click`, {}); },
  };
  execFileSync("xcrun", ["simctl", "openurl", UDID, address]);
} else {
  const adb = (...args) => execFileSync("adb", ["shell", ...args], { encoding: "utf8" });
  /** Presses a button outside the page: the phone's own windows. */
  const outside = async (wanted, ms) => {
    let seen = "";
    for (const end = Date.now() + ms; Date.now() < end; await wait(700)) {
      try { adb("uiautomator", "dump", "/sdcard/window.xml"); seen = adb("cat", "/sdcard/window.xml"); } catch { continue; }
      for (const [node] of seen.matchAll(/<node [^>]*>/g)) {
        const said = (key) => node.match(new RegExp(` ${key}="([^"]*)"`))?.[1] ?? "";
        if (said("package") === APP_ID || !["text", "content-desc", "resource-id"].some((key) => said(key) && wanted.test(said(key)))) continue;
        const [x0, y0, x1, y1] = said("bounds").match(/\d+/g).map(Number);
        if (x1 <= x0 || y1 <= y0) continue;
        adb("input", "tap", Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2));
        await wait(1200);
        return;
      }
    }
    throw new Error(`the phone never showed ${wanted}: ${[...new Set([...seen.matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]))].join(", ").slice(0, 200)}`);
  };
  hand = {
    scale: null, // the page knows it
    oldEngine: true,
    tap: ([x, y]) => adb("input", "tap", x, y),
    drag: ([a, b], ms) => adb("input", "swipe", ...a, ...b, ms),
    type: (text) => adb("input", "text", `'${text.replaceAll(" ", "%s")}'`),
    shot: (name) => picture(name, "adb", ["exec-out", "screencap", "-p"]),
    // "Quickstep isn't responding": a slow test phone's own Home screen, over the app.
    clear: () => outside(/^Wait$/, 15000),
  };
  if (APP_ID) {
    // A picture among the phone's own, to pick.
    try {
      adb("sh", "-c", "'mkdir -p /sdcard/Pictures && screencap -p > \"/sdcard/Pictures/Site photo.png\"'");
      adb("am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file:///sdcard/Pictures/Site%20photo.png");
    } catch (error) { console.log(`no picture to pick: ${String(error).slice(0, 200)}`); }
    hand.outside = outside;
  }
  if (!DEVTOOLS) execFileSync("adb", ["reverse", "tcp:4198", "tcp:4198"]);
  if (address) await run(`setTimeout(() => location.assign(${JSON.stringify(address)}), 100)`);
  await wait(3000);
}

// The page is ready when its tools stand and the first page is drawn.
const ready = `(() => {
  const words = (el) => el.getAttribute("aria-label") || el.textContent.trim();
  const button = (name) => [...document.querySelectorAll("button, a, [role=button]")].find((el) => name.test(words(el)) && el.getClientRects().length);
  button(/^Continue without an account$/)?.click();
  return Boolean(button(/^Pan( tool)?$/) && document.querySelector(".survey-pdfjs-page-canvas"));
})()`;
if (process.env.PDF) {
  const words = readFileSync(process.env.PDF).toString("base64");
  const open = `(() => {
    [...document.querySelectorAll("button")].find((el) => /^Continue without an account$/.test(el.textContent.trim()))?.click();
    const input = document.querySelector('input[type=file][accept*="pdf"]');
    if (!input) return false;
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob("${words}"), (c) => c.charCodeAt(0))], "Every tool.pdf", { type: "application/pdf" }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`;
  for (let i = 0; i < 60 && !(await run(open)); i += 1) await wait(1000);
}
let stands = false;
for (const end = Date.now() + 180000; !stands && Date.now() < end; await wait(1000)) stands = await run(ready).catch(() => false);
hand.shot("tools-open");
if (!stands) { console.log("MISS | the app | its document never opened"); process.exit(1); }
await wait(4000);

// One tap says how far the page sits from the top of the glass.
await run(readFileSync(new URL("./page.js", import.meta.url), "utf8"));
const [wide, high, ratio] = await run("toolsWalk.size()");
const scale = hand.scale ?? ratio;
let shift = null;
for (let i = 0; i < 4 && !shift; i += 1) {
  await run("toolsWalk.listen()");
  const at = [Math.round(wide / 2) * scale, Math.round(high / 2) * scale];
  await hand.tap(at.map(Math.round));
  await wait(1200);
  const felt = await run("window.toolsTap");
  if (felt) shift = [at[0] - felt[0] * scale, at[1] - felt[1] * scale];
  else await hand.clear().catch((error) => console.log(`no tip to close: ${String(error).slice(0, 160)}`));
}
if (!shift) { hand.shot("tools-no-tap"); console.log("MISS | the app | no finger reached the page"); process.exit(1); }
console.log(`${phone} | page ${wide} by ${high} at ${ratio}, starts at ${JSON.stringify(shift.map(Math.round))}`);
const glass = ([x, y]) => [Math.round(x * scale + shift[0]), Math.round(y * scale + shift[1])];

const rows = await walk({
  run,
  tap: (at) => hand.tap(glass(at)),
  drag: (points, ms = 400) => hand.drag(points.map(glass), ms),
  type: hand.type,
  shot: hand.shot,
  wait,
  outside: hand.outside,
  oldEngine: hand.oldEngine,
  // Expo Go has nowhere to keep a new photo: its button leads to the phone's own.
  camera: APP_ID !== "host.exp.exponent",
}, { only: process.env.ONLY, word: process.env.WORD });
const missed = rows.filter((row) => !row.ok);
writeFileSync(`${OUT}/tools.json`, JSON.stringify(rows, null, 2));
console.log(`${phone} | ${rows.length - missed.length} of ${rows.length} work with a finger`);
process.exit(missed.length ? 1 : 0);
