import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// KAL-460: the phone tool settings sheet and the colour picker sheet are modal
// through useSheetFocus, except over live text editing, where moving focus off
// the text being typed would end the edit.
const src = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');

const surfaceSrc = readFileSync(new URL('../src/mobile/MobileColorPickerSurface.jsx', import.meta.url), 'utf8');

test('colour picker sheet traps focus unless told not to', () => {
  assert.match(surfaceSrc, /function MobileColorPickerSurface\(\{[^}]*trapFocus = true[^}]*\}\)/);
  assert.match(surfaceSrc, /const sheetFocusRef = useSheetFocus\(trapFocus, requestClose, sheetProps\.ref\);/);
  const surface = surfaceSrc.slice(surfaceSrc.indexOf('className="mobile-pdf-colorpicker-surface"'));
  assert.match(surface.slice(0, 400), /ref=\{sheetFocusRef\}/);
});

test('the live font colour sheet leaves focus on the text being typed', () => {
  const live = src.slice(src.indexOf("colorPicker === 'fontColorLive'"));
  const block = live.slice(0, live.indexOf('/>'));
  assert.match(block, /trapFocus=\{false\}/);
});

test('tool settings sheet traps focus, but not during text editing', () => {
  assert.match(src, /useSheetFocus\(\s*textDefaultsOpen && !api\?\.richTextEditor,[\s\S]{0,260}else requestTextSheetClose\(\);\s*\},\s*textSheetProps\.ref,\s*\)/);
  // KAL-1064: the colour picker and the counts are pages of this drawer, so
  // Escape there goes back to it first.
  assert.match(src, /if \(colorPicker\) setColorPicker\(null\);\s*else if \(countsOpen\) setCountsOpen\(false\);/);
  const sheet = src.slice(src.indexOf('aria-label={`${sheetTitle} settings`}') - 200);
  assert.match(sheet.slice(0, 500), /role="dialog"[\s\S]*aria-modal="true"[\s\S]*ref=\{textSheetFocusRef\}/);
});

test('Back in the phone Survey panel steps back inside it before it shuts (KAL-1018)', () => {
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(rail, /if \(!surveySheetStepBackRef\.current\?\.\(\)\) requestSurveySheetClose\(\)/);
  const step = rail.slice(rail.indexOf('surveySheetStepBackRef.current = () => {'));
  // The agent: its camera first, then its chat.
  assert.match(step.slice(0, 200), /surveyAgentView === 'chat'\) \{\s*if \(!surveyAgentStepBackRef\.current\?\.\(\)\) hideSurveyAgentChat\(\);\s*return true;/);
  const agent = readFileSync(new URL('../src/components/SurveyAgentPanel.jsx', import.meta.url), 'utf8');
  assert.match(agent, /if \(!inSight\) cameraRef\.current\?\.cancel\(\)/);
  assert.match(step.slice(0, 1000), /categorySelectModeActive[\s\S]*itemSelectModeActive[\s\S]*isMobileTemplateSwitching[\s\S]*closeTemplateSwitcher\(\)[\s\S]*!mobileAccordionOpen\) return false;[\s\S]*collapseMobileAccordion\(\)/);
});

test('Back ends Select in a phone list before it shuts the sheet (KAL-1018)', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  assert.match(read('sidebar/PagesPanel.jsx'), /useBackLayer\(selectMode && isActive, leaveSelectMode\)/);
  assert.match(read('PDFSidebar.jsx'), /isActive=\{activeTab === 'pages' && !isCollapsed\}/);
  assert.match(read('markLibrary/MarkLibraryPanel.jsx'), /useBackLayer\(phone && isActive && selectMode,/);
  assert.match(read('projectItems/ProjectItemsPanel.jsx'), /usePhoneBackLayer\(selecting,/);
  // Bookmarks: the open line first, its words kept, then Edit.
  assert.match(read('sidebar/BookmarksPanel.jsx'), /useBackLayer\(mobileMode && isActive && isEditMode, [\s\S]{0,80}useBackLayer\(mobileMode && isActive && Boolean\(showCreateMenu/);
  assert.match(read('PDFSidebar.jsx'), /isActive=\{activeTab === 'bookmarks' && !isCollapsed\}/);
});
