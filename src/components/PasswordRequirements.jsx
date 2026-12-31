/* Shared password-requirements affordance used by every place a password is
 * set (reset page, account settings, sign-up). Shows a compact "Password does
 * not meet requirements" error with an info icon; hovering (or focusing) the
 * icon reveals a live checklist that ticks each rule in green as it is met — the
 * way professional apps surface password rules without a wall of text.
 *
 * Rules come from authFlow.passwordRequirements so the tooltip and the submit
 * validators can never drift apart.
 */
import { useEffect, useRef, useState } from 'react';
import { PASSWORD_MIN_LENGTH, passwordRequirements } from './authFlow';
import { watchLightPopover } from './dismissRules';
import Icon from '../Icons';
import './PasswordRequirements.css';

// Short forms for the open checklist, where two columns must fit a phone.
const SHORT_LABELS = {
  length: `${PASSWORD_MIN_LENGTH}+ characters`,
  upper: 'A capital letter',
  lower: 'A small letter',
  number: 'A number',
  special: 'A symbol (! @ # …)',
  nospace: 'No spaces',
  nopersonal: 'Not your name or email',
};

const DEFAULT_THEME = {
  ink: 'var(--text-1)', muted: 'var(--text-3)', card: 'var(--surface-1)', rule: 'var(--border)',
  danger: 'var(--danger)', good: 'var(--success)',
};

export default function PasswordRequirements({
  password = '',
  email = '',
  firstName = '',
  lastName = '',
  theme = {},
  align = 'left',
  inline = false,
}) {
  const [open, setOpen] = useState(false);
  // #2392: on a touch screen a tap toggles the checklist. Touch sends click
  // and then mouseleave at once, so only a real mouse opens it on hover and
  // closes it on leave; a tap outside or Escape closes it.
  const iconRef = useRef(null);
  const touchDown = useRef(false);
  // The shared light-popover rule closes it on a press outside, and Escape
  // closes only the checklist: it runs before a dialog's focus trap, so in
  // account settings Escape no longer shuts the whole Settings window.
  useEffect(() => (open
    ? watchLightPopover({
      contains: (el) => Boolean(iconRef.current?.contains(el)),
      close: () => setOpen(false),
    })
    : undefined), [open]);
  const t = { ...DEFAULT_THEME, ...theme };
  const reqs = passwordRequirements(password, { email, firstName, lastName });
  const allMet = reqs.every((r) => r.met);
  const touched = String(password || '').length > 0;
  const invalid = touched && !allMet;
  const iconColor = invalid ? t.danger : t.muted;

  // Sign-up: a new person has no rules in mind yet, so the checklist sits
  // open under the field instead of behind the "i" (which covered the email
  // field on phones).
  if (inline) {
    return (
      <div aria-live="polite" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 10 }}>
        {reqs.map((r) => (
          <div key={r.id} style={{ display: 'flex', gap: 6, fontSize: 11.5, color: r.met ? t.ink : (invalid ? t.danger : t.muted), lineHeight: 1.55 }}>
            <span style={{ width: 12, height: 12, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginTop: 3, color: r.met ? t.good : undefined }}>{r.met ? <Icon name="check" size={12} /> : '○'}</span>
            <span>{SHORT_LABELS[r.id] || r.label}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, minHeight: 18 }}>
      {invalid && (
        <span style={{ color: t.danger, fontSize: 12, fontWeight: 600 }}>Password does not meet requirements</span>
      )}
      {!invalid && (
        <span style={{ color: t.muted, fontSize: 11.5 }}>Password requirements</span>
      )}
      <span
        role="button"
        tabIndex={0}
        aria-label="Password requirements"
        className="password-requirements-icon"
        ref={iconRef}
        onPointerDown={(e) => { touchDown.current = e.pointerType !== 'mouse'; }}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpen(true); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false); }}
        onClick={() => {
          if (touchDown.current) setOpen((was) => !was);
          touchDown.current = false;
        }}
        onFocus={() => { if (!touchDown.current) setOpen(true); }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((was) => !was); }
        }}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 18, height: 18, borderRadius: '50%',
          border: `1px solid ${iconColor}`, color: iconColor,
          fontSize: 11, fontWeight: 700, cursor: 'help', flex: 'none',
          fontStyle: 'italic', lineHeight: 1, userSelect: 'none',
        }}
      >
        i
      </span>

      {open && (
        <div
          style={{
            position: 'absolute', bottom: 'calc(100% + 8px)',
            [align === 'right' ? 'right' : 'left']: 0,
            zIndex: 60, width: 300, background: t.card,
            border: `1px solid ${t.rule}`, borderRadius: 8, padding: '11px 13px',
            boxShadow: '0 14px 34px rgba(0,0,0,0.55)', cursor: 'default',
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 700, color: t.ink, marginBottom: 7 }}>Your password must:</div>
          {reqs.map((r) => (
            <div key={r.id} style={{ display: 'flex', gap: 7, fontSize: 11.5, color: r.met ? t.ink : t.muted, lineHeight: 1.55 }}>
              <span style={{ width: 12, height: 12, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: r.met ? t.good : undefined }}>{r.met ? <Icon name="check" size={12} /> : '○'}</span>
              <span>{r.label}</span>
            </div>
          ))}
          <div style={{ fontSize: 10.5, color: t.muted, marginTop: 8, lineHeight: 1.45, borderTop: `1px solid ${t.rule}`, paddingTop: 7 }}>
            It must also be different from your current password, and can't be a
            common or breached password.
          </div>
        </div>
      )}
    </div>
  );
}
