// On an app's kalvoe.com address, Sign in is a page of its own: the one Kal
// Voe sign-in page (KAL-1057, utils/kalvoeAccounts.js). This stands where the
// in-app form would, and takes the person there.
import { useEffect, useRef, useState } from 'react';
import Spinner from './Spinner';
import { goToAccounts } from '../utils/kalvoeAccounts.js';
import { clearCompanySignInRequired, peekCompanySignInRequired } from '../utils/companySignIn.js';
import { SIGN_IN_ENDED_WORDS } from '../utils/signOutAsked.js';
import './AuthModal.css';

export default function AccountsHandOff({ initialMode, onClose, onDismiss, onLeave, reason = '' }) {
  const [slow, setSlow] = useState(false);
  const close = useRef(null);
  close.current = onDismiss || onClose;
  const asked = useRef(null);
  asked.current = { initialMode, noAccount: Boolean(onDismiss), onLeave, ended: reason === SIGN_IN_ENDED_WORDS };

  useEffect(() => {
    const { initialMode: mode, noAccount, onLeave: leaving, ended } = asked.current;
    leaving?.();
    const company = peekCompanySignInRequired() || '';
    clearCompanySignInRequired();
    goToAccounts(mode === 'signup' ? 'create' : 'signIn', { noAccount, company, reason: ended ? 'expired' : '' });
    // A spinner waits half a second, so a quick move never flashes one.
    const timer = setTimeout(() => setSlow(true), 500);
    // Back brings this very page out of the browser's memory, still "opening".
    const onShow = (event) => { if (event.persisted) close.current?.(); };
    window.addEventListener('pageshow', onShow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  if (!slow) return null;
  return <div className="auth-hand-off" role="status"><Spinner size={14} /> Opening sign-in…</div>;
}
