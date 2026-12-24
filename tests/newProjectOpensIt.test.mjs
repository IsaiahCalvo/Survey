import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const tree = read('home/ProjectsFolderTree.jsx');

test('#1601: the create result reaches the project list and its import actions', () => {
  const dashboard = read('Dashboard.jsx');
  assert.match(dashboard, /const project = await \(offline \? persistProjectHere : persistProject\)\(trimmedProjectName, projectFiles, outcome\);\s*setCreatedProjectId\(project.id\)/);
  for (const source of [dashboard, read('home/SurveyHub.jsx')]) {
    assert.match(source, /createdProjectId=\{createdProjectId\}/);
  }
  assert.match(tree, /onAddFromJobFile\(open\)/);
  assert.match(tree, /onAddFromWalkthru\(open\)/i);
});

test('#1601: only the project returned by creation opens, even if another arrives first', () => {
  const body = tree.match(/\/\/ Wait for the created project[^\n]+\n  useEffect\(\(\) => \{([\s\S]*?)\n  \},/)[1];
  const openCreated = new Function('createdProjectId', 'localProjects', 'setSearch', 'setShowClosed',
    'setOpenId', 'isPhoneLayout', 'setMobileDrillOpenId', 'onCreatedProjectOpened', body);
  const calls = [];
  const track = (name) => (value) => calls.push([name, value]);
  const run = (id, projects) => openCreated(id, projects, track('search'), track('closed'),
    track('desktop'), () => true, track('phone'), (update) => track('consume')(update(id)));

  const projects = [{ id: 'old' }, { id: 'unrelated' }];
  run(null, projects);
  run('new', projects);
  assert.deepEqual(calls, []);
  run('new', [...projects, { id: 'new' }]);
  assert.deepEqual(calls, [
    ['search', ''], ['closed', false], ['desktop', 'new'], ['phone', 'new'], ['consume', null],
  ]);
});
