import { ANNOTATION_TOOL_NAMES } from '../../supabase/functions/_shared/annotationAgentSpec.js';
import { WORKSPACE_AGENT_TOOLS } from '../../supabase/functions/_shared/workspaceAgentSpec.js';
import { PLOT_TOOLS, WALKTHRU_TOOLS } from './docs-companion-tools.mjs';
import { code, codeBlock, esc, link, list, note, p, table } from './docs-layout.mjs';

const SURVEY = 'https://survey.kalvoe.com/mcp';
const SURVEY_ALT = 'https://survey.kalvoe.com/mcp';
const WALKTHRU = 'https://walkthru.kalvoe.com/api/mcp';
const DEVICE_AUTH = 'https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/agent-auth';
const PLOT_ENTRY = '/absolute/path/to/Plot/bin/plot.mjs';

const SURVEY_BROWSER = [
  ['survey_whoami', 'Read whether the current user is signed in, their plan and their enabled features.'],
  ['survey_list_projects', 'List accessible Projects.'],
  ['survey_list_documents', 'List accessible documents, optionally by Project.'],
  ['survey_get_document_role', 'Look up access to a document.'],
  ['survey_open_document', 'Open a document and optionally select a Survey template.'],
  ['survey_get_open_document', 'Read the current PDF and page.'],
  ['survey_go_to_page', 'Go to a page on the open PDF.'],
  ['survey_add_marker', 'Add a named Survey marker and return its ID.'],
  ['survey_list_markers', 'List marker IDs, pages and bounds.'],
  ['survey_edit_marker', 'Move or resize a marker box.'],
  ['survey_delete_marker', 'Delete a marker after confirmation.'],
  ['survey_get_context', 'Read Categories, checklists and entities for the open survey.'],
  ['survey_find_items', 'Find items by name.'],
  ['survey_get_item', 'Read an item and its checklist answers.'],
  ['survey_set_answers', 'Record checklist answers.'],
  ['survey_add_note', 'Append a note.'],
  ['survey_set_entity', 'Set or clear the item’s entity.'],
  ['survey_show_item', 'Go to a known item on the plan.'],
  ['survey_read_scanned_pages', 'Run text recognition on scanned pages.'],
  ['survey_find_described', 'Find a device by its kind, number and location.'],
  ['survey_add_all_from_plan', 'Add matching plan tags as items in a Category.'],
  ['survey_find_on_plan', 'Find a location or text on the plan.'],
  ['survey_create_item', 'Place a Survey item at a plan match or explicit page coordinates.'],
  ['survey_rename_item', 'Update an item’s name, tag or description.'],
  ['survey_move_item', 'Move an item to the given page and coordinates.'],
  ['survey_add_photo', 'Attach a photo from base64 bytes.'],
  ['survey_export', 'Read a text summary of counts and status.'],
];

const SURVEY_HTTP = [
  ['list_projects', 'List accessible Projects.'],
  ['list_documents', 'List documents, optionally by Project.'],
  ['list_survey_items', 'Page through documented survey items.'],
  ['find_survey_items', 'Find items by name in one document.'],
  ['get_survey_item', 'Read an item, its answers, status and notes.'],
  ['get_document_role', 'Read your document access.'],
  ['get_survey_context', 'Read the document’s Categories, checklists and entities.'],
  ['export_survey', 'Read a summary or CSV for one document.'],
];

const SURVEY_HTTP_WRITES = [
  ['set_answers', 'Set checklist answers and return a change ID.'],
  ['add_note', 'Append an item note and return a change ID.'],
  ['set_entity', 'Set or clear the item entity and return a change ID.'],
  ['create_item', 'Add an item by Category, page and bounds.'],
  ['undo_change', 'Undo a write using its change ID.'],
];

