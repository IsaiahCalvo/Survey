// Put into the app's page on a test phone. It asks run.mjs what to do, does it,
// and sends back the answer: Safari lets no test tool run code in a page.
(() => {
  if (window.top !== window) return;
  // Only for the walk itself, or inside a phone app: the finger scores
  // (fingers/run.mjs) must not share the page with it.
  if (!/[?&]toolsWalk\b/.test(location.search) && !window.ReactNativeWebView) return;
  const at = "http://127.0.0.1:4198";
  const loop = async () => {
    for (;;) {
      try {
        const asked = await fetch(`${at}/ask`, { cache: "no-store" });
        if (asked.status !== 200) continue;
        const { id, code } = await asked.json();
        let said;
        try { said = { value: (0, eval)(code) ?? null }; } catch (error) { said = { error: String(error) }; }
        await fetch(`${at}/answer`, { method: "POST", body: JSON.stringify({ id, ...said }) });
      } catch {
        await new Promise((done) => setTimeout(done, 1000));
      }
    }
  };
  loop();
})();
