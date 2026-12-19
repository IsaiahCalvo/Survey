import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformWithOxc } from 'vite';
import { applyToPagesTargets } from '../src/utils/applyToPages.js';

// Exercise the real JSX fields and Spaces submit handler without mounting
// the viewer or depending on a device keyboard layout.
const source = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const spaces = source('sidebar/SpacesPanel.jsx');
const apply = source('components/ApplyToPagesDialog.jsx');
const input = (code, attr) => {
  const offset = code.indexOf(attr);
  assert.ok(offset > 0);
  return code.slice(code.lastIndexOf('<input', offset), code.indexOf('/>', offset) + 2);
};
const { code } = await transformWithOxc(`
  import { parsePageRangeInput } from '${new URL('../src/utils/pageRangeParser.js', import.meta.url)}';
  export function fields(numPages = 24) {
    const pageCount = numPages, space = { id: 'a' }, DIALOG_FIELD_STYLE = {}, pageInputValue = '';
    let text = '', pageInputs = {}, errors = {}, assignments = [];
    const setPageInputs = update => { pageInputs = update(pageInputs); };
    const setPageErrors = update => { errors = update(errors); };
    const setText = next => { text = next; };
    const setTried = () => {};
    const requireSpaceManagement = () => true;
    const onSpaceAssignPages = (id, pages) => assignments.push([id, pages]);
    const useCallback = fn => fn;
    ${spaces.slice(spaces.indexOf('const handlePageInputChange ='), spaces.indexOf('React.useEffect(', spaces.indexOf('const handleAssignPages =')))}
    const onPageInputChange = handlePageInputChange, onAssignPages = handleAssignPages;
    const draft = ${input(spaces, 'className="space-card__add-input"')};
    const apply = ${input(apply, 'data-apply-to-pages-field')};
    return {
      draft: draft.props, apply: apply.props,
      enter(value) {
        draft.props.onChange({target:{ value }});
        draft.props.onKeyDown({ key: 'Enter', preventDefault() {} });
        apply.props.onChange({target:{ value }});
        return { assignments, error: errors.a, text };
      }
    };
  }`, 'PageRanges.jsx', { lang: 'jsx' });
const built = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { fields } = await import('data:text/javascript;base64,' + Buffer.from(built).toString('base64'));

test('Spaces and Apply to pages request a keyboard with punctuation for page lists', () => {
  const { draft, apply } = fields();
  for (const field of [draft, apply]) assert.equal(field.inputMode, 'text');
});

test('Spaces preserves semicolon-separated pages instead of silently assigning page 13', () => {
  assert.deepEqual(fields().enter('1;3').assignments, [['a', [1, 3]]]);
});

test('typographic dashes are ranges in both fields and Apply excludes the source page', () => {
  for (const separator of ['-', '–', '—']) {
    const { assignments, text } = fields().enter('1' + separator + '3, 5');
    assert.deepEqual(assignments, [['a', [1, 2, 3, 5]]]);
    assert.deepEqual(applyToPagesTargets({ mode: 'pages', text, pageCount: 24, sourcePage: 2 }).pages, [1, 3, 5]);
  }
});

test('invalid separators never concatenate page numbers in Spaces', () => {
  for (const value of ['1x3', '1 3', '1.3']) {
    const result = fields().enter(value);
    assert.deepEqual(result.assignments, []);
    assert.ok(result.error);
  }
});

test('Spaces waits for a valid page count before expanding ranges', () => {
  const result = fields(0).enter('1-3');
  assert.deepEqual(result.assignments, []);
  assert.match(result.error, /page count/);
});

test('print and customization scopes keep clipboard separators before and after blur', async () => {
  const panel = source('components/PrintPanel.jsx');
  const helpers = panel.slice(panel.indexOf('function parseRange('), panel.indexOf('function compactRange('));
  const { parseRange, filterRangeChars, sanitizeRangeInput, clampRangeToMax } = await import(
    'data:text/javascript;base64,' + Buffer.from(helpers + '\nexport {parseRange,filterRangeChars,sanitizeRangeInput,clampRangeToMax};').toString('base64'));
  for (const invalid of ['1x3', '1 3', '1.3', '2, 1--3', '1-', ',']) {
    const typed = clampRangeToMax(filterRangeChars(invalid), 24);
    for (const raw of [typed, sanitizeRangeInput(typed, 24)]) {
      assert.ok(raw.trim(), 'invalid text must not turn into the all-pages shortcut');
      assert.equal(parseRange(raw, 24).size, 0, invalid);
    }
  }
  for (const [input, expected] of [['1–3', [1, 2, 3]], ['1;3', [1, 3]], ['4—2, 999', [2, 3, 4, 24]]]) {
    const typed = clampRangeToMax(filterRangeChars(input), 24);
    for (const raw of [typed, sanitizeRangeInput(typed, 24)]) {
      assert.deepEqual([...parseRange(raw, 24)], expected);
    }
  }
});
