import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { degrees, PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import { stripeCheckoutHistory } from '../supabase/functions/_shared/stripeCheckoutHistory.js';
import { acceptsCompanySubscription, companyBillingStatus } from '../supabase/functions/_shared/companyBilling.js';
import { workbookTemplate } from '../supabase/functions/_shared/workspaceAgentFiles.js';
import { pdfPageInfo } from '../supabase/functions/_shared/workspaceAgentPdf.js';
import { jobPagesOf, withReturnPageSizes } from '../supabase/functions/_shared/suite/jobReturn.js';
import { pinLinkToApp } from '../supabase/functions/send-email/policy.js';
import { companyInviteUrl } from '../supabase/functions/send-invite-email/handler.js';
import { onRequest } from '../functions/.well-known/oauth-protected-resource/mcp.js';

test('Stripe history catches old trials and live subscriptions on additional customers', async () => {
  const seen = [];
  const history = {
    old: [{ status: 'canceled', trial_end: 123 }],
    duplicate: [{ status: 'past_due' }],
  };
  const stripe = {
    customers: { async *list({ email }) {
      assert.equal(email, 'buyer@example.com');
      yield { id: 'old' };
      yield { id: 'duplicate' };
    } },
    subscriptions: { async *list({ customer, status }) {
      assert.equal(status, 'all');
      seen.push(customer);
      yield* history[customer] || [];
    } },
  };
  assert.deepEqual(await stripeCheckoutHistory(stripe, 'buyer@example.com', 'first'),
    { hadSubscription: true, liveCustomerId: 'duplicate' });
  assert.deepEqual(seen, ['first', 'old', 'duplicate']);
  assert.deepEqual(await stripeCheckoutHistory(stripe, null, 'old'),
    { hadSubscription: true, liveCustomerId: null });
  assert.deepEqual(await stripeCheckoutHistory(stripe, null, 'first'),
    { hadSubscription: false, liveCustomerId: null });
});

test('company events cannot replace an active plan with a different subscription', () => {
  assert.equal(acceptsCompanySubscription({ stripe_subscription_id: 'current', billing_status: 'active' }, 'old'), false);
  assert.equal(acceptsCompanySubscription({ stripe_subscription_id: 'current', billing_status: 'canceled' }, 'new'), true);
  assert.equal(acceptsCompanySubscription({ stripe_subscription_id: 'current', billing_status: 'active' }, 'current'), true);
  assert.equal(companyBillingStatus('unpaid'), 'canceled');
  assert.equal(companyBillingStatus('paused'), 'canceled');
  assert.equal(companyBillingStatus('past_due'), 'past_due');
});

test('Excel import reads typed headers and rejects empty sheets', () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Doors');
  const date = new Date('2026-05-01T00:00:00Z');
  sheet.addRow([{ richText: [{ text: 'Door' }, { text: ' ID' }] }, 0, false, { formula: '1+1', result: 2 }, date]);
  assert.deepEqual(workbookTemplate(book, { name: 'Audit' }).modules[0].categories[0].checklist,
    ['Door ID', '0', 'false', '2', date.toISOString()]);
  book.addWorksheet('Blank');
  assert.throws(() => workbookTemplate(book, { name: 'Audit' }), /Blank.*no usable checklist headers/);
});

test('a marker-free Walkthru page reads rotation from the bundled PDF', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]).setRotation(degrees(90));
  const zip = new JSZip();
  zip.file('pages/door.pdf', await pdf.save());
  const manifest = await withReturnPageSizes({
    sourceApp: 'walkthru',
    job: { name: 'Walk' },
    pages: [{ pageId: 'door', file: 'pages/door.pdf', widthPt: 612, heightPt: 792 }],
  }, async (file) => pdfPageInfo(await zip.file(file).async('uint8array')));
  const doc = { documentId: 'document', name: 'Walk', markers: {} };
  assert.deepEqual([...jobPagesOf([doc], manifest).values()][0].page,
    { width: 792, height: 612, rotation: 90 });
  doc.pageSizes = { 1: { width: 800, height: 600, rotation: 180 } };
  assert.deepEqual([...jobPagesOf([doc], manifest).values()][0].page, doc.pageSizes[1]);
});

test('suite invite links keep the intended app host', () => {
  for (const [host, template] of [
    ['survey.kalvoe.com', 'document-invite'],
    ['walkthru.kalvoe.com', 'walkthru-invite'],
    ['plot.kalvoe.com', 'plot-invite'],
  ]) {
    const link = `https://${host}/invite?token=example#continue`;
    assert.equal(pinLinkToApp(link, template), link);
  }
  assert.equal(companyInviteUrl('https://survey.kalvoe.com'), 'https://survey.kalvoe.com/?settings=company');
});

test('OAuth metadata uses the same public host as the MCP proxy', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response());
  for (const [host, via] of [['survey.kalvoe.com', 'suite'], ['surveytool.app', 'site']]) {
    await onRequest({ request: new Request(`https://${host}/.well-known/oauth-protected-resource/mcp`) });
    assert.equal(new URL(fetch.mock.calls.at(-1).arguments[0]).searchParams.get('via'), via);
  }
});

test('PDF upload validates template access before writing and returns every page size', async () => {
  const { uploadWorkspacePdf } = await import('../supabase/functions/_shared/workspaceAgentFiles.js');
  const templateId = '20000000-0000-4000-8000-000000000001';
  const projectId = '20000000-0000-4000-8000-000000000002';
  const userId = '20000000-0000-4000-8000-000000000003';
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]);
  pdf.addPage([200, 500]).setRotation(degrees(90));
  const args = { project_id: projectId, template_id: templateId, filename: 'doors.pdf', file_base64: Buffer.from(await pdf.save()).toString('base64') };
  const writes = [];
  let templateOwner = 'different-user';
  const db = {
    rpc: async () => ({ data: true }),
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    from(table) {
      let inserted = null;
      const query = {
        select: () => query, eq: () => query, is: () => query,
        limit: () => query, order: () => query,
        maybeSingle: async () => ({
          data: { templates: { id: templateId, user_id: templateOwner }, projects: { id: projectId } }[table] || null,
        }),
        insert: (row) => { inserted = row; writes.push(row); return query; },
        single: async () => ({ data: inserted }),
        upsert: async (rows) => { writes.push(...rows); return { error: null }; },
      };
      return query;
    },
  };
  await assert.rejects(uploadWorkspacePdf(db, userId, args), /template you own/);
  assert.deepEqual(writes, []);
  templateOwner = userId;
  const result = await uploadWorkspacePdf(db, userId, args);
  assert.deepEqual(result.pages, [{ page: 1, width: 612, height: 792 }, { page: 2, width: 500, height: 200 }]);
  assert.deepEqual(writes[1], { document_id: result.id, template_id: templateId, linked_by: userId });
  assert.equal(writes[0].agent_page_sizes[1].rotation, 90);
});
