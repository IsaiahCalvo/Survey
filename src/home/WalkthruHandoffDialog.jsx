/* Add a Walkthru walk to a Project (KAL-594, Nightly flag 'suite').
   Survey and Walkthru share one account and one database, so Survey reads
   the walk itself. Each Walkthru node with a Category becomes a Survey Marker
   dot where it was dropped. The Template and the Categories come filled in by
   the Template rule (suite/templateRule.js, KAL-1005), over every Module of
   the Template. Categories linked through the library never ask. Each other
   one gets a row (KAL-596): the user can change the match, add the Category
   to a Module, or let its devices wait for one. A link they keep is saved, so
   the next walk matches it on its own. Nothing is dropped, and Add always works.
   Rules: suite/templateRule.js, suite/categoryLinks.js; work:
   suite/walkthruHandoffRun.js.
   The same dialog takes a job file (.kvjob, KAL-617) when opened with
   source "job": the user picks the file instead of a walk, and the rest is
   the same. A walk or job already on its way in (Send, New / Import) opens it
   with `arrival`, when some of its devices found no Category. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { jobLeftOut } from '../suite/jobPackage.js';
import DialogCard from '../components/DialogCard.jsx';
import ValueSelect from '../components/ValueSelect.jsx';
import Spinner from '../components/Spinner';
import { Z_INDEX } from '../theme';
import { summarizeWalkPreview } from '../suite/walkthruHandoff.js';
import { deviceCounts, matchTypes, templateCategories, typeLabel } from '../suite/templateRule.js';
import { sharedChecklist } from '../suite/typicalChecklists.js';
import { formatDuration } from '../suite/projectWalks.js';
import {
  FIRST_MODULE_NAME, canAddToModule, categoryForPicks, keepPicks, linkedRows, linkRows, linksToSave,
  startingPicks, templatesNeedLinking,
} from '../suite/categoryLinks.js';
import '../components/PdfToolsDialog.css';
import '../components/ExportPdfDialog.css';
import './WalkthruHandoffDialog.css';
import { failureWords } from '../utils/failureWords.js';
import { addingWords, drawingCount } from './addingWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function modulesOf(template) {
  return template?.modules || template?.spaces || template?.config?.modules || [];
}

const SKIP = '__skip';

// Every Module of the Template counts, so the link helpers read it as one.
const ALL = '__all';
const asOneModule = (entries) => ({ modules: [{ id: ALL, categories: entries.map((entry) => entry.category) }] });

/** What one hand-off is called in its source's words: a Walkthru walk, else a job (#1938). */
export function handoffRunWord(result) {
  return result?.source && result.source !== 'Walkthru' ? 'job' : 'walk';
}

export function handoffSummary(result) {
  if (!result) return '';
  const parts = [];
  const updated = Math.max(0, (result.updated || 0) - (result.unchanged || 0));
  const did = [
    result.added ? `${plural(result.added, 'marker')} added` : '',
    updated ? `${plural(updated, 'marker')} updated` : '',
    result.marks ? `${plural(result.marks, 'annotation')} added` : '',
    result.scales ? `${plural(result.scales, 'page scale')} added` : '',
    result.changed ? `${plural(result.changed, 'drawing')} updated` : '',
  ].filter(Boolean);
  parts.push(did.length ? did.join(', ') : result.drawings === 0 ? 'Nothing new: all of it was already here' : 'No markers added');
  if (result.answersLeft) parts.push(`${plural(result.answersLeft, 'checklist answer')} had no matching item in the template`);
  const other = result.otherCategory?.length || 0;
  if (other) parts.push(`${plural(other, 'device')} ${other === 1 ? 'keeps' : 'keep'} the Category ${other === 1 ? 'it has' : 'they have'} here`);
  const missing = (result.notInModule || []).reduce((sum, m) => sum + m.count, 0);
  if (missing) parts.push(`${missing === 1 ? '1 device waits' : `${missing} devices wait`} for a Category`);
  if (result.unplaced) parts.push(`${plural(result.unplaced, 'marker')} with no spot yet`);
  if (result.defaultNodes) {
    parts.push(!result.source || result.source === 'Walkthru'
      ? `${plural(result.defaultNodes, 'node')} with no Category stayed in Walkthru`
      : `${plural(result.defaultNodes, 'item')} with no Category stayed in ${result.source}`);
  }
  const links = result.links?.saved?.length || 0;
  if (links) {
    parts.push(`${plural(links, 'Category link')} saved for the next ${handoffRunWord(result)}`);
  }
  return `${parts.join('. ')}.`;
}

