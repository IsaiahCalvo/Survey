/* Taken off a shared project while its page is open (#2458): the project
   used to stay on screen, team, files and all, until the page was reloaded.

   While the Projects page is in front, this asks once a minute (and when the
   tab comes back into view) which shared projects the person is still on. The
   question is one small read, asked only by someone who has a shared project.
   A project that is gone is asked about twice before it counts, and an
   answer that failed changes nothing. */
import { inIdChunks } from '../utils/inIdChunks.js';
import { useEffect, useRef } from 'react';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';

export const SHARED_PROJECT_CHECK_MS = 60_000;
const QUIET_MS = 15_000;

/** The projects in the list that belong to someone else. */
export function sharedProjects(projects, userId) {
  if (!userId) return [];
  return (projects || []).filter((p) => p?.id && p.user_id && p.user_id !== userId);
}

/** Reads the ids of the projects this person is on; null when unknown. */
export async function readMyProjectIds(client, userId, ids) {
  try {
    const { data: { session } } = await client.auth.getSession();
    if (session?.user?.id !== userId) return null;
    const { data, error } = await inIdChunks(ids, (chunk) => client
      .from('project_collaborators')
      .select('project_id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .in('project_id', chunk));
    return error || !Array.isArray(data) ? null : new Set(data.map((row) => row.project_id));
  } catch {
    return null;
  }
}

/** The shared projects this person was taken off, sure only after two answers. */
export async function findEndedProjects(shared, read) {
  let ended = shared;
  for (let ask = 0; ask < 2 && ended.length; ask += 1) {
    const mine = await read(ended.map((p) => p.id));
    if (!mine) return [];
    ended = ended.filter((p) => !mine.has(p.id));
  }
  return ended;
}

export function endedProjectMessage(ended) {
  return ended.length === 1
    ? `You no longer have access to ${ended[0].name || 'that project'}.`
    : `You no longer have access to ${ended.length} projects.`;
}

// Home stays mounted, inert, under an open document (AppShell).
const projectsOnScreen = () => {
  const page = document.querySelector('.survey-hub.hub-tab-projects');
  return document.visibilityState === 'visible' && Boolean(page) && !page.closest('[inert]');
};

export function useSharedProjectWatch({ enabled, projects, userId, onEnded, client = defaultClient }) {
  const latest = useRef(null);
  latest.current = { projects, onEnded };
  const watching = Boolean(enabled && isSupabaseAvailable() && sharedProjects(projects, userId).length);
  useEffect(() => {
    if (!watching) return undefined;
    let stopped = false;
    let running = false;
    let last = Date.now();
    const check = async () => {
      if (running || !projectsOnScreen()) return;
      running = true;
      last = Date.now();
      const ended = await findEndedProjects(
        sharedProjects(latest.current.projects, userId),
        (ids) => readMyProjectIds(client, userId, ids),
      );
      running = false;
      if (!stopped && ended.length) latest.current.onEnded?.(ended);
    };
    const onVisible = () => { if (Date.now() - last >= QUIET_MS) void check(); };
    const timer = setInterval(check, SHARED_PROJECT_CHECK_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [watching, userId, client]);
}
