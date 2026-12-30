// "Send to Plot" / "Send to Walkthru" (KAL-1001, E54): the one Send window, with
// the same words in all three apps. A document goes on its own ("No project"),
// into a project, or with its whole project. A new project can be made on the
// way. The send itself is Dashboard's sendProjectTransfer; this is only its
// window.

import { useEffect, useRef, useState } from 'react';
import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from './DialogCard.jsx';
import ValueSelect from './ValueSelect.jsx';
import Spinner from './Spinner';
import { PROJECT_NAME_MAX } from '../home/projectNameRules.js';

const NEW_PROJECT = 'new';
const NO_PROJECT = 'none';
const WHAT = [
  { value: 'document', label: 'This document' },
  { value: 'project', label: 'The whole project' },
];

/**
 * @param {object} props
 * @param {string} props.appName  "Plot" or "Walkthru"
 * @param {string} props.fileName
 * @param {{id: string, name: string}[]} props.projects  the ones you can edit
 * @param {string} [props.projectId]  the one the document is in, when you can edit it
 * @param {(pick: {projectId?: string | null, newName?: string, whole?: boolean}) => Promise<{done?: boolean, problem?: string, project?: {id: string, name: string}}>} props.onSend
 *   called inside the click, so the other app's tab may open. `problem` is said
 *   in the window; `project` is one it made, picked for the next try.
 * @param {() => void} props.onClose
 */
export default function SuiteSendDialog({ appName, fileName, projects, projectId = '', onSend, onClose }) {
  const [made, setMade] = useState(null);
  const [picked, setPicked] = useState(projectId || NO_PROJECT);
  const [what, setWhat] = useState('document');
  const [newName, setNewName] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const nameRef = useRef(null);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);
  // Picking "New project…" is asking to type its name.
  useEffect(() => { if (picked === NEW_PROJECT) nameRef.current?.focus({ preventScroll: true }); }, [picked]);

  const whole = what === 'project';
  const isNew = !whole && picked === NEW_PROJECT;
  const ready = !isNew || Boolean(newName.trim());
  const submit = async (event) => {
    event.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setProblem('');
    const result = await onSend(whole ? { projectId, whole }
      : isNew ? { newName } : { projectId: picked === NO_PROJECT ? null : picked });
    if (!shown.current) return;
    if (result?.done) { onClose(); return; }
    if (result?.project) {
      setMade(result.project);
      setPicked(result.project.id);
    }
    setProblem(result?.problem || '');
    setSending(false);
  };

  const options = [
    { id: NO_PROJECT, name: 'No project' },
    ...(made && !projects.some((project) => project.id === made.id) ? [made] : []),
    ...projects,
  ].map((project) => ({ value: project.id, label: project.name }));
  options.push({ value: NEW_PROJECT, label: 'New project…' });

  return (
    <DialogCard
      as="form"
      title={`Send to ${appName}`}
      message={<span data-suite-send-file="" style={{ overflowWrap: 'anywhere' }}>{fileName}</span>}
      width={420}
      onClose={onClose}
      // A stray press on the cover never throws typing or a running send away.
      onScrim={() => { if (!sending && !newName) onClose(); }}
      cardProps={{ onSubmit: submit, 'data-suite-send': '', 'aria-busy': sending || undefined }}
      footer={(
        <>
          {/* Beside the buttons, as in the Save windows: no gap waits for it. */}
          <p role="alert" style={{ flex: '1 1 0', minWidth: 0, margin: '0 4px 0 0', fontSize: 12, lineHeight: '16px', color: 'var(--danger-text)', overflowWrap: 'anywhere' }}>{problem}</p>
          <button type="button" className="hub-btn dialog-touch-pad" disabled={sending} onClick={onClose}>Cancel</button>
          <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad" disabled={!ready || sending} style={{ minWidth: 104, justifyContent: 'center' }}>
            {sending ? <><Spinner size={14} color="currentColor" />Sending…</> : 'Send'}
          </button>
        </>
      )}
    >
      {projectId && (
        <div style={{ marginBottom: 12 }}>
          <span aria-hidden="true" style={DIALOG_LABEL_STYLE}>What to send</span>
          <ValueSelect label="What to send" options={WHAT} value={what} onChange={(value) => { setWhat(value); setProblem(''); }} disabled={sending} />
        </div>
      )}
      <span aria-hidden="true" style={DIALOG_LABEL_STYLE}>Project</span>
      <ValueSelect
        label="Project"
        options={options}
        value={whole ? projectId : picked}
        onChange={(value) => { setPicked(value); setProblem(''); }}
        disabled={sending || whole}
      />
      {isNew && (
        <label style={{ display: 'block', marginTop: 12 }}>
          <span style={DIALOG_LABEL_STYLE}>Project name</span>
          <input
            ref={nameRef}
            className="dialog-prompt-input"
            type="text"
            value={newName}
            maxLength={PROJECT_NAME_MAX}
            disabled={sending}
            onChange={(event) => { setNewName(event.target.value); setProblem(''); }}
            style={DIALOG_FIELD_STYLE}
          />
        </label>
      )}
    </DialogCard>
  );
}
