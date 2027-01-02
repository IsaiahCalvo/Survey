/**
 * UsageIndicator.jsx — subscription usage panel showing projects/documents/
 * storage consumption against the current tier's limits, as rows of Settings >
 * Plan and billing.
 *
 * Default export UsageIndicator reads useSubscriptionLimits() and useAuth();
 * renders a tier badge plus MetricRow progress bars (gold→olive→red as
 * usage climbs), treating ≥999999 / ≥1TB limits as unlimited ("no limit"). Free-tier
 * users at ≥75% on any metric see an upgrade-to-Pro nudge. Hidden when no user
 * or while loading.
 */
import { useSubscriptionLimits } from '../hooks/useSubscriptionLimits';
import { useAuth } from '../contexts/AuthContext';
import { isPlansPageHidden } from '../utils/accountPlatform';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import { Empty, Failed, Row, Waiting } from './settingsRows.jsx';

// Module scope so these keep stable component identity across UsageIndicator
// renders (defining them in the body remounted every metric row each render).
const getProgressBarColor = (percentage) => {
  if (percentage >= 90) return 'var(--danger)';
  if (percentage >= 75) return 'var(--warning)';
  return undefined; // the accent, from settingsWindow.css
};

// The Free-plan nudge names the limit that set it off. It always said
// "Running low on space?", even with 3 KB of 100 MB used and the one free
// project taken (polish pass, KAL-652).
export const freeNudgeTitle = ({ storagePercentage = 0, projectsPercentage = 0, documentsPercentage = 0 }) => {
  const countTop = Math.max(projectsPercentage, documentsPercentage);
  if (storagePercentage >= countTop) {
    return storagePercentage >= 100 ? 'Your storage is full' : 'Running low on space';
  }
  const what = projectsPercentage >= documentsPercentage ? 'projects' : 'documents';
  return countTop >= 100 ? `You've used all your free ${what}` : `You're close to your free ${what} limit`;
};

const MetricRow = ({ label, current, limit, percentage }) => (
  <div className="kvset-row">
    <div className="kvset-words">
      <div className="kvset-name">{label}</div>
      {limit && (
        <div className="kvset-meter" role="progressbar" aria-label={label} aria-valuenow={percentage}>
          <span style={{ width: `${Math.min(100, percentage)}%`, background: getProgressBarColor(percentage) }} />
        </div>
      )}
    </div>
    <div className="kvset-control"><span className={`kvset-state${percentage >= 90 && limit ? ' is-bad' : ''}`}>{limit ? `${current} of ${limit}` : `${current}, no limit`}</span></div>
  </div>
);

const UsageIndicator = () => {
  const { usage, limits, loading, error, refetch, formatBytes, getUsagePercentage, tier } = useSubscriptionLimits();
  const { user } = useAuth();
  useLoadAgainWhenBack(Boolean(error), refetch);

  if (!user) return null;
  if (loading) return <Waiting rows={3} label="Loading usage…" />;
  if (error) return <Failed onRetry={refetch}>Could not load usage.</Failed>;

  const storagePercentage = getUsagePercentage('storage');
  const projectsPercentage = getUsagePercentage('projects');
  const documentsPercentage = getUsagePercentage('documents');
  const top = Math.max(storagePercentage, projectsPercentage, documentsPercentage);

  return (
    <>
      <MetricRow label="Projects" current={usage.projects} limit={limits.projects >= 999999 ? null : limits.projects} percentage={projectsPercentage} />
      <MetricRow label="Documents" current={usage.documents} limit={limits.documents >= 999999 ? null : limits.documents} percentage={documentsPercentage} />
      <MetricRow label="Online storage" current={formatBytes(usage.storage)} limit={formatBytes(limits.storage)} percentage={storagePercentage} />
      {!isPlansPageHidden() && tier === 'free' && top >= 75 && (
        <Row name={freeNudgeTitle({ storagePercentage, projectsPercentage, documentsPercentage })} line="Pro has unlimited projects and documents, and 10 GB of storage." />
      )}
      {/* What get_actual_storage_usage adds up, so a missing file is no surprise (#2589). */}
      <Empty>Storage counts your documents, and survey photos and audio. Project photos and Walkthru files don’t count.</Empty>
    </>
  );
};

export default UsageIndicator;
