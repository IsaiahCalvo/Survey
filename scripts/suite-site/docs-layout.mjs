export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const code = (s) => `<code>${esc(s)}</code>`;
export const p = (s) => `<p>${s}</p>`;
export const link = (href, label) => `<a href="${esc(href)}">${esc(label)}</a>`;
export const list = (items, tag = 'ul') => `<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>`;
export const note = (s) => `<p class="docs-note">${s}</p>`;

export function codeBlock(label, snippet) {
  return `<figure class="docs-code">
  <figcaption><span>${esc(label)}</span><button type="button" class="btn ghost sm" data-copy hidden>Copy</button></figcaption>
  <pre tabindex="0" aria-label="${esc(label)}"><code>${esc(snippet)}</code></pre>
</figure>`;
}

export function table(caption, headers, rows) {
  return `<div class="docs-table-scroll" tabindex="0" role="region" aria-label="${esc(caption)}">
  <table class="docs-table"><caption>${esc(caption)}</caption>
    <thead><tr>${headers.map((header) => `<th scope="col">${esc(header)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([label, ...cells]) => `<tr><th scope="row">${label}</th>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('\n')}</tbody>
  </table>
</div>`;
}

export function renderDocs(path, pages) {
  const guide = pages[path];
  // Pages carry a group ("Apps", "Help"...), shown as small headings in the rail.
  const topics = Object.entries(pages).map(([href, item]) => [href, item.nav, item.group ?? '']);
  topics.splice(1, 0, ['/docs#suite-workflow', 'Suite workflow', pages['/docs']?.group ?? '']);
  let lastGroup = null;
  const topicLinks = topics.map(([href, label, group]) => {
    const heading = group !== lastGroup && group ? `<p class="docs-group">${esc(group)}</p>` : '';
    lastGroup = group;
    return `${heading}<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  }).join('\n');
  const sectionLinks = guide.sections.map(([id, title]) => link(`#${id}`, title)).join('\n');
  const searchLinks = Object.entries(pages).flatMap(([href, item]) => [
    [href, item.title, item.nav, item.desc],
    ...item.sections.map(([id, title, , keywords]) => [`${href}#${id}`, title, item.nav, keywords ?? '']),
  ]).map(([href, title, nav, keywords]) =>
    `<li hidden data-search-item="${esc(`${title} ${nav} ${keywords}`)}">${link(href, title)}<small>${esc(nav)}</small></li>`).join('\n');
  const sections = guide.sections.map(([id, title, body]) =>
    `<section class="docs-section" aria-labelledby="${id}"><h2 id="${id}" tabindex="-1">${esc(title)}</h2>${body}</section>`).join('\n');
  const crumb = path === '/docs' ? '' : `      <p class="docs-crumb">${link('/docs', 'Documentation')}</p>\n`;
  const action = guide.action ? `\n      <a class="btn ghost sm" href="${esc(guide.action.url)}">${esc(guide.action.open)}</a>` : '';

  return `<div class="wrap docs-grid">
  <aside class="docs-rail" data-docs-rail>
    <button type="button" class="btn ghost sm docs-toggle" aria-expanded="false" aria-controls="docs-rail-body" hidden>Browse this guide</button>
    <div class="docs-rail-body" id="docs-rail-body">
      <form class="docs-search" role="search" data-docs-search hidden>
        <label for="docs-query">Find a topic</label>
        <input type="search" id="docs-query" placeholder="Try “offline” or “MCP”" autocomplete="off" />
        <p class="sr" data-search-status role="status"></p>
        <p class="docs-no-results" data-no-results hidden>No matching topics.</p>
        <ul class="docs-search-results" data-search-results hidden>${searchLinks}</ul>
      </form>
      <div data-docs-navigation>
        <nav class="docs-links" aria-label="Docs">${topicLinks}</nav>
        <nav class="docs-links docs-local" aria-label="On this page"><p>On this page</p>${sectionLinks}</nav>
      </div>
    </div>
  </aside>
  <article class="docs-article">
    <header class="docs-head">
${crumb}      <h1>${esc(guide.title)}</h1>
      <p class="lede">${esc(guide.desc)}</p>${action}
    </header>
    ${sections}
  </article>
  <p class="sr" role="status" data-copy-status></p>
</div>`;
}
