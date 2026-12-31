// Put into the app's page once by tools.mjs: how the walk finds a button, a
// mark or a page. Both phone apps answer to the same names.
(() => {
  const name = (el) => (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.innerText || el.value || "").replace(/\s+/g, " ").trim();
  const off = (el) => el.disabled || el.getAttribute("aria-disabled") === "true";
  // On the screen, and nothing over it: the spot a finger would press.
  const spot = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return null;
    const x = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2));
    const y = Math.min(innerHeight - 1, Math.max(0, box.top + box.height / 2));
    // Scrolled out of its strip or list.
    for (let up = el.parentElement; up; up = up.parentElement) {
      const room = up.getBoundingClientRect();
      if (/auto|scroll/.test(getComputedStyle(up).overflowY) && (y < room.top || y > room.bottom)) return null;
    }
    const top = document.elementFromPoint(x, y);
    return top && (el.contains(top) || top.contains(el) || top.closest("label")?.contains(el)) ? [x, y] : null;
  };
  const controls = "button, [role=button], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=tab], [role=radio], [role=switch], [role=option], a, input, textarea, [contenteditable]:not([contenteditable=false])";
  const seen = (within) => [...(within ?? document).querySelectorAll(controls)].map((el) => ({ el, name: name(el), at: spot(el) })).filter((c) => c.at && c.name);
  // A button in the strip down the left edge, scrolled out of sight or not.
  const inStrip = (el) => { const box = el.getBoundingClientRect(); return box.width > 2 && box.left >= 0 && box.right < 60 && !el.closest("header, [role=toolbar][aria-orientation=horizontal]") && !(box.top > 40 && box.top < 80 && spot(el)) && getComputedStyle(el).visibility === "visible"; };
  // On a phone held sideways, a card or a sheet scrolls too.
  const inCard = (el) => {
    if (innerHeight > 500 || el.closest(".survey-pdfjs-page-div") || getComputedStyle(el).visibility !== "visible" || el.getBoundingClientRect().width < 2) return false;
    for (let up = el.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowY) && up.scrollHeight > up.clientHeight) { const room = up.getBoundingClientRect(); return room.top < innerHeight && room.bottom > 0 && room.left < innerWidth && room.right > 0; }
    return false;
  };
  // The last finger on the page: where it landed, its last move, where it
  // lifted. It tells a drag the test hand cut short from one the app did.
  const finger = {};
  for (const kind of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) addEventListener(kind, (e) => {
    if (kind === "pointerdown") for (const key of Object.keys(finger)) delete finger[key];
    finger[kind.slice(7)] = [e.clientX, e.clientY].map(Math.round);
  }, { capture: true, passive: true });
  let tallest = innerHeight;
  addEventListener("resize", () => { tallest = Math.max(tallest, innerHeight); });
  window.toolsWalk = {
    finger: () => JSON.stringify(finger),
    /** Every control a finger can press now, by name. */
    names: () => seen().filter((c) => !off(c.el)).map((c) => c.name),
    find: (wanted, last) => {
      const test = new RegExp(wanted);
      let found = seen().filter((c) => !off(c.el) && test.test(c.name));
      // On a short screen the tools' strip scrolls: bring the tool up.
      if (!found.length) {
        const away = [...document.querySelectorAll(controls)].find((el) => test.test(name(el)) && !off(el) && (inStrip(el) || inCard(el)));
        away?.scrollIntoView({ block: "center", behavior: "instant" });
        if (away) found = seen().filter((c) => !off(c.el) && test.test(c.name));
      }
      const one = last ? found.at(-1) : found[0];
      return one ? { name: one.name, at: one.at, on: ["aria-pressed", "aria-checked", "aria-selected"].some((key) => one.el.getAttribute(key) === "true") } : null;
    },
    /** The first field on the screen to type in. */
    field: () => { const one = seen().find((c) => c.el.matches("input:not([type=checkbox]):not([type=range]):not([type=file]), textarea, [contenteditable]:not([contenteditable=false])") && !c.el.closest(".survey-pdfjs-page-div")); return one ? { name: one.name, at: one.at } : null; },
    /** The tools a rail group shows, in order: small buttons down the left edge under the groups. */
    strip: () => [...document.querySelectorAll(controls)].filter((el) => name(el) && !off(el) && (inStrip(el) || (spot(el)?.[0] ?? 99) < 40)).map((el) => ({ name: name(el) })),
    marks: () => {
      const marks = {};
      for (const el of document.querySelectorAll("[data-annotation-id], [data-callout-id]")) {
        const key = el.getAttribute("data-annotation-id") ?? el.getAttribute("data-callout-id");
        // Walkthru puts this before the id until the save is through.
        if (!/^\d+R/.test(key)) marks[key.replace(/^optimistic-/, "")] = el.outerHTML.length;
      }
      return marks;
    },
    /** What still stands on the page, for a miss: each mark's kind and place. */
    left: () => [...document.querySelectorAll("[data-annotation-id], [data-callout-id]")].filter((el) => !/^\d+R/.test(el.getAttribute("data-annotation-id") ?? "")).map((el) => { const b = el.getBoundingClientRect(); return `${el.getAttribute("data-annotation-type") ?? el.tagName} ${[b.left, b.top, b.right, b.bottom].map(Math.round)}`; }).slice(0, 6).join("; "),
    box: (id) => {
      const el = document.querySelector(`[data-annotation-id="${id}"], [data-annotation-id="optimistic-${id}"], [data-callout-id="${id}"]`);
      const box = el?.getBoundingClientRect();
      return box ? [box.left, box.top, box.width, box.height] : null;
    },
    page: (n = 1) => {
      const box = document.querySelector(`.survey-pdfjs-page-div[data-page-number="${n}"]`)?.getBoundingClientRect();
      return box ? [box.left, box.top, box.width, box.height] : null;
    },
    /** The place to sign in the signature window. */
    pad: () => { const box = document.querySelector(".signature-pad")?.getBoundingClientRect(); return box?.width ? [box.left, box.top, box.width, box.height] : null; },
    /** The open drawer of a tool's settings: its box, how much of it is out of
        sight, and its color row. */
    drawer: () => {
      const el = [...document.querySelectorAll(".mobile-tool-sheet:not([inert]), .phone-sheet:not([inert])")].filter((one) => one.getBoundingClientRect().height > 80).at(-1);
      if (!el) return null;
      const box = (one) => { const b = one?.getBoundingClientRect(); return b?.width ? [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 10) / 10) : null; };
      const list = el.querySelector(".mobile-pdf-text-defaults__scroll");
      const strip = el.querySelector(".mobile-tool-sheet__strip");
      const any = strip?.parentElement.querySelector(":scope > button, :scope > :not(.mobile-tool-sheet__strip) button");
      return {
        box: box(el),
        hidden: list ? list.scrollHeight - list.clientHeight : 0,
        wider: el.scrollWidth - el.clientWidth,
        strip: strip && { box: box(strip), left: Math.round(strip.scrollLeft), more: strip.scrollWidth - strip.clientWidth, cells: strip.querySelectorAll("button").length, chosen: strip.querySelector("[data-selected=true]")?.getAttribute("aria-label") ?? null },
        any: any && { box: box(any), name: name(any) },
        spectrum: box(el.querySelector("[data-color-picker-spectrum]")),
        hue: box(el.querySelector("[data-color-picker-hue]")),
        hex: el.querySelector('[aria-label="Hex color"]')?.value ?? null,
        tabs: [...el.querySelectorAll("[role=tab]")].filter((one) => spot(one)).map(name),
      };
    },
    /** Pictures placed on the page that really show. */
    pictures: () => [...document.querySelectorAll("svg image")].filter((el) => el.getBoundingClientRect().width > 4 && (el.getAttribute("href") || el.getAttribute("xlink:href"))).length,
    /** How many pages the document has, as the bar at the top says. */
    total: () => Number(document.querySelector('[aria-label="Jump to page"]')?.innerText.split("/")[1]),
    at: () => Number(document.querySelector('[aria-label="Jump to page"]')?.innerText.split("/")[0]),
    pages: () => document.querySelectorAll(".survey-pdfjs-page-div").length,
    text: () => document.body.innerText.replace(/\s+/g, " "),
    typing: () => { const el = document.activeElement; return el?.matches("input, textarea, [contenteditable]:not([contenteditable=false])") ? el.tagName + " " + name(el).slice(0, 40) : null; },
    size: () => [innerWidth, innerHeight, devicePixelRatio],
    // The keyboard is up: it covers the page on an iPhone, and makes it shorter on Android.
    keys: () => innerHeight - visualViewport.height > 100 || tallest - innerHeight > 100,
    listen: () => { window.toolsTap = null; addEventListener("pointerdown", (e) => { window.toolsTap = [e.clientX, e.clientY]; }, { capture: true, once: true }); },
  };
})();
