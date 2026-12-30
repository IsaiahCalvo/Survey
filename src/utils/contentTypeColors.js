// One hue per kind of thing. The values sit in tokens.css, a bright one for
// dark mode and a deeper one for light, where the bright ones are too pale
// to see (2.2:1 on white).
export const CONTENT_TYPE_COLORS = Object.freeze({
  document: 'var(--content-doc)',
  project: 'var(--accent)',
  template: 'var(--content-template)',
});

export function getContentTypeIconColor(contentType, fallback = 'currentColor') {
  return CONTENT_TYPE_COLORS[contentType] || fallback;
}
