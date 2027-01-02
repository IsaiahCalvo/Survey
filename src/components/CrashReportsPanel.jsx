/**
 * CrashReportsPanel.jsx — Settings > Help and about > Crash reports.
 *
 * Owner 2026-10-07: the app "keeps crashing" and nobody could see why. Every
 * crash on this device leaves a short note (utils/crashLog.js, the last 20,
 * kept in this browser only); this lists them with one Copy button so the
 * owner can paste them to us. Nothing here sends anything anywhere.
 */
import { useEffect, useState } from 'react';
import {
  clearCrashReports, crashKindLabel, formatCrashReports, onCrashRecorded, readCrashReports,
} from '../utils/crashLog';
import { shortDate } from '../utils/dateWords.js';
import { settingLabel } from '../home/settingsSections.js';
import { Button, Part, Row } from './settingsRows.jsx';

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall back below */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

const when = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '';
  return shortDate(date, { time: true });
};

export default function CrashReportsPanel() {
  const [records, setRecords] = useState(() => readCrashReports());
  const [note, setNote] = useState('');

  useEffect(() => onCrashRecorded(() => setRecords(readCrashReports())), []);
  useEffect(() => {
    if (!note) return undefined;
    const timer = window.setTimeout(() => setNote(''), 2500);
    return () => window.clearTimeout(timer);
  }, [note]);

  const newestFirst = records.slice().reverse();

  return (
    <Part title={settingLabel('crash-reports')} data-setting="crash-reports">
      <Row
        name={records.length ? `${records.length} on this device` : 'None on this device'}
        line="When Survey crashes, freezes or closes by itself, a short note is kept here. We get a copy, with no names or drawings, while Send usage statistics is on."
      >
        <span className="kvset-state" role="status">{note}</span>
        {records.length > 0 && (
          <>
            <Button onClick={async () => setNote(await copyText(formatCrashReports(records)) ? 'Copied.' : 'Could not copy. Select the text below instead.')}>Copy</Button>
            <Button onClick={() => { clearCrashReports(); setRecords([]); setNote('Cleared.'); }}>Clear</Button>
          </>
        )}
      </Row>
      {newestFirst.length > 0 && (
        <ul className="crash-reports-list">
          {newestFirst.map((r) => (
            <li key={r.id} className="crash-reports-item">
              <details>
                <summary>
                  <span className="crash-reports-when">{when(r.at)}</span>
                  <span className="crash-reports-kind">{crashKindLabel(r.kind)}{r.count > 1 ? ` x${r.count}` : ''}</span>
                  <span className="crash-reports-what">{r.message}</span>
                </summary>
                <pre className="crash-reports-text">{formatCrashReports([r]).replace(/^#1 /, '')}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}
