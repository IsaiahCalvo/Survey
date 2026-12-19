import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { releaseChannel } from '../featureFlags.js';
import { plotJobUrl } from '../suite/suiteApps.js';
import { listPlotImports, plotImportLabel } from '../suite/plotImports.js';
import { PlotImportActions } from '../home/SuiteImportModal.jsx';

export default function ProjectPlotDrawings({ project, onImport, grouped = false, walkthru = null }) {
  const { id: projectId, name: projectName } = project;
  const [result, setResult] = useState(null);
  const [status, setStatus] = useState(null);
  const pending = useRef(null);
  useEffect(() => {
    if (!projectId || !supabase) return undefined;
    let active = true;
    listPlotImports(supabase, [{ id: projectId, name: projectName }], projectId).then((listing) => {
      if (active) setResult({ projectId, ...listing });
    });
    return () => { active = false; };
  }, [projectId, projectName]);

  const plot = result?.projectId === projectId && (result.error || result.rows.length > 0) ? result : null;
  if (!plot && !(grouped && walkthru)) return null;
  const current = status?.projectId === projectId ? status : null;

  async function importDrawing(row) {
    if (pending.current) return;
    pending.current = row.id;
    setStatus({ projectId, rowId: row.id, busy: true });
    try {
      await onImport(row);
      setStatus(null);
    } catch (error) {
      setStatus({ projectId, rowId: row.id, error: error.message || 'The Plot file could not be imported.' });
    } finally {
      pending.current = null;
    }
  }

  const drawings = plot && <>
    {plot.error && <p role="status">Some Plot jobs or transfers could not be loaded.</p>}
    <ul className="suite-import-list">
      {plot.rows.map((drawing) => (
        <li key={drawing.id}>
          <span>{drawing.name || 'Untitled'}</span>
          <PlotImportActions
            row={drawing}
            busy={Boolean(current?.busy)}
            importing={Boolean(current?.busy && current.rowId === drawing.id)}
            onImport={onImport ? importDrawing : null}
          />
          {current?.rowId === drawing.id && current.error && <p className="suite-import-error" role="alert">{current.error}</p>}
        </li>
      ))}
    </ul>
    {plot.rows.some((row) => plotImportLabel(row) === 'Import source PDFs') && (
      <p className="suite-import-note">Source PDFs are the original plans. Export from Plot for drawings with Plot’s changes.</p>
    )}
    <a href={plotJobUrl(releaseChannel(), { projectId })} target="_blank" rel="noreferrer">Open Plot</a>
  </>;

  if (grouped) {
    return (
      <section className="suite-project-account" aria-label="From your Kal Voe account">
        <h2>From your Kal Voe account</h2>
        {walkthru && <section>
          <h3>Walkthru</h3>
          {walkthru}
        </section>}
        {plot && <section>
          <h3>Plot</h3>
          {drawings}
        </section>}
      </section>
    );
  }

  return (
    <section className="projects-mobile-handoff-actions suite-plot-drawings" aria-label="Plot drawings">
      <details>
        <summary>Plot drawings ({plot.rows.length})</summary>
        {drawings}
      </details>
    </section>
  );
}
