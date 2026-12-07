import { putHandoff } from './handoff.js';
import { noteFreeToolStep } from './funnel.js';
import { receiveToolPdf, SURVEY_ORIGIN } from './surveyHandoff.js';

const id = new URL(window.location.href).searchParams.get('id');
if (window.location.origin === SURVEY_ORIGIN) {
  receiveToolPdf(window.opener, id, async (file, tool, madeFile) => {
    await putHandoff(file, file.name, id);
    if (typeof tool !== 'string' || !/^[a-z0-9-]{1,64}$/.test(tool)) return;
    if (madeFile === true) noteFreeToolStep('result', tool);
    noteFreeToolStep('opened', tool);
  });
}
