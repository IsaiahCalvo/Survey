import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import {
    renderEmailLayout,
    emailButton,
    emailFileCard,
    emailQuote,
    emailDetailRows,
    emailDate,
    EMAIL_DANGER,
    EMAIL_P_STYLE as P,
    EMAIL_MUTED_STYLE as MUTED,
    EMAIL_FINE_STYLE as FINE,
    EMAIL_LIST_STYLE as LIST,
} from '../_shared/emailLayout.ts';
import { resolveBrevoApiKey } from './config.ts';
import { SUITE_TEMPLATES, WALKTHRU_BRAND, emailSenderFor } from './suiteTemplates.ts';
import { parseBody, s } from '../_shared/inputSchema.js';
import { inviteMessage } from '../_shared/inviteMessage.js';
import { emailPlainText } from '../_shared/emailPlainText.js';
import { agentOverLimit, AGENT_RATE_LIMITED_MESSAGE } from '../_shared/agentSession.ts';
import {
    authorizeUserSend,
    escapeLikePattern,
    pickBindingInviteRow,
    sanitizeSubject,
    userTemplateSubject,
    pinLinkToApp,
    sharedThing,
} from './policy.js';
import { GUEST_REFUSED_MESSAGE, isGuestUser } from '../_shared/guestSession.js';
import { needsSecondStep } from '../_shared/secondStep.js';

// Transactional email via Brevo. Consolidated 2026-07-05 so the whole app uses
// ONE email service — Brevo also sends the Supabase Auth login/reset emails.
const BREVO_API_KEY = resolveBrevoApiKey(Deno.env.get('BREVO_API_KEY'));
const EMAIL_FROM = Deno.env.get('KALVOE_EMAIL_FROM');

type CallerContext =
    | { type: 'service' }
    | { type: 'user'; authHeader: string }
    | null;

// Classify the caller before sending anything. Two legitimate callers exist:
//   1. The stripe-webhook function, which calls us with the service-role key
//      (trusted infrastructure — recipient/template are server-derived there).
//   2. The app / send-invite-email, calling with the signed-in user's JWT.
//      These go through the KAL-439 policy (template allowlist + recipient
//      binding + rate limit + free-tier invite gate) in ./policy.js.
// Anyone else (e.g. an anonymous request bearing only the public anon key) is
// rejected, so this function can't be driven as an open phishing/spam relay.
async function classifyCaller(req: Request): Promise<CallerContext> {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return null;

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return null;

    // Trusted server-to-server caller (stripe-webhook).
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (serviceKey && token === serviceKey) return { type: 'service' };

    // Otherwise require a real, signed-in user (not the anonymous public key).
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !anonKey) return null;
    if (token === anonKey) return null;

    try {
        const supabase = createClient(supabaseUrl, anonKey);
        const { data: { user }, error } = await supabase.auth.getUser(token);
        return !error && user && !isGuestUser(user) && !needsSecondStep(token, user) ? { type: 'user', authHeader } : null;
    } catch {
        return null;
    }
}

