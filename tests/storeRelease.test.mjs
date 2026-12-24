import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { androidProblems, iosProblems, pageProblems } from '../scripts/check-store-build.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const manifest = (extra = '', target = 36) => `<manifest package="com.kalvoe.survey" android:versionCode="4200">
<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="${target}"/>
<uses-permission android:name="android.permission.CAMERA"/>
<uses-permission android:name="com.kalvoe.survey.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"/>${extra}</manifest>`;

test('a good Google Play bundle passes; an old target or a stray permission does not', () => {
  assert.deepEqual(androidProblems(manifest()), []);
  assert.match(androidProblems(manifest('', 35)).join(), /targets Android 35/);
  assert.match(androidProblems(manifest('<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>')).join(), /ACCESS_FINE_LOCATION/);
});

const info = {
  CFBundleIdentifier: 'com.kalvoe.survey', CFBundleVersion: '4200', DTPlatformVersion: '26.1', ITSAppUsesNonExemptEncryption: false,
  NSCameraUsageDescription: 'Survey uses the camera.', NSMicrophoneUsageDescription: 'Survey uses the microphone.',
  NSPhotoLibraryUsageDescription: 'Survey lets you pick photos.', NSSpeechRecognitionUsageDescription: 'Survey turns speech into text.',
};

test('a good App Store build passes; an old kit or a background mode does not', () => {
  assert.deepEqual(iosProblems(info), []);
  assert.match(iosProblems({ ...info, DTPlatformVersion: '18.5' }).join(), /iOS 18\.5 kit/);
  assert.match(iosProblems({ ...info, UIBackgroundModes: ['audio'] }).join(), /background/);
});

test('a store build carries its own pages', () => {
  assert.deepEqual(pageProblems(['base/assets/public/index.html'], { appId: 'com.kalvoe.survey' }), []);
  assert.match(pageProblems(['public/index.html'], { server: { url: 'http://192.168.1.2:5173' } }).join(), /192\.168/);
  assert.match(pageProblems([], {}).join(), /aren't inside/);
});

// The stores cut or refuse text over these lengths.
const LIMITS = {
  'en-US/name.txt': 30,
  'en-US/subtitle.txt': 30,
  'en-US/keywords.txt': 100,
  'en-US/promotional_text.txt': 170,
  'en-US/description.txt': 4000,
  'android/en-US/title.txt': 30,
  'android/en-US/short_description.txt': 80,
  'android/en-US/full_description.txt': 4000,
  'android/en-US/changelogs/default.txt': 500,
};

test('the store listing fits, names no price and no other store', () => {
  for (const [file, limit] of Object.entries(LIMITS)) {
    const text = read(`fastlane/metadata/${file}`).trim();
    assert.ok(text.length > 0 && text.length <= limit, `${file} has ${text.length} characters, the limit is ${limit}`);
    assert.doesNotMatch(text, /\$|\bPro\b|upgrade|price|surveytool\.app/i, file);
    // Apple turns down a listing that names Android, and Google one that names iPhone.
    assert.doesNotMatch(text, file.startsWith('android/') ? /iphone|ipad|app store/i : /android|google play/i, file);
  }
});
