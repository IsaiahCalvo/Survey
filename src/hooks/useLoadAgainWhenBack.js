import { useEffect, useRef } from 'react';
import { onServerBack } from '../utils/serverReachable.js';

/** A phone says "online" a moment before anything gets through, so ask twice. */
export const SECOND_TRY_MS = 3000;

/**
 * A box that could not load asks again by itself when the connection or the
 * server comes back. Its Try again button stays for anyone who does not want
 * to wait. While `failed` is false a return does nothing.
 */
export default function useLoadAgainWhenBack(failed, again) {
  const latest = useRef(null);
  latest.current = failed ? again : null;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let timer = null;
    const back = () => {
      if (!latest.current) return;
      latest.current();
      clearTimeout(timer);
      timer = setTimeout(() => latest.current?.(), SECOND_TRY_MS);
    };
    window.addEventListener('online', back);
    const stop = onServerBack(back);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('online', back);
      stop();
    };
  }, []);
}
