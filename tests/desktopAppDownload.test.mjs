// KAL-993: the row and the page a computer gets the desktop app from, and what
// goes into the installer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offersDesktopApp } from '../src/utils/desktopAppOffer.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const { build } = JSON.parse(read('package.json'));

test('a Mac or Windows browser is offered the app; the app, a phone and an iPad are not', () => {
  const at = (userAgent, maxTouchPoints = 0, more = {}) => offersDesktopApp({ navigator: { userAgent, maxTouchPoints }, ...more });
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  assert.equal(at(mac), true);
  assert.equal(at('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), true, 'a Windows laptop with a touch screen');
  assert.equal(at(mac, 0, { electronAPI: {} }), false);
  assert.equal(at(mac, 5), false, 'an iPad');
  assert.equal(at('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5), false);
  assert.equal(at('Mozilla/5.0 (Linux; Android 16)', 5), false);
  assert.equal(offersDesktopApp(undefined), false);
});

test('the download page links the files the installers are built under', () => {
  const page = read('public/desktop-app.html');
  const script = read('public/desktop-app.js');
  assert.match(page, /<html lang="en" data-app="survey">/);
  assert.doesNotMatch(page, /<script>/, 'the page rules block an inline script');
  const elements = { forWindows: { parentNode: { firstChild: null, insertBefore() {} } }, macApple: {}, macIntel: {}, windows: {} };
  new Function('window', 'document', 'navigator', script)(
    { localStorage: { getItem: () => null } },
    { documentElement: { getAttribute: () => 'survey' }, readyState: 'complete', getElementById: (id) => elements[id] },
    { userAgent: 'Windows NT 10.0' },
  );
  const { owner, repo } = build.publish.find((one) => one.provider === 'github');
  const link = (name) => `https://github.com/${owner}/${repo}/releases/latest/download/${name}`;
  const mac = (arch) => build.mac.artifactName.replace('${arch}', arch).replace('${ext}', 'dmg');
  assert.equal(elements.macApple.href, link(mac('arm64')));
  assert.equal(elements.macIntel.href, link(mac('x64')));
  assert.equal(elements.windows.href, link(build.win.artifactName.replace('${ext}', 'exe')));
  assert.deepEqual(build.mac.target, [{ target: 'dmg', arch: ['arm64', 'x64'] }]);
});

test('the installer leaves out the packages only the page needs, and none the main process needs', () => {
  const [kept, keptAzure] = build.files.filter((one) => one.startsWith('!node_modules/')).map((one) => /!\(([^)]+)\)/.exec(one)[1].split('|'));
  const isKept = (name) => (name.startsWith('@azure/') ? kept.includes('@azure') && keptAzure.includes(name.slice(7))
    : kept.some((one) => (one.endsWith('*') ? name.startsWith(one.slice(0, -1)) : one === name)));
  const main = ['src/electron-main.js', 'src/preload.js', 'src/electronAnalyticsBridge.js', ...build.files.filter((one) => one.startsWith('src/electron/'))];
  const asked = new Set(main.flatMap((file) => [...read(file).matchAll(/(?:require|import)\('([^'.][^']*)'\)/g)].map((hit) => hit[1])));
  const builtIn = new Set(['electron', ...process.getBuiltinModule('module').builtinModules]);
  const seen = new Set();
  const walk = (name, from) => {
    let dir = from;
    while (!existsSync(join(dir, 'node_modules', name, 'package.json'))) {
      assert.notEqual(dir, root, `${name} is not installed`);
      dir = dirname(dir) + (dirname(dir) + '/' === root ? '/' : '');
    }
    const at = join(dir, 'node_modules', name);
    if (seen.has(at)) return;
    seen.add(at);
    // Also one inside another package's own node_modules: the packer moves it
    // to the top, where the pattern would drop it.
    assert.ok(isKept(name), `${name} must be in the installer: add it to build.files in package.json`);
    for (const next of Object.keys(JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')).dependencies || {})) walk(next, at);
  };
  const packages = [...asked].filter((name) => !name.startsWith('node:') && !builtIn.has(name));
  assert.ok(packages.includes('electron-updater') && packages.includes('chokidar') && packages.includes('@azure/msal-node'));
  packages.forEach((name) => walk(name, root));
  assert.equal(isKept('fabric'), false);
  assert.equal(isKept('onnxruntime-web'), false);
});

test('the installer does not carry the packer\'s own output, which lands in dist beside the site', () => {
  const site = build.files.indexOf('dist/**/*');
  assert.ok(site >= 0);
  assert.equal(build.directories?.output ?? 'dist', 'dist');
  for (const left of ['!dist/{mac,mac-*,*-unpacked,.icon-*}{,/**/*}', '!dist/*.{exe,dmg,zip,blockmap,yml,yaml}']) {
    assert.ok(build.files.indexOf(left) > site, left);
  }
});