const plotLocal = { command: 'node', args: [PLOT_ENTRY, 'mcp', '--file', '/absolute/path/Job.plt'] };
const plotLive = { command: 'node', args: [PLOT_ENTRY, 'mcp'], env: { PLOT_URL: 'http://127.0.0.1:5173' } };
const json = (servers) => JSON.stringify({ mcpServers: servers }, null, 2);
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const http = (url, token) => ({ url, ...(token ? { headers: bearer(token) } : {}) });
const sources = {
  webmcp: 'https://developer.chrome.com/docs/ai/webmcp',
  antigravity: 'https://antigravity.google/docs/mcp',
  claude: 'https://code.claude.com/docs/en/mcp',
  desktop: 'https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop',
  connectors: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
  codex: 'https://developers.openai.com/codex/mcp',
  grok: 'https://docs.grok.com/build/features/mcp-servers',
  cursor: 'https://cursor.com/docs/context/mcp',
};

const configToml = `[mcp_servers.survey]
url = "${SURVEY}"

[mcp_servers.walkthru]
url = "${WALKTHRU}"
bearer_token_env_var = "KALVOE_SAT"

[mcp_servers.plot]
command = "node"
args = ${JSON.stringify(plotLocal.args)}`;

function clientSections() {
  const title = (value) => `<h3>${value}</h3>`;
  return p(`Copy the example for your client. Connect the Walkthru entry once its endpoint returns MCP responses. Use a private configuration or a secret-backed environment variable for ${code('KALVOE_SAT')}. Replace file paths with your own. For Survey read-only access, use the same bearer token setting used for Walkthru. For Survey OAuth, keep the Survey entry free of the bearer setting and use the client’s sign-in.`) +
    title('Antigravity') +
    p(`In the MCP manager, open the raw ${code('mcp_config.json')}. The Walkthru entry uses a bearer header. Paste the credential into your private client config and replace it when refreshed. ${link(sources.antigravity, 'Antigravity MCP help')}`) +
    codeBlock('Antigravity MCP JSON', json({
      survey: { serverUrl: SURVEY },
      walkthru: { serverUrl: WALKTHRU, headers: bearer('<approved sat_ access token>') },
      plot: plotLocal,
    })) +
    title('Claude Code and Claude Desktop') +
    p(`For Claude Code, add this to ${code('.mcp.json')} in your project. Start Claude Code with the token environment variable available. Run ${code('/mcp')} to check the servers and sign in to Survey. ${link(sources.claude, 'Claude Code MCP help')}`) +
    codeBlock('Claude Code MCP JSON', json({
      survey: { type: 'http', ...http(SURVEY) },
      walkthru: { type: 'http', ...http(WALKTHRU, '${KALVOE_SAT}') },
      plot: { type: 'stdio', ...plotLocal },
    })) +
    p(`In Claude Desktop, add Survey and Walkthru as separate custom connectors. Use the Survey URL below with OAuth. For Walkthru use its URL and a private request header named ${code('Authorization')}, with the value ${code('Bearer <approved sat_ access token>')}. Choose <strong>No sign in</strong> for the header-based Walkthru setup where your connector settings support it. ${link(sources.connectors, 'Claude remote connectors')}`) +
    codeBlock('Claude Desktop connector URLs', `Survey:   ${SURVEY}\nWalkthru: ${WALKTHRU}`) +
    p(`For local Plot, add this to ${code('claude_desktop_config.json')} from Desktop’s developer settings and restart the app. ${link(sources.desktop, 'Claude Desktop local setup')}`) +
    codeBlock('Claude Desktop local Plot JSON', json({ plot: plotLocal })) +
    title('Codex') +
    p(`Add these entries to ${code('~/.codex/config.toml')}. Run ${code('codex mcp login survey')} for OAuth, then ${code('codex mcp list')} to check the entries. ${link(sources.codex, 'Codex MCP help')}`) +
    codeBlock('Codex MCP TOML', configToml) +
    title('Grok Build') +
    p(`In the Grok Build CLI, add the entries to ${code('~/.grok/config.toml')}. Start sign-in for Survey from the MCP controls. ${link(sources.grok, 'Grok Build MCP help')}`) +
    codeBlock('Grok Build CLI MCP TOML', configToml) +
    p(`For the Grok Build Agents Window, use this in the user-level ${code('mcp.json')} and make the token available to the client process.`) +
    codeBlock('Grok Build Agents Window MCP JSON', json({
      survey: http(SURVEY), walkthru: http(WALKTHRU, '${KALVOE_SAT}'), plot: plotLocal,
    })) +
    title('Cursor') +
    p(`Use the private user-level MCP file ${code('~/.cursor/mcp.json')}. Launch the client with the token environment variable available, then use the connector’s sign-in action for Survey. ${link(sources.cursor, 'Cursor MCP help')}`) +
    codeBlock('Cursor MCP JSON', json({ survey: http(SURVEY), walkthru: http(WALKTHRU, '${env:KALVOE_SAT}'), plot: plotLocal }));
}

