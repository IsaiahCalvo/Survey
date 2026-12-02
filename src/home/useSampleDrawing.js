// "Try a sample drawing": a made-up floor plan (scripts/make-sample-drawing.mjs)
// so a new person can try markup before finding a PDF of their own. It goes
// through the same upload as a dropped file and opens straight away. Used by
// an empty Home and, on Free, the empty Templates screen (#1971).
import { useCallback, useState } from 'react';
import sampleFloorPlanUrl from '../assets/sample-floor-plan.pdf?url';

export function useSampleDrawing(onDropFiles, logTag = 'sample drawing') {
  const [sampleBusy, setSampleBusy] = useState(false);
  const trySample = useCallback(async () => {
    if (sampleBusy || !onDropFiles) return;
    setSampleBusy(true);
    try {
      const response = await fetch(sampleFloorPlanUrl);
      if (!response.ok) throw new Error(`sample drawing: HTTP ${response.status}`);
      const file = new File([await response.blob()], 'Sample floor plan.pdf', { type: 'application/pdf' });
      await onDropFiles([file], { projectId: null, open: true, sample: true });
    } catch (error) {
      console.error(`[${logTag}] sample drawing failed`, error);
    } finally {
      setSampleBusy(false);
    }
  }, [logTag, onDropFiles, sampleBusy]);
  return { sampleBusy, trySample };
}
