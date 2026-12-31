// src/hooks/useStaysForExit.js
//
// True while `shown`, and for `ms` after it turns false, so a thing that is
// going can stay drawn for its exit (a pane folding shut, a row fading out).
// Worked out during render, so the render that hides it already keeps it.
// Pass 0 (reduced motion) and it goes at once.
import { useEffect, useState } from 'react';
import { afterExit } from '../utils/safariFirstFrames.js';

export default function useStaysForExit(shown, ms) {
  const [staying, setStaying] = useState(false);
  const [wasShown, setWasShown] = useState(shown);
  if (wasShown !== shown) {
    setWasShown(shown);
    setStaying(!shown && ms > 0);
  }
  useEffect(() => {
    if (!staying) return undefined;
    return afterExit(() => setStaying(false), ms);
  }, [staying, ms]);
  return Boolean(shown) || staying;
}
