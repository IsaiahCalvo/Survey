// Technical docs for kalvoe.com/docs/developers: how the three apps are built,
// the file formats they share, and where each repo keeps its setup steps.
// Facts come from the repos as of December 12, 2026 (Plot from its live branch).
import { code, codeBlock, esc, link, list, note, p, table } from './docs-layout.mjs';

export const REPOS = {
  survey: 'https://github.com/IsaiahCalvo/Survey',
  walkthru: 'https://github.com/IsaiahCalvo/Walkthu',
  plot: 'https://github.com/IsaiahCalvo/Plot',
};

export function developersGuide() {
  const b = (label, text) => `<strong>${esc(label)}.</strong> ${text}`;
  return {
    group: 'Build',
    nav: 'Developers',
    title: 'Developer documentation',
    desc: 'How Survey, Walkthru and Plot are built, the job files they share, and where to find each app’s setup steps and APIs.',
    sections: [
      ['overview', 'How the docs are split', list([
        b('User guides', `How to use each app, on ${link('/docs', 'kalvoe.com/docs')}.`),
        b('Developer guide', 'This page: how the apps fit together, the shared file formats and the public interfaces.'),
        b('Repositories', 'Each app’s README has its install, test and run steps. Engineering notes stay in each repo’s docs folder, next to the code they describe.'),
        b('Agent guide', `MCP endpoints, WebMCP tools and the Plot command line, in ${link('/docs/agents', 'Agent setup and tool catalog')}.`),
      ])],
      ['architecture', 'Architecture', table('How each app is built', ['App', 'Stack'], [
        [link(REPOS.survey, 'Survey'), 'React and Vite web app on Cloudflare Pages. An owned pdf.js viewer with an SVG annotation layer. Supabase for Postgres with row-level security, sign-in, storage and edge functions. PDF copies are served from Cloudflare R2. Capacitor wraps the same build for iOS and Android, and Electron for macOS and Windows.'],
        [link(REPOS.walkthru, 'Walkthru'), 'A React and Vite single-page app with Cloudflare Pages Functions for its API, plus a Cloudflare Worker for nightly jobs. Supabase for data, sign-in and storage, with R2 read copies. The phone app is built with Expo and React Native and keeps work in a local SQLite database until it syncs.'],
        [link(REPOS.plot, 'Plot'), 'A TypeScript and Vite app. The hosted site keeps jobs in the browser’s IndexedDB. Run locally, a small Node server saves real .plt files to a jobs folder, and the same document functions power the command line and MCP server.'],
      ]) + p('Kal Voe sign-in runs on Survey’s Supabase project. On kalvoe.com addresses, the apps share the session, so one sign-in covers the suite.'), 'stack react vite supabase cloudflare pages R2 expo capacitor electron typescript'],
      ['kvjob', 'The .kvjob job package', p(`A ${code('.kvjob')} file is a ZIP archive that moves a job between the apps. Walkthru sends a walk to Plot, Plot sends issued plans and Devices to Survey, and Survey sends field changes back to Plot.`) + codeBlock('.kvjob contents', [
        'package.json   format "kalvoe.job", version 1, sourceApp, job, pages, items',
        'library.json   the Categories and types the items refer to (optional)',
        'pages/*.pdf    the plan pages as PDF files',
        'media/<id>.*   photos and other attachments (optional)',
      ].join('\n')) + list([
        'Items keep shared IDs, so a field change in Survey can be matched to the Device it came from in Plot. Positions are fractions of the page, 0 to 1 from the top left.',
        'Walkthru includes only Nodes that have a Category. Audio isn’t included.',
        'Each app checks the format, version and source app before it imports, and shows a preview before anything changes.',
      ]) + p(`The specifications are in the Plot repository: ${code('docs/spec/kvjob-walk.md')} for a walk and ${code('docs/spec/kvjob-return.md')} for a field return.`), 'kvjob zip package format spec handoff schema'],
      ['plt', 'The .plt Plot file', p(`A ${code('.plt')} file is JSON with ${code('kind: "plot.plt"')}. Version 1 stores everything inline. Version 2 stores each shared plan or picture once in a top-level ${code('files')} table and refers to it by ID. A Plot that finds a newer version than it knows refuses to open the file rather than guess.`) + p(`The document holds the Project, lettered Sections A to Z (such as A Cover, B Floor plans, C Risers and D Schedules), the Template, Devices, layers, Typicals, cable types, closets, cable runs, the riser, photos, issues and bill of materials items. The ${code('PlotDocument')} type and its parser in ${code('src/document/model.ts')} are the definition.`) + note('Locally, Plot keeps backups in a .plot-backups folder next to the file: at most one every 2 minutes, the newest 10, and one a day for 14 days.'), 'plt json file format plotdocument version backup'],
      ['apis', 'APIs and automation', table('Ways to automate the suite', ['Interface', 'Use it for'], [
        ['Survey remote MCP', `Streamable HTTP at ${code('https://survey.kalvoe.com/mcp')} with OAuth 2.1 sign-in. Calls run as the signed-in user, with that user’s plan and document roles.`],
        ['Walkthru remote MCP', `Streamable HTTP at ${code('https://walkthru.kalvoe.com/api/mcp')}. Accepts a Kal Voe ${code('sat_')} token issued by Survey.`],
        ['WebMCP', 'Tools exposed to an agent in a signed-in browser tab, in Survey, Walkthru and Plot.'],
        ['Plot command line and stdio MCP', `Run ${code('node bin/plot.mjs')} from a Plot checkout with Node 22.18 or later. Output is JSON, and ${code('--dry-run')} previews a change. ${code('plot mcp')} serves the same tools over stdio.`],
      ]) + p(`Every tool and client setup is in ${link('/docs/agents', 'Agent setup and tool catalog')}.`), 'API MCP WebMCP CLI automation integration OAuth token'],
      ['run-locally', 'Run an app from source', list([
        `${link(REPOS.survey, 'Survey')}: ${code('npm install')}, then ${code('npm run dev:ui')} for the web app in a browser. ${code('npm test')} runs the Node test suite.`,
        `${link(REPOS.walkthru, 'Walkthru')}: an npm workspace with the web app in ${code('apps/web')} and the phone app in ${code('apps/mobile')}. Its README lists the scripts and settings.`,
        `${link(REPOS.plot, 'Plot')}: Node 22 or later. ${code('npm install')}, ${code('npm test')}, then ${code('npm run dev')} and open ${code('http://127.0.0.1:5173')}.`,
      ]) + p('Each README is the source of truth for setup. Secrets live in local environment files that aren’t committed.'), 'install setup dev local npm node contribute'],
      ['security-model', 'Security model', p(`Tables that hold user data use row-level security in Postgres, and Survey checks plan limits and storage quotas in the database, not only in the app. Survey’s signed links to PDF copies expire after 10 minutes. Read the ${link('/security', 'security overview')} for how data is stored and shared.`), 'RLS row level security quota signed url'],
    ],
  };
}
