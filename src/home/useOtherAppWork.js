import { useEffect, useState } from 'react';
import { keepWork, knownWork, workIsStale } from './newImport.js';
import { askOtherAppWork } from '../suite/otherAppWork.js';

const APPS = ['Walkthru', 'Plot'];
const storage = () => { try { return window.localStorage; } catch { return null; } };

/**
 * The other apps this account has work in, for New / Import (KAL-1067). What
 * this device knows shows at once. The server is asked when that is old and the
 * window opens, and once in a quiet moment on a device that never asked, so the
 * rows are there from the first frame. No answer (offline) changes nothing.
 */
export function useOtherAppWork({ client, userId, open }) {
  const [known, setKnown] = useState({ userId: null, work: null });
  const mine = known.userId === userId ? known.work : knownWork(storage(), userId);
  const never = Boolean(userId) && !mine;
  useEffect(() => {
    if (!client || !userId || !(open || never) || !workIsStale(knownWork(storage(), userId), APPS)) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      askOtherAppWork(client).then((apps) => {
        const work = keepWork(storage(), userId, apps);
        if (live) setKnown({ userId, work });
      }, () => {});
    }, open ? 0 : 4000);
    return () => { live = false; clearTimeout(timer); };
  }, [client, userId, open, never]);
  return mine?.apps || null;
}
