// The app for the simulator run, from the dev server or a real build, with measure.js (and
// fingers/page.js, which presses Pan by itself: IOS_SIM_PLAIN=1 leaves it out, and with it
// tools/wire.js, through which tools/run.mjs asks the page) put into the page; what it reports lands in $MEASURE_LOG, one JSON line each.
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile, mergeConfig } from 'vite';
import { FEATURE_FLAGS, FLAG_OVERRIDE_PREFIX } from '../../src/featureFlags.js';

// The runner has no database to ask, so say here what the live one answers:
// every rolled-out feature is on.
const flags = Object.keys(FEATURE_FLAGS)
  .filter((key) => FEATURE_FLAGS[key].stage === 'rollout' && !FEATURE_FLAGS[key].hidden)
  .map((key) => FLAG_OVERRIDE_PREFIX + key);
const root = fileURLToPath(new URL('../../', import.meta.url));

// What the page measures lands in the log, from the dev server and from a build.
const listen = (server) => {
  server.middlewares.use('/measure', (req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (process.env.MEASURE_LOG) appendFileSync(process.env.MEASURE_LOG, `${body}\n`);
      res.end('ok');
    });
  });
};

export default async (env) => {
  // The live app, not Nightly: what is checked is what people get.
  process.env.VITE_RELEASE_CHANNEL = 'stable';
  // As on survey.kalvoe.com, whose address Cloudflare's box doesn't know: none.
  process.env.VITE_TURNSTILE_SITE_KEY = '';
  const app = await loadConfigFromFile(env, `${root}vite.config.js`, root);
  return mergeConfig(app.config, {
    root,
    plugins: [{
      name: 'ios-sim-measure',
      transformIndexHtml: () => [{
        tag: 'script',
        children: `for (const key of ${JSON.stringify(flags)}) localStorage.setItem(key, '1');
${readFileSync(new URL('./measure.js', import.meta.url), 'utf8')}
${(process.env.IOS_SIM_PLAIN ? ['./shell/ask-sign-in.js'] : ['./fingers/page.js', './tools/wire.js']).map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n')}`,
        injectTo: 'head-prepend',
      }],
      configureServer: listen,
      configurePreviewServer: listen,
    }],
  });
};
