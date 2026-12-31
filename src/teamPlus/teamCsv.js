/* Team page extras (flag `team-plus`, Drawboard Projects parity TG-03, TG-05,
   EX-18): a note in the invite email, bulk invite from a CSV file
   (Email, Role) and the team list as a CSV. Pure: no React, no network
   (tests/teamCsv.test.mjs). */

export const INVITE_CSV_EXAMPLE = 'Email,Role\nalex@example.com,Editor\nsam@example.com,Viewer\n';
export const INVITE_CSV_MAX = 200;
export const INVITE_NOTE_MAX = 500;

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const ROLE_WORDS = Object.freeze({
  viewer: 'Viewer', reader: 'Viewer', view: 'Viewer', read: 'Viewer',
  commenter: 'Commenter', comment: 'Commenter',
  editor: 'Editor', collaborator: 'Editor', edit: 'Editor', 'super collaborator': 'Editor',
});

/** One CSV line into cells; handles "quoted, cells" and "" inside quotes. */
export function csvCells(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';' || ch === '\t' || ch === '|') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const HEAD_WITHIN = 20;

/** Outlook and Gmail copy a person as `Alex Smith <alex@example.com>`. */
const addressIn = (text) => (/<([^<>]+)>\s*$/.exec(text || '')?.[1] ?? String(text || '')).trim();

/** The lines that hold something, each with the line it starts on. A line break inside quotes (an address in Outlook's list) parts nothing. */
function csvLines(text) {
  const all = text.split(/\r\n|\r|\n/);
  const out = [];
  for (let i = 0; i < all.length; i += 1) {
    const line = i + 1;
    let whole = all[i];
    // Quotes that never shut are plain marks: the line stands alone.
    if (odd(whole)) {
      let end = i + 1;
      while (end < all.length && end - i < 20 && !odd(all[end])) end += 1;
      if (end < all.length && end - i < 20) { whole = all.slice(i, end + 1).join('\n'); i = end; }
    }
    if (whole.trim()) out.push({ text: whole, line });
  }
  return out;
}
const odd = (text) => text.split('"').length % 2 === 0;

/**
 * A CSV of people to invite -> { rows: [{ email, role }], problems: [string] }.
 * Columns are found by their header (Email, Role) in any order; under a
 * title too. With no header the first column is the email and the second the
 * role. A missing or
 * unknown role takes `fallbackRole`. Repeats keep the first line. Where the
 * Commenter role is off (`commenterOn` false) a Commenter line becomes a
 * Viewer, never an Editor.
 */
export function parseInviteCsv(text, { fallbackRole = 'Editor', commenterOn = false } = {}) {
  const lines = csvLines(String(text || '').replace(/^﻿/, ''));
  // Excel's own first line, "sep=;", says how the cells are parted.
  if (/^"?sep=.?"?$/i.test(lines[0]?.text || '')) lines.shift();
  const problems = [];
  if (!lines.length) return { rows: [], problems: ['The file is empty.'] };
  let emailCol = 0;
  let roleCol = 1;
  let start = 0;
  // The headings may stand under a title. A line that holds an address is a person, not the headings.
  for (let i = 0; i < Math.min(lines.length, HEAD_WITHIN); i += 1) {
    const cells = csvCells(lines[i].text);
    if (cells.some((c) => EMAIL_RE.test(addressIn(c)))) break;
    const head = cells.map((c) => c.toLowerCase().replace(/[-_\s]/g, ''));
    const at = head.findIndex((c) => c.includes('email'));
    if (at < 0 || (head.length > 1 && head.filter(Boolean).length < 2)) continue;
    emailCol = at;
    roleCol = head.findIndex((c) => c.includes('role') || c.includes('permission') || c.includes('access'));
    start = i + 1;
    break;
  }
  const seen = new Set();
  const rows = [];
  for (let i = start; i < lines.length; i += 1) {
    const cells = csvCells(lines[i].text);
    if (!cells.some(Boolean)) continue;
    const email = addressIn(cells[emailCol]).toLowerCase();
    if (!EMAIL_RE.test(email)) { problems.push(`Line ${lines[i].line}: "${cells[emailCol] || ''}" is not an email address.`); continue; }
    if (seen.has(email)) continue;
    seen.add(email);
    const roleText = roleCol >= 0 ? String(cells[roleCol] || '').toLowerCase().trim() : '';
    const known = ROLE_WORDS[roleText];
    const role = known === 'Commenter' && !commenterOn ? 'Viewer' : known || fallbackRole;
    if (roleText && role !== known) problems.push(`Line ${lines[i].line}: role "${cells[roleCol]}" is not ${commenterOn ? 'Viewer, Commenter' : 'Viewer'} or Editor, so ${email} gets ${role}.`);
    rows.push({ email, role });
    if (rows.length >= INVITE_CSV_MAX) { problems.push(`Only the first ${INVITE_CSV_MAX} people are invited at once.`); break; }
  }
  return { rows, problems };
}

/** "3 Editors and 9 Viewers" style count for the invite card. */
export function csvRoleSummary(rows) {
  const n = { Editor: 0, Commenter: 0, Viewer: 0 };
  for (const r of rows || []) n[r.role] = (n[r.role] || 0) + 1;
  const part = (count, word) => (count ? `${count} ${word}${count === 1 ? '' : 's'}` : '');
  const parts = [part(n.Editor, 'Editor'), part(n.Commenter, 'Commenter'), part(n.Viewer, 'Viewer')].filter(Boolean);
  return parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ') || 'nobody';
}

// A name that starts with = + - @ gets a ' first, so Excel never runs it.
const cell = (v) => {
  const text = String(v ?? '');
  const s = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The team list as CSV: Name, Email, Role, Status, Access, Added. */
export function teamCsv(rows) {
  const lines = [['Name', 'Email', 'Role', 'Status', 'Access', 'Added'].join(',')];
  for (const r of rows || []) {
    lines.push([r.name, r.email, r.role, r.status, r.access, r.added].map(cell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function teamCsvFileName(projectName, now = new Date()) {
  const base = String(projectName || 'Project').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Project';
  const pad = (n) => String(n).padStart(2, '0');
  return `${base} team ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}
