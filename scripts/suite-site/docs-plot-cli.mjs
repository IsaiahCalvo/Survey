import { readFileSync } from 'node:fs';
import { code, codeBlock, esc, note, p, table } from './docs-layout.mjs';

// A snapshot of the public usage strings and flags from Plot's command registry at a90a4630.
const commands = JSON.parse(readFileSync(new URL('./docs-plot-commands.json', import.meta.url), 'utf8'));

const examples = [
  ['Inspect a job and its design', [
    'plot job show "Maple School"',
    'plot sheet list "Maple School"',
    'plot block list "Maple School"',
    'plot typical list "Maple School"',
    'plot device list "Maple School"',
    'plot schedule list "Maple School"',
  ]],
  ['Preview design edits', [
    'plot sheet add "Maple School" --section B --name "Second Floor" --floor 2 --dry-run',
    'plot typical new "Maple School" --kind camera --title "Lobby Camera" --dry-run',
    'plot device add "Maple School" --block C --sheet B01 --at 12,8 --dry-run',
  ]],
  ['Preview camera renumbering after placement', [
    'plot device renumber "Maple School" --block C --order plan --across floor --dry-run',
  ]],
  ['Connect to a local Plot session', [
    'PLOT_URL=http://127.0.0.1:5173 plot job show "Maple School"',
    'plot mcp --file /absolute/path/Job.plt',
  ]],
];

export function plotCliReference() {
  const groups = Map.groupBy(commands, ({ name }) => name.split(' ')[0]);
  const reference = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([group, entries]) => {
    const rows = entries.map(({ name, usage, nightly, preview }) => [
      `${code(name)}${nightly ? ' · Nightly' : ''}`,
      `${code(usage)}${preview ? `<br />Also accepts ${code('--dry-run')}.` : ''}`,
    ]);
    return `<details><summary>${esc(group)} (${entries.length})</summary>${table(`plot ${group} commands`, ['Command', 'Usage'], rows)}</details>`;
  }).join('\n');

  return p(`Use Node 22.18 or later and run ${code('npm ci')} in your Plot checkout. The examples use ${code('plot')} as shorthand for ${code('node bin/plot.mjs')} from that checkout. Set ${code('PLOT_JOBS_ROOT')} or use ${code('--root <folder>')} to point commands at a jobs folder.`) +
    codeBlock('Set a jobs folder and read help', [
      'export PLOT_JOBS_ROOT="/absolute/path/to/Plot Jobs"',
      'node bin/plot.mjs help',
      'node bin/plot.mjs job import-kvjob --help',
    ].join('\n')) +
    p(`Commands run on local .plt files by default. Set ${code('PLOT_URL')} to send commands to the local Plot development server, started with ${code('npm run dev')}. Command replies are JSON, except help. Use a job folder name if it has one PLT, or a path such as ${code('Folder/File.plt')} when you need to pick the file. Run ${code('plot <command> --help')} for your installed version.`) +
    note(`Use ${code('--dry-run')} where supported to preview writes. File-writing commands such as ${code('job new')}, ${code('job issue')} and ${code('sheet print')} reject it. In the interactive shell, keep the job name and path in quotes when they contain spaces.`) +
    examples.map(([label, lines]) => codeBlock(label, lines.join('\n'))).join('') +
    p(`The reference includes standard commands and Nightly commands. For Nightly use ${code('--nightly')} or set ${code('PLOT_NIGHTLY=1')}. Optional arguments are in brackets. Vertical bars separate choices. Replace sample tags, Blocks and Sheet numbers with values from your Job.`) +
    `<div class="docs-commands">${reference}
      <details><summary>mcp</summary>${table('Plot’s stdio server', ['Command', 'Usage'], [
        [code('mcp'), code('plot mcp [--file <path>] [--root <folder>]')],
      ])}</details>
      <details><summary>help</summary>${table('Plot command help', ['Command', 'Usage'], [
        [code('help'), code('plot help [topic]')],
        [code('--help'), code('plot <command> --help')],
      ])}</details>
    </div>`;
}
