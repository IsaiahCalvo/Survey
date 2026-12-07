// Fixed job the construction phrase set pretends is open. Notes-only.
// Mirrors tests/surveyAgentOffline.test.mjs plus extra tags used on site.

export const TEMPLATE = {
  name: 'Security',
  answerSet: [
    { value: 'Y', tone: 'good' },
    { value: 'N', tone: 'bad' },
    { value: 'N/A', tone: 'neutral' },
  ],
  entities: [
    { id: 'ent-installed', name: 'Installed' },
    { id: 'ent-commissioned', name: 'Commissioned' },
  ],
  modules: [{
    id: 'mod-1',
    name: 'Installation',
    categories: [{
      id: 'cat-door',
      name: 'Door',
      checklist: [
        { id: 'chk-cable', text: 'Cables pulled' },
        { id: 'chk-reader', text: 'Card reader installed' },
        { id: 'chk-lock', text: 'Lock installed' },
        { id: 'chk-power', text: 'Power at the door' },
        { id: 'chk-damage', text: 'No damage' },
        { id: 'chk-count', text: 'Screws', kind: 'number' },
      ],
    }, {
      id: 'cat-cam',
      name: 'Cameras',
      checklist: [
        { id: 'chk-mounted', text: 'Mounted' },
        { id: 'chk-cam-cable', text: 'Cable pulled' },
      ],
    }, {
      id: 'cat-ap',
      name: 'Access points',
      checklist: [{ id: 'chk-ap-mounted', text: 'Mounted' }, { id: 'chk-ap-cable', text: 'Cable pulled' }],
    }, {
      id: 'cat-fa',
      name: 'Fire alarm',
      checklist: [{ id: 'chk-horn', text: 'Horn strobe' }],
    }, {
      id: 'cat-sd',
      name: 'Smoke detector',
      checklist: [{ id: 'chk-tested', text: 'Tested' }],
    }, {
      id: 'cat-vav',
      name: 'VAV',
      checklist: [{ id: 'chk-vav', text: 'Balanced' }],
    }],
  }, {
    id: 'mod-2',
    name: 'Commissioning',
    categories: [{
      id: 'cat-door-2',
      name: 'Door',
      checklist: [{ id: 'chk-online', text: 'Reader online' }],
    }],
  }],
};

export const MARKERS = {
  m117: { name: 'D-117', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: 'Existing.' } },
  m118: { name: 'D-118', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  m119: { name: 'D-119', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  m42: { name: 'Door 4.2', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  r1409: { name: '310H-R1409', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} },
  c12: { name: 'CAM-12', moduleId: 'mod-1', categoryId: 'cat-cam', checklistResponses: {} },
  c5: { name: 'CAM-5', moduleId: 'mod-1', categoryId: 'cat-cam', checklistResponses: {} },
  ap3: { name: 'AP-3', moduleId: 'mod-1', categoryId: 'cat-ap', checklistResponses: {} },
  fa204: { name: 'FA-204', moduleId: 'mod-1', categoryId: 'cat-fa', checklistResponses: {} },
  sd304: { name: 'SD-3-04', moduleId: 'mod-1', categoryId: 'cat-sd', checklistResponses: {} },
  vav12: { name: 'VAV-12', moduleId: 'mod-1', categoryId: 'cat-vav', checklistResponses: {} },
  c117: { name: 'D-117', moduleId: 'mod-2', categoryId: 'cat-door-2', checklistResponses: {} },
};

export function makeBridge() {
  const markers = structuredClone(MARKERS);
  return {
    template: TEMPLATE,
    markers,
    documentId: 'doc-audit',
    canEdit: true,
    selectedMarkerId: null,
    currentModuleId: 'mod-1',
    setAnswers() {},
    setEntity() {},
    updateNote() {},
    restoreMarker() {},
    showMarker() {},
  };
}

export const ITEM_NAMES = Object.values(MARKERS).map((m) => m.name);
export const ITEM_BY_NAME = Object.fromEntries(
  Object.entries(MARKERS).map(([id, m]) => [m.name, { id, ...m }]),
);
