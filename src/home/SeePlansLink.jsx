import { seePlansAction } from '../utils/surveyNeedsPro.js';

/** After "Upgrade to Pro ..." inside a window: the way to do it (KAL-1046).
 * Shows nothing in the phone apps, where the words leave the upgrade out too.
 * Settings opens over the window, so nothing typed in it is lost. */
export default function SeePlansLink() {
  const action = seePlansAction();
  if (!action) return null;
  return (
    <button type="button" className="hub-link-btn" data-see-plans onClick={action.onClick}
      style={{ border: 0, background: 'transparent', color: 'inherit', font: 'inherit', padding: 0, marginLeft: 6, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 2 }}>
      See plans
    </button>
  );
}
