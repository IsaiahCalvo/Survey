// The address Google and Microsoft send a person back to after they connect a
// drive. A person must only see Kal Voe's own address (KAL-1075), so the live
// server comes back through accounts.kalvoe.com/drive, which passes the visit
// on (functions/_lib/accountsDrive.js). Both makers' apps list that address.
// A local stack keeps its own address, and SHEET_SYNC_PUBLIC_URL still wins.

const LIVE_SERVER = 'https://cvamwtpsuvxvjdnotbeg.supabase.co';
const LIVE_BASE = 'https://accounts.kalvoe.com/drive';

export function sheetSyncPublicBase(env) {
  const set = String(env.SHEET_SYNC_PUBLIC_URL || '').replace(/\/$/, '');
  if (set) return set;
  const server = String(env.SUPABASE_URL || '').replace(/\/$/, '');
  return server === LIVE_SERVER ? LIVE_BASE : `${server}/functions/v1/sheet-sync`;
}
