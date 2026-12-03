/**
 * KAL-863 (owner 2026-12-02: nothing gets shoved). Opening a category in the
 * phone Survey sheet:
 *   - the "Categories" head line used to vanish (display: none), moving the
 *     whole list up 36px in one frame. It now folds shut (grid rows 1fr -> 0fr)
 *     and fades on --motion-collapse, the category fold's own clock, and is
 *     hidden and inert while folded;
 * Desktop keeps its copy-mode head line as it was.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const rail = read('src/SurveySpacesRail.jsx');
const css = read('src/mobile/mobileSurveyPanel.css').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} not found`);
  return css.slice(at, css.indexOf('}', at) + 1);
};

test('the phone Categories head line folds shut instead of vanishing', () => {
  assert.match(rail, /<div className="mobile-survey-categories-fold" \{\.\.\.\(mobileAccordionOpen \? \{ 'aria-hidden': 'true', inert: true \} : \{\}\)\}>\s*<div className="mobile-survey-categories-fold__inner">\s*<CategoriesHeadingTag className="mobile-survey-categories-heading">/);
  const fold = block('.mobile-survey-sheet .mobile-survey-categories-fold');
  assert.match(fold, /display:\s*grid/);
  assert.match(fold, /grid-template-rows:\s*1fr/);
  assert.match(fold, /transition:\s*grid-template-rows var\(--motion-collapse\) var\(--ease-out\), opacity var\(--motion-collapse\) var\(--ease-out\)/);
  const inner = block('.mobile-survey-sheet .mobile-survey-categories-fold__inner');
  assert.match(inner, /min-height:\s*0/);
  assert.match(inner, /overflow:\s*hidden/);
  const drilled = block('.mobile-survey-sheet .mobile-survey-head.is-drilled ~ .mobile-survey-card .mobile-survey-categories-fold');
  assert.match(drilled, /grid-template-rows:\s*0fr/);
  assert.match(drilled, /opacity:\s*0/);
  assert.doesNotMatch(css, /is-drilled ~ \.mobile-survey-card \.mobile-survey-categories-heading \{\s*display:\s*none/);
});

test('desktop copy mode keeps its own head line with Add category', () => {
  assert.match(rail, /\) : copyModeActive && \(\s*<CategoriesHeadingTag className="survey-rail__cats-head">\s*<span>Categories<\/span>\s*<SectionIconActions className="survey-rail__cats-actions">\s*<SectionIconButton action="add" label="Add category"/);
});
