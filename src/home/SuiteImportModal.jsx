// New / Import (KAL-1067). One small window: a paper is one press away, with
// its size and turn above it, and under it one row for each place a file can
// come from. An app is a row only when this account has work there; its files
// open as a list in the same window. The look is newImport.css and the papers
// are newImport.js, which Walkthru and Plot share.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import DialogCard from '../components/DialogCard.jsx';
import ValueSelect from '../components/ValueSelect.jsx';
import Icon from '../Icons.jsx';
import Spinner from '../components/Spinner.jsx';
import { useTooltip } from '../components/Tooltip';
import { isFeatureOn, releaseChannel } from '../featureFlags.js';
import { plotImportLabel } from '../suite/plotImports.js';
import { plotAppUrl, plotJobUrl, walkthruAppUrl } from '../suite/suiteApps.js';
import { readSuiteTransferLink } from '../suite/suiteTransfer.js';
import { readUnits } from '../utils/annotationPreferences.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { BLANK_PAGE_SIZES, blankPageBox, buildBlankPdf, uniqueDocumentName } from '../utils/blankPdf.js';
import { isFileDrag, nextDragDepth } from '../utils/fileDrop.js';
import { failureWords } from '../utils/failureWords.js';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { showToast } from '../utils/toast';
import { QUICK_PAPERS, driveWord, keepPaper, lastPaper, sheetPaths, sheetSize } from './newImport.js';

const SIZE_OPTIONS = BLANK_PAGE_SIZES.map((size) => ({ value: size.id, label: size.label }));
const APPS = ['Walkthru', 'Plot'];
const APP_ICONS = { Walkthru: 'walkthruApp', Plot: 'plotApp' };
const deviceStorage = () => { try { return window.localStorage; } catch { return null; } };
const startSize = () => (isFeatureOn('default-units') && readUnits() === 'metric' ? 'a4' : 'letter');

const LIST_FRESH = 30 * 1000; // read this lately: opening the window again asks nothing
// Rows already on screen keep their place when the new answer comes; new ones go below.
function inPlace(shown = [], next = []) {
  const byId = new Map(next.map((row) => [row.id, row]));
  const kept = shown.filter((row) => byId.has(row.id)).map((row) => byId.get(row.id));
  const had = new Set(kept.map((row) => row.id));
  return [...kept, ...next.filter((row) => !had.has(row.id))];
}

function Sheet({ id, box }) {
  const { width, height } = sheetSize(box);
  const paths = useMemo(() => sheetPaths(id, { width, height }), [id, width, height]);
  return (
    <svg className="is-paper" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
      {Object.entries(paths).map(([tone, d]) => <path key={tone} className={`is-${tone}`} d={d} />)}
    </svg>
  );
}

function Row({ icon, iconSize = 18, words, small, side, ...button }) {
  return (
    <button type="button" className="new-import__row" aria-label={side === 'Connect' ? `Connect ${words}` : words} {...button}>
      <span className="new-import__icon"><Icon name={icon} size={iconSize} color="currentColor" /></span>
      <span className="new-import__words">{words}{small}</span>
      {side ? <span className="new-import__side">{side}</span> : null}
    </button>
  );
}

function FileRow({ app, row, busy, importing, onImport }) {
  const label = app === 'Plot' ? plotImportLabel(row) : 'Import';
  const words = (
    <span className="new-import__words">
      {row.name || row.title || 'Untitled'}
      {row.projectName && <small>{row.projectName}</small>}
      {label === 'Import source PDFs' && <small>Original plans only. Export from Plot for Plot’s own drawings.</small>}
      {!label && row.hasFile && <small>No source PDFs to import.</small>}
    </span>
  );
  if (label) {
    return (
      <button type="button" className="new-import__row" disabled={busy} onClick={() => onImport(row)}>
        {words}
        <span className="new-import__side">{importing ? <Spinner size={14} color="currentColor" /> : 'Import'}</span>
      </button>
    );
  }
  return (
    <div className="new-import__row is-still">
      {words}
      {row.jobId && !row.hasFile && <a className="new-import__link-out dialog-touch-pad" href={plotJobUrl(releaseChannel(), row)} target="_blank" rel="noreferrer">Open in Plot to export</a>}
    </div>
  );
}

/** Grey rows of the real size, for an account whose files this device never listed. */
function WaitingRows({ words }) {
  return (
    <div role="status" aria-label={words}>
      {[62, 44, 70, 52, 38].map((width) => <div key={width} className="new-import__wait" aria-hidden="true"><i style={{ width: `${width}%` }} /></div>)}
    </div>
  );
}

