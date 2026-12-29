import { code, link, note, p, table } from './docs-layout.mjs';

export const SOURCES = {
  adobe: 'https://www.adobe.com/acrobat/plans',
  adobeAgent: 'https://helpx.adobe.com/acrobat/web/use-acrobat-extensions/acrobat-for-chatgpt/pdf-tasks-in-chatgpt.html',
  drawboard: 'https://www.drawboard.com/pricing',
  drawboardMobile: 'https://www.drawboard.com/projects/ios-project',
  bluebeam: 'https://www.bluebeam.com/pricing/',
  autocad: 'https://www.autodesk.com/products/autocad/overview?tab=subscription&term=1-YEAR',
  autodeskField: 'https://help.autodesk.com/cloudhelp/ENU/Build-GS/files/Getting_Started_Build_PG_Users.html',
  autodeskDownload: 'https://help.autodesk.com/cloudhelp/ENG/Build-Mobile/files/download-project/Download_Project_Initial.html',
  autodeskAgent: 'https://aps.autodesk.com/blog/building-agentic-ai-whats-new-autodesk-platform-services',
  autodeskPricing: 'https://construction.autodesk.com/contact/get-pricing/',
  fieldwire: 'https://www.fieldwire.com/pricing/',
  companycam: 'https://companycam.com/pricing',
  rayon: 'https://www.rayon.design/',
  dtools: 'https://www.d-tools.com/',
  visio: 'https://www.microsoft.com/en-us/microsoft-365/visio/flowchart-software',
};
export const comparison = link('/compare', 'suite comparison');
const cost = (amount) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

export function compareGuide(suite, money) {
  const core = 330;
  const max = 590;
  const field = 39;
  const cad = 2095;
  return {
    nav: 'Compare',
    title: 'Kal Voe vs. Adobe, Drawboard, Bluebeam, Autodesk and Fieldwire',
    desc: 'Compare PDF review, field capture and CAD choices by what they do, what they cost and how the tools work together.',
    sections: [
      ['capabilities', 'Compare by the work you do', table('Product strengths and trade-offs', ['Product', 'Use it for', 'Offline and automation'], [
        ['Kal Voe Suite', 'Walkthru for floor plan walks and capture, Plot for tagged systems drawings and schedules, Survey for measured PDF markups and field checklists.', `Local files and offline capture where supported. Browser WebMCP in supported builds, hosted MCP for Survey, and local stdio MCP and CLI for Plot. Walkthru hosted MCP is in rollout. ${link('/docs/agents', 'Agent guide')}`],
        [link(SOURCES.adobe, 'Adobe Acrobat'), 'PDF editing, conversion, OCR, redaction and e-signatures. Studio adds AI Assistant and PDF Spaces.', `Desktop PDF work can use local files. Acrobat also has a ${link(SOURCES.adobeAgent, 'ChatGPT connector for PDF tasks')}.`],
        [link(SOURCES.drawboard, 'Drawboard Projects'), 'Drawing markup, revision review, synced comments and issue tracking.', `Download drawings for offline work on iOS. Enterprise offers a public API and webhooks. ${link(SOURCES.drawboardMobile, 'Drawboard Projects on iOS')}`],
        [link(SOURCES.bluebeam, 'Bluebeam Revu'), 'Windows construction PDF workflows, takeoff and Studio collaboration. Advanced batch and Excel tools depend on the plan.', 'Revu can mark up local PDFs. Studio offline access depends on preparation and plan. Bluebeam lists MCP on Max.'],
        [link(SOURCES.autocad, 'Autodesk AutoCAD'), 'General 2D and 3D drafting in DWG and specialized toolsets.', `Installed CAD for local drawings. Autodesk also offers ${link(SOURCES.autodeskAgent, 'agent tooling through Autodesk Platform Services')}.`],
        [link(SOURCES.fieldwire, 'Fieldwire'), 'Plan viewing, task management, punch lists, checklists and reports for construction teams.', 'Web, iOS and Android apps.'],
        [link(SOURCES.companycam, 'CompanyCam'), 'Photo documentation for contractors, with reports, checklists and job timelines.', 'iOS and Android apps.'],
        [link(SOURCES.autodeskField, 'Autodesk Forma Build / PlanGrid'), 'Construction project coordination, including sheets and field workflows.', `Download projects in the mobile app before going offline. ${link(SOURCES.autodeskDownload, 'Autodesk mobile download guide')}`],
      ])],
      ['handoff', 'What carries from field to design', p(`The Kal Voe ${code('.kvjob')} handoff keeps plan context and shared item IDs with the job. Start with a Walkthru package, review Category mapping in Plot, send issued plans and placed Devices to Survey, then review the returned field changes in Plot. The handoff is in Nightly in Walkthru and Survey. ${link('/docs#suite-workflow', 'See each step')}`) + p('For a mixed stack, check how marked PDFs, issue lists and device records will move between the apps you choose. Ask the field and CAD teams to try a real revision round trip before settling on a workflow.')],
      ['pricing', 'Compare published prices', table('Example US list prices', ['Product or plan', 'Published price'], [
        [link('/pricing', 'Kal Voe Suite'), `<strong>${money(suite.monthly)}/month</strong> or ${money(suite.yearly)}/year per person for the suite. Plot is free in early access.`],
        [link(SOURCES.adobe, 'Adobe Acrobat Pro'), '$19.99/month on an annual individual plan, billed monthly.'],
        [link(SOURCES.drawboard, 'Drawboard Projects'), 'With monthly billing, Team costs USD 29 and Growth costs USD 39 per user per month.'],
        [link(SOURCES.bluebeam, 'Bluebeam Revu Core / Max'), `$${core}/user/year for Core. $${max}/user/year for Max at introductory pricing.`],
        [link(SOURCES.autocad, 'Autodesk AutoCAD'), `$2,095/year or $260 on a monthly subscription.`],
        [link(SOURCES.autodeskPricing, 'Autodesk Forma'), 'Get a quote for the configuration your team needs.'],
        [link(SOURCES.fieldwire, 'Fieldwire Pro'), `$${field}/user/month, billed annually.`],
        [link(SOURCES.companycam, 'CompanyCam Core'), '$63/month with 1 user included, billed annually.'],
      ]) + p(`For one person, Revu Core plus Fieldwire Pro is about <strong>${cost(core / 12 + field)}/month</strong> at annual rates. Revu Max, Fieldwire Pro and AutoCAD together are about <strong>${cost((max + cad) / 12 + field)}/month</strong> at annual rates. These examples show how adding tools changes the cost. The products cover different work, and seats can be assigned to different people.`) + note('US list prices checked on each company’s own pricing page on December 12, 2026. Taxes, regional offers, renewal rates and negotiated terms can change the totals.'), 'cost seats comparison prices $24 $60 $250 bluebeam adobe autocad drawboard fieldwire companycam'],
      ['evaluate', 'Try the work on your own plans', p(`Run a small walk on a floor plan, build a design Sheet from it and send a field change back. Check the output your office needs, whether that is a drawing set, a Device schedule or a survey workbook.`) +
        '<div class="docs-actions"><a href="/docs" class="btn ghost">Read the guides</a><a href="/pricing" class="btn primary">See Kal Voe pricing</a></div>'],
    ],
  };
}
