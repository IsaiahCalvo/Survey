// Apart from WalkthruHandoffDialog.jsx, so Home can say it before that window's code is here.

/** How many drawings a walk or job brings, all its parts together. */
export const drawingCount = (walk) => (walk?.parts || [walk]).reduce((sum, part) => sum + (part?.floors?.length || 0), 0);

/** What the footer says while a walk or job goes in: which photo, they go first, then which drawing, once more than one is coming. */
export function addingWords({ step, drawings, job, photo = 0, photos = 0 }) {
  if (photo > 0 && photos > 1) return `Adding photo ${Math.min(photo, photos)} of ${photos}…`;
  if (step > 0 && drawings > 1) return `Adding drawing ${Math.min(step, drawings)} of ${drawings}…`;
  return job ? 'Adding the job…' : 'Adding the walk…';
}
