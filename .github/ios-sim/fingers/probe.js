// TEMPORARY (KAL-986): where a pinch stalls. `?fingersCss=` tries a style out;
// jobs says which of the page's own work ran longer than 8 ms.
(() => {
  const css = new URLSearchParams(location.search).get("fingersCss");
  if (css) addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = css; document.head.append(s); });
  window.fingersJobs = [];
  const wrap = (kind, f) => (typeof f !== "function" ? f : function run(...a) {
    const from = performance.now();
    try { return f.apply(this, a); } finally {
      const ms = performance.now() - from;
      if (ms > 8) window.fingersJobs.push([kind, Math.round(from), Math.round(ms)]);
    }
  });
  const port = Object.getOwnPropertyDescriptor(MessagePort.prototype, "onmessage");
  Object.defineProperty(MessagePort.prototype, "onmessage", { configurable: true, get() { return port.get.call(this); }, set(f) { port.set.call(this, wrap("task", f)); } });
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => raf(wrap("raf", f));
  const later = window.setTimeout.bind(window);
  window.setTimeout = (f, ...a) => later(wrap("timeout", f), ...a);
  const add = EventTarget.prototype.addEventListener;
  const drop = EventTarget.prototype.removeEventListener;
  const known = new WeakMap();
  EventTarget.prototype.addEventListener = function addEventListener(type, f, o) {
    if (typeof f !== "function") return add.call(this, type, f, o);
    if (!known.has(f)) known.set(f, wrap("event", f));
    return add.call(this, type, known.get(f), o);
  };
  EventTarget.prototype.removeEventListener = function removeEventListener(type, f, o) { return drop.call(this, type, known.get(f) || f, o); };
})();