// Caller-scoped client: every binding lookup runs under the CALLER's own RLS
// authority (owner-select policies on *_invites, owner-visible rows on
// *_collaborators) — never the service role.
function callerScopedClient(authHeader: string) {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    return createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

const INVITE_TABLES = ['document_invites', 'project_invites', 'template_invites'];
const COLLABORATOR_TABLES = ['document_collaborators', 'project_collaborators', 'template_collaborators'];

function policyDeps(authHeader: string) {
    const caller = callerScopedClient(authHeader);
    return {
        findInviteRowForRecipient: async (email: string) => {
            const pattern = escapeLikePattern(email);
            // Gather recent rows from ALL invite tables, then let the policy's
            // picker choose: a fresh (pending) row outranks stale ones no
            // matter which table or how old, so a stale revoked document
            // invite can never shadow a live project/template invite.
            const candidates: Array<{
                revokedAt: string | null;
                acceptedAt: string | null;
                expiresAt: string | null;
                createdAt: string | null;
            }> = [];
            for (const table of INVITE_TABLES) {
                const { data, error } = await caller
                    .from(table)
                    .select('revoked_at, accepted_at, expires_at, created_at')
                    .ilike('target_email', pattern)
                    .order('created_at', { ascending: false })
                    .limit(5);
                if (error || !data) continue;
                for (const row of data) {
                    candidates.push({
                        revokedAt: row.revoked_at ?? null,
                        acceptedAt: row.accepted_at ?? null,
                        expiresAt: row.expires_at ?? null,
                        createdAt: row.created_at ?? null,
                    });
                }
            }
            return pickBindingInviteRow(candidates);
        },
        findCompanyInviteForRecipient: async (email: string) => {
            // organization_invites stores the address lowercased and trimmed.
            const { data, error } = await caller
                .from('organization_invites')
                .select('id')
                .eq('email', email)
                .is('accepted_at', null)
                .is('revoked_at', null)
                .is('declined_at', null)
                .gt('expires_at', new Date().toISOString())
                .limit(1);
            if (error || !data || !data.length) return null;
            return data[0];
        },
        findActiveCollaboratorForRecipient: async (email: string) => {
            const pattern = escapeLikePattern(email);
            for (const table of COLLABORATOR_TABLES) {
                const { data, error } = await caller
                    .from(table)
                    .select('id')
                    .ilike('email', pattern)
                    .eq('status', 'active')
                    .limit(1)
                    .maybeSingle();
                if (!error && data) return data;
            }
            return null;
        },
        // Walkthru invites (walkthru schema). These database functions hand
        // back an invite only to someone who manages it (seeing the row is
        // not enough: the invited person can see their own).
        findWalkthruInviteForMail: async (inviteId: string) => {
            const { data, error } = await caller
                .schema('walkthru')
                .rpc('walkthrough_invite_mail', { p_invite_id: inviteId });
            const row = Array.isArray(data) ? data[0] : data;
            if (error || !row) return null;
            return {
                email: row.invitee_email,
                walkthroughId: row.walkthrough_id,
                walkthroughName: row.walkthrough_name,
                role: row.role,
                expiresAt: row.expires_at ?? null,
            };
        },
        findWalkthruCompanyInviteForMail: async (inviteId: string) => {
            const { data, error } = await caller
                .schema('walkthru')
                .rpc('organization_invite_mail', { p_invite_id: inviteId });
            const row = Array.isArray(data) ? data[0] : data;
            if (error || !row) return null;
            return {
                email: row.invited_email,
                organizationName: row.organization_name,
                role: row.role,
                token: row.token,
                expiresAt: row.expires_at,
            };
        },
        claimSendBudget: async (template: string, recipient: string, isInvite: boolean) => {
            const { data, error } = await caller.rpc('claim_email_send', {
                p_template: template,
                p_recipient: recipient,
                p_is_invite: isInvite,
            });
            if (error) {
                console.error('[send-email] claim_email_send RPC failed:', error.message);
                return 'error';
            }
            return data;
        },
    };
}

const corsHeaders = {
    // ⚠️ INTENTIONAL — do NOT tighten to an origin allowlist (false positive if an
    // audit flags it). Same bundle ships to web + Electron prod (file:// → Origin:
    // null) + Capacitor iOS/Android; an allowlist CORS-breaks email/Excel/payments
    // on desktop+mobile, and Electron would then need Origin:null allowed — the very
    // hole tightening tries to close. Bearer-token auth (not cookies) ⇒ '*' is
    // non-exploitable. Why: CLAUDE.md "DO NOT BREAK" + HANDOFF-post-launch-hardening.md
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
    // Handle CORS preflight requests
    if (req.method === 'OPTIONS') {
        return new Response(null, { headers: corsHeaders });
    }

    // Reject unauthenticated callers before doing any work.
    const caller = await classifyCaller(req);
    if (!caller) {
        return new Response(
            JSON.stringify({ error: 'Unauthorized' }),
            {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            }
        );
    }

    // Fail closed before parsing or attempting delivery. Never coerce a missing
    // secret into an invalid header and never log the secret value.
    if (!BREVO_API_KEY) {
        console.error('[send-email] BREVO_API_KEY is not configured');
        return new Response(
            JSON.stringify({ error: 'Email delivery is temporarily unavailable' }),
            {
                status: 503,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            }
        );
    }

    try {
        const parsed = parseBody({
            to: s.string({ max: 320, optional: true }),
            subject: s.string({ max: 500, optional: true }),
            template: s.string({ max: 80, pattern: /^[a-z0-9-]+$/, optional: true }),
            data: s.record({ maxBytes: 32 * 1024, optional: true }),
        }, await req.json());
        if (!parsed.ok) {
            return new Response(
                JSON.stringify({ error: parsed.error }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }
        const { to, subject, template } = parsed.value as { to?: string, subject?: string, template?: string };
        let data = (parsed.value as { data?: Record<string, any> }).data;

        if (!to || !subject || !template) {
            return new Response(
                JSON.stringify({ error: 'Missing required fields: to, subject, template' }),
                {
                    status: 400,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                }
            );
        }

        // KAL-439: user-JWT callers go through the full policy — template
        // allowlist, recipient binding (caller-scoped RLS), free-tier invite
        // gate, and the per-user rate limit. Service-role callers
        // (stripe-webhook) are trusted infrastructure and skip this.
        let recipient = String(to);
        if (caller.type === 'user') {
            if (await agentOverLimit(caller.authHeader, 'send-email', callerScopedClient(caller.authHeader))) {
                return new Response(
                    JSON.stringify({ error: AGENT_RATE_LIMITED_MESSAGE }),
                    { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
                );
            }
            const verdict = await authorizeUserSend(
                { template: String(template), to: String(to), data: data || {} },
                policyDeps(caller.authHeader),
            );
            if (!verdict.ok) {
                console.warn(`[send-email] rejected ${template} send: ${verdict.error}`);
                return new Response(
                    JSON.stringify({ error: verdict.error }),
                    {
                        status: verdict.status,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    }
                );
            }
            recipient = verdict.recipient;
            // Walkthru invites: the email is built from the invite record.
            if (verdict.mailData) data = { ...verdict.mailData, ...(data?.message ? { message: data.message } : null) };
        }
        const safeSubject = caller.type === 'user'
            ? userTemplateSubject(String(template), data || {})
            : sanitizeSubject(subject, 'Notification from Survey');

        // Email templates. Every template renders through the shared branded
        // frame (supabase/functions/_shared/emailLayout.ts) — see
        // docs/design/email-style-guide.md. Reskins preserve each message's
        // information and links; copy is sentence case per the copy style guide.
        // A project or a template is named in the sentence; only a document
        // gets the file card with its PDF badge.
        const thisThing = (data: any) => {
            const { word, name } = sharedThing(data.documentName);
            return word === 'document' ? 'this document' : `the ${word} <strong>${name}</strong>`;
        };
        const fileCard = (data: any, meta: string) => sharedThing(data.documentName).word === 'document'
            ? emailFileCard(data.documentName || 'Shared document', meta)
            : '';
        // The plan mails name the app the buyer pays for (KAL-1046): a Walkthru
        // buyer was told to open Survey to cancel.
        const planApp = (data: any) => data.app === 'walkthru'
            ? { name: 'Walkthru', brand: WALKTHRU_BRAND, accent: WALKTHRU_BRAND.accent }
            : { name: 'Survey', brand: undefined, accent: undefined };
        const templates = {
            // Walkthru and Plot invites: same frame, each app's own name.
            ...SUITE_TEMPLATES,

            // Sent when a plan starts: the trial end, price, billing period,
            // automatic renewal and how to cancel, as auto-renewal law wants.
            'subscription-started': (data: any) => renderEmailLayout({
                heading: data.trialEndDate ? 'Your free trial has started' : 'Your subscription has started',
                preheader: data.trialEndDate
                    ? `Your ${data.planName || 'Survey Pro'} trial runs until ${data.trialEndDate}.`
                    : `Your ${data.planName || 'Survey Pro'} subscription is active.`,
                footerReason: `You're receiving this because you started a ${data.planName || planApp(data).name} subscription.`,
                brand: planApp(data).brand,
                bodyHtml:
                    `<p style="${P}">Hi${data.firstName ? ' ' + data.firstName : ''},</p>` +
                    (data.trialEndDate
                        ? `<p style="${P}">Your free trial of <strong>${data.planName || 'Survey Pro'}</strong> has started. Unless you cancel before <strong>${data.trialEndDate}</strong>, it becomes a paid subscription on that date and renews automatically every ${data.interval || 'month'} until you cancel.</p>`
                        : `<p style="${P}">Your <strong>${data.planName || 'Survey Pro'}</strong> subscription has started and renews automatically every ${data.interval || 'month'} until you cancel.</p>`) +
                    emailDetailRows([
                        ['Plan', String(data.planName || 'Survey Pro')],
                        ['Price', data.amount ? `${data.amount} per ${data.interval || 'month'}` : 'As shown at checkout'],
                        ...(data.trialEndDate ? [['First charge', String(data.trialEndDate)] as [string, string]] : []),
                    ]) +
                    `<p style="${P}"><strong>To cancel:</strong> open ${planApp(data).name} and go to Settings, then Subscription. You keep the plan until the end of the period you paid for and are not charged again.</p>` +
                    emailButton(`Open ${planApp(data).name}`, data.portalUrl, true, planApp(data).accent) +
                    `<p style="${MUTED}" class="em-mut">Questions? Reply to this email for support.</p>`,
            }),

            'trial-ending': (data: any) => renderEmailLayout({
                heading: 'Your trial is ending soon',
                preheader: `Your ${data.planName || 'Pro'} trial ends on ${data.trialEndDate}.`,
                footerReason: `You're receiving this because you have a ${data.planName || 'Survey Pro'} trial.`,
                brand: planApp(data).brand,
                bodyHtml:
                    `<p style="${P}">Hi${data.firstName ? ' ' + data.firstName : ''},</p>` +
                    `<p style="${P}">Your ${data.planName || 'Pro'} trial will end in <strong>${data.daysLeft} days</strong> on ${data.trialEndDate}.</p>` +
                    `<p style="${P}">To continue enjoying all Pro features, no action is needed — your subscription will automatically start at the plan price you chose.</p>` +
                    `<p style="${P}"><strong>Want to cancel?</strong> You can do so anytime before ${data.trialEndDate} with no charge.</p>` +
                    emailButton('Manage subscription', data.portalUrl, true, planApp(data).accent) +
                    `<p style="${MUTED}" class="em-mut">Questions? Reply to this email for support.</p>`,
            }),

            'payment-failed': (data: any) => renderEmailLayout({
                heading: 'Payment failed',
                headingColor: EMAIL_DANGER,
                preheader: `We couldn't process your ${data.planName || 'Pro'} payment.`,
                footerReason: `You're receiving this because a payment on your ${data.planName || 'Survey'} subscription failed.`,
                brand: planApp(data).brand,
                bodyHtml:
                    `<p style="${P}">Hi${data.firstName ? ' ' + data.firstName : ''},</p>` +
                    `<p style="${P}">We were unable to process your payment for ${data.planName || 'your Pro subscription'}.</p>` +
                    `<p style="${P}"><strong>What happens now?</strong></p>` +
                    `<ul style="${LIST}">` +
                    `<li>Your subscription is currently <strong>past due</strong></li>` +
                    `<li>We'll retry the payment in a few days</li>` +
                    `<li>If payment fails again, your subscription may be canceled</li>` +
                    `</ul>` +
                    emailButton('Update payment method', data.portalUrl, true, planApp(data).accent) +
                    `<p style="${MUTED}" class="em-mut">Questions? Reply to this email for support.</p>`,
            }),

            // Sent the moment a user schedules a cancellation (owner-reported
            // 2026-08-30: cancelling produced no confirmation at all until the
            // plan actually lapsed weeks later). Distinct from
            // 'subscription-canceled', which fires when the plan really ends.
            'subscription-cancel-scheduled': (data: any) => renderEmailLayout({
                heading: 'Cancellation confirmed',
                preheader: `Your ${data.planName || 'Pro'} ${data.trial ? 'trial' : 'plan'} stays active until ${data.endDate || 'the end of your billing period'}.`,
                footerReason: `You're receiving this because you canceled your ${data.planName || 'Survey'} subscription.`,
                brand: planApp(data).brand,
                bodyHtml:
                    `<p style="${P}">Hi${data.firstName ? ' ' + data.firstName : ''},</p>` +
                    `<p style="${P}">Your cancellation went through. ${data.trial ? 'You won\'t be charged.' : 'No further charges will be made.'}</p>` +
                    `<ul style="${LIST}">` +
                    `<li>You keep <strong>${data.planName || 'Pro'}</strong> until <strong>${data.endDate || 'the end of your current billing period'}</strong>${data.trial ? '' : ' — you already paid for it'}</li>` +
                    `<li>After that you move to the Free plan automatically</li>` +
                    `<li>Your documents and data stay exactly where they are</li>` +
                    `</ul>` +
                    emailButton('Manage subscription', data.portalUrl, true, planApp(data).accent) +
                    `<p style="${MUTED}" class="em-mut">Changed your mind? You can resume your plan any time before ${data.endDate || 'it ends'} from ${data.planName ? 'Settings, under Subscription' : 'Account Settings'}.</p>`,
            }),

            // The day the plan really ends: canceled earlier, or a payment that
            // never went through, so it doesn't say which.
            'subscription-canceled': (data: any) => renderEmailLayout({
                heading: 'Your plan has ended',
                preheader: `You're on the Free plan now. Nothing was deleted.`,
                footerReason: `You're receiving this because your ${data.planName || 'Survey'} subscription ended.`,
                brand: planApp(data).brand,
                bodyHtml:
                    `<p style="${P}">Hi${data.firstName ? ' ' + data.firstName : ''},</p>` +
                    `<p style="${P}">Your <strong>${data.planName || 'Survey Pro'}</strong> plan has ended, and you're on the Free plan now.</p>` +
                    `<ul style="${LIST}">` +
                    `<li>Nothing was deleted. Everything you made is still in your account</li>` +
                    `<li>If you have more than the Free plan allows, it stays, but you can't add more</li>` +
                    `<li>To get your plan back, open ${planApp(data).name}, then Settings, then Subscription</li>` +
                    `</ul>` +
                    emailButton(`Open ${planApp(data).name}`, data.portalUrl || 'https://survey.kalvoe.com', true, planApp(data).accent) +
                    `<p style="${MUTED}" class="em-mut">Is there something we could have done better? Reply to this email and tell us.</p>`,
            }),

            'payment-succeeded': (data: any) => renderEmailLayout({
                heading: 'Thanks — payment received',
                preheader: `Your ${data.planName || 'Survey'} subscription is active.`,
                footerReason: `You're receiving this because a payment was made on your ${data.planName || 'Survey'} subscription.`,
                brand: planApp(data).brand,
                bodyHtml:
                    `<p style="${P}">Hi${data.firstName ? ' ' + data.firstName : ''},</p>` +
                    `<p style="${P}">Your subscription is active. Here's your receipt.</p>` +
                    emailDetailRows([
                        ['Plan', String(data.planName || 'Survey Pro')],
                        ['Amount', `$${data.amount}`],
                        ...(data.nextBillingDate ? [['Next billing date', String(data.nextBillingDate)] as [string, string]] : []),
                    ]) +
                    emailButton('View billing', data.portalUrl, true, planApp(data).accent) +
                    `<p style="${MUTED}" class="em-mut">Questions about your billing? Reply to this email for support.</p>`,
            }),

            // ==============================================================
            // KAL-31 sharing templates.
            // ==============================================================

            // The inviter's own words (share dialog, Nightly flag share-extras),
            // already HTML-escaped below, shown as a quote with their name.
            'document-invite': (data: any) => renderEmailLayout({
                heading: `${data.inviterName || 'A Survey user'} invited you to Survey`,
                preheader: 'Accept the invitation to see what has been shared with you.',
                footerReason: `You're receiving this because ${data.inviterName || 'a Survey user'} invited you to Survey.`,
                bodyHtml:
                    `<p style="${P}"><strong>${data.inviterName || 'A Survey user'}</strong> invited you to join ${sharedThing(data.documentName).word === 'document' ? `<strong>${data.documentName || 'a document'}</strong>` : thisThing(data)} as <strong>${data.role || 'Viewer'}</strong> on Survey.</p>` +
                    emailQuote(data.inviterName || 'A Survey user', data.message) +
                    fileCard(data, `Invited by ${data.inviterName || 'a Survey user'}`) +
                    emailButton('Accept invitation', data.inviteUrl) +
                    `<p style="${MUTED}" class="em-mut">${emailDate(data.expiresAt) ? `This invite expires on ${emailDate(data.expiresAt)}.` : 'This invite expires in 7 days.'}</p>` +
                    `<p style="${FINE}" class="em-mut">If you weren't expecting this invite, you can safely ignore this email.</p>`,
            }),

            'document-shared': (data: any) => renderEmailLayout({
                heading: `${data.sharedByName || 'A Survey user'} shared a document with you`,
                preheader: 'Open it in Survey to see pages, markups, and survey data.',
                footerReason: `You're receiving this because ${data.sharedByName || 'a Survey user'} shared a document with this address.`,
                bodyHtml:
                    `<p style="${P}">You now have access to this document in Survey as <strong>${data.role || 'Viewer'}</strong>. Open it to view pages, markups, and the latest survey data.</p>` +
                    emailQuote(data.sharedByName || 'A Survey user', data.message) +
                    emailFileCard(data.documentName || 'Shared document', `Shared by ${data.sharedByName || 'a Survey user'}`) +
                    emailButton('Open document', data.documentUrl || data.appUrl || '#') +
                    `<p style="${MUTED}" class="em-mut">Access is already active; no invitation acceptance is required.</p>`,
            }),

            'permission-changed': (data: any) => renderEmailLayout({
                heading: 'Your access level changed',
                preheader: `${data.changedByName || 'An owner'} updated your access level.`,
                footerReason: `You're receiving this because your access on a shared ${sharedThing(data.documentName).word} changed.`,
                bodyHtml:
                    `<p style="${P}"><strong>${data.changedByName || 'An owner'}</strong> changed your role on ${thisThing(data)} to <strong>${data.newRole || 'Viewer'}</strong>${data.oldRole ? ' (was <strong>' + data.oldRole + '</strong>)' : ''}.</p>` +
                    fileCard(data, `Updated by ${data.changedByName || 'an owner'}`) +
                    emailButton(sharedThing(data.documentName).word === 'document' ? 'Open document' : 'Open Survey', data.documentUrl || data.appUrl || '#') +
                    `<p style="${MUTED}" class="em-mut">Permission changes apply immediately. If you have unsaved changes, they may be blocked from saving after a downgrade.</p>`,
            }),

            'company-invite': (data: any) => renderEmailLayout({
                heading: `Join ${data.companyName || 'your company'} on Survey`,
                preheader: `${data.inviterName || 'A Survey user'} invited you to the company workspace.`,
                footerReason: `You're receiving this because ${data.inviterName || 'a Survey user'} invited this address to a company on Survey.`,
                bodyHtml:
                    `<p style="${P}"><strong>${data.inviterName || 'A Survey user'}</strong> invited you to join <strong>${data.companyName || 'their company'}</strong> on Survey as ${data.role || 'a member'}.</p>` +
                    `<p style="${P}">Sign in (or create an account) with this email address, then choose <strong>Join</strong> in Settings, Company.</p>` +
                    emailButton('Open Survey', data.inviteUrl || data.appUrl || '#') +
                    (emailDate(data.expiresAt) ? `<p style="${MUTED}" class="em-mut">The invite ends on ${emailDate(data.expiresAt)}.</p>` : '') +
                    `<p style="${FINE}" class="em-mut">If you weren't expecting this invite, you can safely ignore this email.</p>`,
            }),

            'access-removed': (data: any) => renderEmailLayout({
                heading: 'Your access was removed',
                headingColor: EMAIL_DANGER,
                preheader: `You no longer have access to this ${sharedThing(data.documentName).word}.`,
                footerReason: `You're receiving this because your access on a shared ${sharedThing(data.documentName).word} changed.`,
                bodyHtml:
                    `<p style="${P}"><strong>${data.removedByName || 'An owner'}</strong> removed your access to ${sharedThing(data.documentName).word === 'document' ? 'the document below' : thisThing(data)}. If you think this is a mistake, ask them to share it with you again.</p>` +
                    fileCard(data, `Access removed by ${data.removedByName || 'an owner'}`) +
                    `<p style="${FINE}" class="em-mut">This is an automated notification. Please do not reply.</p>`,
            }),
        };

        const getTemplate = templates[template as keyof typeof templates];
        if (!getTemplate) {
            return new Response(
                JSON.stringify({ error: `Unknown template: ${template}` }),
                {
                    status: 400,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                }
            );
        }

        // SECURITY: user-controlled fields (display names, document/project/
        // template titles) are interpolated into the HTML email body, so escape
        // every string value before building the template to prevent HTML/link
        // injection in recipients' inboxes. URL fields must be http(s) or are
        // dropped to '#'.
        const escapeHtml = (v: unknown) => String(v ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        const URL_FIELDS = new Set(['inviteUrl', 'documentUrl', 'portalUrl', 'appUrl']);
        const safeData: Record<string, unknown> = {};
        for (const [k, val] of Object.entries(data || {})) {
            if (k === 'message') { safeData[k] = escapeHtml(inviteMessage(val)); continue; }
            if (typeof val !== 'string') {
                // Numbers and true/false can't carry markup. A signed-in
                // caller's lists, objects and nulls never reach a template.
                if (typeof val === 'number' || typeof val === 'boolean') safeData[k] = val;
                else if (caller.type !== 'user') safeData[k] = val;
                continue;
            }
            if (!URL_FIELDS.has(k)) { safeData[k] = escapeHtml(val); continue; }
            if (caller.type === 'user') { safeData[k] = escapeHtml(pinLinkToApp(val, String(template))); continue; }
            safeData[k] = /^https?:\/\//i.test(val) ? escapeHtml(val) : '#';
        }
        const html = getTemplate(safeData);

        console.log(`Sending ${template} email to ${recipient}`);

        const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'api-key': BREVO_API_KEY,
                'content-type': 'application/json',
                'accept': 'application/json',
            },
            body: JSON.stringify({
                sender: emailSenderFor(String(template), EMAIL_FROM, data?.app),
                to: [{ email: recipient }],
                // Mail goes out from a no-reply address, so one that asks for a
                // reply says where a person reads it.
                ...(/reply to this email/i.test(html) ? { replyTo: { email: 'support@kalvoe.com', name: 'Kal Voe' } } : {}),
                subject: safeSubject,
                htmlContent: html,
                textContent: emailPlainText(html),
            }),
        });

        if (!brevoRes.ok) {
            const errText = await brevoRes.text();
            console.error('Brevo API error:', brevoRes.status, errText);
            throw new Error(`Brevo send failed (${brevoRes.status})`);
        }
        const result = await brevoRes.json();

        console.log('Email sent successfully!');
        console.log('Brevo messageId:', result.messageId);
        console.log('To:', recipient);
        console.log('Subject:', subject);

        return new Response(
            JSON.stringify({ success: true, id: result.messageId }),
            {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
                status: 200,
            }
        );
    } catch (error) {
        console.error('Error sending email:', error);
        const message = error instanceof Error ? error.message : String(error);
        return new Response(
            JSON.stringify({ error: message }),
            {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
                status: 500,
            }
        );
    }
});
