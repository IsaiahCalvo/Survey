import { code, codeBlock, esc, link, list, note, p, table } from './docs-layout.mjs';
import { plotCliReference } from './docs-plot-cli.mjs';
import { SOURCES, comparison } from './docs-compare.mjs';

const guideCompare = (product, options) => table(`Choosing a tool alongside ${product}`, ['Alternative', 'Where it fits'], options);
const workflow = link('/docs#suite-workflow', 'Suite workflow');
const agents = link('/docs/agents', 'Agent setup and tool catalog');
const bullet = (label, text) => `<strong>${label}.</strong> ${text}`;

export function hubGuide() {
  const cards = [
    ['survey', '/docs/survey', 'Survey', 'Mark up and measure PDFs, build checklists and verify installs.'],
    ['walkthru', '/docs/walkthru', 'Walkthru', 'Record a site walk on floor plans and share a report.'],
    ['plot', '/docs/plot', 'Plot', 'Build plan sets, use Typicals and run the Plot CLI.'],
    ['kalvoe', '/docs/agents', 'AI agents', 'Connect through WebMCP, remote MCP or the local Plot CLI.'],
    ['kalvoe', '#suite-workflow', 'Suite workflow (.kvjob)', 'Carry a walk into design and bring field changes back.'],
    ['kalvoe', '/docs/troubleshooting', 'Get help', 'Account and billing help, shortcuts and fixes for common messages.'],
  ];
  return {
    nav: 'Overview',
    title: 'Kal Voe Documentation',
    desc: 'Find setup and workflow guides for Survey, Walkthru and Plot, plus references for the Plot CLI and AI integrations.',
    sections: [
      ['quick-start', 'Quick start', `<div class="docs-cards">${cards.map(([id, href, name, text]) =>
        `<a class="docs-card app-${id}" href="${href}"><img src="/kal-voe/static/${id}.svg" alt="" width="38" height="38" /><strong>${esc(name)}</strong><span>${esc(text)}</span></a>`,
      ).join('\n')}</div>`],
      ['suite-workflow', 'Suite workflow (.kvjob)', note('The Suite handoff is in Nightly in Walkthru and Survey. Plot is in early access.') + list([
        bullet('Walk the site in Walkthru', 'Add floor plans and capture Nodes by Category with notes and photos. Export the walk as a .kvjob.'),
        bullet('Import the walk in Plot', 'Preview the package and assign a Plot Block to any unmapped Category. Apply the import to create plan Sheets and Devices. Set Typicals, tag Devices and review the schedules before issuing drawings.'),
        bullet('Send the design to Survey', 'Export a .kvjob from Plot. In Survey, choose the destination Project, template and module, then preview the match. Confirm the selected matches before importing. Keep the original Plot package for the return.'),
        bullet('Verify the install in Survey', 'Use the items on the issued plans to record checklist answers, status and field notes. Export the field return from Survey using the original package.'),
        bullet('Review and apply the return in Plot', 'Preview numbered field changes. Resolve any ambiguous Device matches and accept only the changes you want to keep. Plot records accepted changes as one undo step.'),
      ], 'ol') + p(`See ${link('/docs/plot#job-handoff', 'Plot commands for the handoff')} or ${link('/docs/agents#prompt-recipes', 'ask an agent to help')}.`), 'field changes package import export handoff as built stage field return'],
      ['help-and-reference', 'Help and reference', list([
        `${link('/docs/account', 'Accounts and billing')}: sign in, plan limits, cancel, export and delete.`,
        `${link('/docs/requirements', 'Requirements')}: devices, browsers, offline work and file size limits.`,
        `${link('/docs/shortcuts', 'Keyboard shortcuts')} for all three apps.`,
        `${link('/docs/troubleshooting', 'Troubleshooting')}: find the message you see and what to do.`,
        `${link('/docs/glossary', 'Glossary')}: app terms and trade terms such as IDF, home run and riser.`,
        `${link('/docs/developers', 'Developer documentation')}: architecture, the .kvjob and .plt formats, and APIs.`,
      ]) + p(`Also see the ${link('/changelog', 'changelog')}, ${link('/security', 'security overview')} and ${link('/support', 'support')}.`), 'help account billing shortcuts troubleshooting glossary developers changelog security support'],
      ['choose-an-app', 'Choose an app', p(`Each app can be used on its own. See ${link('/pricing', 'plans and free tiers')} or ${link('/compare', 'how the suite compares')} with PDF, field and CAD tools.`)],
    ],
  };
}

