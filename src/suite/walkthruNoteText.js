// Plain-text extraction for Walkthru TipTap/ProseMirror rich-text notes (#1872).
// Dependency-free so Node tests and every Survey surface (Walkthru tab, marker
// hand-off, marker inspector) flatten notes identically.

const BLOCK_TYPES = new Set([
  'doc',
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
]);

function renderNode(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'horizontalRule') return '';

  const children = Array.isArray(node.content) ? node.content : [];

  if (node.type === 'bulletList') {
    return children
      .map((child) => {
        const line = renderNode(child).trim();
        return line ? `- ${line}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }

  if (node.type === 'orderedList') {
    const start = Number.isInteger(node.attrs?.start) ? node.attrs.start : 1;
    let index = start;
    return children
      .map((child) => {
        const line = renderNode(child).trim();
        if (!line) return '';
        const prefix = `${index}. `;
        index += 1;
        return `${prefix}${line}`;
      })
      .filter(Boolean)
      .join('\n');
  }

  if (node.type === 'taskList') {
    return children
      .map((child) => {
        const checked = child?.attrs?.checked === true;
        const line = renderNode(child).trim();
        return line ? `${checked ? '[x]' : '[ ]'} ${line}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }

  if (node.type === 'tableRow') {
    return children
      .map((cell) => renderNode(cell).trim())
      .filter(Boolean)
      .join(' | ');
  }

  if (children.length === 0) {
    return typeof node.text === 'string' ? node.text : '';
  }

  const hasBlockChild = children.some((child) => child && typeof child === 'object' && BLOCK_TYPES.has(child.type));
  if (hasBlockChild) {
    const parts = children.map((child) => renderNode(child));
    // Preserve blank-line breaks only between non-empty blocks; drop pure empty wrapper runs.
    const lines = [];
    for (const part of parts) {
      const cleaned = part.replace(/\r\n?/g, '\n');
      if (cleaned.trim()) lines.push(cleaned);
    }
    return lines.join('\n');
  }

  return children.map((child) => renderNode(child)).join('');
}

function isProseMirrorLike(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (obj.type === 'doc' && Array.isArray(obj.content)) return true;
  if (typeof obj.type === 'string' && BLOCK_TYPES.has(obj.type) && Array.isArray(obj.content)) return true;
  return false;
}

/**
 * Convert a Walkthru note value (plain string, TipTap/ProseMirror JSON string,
 * or parsed JSON object) into clean plain text. Returns '' when empty.
 */
export function extractWalkthruNoteText(raw) {
  if (raw == null) return '';

  if (typeof raw === 'object') {
    if (isProseMirrorLike(raw)) return renderNode(raw).trim();
    if (typeof raw.text === 'string') return extractWalkthruNoteText(raw.text);
    return '';
  }

  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (isProseMirrorLike(parsed)) return renderNode(parsed).trim();
        if (typeof parsed.text === 'string') return extractWalkthruNoteText(parsed.text);
      }
    } catch {
      // Plain text that happens to start with '{': keep it as-is.
    }
  }

  return trimmed;
}
