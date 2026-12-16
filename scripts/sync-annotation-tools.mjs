// Run from Survey with sibling Plot and Walkthru checkouts. CI builds each repo independently.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = await readFile(new URL('../src/suite/annotationTools.js', import.meta.url), 'utf8');
const root = fileURLToPath(new URL('../../', import.meta.url));
for (const path of ['Walkthru/packages/shared/src/annotationTools.ts', 'Plot/src/document/annotationTools.ts']) {
  const target = resolve(root, path);
  if (process.argv.includes('--check')) {
    if (await readFile(target, 'utf8') !== source) throw new Error('Update ' + target);
  } else {
    await writeFile(target, source);
  }
}
