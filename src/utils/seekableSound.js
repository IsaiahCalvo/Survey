/* Firefox writes a sound recording that no browser can move about in
 * (KAL-1048). It gives the length as 0, so Firefox shows no length and never
 * lands on a new spot. It also leaves out the mark that says a sound block can
 * be started from, so Chrome gives up on the whole file with "demuxer seek
 * failed" at the first jump. Both are single bytes in the finished file, so the
 * file is put right without writing it anew and its size stays the same.
 * Any other file, or one this can't read to the end, comes back untouched:
 * a take is never lost to this. */
const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const CLUSTER = 0x1f43b675;
const LENGTH = 0x4489;
const BLOCK = 0xa3;
const START_HERE = 0x80;

const numberWidth = (byte) => (byte ? Math.clz32(byte) - 23 : 9);

/* The element that starts at `at`: its name, where its content starts and how
 * long that is (null: not said, as in a file written while it recorded). */
function elementAt(bytes, at) {
  const nameWidth = numberWidth(bytes[at]);
  if (nameWidth > 4 || at + nameWidth >= bytes.length) return null;
  const sizeAt = at + nameWidth;
  const sizeWidth = numberWidth(bytes[sizeAt]);
  if (sizeWidth > 8 || sizeAt + sizeWidth > bytes.length) return null;
  let name = 0;
  for (let i = at; i < sizeAt; i += 1) name = name * 256 + bytes[i];
  let size = bytes[sizeAt] & (0xff >> sizeWidth);
  let open = size === (0xff >> sizeWidth);
  for (let i = 1; i < sizeWidth; i += 1) {
    const byte = bytes[sizeAt + i];
    open = open && byte === 0xff;
    size = size * 256 + byte;
  }
  return { name, start: sizeAt + sizeWidth, size: open ? null : size };
}

/* Puts `bytes` right in place. True when something changed. */
export function mendSoundBytes(bytes) {
  const changes = [];
  let at = 0;
  if (elementAt(bytes, 0)?.name !== EBML) return false;
  while (at < bytes.length) {
    const element = elementAt(bytes, at);
    // A take cut off by a crash can end inside an element: keep what was read.
    if (!element) break;
    const { name, start, size } = element;
    if (name === SEGMENT || name === CLUSTER || name === INFO) { at = start; continue; }
    if (size === null) return false;
    if (name === LENGTH && size === 8 && start + 8 <= bytes.length
      && bytes.subarray(start, start + 8).every((byte) => byte === 0)) {
      changes.push([at, 0xec], [at + 1, 0x80 | (start + 8 - at - 2)]);
      for (let i = at + 2; i < start; i += 1) changes.push([i, 0]);
    } else if (name === BLOCK) {
      const flags = start + numberWidth(bytes[start]) + 2;
      if (flags >= bytes.length) break;
      if (!(bytes[flags] & START_HERE)) changes.push([flags, bytes[flags] | START_HERE]);
    }
    at = start + size;
  }
  for (const [spot, byte] of changes) bytes[spot] = byte;
  return changes.length > 0;
}

/* The same recording, one that can be moved about in. */
export async function seekableSound(sound) {
  try {
    if (!/^audio\/webm/i.test(sound.type)) return sound;
    const bytes = new Uint8Array(await sound.arrayBuffer());
    if (!mendSoundBytes(bytes)) return sound;
    return typeof File !== 'undefined' && sound instanceof File
      ? new File([bytes], sound.name, { type: sound.type, lastModified: sound.lastModified })
      : new Blob([bytes], { type: sound.type });
  } catch {
    return sound;
  }
}
