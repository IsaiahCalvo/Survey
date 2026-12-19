// KAL-915: one source for the suite app icons. brand/icons/icons.mjs holds the
// drawings and colours; `npm run brand:icons` writes every copy. These checks
// fail when the source changed but the copies were not written again, or when a
// copy drifted from the hosted set that Walkthru, Plot and the emails use.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const HOSTED = 'public/kal-voe/brand/icons';
const APPS = ['survey', 'walkthru', 'plot'];

test('brand icons: the hosted sets were written from the current source', () => {
  const source = sha(read('brand/icons/icons.mjs'));
  for (const app of APPS) {
    const index = JSON.parse(read(`${HOSTED}/${app}/index.json`));
    assert.equal(index.app, app);
    assert.equal(index.sourceSha256, source, `${app}: icons.mjs changed; run npm run brand:icons`);
    assert.equal(index.baseUrl, `https://kalvoe.com/kal-voe/brand/icons/${app}/`);
    for (const [name, hash] of Object.entries(index.files)) {
      assert.equal(sha(read(`${HOSTED}/${app}/${name}`)), hash, `${app}/${name}`);
    }
    for (const need of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png',
      'maskable-512.png', 'store-1024.png', 'adaptive-foreground-1024.png']) {
      assert.ok(index.files[need], `${app} publishes ${need}`);
    }
  }
});

test("brand icons: Survey's own copies match the hosted set", () => {
  const H = `${HOSTED}/survey`;
  const pairs = [
    ['public/favicon.svg', `${H}/favicon.svg`],
    ['public/favicon.ico', `${H}/favicon.ico`],
    ['public/logo192.png', `${H}/icon-192.png`],
    ['public/logo512.png', `${H}/icon-512.png`],
    ['public/apple-touch-icon.png', `${H}/apple-touch-icon.png`],
    ['ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', `${H}/store-1024.png`],
    ['mobile-expo/assets/icon.png', `${H}/store-1024.png`],
    ...APPS.map((app) => [`public/kal-voe/static/${app}.svg`, `${HOSTED}/${app}/dark.svg`]),
  ];
  for (const [copy, hosted] of pairs) assert.ok(read(copy).equals(read(hosted)), copy);
  for (const f of ['build/icon.png', 'build/icon.icns', 'teams-app/color.png', 'teams-app/outline.png']) {
    assert.ok(existsSync(join(root, f)), f);
  }
});

test('brand icons: the web app links the touch icon and a maskable install icon', () => {
  const html = read('index.html').toString();
  assert.match(html, /rel="apple-touch-icon" href="\/apple-touch-icon\.png"/);
  const manifest = JSON.parse(read('public/manifest.json'));
  assert.ok(manifest.icons.some((i) => i.src === 'maskable-512.png' && i.purpose === 'maskable'));
});

test('brand icons: emails link the hosted icons', () => {
  const layout = read('supabase/functions/_shared/emailLayout.ts').toString();
  assert.match(layout, /EMAIL_ICON_BASE = 'https:\/\/kalvoe\.com\/kal-voe\/brand\/icons'/);
  const suite = read('supabase/functions/send-email/suiteTemplates.ts').toString();
  for (const app of ['walkthru', 'plot']) assert.ok(suite.includes(`\${EMAIL_ICON_BASE}/${app}/icon-192.png`), app);
});
