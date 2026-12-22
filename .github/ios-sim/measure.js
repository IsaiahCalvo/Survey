// Put into the app's page by vite.config.mjs, for the checks only an iPhone's
// Safari can answer (flows/polish-*.yaml). It opens a
// six-page PDF when the address says iosSimPages, and reports what the phone
// did, one line per event:
//
//   field  where the field being typed in sits once the keyboard is up, and
//          whether the page behind it moved
//   glide  how a flick ran on after the finger left, frame by frame
//   pan    how the whole page moved after a field took focus, step by step
//   tap    what a finger landed on, and whether the app took the tap over
//   page   where page 1 sits, and whether it has any ink (a page opened a
//          second time must show again, at the same height)
(() => {
  const report = (kind, data) =>
    fetch("/measure", { method: "POST", keepalive: true, body: JSON.stringify({ kind, at: Math.round(performance.now()), ...data }) }).catch(() => {});
  addEventListener("error", (event) => report("error", { message: event.message }));

  // Six Letter pages, each with its number and a frame.
  const sixPages = () => {
    const objects = ["<</Type/Catalog/Pages 2 0 R>>", null, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
    const kids = [];
    for (let page = 1; page <= 6; page += 1) {
      const ink = `BT /F 48 Tf 80 690 Td (Page ${page}) Tj ET 40 40 532 712 re S`;
      objects.push(`<</Length ${ink.length}>>stream\n${ink}\nendstream`);
      objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents ${objects.length} 0 R>>`);
      kids.push(`${objects.length} 0 R`);
    }
    objects[1] = `<</Type/Pages/Count 6/Kids[${kids.join(" ")}]>>`;
    let pdf = "%PDF-1.4\n";
    const offsets = objects.map((object, i) => {
      const at = pdf.length;
      pdf += `${i + 1} 0 obj${object}endobj\n`;
      return String(at).padStart(10, "0");
    });
    const xref = pdf.length;
    return `${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${at} 00000 n \n`).join("")}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  };

  const open = async () => {
    for (let i = 0; i < 600; i += 1) {
      const input = document.querySelector('input[type=file][accept*="pdf"]');
      if (input) {
        const files = new DataTransfer();
        files.items.add(new File([sixPages()], "Six pages.pdf", { type: "application/pdf" }));
        input.files = files.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return report("open", { after: i * 100 });
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    report("error", { message: "no file field on Home" });
  };
  if (new URLSearchParams(location.search).has("iosSimPages")) addEventListener("load", open);

  const round = (value) => Math.round(value * 10) / 10;
  const typing = "input:not([type=file]):not([type=range]):not([type=checkbox]), textarea, [contenteditable]:not([contenteditable=false])";
  const field = (el, when) => {
    if (!el.isConnected || document.activeElement !== el) return;
    const box = el.getBoundingClientRect();
    const view = visualViewport;
    report("field", {
      when,
      label: el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.tagName,
      top: round(box.top - view.offsetTop),
      bottom: round(box.bottom - view.offsetTop),
      keyboardTop: round(view.height),
      keyboard: round(innerHeight - view.height),
      pageMoved: round(view.offsetTop + scrollY),
    });
  };
  addEventListener("focusin", ({ target }) => {
    if (!target.matches?.(typing)) return;
    for (const ms of [100, 300, 1200, 5000]) setTimeout(() => field(target, ms), ms);
    pan(target);
  });
  addEventListener("touchend", (event) => {
    const { target, timeStamp } = event;
    setTimeout(() => report("tap", { on: target.nodeName, held: Math.round(timeStamp - pressedAt), taken: event.defaultPrevented }));
  });
  let pressedAt = 0;
  addEventListener("touchstart", ({ timeStamp }) => (pressedAt = timeStamp), true);

  // Every step the whole page took in the 5 seconds after a field took focus:
  // [ms, visual viewport's offset, page scroll, window height, room above the keys].
  const pan = (el) => {
    const from = performance.now();
    const steps = [];
    const look = () => {
      const ms = Math.round(performance.now() - from);
      const now = [visualViewport.offsetTop, scrollY, innerHeight, visualViewport.height].map(round);
      if (String(now) !== String(steps.at(-1)?.slice(1))) steps.push([ms, ...now]);
      if (ms < 5000 && document.activeElement === el) return requestAnimationFrame(look);
      report("pan", { field: el.type || el.nodeName, document: document.documentElement.scrollHeight, steps: steps.slice(0, 60) });
    };
    look();
  };

  // Where the pages sit, frame by frame, from the touch until they rest.
  let glide = null;
  addEventListener("touchstart", (event) => {
    if (glide) glide.stop("touched");
    const surface = event.target.closest?.(".survey-pdfjs-mobile-surface");
    if (!surface) return;
    const pages = surface.querySelector("[data-pdfjs-content]");
    const samples = [];
    let lifted = 0;
    let quiet = 0;
    let frame = 0;
    const end = (why) => {
      cancelAnimationFrame(frame);
      glide = null;
      if (!lifted) return;
      const at = samples.findIndex((s) => s[0] >= lifted);
      const after = samples.slice(Math.max(0, at));
      const moving = after.filter((s, i) => i && (s[1] !== after[i - 1][1] || s[2] !== after[i - 1][2]));
      const last = moving.at(-1);
      report("glide", {
        why,
        fingerPx: round(Math.hypot(samples[Math.max(0, at)]?.[1] - samples[0][1], samples[Math.max(0, at)]?.[2] - samples[0][2])),
        glidePx: last ? round(Math.hypot(last[1] - after[0][1], last[2] - after[0][2])) : 0,
        glideMs: last ? round(last[0] - lifted) : 0,
        worstFrameMs: round(Math.max(0, ...after.slice(1).map((s, i) => s[0] - after[i][0]))),
        path: after.filter((_, i) => i % 4 === 0).slice(0, 60).map((s) => [round(s[0] - lifted), round(s[1]), round(s[2])]),
      });
    };
    const tick = (now) => {
      const previous = samples.at(-1);
      const { left, top } = pages.getBoundingClientRect();
      samples.push([now, left, top]);
      const still = previous && previous[1] === left && previous[2] === top;
      quiet = still ? quiet + 1 : 0;
      if ((lifted && quiet > 20) || samples.length > 600) return end("rested");
      frame = requestAnimationFrame(tick);
    };
    glide = { stop: end, lift: () => { lifted = performance.now(); quiet = 0; } };
    frame = requestAnimationFrame(tick);
  }, { capture: true, passive: true });
  addEventListener("touchend", (event) => { if (!event.touches.length) glide?.lift(); }, { capture: true, passive: true });

  let seen = "";
  setInterval(() => {
    const canvas = document.querySelector('[data-page-number="1"] .survey-pdfjs-page-canvas');
    if (!canvas?.width) return;
    const small = new OffscreenCanvas(64, 64).getContext("2d");
    small.drawImage(canvas, 0, 0, 64, 64);
    const pixels = small.getImageData(0, 0, 64, 64).data;
    let ink = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 128 && pixels[i] < 200) ink += 1;
    const now = { top: Math.round(canvas.getBoundingClientRect().top), ink };
    if (JSON.stringify(now) !== seen) report("page", now);
    seen = JSON.stringify(now);
  }, 1000);
})();