export function surveyGuide(app) {
  const shortcuts = [
    ['Select marks', 'V'], ['Pan', 'M or hold Space'], ['Pen / Highlighter', 'P / H'],
    ['Eraser / Partial erase', 'E / Shift+E'], ['Text / Callout', 'T / Q'],
    ['Line / Arrow', 'L / A'], ['Rectangle / Ellipse', 'R / O'],
    ['Undo', 'Ctrl+Z or ⌘Z'],
  ];
  return {
    nav: 'Survey',
    title: 'Survey guide',
    desc: 'Mark up and measure PDF plans, run structured site surveys and turn field results into a workbook.',
    action: app,
    sections: [
      ['start', 'Start a Survey project', list([
        'Try a local PDF to get familiar with markup. Sign in to keep cloud projects and work across devices.',
        'Create or open a Project, then add the PDF drawing or plan set you want to work from.',
        'Use the markup tools for drawing notes. Switch to Survey mode and select a template when you need structured items and checklist answers.',
      ], 'ol')],
      ['markup-and-calibration', 'PDF markup and calibration', p('Use pen, text, callouts, arrows, clouds or highlights for markups, and count markers for running totals. Use OCR when you need text from a scanned drawing.') + list([
        'Open the measurement tools and choose Calibrate. Mark two endpoints of a known dimension on the drawing.',
        'Enter the real distance and units. Check against a second known dimension before measuring lines or areas.',
        'Check the scale again on a different drawing or detail. Use a known dimension on the part of the drawing you’re measuring.',
      ], 'ol'), 'scale distance area length OCR count annotations PDF'],
      ['templates-and-checklists', 'Templates and checklists', p('A template groups the work into modules, with Categories for what you inspect, checklist lines for what to ask, and entities for item statuses. Reuse the same template for the next project. Creating templates requires Pro.') + list([
        'Make a template with modules such as Ground Floor and a Category such as Doors. Add questions such as “Reader tested?” and pick the answer format each line needs.',
        'In Survey mode, place a marker at each item and choose its Category. Fill the checklist and add notes, photos or voice notes where they help.',
        'Use the results and counts to check what is still open. Export an .xlsx report from the app for the office.',
      ], 'ol'), 'Y N N/A check checklists excel templates categories status entities marker'],
      ['project-organization', 'Spaces, Sheet Sets, Issues and Reviews', list([
        bullet('Spaces', 'Group named regions on one or more pages. Selecting a Space focuses the view on those regions so you can work through a room or area.'),
        bullet('Sheet Sets', 'In Nightly, use Sheet Set view to move through the sheets together. Stepping to the next sheet replaces the current sheet in its tab.'),
        bullet('Issues', 'Use a Project’s Issues and Tasks lists to track findings with IDs and statuses. Filter the list or export it as CSV.'),
        bullet('Reviews', 'In Nightly, use document review to see status, owner and annotation count. Review stamps can show the outcome on the drawing.'),
      ]) + note('Workspace tools can depend on the build and enabled features. Check Nightly if an option is missing.'), 'sheet set drawing revisions issue tracking review stamps project areas'],
      ['offline-and-sync', 'Offline work and multi-tab sync', p('For cloud PDFs in Nightly, use <strong>Make available offline</strong> from the document menu while connected. Wait for Survey to show that the document is kept on this device. A cloud document you haven’t kept may require a connection to open.') + p('Check the save status while you work. Changes to an open document can sync between tabs, and pending edits on this device can sync to the cloud when you reconnect. Keep the original browser profile or app data until the work shows as synced.'), 'multi tab multi-tab offline device local cloud save sync no signal'],
      ['live-spreadsheets', 'Microsoft 365 and Google Sheets', p('Export an .xlsx file to open in Excel or Google Sheets. For a live link, open <strong>Live sync</strong> in the Survey tools and connect the Microsoft or Google account that owns or can edit the sheet. Live links need an eligible account and feature access. Google Sheets live sync is in Nightly.') + list([
        'Link a workbook or Google Sheet from the provider shown in the panel. Use Survey’s mapped rows and columns for sync.',
        'Make a test answer from Survey, check the linked sheet, then make a supported edit in the sheet and check Survey.',
        'Use the live sync status to check whether edits have reached both sides. Keep the sheet connected and online for the exchange.',
      ], 'ol'), 'Excel Microsoft 365 OneDrive Google Sheets two way live spreadsheets sync workbook export'],
      ['devices-and-shortcuts', 'Devices and keyboard shortcuts', p(`Survey is available on the web on phones, tablets and computers. Native iOS and Android builds and Electron desktop builds for macOS and Windows have separate release channels. The ${link('https://survey.kalvoe.com/devices', 'public device guide')} points to the browser for general access.`) + table('Common Survey shortcuts', ['Action', 'Default key'], shortcuts.map(([name, key]) => [name, `<kbd>${esc(key)}</kbd>`])), 'native iOS Android desktop Mac Windows phones ipad keyboard shortcuts hotkeys'],
      ['agent-access', 'Survey WebMCP and hosted MCP', p(`Use WebMCP with your signed-in Survey tab, or connect a remote client through Streamable HTTP at ${link('https://survey.kalvoe.com/mcp', 'survey.kalvoe.com/mcp')}. An approved read-only ${code('sat_')} token also works. Read ${agents}.`), 'agent API connector WebMCP MCP OAuth remote hosted token'],
      ['alternatives', 'Survey compared with PDF review tools', guideCompare('Survey', [
        [link(SOURCES.adobe, 'Adobe Acrobat'), 'Choose Acrobat for PDF editing, redaction, scan conversion and e-signature workflows. Choose Survey when the work is measured plans and field checklist data tied to each marker.'],
        [link(SOURCES.drawboard, 'Drawboard Projects'), 'Choose Projects for drawing revision review, issue tracking and coordinated markup. Choose Survey when verification uses reusable item checklists and spreadsheet outputs.'],
        [link(SOURCES.bluebeam, 'Bluebeam Revu'), 'Choose Revu for Windows-based takeoff, Studio reviews and plan-dependent batch workflows. Choose Survey for device-by-device field checks and a field return to Plot.'],
      ]) + p(`See the ${comparison}.`)],
    ],
  };
}