export default function SuiteImportModal({
  project, storageOnly = false, signedIn, onSignIn, onCreate, onMorePapers, existingNames = [], work = null,
  loadAccount, loadDrives, kept = null, progress = '', onWalk, onPlot, onTransfer, onLocal, accept, onMicrosoft, onGoogle, onClose, suspended = false,
}) {
  const id = useId();
  const tip = useTooltip();
  const phone = isPhoneLayout();
  const [paper, setPaper] = useState(() => lastPaper(deviceStorage(), BLANK_PAGE_SIZES.map((size) => size.id), startSize()));
  const [app, setApp] = useState(null); // whose files the window lists
  const [lists, setLists] = useState({}); // { Walkthru, Plot }: { rows, error, done }
  const listKey = (name) => `apps/${name}${project ? `/${project.id}` : ''}`;
  const asked = useRef({});
  const [drives, setDrives] = useState(null);
  const [doing, setDoing] = useState(null); // the paper, row or file being worked on
  // Android's Back goes out of an app's list first, then out of the window.
  useBackLayer(Boolean(app), () => { if (!doing) { setError(''); setApp(null); } });
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [dragDepth, setDragDepth] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const running = useRef(false);
  const dismissed = useRef(false);
  const input = useRef(null);
  const back = useRef(null);
  const opener = useRef(null);
  const busy = doing !== null;
  const making = QUICK_PAPERS.some((item) => item.id === doing);
  const box = blankPageBox(paper.sizeId, paper.orientation);
  const landscape = paper.orientation === 'landscape';
  const apps = signedIn && !storageOnly ? APPS.filter((name) => work?.[name]) : [];
  // Rows here from the start stand still; ones that come later glide in.
  const [first] = useState(() => new Set(apps));

  useEffect(() => {
    if (!signedIn) return undefined;
    let active = true;
    loadDrives().then((data) => { if (active) setDrives(data); }).catch(() => {});
    return () => { active = false; };
  }, [signedIn, loadDrives]);

  // The files of the apps this account uses load as the window opens, so a list
  // is there before it is asked for. Until then it is as it was last time.
  const appNames = apps.join();
  useEffect(() => {
    for (const name of appNames ? appNames.split(',') : []) {
      if (asked.current[name] === loadAccount) continue;
      const old = kept?.get(listKey(name));
      const fresh = !asked.current[name] && old?.rows.length && Date.now() - old.at < LIST_FRESH;
      asked.current[name] = loadAccount;
      if (fresh) continue;
      const show = (next) => {
        if (asked.current[name] === loadAccount) setLists((all) => ({ ...all, [name]: next(all[name]?.rows || old?.rows) }));
      };
      loadAccount(name).then((answer) => {
        if (!answer) return; // not ready: the next loadAccount asks
        const { rows, error: failed = false } = answer;
        if (failed) {
          show((before = []) => ({ rows: [...rows, ...before.filter((row) => !rows.some(({ id: same }) => same === row.id))], error: true, done: true }));
          return;
        }
        show((before) => ({ rows: inPlace(before, rows), done: true }));
        kept?.put(listKey(name), { rows });
      }, () => show((before) => ({ rows: before, error: true, done: true })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAccount, appNames, attempt]);

  useEffect(() => {
    if (app) back.current?.focus({ preventScroll: true });
    else opener.current?.focus({ preventScroll: true });
  }, [app]);

  function loadAgain() {
    asked.current[app] = 'again';
    setLists((all) => ({ ...all, [app]: { rows: all[app]?.rows } }));
    setAttempt((n) => n + 1);
  }

  async function run(what, action) {
    if (running.current) return;
    running.current = true;
    setDoing(what);
    setError('');
    try {
      if (await action() !== false) onClose();
    } catch (err) {
      setError(failureWords('Import failed. Try again.', err));
    } finally {
      running.current = false;
      setDoing(null);
    }
  }

  function changePaper(next) {
    setPaper(next);
    keepPaper(deviceStorage(), next);
  }

  // Closed while the paper is being made (X, Escape, Back): it is still made
  // and listed, but does not open over Home a moment later.
  async function make(item) {
    if (running.current) return;
    running.current = true;
    setDoing(item.id);
    setError('');
    const title = uniqueDocumentName(item.name, existingNames);
    try {
      const bytes = await buildBlankPdf({ title, ...paper, pages: item.pages, paper: item.paper });
      await onCreate(new File([bytes], `${title}.pdf`, { type: 'application/pdf' }), { open: () => !dismissed.current });
      if (dismissed.current) showToast(`“${title}” was made. It is in your documents.`, 'success');
      else onClose();
    } catch (err) {
      console.error('[SuiteImportModal] could not make the document', err);
      const words = failureWords('Couldn’t make the document', err);
      if (dismissed.current) showToast(words, 'error');
      else setError(words);
    } finally {
      running.current = false;
      if (!dismissed.current) setDoing(null);
    }
  }

  function close() {
    dismissed.current = true;
    onClose();
  }

  function leaveFor(action) {
    onClose();
    action();
  }

  function pickFile(files) {
    if (running.current || !files.length) return;
    if (files.length > 1) {
      setError('Choose one file at a time.');
      return;
    }
    void run('file', () => onLocal(files[0]));
  }

  // A file can be dropped anywhere on the window.
  function trackDrag(event, type) {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    if (type === 'dragover') event.dataTransfer.dropEffect = running.current ? 'none' : 'copy';
    if (!running.current) setDragDepth((depth) => nextDragDepth(depth, type));
  }
  const drop = storageOnly ? {} : {
    onDragEnter: (event) => trackDrag(event, 'dragenter'),
    onDragOver: (event) => trackDrag(event, 'dragover'),
    onDragLeave: (event) => trackDrag(event, 'dragleave'),
    onDrop: (event) => {
      event.preventDefault();
      event.stopPropagation();
      setDragDepth(0);
      pickFile(event.dataTransfer.files || []);
    },
  };

  const before = app ? kept?.get(listKey(app)) : null;
  const list = lists[app] || (before?.rows.length ? { rows: before.rows, done: true } : {});
  const rows = list.rows || [];
  const microsoftLinked = drives ? Boolean(drives.microsoft?.connected) : null;
  const googleLinked = drives ? Boolean(drives.google?.connected) : null;
  const formats = `PDF, Visio, Excel${accept?.includes('.kvjob') ? ', job file' : ''}${accept?.includes('image/') ? ' or photo' : ''}`;

  return (
    <DialogCard
      open={!suspended}
      title={storageOnly ? 'Connected Storage' : 'New / Import'}
      message={project ? `Add to ${project.name}` : undefined}
      width={400}
      atRoot
      busy={busy && !making}
      onClose={close}
      cardProps={storageOnly ? undefined : { 'data-home-new-sheet': 'true', ...drop }}
    >
      <div className="new-import" data-page={app ? 'list' : 'main'} data-busy={busy}>
        <div className="new-import__main">
          {!storageOnly && onCreate && (
            <section aria-labelledby={`${id}-new`}>
              <div className="new-import__head">
                <h3 id={`${id}-new`}>New document</h3>
                {phone ? (
                  <span className="new-import__pick">
                    <span aria-hidden="true">{SIZE_OPTIONS.find((o) => o.value === paper.sizeId)?.label}</span>
                    <select aria-label="Page size" value={paper.sizeId} disabled={busy} onChange={(e) => changePaper({ ...paper, sizeId: e.target.value })}>
                      {SIZE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </span>
                ) : (
                  <span className="new-import__size">
                    <ValueSelect label="Page size" value={paper.sizeId} options={SIZE_OPTIONS} width={176} disabled={busy} onChange={(sizeId) => changePaper({ ...paper, sizeId })} />
                  </span>
                )}
                <button
                  type="button"
                  className="new-import__turn"
                  aria-label="Landscape"
                  aria-pressed={landscape}
                  disabled={busy}
                  {...tip(landscape ? 'Turn upright' : 'Turn on its side', 'below')}
                  onClick={() => changePaper({ ...paper, orientation: landscape ? 'portrait' : 'landscape' })}
                >
                  <span aria-hidden="true" />
                </button>
              </div>
              <div className="new-import__papers">
                {QUICK_PAPERS.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    className="new-import__paper"
                    data-new-paper={item.id}
                    // Focus starts here, so a phone brings up no keyboard.
                    data-autofocus={index === 0 ? '' : undefined}
                    aria-label={item.name}
                    aria-busy={doing === item.id || undefined}
                    disabled={busy}
                    onClick={() => void make(item)}
                  >
                    <span className="new-import__sheet">
                      {doing === item.id ? <Spinner size={18} color="currentColor" /> : <Sheet id={item.id} box={box} />}
                    </span>
                    {item.label}
                  </button>
                ))}
                {onMorePapers && (
                  <button type="button" className="new-import__paper" aria-label="More papers" disabled={busy} onClick={() => leaveFor(() => onMorePapers(paper))}>
                    <span className="new-import__sheet"><Icon name="moreHorizontal" size={20} color="currentColor" /></span>
                    More
                  </button>
                )}
              </div>
            </section>
          )}
          <section className="new-import__from" aria-labelledby={`${id}-from`}>
            <h3 id={`${id}-from`}>Import</h3>
            {!storageOnly && <>
              <input ref={input} type="file" hidden accept={accept} disabled={busy} onChange={(event) => {
                const files = Array.from(event.target.files || []);
                event.target.value = '';
                pickFile(files);
              }} />
              <Row
                icon="upload"
                words={dragDepth > 0 ? 'Drop it here' : 'Choose a file'}
                small={<small id={`${id}-formats`}>{formats}</small>}
                aria-label="Choose a file" // also while it reads "Drop it here"
                aria-describedby={`${id}-formats`}
                data-dragging={dragDepth > 0}
                disabled={busy}
                side={doing === 'file' ? <Spinner size={14} color="currentColor" /> : null}
                onClick={() => input.current?.click()}
              />
            </>}
            <Row
              icon="oneDrive" words="OneDrive / SharePoint" side={driveWord({ signedIn, connected: microsoftLinked })} disabled={busy}
              onClick={() => leaveFor(signedIn ? onMicrosoft : onSignIn)}
            />
            <Row
              icon="googleDrive" words="Google Drive"
              side={driveWord({ signedIn, connected: googleLinked })} disabled={busy}
              onClick={() => leaveFor(signedIn ? onGoogle : onSignIn)}
            />
            {apps.map((name) => {
              const row = (
                <Row
                  key={name} icon={APP_ICONS[name]} words={name} aria-haspopup="true" disabled={busy}
                  side={<Icon name="chevronRight" size={14} color="currentColor" />}
                  onClick={(event) => { opener.current = event.currentTarget; setError(''); setApp(name); }}
                />
              );
              return first.has(name) ? row : <div key={name} className="new-import__late"><div>{row}</div></div>;
            })}
          </section>
        </div>
        {app && (
          <section className="new-import__list" aria-label={`${app} files`}>
            <div className="new-import__bar">
              <button ref={back} type="button" className="new-import__back" disabled={busy} onClick={() => { setError(''); setApp(null); }}>
                <Icon name="chevronLeft" size={14} color="currentColor" />{app}
              </button>
              <a href={app === 'Plot' ? plotAppUrl(releaseChannel()) : walkthruAppUrl(releaseChannel())} target="_blank" rel="noreferrer">Open {app}</a>
            </div>
            <div className="new-import__files">
              {!list.done && !rows.length && <WaitingRows words={`Loading ${app} files…`} />}
              {list.error && (
                <div className="new-import__failed" role="status">
                  <span>{rows.length ? `Some ${app} files could not be loaded.` : `Your ${app} files could not be loaded.`}</span>
                  <button className="new-import__button" type="button" disabled={busy} onClick={loadAgain}>Try again</button>
                </div>
              )}
              {list.done && !list.error && !rows.length && <p>{app === 'Plot' ? `No Plot jobs in ${project ? 'this Project' : 'your Projects'} yet.` : 'No Walkthru documents yet.'}</p>}
              {rows.length > 0 && (
                <ul>
                  {rows.map((row) => (
                    <li key={row.id}>
                      <FileRow app={app} row={row} busy={busy} importing={doing === row.id} onImport={(picked) => run(row.id, () => (app === 'Plot' ? onPlot(picked) : onWalk(picked)))} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <form className="new-import__transfer" noValidate onSubmit={(event) => {
              event.preventDefault();
              run('link', () => {
                let transfer;
                try { transfer = readSuiteTransferLink(link.trim()); } catch { /* Show a clear error below. */ }
                if (!transfer) throw new Error('Enter a valid Kal Voe transfer link.');
                return onTransfer(transfer);
              });
            }}>
              <input type="url" aria-label="Kal Voe transfer link" placeholder="Paste a transfer link" value={link} disabled={busy} onChange={(event) => setLink(event.target.value)} />
              <button className="new-import__button" type="submit" disabled={busy || !link.trim()}>Import link</button>
            </form>
          </section>
        )}
      </div>
      {/* Always here, so the window never grows when words come (KAL-1001). */}
      <div className="new-import__said">
        {busy && <p role="status">{making ? 'Making the document…' : progress || 'Importing into Survey…'}</p>}
        {error && !busy && <p role="alert">{error}</p>}
      </div>
    </DialogCard>
  );
}
