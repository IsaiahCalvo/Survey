// Saves a file the web screens made (a PDF, an Excel report, a photo). A web
// view can't download, so the page sends the file in pieces
// (src/mobile/expoShellFiles.js in the web app). They are written to the
// phone's cache as they come; then the share sheet opens (Save to Files,
// AirDrop, Print, Mail). Same as Walkthru's shellFiles.ts.
import { Platform, Share } from 'react-native';
import * as files from 'expo-file-system/legacy';
import { createShellFileSaver } from './nativeShellProtocol.js';

const phoneFileStore = {
  async create(name) {
    if (!files.cacheDirectory) throw new Error('No room to save on this phone.');
    // Its own folder, so the share sheet shows the file's real name.
    const folder = `${files.cacheDirectory}shell-file-${Date.now()}/`;
    await files.makeDirectoryAsync(folder, { intermediates: true });
    const uri = folder + encodeURIComponent(name);
    await files.writeAsStringAsync(uri, '');
    return uri;
  },
  append: (uri, base64) => files.writeAsStringAsync(uri, base64, { encoding: files.EncodingType.Base64, append: true }),
  async present(uri, name, mime) {
    if (Platform.OS === 'ios') {
      await Share.share({ url: uri, title: name });
      return;
    }
    // React Native's Android share sheet takes text only: pick a folder. It
    // starts in Documents: Android refuses the phone's top folder and Download.
    const saf = files.StorageAccessFramework;
    const picked = await saf.requestDirectoryPermissionsAsync(saf.getUriForDirectoryInRoot('Documents'));
    if (!picked.granted) return;
    const target = await saf.createFileAsync(picked.directoryUri, name.replace(/\.[a-z0-9]{1,8}$/i, ''), mime || 'application/octet-stream');
    const data = await files.readAsStringAsync(uri, { encoding: files.EncodingType.Base64 });
    await saf.writeAsStringAsync(target, data, { encoding: files.EncodingType.Base64 });
  },
  remove: (uri) => files.deleteAsync(uri.slice(0, uri.lastIndexOf('/') + 1), { idempotent: true }),
};

export const createPhoneFileSaver = (answer) => createShellFileSaver(answer, phoneFileStore);