export function walkthruGuide(app) {
  return {
    nav: 'Walkthru',
    title: 'Walkthru guide',
    desc: 'Add photos, notes and recordings to a floor plan, then share the site walk with your team.',
    action: app,
    sections: [
      ['start', 'Start a floor plan walk', list([
        'Create a walkthrough and add a PDF floor plan. Use floors and pages to keep points tied to the correct drawing.',
        'Choose a template or set up Categories for the work, such as Doors, Cameras or Existing Equipment.',
        'Place Nodes where you find items on the plan. Add their notes, photos or audio while you are at the location.',
        'Review the plan and Node list after the walk. Fill in any missing details, then share or export.',
      ], 'ol'), 'floorplan pdf field walk site capture'],
      ['nodes-and-categories', 'Nodes, Categories and templates', p('A Node marks one finding or item at a point on the plan. A Category gives it a type, name, color and icon so your team can use the same labels through the walk. Make or reuse templates to start jobs with a shared set of Categories.') + p('Open a Node to correct its title, location or Category and review its notes and media. Use the Node list to find points that need more detail.'), 'node category template default field template setup'],
      ['recording-and-offline', 'Voice recording, transcription and recovery', p('Record audio in the walk and stop the recording when finished. Attach or review the capture in the context of the walk. Transcription runs after recording stops. Its availability depends on plan and server settings.') + list([
        'Open the plan while connected before going into a low-signal area.',
        'If an upload stalls, return to the same app and device to check pending uploads. If the mobile app closes mid-capture, reopen it on the same device so it can recover the recording.',
        'Keep the local app data until you see the audio in the walk. Check the transcript against the recording for room numbers, names and model numbers.',
      ], 'ol') + note('Walkthru can save recording work locally. Transcription uses the configured server and needs access to that server.'), 'voice audio AI transcript offline recording recovery upload no signal'],
      ['sharing-and-export', 'Email invites, public shares and exports', list([
        bullet('Email invite', 'Invite collaborators by email and choose the access the share dialog offers. Use invites when the person needs signed-in access.'),
        bullet('Public share', 'Copy the public link for a read-only review. Check what the link shows before sharing field photos or notes.'),
        bullet('PDF and CSV', 'Export the PDF when a reviewer needs the plan and walk context. Use CSV for a tabular list of Nodes. The markups list has its own CSV export.'),
        bullet('Suite package', `In Walkthru Nightly with Suite enabled, export a .kvjob to carry plan data into Plot. Preview the import and check the Category-to-Block match in Plot. See the ${workflow}.`),
      ]), 'public share email invite PDF CSV report export kvjob handoff Plot'],
      ['agent-access', 'Walkthru WebMCP and HTTP MCP', p(`When agent tools are available in your Walkthru build, use WebMCP in a signed-in tab and start with ${code('walkthru_whoami')}. The remote MCP endpoint is ${code('https://walkthru.kalvoe.com/api/mcp')} over Streamable HTTP. The same Survey-issued ${code('sat_')} credential can read your own records, including records on company walks. See ${agents} for rollout status and write access.`), 'agent API WebMCP MCP OAuth remote shared sat token'],
      ['alternatives', 'Walkthru compared with field tools', guideCompare('Walkthru', [
        [link(SOURCES.autodeskField, 'Autodesk Construction Cloud / PlanGrid'), 'Autodesk Forma Build covers project-wide construction workflows and is Autodesk’s path for PlanGrid users. Walkthru focuses on a site visit and its handoff to the systems design team.'],
        [link(SOURCES.fieldwire, 'Fieldwire'), 'Fieldwire has plan-based task management, checklists and reporting. Walkthru is a fit when the core job is capturing conversations and evidence at points on a floor plan.'],
        [link(SOURCES.companycam, 'CompanyCam'), 'CompanyCam is built for job photo documentation, with reports and checklists across many jobs. Walkthru ties each photo, note and recording to a point on the floor plan and hands the walk to design.'],
        ['Camera roll and spreadsheet', 'Manual capture works for a small visit. Walkthru keeps the floor, point, media and export together so the office can trace each finding to the plan.'],
      ]) + p(`See the ${comparison}.`)],
    ],
  };
}

