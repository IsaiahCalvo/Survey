// The suite's tools and Survey have separate browser storage. Transfer a
// PDF directly between the two tabs and write it only to Survey's storage.
export const TOOL_ORIGIN = 'https://kalvoe.com';
export const SURVEY_ORIGIN = 'https://survey.kalvoe.com';

const CHANNEL = 'kalvoe-tool-pdf';
const TIMEOUT = 15000;

export function isToolHandoffId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export function sendToolPdf(file, tool, madeFile) {
  const id = crypto.randomUUID();
  const url = new URL('/tools/open-in-survey', SURVEY_ORIGIN);
  url.searchParams.set('id', id);
  const survey = window.open(url, '_blank');
  if (!survey) return Promise.reject(new Error('Survey tab was blocked'));

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('Survey did not receive the file')), TIMEOUT);
    let sent = false;
    function finish(error) {
      clearTimeout(timeout);
      window.removeEventListener('message', receive);
      if (error) {
        survey.close();
        reject(error);
      } else resolve();
    }
    function receive(event) {
      if (event.origin !== SURVEY_ORIGIN || event.source !== survey) return;
      const { channel, id: replyId, step } = event.data || {};
      if (channel !== CHANNEL || replyId !== id) return;
      if (step === 'ready' && !sent) {
        sent = true;
        survey.postMessage({ channel: CHANNEL, id, step: 'file', file, tool, madeFile }, SURVEY_ORIGIN);
      } else if (step === 'saved' && sent) finish();
      else if (step === 'failed' && sent) finish(new Error('Survey could not save the file'));
    }
    window.addEventListener('message', receive);
  });
}

export function receiveToolPdf(opener, id, save) {
  if (!opener || !isToolHandoffId(id)) return;
  const send = (step) => opener.postMessage({ channel: CHANNEL, id, step }, TOOL_ORIGIN);
  async function receive(event) {
    if (event.origin !== TOOL_ORIGIN || event.source !== opener) return;
    const { channel, id: requestId, step, file, tool, madeFile } = event.data || {};
    if (channel !== CHANNEL || requestId !== id || step !== 'file') return;
    if (!(file instanceof File) || file.type !== 'application/pdf' || !file.size) return;

    window.removeEventListener('message', receive);
    try {
      await save(file, tool, madeFile);
      send('saved');
      window.opener = null;
      const app = new URL('/', SURVEY_ORIGIN);
      app.searchParams.set('open', 'tools');
      app.searchParams.set('toolFile', id);
      window.location.replace(app);
    } catch {
      send('failed');
    }
  }
  window.addEventListener('message', receive);
  send('ready');
}
