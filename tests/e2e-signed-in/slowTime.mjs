// Shared by the specs that capture a move frame by frame (search-hit-glide,
// survey-locate-marker).
//
// Slow motion for the frame capture: the cloud test machine draws a heavy
// drawing at a few frames a second, too few to see a 400 ms move. Time in the
// page (performance.now, animation-frame time stamps and timer delays) runs
// at `scale` while a jump is captured, so the move spans many real frames.
export const SLOW_TIME_SCRIPT = () => {
  const realNow = performance.now.bind(performance);
  let scale = 1;
  let baseReal = 0;
  let baseVirtual = 0;
  const virtualNow = () => baseVirtual + (realNow() - baseReal) * scale;
  window.__setTimeScale = (next) => {
    baseVirtual = virtualNow();
    baseReal = realNow();
    scale = next;
  };
  performance.now = virtualNow;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => raf(() => callback(virtualNow()));
  const timeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => timeout(fn, (Number(ms) || 0) / scale, ...args);
};
// Page time runs at this share of real time while a move is captured.
export const SLOW = 0.04;

// How slow to run page time for one capture. SLOW was set for the cloud test
// machine (a few frames a second). A GitHub runner draws these moves at
// ~45-55 frames a second, so at SLOW a 1.2 s move gave 1,200-1,700 frames and
// each capture waited 30 s. This picks the time scale from the frame rate the
// page shows now, so a move always spans about FRAMES_PER_PAGE_SECOND real
// frames per second of page time (~480 for a 1.2 s move; the checks ask for 4
// moving frames and no frame with most of the move). Page time never runs
// slower than SLOW (a slow machine keeps today's capture) nor faster than half
// speed. Call it at time scale 1.
export const FRAMES_PER_PAGE_SECOND = 400;
export async function captureScale(page) {
  const fps = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const start = performance.now();
    const tick = () => {
      frames += 1;
      const spent = performance.now() - start;
      if (spent >= 500) resolve((frames * 1000) / spent);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  return Math.min(0.5, Math.max(SLOW, fps / FRAMES_PER_PAGE_SECOND));
}