export function plotGuide(app) {
  return {
    nav: 'Plot',
    title: 'Plot guide and CLI reference',
    desc: 'Draw building systems plans, reuse install details and issue coordinated sheets and schedules.',
    action: app,
    sections: [
      ['start', 'Start a design in Plot', p('Plot is CAD for building systems. Use it to place devices on floor plans and prepare shop drawings for systems such as access control and video surveillance. Plot is in early access.') + list([
        'Open a sample or create a Job. For local work the Job stores its design in a .plt file.',
        'Set up the plan Sheets, bring in a floor plan and confirm the view scale before you place Devices.',
        'Check tags, schedules and drawing output before issuing the PDF set.',
      ], 'ol'), 'CAD building systems shop drawings Job PLT floor plan'],
      ['typicals', 'Typicals and the Typicals Library', p('A Typical is a reusable install detail. It can describe parts, how their terminals connect and how a device should be installed. Devices point to the Typical so the drawing keeps a link to its detail.') + list([
        'Find the closest detail in the Typicals Library and bring a copy into the current Job.',
        'Check the parts, wiring and notes before assigning Devices to it. Details edited in a job belong to that job.',
        'Use Typical references on the plans and check the generated detail Sheets before issue.',
      ], 'ol'), 'typicals library wiring typical reusable installation details terminal cable'],
      ['devices-and-sheets', 'Devices, tags, Sheets and Schedules', list([
        bullet('Block and Device', 'A Block is the symbol from the stencil. A Device is one instance of that Block, either placed on a Sheet or held on the Schedule.'),
        bullet('Placement and tags', 'Choose a Block and drop it on a plan Sheet. Assign a Typical and check the generated tag. Use Device renumbering when the plan order or tag sequence changes.'),
        bullet('Sheets', 'A Sheet carries a drawing number and Viewport. Use the plan Sheets for placement and detail Sheets for install drawings. Viewport coordinates in CLI placement examples are inches, with y increasing down the Sheet.'),
        bullet('Schedules', 'Review the Device and cable data in the job Schedules. Change devices in the model so the schedule reflects the actual design.'),
      ]), 'placement tagging renumber devices symbols stencil schedule sheet viewport'],
      ['job-handoff', 'Import .kvjob and apply field changes', p(`Preview the Walkthru package before importing it. Use the exact Category name and the Block shown by Plot if you need to make a match. Keep the Plot export, then preview the Survey return and accept the numbered changes you want. See the ${workflow}.`) + codeBlock('Plot package commands', [
        'plot job import-kvjob "Maple School" ./Walk.kvjob --dry-run',
        'plot job import-kvjob "Maple School" ./Walk.kvjob --block "Cameras=C" --dry-run',
        'plot job export-kvjob "Maple School" --out /absolute/path/For-Survey.kvjob',
        'plot job field-changes "Maple School" ./Field-Return.kvjob',
        'plot job field-changes "Maple School" ./Field-Return.kvjob --accept 1,3',
      ].join('\n')) + p('The Block code and numbered changes are examples. Use the values from your preview. Remove <code>--dry-run</code> from the import once the mapping is right.'), 'field-changes export-kvjob import-kvjob suite walkthru survey return'],
      ['cli', 'Plot CLI reference', plotCliReference(), 'terminal command flags job new typical library sheet device block tags schedule actions --dry-run --nightly'],
      ['agent-access', 'Plot WebMCP and local stdio', p(`Open a project to use its WebMCP tools in a supported browser. To work from a local client, run ${code('plot mcp')} over stdio with a .plt file or a running local Plot server. See ${agents}.`)],
      ['alternatives', 'Plot compared with drawing tools', guideCompare('Plot', [
        [link(SOURCES.autocad, 'Autodesk AutoCAD'), 'AutoCAD is broad 2D and 3D CAD with DWG workflows and discipline toolsets. Plot gives building systems teams job-specific Device, Typical and schedule workflows.'],
        [`${link(SOURCES.visio, 'Microsoft Visio')} / ${link(SOURCES.dtools, 'D-Tools')}`, 'Visio is a general diagramming tool. D-Tools supports integrators with proposals, design and project delivery. Plot centers on floor plans, installation details and issued sheets.'],
        [link(SOURCES.rayon, 'Rayon'), 'Rayon is a browser-based CAD tool for drawing and collaborating on floor plans. Plot links placed Devices to tags, install details and schedules.'],
      ]) + p(`See the ${comparison}.`)],
    ],
  };
}
