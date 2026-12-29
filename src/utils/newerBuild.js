// Is a newer Survey out than the one this page runs? Its own first script is
// no longer on the front page then. Only that makes code files disappear; a
// weak connection makes them fail too, and a reload would cost the person what
// they were typing for nothing (KAL-1052).
export async function newerBuildIsOut({ doc = document, fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const mine = [...doc.querySelectorAll('script[type="module"][src]')]
    .map((script) => script.getAttribute('src').split('/').pop())
    .find((name) => /^index-.+\.js$/.test(name));
  if (!mine) return true; // can't tell: treat it as one
  try {
    const signal = globalThis.AbortSignal?.timeout?.(timeoutMs);
    const page = await fetchImpl('/', { cache: 'no-store', signal });
    return page.ok && !(await page.text()).includes(mine);
  } catch {
    return false;
  }
}
