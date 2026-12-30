/* Project Activity (Nightly flag project-activity), copied from Drawboard
   Projects' Activity page: what happened to the project, newest first, in
   15-minute groups, with Load more. Rules: projectActivity.js. A document
   still in the project opens from its line. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar, EmptyState } from '../home/HubShell';
import { ListRowsSkeleton } from '../components/Skeleton.jsx';
import { presenceInitials } from '../components/presenceIdentity.js';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { ACTIVITY_PAGE, bucketLabel, describeProjectEvent, eventDocumentId, groupActivity, namesInEvents } from './projectActivity.js';
import { timeAgo } from './projectItems.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import './projectItems.css';
import BusyLabel from '../components/BusyLabel';

const COLUMNS = 'id, actor_id, action, subject_id, subject_name, from_value, to_value, created_at';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useProjectActivity({ projectId, client = defaultClient } = {}) {
  const live = Boolean(projectId && UUID_RE.test(String(projectId)) && client && isSupabaseAvailable());
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(live);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);
  const request = useRef(null);

  const load = useCallback(async (before = null) => {
    if (!live || (before && request.current)) return;
    const ticket = Symbol();
    request.current = ticket;
    setLoading(true);
    setError(null);
    try {
      let query = client.from('project_events').select(COLUMNS).eq('project_id', projectId)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(ACTIVITY_PAGE + 1);
      // A single bulk edit can create more than one page at the same time.
      // Continue after both sort keys so those events still appear.
      if (before) query = query.or(`created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`);
      const { data, error: err } = await query;
      if (request.current !== ticket) return;
      if (err) throw err;
      const rows = data || [];
      setMore(rows.length > ACTIVITY_PAGE);
      setEvents((cur) => {
        const page = rows.slice(0, ACTIVITY_PAGE);
        if (!before) return page;
        const seen = new Set(cur.map((e) => e.id));
        return [...cur, ...page.filter((e) => !seen.has(e.id))];
      });
    } catch {
      if (request.current === ticket) setError(before ? 'more' : 'reload');
    } finally {
      if (request.current === ticket) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [client, live, projectId]);

  const reload = useCallback(() => load(), [load]);
  const loadMore = useCallback(() => {
    if (events.length && more) return load(events[events.length - 1]);
  }, [events, more, load]);

  useEffect(() => {
    setError(null);
    setEvents([]);
    setMore(false);
    if (!live) { setLoading(false); return undefined; }
    setLoading(true);
    reload();
    const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      request.current = null;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [live, reload]);

  return { live, events, loading, more, error, reload, loadMore };
}

export default function ProjectActivityPanel({ project, lookupMember, documents = [], onOpenDocument, phone = false, user = null }) {
  const data = useProjectActivity({ projectId: project?.id });
  useLoadAgainWhenBack(Boolean(data.error) && !data.loading, data.error === 'more' ? data.loadMore : data.reload);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const namesSeen = namesInEvents(data.events);
  const nameOf = (id) => {
    if (!id) return 'Someone';
    if (id === user?.id) return 'You';
    return lookupMember?.(id)?.name || namesSeen.get(id) || 'Teammate';
  };
  const docsById = new Map(documents.map((d) => [String(d.id), d]));
  const groups = groupActivity(data.events);
  // Same name the account button reads (first and last name), so your
  // avatar shows the same letters here as in the corner, not your email's.
  const meta = user?.user_metadata || {};
  const ownName = user?.name || meta.full_name || [meta.first_name, meta.last_name].filter(Boolean).join(' ') || user?.email;

  return (
    <div className={`project-activity${phone ? ' is-phone' : ''}`} data-project-activity>
      <div className="project-activity__scroll slim-scroll">
        {data.loading && !data.events.length ? <ListRowsSkeleton rows={4} bare label="Loading activity…" /> : null}
        {!data.loading && !data.error && !data.events.length ? (
          <EmptyState icon="clock" line="No activity yet" description="Files added, renamed or archived, new revisions, issue and task changes and team changes show here." />
        ) : null}
        {groups.map((group) => (
          <section key={group.at} className="project-activity__group" data-activity-group>
            <h3 className="project-activity__when">{bucketLabel(group.at, now)}</h3>
            {group.events.map((event) => {
              const docId = eventDocumentId(event);
              const doc = docId ? docsById.get(String(docId)) : null;
              const text = describeProjectEvent(event, { memberName: nameOf });
              const who = nameOf(event.actor_id);
              const body = (
                <>
                  <Avatar initials={presenceInitials(who === 'You' ? (ownName || 'You') : who)} id={event.actor_id || 'system'} size={phone ? 28 : 24} />
                  <span className="project-activity__text"><b>{who}</b> {text}</span>
                  <span className="project-activity__ago">{timeAgo(event.created_at, now)}</span>
                </>
              );
              return doc && onOpenDocument ? (
                <button key={event.id} type="button" className="project-activity__row is-link" data-activity-event={event.action} onClick={() => onOpenDocument(doc)}>
                  {body}
                </button>
              ) : (
                <div key={event.id} className="project-activity__row" data-activity-event={event.action}>{body}</div>
              );
            })}
          </section>
        ))}
        {data.error ? (
          <div role="alert" className="project-activity__note list-load-error">
            {data.error === 'more' ? 'Could not load older activity.' : 'Could not load activity.'}
            <button type="button" className="btn" data-activity-more
              disabled={data.loading} onClick={data.error === 'reload' ? data.reload : data.loadMore}>
              Try again
            </button>
          </div>
        ) : data.more ? (
          <button type="button" className="btn project-activity__more" data-activity-more
            disabled={data.loading} onClick={data.loadMore}>
            <BusyLabel busy={data.loading} doing="Loading…">Load more</BusyLabel>
          </button>
        ) : null}
      </div>
    </div>
  );
}