function catalog() {
  const toolTable = (caption, tools) => table(caption, ['Tool', 'What it does'], tools.map(([name, desc]) => [code(name), esc(desc)]));
  const workspace = WORKSPACE_AGENT_TOOLS.map(({ name, description, annotations }) => [
    name, description, annotations.readOnlyHint ? 'Read' : 'Write',
  ]);

  return p(`These tools are in the current app releases or release source. Ask the client to discover what your deployment offers before making calls. For HTTP or stdio, use ${code('tools/list')} to see the tools and exact input schemas available to your session.`) +
    toolTable('Survey WebMCP · open tab and Survey items', SURVEY_BROWSER) +
    p(`Survey can also register the following WebMCP tools when the Nightly ${code('annotation-agent')} flag is on.`) +
    list(ANNOTATION_TOOL_NAMES.map(code)) +
    toolTable('Survey HTTP · read', SURVEY_HTTP) +
    toolTable('Survey HTTP · approved survey item writes', SURVEY_HTTP_WRITES) +
    table('Survey workspace · browser and HTTP', ['HTTP name', 'WebMCP name', 'Access and use'], workspace.map(([name, desc, mode]) =>
      [code(name), code(`survey_${name}`), `<strong>${mode}.</strong> ${esc(desc)}`],
    )) +
    table('Walkthru · browser and HTTP', ['Tool', 'Operation', 'What it does'], WALKTHRU_TOOLS.map(([name, desc, operation]) => [code(name), esc(operation), esc(desc)])) +
    toolTable('Plot · WebMCP and local stdio', PLOT_TOOLS.map(([name, desc]) =>
      [name, name === 'plot_export_kvjob' ? 'Download the package in the browser or write one on the local machine in stdio mode.' : desc],
    )) +
    p(`Plot WebMCP import and return tools accept ${code('packageBase64')}. Plot stdio uses ${code('packagePath')}. Discover desk actions with ${code('plot_run_command')} and ${code('{ "command": "actions" }')} in the browser. For stdio, pass CLI words as an ${code('argv')} array. ${link('/docs/plot#cli', 'Plot CLI reference')}`);
}

