import test from 'node:test';
import assert from 'node:assert/strict';
import { canOpenSharedWalk } from '../src/utils/collaborativeSpaceAccess.js';

const templates = [{ id: 't1', name: 'Walk', modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Camera' }] }] }];
const markers = { a: { id: 'a', templateId: 't1', moduleId: 'm1', categoryId: 'c1' } };
const base = { documentOwnerId: 'owner', viewerId: 'guest', documentRole: 'editor', markers, templates };

test('#2226 an invited editor opens the walk that is already on the drawing', () => {
  assert.equal(canOpenSharedWalk(base), true);
});

test('#2226 everything else still needs Pro', () => {
  assert.equal(canOpenSharedWalk({ ...base, markers: {} }), false, 'no walk on it yet');
  assert.equal(canOpenSharedWalk({ ...base, viewerId: 'owner' }), false, 'their own drawing');
  assert.equal(canOpenSharedWalk({ ...base, documentRole: 'viewer' }), false, 'view only');
  assert.equal(canOpenSharedWalk({ ...base, templates: [] }), false, 'the template is not theirs to see');
  assert.equal(canOpenSharedWalk({ ...base, documentOwnerId: null }), false, 'a file on this device');
});
