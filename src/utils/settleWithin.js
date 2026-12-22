/**
 * `promise`'s value, or `fallback` when it takes longer than `ms`. The timer
 * goes as soon as the promise settles: one left running holds everything its
 * caller holds until it fires. Waits on an open file's bytes run 30 to 60 s,
 * so each closed file stayed in memory that long (#2598).
 */
export function settleWithin(promise, ms, fallback) {
  let timer = 0;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