function recipes() {
  const prompts = [
    ['Walkthru · build a template', 'In my signed-in Walkthru tab, use walkthru_create_template to make a “Security Site Walk” template. Use walkthru_upsert_category to add Doors and Cameras. Use the tool schema for fields and defaults. Read the finished template back with walkthru_get_template.'],
    ['Survey · build a checklist template', 'With Survey Pro and write access, create a “Door Commissioning” template with a Ground Floor module and Doors Category. Add checklist lines for reader, lock and door contact. Add Open and Verified entities. Use create_template on HTTP or survey_create_template in my tab, and return the new template ID.'],
    ['Survey · attach a PDF and import an Excel template', 'Create a Survey Project called North Lobby. Attach the unencrypted lobby.pdf with upload_pdf. Use import_excel to create a template from door-audit.xlsx with headers on row 2. Base64-encode the files from bytes and check that each is at most 3 MiB before sending it. Report the document and template IDs.'],
    ['Plot · place a library Typical', 'In my sample Plot Job, use plot_list_symbols and plot_list_sheets to find the camera Block and B01. Use plot_create_typical with fromLibrary set to the exact library code I provide, then plot_get_typical to check the wiring. Use plot_place_typical at viewport point 12,8 and report the new Device tag.'],
    ['Suite · pass a job from the walk to the field', 'Use walkthru_export_kvjob on my Nightly walk and fetch the authenticated download. Preview plot_import_kvjob with dryRun true and show any unmapped Categories. After I choose the Block mapping, apply the import in Plot and export to Survey with plot_export_kvjob. Preview import_kvjob in my Survey Nightly Project using the chosen template and module. Keep the original Plot package. Once field edits are ready, export_kvjob_return from Survey and preview plot_apply_field_changes. Show me the numbered changes before accepting any.'],
  ];
  return prompts.map(([label, snippet]) => codeBlock(label, snippet)).join('\n') +
    p(`For Survey template edits pass ${code('expected_updated_at')} from the template you fetched and preserve existing IDs. For Walkthru writes use a signed-in tab or a compatible user credential. For Survey file calls use standard base64 in ${code('file_base64')}. Use the app for larger work. See the ${link('/docs#suite-workflow', 'suite handoff guide')} for the same steps by hand.`);
}

