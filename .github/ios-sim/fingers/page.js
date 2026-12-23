// Put into the app's page (and the plain page the iPhone scrolls by itself) for
// run.mjs. For each touch, from the first finger down until the page rests, it
// keeps what the fingers did and where the page sat in every frame, and sends
// both to /measure as one line, kind "fingers".
(() => {
  const PLAIN = Boolean(window.fingersPlainPage);
  const area = PLAIN ? "body" : ".survey-pdfjs-mobile-surface";
  const page = (n) => document.querySelector(PLAIN ? `[data-page-number="${n}"]` : `.survey-pdfjs-page-div[data-page-number="${n}"]`);
  const round = (value) => Math.round(value * 100) / 100;
  // On the plain page Safari zooms and moves the page itself, so say where
  // things are on the glass, not in the page.
  const glass = (x, y) => {
    const view = visualViewport;
    return PLAIN ? [(x - view.offsetLeft) * view.scale, (y - view.offsetTop) * view.scale] : [x, y];
  };
  const zoom = () => (PLAIN ? visualViewport.scale : 1);

  let run = null;
  // The page under a spot, or the nearest one when the spot is in a gap.
  const pageAt = (y) => {
    let best = 1;
    let gap = Infinity;
    for (let n = 1; page(n); n += 1) {
      const box = page(n).getBoundingClientRect();
      const away = Math.max(box.top - y, y - box.bottom, 0);
      if (away < gap) [best, gap] = [n, away];
    }
    return best;
  };

  const after = new MessageChannel();
  let seen = 0;
  let frameAt = 0;
  // After the frame's own work, so the numbers are what the frame shows.
  after.port1.onmessage = () => {
    if (!run) return;
    const el = page(run.n);
    const box = el?.getBoundingClientRect();
    if (box) {
      const [left, top] = glass(box.left, box.top);
      const now = [frameAt - run.from, left, top, box.width * zoom(), run.n, seen].map(round);
      const last = run.frames.at(-1);
      run.quiet = last && now.slice(1, 5).every((v, i) => Math.abs(v - last[i + 1]) < 0.05) ? run.quiet + 1 : 0;
      run.frames.push(now);
    }
    const ms = performance.now() - run.from;
    if ((!run.down && run.quiet > 45) || ms > 12000) {
      const { frames, touches, from } = run;
      const jobs = (window.fingersJobs || []).splice(0).map(([kind, at, took]) => [kind, Math.round(at - from), took]).filter(([, at]) => at > -50);
      const drawn = [...document.querySelectorAll("canvas")].map((c) => [c.className.slice(0, 30), c.width, c.height, Math.round(c.getBoundingClientRect().width)]);
      run = null;
      fetch("/measure", { method: "POST", body: JSON.stringify({ kind: "fingers", frames, touches, jobs, drawn }) }).catch(() => {});
    }
  };
  const tick = (now) => {
    if (!run) return;
    frameAt = now;
    seen = run.touches.length;
    after.port2.postMessage(0);
    requestAnimationFrame(tick);
  };

  const heard = (event) => {
    if (!run) {
      if (event.type !== "touchstart" || !event.target.closest?.(area)) return;
      run = { from: event.timeStamp, touches: [], frames: [], quiet: 0, down: 0, n: 1 };
      requestAnimationFrame(tick);
    }
    const fingers = [...event.touches].map((t) => [t.identifier, ...glass(t.clientX, t.clientY).map(round)]);
    if (event.type === "touchstart") run.n = pageAt([...event.touches].reduce((sum, t) => sum + t.clientY, 0) / event.touches.length);
    run.down = event.touches.length;
    run.quiet = 0;
    run.touches.push([round(event.timeStamp - run.from), event.type.slice(5), fingers]);
  };
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
    addEventListener(type, heard, { capture: true, passive: true });
  }

  // Past the sign-in form, wait for the plan, take the Pan tool, say so.
  const words = (el) => el.getAttribute("aria-label") || el.textContent.trim();
  const button = (name) => [...document.querySelectorAll("button, a, [role=button], [role=radio]")].find((el) => name.test(words(el)) && el.getClientRects().length);
  let tries = 0;
  const ready = setInterval(() => {
    tries += 1;
    if (!PLAIN) {
      button(/^Continue without an account$/)?.click();
      const pan = button(/^Pan( tool)?$/);
      if (!pan || !document.querySelector(".survey-pdfjs-page-canvas")) return;
      if (tries % 2 === 0) return;
      pan.click();
    }
    clearInterval(ready);
    setTimeout(() => fetch("/measure", { method: "POST", body: JSON.stringify({ kind: "ready", page: location.pathname, size: [innerWidth, innerHeight] }) }), PLAIN ? 500 : 4000);
  }, 1000);
})();
