// Under "Waiting for …": what to do, and a way back to the sign-in page when
// the browser blocked its tab or the person closed it.
import './SheetSyncButton.css';

export default function ConnectWaiting({ who, page }) {
  const link = page?.url ? <a className="sheet-sync-link" href={page.url} target="_blank" rel="noopener noreferrer">{page.blocked ? `Open ${who} sign-in` : 'Open it again'}</a> : null;
  if (page?.blocked) return <p className="sheet-sync-note" role="alert">Your browser stopped the sign-in window. {link}</p>;
  return <p className="sheet-sync-note">Say yes on the {who} page. Survey finishes on its own.{link ? <> Closed it? {link}</> : null}</p>;
}
