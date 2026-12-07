import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { releaseChannel } from '../featureFlags.js';
import { plotJobUrl } from '../suite/suiteApps.js';
import { listPlotImports } from '../suite/plotImports.js';
import { PlotImportActions } from '../home/SuiteImportModal.jsx';

export default function ProjectPlotDrawings({ project, onImport }) {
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

  if (result?.projectId !== projectId || (!result.error && !result.rows.length)) return null;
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

  return (
    <section className="projects-mobile-handoff-actions suite-plot-drawings" aria-label="Plot drawings">
      <details>
        <summary>Plot drawings ({result.rows.length})</summary>
        {result.error && <p role="status">Some Plot jobs or transfers could not be loaded.</p>}
        <ul className="suite-import-list">
          {result.rows.map((drawing) => (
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
        {result.rows.some((row) => row.hasFile && !row.transferId && /\.plt$/i.test(row.fileName || '')) && (
          <p className="suite-import-note">Source PDFs are the original plans. Export from Plot for drawings with Plot’s changes.</p>
        )}
        <a href={plotJobUrl(releaseChannel(), { projectId })} target="_blank" rel="noreferrer">Open Plot</a>
      </details>
    </section>
  );
}
