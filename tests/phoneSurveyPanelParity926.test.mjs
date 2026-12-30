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
  assert.match(rail, /<span className="mobile-survey-categories-word">Categories<\/span>\s*\{renderCategoryHead\(true\)\}/);
  assert.match(rail, /<SectionIconButton phone=\{phone\} action="add" label="Add category"/);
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
  assert.match(tabs, /useSensor\(TouchSensor, \{ activationConstraint: \{ delay: TAB_LIFT_MS, tolerance: 5 \} \}\)/);
  assert.match(tabs, /touchAction: 'manipulation'/);
  assert.match(tabs, /<div className="mobile-survey-module-tabs" role="tablist" aria-label="Modules" data-phone-module-tabs="">/);
});

test('Bugbot on #2517: Add category opens on the phone; closing a category ends its choosing; a narrow head line never cuts off the actions', () => {
  assert.doesNotMatch(rail, /\{!mobileMode && \(\s*<CreateCategoryModal/);
  // On the phone it goes to <body>, above the survey sheet.
  assert.match(rail, /createPortal\(<div style=\{\{ position: 'relative', zIndex: 10003 \}\}>\{createCategoryElement\}<\/div>, document\.body\)/);
  // However the open category closes, its choosing ends.
  assert.match(rail, /if \(!choosing\.length \|\| choosing\.every\(\(id\) => expandedCategories\?\.\[id\]\)\) return;/);
  assert.match(rail, /const toggleMobileCategory = \(categoryId\) => \{[\s\S]*?setItemSelectModeActive\?\.\(\{\}\);\s*setSelectedItemsInCategory\?\.\(\{\}\);/);
  assert.match(phoneCss, /\.mobile-survey-categories-heading > \.survey-rail__cats-actions \{\s*flex: 0 1 auto;\s*min-width: 0;\s*overflow-x: auto;/);
});