export function agentGuide(apps) {
  return {
    nav: 'AI agents',
    title: 'AI agents, WebMCP, MCP and CLI',
    desc: 'Give an agent named tools for real work in Survey, Walkthru and Plot. Choose the browser tab, a hosted connection or a local Plot job.',
    sections: [
      ['how-it-works', 'Choose where your agent runs', p('Kal Voe gives agents structured inputs and names for the same work people do in the apps. An agent can use a template, place a Device or review a returned field change through an app tool. The signed-in role, plan and enabled features still control access.') + table('Agent connection options', ['Connection', 'Where it fits'], [
        [link('#browser-webmcp', 'Browser WebMCP'), 'Survey, Walkthru and Plot in a compatible browser tab. Uses the current tab’s session or open job.'],
        [link('#remote-mcp', 'Remote MCP'), 'Survey and Walkthru over Streamable HTTP. Use Survey OAuth or an approved read-only device credential.'],
        [link('#plot-stdio', 'Plot stdio and CLI'), 'Work with a local .plt or a running local Plot server. The MCP client starts the process.'],
      ]), 'how agent native developer AI programming transport'],
      ['browser-webmcp', 'Browser WebMCP', p(`Open ${link(apps.survey.url, 'Survey')}, ${link(apps.walkthru.url, 'Walkthru')} or ${link(apps.plot.url, 'Plot')}. Sign in to Survey or Walkthru, or open a Plot Job. Use a build with agent tools enabled. Give a WebMCP-capable browser agent access to the tab and ask it to discover tools. There is no server URL to add for the tab. Some Chromium builds need the preview flag. ${link(sources.webmcp, 'Browser requirements')}`) +
        codeBlock('Check for WebMCP in the current tab', "Boolean(document.modelContext?.registerTool || navigator.modelContext?.registerTool)") +
        p(`The apps support the current ${code('document.modelContext')} interface and the earlier ${code('navigator.modelContext')} interface where available. Start with ${code('survey_whoami')}, ${code('walkthru_whoami')} or ${code('plot_get_project')}. To disable registration, set the app’s ${code('survey.webmcp')}, ${code('walkthru.webmcp')} or ${code('plot.webmcp')} local storage setting to ${code('off')} and reload.`), 'zero setup navigator.modelContext document.modelContext browser chrome WebMCP'],
      ['remote-mcp', 'Remote MCP and shared device sign-in', table('Hosted endpoints', ['App', 'Streamable HTTP URL', 'Sign-in'], [
        ['Survey', `${link(SURVEY, SURVEY)} or ${link(SURVEY_ALT, SURVEY_ALT)}`, 'Use OAuth with PKCE in a compatible client, or pass an approved read-only device token.'],
        ['Walkthru', code(WALKTHRU), 'Use the same approved device token. Walkthru also accepts a user access token issued for its own Supabase project.'],
      ]) + note('Walkthru’s HTTP MCP endpoint is in the release source. On December 3, 2026, the public URL still returned a web page to an MCP request. Enable this connection once the host serves an MCP response.') + p(`The Survey device-code flow grants read access. Walkthru limits this shared token to records the token holder owns. Survey item writes need the connector-writes flag, a write-approved connection and the right document role. Use ${link('https://survey.kalvoe.com/agent-link', 'Survey agent access settings')} to revoke a grant.`) +
        list([
          `POST a start request to ${code(DEVICE_AUTH)} with a JSON body and ${code('Content-Type: application/json')}.`,
          `Show the person the returned ${code('user_code')} and open their ${code('verification_uri_complete')}. Keep the ${code('device_code')} private.`,
          `Poll with the token request at the returned interval. Use the approved ${code('sat_')} access token in the bearer header on every call. It lasts one hour.`,
          `Use the refresh action with the ${code('srt_')} refresh token to get a new pair. Refresh tokens are single use and expire after 30 days.`,
        ], 'ol') +
        codeBlock('Start the Survey device-code flow', `curl -X POST '${DEVICE_AUTH}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"action":"start","agent_name":"My Kal Voe agent"}'`) +
        codeBlock('Exchange or refresh a device credential', '{"action":"token","device_code":"<device_code>"}\n{"action":"refresh","refresh_token":"<srt_ refresh_token>"}') +
        p(`Clients should send ${code('initialize')}, then ${code('notifications/initialized')}, before discovering tools. For raw HTTP use ${code('Accept: application/json, text/event-stream')} and send the negotiated ${code('MCP-Protocol-Version')} on later calls. ${link('https://survey.kalvoe.com/auth.md', 'Survey authentication reference')}`), 'OAuth PKCE Streamable HTTP device code sat_ srt_ remote MCP authentication read write permissions'],
      ['plot-stdio', 'Plot local stdio MCP', p(`The Plot CLI, including ${code('plot mcp')}, and WebMCP ship on Plot’s current release branch ${code('claude/gallant-brahmagupta-12ilw6')}. The web build is live at ${link('https://plot-66z.pages.dev', 'plot-66z.pages.dev')} and rolling out to ${link('https://plot.kalvoe.com', 'plot.kalvoe.com')}.`) +
        p(`Install dependencies in the Plot checkout with ${code('npm ci')} and use Node 22.18 or later. Point the MCP client at the local entry script and a saved .plt. Use the same executable as the ${link('/docs/plot#cli', 'Plot CLI')}, with the ${code('mcp')} command.`) +
        codeBlock('Start Plot MCP with a local file', 'plot mcp --file /absolute/path/Job.plt') +
        p(`For a running local Plot server, start the app with ${code('npm run dev')}, remove the ${code('--file')} pair, and give the server process ${code('PLOT_URL')}. Pass a ${code('job')} when calling tools. File paths then refer to the machine that runs that Plot server.`) +
        codeBlock('Plot stdio over a running local Plot server', json({ plot: plotLive })), 'stdio local PLT PLOT_URL environment PLOT_JOBS_ROOT'],
      ['client-configs', 'Copy a client configuration', clientSections(), 'Antigravity Claude Code Desktop Codex Grok Cursor config install token setup TOML JSON'],
      ['tool-catalog', 'Tool catalogs', catalog(), 'tool names tools/list schema Survey Walkthru Plot WebMCP MCP workspace annotation methods'],
      ['prompt-recipes', 'Prompts you can try', recipes(), 'end to end recipe templates typicals uploaded PDF Excel spreadsheet .kvjob workflow automation'],
    ],
  };
}
