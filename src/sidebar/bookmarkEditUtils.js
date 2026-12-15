import { hasNameConflict } from '../viewerShared.js';

// Never turn a pasted range, decimal, or exponent into a different page.
export const parseBookmarkPage = (value, numPages) => {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const page = Number(text);
  return Number.isSafeInteger(page) && page >= 1 && (!numPages || page <= numPages) ? page : null;
};

export const prepareAtomicBookmarkEdit = ({
  bookmarks,
  bookmark,
  name,
  page,
  numPages,
}) => {
  const nextName = typeof name === 'string' ? name.trim() : '';
  if (!nextName) {
    return { ok: false, error: 'Please enter a bookmark name.' };
  }

  const nextPage = parseBookmarkPage(page, numPages);
  if (nextPage == null) {
    return {
      ok: false,
      error: numPages
        ? `Please enter a page number between 1 and ${numPages}.`
        : 'Please enter a valid page number.',
    };
  }

  if (hasNameConflict(bookmarks, nextName, {
    predicate: (item) => item?.type === bookmark?.type,
    ignoreId: bookmark?.id,
  })) {
    return {
      ok: false,
      error: 'A bookmark with this name already exists. Please choose a different name.',
    };
  }

  return {
    ok: true,
    updates: {
      name: nextName,
      pageIds: [nextPage],
    },
  };
};
