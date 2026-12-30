// A drawing links to pages of its own set (Plot prints each Typical's code as a link to its detail Sheet). When each page
// is a file of its own here, such a link opens that file: its place is known only once every page is in (KAL-1055).
import { fewAtOnce } from '../../supabase/functions/_shared/suite/fewAtOnce.js';
import { documentLinkHref, readDocumentLink } from '../utils/documentLink.js';
import { buildLinkMark, isLinkMark } from '../utils/linkTool.js';
import { JOB_MARKUPS_META } from './jobReturn.js';
import { markPrint } from './surveyMarkup.js';

/** The box with where it goes, or null when it is right already or someone here made it go elsewhere. */
function linked(object, mark, link) {
  if (object?.data?.link) {
    const now = object.data.link;
    // A drawing that changed is a new file, so an older link to it goes on to that.
    const ours = now.kind === 'url' ? readDocumentLink(now.href) : null;
    if (!ours || JSON.stringify(now) === JSON.stringify(link)) return null;
    return { ...object, data: { ...object.data, link } };
  }
  if (String(object?.type || '').toLowerCase() !== 'rect') return null;
  const made = buildLinkMark({
    id: object.id, link, color: object.stroke || undefined, style: mark.style?.link, width: object.strokeWidth,
    box: { x: 0, y: 0, width: Math.abs(object.width * (object.scaleX || 1)), height: Math.abs(object.height * (object.scaleY || 1)) },
  });
  if (!made) return null;
  const { link: target, linkStyle, subject } = made.data;
  return { ...object, fill: made.fill, strokeDashArray: made.strokeDashArray, data: { ...object.data, link: target, linkStyle, subject } };
}

/**
 * linkPages, for sendWalkToProject.
 * @param {Array<{documentId:string, links:Array<{mark:object, to:{documentId:string, pageNumber:number}}>}>} drawings
 * @returns {Promise<number>} how many links now go to their page
 */
export async function linkPages({ drawings, openDoc, jobId }) {
  let count = 0;
  await fewAtOnce(drawings, async ({ documentId, links }) => {
    const handle = await openDoc(documentId);
    try {
      const byPage = { ...handle.getByPage() };
      const imported = [...(handle.getMeta(JOB_MARKUPS_META) || [])];
      const changed = new Set();
      for (const { mark, to } of links) {
        const at = imported.findIndex((entry) => entry.jobId === jobId && entry.sourceId === mark.id);
        const { id, pageNumber, page, print } = imported[at] || {};
        const objects = byPage[pageNumber]?.objects || [];
        const own = objects.find((object) => (object?.data?.id || object?.id) === id);
        const link = to.documentId === documentId ? { kind: 'page', page: to.pageNumber }
          : { kind: 'url', href: documentLinkHref(to.documentId, to.pageNumber) };
        const next = own && linked(own, mark, link);
        if (!next || !isLinkMark(next)) continue;
        byPage[pageNumber] = { ...byPage[pageNumber], objects: objects.map((object) => (object === own ? next : object)) };
        // The link is not something the field did.
        if (print && markPrint(own, page) === print) imported[at] = { ...imported[at], print: markPrint(next, page) };
        changed.add(String(pageNumber));
        count += 1;
      }
      if (!changed.size) return;
      handle.applyByPage(byPage, { onlyPages: [...changed] });
      handle.setMeta(JOB_MARKUPS_META, imported);
      await handle.drain?.();
      await handle.flushSnapshot?.();
    } finally {
      await handle.destroy?.();
    }
  });
  return count;
}
