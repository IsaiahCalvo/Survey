import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SURVEY_RAIL_MIN_SLOTS,
  SURVEY_ROW_MAX_ITEMS,
  pickSurveyRowItems,
  planPhoneSurveyRail,
} from '../src/utils/surveyPickLists.js';
import {
  RAIL_COLUMN_EXTRA,
  RAIL_DISC_PITCH,
  landscapeRailSurveyBudget,
} from '../src/mobile/mobileSurveyRailFit.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `item-${i + 1}` }));
const drawnCount = (count, max) => {
  const { shown, overflow } = pickSurveyRowItems(list(count), { max });
  return shown.length + (overflow ? 1 : 0);
};
const columnHeightPx = (discs) => discs * RAIL_DISC_PITCH + RAIL_COLUMN_EXTRA;

test('landscapeRailSurveyBudget sizes the visible first column to fit above the dock at 740x360 (#1853)', () => {
  // At 740x360: rail bottom = 298, rail paddingBottom = 8 -> 290; anchor top
  // (below Pan + Select + divider) = 158 -> 132px available above the dock.
  const budget360 = landscapeRailSurveyBudget(132, { bothColumns: true, minColumnSlots: SURVEY_RAIL_MIN_SLOTS });
  assert.deepEqual(budget360, { slots: 7, firstColumnMax: 4 });

  // Every category/entity count combination keeps the category column <= 132px
  // (at most 4 discs = 116px, e.g. C / D / I / All) while keeping all items
  // reachable directly or via "All".
  for (const [cats, ents] of [[3, 4], [4, 4], [5, 4], [12, 1], [40, 40]]) {
    const plan = planPhoneSurveyRail({
      categoryCount: cats,
      entityCount: ents,
      slots: budget360.slots,
      firstColumnMax: budget360.firstColumnMax,
    });
    const catDiscs = drawnCount(cats, plan.categoryMax);
    assert.ok(columnHeightPx(catDiscs) <= 132, `${cats}/${ents}: category column ${columnHeightPx(catDiscs)}px exceeds 132px`);
    if (cats >= 4) assert.equal(catDiscs, 4, `${cats}/${ents} should show 4 discs (e.g. C/D/I/All) in 132px`);
    if (ents > 0) assert.ok(drawnCount(ents, plan.entityMax) >= Math.min(ents, SURVEY_RAIL_MIN_SLOTS));
  }

  // With 5 categories + 4 entities at 740x360 -> 3 discs + All (C / D / I / All)
  const plan5x4 = planPhoneSurveyRail({
    categoryCount: 5,
    entityCount: 4,
    slots: budget360.slots,
    firstColumnMax: budget360.firstColumnMax,
  });
  assert.equal(plan5x4.categoryMax, 4);
  assert.equal(plan5x4.entityMax, 3);
});

test('landscapeRailSurveyBudget scales across short (320px), medium (390px), and tall (480px) landscape heights (#1853)', () => {
  // 568x320 -> ~92px available: 3 discs (88px) fit cleanly above the dock.
  assert.deepEqual(
    landscapeRailSurveyBudget(92, { bothColumns: true, minColumnSlots: SURVEY_RAIL_MIN_SLOTS }),
    { slots: 6, firstColumnMax: 3 },
  );

  // 844x390 -> ~162px available: 5 discs (144px) fit cleanly above the dock.
  assert.deepEqual(
    landscapeRailSurveyBudget(162, { bothColumns: true, minColumnSlots: SURVEY_RAIL_MIN_SLOTS }),
    { slots: 8, firstColumnMax: 5 },
  );

  // 900x480 -> ~252px available: both columns fit simultaneously (8 slots >= 6),
  // so no single-column cap is needed.
  assert.deepEqual(
    landscapeRailSurveyBudget(252, { bothColumns: true, minColumnSlots: SURVEY_RAIL_MIN_SLOTS }),
    { slots: 8, firstColumnMax: null },
  );

  // Single-column (categories only or entities only) and NaN guard.
  assert.deepEqual(
    landscapeRailSurveyBudget(132, { bothColumns: false, minColumnSlots: SURVEY_RAIL_MIN_SLOTS }),
    { slots: 4, firstColumnMax: 4 },
  );
  assert.deepEqual(landscapeRailSurveyBudget(Number.NaN), { slots: null, firstColumnMax: null });

  // Entities-only template with firstColumnMax caps entities, not categories.
  const entsOnly = planPhoneSurveyRail({ categoryCount: 0, entityCount: 10, slots: 4, firstColumnMax: 4 });
  assert.equal(entsOnly.categoryMax, SURVEY_ROW_MAX_ITEMS);
  assert.equal(entsOnly.entityMax, 4);
});

test('short landscape CSS promotes Survey category/entity dots above drawing groups while keeping rail scrollable (#1853)', () => {
  const css = read('../src/mobile/mobilePdfViewer.css');
  const start = css.indexOf('@media (orientation: landscape) and (max-height: 500px)');
  assert.ok(start >= 0, 'short landscape media query exists');
  const block = css.slice(start, start + 2600);
  assert.match(block, /\.mobile-pdf-tools__survey-categories\s*\{\s*order:\s*1;\s*\}/);
  assert.match(block, /\.mobile-pdf-tools__divider\[data-rail-survey-divider='entities'\]\s*\{\s*order:\s*2;\s*\}/);
  assert.match(block, /\.mobile-pdf-tools__survey-entities\s*\{\s*order:\s*3;\s*\}/);
  assert.match(block, /\.mobile-pdf-tools__divider\[data-rail-survey-divider='shape'\]\s*\{\s*order:\s*4;\s*\}/);
  assert.match(block, /\.mobile-pdf-tools__marker-shape\s*\{\s*order:\s*5;\s*\}/);
  assert.match(block, /\.mobile-pdf-tools__button\[data-rail-tool-group\],\s*\.mobile-pdf-tools__group-tools\s*\{\s*order:\s*6;\s*\}/);

  // Marker shape popover stays bounded and scrollable on short screens.
  assert.match(
    css,
    /\.mobile-pdf-tools__popover\.is-marker-shape\s*\{[^}]*max-height:\s*calc\(100dvh - 16px\)[^}]*overflow-y:\s*auto/,
  );
});

test('MobileSurveyRail and MobilePdfViewerChrome wire landscape rail slot measurement and scroll reset (#1853)', () => {
  const rail = read('../src/mobile/MobileSurveyRail.jsx');
  const chrome = read('../src/mobile/MobilePdfViewerChrome.jsx');

  assert.match(rail, /const railScrolls = \/\(auto\|scroll\)\/\.test\(getComputedStyle\(railEl\)\.overflowY\);/);
  assert.match(rail, /landscapeRailSurveyBudget\(avail,\s*\{\s*bothColumns,\s*minColumnSlots:\s*SURVEY_RAIL_MIN_SLOTS\s*\}\)/);
  assert.match(rail, /Math\.max\(8,\s*window\.innerHeight - estHeight - 8\)/);

  assert.match(chrome, /firstColumnMax:\s*surveyRailBudget\.firstColumnMax/);
  assert.match(chrome, /data-rail-tool-group=\{groupId\}/);
  assert.match(chrome, /data-rail-survey-divider="shape"/);
  assert.match(chrome, /data-rail-survey-divider="entities"/);
  assert.match(chrome, /if \(rail && rail\.scrollTop > 0\) rail\.scrollTop = 0;/);
});
