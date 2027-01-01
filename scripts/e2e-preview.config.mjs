// Vite preview config for the signed-in E2E suite when it opens a production
// build (E2E_SERVE=build, playwright.e2e-signed-in.config.mjs). Same config as
// vite.config.js, plus the two rewrites Vercel does in front of the live site
// (vercel.json: "/(.*)/assets/(.*)" -> "/assets/$2", and the
// page's own small files the same way).
//
// Why: the app is built with base './' (Electron opens it from file://), so a
// page at a nested path such as /oauth/consent or /sign/<token> asks for
// ./assets/index-*.js at /oauth/assets/...; Vercel rewrites that to /assets/,
// plain `vite preview` answered with index.html, and the app never started
// (blank frame). Preview only: the build itself is untouched.
import fs from 'node:fs';
import path from 'node:path';
import viteConfig from '../vite.config.js';

function nestedAssetsLikeVercel(outDir) {
  return {
    name: 'e2e-nested-assets-like-vercel',
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [pathname, query = ''] = String(req.url || '').split('?');
        // One built page is every address of accounts.kalvoe.com (functions/_middleware.js).
        if (/^\/accounts\/[a-z-]+$/.test(pathname)) {
          req.url = `/accounts/${query ? `?${query}` : ''}`;
          next();
          return;
        }
        const match = /^\/.+?\/(assets\/[^/].*|boot-page\.js|rail-paint\.js|favicon\.svg|favicon\.ico|apple-touch-icon\.png)$/.exec(pathname);
        // Like Vercel, a real file at the asked path wins over the rewrite.
        if (match && !fs.existsSync(path.join(outDir, pathname))) {
          req.url = `/${match[1]}${query ? `?${query}` : ''}`;
        }
        next();
      });
    },
  };
}

export default async (env) => {
  const config = await (typeof viteConfig === 'function' ? viteConfig(env) : viteConfig);
  const outDir = path.resolve(process.cwd(), process.env.E2E_PREVIEW_OUT_DIR || 'dist-e2e');
  return { ...config, plugins: [...(config.plugins || []), nestedAssetsLikeVercel(outDir)] };
};
