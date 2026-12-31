// One tap shuts one thing (KAL-1076). With a menu open over a phone drawer, a
// tap beside both used to shut the two together: the menu on the press, then the
// drawer on the click. As on an iPhone, the first tap now shuts the menu alone.
const BACKDROP = '[class*="sheet-backdrop"]';

// Only a menu a person can see and press counts: Home keeps one in the page
// under an open document. Share's rows are a menu inside their own drawer.
const menuOver = (doc) => [...doc.querySelectorAll('[role="menu"]')].some((menu) => {
  if (menu.closest('[role="dialog"]')) return false;
  const box = menu.getBoundingClientRect();
  const top = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(top && menu.contains(top));
});

/** Listens on the document; returns the way to stop. */
export function shutOneLayerPerTap(doc) {
  let forMenu = false;
  // The press may land on the menu's own clear cover, so only the click is
  // asked where it landed.
  const down = () => { forMenu = menuOver(doc); };
  const click = (event) => {
    const mine = forMenu && event.target?.closest?.(BACKDROP);
    forMenu = false;
    if (!mine) return;
    event.preventDefault();
    event.stopPropagation();
  };
  doc.addEventListener('pointerdown', down, true);
  doc.addEventListener('click', click, true);
  return () => {
    doc.removeEventListener('pointerdown', down, true);
    doc.removeEventListener('click', click, true);
  };
}

if (typeof document !== 'undefined') shutOneLayerPerTap(document);
