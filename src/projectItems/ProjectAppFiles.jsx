/* The other two apps' files on a project's Files tab (KAL-1001): "Walkthru
   walks" and "Plot drawings", each time, also when there are none. Walkthru
   and Plot draw the same rows for the apps that are not theirs, so a size
   changed here changes there too. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { releaseChannel } from '../featureFlags.js';
import { plotJobUrl } from '../suite/suiteApps.js';
import { projectWalkUrl } from '../suite/projectWalks.js';
import { listPlotImports, plotImportLabel } from '../suite/plotImports.js';
import { Icon } from '../home/HubShell';
import { Skeleton, SkeletonBlock } from '../components/Skeleton.jsx';
import { useTooltip } from '../components/Tooltip';
import { activateOrExplain } from '../utils/disabledReasonToast.js';
import { failureWords } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import { searchKey } from '../utils/searchText.js';
import { WalkDetails } from './ProjectWalkthruPanel.jsx';
import BusyLabel from '../components/BusyLabel';

const VIEWER_CANNOT_IMPORT = 'Viewers can look but not change this project';

function plotImportBlock(row) {
  if (plotImportLabel(row)) return null;
  return row.hasFile ? 'This job has no source PDFs to import' : 'This job’s file is not online. Open it in Plot to export it.';
}

function AppFileRow({ app, row, openUrl, blocked, hint, busy, importing, error, onImport, details = null }) {
  const tip = useTooltip();
  const [open, setOpen] = useState(false);
  const name = row.name || 'Untitled';
  return (
    <li data-app-file={row.id}>
      <div className="project-app-files__row">
        <span className="project-app-files__thumb" aria-hidden="true"><Icon name={app === 'Plot' ? 'plotApp' : 'walkthruApp'} size={16} /></span>
        {details ? (
          <button type="button" className="project-app-files__name" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span>{name}</span><Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} />
          </button>
        ) : <span className="project-app-files__name"><span>{name}</span></span>}
        <span className="project-app-files__actions">
          <a className="btn" href={openUrl} target="_blank" rel="noreferrer">Open in {app}</a>
          <button
            type="button"
            className="btn project-app-files__import"
            disabled={busy && !blocked}
            aria-disabled={blocked ? true : undefined}
            aria-busy={importing || undefined}
            {...((blocked || hint) ? tip(blocked || hint, 'below') : {})}
            onClick={() => activateOrExplain(blocked, () => onImport(row))}
          ><BusyLabel busy={importing} doing="Importing…">Import</BusyLabel></button>
        </span>
      </div>
      {error ? <p className="project-app-files__error" role="alert">{error}</p> : null}
      {open ? details : null}
    </li>
  );
}

function AppFilesSection({ title, nothing, noMatch, failed, loading, error, rows, query, onRetry, children }) {
  const words = searchKey(query || '').trim();
  const shown = words ? rows.filter((row) => searchKey(row.name || 'Untitled').includes(words)) : rows;
  const waiting = loading && !rows.length;
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  };
  useLoadAgainWhenBack(Boolean(error), retry);
  return (
    <section className="project-app-files" aria-label={title}>
      <h3 className="hub-section-label">{title}{waiting || (error && !rows.length) ? null : <span className="hub-section-count">{shown.length}</span>}</h3>
      {waiting ? (
        <Skeleton label={`Loading ${title}…`}>
          <div className="project-app-files__row" aria-hidden="true">
            <span className="project-app-files__thumb"><SkeletonBlock w={16} h={20} paper /></span>
            <SkeletonBlock w="38%" h={11} />
          </div>
        </Skeleton>
      ) : null}
      {error ? (
        <div className="project-app-files__note" role="alert">
          <span>{failureWords(failed, navigator.onLine === false ? 'Failed to fetch' : error)}</span>
          <button type="button" className="btn" onClick={retry} disabled={retrying}>Try again</button>
        </div>
      ) : null}
      {!waiting && !error && !shown.length ? <p className="project-app-files__note">{words && rows.length ? noMatch : nothing}</p> : null}
      {shown.length ? <ul>{shown.map(children)}</ul> : null}
    </section>
  );
}

/** Plot's jobs and transfers in one project. */
function usePlotDrawings({ id, name }) {
  const [result, setResult] = useState(null); // { projectId, rows, error }
  const current = useRef(id);
  current.current = id;
  const load = useCallback(async () => {
    const listing = await listPlotImports(supabase, [{ id, name }], id).catch(() => ({ rows: [], error: true }));
    if (current.current === id) setResult({ projectId: id, ...listing });
  }, [id, name]);
  useEffect(() => { void load(); }, [load]);
  const mine = result?.projectId === id ? result : null;
  return { rows: mine?.rows || [], error: mine?.error || false, loading: !mine, reload: load };
}

export default function ProjectAppFiles({ project, walks, documents = [], query = '', canEdit = false, onImportWalk, onImportPlot, phone = false }) {
  const plot = usePlotDrawings(project);
  const [status, setStatus] = useState(null); // { projectId, rowId, busy | error }
  const pending = useRef(false);
  const current = status?.projectId === project.id ? status : null;

  const run = async (row, action, failed) => {
    if (pending.current) return;
    pending.current = true;
    setStatus({ projectId: project.id, rowId: row.id, busy: true });
    try {
      await action(row, project);
      setStatus(null);
    } catch (error) {
      setStatus({ projectId: project.id, rowId: row.id, error: failureWords(failed, error) });
    } finally {
      pending.current = false;
    }
  };
  const rowState = (row) => ({
    busy: Boolean(status?.busy),
    importing: Boolean(current?.busy && current.rowId === row.id),
    error: current?.rowId === row.id ? current.error : null,
  });

  return (
    <>
      <AppFilesSection
        title="Walkthru walks"
        nothing="No Walkthru walks in this project yet."
        noMatch="No Walkthru walks match your search."
        failed="Could not load the Walkthru walks"
        rows={walks.walks} loading={walks.loading} error={walks.error} query={query} onRetry={walks.reload}
      >
        {(walk) => (
          <AppFileRow
            key={walk.id}
            app="Walkthru"
            row={walk}
            openUrl={projectWalkUrl(releaseChannel(), project.id, walk.id)}
            blocked={canEdit && onImportWalk ? null : VIEWER_CANNOT_IMPORT}
            onImport={(row) => run(row, onImportWalk, 'Could not import this walk')}
            details={<WalkDetails walk={walk} projectId={project.id} documents={documents} phone={phone} />}
            {...rowState(walk)}
          />
        )}
      </AppFilesSection>
      <AppFilesSection
        title="Plot drawings"
        nothing="No Plot drawings in this project yet."
        noMatch="No Plot drawings match your search."
        failed={plot.rows.length ? 'Could not load every Plot drawing' : 'Could not load the Plot drawings'}
        rows={plot.rows} loading={plot.loading} error={plot.error} query={query} onRetry={plot.reload}
      >
        {(drawing) => (
          <AppFileRow
            key={drawing.id}
            app="Plot"
            row={drawing}
            openUrl={plotJobUrl(releaseChannel(), { projectId: project.id, jobId: drawing.jobId })}
            blocked={canEdit && onImportPlot ? plotImportBlock(drawing) : VIEWER_CANNOT_IMPORT}
            hint={plotImportLabel(drawing) === 'Import source PDFs' ? 'Imports the original plans. For Plot’s own drawings, export from Plot.' : null}
            onImport={(row) => run(row, onImportPlot, 'Could not import this Plot drawing')}
            {...rowState(drawing)}
          />
        )}
      </AppFilesSection>
    </>
  );
}
