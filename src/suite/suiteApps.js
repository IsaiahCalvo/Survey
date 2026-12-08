// Where the other Kal Voe apps live (KAL-648). Nightly opens the other app's
// Nightly, so a tester stays on the copies that carry the suite parts.
const WALKTHRU_URLS = {
  stable: 'https://walkthru.kalvoe.com',
  nightly: 'https://walkthru-nightly.kalvoe.com',
};

export function walkthruAppUrl(channel) {
  return WALKTHRU_URLS[channel] || WALKTHRU_URLS.stable;
}

// Plot uses one host. Its Nightly setting is sticky, so set it in both directions.
export function plotAppUrl(channel) {
  return `https://plot.kalvoe.com/?nightly=${channel === 'nightly' ? '1' : '0'}`;
}

export function plotJobUrl(channel, { projectId, jobId }) {
  const url = new URL(plotAppUrl(channel));
  if (projectId) url.searchParams.set('project', projectId);
  if (jobId) url.searchParams.set('job', jobId);
  return url.href;
}

export function suiteAppLinks(channel) {
  return [
    { name: 'Survey', href: channel === 'nightly' ? 'https://survey-nightly.kalvoe.com' : 'https://survey.kalvoe.com' },
    { name: 'Walkthru', href: walkthruAppUrl(channel) },
    { name: 'Plot', href: plotAppUrl(channel) },
  ];
}
