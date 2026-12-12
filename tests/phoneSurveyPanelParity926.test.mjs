// KAL-926 (owner 2026-12-12: the phone app matches the web one to one): the
// phone's Survey panel selects, moves, copies and deletes categories and
// Survey Markers in bulk, and its module tabs reorder by drag, as on desktop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const rail = read('src/SurveySpacesRail.jsx');
const tabs = read('src/components/SurveyModuleTabs.jsx');
const phoneCss = read('src/mobile/mobileSurveyPanel.css');

test('the phone head line carries Select and Add category, at phone size', () => {
  assert.match(rail, /const renderCategoryHead = \(phone\) => \{/);
  assert.match(rail, /<span>Categories<\/span>\s*\{renderCategoryHead\(true\)\}/);
  assert.match(rail, /<SectionIconButton phone=\{phone\} action="add" label="Add category"/);
  // Add category must mount the modal on the phone too (it used to be desktop-only).
  assert.doesNotMatch(rail, /\{!mobileMode && \(\s*<CreateCategoryModal/);
  assert.match(rail, /<CreateCategoryModal\s+isOpen=\{isCreateCategoryModalOpen\}/);
});

test('CreateCategoryModal portals to document.body so the phone sheet cannot hide it', () => {
  const modal = read('src/components/CreateCategoryModal.jsx');
  assert.match(modal, /import BodyPortal from '\.\/BodyPortal'/);
  assert.match(modal, /<BodyPortal>\s*<DialogCard/);
});

test('phone Categories select actions wrap and scroll instead of clipping', () => {
  assert.match(phoneCss, /\.mobile-survey-sheet \.mobile-survey-categories-heading \{[\s\S]*?flex-wrap: wrap;/);
  assert.match(phoneCss, /\.mobile-survey-sheet \.mobile-survey-categories-heading > \.section-icon-actions \{[\s\S]*?overflow-x: auto;/);
});

test('closing a phone category drops unfinished item Select so Place returns', () => {
  assert.match(rail, /const clearItemSelectMode = \(\) => \{/);
  assert.match(rail, /const toggleMobileCategory = \(categoryId\) => \{[\s\S]*?clearItemSelectMode\(\);/);
  assert.match(rail, /const collapseMobileAccordion = \(\) => \{[\s\S]*?clearItemSelectMode\(\);/);
});

test('in Select mode a phone category shows the select box and a tap picks it, not opens it', () => {
  assert.match(rail, /\{\(mobileMode \? isCategorySelectModeActive : isCategorySelectable\) \? \(/);
  assert.match(rail, /if \(isCategorySelectModeActive\) toggleCategorySelection\(\);\s*else toggleMobileCategory\(category\.id\);/);
  // "+ Place" steps aside while choosing.
  assert.match(rail, /\{mobileMode && !isCategorySelectModeActive && !isItemSelectModeActiveForCategory && \(\s*<button\s+type="button"\s+className="mobile-survey-place"/);
});

test("an open category's Select works on the phone; a picked Survey Marker line takes the select box", () => {
  assert.match(rail, /\{isExpanded && surveyMarkerCount > 0 && !copyModeActive && !categorySelectModeActive && \(\(\) => \{/);
  assert.match(rail, /grip: isMarkerSelectable \? \(\s*<SurveyMarkerLeadingSelect/);
  assert.match(rail, /onOpen: isMarkerSelectable \? toggleMarkerSelection : \(\) => \{/);
  assert.match(rail, /isOpen: isOpenOnPhone && !isMarkerSelectable,/);
  assert.match(phoneCss, /\.mobile-survey-sheet \.survey-marker-category-row > \.survey-marker-leading-control,\s*\.mobile-survey-sheet \.mobile-survey-marker-line > \.survey-marker-leading-control \{/);
});

test('the phone module tabs reorder by a held drag and still scroll by a swipe', () => {
  assert.match(rail, /<PhoneSurveyModuleTabs[\s\S]*?onReorder=\{canEditSurveyCategories \? reorderSurveyModules : undefined\}/);
  assert.match(tabs, /useSensor\(TouchSensor, \{ activationConstraint: \{ delay: 160, tolerance: 5 \} \}\)/);
  assert.match(tabs, /touchAction: 'manipulation'/);
  assert.match(tabs, /<div className="mobile-survey-module-tabs" role="tablist" aria-label="Modules" data-phone-module-tabs="">/);
});
