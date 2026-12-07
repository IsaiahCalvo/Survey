import {
  checkFileExists,
  checkFileExistsInDrive,
  uploadExcelFile,
  uploadFileContentById,
  uploadFileToDrive,
} from './excelGraphService.js';

export function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export async function checkOfficeDestination(graph, { folder, fileName }) {
  return folder.driveId
    ? checkFileExistsInDrive(graph, folder.driveId, folder.folderId || 'root', fileName)
    : checkFileExists(graph, folder.folderPath, fileName);
}

export async function saveOfficeExport(graph, { folder, fileName }, { bytes, contentType }, { existing, copy = false } = {}) {
  if (existing) {
    if (!existing.isFile || !existing.fileId || !existing.eTag) {
      throw new Error('Survey could not safely overwrite that item. Choose Save as copy.');
    }
    return uploadFileContentById(graph, existing.fileId, bytes, {
      driveId: folder.driveId,
      ifMatch: existing.eTag,
      contentType,
    });
  }
  const options = { conflictBehavior: copy ? 'rename' : 'fail', contentType };
  if (folder.driveId) {
    return uploadFileToDrive(graph, folder.driveId, folder.folderId || 'root', fileName, bytes, options);
  }
  const path = `${folder.folderPath === '/' ? '' : folder.folderPath}/${fileName}`;
  return uploadExcelFile(graph, path, bytes, options);
}
