import * as pdfLib from 'pdf-lib';
import { keepOwnPictures } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';

/** Every page of a file that lost pages keeps only its own pictures; the list they shared through the page tree goes too. */
export function keepOwnPicturesEverywhere(doc) {
  const pages = doc.getPages();
  for (const page of pages) keepOwnPictures(pdfLib, doc, page);
  const resources = pdfLib.PDFName.of('Resources');
  if (!pages.every((page) => page.node.has(resources))) return;
  for (const page of pages) {
    for (let node = page.node.Parent(); node; node = node.Parent()) node.delete(resources);
  }
}
