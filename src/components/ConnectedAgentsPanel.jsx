import { AGENT_APP_LABELS } from '../utils/agentAppLabels.js';
import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import BusyLabel from './BusyLabel';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

const dateLabel = (value) => value ? new Date(value).toLocaleString() : 'Never';

export default function ConnectedAgentsPanel() {
  const [agents, setAgents] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [error, setError] = useState('');
  const [readAgain, setReadAgain] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    async function load() {
      try {
        const { data, error: failure } = await supabase.rpc('list_connected_agent_links');
        if (failure) throw failure;
        if (active) setAgents(data ?? []);
      } catch {
        if (active) setError('Could not load connected agents.');
      }
    }
    load();
    return () => { active = false; };
  }, [readAgain]);
  useLoadAgainWhenBack(!agents && Boolean(error), () => setReadAgain((n) => n + 1));

  async function revoke(id) {
    setRevoking(id);
    setError('');
    try {
      const { error: failure } = await supabase.rpc('revoke_agent_link', { p_id: id });
      if (failure) throw failure;
      setAgents((current) => current.filter((agent) => agent.id !== id));
    } catch {
      setError('Could not revoke agent access. Try again.');
    } finally {
      setRevoking(null);
    }
  }

  return (
    <section className="account-section" aria-labelledby="connected-agents-heading">
      <h3 id="connected-agents-heading">Connected AI Agents</h3>
      {error && <p role="alert" className="account-error">{error}</p>}
      {!agents && error ? <button type="button" className="account-btn-secondary" onClick={() => setReadAgain((n) => n + 1)}>Try again</button> : null}
      {!agents && !error && <p role="status" className="account-panel-note">Loading connected agents…</p>}
      {agents?.length === 0 && <p className="account-panel-note">No connected AI agents.</p>}
      {agents?.map((agent) => (
        <div key={agent.id} className="account-pref-row account-action-row">
          <div className="account-pref-copy">
            <strong className="account-pref-title">{agent.agent_name}</strong>
            <div className="account-pref-description">{agent.scopes?.includes('write') ? 'Read and write' : 'Read only'}</div>
            <div className="account-pref-description" aria-label="Approved apps">
              {agent.allowed_apps?.map((app) => (
                <span key={app} className="account-agent-app">{AGENT_APP_LABELS[app]}</span>
              ))}
            </div>
            <div className="account-pref-description">Created {dateLabel(agent.created_at)}</div>
            <div className="account-pref-description">Last used {dateLabel(agent.last_used_at)}</div>
          </div>
          <button
            type="button"
            className="account-btn-secondary account-btn-sm"
            aria-label={`Revoke access for ${agent.agent_name}`}
            disabled={revoking !== null}
            onClick={() => revoke(agent.id)}
          >
            <BusyLabel busy={revoking === agent.id} doing="Revoking…">Revoke</BusyLabel>
          </button>
        </div>
      ))}
    </section>
  );
}
