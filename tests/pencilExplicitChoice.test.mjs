import assert from 'node:assert/strict';
import test from 'node:test';
const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', { value: null, configurable: true });
test.after(() => previous ? Object.defineProperty(globalThis, 'localStorage', previous) : delete globalThis.localStorage);

const {
  __resetPencilModeForTests, getPencilModeState, notePenSeen, setDrawMode,
} = await import('../src/utils/pencilMode.js');

for (const blocked of [false, true]) {
  test('an explicit Touch pick survives the first pen press with storage ' + (blocked ? 'blocked' : 'enabled'), () => {
    const saved = new Map();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem(key) { return saved.get(key) ?? null; },
      setItem(key, value) {
        if (blocked) throw new Error('Blocked');
        saved.set(key, value);
      },
    } });
    __resetPencilModeForTests();
    setDrawMode('touch');
    if (!blocked) {
      assert.equal(saved.get('surveyDrawMode'), 'touch');
      __resetPencilModeForTests();
    }
    notePenSeen({ onPage: true });
    assert.equal(getPencilModeState().drawMode, 'touch');
    assert.equal(getPencilModeState().penSeen, true);
  });
}

test('the storage getter itself can throw in a private webview', async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('Unavailable', 'SecurityError'); },
  });
  const preferences = await import('../src/utils/pencilMode.js?privateWindow');
  preferences.notePenSeen({ onPage: true });
  assert.equal(preferences.getPencilModeState().drawMode, 'pen');
  preferences.setDrawMode('touch');
  assert.equal(preferences.getPencilModeState().drawMode, 'touch');
});
