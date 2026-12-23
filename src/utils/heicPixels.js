// HEIC bytes -> pixels, with libheif (LGPL-3.0). It is used as npm ships it,
// never edited, and only the photo worker loads it, on the first HEIC photo.
// Its credit and license: public/licenses/libheif.txt.
let ready = null;

async function loadLibheif() {
  const [{ default: create }, { default: wasmUrl }] = await Promise.all([
    import('libheif-js/libheif-wasm/libheif.js'),
    import('libheif-js/libheif-wasm/libheif.wasm?url'),
  ]);
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('The photo reader could not load.');
  return create({ wasmBinary: await response.arrayBuffer() });
}

/** libheif applies the photo's own turn, so the pixels come out upright. */
export async function pixelsFrom(libheif, bytes) {
  const images = new libheif.HeifDecoder().decode(bytes);
  const image = images?.find((entry) => entry.is_primary?.()) || images?.[0];
  if (!image) throw new Error('Not a readable HEIC photo.');
  try {
    const width = image.get_width();
    const height = image.get_height();
    const target = { data: new Uint8ClampedArray(width * height * 4), width, height };
    const shown = await new Promise((resolve) => { image.display(target, resolve); });
    if (!shown) throw new Error('Not a readable HEIC photo.');
    return { width, height, pixels: target.data };
  } finally {
    for (const entry of images) entry.free?.();
  }
}

export async function decodeHeicPixels(bytes) {
  // A failed load (no signal) is tried again next time.
  ready ||= loadLibheif().catch((error) => { ready = null; throw error; });
  return pixelsFrom(await ready, bytes);
}
