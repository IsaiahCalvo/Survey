import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mendSoundBytes, seekableSound } from '../src/utils/seekableSound.js';
import { __setSurveyMediaClientForTests, uploadSurveyMedia } from '../src/services/surveyMediaService.js';

const OPEN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const block = (flags) => [0xa3, 0x86, 0x81, 0x00, 0x00, flags, 0x55, 0x66];
// As Firefox writes one: an empty seek list, a length of 0, blocks with no
// "can start here" mark, everything of a size not known yet.
const firefox = ({ flags = 0x00, length = [0, 0, 0, 0, 0, 0, 0, 0] } = {}) => new Uint8Array([
  0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x00,
  0x18, 0x53, 0x80, 0x67, ...OPEN,
  0x11, 0x4d, 0x9b, 0x74, 0x01, 0, 0, 0, 0, 0, 0, 0,
  0x15, 0x49, 0xa9, 0x66, 0x92, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40, 0x44, 0x89, 0x88, ...length,
  0x1f, 0x43, 0xb6, 0x75, ...OPEN, 0xe7, 0x81, 0x00, ...block(flags), ...block(flags),
  0x1f, 0x43, 0xb6, 0x75, ...OPEN, 0xe7, 0x81, 0x14, ...block(flags),
]);
const count = (bytes, find) => Buffer.from(bytes).toString('hex').split(Buffer.from(find).toString('hex')).length - 1;

describe('a sound recording made in Firefox', () => {
  it('can be moved about in: every block can be started from, and no length of 0', () => {
    const bytes = firefox();
    const size = bytes.length;
    assert.equal(mendSoundBytes(bytes), true);
    assert.equal(bytes.length, size);
    assert.equal(count(bytes, block(0x80)), 3);
    assert.equal(count(bytes, [0x44, 0x89]), 0);
    assert.equal(count(bytes, [0xec, 0x89, 0x00]), 1);
    assert.equal(mendSoundBytes(bytes), false, 'nothing left to do');
  });

  it('keeps its name, its type and a take cut off in the middle of a block', async () => {
    const cut = firefox().slice(0, -3);
    const file = new File([cut], 'Audio 1.webm', { type: 'audio/webm' });
    const mended = await seekableSound(file);
    assert.equal(mended.name, 'Audio 1.webm');
    assert.equal(mended.type, 'audio/webm');
    assert.equal(mended.size, file.size);
    assert.equal(count(new Uint8Array(await mended.arrayBuffer()), block(0x80)), 2);
  });

  it('leaves every other file alone', async () => {
    const chrome = new Blob([firefox({ flags: 0x80, length: [0x40, 0xd0, 0, 0, 0, 0, 0, 0] })], { type: 'audio/webm' });
    assert.equal(await seekableSound(chrome), chrome);
    const phone = new Blob([firefox()], { type: 'audio/mp4' });
    assert.equal(await seekableSound(phone), phone);
    const junk = new Blob([new Uint8Array(40).fill(7)], { type: 'audio/webm' });
    assert.equal(await seekableSound(junk), junk);
    const unreadable = { type: 'audio/webm', arrayBuffer: () => Promise.reject(new Error('gone')) };
    assert.equal(await seekableSound(unreadable), unreadable);
  });

  it('goes up put right, from a Survey Marker', async () => {
    let sent;
    __setSurveyMediaClientForTests({
      storage: { from: () => ({ upload: async (path, body) => { sent = body; return { data: { path }, error: null }; } }) },
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }), getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    });
    try {
      await uploadSurveyMedia({
        documentId: '11111111-1111-4111-8111-111111111111', markerId: 'm1', kind: 'audio',
        file: new File([firefox()], 'Audio 1.webm', { type: 'audio/webm' }),
      });
    } finally { __setSurveyMediaClientForTests(null); }
    assert.equal(count(new Uint8Array(await sent.arrayBuffer()), block(0x80)), 3);
  });
});
