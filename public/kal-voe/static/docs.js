const rail = document.querySelector('[data-docs-rail]');
const toggle = rail.querySelector('.docs-toggle');
const search = rail.querySelector('[data-docs-search]');
const query = search.querySelector('input');
const results = search.querySelector('[data-search-results]');
const searchStatus = search.querySelector('[data-search-status]');
const noResults = search.querySelector('[data-no-results]');
const navigation = rail.querySelector('[data-docs-navigation]');
const topics = [...results.querySelectorAll('[data-search-item]')];
const copyStatus = document.querySelector('[data-copy-status]');

function setOpen(open) {
  rail.toggleAttribute('data-open', open);
  toggle.setAttribute('aria-expanded', String(open));
}

function filterTopics() {
  const terms = query.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  let count = 0;
  for (const topic of topics) {
    const haystack = topic.dataset.searchItem.toLowerCase();
    const match = searching && terms.every((term) => haystack.includes(term));
    topic.hidden = !match;
    if (match) count += 1;
  }
  results.hidden = count === 0;
  navigation.hidden = searching;
  noResults.hidden = !searching || count > 0;
  searchStatus.textContent = searching ? `${count} matching topics` : '';
}

rail.setAttribute('data-ready', '');
toggle.hidden = false;
search.hidden = false;
toggle.addEventListener('click', () => setOpen(!rail.hasAttribute('data-open')));
query.addEventListener('input', filterTopics);
query.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && query.value) {
    event.preventDefault();
    query.value = '';
    filterTopics();
  }
});
search.addEventListener('submit', (event) => {
  event.preventDefault();
  topics.find((topic) => !topic.hidden)?.querySelector('a').click();
});
rail.addEventListener('click', (event) => {
  const anchor = event.target.closest('a[href]');
  if (!anchor || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = new URL(anchor.href);
  if (target.pathname !== location.pathname || !target.hash) return;
  const heading = document.getElementById(target.hash.slice(1));
  if (!heading) return;
  setOpen(false);
  heading.focus({ preventScroll: true });
});
window.addEventListener('pageshow', filterTopics);

for (const button of document.querySelectorAll('[data-copy]')) {
  const block = button.closest('.docs-code');
  const snippet = block.querySelector('pre code');
  const label = block.querySelector('figcaption span').textContent;
  let resetTimer;
  button.hidden = false;
  button.setAttribute('aria-label', `Copy ${label}`);
  button.addEventListener('click', async () => {
    clearTimeout(resetTimer);
    try {
      await navigator.clipboard.writeText(snippet.textContent);
      button.textContent = 'Copied';
      copyStatus.textContent = `${label} copied.`;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(snippet);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = 'Selected';
      copyStatus.textContent = `${label} selected. Use your device’s copy shortcut.`;
    }
    resetTimer = setTimeout(() => { button.textContent = 'Copy'; }, 1800);
  });
}
