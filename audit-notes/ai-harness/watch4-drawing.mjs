// Shared fake Survey drawing for watch-4 $0 Talk probes.
export const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y', tone: 'good' }, { value: 'N', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  entities: [{ id: 'ent-installed', name: 'Installed' }, { id: 'ent-commissioned', name: 'Commissioned' }],
  modules: [{
    id: 'mod-1',
    name: 'Installation',
    categories: [
      {
        id: 'cat-door',
        name: 'Door',
        checklist: [
          { id: 'chk-cable', text: 'Cables pulled' },
          { id: 'chk-reader', text: 'Card reader installed' },
          { id: 'chk-lock', text: 'Lock installed' },
          { id: 'chk-power', text: 'Power at the door' },
          { id: 'chk-damage', text: 'No damage' },
        ],
      },
      {
        id: 'cat-cam',
        name: 'Cameras',
        checklist: [
          { id: 'chk-mounted', text: 'Mounted' },
          { id: 'chk-aim', text: 'Aimed' },
        ],
      },
      {
        id: 'cat-vav',
        name: 'VAV',
        checklist: [{ id: 'chk-noise', text: 'No unusual noise' }],
      },
    ],
  }],
};

export function fakeBridge() {
  let lastChanges = [];
  const markers = {
    m117: { name: 'D-117', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m118: { name: 'D-118', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m119: { name: 'D-119', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m120: { name: 'D-120', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m42: { name: 'Door 4.2', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    r1409: { name: '310H-R1409', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    cam214: { name: 'CAM-2-14', moduleId: 'mod-1', categoryId: 'cat-cam', checklistResponses: {}, note: { text: '' } },
    vav12: { name: 'VAV-12', moduleId: 'mod-1', categoryId: 'cat-vav', checklistResponses: {}, note: { text: '' } },
  };
  return {
    template: TEMPLATE,
    markers,
    documentId: 'doc-e',
    projectId: 'proj-e',
    canEdit: true,
    selectedMarkerId: 'm117',
    currentModuleId: 'mod-1',
    getCurrentPage: () => 2,
    getPageSize: () => ({ width: 612, height: 792 }),
    setAnswers(id, answers) {
      const responses = { ...markers[id].checklistResponses };
      for (const a of answers) responses[a.checklistItemId] = { selection: a.value };
      markers[id] = { ...markers[id], checklistResponses: responses };
    },
    setEntity(id, entityId) {
      markers[id] = { ...markers[id], entityId };
    },
    updateNote(id, updater) {
      markers[id] = { ...markers[id], note: updater(markers[id].note || {}) };
    },
    restoreMarker(id, snap) {
      markers[id] = { ...markers[id], ...snap };
    },
    showMarker() {},
    _undo() {
      if (!lastChanges.length) return null;
      return { reverted: lastChanges.pop().length };
    },
  };
}
