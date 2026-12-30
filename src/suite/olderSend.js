// An older send of a job or walk, opened after a newer one is here (KAL-1055): an old link, or an old file from a
// mail. It would put every device back on its old spot and Tag, so the person is asked first. Each drawing keeps
// when the send it holds was made (SENT_AT_META).
import { dateWords } from '../utils/dateWords.js';

const timeOf = (iso) => Date.parse(iso || '') || 0;

/** The newer send that is here: its name and both times. Null when this one is the newest, or doesn't say when it was made. */
export function olderSend({ walk, files }) {
  for (const one of walk?.parts?.length ? walk.parts : [walk]) {
    const id = one?.walk?.id;
    const sent = timeOf(one?.sentAt);
    if (!id || !sent) continue;
    const here = Math.max(0, ...(files || []).map((file) => timeOf(file.sentAt?.[id])));
    if (here > sent) return { name: one.walk.name || 'This job', here, sent };
  }
  return null;
}

const when = (ms) => {
  const at = new Date(ms);
  return `${dateWords(at, 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at ${dateWords(at, 'en-US', { hour: 'numeric', minute: '2-digit' })}`;
};

/** The question, for useConfirmDialog. */
export const olderSendAsk = ({ name, here, sent }) => ({
  title: 'Use an older version?',
  message: `The drawings here are from ${when(here)}. This version of “${name}” is from ${when(sent)}. It puts devices and names back to how they were then.`,
  confirmLabel: 'Use the older one',
});
