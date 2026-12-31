// A document opened with no server (a visitor's file, an offline copy) keeps
// its marks on this device alone, so no server tells a second tab of what the
// first one draws. Each tab stored its own marks and nothing was lost, but
// neither showed the other's until a reload. The tabs tell each other here.
import * as Y from 'yjs';

/**
 * @param {object} options
 * @param {string} options.name - the device store the tabs share
 * @param {Y.Doc} options.doc
 * @param {(origin: unknown) => boolean} options.isEdit - is this change made in this tab?
 * @param {(update: Uint8Array) => void} options.onUpdate - a change made in another tab
 * @returns {() => void} stop
 */
export function shareWithOtherTabs({ name, doc, isEdit, onUpdate }) {
  if (typeof BroadcastChannel !== 'function') return () => {};
  let channel;
  try { channel = new BroadcastChannel(`survey-marks-${name}`); } catch { return () => {}; }
  channel.unref?.(); // Node only: a test ends without closing it
  const send = (message) => { try { channel.postMessage(message); } catch { /* closing: the store has it */ } };
  const onEdit = (update, origin) => { if (isEdit(origin)) send({ update }); };
  channel.onmessage = ({ data }) => {
    if (data?.have) {
      // A tab that just opened read the store a moment ago: what came since.
      const missing = Y.encodeStateAsUpdate(doc, data.have);
      if (missing.length > 2) send({ update: missing });
    } else if (data?.update) onUpdate(data.update);
  };
  doc.on('update', onEdit);
  send({ have: Y.encodeStateVector(doc) });
  return () => { doc.off('update', onEdit); channel.close(); };
}
