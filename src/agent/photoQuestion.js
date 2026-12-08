// #2286 (wave 7): a question asked with a photo attached is answered from the
// photo. The model could skip the ask_about_photo tool and answer from the
// words alone, while saying it had looked. Plain rule instead of the model's
// choice: when the person's message asks a question and has a photo attached,
// the photo tool looks first and its answer goes into the turn. With photo
// questions off, the turn is told it can't see the photo.

const QUESTION_START = /^\s*(?:what|which|who|whose|where|when|why|how|is|are|was|were|does|do|did|can|could|has|have|should|will|would)\b/i;

/** A question: it ends with "?" or starts with a question word. */
export function asksAQuestion(text) {
  const t = String(text || '').trim();
  return Boolean(t) && (t.endsWith('?') || QUESTION_START.test(t));
}

// At most this many attached photos are looked at for one question (each
// look is one paid vision call).
export const PHOTO_LOOK_MAX = 2;

/**
 * The note for the turn about its attached photos ('' when none applies).
 * Runs the photo tool through `toolbox.run` (the same tool the model has), so
 * it costs and records exactly what a model call of it would.
 */
export async function photoLookNote({ files = [], said = '', photosOn = false, toolbox } = {}) {
  const photos = (files || []).filter((f) => f?.kind === 'photo');
  if (!photos.length) return '';
  if (!photosOn || typeof toolbox?.run !== 'function') {
    return '\n[You cannot see the attached photo here. If the message asks about the photo, first say plainly: "I can\'t see photos here." Never say you looked at it or describe what it shows.]';
  }
  if (!asksAQuestion(said)) return '';
  const lines = [];
  for (const f of photos.slice(0, PHOTO_LOOK_MAX)) {
    const r = await toolbox.run('ask_about_photo', { item_id: null, photo: null, attachment_id: f.id, question: String(said).trim() });
    lines.push(r?.isError ? `${f.name || f.id}: could not look (${r.content})` : `${f.name || f.id}: ${r?.content || ''}`);
  }
  return `\n[ask_about_photo already looked at the attached photo for this question: ${lines.join(' | ')}. Answer from that; don't call ask_about_photo again for it. If it could not look, say plainly "I couldn't look at the photo just now." and don't describe the photo or guess what it shows.]`;
}
