const upright = ({ x, y, width, height }) => ({
  left: Math.min(x, x + width),
  bottom: Math.min(y, y + height),
  right: Math.max(x, x + width),
  top: Math.max(y, y + height),
});

/**
 * The part of a pdf-lib page that shows, as pdf.js shows it, before any turn:
 * the crop box inside the media box. pdf-lib gives the boxes as the file has
 * them. A cut page is smaller than its media box, a crop box may be larger than
 * the page, and a file may give a box's corners in either order (a width below 0).
 */
export function shownPageBox(page) {
  const media = upright(page.getMediaBox());
  const crop = upright(page.getCropBox());
  const left = Math.max(media.left, crop.left);
  const bottom = Math.max(media.bottom, crop.bottom);
  const right = Math.min(media.right, crop.right);
  const top = Math.min(media.top, crop.top);
  const box = right > left && top > bottom ? { left, bottom, right, top } : media;
  return { ...box, width: box.right - box.left, height: box.top - box.bottom };
}

// A very large sheet can say one unit of its page is more than a point.
function pointsPerUnit(page) {
  const name = page.node?.keys?.().find((key) => key.toString() === '/UserUnit');
  const unit = name && page.doc.context.lookup(page.node.get(name));
  const points = Number(unit?.asNumber?.());
  return points > 0 ? points : 1;
}

/** The size a page shows at: its box in points, turned with its own /Rotate. */
export function shownPageSize(page) {
  const box = shownPageBox(page);
  const unit = pointsPerUnit(page);
  const [width, height] = [box.width * unit, box.height * unit];
  return Math.abs(Number(page.getRotation()?.angle) || 0) % 180 === 90
    ? { width: height, height: width }
    : { width, height };
}
