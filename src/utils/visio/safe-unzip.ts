import { Unzip, UnzipInflate, unzipSync } from "fflate";

// Bound how much compressed input the inflater can expand before calling ondata.
const INPUT_CHUNK_BYTES = 4 * 1024;
const MAX_ENTRIES = 1000;
const MAX_UNCOMPRESSED_BYTES = 150 * 1024 * 1024;

export class ArchiveLimitError extends Error {}

function checkEntryPath(name: string) {
  const path = name.replace(/\/$/, "");
  if (/[\\%:?#\x00-\x1f]/.test(path) || path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Invalid Visio package entry path.");
  }
}

/** Check the ZIP directory first, then enforce the same budget on streamed output. */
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
      checkEntryPath(file.name);
      names.add(file.name);
      return false;
    },
  });
  const files: Record<string, Uint8Array> = Object.create(null);
  let actualBytes = 0;
  let pending = names.size;
  const unzip = new Unzip((file) => {
    checkEntryPath(file.name);
    if (!names.delete(file.name)) throw new Error("ZIP entries do not match the directory.");
    const keep = include(file.name);
    const chunks: Uint8Array[] = [];
    let entryBytes = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      entryBytes += chunk.byteLength;
      actualBytes += chunk.byteLength;
      if (entryBytes > maxBytes || actualBytes > maxBytes) throw sizeError();
      if (keep && chunk.byteLength) chunks.push(chunk);
      if (!final) return;
      pending--;
      if (!keep) return;

      const output = new Uint8Array(entryBytes);
      let offset = 0;
      for (const part of chunks) {
        output.set(part, offset);
        offset += part.byteLength;
      }
      files[file.name] = output;
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let offset = 0; offset < bytes.length && pending; offset += INPUT_CHUNK_BYTES) {
    const end = offset + INPUT_CHUNK_BYTES;
    unzip.push(bytes.subarray(offset, end), end >= bytes.length);
  }
  if (pending) throw new Error("ZIP entries do not match the directory.");
  return files;
}
