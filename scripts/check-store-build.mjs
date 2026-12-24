#!/usr/bin/env node
// Checks a store build before anyone uploads it (.github/workflows/store-build.yml):
// the right app, a system version the store takes, words for every permission,
// nothing the app never uses, and the app's own pages inside.
//
//   node scripts/check-store-build.mjs android <manifest.xml> <app-release.aab>
//   node scripts/check-store-build.mjs ios <Info.plist as JSON> <App.app>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ID = 'com.kalvoe.survey';
// Google Play takes new apps from this Android version up (Aug 31, 2026), and
// Apple takes builds made with this iOS kit up (Apr 28, 2026).
const MIN_TARGET_SDK = 36;
const MIN_IOS_SDK = 26;
const ANDROID_PERMISSIONS = new Set([
  ...['INTERNET', 'CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'].map((name) => `android.permission.${name}`),
  // Google's on-device model (packages/device-model) adds these two. Neither
  // shows the person a question.
  'android.permission.ACCESS_NETWORK_STATE',
  'com.google.android.apps.aicore.service.BIND_SERVICE',
]);

/** What is wrong with the bundle's manifest, in words. Empty when nothing is. */
export function androidProblems(manifest) {
  const problems = [];
  const value = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(manifest)?.[1];
  if (value('package') !== APP_ID) problems.push(`the app id is ${value('package')}, not ${APP_ID}`);
  if (!(Number(value('android:versionCode')) > 1)) problems.push('the build number was not set (npm run native:version)');
  if (!(Number(value('android:targetSdkVersion')) >= MIN_TARGET_SDK)) {
    problems.push(`it targets Android ${value('android:targetSdkVersion')}; Google Play wants ${MIN_TARGET_SDK} or higher`);
  }
  if (value('android:debuggable') === 'true') problems.push('it is a debug build');
  for (const [, name] of manifest.matchAll(/<uses-permission(?:-sdk-23)?\b[^>]*\bandroid:name="([^"]+)"/g)) {
    // An app's own private permission (<app id>.DYNAMIC_…) asks nobody for anything.
    if (!name.startsWith(`${APP_ID}.`) && !ANDROID_PERMISSIONS.has(name)) problems.push(`it asks for ${name}, which the app never uses`);
  }
  return problems;
}

/** What is wrong with the iPhone app's Info.plist, in words. */
export function iosProblems(info) {
  const problems = [];
  if (info.CFBundleIdentifier !== APP_ID) problems.push(`the app id is ${info.CFBundleIdentifier}, not ${APP_ID}`);
  if (!(Number(info.CFBundleVersion) > 1)) problems.push('the build number was not set (npm run native:version)');
  const sdk = Number.parseFloat(String(info.DTPlatformVersion ?? ''));
  if (!(sdk >= MIN_IOS_SDK)) problems.push(`it was built with the iOS ${info.DTPlatformVersion} kit; Apple wants ${MIN_IOS_SDK} or higher`);
  for (const key of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSSpeechRecognitionUsageDescription']) {
    if (!String(info[key] ?? '').startsWith('Survey ')) problems.push(`${key} doesn't say in our words why Survey asks`);
  }
  if (info.UIBackgroundModes?.length) problems.push(`it asks to run in the background (${info.UIBackgroundModes.join(', ')}); the app never does`);
  if (info.ITSAppUsesNonExemptEncryption !== false) problems.push('the encryption answer is missing');
  return problems;
}

/** A store build carries its own pages and never points at another address. */
export function pageProblems(files, config) {
  const problems = [];
  if (!files.some((file) => /(^|\/)public\/index\.html$/.test(file))) problems.push("the app's pages aren't inside");
  if (config.server) problems.push(`it loads ${config.server.url ?? 'its pages over plain http'} instead of its own pages`);
  return problems;
}

function main([kind, facts, build]) {
  let problems;
  if (kind === 'android') {
    const files = execFileSync('unzip', ['-Z1', build], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n');
    const config = JSON.parse(execFileSync('unzip', ['-p', build, 'base/assets/capacitor.config.json'], { encoding: 'utf8' }));
    problems = [...androidProblems(fs.readFileSync(facts, 'utf8')), ...pageProblems(files, config)];
  } else if (kind === 'ios') {
    const files = fs.readdirSync(build, { recursive: true }).map(String);
    const config = JSON.parse(fs.readFileSync(path.join(build, 'capacitor.config.json'), 'utf8'));
    problems = [...iosProblems(JSON.parse(fs.readFileSync(facts, 'utf8'))), ...pageProblems(files, config)];
    if (!files.includes('PrivacyInfo.xcprivacy')) problems.push('the privacy file is missing');
  } else {
    throw new Error('Say android or ios.');
  }
  if (problems.length) {
    console.error(`This build can't go to a store:\n${problems.map((line) => `- ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Ready for the store: ${path.basename(build)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
