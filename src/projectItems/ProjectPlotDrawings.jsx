import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { plotAppUrl } from '../suite/suiteApps.js';

export default function ProjectPlotDrawings({ projectId }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!projectId || !supabase) return undefined;
    let active = true;
    supabase.rpc('suite_list_project_assets', { p_project_id: projectId }).then(({ data, error }) => {
      if (active && !error) setResult({ projectId, jobs: data?.plot_jobs || [] });
    });
    return () => { active = false; };
  }, [projectId]);
  if (result?.projectId !== projectId || !result?.jobs.length) return null;
  return (
    <section className="projects-mobile-handoff-actions" aria-label="Plot drawings">
      <details>
        <summary>Plot drawings ({result.jobs.length})</summary>
        <ul>
          {result.jobs.map((drawing) => <li key={drawing.id}>{drawing.name}</li>)}
        </ul>
        <a href={plotAppUrl} target="_blank" rel="noreferrer">Open Plot</a>
      </details>
    </section>
  );
}
