import { unzipSync } from "fflate";

const MAX_ENTRIES = 1000;
const MAX_UNCOMPRESSED_BYTES = 150 * 1024 * 1024;

export class ArchiveLimitError extends Error {}

/** Check the whole ZIP directory before allocating any entry output. */
export function safeUnzip(
  bytes: Uint8Array,
  include: (name: string) => boolean = () => true,
  maxBytes = MAX_UNCOMPRESSED_BYTES,
): Record<string, Uint8Array> {
  const sizeError = () => new ArchiveLimitError(
    `This ZIP expands to more than ${maxBytes === MAX_UNCOMPRESSED_BYTES ? "150 MiB" : `${maxBytes} bytes`}.`,
  );
  let count = 0;
  let declaredBytes = 0;
  const names = new Set<string>();
  unzipSync(bytes, {
    filter(file) {
      if (++count > MAX_ENTRIES) throw new ArchiveLimitError("This ZIP has more than 1,000 files.");
      // Stored entries are copied using the compressed size.
      declaredBytes += Math.max(file.originalSize, file.compression === 0 ? file.size : 0);
      if (declaredBytes > maxBytes) throw sizeError();
      if (names.has(file.name)) throw new Error("This ZIP contains duplicate file names.");
      names.add(file.name);
      return false;
    },
  });
  const files = unzipSync(bytes, { filter: (file) => include(file.name) });
  let actualBytes = 0;
  for (const file of Object.values(files)) actualBytes += file.byteLength;
  if (actualBytes > maxBytes) throw sizeError();
  return files;
}
