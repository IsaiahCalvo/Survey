// A minimal ZIP writer. Entries are stored, not deflated: PDFs, JPGs and PNGs
// are already compressed, so deflating again would cost time for ~nothing.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// prev: the CRC of the bytes before these, to checksum a file in pieces.
export function crc32(bytes, prev = 0) {
  let c = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// The archive as a list of pieces. An entry is { name, bytes: Uint8Array } or,
// for one already handed to the browser, { name, blob, size, crc }.
function zipParts(files, now) {
  const enc = new TextEncoder();
  const { time, date } = dosTime(now);
  const chunks = [];
  const central = [];
  let offset = 0;
  // Some extractors silently replace same-named entries. Repeated split
  // ranges and batch inputs can also clash with a generated " (2)" suffix.
  const counts = new Map();
  for (const f of files) {
    let filename = f.name;
    const key = filename.toLowerCase();
    let n = counts.get(key) || 1;
    if (counts.has(key)) {
      do {
        n += 1;
        filename = f.name.replace(/(\.[^./]+)?$/, ` (${n})$1`);
      } while (counts.has(filename.toLowerCase()));
      counts.set(filename.toLowerCase(), 1);
    }
    counts.set(key, n);
    const name = enc.encode(filename);
    const crc = f.blob ? f.crc : crc32(f.bytes);
    const size = f.blob ? f.size : f.bytes.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint16(8, 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, f.blob || f.bytes);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return [...chunks, ...central, new Uint8Array(end.buffer)];
}

// files: [{ name, bytes: Uint8Array }] -> Uint8Array of the whole archive.
export function makeZip(files, now = new Date()) {
  const all = zipParts(files, now);
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

// The same archive as a Blob, built from the entries without copying them
// into one buffer, so a ZIP of big pictures never sits in the page twice.
export function makeZipBlob(files, now = new Date()) {
  return new Blob(zipParts(files, now), { type: 'application/zip' });
}
