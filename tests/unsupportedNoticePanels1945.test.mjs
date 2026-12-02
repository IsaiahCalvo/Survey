// #1945 / #1946: the unsupported / redaction notice covered the open Survey
// panel on desktop and the open sheet on a phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/UnsupportedAnnotationsNotice.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

const ruleFor = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.notEqual(at, -1, `styles.css has a rule for ${selector}`);
  return css.slice(at, css.indexOf('}', at) + 1);
};

test('the notice carries the class the panel and sheet rules hang on', () => {
  assert.match(jsx, /className="unsupported-annotations-notice"/);
});

test('desktop: the notice slides left of the open 320px Survey panel', () => {
  const rule = ruleFor('html:has(#chrome-right-host .survey-rail:not(.is-collapsed)) .unsupported-annotations-notice');
  assert.match(rule, /translate:\s*-320px 0;/);
  // Collapsed or closed, the rule doesn't match, so it keeps its 68px inset.
  assert.match(jsx, /right: isMobile \? 12 : DESKTOP_RIGHT_RAIL_WIDTH \+ DESKTOP_RAIL_GAP/);
});

test('desktop: it moves in the panel glide, and its exit motion is unchanged', () => {
  assert.match(jsx, /transition: 'opacity 0\.3s ease, transform 0\.3s ease, translate var\(--motion-panel, 200ms\) cubic-bezier\(0\.33, 1, 0\.68, 1\)'/);
  assert.match(jsx, /transform: isExiting \? 'translateY\(10px\)' : 'translateY\(0\)'/);
});

test('phone: an open sheet hides the notice until it closes', () => {
  const rule = ruleFor('html.survey-viewer-open:has(.mobile-pdf-sheet:not(.is-collapsed)) .unsupported-annotations-notice');
  assert.match(rule, /visibility:\s*hidden;/);
  // Hidden, not dismissed: a redaction warning still waits for the user.
  assert.match(jsx, /if \(!isVisible \|\| isExiting \|\| hasRedactions\) return undefined/);
});
