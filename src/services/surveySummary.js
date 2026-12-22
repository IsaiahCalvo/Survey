// A survey's progress in a few numbers per category: done, partly done, not
// started, and the items with issues (an answer the template marks bad,
// like N or Fail). Used for the Survey agent's end-of-walk summary, spoken
// and saved, and for the Summary sheet in the Excel export.
import { answerSetFor, isItemIssue } from './answerSets.js';
import { categoriesOf, checklistOf, itemText, modulesOf } from './templateConfigShape.js';
import { conditionalLinesOn, shownChecklist } from './conditionalLines.js';
import { readTracking } from '../utils/markerTracking.js';

const activeChecklist = (category) => checklistOf(category)
  .map((item, index) => (typeof item === 'string' ? { id: `item-${index}`, text: item } : item))
  .filter((item) => item && item.archived !== true && item.id);

const nameKey = (category) => String(category?.name || 'Category').trim().toLowerCase();
const nameOf = (marker) => String(marker?.name || '').trim() || 'Unnamed item';
const statusOf = (i) => {
  if (i.trackingStatus === 'done') return 'done';
  if (i.total && i.answered === i.total) return 'done';
  if (i.trackingStatus === 'in-progress' || i.answered) return 'partly';
  return 'notStarted';
};
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

/**
 * markers: { id: marker }. itemIds: only these items (an end-of-walk
 * summary of what was worked on), or null for all. page: only items on
 * that page. Categories with no items in scope are left out; two of the same
 * name carry their Module's name too. rows: also
 * list each category's items ({ name, status, answered, total, issues }).
 */
export function summarizeSurvey({ template, markers, itemIds = null, page = null, rows = false, conditionalLines = conditionalLinesOn() } = {}) {
  const set = answerSetFor(template);
  const wanted = itemIds ? new Set(itemIds) : null;
  const byCategory = new Map();
  const timesNamed = new Map();
  for (const module of modulesOf(template)) {
    for (const category of categoriesOf(module)) {
      if (byCategory.has(category.id)) continue;
      byCategory.set(category.id, { category, moduleName: String(module?.name || '').trim(), checklist: activeChecklist(category), items: [] });
      timesNamed.set(nameKey(category), (timesNamed.get(nameKey(category)) || 0) + 1);
    }
  }
  // Two Modules can each have a "Door": say which one, as the Excel tabs do
  // ("Door - Final").
  const shownName = ({ category, moduleName }) => {
    const name = category.name || 'Category';
    return moduleName && timesNamed.get(nameKey(category)) > 1 ? `${name} - ${moduleName}` : name;
  };
  for (const [id, marker] of Object.entries(markers || {})) {
    if (!marker || (wanted && !wanted.has(id)) || (page != null && marker.pageNumber !== page)) continue;
    const group = byCategory.get(marker.categoryId);
    if (!group) continue;
    const responses = marker.checklistResponses || {};
    // A line its condition hides does not count, as on the card.
    const lines = shownChecklist(group.checklist, responses, { on: conditionalLines });
    const answered = lines.filter((c) => responses[c.id]?.selection);
    const issues = lines
      .filter((c) => isItemIssue(c, set, responses[c.id]?.selection))
      .map((c) => ({ text: itemText(c), answer: responses[c.id].selection }));
    const trackingStatus = readTracking(marker).status;
    group.items.push({ id, name: nameOf(marker), total: lines.length, answered: answered.length, trackingStatus, issues });
  }
  const categories = [...byCategory.values()]
    .filter((g) => g.items.length)
    .map((group) => {
      const { category, items } = group;
      items.sort(byName);
      return {
        id: category.id,
        name: shownName(group),
        items: items.length,
        done: items.filter((i) => statusOf(i) === 'done').length,
        partly: items.filter((i) => statusOf(i) === 'partly').length,
        notStarted: items.filter((i) => statusOf(i) === 'notStarted').length,
        issues: items.filter((i) => i.issues.length).map((i) => ({ id: i.id, name: i.name, lines: i.issues })),
        ...(rows ? { rows: items.map((i) => ({ ...i, status: statusOf(i) })) } : {}),
      };
    });
  const sum = (key) => categories.reduce((n, c) => n + c[key], 0);
  return {
    categories,
    totals: {
      items: sum('items'),
      done: sum('done'),
      partly: sum('partly'),
      notStarted: sum('notStarted'),
      withIssues: categories.reduce((n, c) => n + c.issues.length, 0),
    },
  };
}

/** The summary as plain text, to save or share. */
export function summaryText(summary, { title = 'Survey summary', when = new Date() } = {}) {
  const lines = [title, when.toLocaleString(), ''];
  const t = summary.totals;
  lines.push(`${t.items} item${t.items === 1 ? '' : 's'}: ${t.done} done, ${t.partly} partly done, ${t.notStarted} not started, ${t.withIssues} with issues.`);
  for (const c of summary.categories) {
    lines.push('', `${c.name}: ${c.items} item${c.items === 1 ? '' : 's'}, ${c.done} done, ${c.partly} partly done, ${c.notStarted} not started.`);
    for (const issue of c.issues) {
      lines.push(`  ${issue.name}: ${issue.lines.map((l) => `${l.text} = ${l.answer}`).join('; ')}`);
    }
  }
  return lines.join('\n');
}
