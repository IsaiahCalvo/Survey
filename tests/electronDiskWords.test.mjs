// Desktop app: a file that could not be written is said in plain words, never
// as Electron's "Error invoking remote method … ENOENT …".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/preload.js', import.meta.url), 'utf8');
const saveWith = (message) => {
  let api;
  const electron = {
    contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
    ipcRenderer: { on() {}, invoke: async () => { if (message) throw new Error(message); return { canceled: false }; } },
  };
  vm.runInNewContext(source, { require: () => electron, process: { env: {} }, console, Promise, Error });
  return api.saveFile({});
};

test('a failed save says why in plain words', async () => {
  const words = { ENOENT: /folder can’t be found/, EACCES: /can’t write that file/, EBUSY: /open in another program/, ENOSPC: /disk is full/, EIO: /couldn’t be written/ };
  for (const [code, expected] of Object.entries(words)) {
    await assert.rejects(saveWith(`Error invoking remote method 'dialog:saveFile': Error: ${code}: x, open '/a/b.tmp'`), (error) => {
      assert.match(error.message, expected);
      assert.doesNotMatch(error.message, /remote method|\/a\/b|E[A-Z]{3,}/);
      return true;
    });
  }
  assert.equal((await saveWith(null)).canceled, false);
});
