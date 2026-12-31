// The Survey panel's Report button (nightly 'survey-report'): one button that
// opens a short menu of formats. The report kit picked in the template sets
// what the report holds; this only picks the file type.
import MenuGlide from './MenuGlide.jsx';
import { useEffect, useRef, useState } from 'react';
import Icon from '../Icons';
import Spinner from './Spinner';
import MotionPresence from './MotionPresence.jsx';
import './SurveyReportMenu.css';
import { useTooltip } from './Tooltip';
import { watchLightPopover } from './dismissRules.js';
import { useBackLayer } from '../utils/backNavigation.js';

export const REPORT_FORMATS = Object.freeze([
  { id: 'pptx', label: 'PowerPoint (.pptx)', icon: 'powerPoint' },
  { id: 'pdf', label: 'PDF (.pdf)', icon: 'filePdf' },
  { id: 'xlsx', label: 'Excel with chart (.xlsx)', icon: 'excel' },
  { id: 'csv', label: 'CSV table (.csv)', icon: 'fileCsv' },
]);

export default function SurveyReportMenu({ className, phone = false, disabled, busy, hint, onPick }) {
  const tip = useTooltip();
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  const wrapRef = useRef(null);
  const firstRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    firstRef.current?.focus();
    const stopWatching = watchLightPopover({ contains: (target) => Boolean(wrapRef.current?.contains(target)), close: () => setOpen(false), escape: false });
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      triggerRef.current?.focus();
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      stopWatching();
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className="survey-report" style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled || busy}
        onClick={() => setOpen((v) => !v)}
        {...(phone || open ? {} : tip(hint, 'above'))}
      >
        {busy
          ? <Spinner size={phone ? 16 : 14} color="var(--text-1)" trackColor="var(--surface-3)" />
          : <Icon name="document" size={phone ? 16 : 14} color="currentColor" />}
        <span aria-label={busy ? 'Making report…' : undefined}>Report</span>
      </button>
      <MotionPresence open={open} kind="menu">
        {open && (
          <div
            className={`survey-report__menu opens-up${phone ? ' is-phone' : ''}`}
            role="menu"
            aria-label="Report format"
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault();
              const items = [...e.currentTarget.querySelectorAll('[role="menuitem"]')];
              const at = items.indexOf(document.activeElement);
              items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
            }}
          >
            <MenuGlide />
            {REPORT_FORMATS.map((f, i) => (
              <button
                key={f.id}
                ref={i === 0 ? firstRef : undefined}
                type="button"
                role="menuitem"
                onClick={() => { triggerRef.current?.focus(); setOpen(false); onPick(f.id); }}
              >
                <Icon name={f.icon} size={16} />
                {f.label}
              </button>
            ))}
          </div>
        )}
      </MotionPresence>
    </span>
  );
}
