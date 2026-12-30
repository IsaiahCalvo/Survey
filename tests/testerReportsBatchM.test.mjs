// Tester reports, batch M (Nov 30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('#1888: Create project runs once, even on a double-click or Enter twice', () => {
  const src = read('src/Dashboard.jsx');
  assert.match(src, /const createProjectInFlightRef = useRef\(false\);/);
  const start = src.indexOf('const handleConfirmCreateProject = async () => {');
  const body = src.slice(start, src.indexOf('const createProjectOnce', start));
  // The guard is the first line, before the name check awaits a refetch.
  assert.match(body, /=> \{\n\s*if \(createProjectInFlightRef\.current\) return;/);
  assert.match(body, /createProjectInFlightRef\.current = true;\n\s*setUploadInFlight\(true\);/);
  assert.match(body, /finally \{\n\s*createProjectInFlightRef\.current = false;\n\s*setUploadInFlight\(false\);/);
});

test('#1889: a stale tab cannot silently write over a project rename', () => {
  const db = read('src/hooks/useDatabase.js');
  assert.match(db, /const updateProject = async \(id, updates, \{ expectedName \} = \{\}\) => \{/);
  assert.match(db, /query = query\.eq\('name', expectedName\)/);
  assert.match(db, /changed\.code = 'PROJECT_NAME_CHANGED';/);
  const dash = read('src/Dashboard.jsx');
  assert.match(dash, /\{ expectedName: project\.name \}/);
  assert.match(dash, /err\?\.code === 'PROJECT_NAME_CHANGED'/);
  assert.match(dash, /notifyLibraryChangedInOtherTabs\(\);\n\s*(?:\/\/.*\n\s*)?void refetchProjects\(\)/);
});

test('#1889: a rename in one tab makes the other tabs read their lists again', async () => {
  const channels = [];
  class FakeChannel {
    constructor(name) { this.name = name; this.onmessage = null; channels.push(this); }
    postMessage(data) {
      for (const other of channels) {
        if (other !== this && other.name === this.name) other.onmessage?.({ data });
      }
    }
  }
  const saved = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = FakeChannel;
  try {
    const bus = await import(`../src/hooks/libraryChangeBus.js?tab=${Date.now()}`);
    let refreshed = 0;
    bus.subscribeLibraryChange(() => { refreshed += 1; });
    // Another tab of the same browser announces a rename.
    const otherTab = new FakeChannel('survey-library-change');
    otherTab.postMessage({ at: 1 });
    assert.equal(refreshed, 1);
    // This tab's own announcement does not refresh itself.
    bus.notifyLibraryChangedInOtherTabs();
    assert.equal(refreshed, 1);
  } finally {
    globalThis.BroadcastChannel = saved;
  }
});
