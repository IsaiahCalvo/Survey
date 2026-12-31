// The words of a text file. A plain file does not say how its letters were
// written: a mark at the start (Excel and Notepad put one) tells, else it is
// UTF-8 if it reads as UTF-8, else the letters older Windows programs write.
// Read as UTF-8 alone, "Café" from Excel in Europe came in as "Caf�".
export function textOfBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
