// Signed-in E2E suite against the LOCAL Supabase stack (docs/E2E-SIGNED-IN.md).
// Needs `npm run e2e:stack:up` first; `npm run test:e2e:signed-in` reseeds and
// runs it. Not part of `npm test` (it needs Docker).
import { defineConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_BASE_URL } from './tests/e2e-signed-in/accounts.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ENV_FILE = path.join(ROOT, '.env.e2e');

function readEnvFile() {
  if (!fs.existsSync(ENV_FILE)) {
    throw new Error('[E2E_SIGNED_IN] .env.e2e is missing. Run `npm run e2e:stack:up` first.');
  }
  const env = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) env[match[1]] = match[2];
  }
  return env;
}

const env = readEnvFile();
const supabaseHost = new URL(env.VITE_SUPABASE_URL).hostname;
if (!['127.0.0.1', 'localhost'].includes(supabaseHost)) {
  throw new Error(`[E2E_SIGNED_IN] refusing non-local Supabase host "${supabaseHost}".`);
}
// Specs read these (signed-in API probes, admin resets).
process.env.E2E_SUPABASE_URL = env.VITE_SUPABASE_URL;
process.env.E2E_SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY;
process.env.E2E_SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

// Claude cloud containers ship a Chromium that may not match the pinned
// @playwright/test build; CI installs the matching one instead.
const localChromium = process.env.PW_CHROMIUM_PATH
  || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

const port = new URL(E2E_BASE_URL).port;

// 2026-12-10 (KAL-922) — E2E_SERVE=build serves a production build of the app
// (`vite build --mode e2e` + `vite preview`) instead of the dev server. The dev
// server sends ~2,200 separate files to every fresh browser page (each test
// has its own); the build sends ~550, so signing in and opening a drawing
// takes ~4 s instead of ~7 s. CI uses it (e2e-signed-in.yml). The preview
// adds Vercel's one rewrite for nested paths (scripts/e2e-preview.config.mjs).
const serveBuild = process.env.E2E_SERVE === 'build';
const devPort = String(Number(port) - 1);
const devURL = E2E_BASE_URL.replace(`:${port}`, `:${devPort}`);
const devCommand = (onPort) => `npx vite --mode e2e --host 127.0.0.1 --port ${onPort} --strictPort`;
const buildCommand = `npx vite build --mode e2e --outDir dist-e2e && npx vite preview --config scripts/e2e-preview.config.mjs --mode e2e --outDir dist-e2e --host 127.0.0.1 --port ${port} --strictPort`;

// Specs that import app modules in the page (`import('/src/...')`), which
// only the dev server serves (and one more, below). With the build on, they run in their own
// project against a dev server on the next port down; the dev server only
// starts when one of them is asked for (or no specs are named).
export const DEV_SERVER_SPECS = [
  'marker-tracking.spec.mjs',
  'open-in-survey.spec.mjs',
  // Not an import: on the build a drag made right after "Expand menu" was
  // dropped (the marker stayed put; 250 ms later it moves). Kept on the dev
  // server, where it passes, until that race is looked at.
  'props-panel-marker-move.spec.mjs',
  'survey-locate-marker.spec.mjs',
  'survey-marker-fields.spec.mjs',
  'survey-report-plan-crops.spec.mjs',
  'template-editor-fixes.spec.mjs',
  'two-people-one-marker.spec.mjs',
];
const namedSpecs = process.argv.filter((arg) => /\.spec\.mjs(:\d+)*$/.test(arg));
const needsDevServer = !serveBuild || !namedSpecs.length
  || namedSpecs.some((arg) => DEV_SERVER_SPECS.some((name) => arg.split(':')[0].endsWith(name)));

const webServerEnv = {
  ...process.env,
  VITE_SUPABASE_URL: env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: env.VITE_SUPABASE_ANON_KEY,
  VITE_TURNSTILE_SITE_KEY: '',
  SURVEY_DEV_AUTH_DISABLED: '1',
  VITE_DEV_AUTO_LOGIN_EMAIL: '',
  VITE_DEV_AUTO_LOGIN_PASSWORD: '',
};
const server = (command, url) => ({
  command,
  url,
  reuseExistingServer: !process.env.CI,
  // A production build of the app takes ~1 minute on a CI runner.
  timeout: serveBuild ? 240_000 : 120_000,
  env: webServerEnv,
});

export default defineConfig({
  testDir: './tests/e2e-signed-in',
  testMatch: '*.spec.mjs',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['list'], ['html', { outputFolder: 'playwright-report-e2e', open: 'never' }]]
    : 'list',
  outputDir: 'test-results/e2e-signed-in',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: E2E_BASE_URL,
    viewport: { width: 1400, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // E2E_BROWSER=webkit: Safari's engine, by hand (e2e-signed-in.yml, "browser").
    browserName: process.env.E2E_BROWSER || 'chromium',
    launchOptions: localChromium && !process.env.E2E_BROWSER ? { executablePath: localChromium } : {},
  },
  webServer: serveBuild
    ? [server(buildCommand, E2E_BASE_URL), ...(needsDevServer ? [server(devCommand(devPort), devURL)] : [])]
    : server(devCommand(port), E2E_BASE_URL),
  projects: serveBuild
    ? [
      { name: 'build', testIgnore: DEV_SERVER_SPECS.map((name) => `**/${name}`) },
      { name: 'dev', testMatch: DEV_SERVER_SPECS.map((name) => `**/${name}`), use: { baseURL: devURL } },
    ]
    : undefined,
});
