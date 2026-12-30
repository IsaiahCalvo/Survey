// Every tool of the phone apps, one after the other, with a finger. The page
// says what each one did (page.js); run.mjs moves the finger, on an iPhone or an
// Android phone. Survey and Walkthru run the same walk, on an open document.
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("./page.js", import.meta.url), "utf8");
const exact = (name) => `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
// Tools that take one press per corner, and end on a second press of the last.
const CORNERS = /^(Polyline|Polygon|Area|Wall area|Perimeter|Volume|Angle|Polylength|Path|Curve)\b/;
// Not a drawing tool: a window, or a step of its own below.
const OWN_STEP = /^(Page scale|Ruler|Eraser|Partial Eraser|Image|Audio note|Signature|Stamp|Hyperlink|Link|Page comment|Note|Copy area.*|Lasso.*|Redact area)$/;
const GROUPS = ["Draw", "Shapes", "Text", "Measure", "Insert"];

export async function walk(hand, { only, word = "Page" } = {}) {
  const { run, tap, drag, type, shot, wait } = hand;
  await run(PAGE);
  const ask = (code) => run(`window.toolsWalk.${code}`);
  const rows = [];
  const fail = (why) => { throw new Error(why); };
  const until = async (look, why, ms = 8000) => {
    for (const end = Date.now() + ms; ; await wait(200)) {
      const got = await look();
      if (got) return got;
      if (Date.now() > end) fail(why);
    }
  };
  const find = (name, last = false) => ask(`find(${JSON.stringify(name)}, ${last})`);
  const press = async (name, last) => {
    await until(() => find(name, last), `no button "${name}"`);
    // Read its place again: the strip may still have been scrolling to it.
    await wait(250);
    const found = await until(() => find(name, last), `no button "${name}"`);
    await tap(found.at);
    await wait(450);
    return found;
  };
  const marks = () => ask("marks()");
  const count = async () => Object.keys(await marks()).length;
  const pick = async (group, tool) => {
    if (!(await find(exact(tool)))) await press(exact(group));
    await press(exact(tool), true);
  };
  /** A tool's gesture leaves new marks on the page. */
  const adds = async (act, more = 1) => {
    const before = await marks();
    await act();
    return until(async () => {
      const fresh = Object.keys(await marks()).filter((id) => !(id in before));
      return fresh.length >= more && fresh;
    }, "nothing was added to the page", 6000);
  };
  const step = async (name, act) => {
    if (only && !new RegExp(only).test(name)) return;
    let why = "";
    try { why = (await act()) || ""; rows.push({ name, ok: true, why }); } catch (error) {
      why = String(error.message).split("\n")[0];
      rows.push({ name, ok: false, why });
      await shot(`missed-${name.replace(/\W+/g, "-")}`);
    }
    console.log(`${rows.at(-1).ok ? "ok  " : "MISS"} | ${name} | ${typeof why === "string" ? why : JSON.stringify(why)}`);
    // Whatever stayed open is put away with Pan, so the next step starts clean.
    if (!rows.at(-1).ok) for (const way of ["^(Cancel|Close|Done|Discard)$", exact("Pan")]) { const found = await find(way); if (found) { await tap(found.at); await wait(500); } }
  };

  const [wide, high] = await ask("size()");
  // Spots on the page that no bar covers, as shares of the open space.
  const [left, top, width, height] = await ask("page()");
  const x0 = Math.max(left, 52) + 8;
  const x1 = Math.min(left + width, wide) - 14;
  const y0 = Math.max(top, 128) + 14;
  const y1 = Math.min(top + height, high - 110) - 10;
  const at = (x, y) => [Math.round(x0 + (x1 - x0) * x), Math.round(y0 + (y1 - y0) * y)];
  // Each new mark takes the next free cell, so none lies on another.
  let cell = 0;
  const free = () => {
    const [column, row] = [cell % 4, Math.floor(cell / 4) % 7];
    cell += 1;
    return (x, y) => at(0.02 + column * 0.25 + x * 0.19, 0.2 + row * 0.11 + y * 0.075);
  };
  await shot("tools-start");

  for (const group of GROUPS) {
    let tools = [];
    await step(`${group}: opens`, async () => {
      const before = new Set((await ask("strip()")).map((c) => c.name));
      await press(exact(group));
      const strip = await until(async () => { const now = await ask("strip()"); const own = now.filter((c) => !before.has(c.name)); return (own.length || (await find(exact(group)))?.on) && (own.length ? own : now); }, "no tools came out");
      const names = strip.map((c) => c.name);
      // The Text group's first tool has the group's own name.
      tools = (group === "Text" ? ["Text"] : []).concat(names.filter((name) => !OWN_STEP.test(name) && !GROUPS.includes(name) && !/^(Pan|Rectangle Select|Node|Share.*|More.*|History|Up to date.*|Offline.*|Undo|Redo|Back.*|Guest.*|Sign in.*|Your account.*|Not saved.*)$/.test(name)));
      return tools.join(", ");
    });
    for (const tool of tools) {
      await step(`${group}: ${tool}`, async () => {
        const c = free();
        await pick(group, tool);
        // Wall area and Volume ask for the height or depth first.
        await wait(400);
        const use = await find("^Use$");
        if (use) { await tap(use.at); await wait(600); }
        const id = await adds(async () => {
          if (CORNERS.test(tool)) {
            // Wide apart: the tick stands beside the last corner.
            const corners = [at(0.08, 0.68), at(0.7, 0.68), at(0.7, 0.92)];
            for (const spot of corners) { await tap(spot); await wait(450); }
            await tap(corners.at(-1));
          } else if (/^(Counter|Note)/.test(tool)) await tap(c(0.5, 0.5));
          else {
            await drag([c(0, 0.1), c(1, 0.9)]);
            if (/^(Text|Callout)$/.test(tool)) {
              await until(() => ask("typing()"), "no text box took the focus");
              await type("Door 4");
              await wait(400);
              await press("^Keep text$");
            }
          }
        });
        // The next one draws on the same spot: put this one away.
        if (CORNERS.test(tool)) {
          await press("^Undo$");
          await until(async () => !(id[0] in (await marks())), "Undo left it");
        }
        return `${id.length} added`;
      });
    }
    await shot(`tools-${group}`);
  }

  // The rest: what a tool opens, picking and changing marks, and the panels.
  const away = async () => { const pan = await find(exact("Pan")); if (pan) { await tap(pan.at); await wait(400); } };
  const shut = async () => { for (let i = 0; i < 3; i += 1) { const x = await find("^(Close|Cancel|Done)$"); if (!x) return; await tap(x.at); await wait(500); } };
  const says = (words, ms) => until(async () => new RegExp(words, "i").test(await ask("text()")), `the screen never said "${words}"`, ms);

  const clear = async () => {
    await press("^Rectangle Select$");
    await drag([at(0, 0.01), at(1, 0.99)], 700);
    await press("^Delete");
    const sure = await find("^(Delete|Delete all|Delete \\d+.*)$");
    if (sure) await tap(sure.at);
    await until(async () => !(await count()), "marks were left");
    await wait(400);
  };
  await step("Box select everything and delete it", async () => { const had = await count(); await clear(); cell = 0; return `${had} gone`; });
  await step("Undo brings them all back", async () => { await press("^Undo$"); const back = await until(count, "nothing came back"); await clear(); return `${back} back`; });
  await step("Page scale", async () => {
    await pick("Measure", "Page scale");
    await until(() => find("^(Cancel|Close|Apply.*|Save|Set scale)$"), "no scale window");
    await shot("tools-scale");
    await shut();
  });
  await step("Redact, then Cancel", async () => {
    const c = free();
    await pick("Text", "Redact area");
    const [id] = await adds(() => drag([c(0, 0.1), c(1, 0.9)]));
    await away();
    await until(async () => (await find("^Cancel$")) || (await find(exact("Pan"))), "nothing after Redact");
    await shut();
    return id ? "marked" : "";
  });
  await step("Eraser", async () => {
    const c = free();
    await pick("Draw", "Pen");
    await adds(() => drag([c(0, 0.5), c(1, 0.5)]));
    const whole = JSON.stringify(await marks());
    await pick("Draw", "Eraser");
    await drag([c(0.5, -0.1), c(0.5, 1.1)], 300);
    await until(async () => JSON.stringify(await marks()) !== whole, "the line kept its shape");
  });
  await step("Undo and Redo", async () => {
    const c = free();
    await pick("Shapes", "Rectangle");
    const [id] = await adds(() => drag([c(0, 0), c(1, 1)]));
    await press("^Undo$");
    await until(async () => !(id in (await marks())), "Undo left the mark");
    await press("^Redo$");
    // Walkthru makes it anew, under a new id.
    await until(count, "Redo did not bring it back");
    await clear();
  });
  let picked = null;
  await step("Pick a mark, move it, copy it, delete it", async () => {
    const c = free();
    await pick("Shapes", "Rectangle");
    [picked] = await adds(() => drag([c(0, 0), c(1, 1)]));
    await press("^Rectangle Select$");
    await tap(c(0, 0.5));
    await until(() => find("^Delete"), "the bar of a picked mark never came");
    const before = await ask(`box("${picked}")`);
    const grip = await find("^Move");
    const from = grip?.at ?? c(0, 0.5);
    // Towards the middle: a mark stops at the page's edge.
    await drag([from, [from[0] + (from[0] > wide / 2 ? -24 : 24), from[1] + 24]]);
    await until(async () => { const now = await ask(`box("${picked}")`); return now && Math.abs(now[0] - before[0]) > 8; }, "the mark did not move");
    await adds(() => press("^(Duplicate|Copy)"));
    const now = await count();
    await press("^Delete");
    await until(async () => (await count()) < now, "Delete left the mark");
    await clear();
    return grip ? "by its grip" : "by its line";
  });
  await away();
  await step("Page comment", async () => {
    if (!(await find("^(Page comment|Note)$"))) await press("^Insert$");
    const name = (await find("^(Page comment|Note)$"))?.name;
    if (!name) return "not here with no account";
    await press(exact(name));
    const c = free();
    await tap(c(0.5, 0.5));
    await until(() => ask("typing()"), "no field for the words");
    await type("Check this door");
    await press("^(Add|Post|Save|Send|Comment)$");
    await until(async () => !(await ask("typing()")), "the window stayed");
  });
  await away();
  await step("Search the drawing", async () => {
    await press("^Open pages, search, and bookmarks$");
    await press("^Search");
    const field = await until(() => ask("field()"), "no search field");
    await tap(field.at);
    await until(() => ask("typing()"), "the search field took no focus");
    await type(word);
    await says("\\b[1-9]\\d* (result|match)|of [1-9]", 10000);
    await shot("tools-search");
  });
  return rows;
}
