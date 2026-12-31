// Nightly 'phone-sign': /sign/<token>, the page a phone opens from the QR
// code in the computer's Add signature dialog. No sign-in: the token in the
// link is the only key, it works once and runs out after 10 minutes.
import { useState } from 'react';
import SignaturePad from '../signature/SignaturePad.jsx';
import { phoneSignTokenFromPath, submitPhoneSignature } from '../signature/phoneSign.js';
import { SIGNATURE_INKS, SIGNATURE_WIDTH } from '../signature/signaturePicture.js';
import { buildAppDestination } from '../utils/accountPlatform';
import '../components/SignatureCard.css';
import './lonePage.css';
import BusyLabel from '../components/BusyLabel';

// #2381: a bad link gets the same centered card as every other bad Survey
// link (the invite page), with a way back to Survey.
function goHome() {
  window.location.assign(buildAppDestination());
}

export default function PhoneSignPage() {
  const [token] = useState(() => phoneSignTokenFromPath(window.location.pathname));
  const [strokes, setStrokes] = useState([]);
  const [status, setStatus] = useState(token ? 'drawing' : 'bad-link');
  const [offline, setOffline] = useState(false);
  const signing = status === 'drawing' || status === 'sending' || status === 'failed';
  const hasInk = strokes.some((s) => s.length > 0);

  const send = async () => {
    if (!hasInk || status === 'sending') return;
    setStatus('sending');
    const ok = await submitPhoneSignature(token, strokes).catch(() => false);
    setOffline(!ok && navigator.onLine === false);
    setStatus(ok ? 'sent' : 'failed');
  };

  return (
    <main className={`phone-sign-page${status === 'bad-link' ? ' phone-sign-page--card' : ''}${signing ? ' phone-sign-page--pad' : ''}`} data-phone-sign-page={status} data-lone-page="true">
      {status === 'bad-link' && (
        <section className="phone-sign-card" aria-labelledby="phone-sign-bad-title">
          <div className="phone-sign-card__head">
            <span className="phone-sign-card__bar" aria-hidden="true" />
            <div>
              <div className="phone-sign-card__eyebrow">Survey · Signature</div>
              <h1 id="phone-sign-bad-title">This link doesn&apos;t work</h1>
            </div>
          </div>
          <div className="phone-sign-card__body">
            <p>Open Add signature on your computer, pick Phone and scan the new code.</p>
            <div className="phone-sign-page__actions">
              <button type="button" className="hub-btn" data-phone-sign-home="true" onClick={goHome}>Back to Survey</button>
            </div>
          </div>
        </section>
      )}
      {status === 'sent' && (
        <>
          <h1>Sent</h1>
          <p>Your signature is on your computer now. You can close this page.</p>
        </>
      )}
      {signing && (
        <>
          <h1>Sign here</h1>
          <p>Draw your signature with your finger, then tap Send.</p>
          <SignaturePad strokes={strokes} setStrokes={setStrokes} ink={SIGNATURE_INKS[0].hex} lineWidth={SIGNATURE_WIDTH.start} />
          {/* The line keeps its room while it is empty, so a failure moves nothing. */}
          <div className="phone-sign-page__foot">
            <p role="alert">
              {status === 'failed' && (offline
                ? 'Couldn\u2019t send: this phone is offline. Try again when it\u2019s back online.'
                : 'Couldn\u2019t send. The code may have run out: make a new one on your computer.')}
            </p>
            <div className="phone-sign-page__actions">
              <button type="button" className="hub-btn" onClick={() => setStrokes([])} disabled={!hasInk || status === 'sending'}>Clear</button>
              <button type="button" className="hub-btn hub-btn--primary" data-phone-sign-send="true" onClick={send} disabled={!hasInk || status === 'sending'}>
                <BusyLabel busy={status === 'sending'} doing="Sending…">Send</BusyLabel>
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