export default function WalkthruHandoffDialog({
  project, templates = [], supabase, initialWalkId = null,
  listWalks, readWalk, onSend, onAddCategory = null, onClose,
  source = 'walkthru', openJob = null,
  // readArrival(walk, project) -> { walk, here, templates, plan }: what the
  // Template rule says. `arrival` is that answer for a walk or job already
  // picked; onSent(result) then closes the dialog instead of its Done page.
  readArrival = null, arrival = null, onSent = null, onMakeTemplate = null,
  // #2309: false on a plan that can't save templates (Free). A walk's link
  // that needs the template saved is then used for this walk only, and the
  // dialog says so before Add walk instead of failing after it.
  canSaveTemplates = true,
  // checkRoom(walk, here, { before }) -> why the plan can't hold it, or null.
  // Asked as soon as the walk or job is read, so nobody matches Categories for
  // a job that can't come in.
  checkRoom = null, onSeePlans = null,
}) {
  const fromJob = source === 'job';
  const [walks, setWalks] = useState(fromJob || arrival ? [] : null);
  const [jobName, setJobName] = useState('');
  const fileInput = useRef(null);
  const [walkId, setWalkId] = useState(arrival ? 'arrival' : initialWalkId);
  const [planned, setPlanned] = useState(arrival); // { walk, here, templates, plan }
  const walk = planned?.walk || null;
  const [templateId, setTemplateId] = useState(arrival?.plan.template?.id ?? null);
  // A Template just taken from the Project, or made here, may not be in the list yet.
  const [made, setMade] = useState(null);
  const allTemplates = useMemo(() => {
    const all = new Map();
    for (const item of [...templates, ...(planned?.templates || []), ...(made ? [made] : [])]) if (item && !all.has(item.id)) all.set(item.id, item);
    return [...all.values()];
  }, [templates, planned, made]);
  const template = allTemplates.find((t) => t.id === templateId) || null;
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const alive = useRef(true);
  const listWalksRef = useRef(listWalks);
  listWalksRef.current = listWalks;
  const readWalkRef = useRef(readWalk);
  readWalkRef.current = readWalk;
  const readArrivalRef = useRef(readArrival);
  readArrivalRef.current = readArrival;
  const projectRef = useRef(project);
  projectRef.current = project;
  const showWalk = async (next) => {
    const answer = await readArrivalRef.current(next, projectRef.current);
    if (!alive.current) return;
    setPlanned(answer);
    setTemplateId(answer.plan.template?.id ?? null);
  };
  const showWalkRef = useRef(showWalk);
  showWalkRef.current = showWalk;
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    if (fromJob || arrival || walks !== null) return;
    listWalksRef.current(supabase)
      .then((list) => { if (alive.current) setWalks(list); })
      .catch((err) => { if (alive.current) { setWalks('failed'); setError(failureWords('Could not load your walks', err)); } });
  }, [supabase, fromJob, arrival, walks]);
  useLoadAgainWhenBack(walks === 'failed', () => { setError(''); setWalks(null); });

  useEffect(() => {
    if (fromJob || arrival) return undefined;
    let current = true;
    setPlanned(null);
    setResult(null);
    if (!walkId) return undefined;
    readWalkRef.current(supabase, walkId)
      .then((w) => (current ? showWalkRef.current(w) : null))
      .catch((err) => { if (alive.current && current) setError(failureWords('Could not open that walk', err)); });
    return () => { current = false; };
  }, [walkId, supabase, fromJob, arrival]);

  const pickJob = async (file) => {
    if (!file || !openJob) return;
    setError('');
    setResult(null);
    setPlanned(null);
    setJobName(file.name || 'Job file');
    try {
      const job = await openJob(file);
      if (!alive.current) return;
      await showWalk(job);
      if (alive.current) setWalkId(`job:${file.name}:${file.size}:${file.lastModified || 0}`);
    } catch (err) {
      if (alive.current) { setJobName(''); setError(failureWords('Could not open that job file', err)); }
    }
  };

  const [noRoom, setNoRoom] = useState(null);
  const checkRoomRef = useRef(checkRoom);
  checkRoomRef.current = checkRoom;
  useEffect(() => {
    setNoRoom(null);
    if (!planned?.walk || !checkRoomRef.current) return undefined;
    let current = true;
    checkRoomRef.current(planned.walk, planned.here, { before: true })
      .then((text) => { if (current) setNoRoom(text || null); })
      .catch(() => {}); // Add asks again
    return () => { current = false; };
  }, [planned]);

  const nodeCount = useMemo(() => deviceCounts(walk), [walk]);
  const usedTypes = useMemo(() => (walk?.nodeTypes || []).filter((t) => nodeCount.has(t.id)), [walk, nodeCount]);
  const entries = useMemo(() => templateCategories(template), [template]);
  const oneModule = useMemo(() => asOneModule(entries), [entries]);
  const modules = useMemo(() => modulesOf(template).filter((m) => m?.id != null), [template]);
  // The Module a new Category goes in.
  const [addModuleId, setAddModuleId] = useState(null);
  const moduleId = modules.some((m) => m.id === addModuleId) ? addModuleId : modules[0]?.id ?? null;
  const rule = useMemo(
    () => matchTypes(usedTypes, template, { kept: planned?.plan.kept, counts: nodeCount }),
    [usedTypes, template, planned, nodeCount],
  );
  const match = useMemo(() => {
    const out = { linked: {}, nameMatches: [], missing: [] };
    for (const type of usedTypes) {
      const target = rule.categoryFor[type.id];
      const row = { nodeTypeId: type.id, name: typeLabel(type) };
      if (!target) out.missing.push(row);
      else if (rule.how[type.id] === 'library') out.linked[type.id] = target.categoryId;
      else out.nameMatches.push({ ...row, categoryId: target.categoryId });
    }
    return out;
  }, [usedTypes, rule]);

  const rows = useMemo(() => linkRows(match, nodeCount), [match, nodeCount]);
  // The rule's matches start filled in; the user can change them. A new walk
  // or Template starts over; a Category added to the Template keeps the
  // choices already made.
  const pickScope = useRef('');
  useEffect(() => {
    const scope = `${walkId}|${templateId}`;
    const fresh = pickScope.current !== scope;
    pickScope.current = scope;
    setPicks((prev) => (fresh ? startingPicks(rows) : keepPicks(prev, rows, oneModule, ALL)));
  }, [rows, walkId, templateId, oneModule]);
  // The rule's own Module for a Category, else the one that has it.
  const placeOf = (typeId, categoryId) => (rule.categoryFor[typeId]?.categoryId === categoryId
    ? rule.categoryFor[typeId]
    : { categoryId, moduleId: entries.find((entry) => entry.category.id === categoryId)?.moduleId });
  const [adding, setAdding] = useState(null); // node type id being added
  const addToModule = async (row) => {
    if (!onAddCategory || adding) return;
    setError('');
    setAdding(row.nodeTypeId);
    try {
      const categoryId = await onAddCategory({ template, moduleId, name: row.name, checklist: sharedChecklist(usedTypes.find((type) => type.id === row.nodeTypeId)?.checklists) });
      if (alive.current && categoryId) setPicks((p) => ({ ...p, [row.nodeTypeId]: categoryId }));
    } catch (err) {
      if (alive.current) setError(failureWords('Could not add the Category', err));
    } finally {
      if (alive.current) setAdding(null);
    }
  };
  const makeTemplate = async () => {
    if (!onMakeTemplate || adding) return;
    setError('');
    setAdding(ALL);
    try {
      const next = await onMakeTemplate(walk);
      if (alive.current && next) { setMade(next); setTemplateId(next.id); }
    } catch {
      if (alive.current) setError('Couldn’t make the Template. Check your connection and try again.');
    } finally {
      if (alive.current) setAdding(null);
    }
  };
  const links = linksToSave(rows, picks, oneModule, ALL).map((link) => ({ ...link, moduleId: placeOf(link.nodeTypeId, link.categoryId).moduleId }));
  // #2309: a kept link whose Category has no library entry needs the
  // template saved, which this plan can't do.
  const planHoldsLinks = !fromJob && !canSaveTemplates
    && links.some((link) => templatesNeedLinking([link], allTemplates, templateId, link.moduleId));
  const categoryFor = Object.fromEntries(Object.entries(categoryForPicks(match, picks, oneModule, ALL))
    .map(([typeId, categoryId]) => [typeId, placeOf(typeId, categoryId)]));

  // Which drawing is going in, so a long job says how far it has got.
  const [step, setStep] = useState(0);
  const [photoAt, setPhotoAt] = useState(null);
  const drawings = drawingCount(walk);
  const send = async () => {
    setError('');
    setStep(0);
    setPhotoAt(null);
    setBusy(true);
    try {
      const out = await onSend({ walk, template, categoryFor, links, here: planned.here, onStep: (at = null) => { if (!alive.current) return; setPhotoAt(at); if (!at) setStep((n) => n + 1); } });
      if (onSent) onSent(out);
      else if (alive.current) setResult(out);
    } catch (err) {
      if (alive.current) setError(failureWords('Could not send the walk', err));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const walkOptions = (Array.isArray(walks) ? walks : []).map((w) => ({ value: w.id, label: w.name || 'Untitled walk', detail: w.address || undefined }));
  const templateOptions = allTemplates.map((t) => ({ value: t.id, label: t.name || 'Untitled template' }));
  const moduleOptions = modules.map((m) => ({ value: m.id, label: m.name || 'Module' }));
  const moduleName = moduleOptions.find((m) => m.value === moduleId)?.label || FIRST_MODULE_NAME;
  const linkOptions = [
    ...entries.map(({ category, moduleId: inModule }) => ({
      value: category.id, label: category.name,
      ...(modules.length > 1 ? { detail: moduleOptions.find((m) => m.value === inModule)?.label } : {}),
    })),
    { value: SKIP, label: 'Wait for a Category' },
  ];
  // A door type says which Plot Category it is under; its own name rarely tells.
  const plotName = (row) => { const type = usedTypes.find(({ id }) => id === row.nodeTypeId); return type?.doorType ? type.name : ''; };
  // Two walk Categories Plot put in one: their names in the walk tell them apart.
  const walkName = (row) => (rows.filter(({ name }) => name === row.name).length > 1 && usedTypes.find(({ id }) => id === row.nodeTypeId)?.aliases?.join(', ')) || '';
  const notIn = rows.filter((r) => categoryFor[r.nodeTypeId] == null);
  const waitingCount = notIn.reduce((sum, r) => sum + r.count, 0);
  const canAdd = (row) => canAddToModule(row.name, template, moduleId);
  // A walk sent from Walkthru travels as a job file, but the person sent a walk.
  const jobWords = fromJob && !(arrival && walk?.source === 'Walkthru');
  const thing = jobWords ? 'job' : 'walk';
  const ready = Boolean(walk && !busy && !adding && !noRoom);

  return (
    <DialogCard
      title={jobWords ? 'Add from a job file' : 'Add from Walkthru'}
      message={fromJob
        ? `Into ${project?.name || 'Survey'}. Each device with a Category becomes a Survey Marker on its Tag.`
        : `Into ${project?.name || 'Survey'}. Each node with a Category becomes a Survey Marker where it was dropped.`}
      onClose={busy ? undefined : onClose}
      width={480}
      zIndex={Z_INDEX.modalOverlay}
      atRoot
      cardProps={{ 'data-walkthru-handoff': '' }}
      footer={result ? (
        <button type="button" data-autofocus="" className="hub-btn hub-btn--primary dialog-touch-pad" onClick={onClose}>Done</button>
      ) : (
        <>
          {busy && <span className="pdft-busy" role="status"><Spinner size={14} color="currentColor" /> {addingWords({ step, drawings, job: jobWords, ...photoAt })}</span>}
          <button type="button" className="hub-btn dialog-touch-pad" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" data-walkthru-handoff-send="" data-autofocus={arrival ? '' : undefined} className="hub-btn hub-btn--primary dialog-touch-pad" onClick={send} disabled={!ready}>
            <span>{jobWords ? 'Add job' : 'Add walk'}</span>
          </button>
        </>
      )}
    >
      <div className="xpdf-body">
        {result ? (
          <div className="xpdf-section" data-walkthru-handoff-result="">
            <span className="xpdf-label">Done</span>
            <p style={{ margin: 0 }}>{handoffSummary(result)}</p>
            {(result.notInModule || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
                Waiting: {result.notInModule.map((m) => `${m.name || 'Unnamed'} (${m.count})`).join(', ')}.
                Add these Categories to a Template you use here and the devices connect by themselves.
              </p>
            )}
            {(result.gone || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }} data-walkthru-gone="">
                No longer in the {handoffRunWord(result)}: {result.gone.join(', ')}. {result.gone.length === 1 ? 'It stays' : 'They stay'} in Survey.
              </p>
            )}
            {(result.fromArchive || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }} data-job-from-archive="">
                Back from Archive: {result.fromArchive.join(', ')}.
              </p>
            )}
            {(result.goneDrawings || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }} data-job-drawings-gone="">
                Drawings no longer in the {handoffRunWord(result)}: {result.goneDrawings.join(', ')}. {result.goneDrawings.length === 1 ? 'It stays' : 'They stay'} in Survey.
              </p>
            )}
            {(result.deletedHere || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }} data-deleted-here="">
                Deleted in Survey, so left out: {result.deletedHere.join(', ')}. History can bring {result.deletedHere.length === 1 ? 'it' : 'them'} back.
              </p>
            )}
            {result.templateNotLinked && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
                Other people here can’t open these devices until {template?.sharedFrom?.ownerName || `the owner of the ${template?.name} template`} opens this drawing.
              </p>
            )}
            {(result.skippedFloors || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>
                Left out: {result.skippedFloors.map((f) => `${f.name} (${f.reason})`).join(', ')}.
              </p>
            )}
            {fromJob && walk?.extras && jobLeftOut(walk.extras) && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }} data-job-left-out="">
                Not brought in yet: {jobLeftOut(walk.extras)}.
              </p>
            )}
            {(result.links?.notSaved || []).length > 0 && (
              <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }} data-walkthru-links-not-saved="">
                Used for this {handoffRunWord(result)} only, not saved: {result.links.notSaved.map(({ link, reason }) => `${link.nodeTypeName} to ${link.categoryName} (${reason})`).join(', ')}.
              </p>
            )}
          </div>
        ) : (
          <>
            {arrival ? (
              <div className="xpdf-section" data-walkthru-arrival="">
                <span className="xpdf-label">{jobWords ? 'Job' : 'Walk'}</span>
                <span>{walk.walk?.name || 'Untitled'}: {waitingCount ? `${waitingCount} of ${plural([...nodeCount.values()].reduce((sum, n) => sum + n, 0), 'device')} ${waitingCount === 1 ? 'has' : 'have'} no Category in Survey yet.` : 'every device has a Category.'}</span>
              </div>
            ) : fromJob ? (
              <div className="xpdf-section" data-job-file="">
                <span className="xpdf-label">Job file</span>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".kvjob,.zip,application/zip"
                  hidden
                  data-job-file-input=""
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; pickJob(f); }}
                />
                <div className="wt-job">
                  {walk ? (
                    <span className="wt-job__name">
                      <b>{walk.walk?.name || jobName}</b>
                      <span>
                        {walk.source ? `From ${walk.source} · ` : ''}
                        {plural(walk.floors.length, 'drawing')} · {plural(walk.floors.reduce((n, f) => n + f.nodes.filter((x) => x.node_type_id).length, 0), 'device')}
                      </span>
                    </span>
                  ) : jobName && !error
                    ? <span role="status"><Spinner size={14} color="currentColor" /> Reading {jobName}…</span>
                    : <span className="wt-job__name"><span>A .kvjob file from Plot, Walkthru or Survey.</span></span>}
                  <button type="button" className="hub-btn dialog-touch-pad" data-job-file-pick="" onClick={() => fileInput.current?.click()} disabled={busy}>
                    {walk ? 'Pick another' : 'Pick a file'}
                  </button>
                </div>
              </div>
            ) : (
            <div className="xpdf-section">
              <span className="xpdf-label">Walk</span>
              {walks === null
                ? <span role="status"><Spinner size={14} color="currentColor" /> Finding your walks…</span>
                : walks === 'failed'
                  ? <button type="button" className="hub-btn dialog-touch-pad" onClick={() => { setError(''); setWalks(null); }}>Try again</button>
                : walkOptions.length === 0
                  ? <span>No Walkthru walks on this account yet.</span>
                  : <ValueSelect label="Walk" value={walkId} options={walkOptions} placeholder="Pick a walk" onChange={setWalkId} disabled={busy} />}
            </div>
            )}
            {!arrival && walkId && !walk && !error && !fromJob && <span role="status"><Spinner size={14} color="currentColor" /> Reading the walk…</span>}
            {walk && noRoom && (
              <div className="wt-none" role="status" data-walkthru-no-room="">
                <span>{noRoom}</span>
                {onSeePlans && <button type="button" className="hub-btn wt-link__add dialog-touch-pad" onClick={onSeePlans}>See plans</button>}
              </div>
            )}
            {walk && !noRoom && (
              <div className="xpdf-section">
                <span className="xpdf-label">Template</span>
                {templateOptions.length > 0 && <ValueSelect label="Template" value={templateId} placeholder="No Template" options={templateOptions} onChange={setTemplateId} disabled={busy || Boolean(adding)} />}
                {usedTypes.length > 0 && (!template || (notIn.length > 0 && canSaveTemplates && onMakeTemplate)) && (
                  <div className="wt-none" {...(template ? {} : { 'data-walkthru-no-template': '' })}>
                    <span>{template
                      ? `This Template has no Category for ${waitingCount === 1 ? '1 device' : `${waitingCount} devices`}. Add them below, or make a Template with every Category in this ${thing}.`
                      : `${templateOptions.length ? 'No Template has these Categories.' : 'You have no Template yet.'} ${canSaveTemplates && onMakeTemplate
                        ? 'Make one now, or add the devices and assign a Template later.'
                        : 'The devices come in and wait until this Project gets one. Making Templates needs the Pro plan.'}`}</span>
                    {canSaveTemplates && onMakeTemplate && (
                      <button type="button" className="hub-btn wt-link__add dialog-touch-pad" data-walkthru-make-template="" onClick={makeTemplate} disabled={busy || Boolean(adding)}>
                        {adding === ALL ? <Spinner size={12} color="currentColor" /> : null}
                        <span>Make a Template from this {thing}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {!fromJob && !arrival && walk && (() => {
              const preview = summarizeWalkPreview(walk);
              const audioDuration = formatDuration(preview.audioDurationMs);
              const pageLabel = preview.drawings > 1 && preview.pages > 0
                ? `${plural(preview.drawings, 'drawing')} · ${plural(preview.pages, 'page')}`
                : preview.pages > 0
                  ? plural(preview.pages, 'page')
                  : plural(preview.drawings, 'drawing');
              return (
                <div className="xpdf-section" data-walkthru-handoff-preview="">
                  <span className="xpdf-label">In this walk</span>
                  <div className="wt-preview">
                    <div className="wt-preview__stats">
                      <span className="wt-preview__stat" data-preview-pages="">
                        <strong>{pageLabel}</strong>
                      </span>
                      <span className="wt-preview__stat" data-preview-nodes="">
                        <strong>{plural(preview.nodes, 'node')}</strong>
                        {preview.plainNodes > 0 ? <span className="wt-preview__stat-label">({plural(preview.plainNodes, 'Default node')})</span> : null}
                      </span>
                      <span className="wt-preview__stat" data-preview-notes="">
                        <strong>{plural(preview.notes, 'note')}</strong>
                      </span>
                      <span className="wt-preview__stat" data-preview-audio="">
                        <strong>{plural(preview.audioCount, 'audio clip')}</strong>
                        {audioDuration ? <span className="wt-preview__stat-label">({audioDuration})</span> : null}
                      </span>
                      <span className="wt-preview__stat" data-preview-photos="">
                        <strong>{plural(preview.photos, 'site photo')}</strong>
                        {preview.videos > 0 ? <span className="wt-preview__stat-label">· {plural(preview.videos, 'video')}</span> : null}
                      </span>
                    </div>
                    {preview.places.length > 0 && (
                      <div className="wt-preview__places" data-preview-places="">
                        <span className="wt-preview__places-label">Places</span>
                        {preview.places.slice(0, 6).map((place) => (
                          <span key={place} className="wt-preview__place-chip">{place}</span>
                        ))}
                        {preview.places.length > 6 ? (
                          <span className="wt-preview__stat-label">+{preview.places.length - 6} more</span>
                        ) : null}
                      </div>
                    )}
                    {preview.skippedNames.length > 0 && (
                      <div className="wt-preview__stat-label" data-preview-left-out="">
                        No PDF drawing: {preview.skippedNames.join(', ')}. {preview.skippedNames.length === 1 ? 'Its' : 'Their'} nodes will not get a marker.
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
            {walk && !noRoom && (template || usedTypes.length === 0) && (
              <div className="xpdf-section" data-walkthru-handoff-match="">
                <span className="xpdf-label">Categories</span>
                {usedTypes.length === 0 && <span>{fromJob ? 'This job file has no devices with a Category.' : 'This walk has no nodes with a Category.'}</span>}
                {linkedRows(match, usedTypes, nodeCount, oneModule, ALL).map((item) => {
                  const statusLabel = item.categoryName ? `linked in the library as ${item.categoryName}` : 'linked in the library';
                  return (
                    <div key={item.nodeTypeId} className="wt-link__linked">
                      {item.name} ({item.count}): {statusLabel}
                    </div>
                  );
                })}
                {rows.length > 0 && (
                  <div className="wt-link" role="table" aria-label={fromJob ? `Link ${walk?.source || 'job file'} Categories to Survey` : 'Link Walkthru Categories to Survey'} data-walkthru-link-table="">
                    <div className="wt-link__row wt-link__row--head" role="row">
                      <span role="columnheader">{fromJob ? `In ${walk?.source || 'the job file'}` : 'In Walkthru'}</span>
                      <span role="columnheader">In Survey</span>
                    </div>
                    {rows.map((row) => (
                      <div key={row.nodeTypeId} className="wt-link__row" role="row" data-walkthru-link-row={row.nodeTypeId}>
                        <span className="wt-link__from" role="cell">
                          <b>{row.name}</b>
                          <span>{plural(row.count, fromJob ? 'device' : 'node')}{walkName(row) ? ` · ${walkName(row)}` : ''}{rule.how[row.nodeTypeId] === 'kept' ? ' · as before' : plotName(row) ? ` · ${plotName(row)}` : row.suggested != null ? ' · same name' : ''}</span>
                        </span>
                        <span role="cell">
                          <ValueSelect
                            label={`Survey Category for ${row.name}`}
                            value={picks[row.nodeTypeId] ?? SKIP}
                            options={linkOptions}
                            onChange={(value) => setPicks((p) => ({ ...p, [row.nodeTypeId]: value === SKIP ? null : value }))}
                            disabled={busy || Boolean(adding)}
                          />
                          {onAddCategory && canSaveTemplates && picks[row.nodeTypeId] == null && canAdd(row) && (
                            <button
                              type="button"
                              className="hub-btn wt-link__add"
                              data-walkthru-add-category={row.nodeTypeId}
                              onClick={() => addToModule(row)}
                              disabled={busy || Boolean(adding)}
                            >
                              {adding === row.nodeTypeId ? <Spinner size={12} color="currentColor" /> : null}
                              <span>Add {row.name} to {moduleName}</span>
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                    {onAddCategory && canSaveTemplates && modules.length > 1 && notIn.some(canAdd) && (
                      <div className="wt-link__row" role="row">
                        <span role="cell">New Categories go in</span>
                        <span role="cell"><ValueSelect label="Module for new Categories" value={moduleId} options={moduleOptions} onChange={setAddModuleId} disabled={busy || Boolean(adding)} /></span>
                      </div>
                    )}
                    <p className="wt-link__note" data-walkthru-link-note="">{fromJob
                      ? `Links you keep are remembered for this Project, so the next ${jobWords ? 'job file' : 'walk'} uses them without asking.`
                      : planHoldsLinks
                        ? 'This plan uses the links you keep for this walk only. Saving them for the next walk needs the Pro plan.'
                        : 'A link you keep is saved to the library, so the next walk uses it without asking.'}</p>
                  </div>
                )}
                {notIn.length > 0 && (
                  <div style={{ marginTop: 6, color: 'var(--text-2)' }} data-walkthru-not-in-module="">
                    {waitingCount === 1 ? '1 device waits' : `${waitingCount} devices wait`} for a Category: {notIn.map((m) => m.name || 'Unnamed').join(', ')}. You can add {notIn.length === 1 ? 'it' : 'them'} later.
                  </div>
                )}
              </div>
            )}
          </>
        )}
        {!result && <div className={`wt-error${error ? ' wt-error--on' : ''}`} role="alert">{error}</div>}
      </div>
    </DialogCard>
  );
}
