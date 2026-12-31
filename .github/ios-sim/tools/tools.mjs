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
// What Android says when it asks for the camera or the microphone.
const ALLOW = /^(While using the app|WHILE USING THE APP|Allow|ALLOW)$/;
const GROUPS = ["Draw", "Shapes", "Text", "Measure", "Insert"];

export async function walk(hand, { only, word = "Page" } = {}) {
  const { run, tap, drag, type, shot, wait } = hand;
  await run(PAGE);
  const ask = (code) => run(`(() => { if (!window.toolsWalk) throw "the app's page started over"; return window.toolsWalk.${code}; })()`);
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
  // The keys can take over a second to come. Until then the window stands still
  // where it will not stay, and the keyboard's own tick comes up on that spot.
  const keys = async () => {
    for (const end = Date.now() + 4000; Date.now() < end && (await ask("typing()")) && !(await ask("keys()"));) await wait(200);
  };
  /** A button that has come to rest: a strip scrolls to it, and a window with a field slides up with the keys. */
  const rested = async (name, last, why = `no button "${name}"`) => {
    await keys();
    let was = await until(() => find(name, last), why);
    return until(async () => {
      await wait(250);
      const now = await find(name, last);
      const still = now && String(now.at) === String(was.at);
      if (now) was = now;
      return still && now;
    }, why);
  };
  const press = async (name, last) => {
    const found = await rested(name, last);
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
  // The app opens its page again when the phone ends it. The step it happened in
  // is a miss; the ones after it still get their turn.
  const stands = async () => {
    if (await run("Boolean(window.toolsWalk)").catch(() => false)) return;
    await until(() => run(`Boolean(document.querySelector(".survey-pdfjs-page-canvas"))`).catch(() => false), "the app's page never came back", 90000);
    await wait(3000);
    await run(PAGE);
  };
  let restarted = false;
  const step = async (name, act) => {
    if (only && !new RegExp(only).test(name)) return;
    let why = "";
    await stands();
    await layout();
    const go = async () => {
      try { return (await act()) || ""; } catch (error) {
        // The old web engine on a test Android can end a page by its own fault
        // while the phone's screen is being read. Once, and said out loud: the
        // plan must come back by itself, and the step then runs from its start.
        if (!hand.oldEngine || restarted || !/started over/.test(error.message)) throw error;
        restarted = true;
        console.log(`RESTART | ${name} | the phone's web engine ended the page: the step runs again on the plan that came back`);
        await stands();
        await layout();
        return `${(await act()) || ""} (again, after the web engine restarted)`.trim();
      }
    };
    try { why = await go(); rows.push({ name, ok: true, why }); } catch (error) {
      why = String(error.message).split("\n")[0];
      rows.push({ name, ok: false, why });
      await shot(`missed-${name.replace(/\W+/g, "-")}`);
    }
    console.log(`${rows.at(-1).ok ? "ok  " : "MISS"} | ${name} | ${typeof why === "string" ? why : JSON.stringify(why)}`);
    await stands();
    // Whatever stayed open is put away with Pan, so the next step starts clean.
    const left = rows.at(-1).ok ? null : await ask("drawer()");
    if (left) { await tap([wide / 2, left.box[1] - 24]); await wait(900); }
    if (!rows.at(-1).ok) for (const way of ["^(Cancel|Close|Done|Discard)$", exact("Pan")]) { const found = await find(way); if (found) { await tap(found.at); await wait(500); } }
  };

  const [wide, high] = await ask("size()");
  // A phone held sideways fits a page the size of a stamp: fill the width first.
  const short = high < 500;
  if (short) {
    await press("^View$");
    await press("^Fit width$");
    await press("^View$");
    await wait(900);
  }
  // Spots on the page that no bar covers, as shares of the open space.
  // Looked up before every step: a jump to a match or a mark moves the page.
  let [x0, x1, y0, y1] = [0, 0, 0, 0];
  const layout = async () => {
    const box = await ask("page()");
    if (!box) return;
    const [left, top, width, height] = box;
    [x0, x1] = [Math.max(left, 52) + 8, Math.min(left + width, wide) - 14];
    [y0, y1] = [Math.max(top, 128) + 14, Math.min(top + height, high - 110) - 10];
  };
  await layout();
  const at = (x, y) => [Math.round(x0 + (x1 - x0) * x), Math.round(y0 + (y1 - y0) * y)];
  // Each new mark takes the next free cell, so none lies on another.
  let cell = 0;
  const free = () => {
    const [column, row] = short ? [cell % 8, Math.floor(cell / 8) % 3] : [cell % 4, Math.floor(cell / 4) % 7];
    cell += 1;
    if (short) return (x, y) => at(0.01 + column * 0.12 + x * 0.09, 0.2 + row * 0.27 + y * 0.18);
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
      tools = (group === "Text" ? ["Text"] : []).concat(names.filter((name) => !OWN_STEP.test(name) && !GROUPS.includes(name) && !/^(Red|Orange|Yellow|Green|Blue|Purple|Pink|Black|White|Gray|Grey|Brown|Teal)$/.test(name) && !/^(Pan|Rectangle Select|Node|Share.*|More.*|History|Up to date.*|Offline.*|Undo|Redo|Back.*|Guest.*|Sign in.*|Your account.*|Not saved.*)$/.test(name)));
      return tools.join(", ");
    });
    for (const tool of tools) {
      await step(`${group}: ${tool}`, async () => {
        const c = free();
        await pick(group, tool);
        // Wall area and Volume ask for the height or depth first.
        await wait(400);
        const use = (/^(Wall area|Volume)/.test(tool) || (await find("^Use$")))
          && (await rested("^Use$", false, "it never asked for the height or depth"));
        if (use) { await tap(use.at); await wait(600); }
        const id = await adds(async () => {
          if (CORNERS.test(tool)) {
            // Wide apart, and off the marks drawn before: a press on one picks it.
            // The tick stands beside the last corner.
            const [near, far] = short ? [0.425, 0.92] : [0.68, 0.92];
            const corners = [at(0.08, near), at(0.7, near), at(0.7, far)];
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
  // A phone's drawer has no Close: a tap on the page above it shuts it.
  const above = `(() => { const el = [...document.querySelectorAll(".mobile-tool-sheet:not([inert]), .phone-sheet:not([inert])")].map((one) => one.getBoundingClientRect()).findLast((box) => box.height > 80 && box.top < innerHeight - 40); return el ? [el.left + el.width / 2, el.top - 24] : null; })()`;
  const shut = async () => {
    for (let i = 0; i < 3; i += 1) { const x = await find("^(Close|Cancel|Done)$"); if (!x) break; await tap(x.at); await wait(500); }
    const page = await run(above);
    if (!page) return;
    await tap(page);
    await until(async () => !(await run(above)), "a tap on the page above the drawer did not shut it");
    await wait(300);
  };
  const says = (words, ms) => until(async () => new RegExp(words, "i").test(await ask("text()")), `the screen never said "${words}"`, ms);

  const clear = async () => {
    if (!(await count())) return;
    // A followed link leaves the marks behind on page 1.
    for (let i = 0; i < 12 && Number(await ask("at()")) > 1; i += 1) { await press("^Previous page$"); await wait(700); }
    await layout();
    await press("^Rectangle Select$");
    // Right to left takes every mark it touches, not only whole ones.
    await drag([at(1, 0.99), at(0, 0.01)], 700);
    const went = await ask("finger()");
    await press("^Delete");
    const sure = await find("^(Delete|Delete all|Delete \\d+.*)$");
    if (sure) await tap(sure.at);
    await until(async () => !(await count()), "marks were left").catch(async (error) => { fail(`${error.message}: ${await ask("left()")}; the finger went ${went}`); });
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
    // Towards the middle: a mark stops at the page's edge. Slowly: a finger
    // still near its start after 0.4 s is no long press on a handle.
    await drag([from, [from[0] + (from[0] > wide / 2 ? -24 : 24), from[1] + 24]], 1500);
    await until(async () => { const now = await ask(`box("${picked}")`); return now && Math.abs(now[0] - before[0]) > 8; }, "the mark did not move");
    await adds(() => press("^(Duplicate|Copy)"));
    const now = await count();
    await press("^Delete");
    await until(async () => (await count()) < now, "Delete left the mark");
    await clear();
    return grip ? "by its grip" : "by its line";
  });
  await away();

  // The drawers (KAL-1064): the whole width of the screen, nothing out of
  // sight, a color row a finger can swipe, and a color picker that takes the
  // drawer over at the drawer's own height.
  const MORE = "^More (settings for .+|.+ settings)$";
  const drawer = async () => {
    let was = "";
    return until(async () => {
      await wait(300);
      const now = await ask("drawer()");
      const same = now && JSON.stringify(now.box) === was;
      was = JSON.stringify(now?.box);
      return same && now;
    }, "no drawer came up");
  };
  const fits = (now) => {
    if (Math.abs(now.box[0]) > 0.5 || Math.abs(now.box[2] - wide) > 1) fail(`the drawer is ${now.box[2]} wide from ${now.box[0]}, the screen ${wide}`);
    if (now.wider > 1) fail(`${now.wider} of it stand past its side`);
    if (!short && now.hidden > 1) fail(`${now.hidden} of its rows are out of sight`);
    return `${now.box[2]} by ${now.box[3]}`;
  };
  const middle = ([left, top, width, height]) => [left + width / 2, top + height / 2];
  const lower = async () => {
    const now = await ask("drawer()");
    if (!now) return;
    await tap([now.box[0] + now.box[2] / 2, now.box[1] - 24]);
    await until(async () => !(await ask("drawer()")), "a tap beside the drawer did not shut it");
    await wait(300);
  };
  for (const [group, ...names] of [["Draw", "Pen", "Highlighter", "Eraser"], ["Shapes", "Arrow", "Polyline", "Rectangle"], ["Text", "Text", "Callout"], ["Measure", "Length", "Area", "Counter"]]) {
    for (const tool of names) {
      await step(`Drawer: ${tool}`, async () => {
        await pick(group, tool);
        await press(MORE);
        const now = await drawer();
        await shot(`drawer-${tool}`);
        const size = fits(now);
        const other = now.tabs.length > 1 && (await find(exact(now.tabs[1])));
        if (other) {
          await tap(other.at);
          const then = await drawer();
          await shot(`drawer-${tool}-${now.tabs[1].replace(/\W+/g, "-")}`);
          fits(then);
          if (Math.abs(then.box[3] - now.box[3]) > 1) fail(`its height went from ${now.box[3]} to ${then.box[3]} under ${now.tabs[1]}`);
        }
        await lower();
        return size;
      });
    }
  }
  await step("Drawer: the color picker and the color row", async () => {
    await pick("Draw", "Pen");
    await press(MORE);
    const first = await drawer();
    if (!first.strip || !first.any) fail("no color row");
    const picked = [];
    // Four colors of one's own, each from another spot of the field: the row
    // is then longer than the screen is wide.
    for (const [x, y, hue] of [[0.9, 0.2, 0.1], [0.8, 0.35, 0.4], [0.6, 0.15, 0.6], [0.95, 0.5, 0.85]]) {
      await tap(middle((await drawer()).any.box));
      await wait(500);
      let open = await drawer();
      if (!open.spectrum) { await press("^Color spectrum$"); open = await drawer(); }
      if (Math.abs(open.box[3] - first.box[3]) > 1) fail(`the picker made the drawer ${open.box[3]} tall, it was ${first.box[3]}`);
      fits(open);
      const on = ([left, top, width, height], across, down) => [left + width * across, top + height * down];
      await tap(on(open.hue, hue, 0.5));
      await wait(300);
      await drag([on(open.spectrum, 0.4, 0.6), on(open.spectrum, x, y)], 500);
      await wait(400);
      const after = await ask("drawer()");
      if (!after) fail("the drag in the color field shut the drawer");
      if (after.hex === open.hex) fail(`the finger did not change the color ${open.hex}`);
      if (!picked.length) await shot("drawer-picker");
      picked.push(after.hex);
      await press("^Done$");
    }
    const row = await drawer();
    await shot("drawer-row");
    if (Math.abs(row.box[3] - first.box[3]) > 1) fail(`the drawer came back ${row.box[3]} tall, it was ${first.box[3]}`);
    if (row.strip.cells - first.strip.cells < 4) fail(`${row.strip.cells - first.strip.cells} of 4 own colors are in the row`);
    if (row.strip.more < 20) fail("the row has nothing to swipe to");
    // A sideways swipe goes along the row and picks nothing.
    const [left, top, width, height] = row.strip.box;
    const y = top + height / 2;
    const swipe = async (from, to) => { await drag([[left + width * from, y], [left + width * to, y]], 350); await wait(900); return ask("drawer()"); };
    const back = await swipe(0.15, 0.9);
    if (!back) fail("the swipe shut the drawer");
    const ends = row.strip.left > 5 ? back.strip.left < row.strip.left - 10 : true;
    if (!ends) fail(`a swipe right left the row at ${back.strip.left}, it was at ${row.strip.left}`);
    await shot("drawer-row-start");
    const far = await swipe(0.9, 0.1);
    if (!far) fail("the swipe shut the drawer");
    if (far.strip.left < back.strip.left + 10) fail(`a swipe left did not move the row: ${back.strip.left} to ${far.strip.left}`);
    if (far.strip.chosen !== row.strip.chosen) fail(`the swipe picked ${far.strip.chosen}`);
    if (String(far.any.box) !== String(row.any.box)) fail("the custom color button moved with the row");
    await shot("drawer-row-end");
    // One of them, pressed, is the pen's color.
    await tap([left + width - height / 2 - 6, y]);
    await wait(500);
    const taken = await ask("drawer()");
    if (!/yours$/.test(taken?.strip.chosen ?? "")) fail(`a press on an own color picked ${taken?.strip.chosen}`);
    await lower();
    return `${picked.join(", ")}; the row goes ${far.strip.left} along`;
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
    await press("^(Add|Add note|Post|Save|Send|Comment)$");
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
    // The keys lie over the bottom bar, and over the button that shuts the sheet.
    await press("^Bookmarks$");
    await until(async () => !(await ask("typing()")), "the keyboard stayed up");
  });
  // Shuts the sheet: the same button that opened it.
  const HUB = "^Open pages, search, and bookmarks$";
  const list = async (tab) => {
    if (!(await find("^Bookmarks$"))) await press(HUB);
    await press(exact(tab));
    await until(async () => (await find(exact(tab)))?.on !== false, `${tab} was not the one picked`);
  };
  const unlist = async () => {
    if (await find("^Bookmarks$")) await press(HUB);
    await until(async () => !(await find("^Bookmarks$")), "the sheet stayed open");
  };
  await step("Annotations list: a mark's row picks it", async () => {
    await unlist();
    await clear();
    const c = free();
    await pick("Shapes", "Rectangle");
    await adds(() => drag([c(0, 0), c(1, 1)]));
    await away();
    await list("Annotations");
    await press("^Rectangle .*p\\. 1$");
    await unlist();
    await until(() => find("^Delete"), "the row did not pick the mark");
    await shot("tools-list");
  });
  await step("Layers: hide and show", async () => {
    const c = free();
    await pick("Shapes", "Rectangle");
    await adds(() => drag([c(0, 0), c(1, 1)]));
    await away();
    const drawn = () => count();
    const had = await drawn();
    await list("Layers");
    await press("^Hide Default layer$");
    await until(async () => (await drawn()) < had, "the marks still show");
    await press("^Show Default layer$");
    await until(async () => (await drawn()) === had, "the marks did not come back");
    await unlist();
  });
  await step("Bookmarks: add one", async () => {
    await list("Bookmarks");
    await press("^Add bookmark$");
    await until(() => ask("typing()"), "no field for its name");
    await type("Lobby");
    await press("^(Add|Save|Save bookmark|Add bookmark|Create)$", true);
    await until(async () => !(await ask("typing()")) && /Lobby/.test(await ask("text()")), "it is not in the list");
    await shot("tools-bookmarks");
    await unlist();
  });
  await step("Pages: copy one, turn it, delete it", async () => {
    const total = () => ask("total()");
    const had = await total();
    await list("Pages");
    await press("^Page 1 actions$");
    await press("^Duplicate$", true);
    await until(async () => (await total()) === had + 1, "no page was added");
    const flat = async () => { const [, , w, h] = await ask("page()"); return w > h; };
    const was = await flat();
    await press("^Page 1 actions$");
    await press("^Rotate right$", true);
    await until(async () => (await flat()) !== was, "the page did not turn");
    await press("^Page 1 actions$");
    await press("^Rotate left$", true);
    await until(async () => (await flat()) === was, "the page did not turn back");
    await press("^Page 2 actions$");
    await press("^Delete$", true);
    await until(async () => (await total()) === had, "the page is still there");
    await shot("tools-pages");
    await unlist();
    return `${had} pages`;
  });
  await step("View card: dark pages", async () => {
    await press("^View$");
    const was = (await until(() => find("^Dark pages$"), "no Dark pages in the card")).on;
    await press("^Dark pages$");
    await until(async () => (await find("^Dark pages$"))?.on !== was, "it did not switch");
    await shot("tools-view");
    await press("^Dark pages$");
    await until(async () => (await find("^Dark pages$"))?.on === was, "it did not switch back");
    // On a phone the card is a drawer that lies over its own button.
    if (await find("^View$")) await press("^View$"); else await shut();
    await until(async () => !(await find("^Dark pages$")), "the card stayed");
  });
  await step("Stamp", async () => {
    const had = await count();
    await pick("Insert", "Stamp");
    await press("^APPROVED$");
    if ((await count()) === had) await tap(free()(0.5, 0.5));
    await until(async () => (await count()) > had, "no stamp on the page");
    await shot("tools-stamp");
    await away();
  });
  await step("Signature: draw one and place it", async () => {
    const had = await count();
    await pick("Insert", "Signature");
    await press("^Add signature$");
    const pad = await until(() => ask("pad()"), "no place to sign");
    const on = (x, y) => [pad[0] + pad[2] * x, pad[1] + pad[3] * y];
    await drag([on(0.2, 0.6), on(0.8, 0.35)]);
    await shot("tools-sign");
    await press("^(Add|Save|Done|Use|Create|Save signature|Add signature)$", true);
    await wait(800);
    if ((await count()) === had) { const own = await find("^(Place |Signature|Use signature|My signature).*", true); if (own) await tap(own.at); await wait(600); }
    if ((await count()) === had) await tap(free()(0.5, 0.5));
    await until(async () => (await count()) > had, "no signature on the page");
    await away();
  });
  await step("Hyperlink: draw one, follow it", async () => {
    await clear();
    if ((await ask("total()")) < 3) return "only one page to go to";
    await pick("Insert", "Hyperlink");
    await drag([at(0.1, 0.3), at(0.5, 0.6)]);
    // The window puts the caret in the field by itself, then slides up over the
    // keys: a press on the way lands beside it. Press only if no caret came.
    const caret = () => run(`document.activeElement?.tagName === "INPUT"`);
    await until(caret, "no caret by itself", 5000).catch(() => press("^Page number", true));
    await until(caret, "the page number took no caret");
    await wait(400);
    await type("3");
    await press("^Create( link)?$", true);
    await until(async () => !(await find("^Create( link)?$")), "its window stayed open");
    await wait(600);
    // A tap on a drawn link only picks it: its bar says where it goes.
    await press("^Go to page 3$");
    await until(async () => Number(await ask("at()")) === 3, "the link did not go to page 3");
    await shot("tools-link");
  });

  // These leave the page for the phone's own windows, so only an installed
  // app that says it can (run.mjs, APP_ID) takes them.
  if (hand.outside) {
    await step("Audio note: record, stop, keep", async () => {
      await clear();
      await pick("Insert", "Audio note");
      await press("^Record$");
      await hand.outside(ALLOW, 6000).catch(() => {});
      await until(() => find("^(Stop|End recording)$"), "it never recorded", 15000);
      await wait(3000);
      await shot("tools-recording");
      await press("^(Stop|End recording)$");
      await until(() => find("^Record again$"), "it never stopped");
      await adds(() => press("^(Save|Add|Add audio note|Done|Insert)$", true));
      await until(() => find("^Play audio note$"), "there is nothing to play");
    });
    const PHOTO = /^Site photo(\.png)?$|^Photo taken/;
    // On the page by itself: no tap of the walk may have to place it.
    const pictures = () => ask("pictures()");
    await step("Take a photo", async () => {
      await clear();
      const had = await pictures();
      await pick("Insert", "Image");
      await press("^Take photo", true);
      await hand.outside(ALLOW, 15000).catch(() => {});
      await wait(3000);
      // A slow phone answers late: the page then says to tap once more.
      if (/camera is ready/i.test(await ask("text()"))) {
        await away();
        await pick("Insert", "Image");
        await press("^Take photo", true);
        await wait(3000);
      }
      await shot("tools-camera");
      // The camera's own first questions, then its shutter and its tick.
      await hand.outside(/^(NEXT|Next|Got it|While using the app)$/, 4000).catch(() => {});
      if (hand.camera) {
        await hand.outside(/^(Shutter.*|Take picture|Take photo)$|shutter_button$/, 40000);
        await hand.outside(/^(Done|OK)$|done_button$/, 40000);
      } else {
        await hand.outside(/^(Media picker|Photo picker|Photos.*videos)$/, 4000).catch(() => {});
        await hand.outside(PHOTO, 40000);
      }
      await until(async () => (await pictures()) > had, "the photo is not on the page", 40000);
      // Counted as it lands: give the phone a moment to draw it for the picture.
      await wait(1500);
      await shot("tools-photo-taken");
      await away();
      return hand.camera ? "" : "from the phone's photos: Expo Go keeps no new one";
    });
    await step("Pick a photo", async () => {
      const had = await pictures();
      await pick("Insert", "Image");
      await press("^Upload image", true);
      await hand.outside(PHOTO, 40000);
      await until(async () => (await pictures()) > had, "the photo is not on the page", 40000);
      // Counted as it lands: give the phone a moment to draw it for the picture.
      await wait(1500);
      await shot("tools-photo-picked");
      await away();
    });
  }
  return rows;
}
