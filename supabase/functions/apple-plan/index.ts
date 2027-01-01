// Plans in the iPhone apps (KAL-1087). Survey's and Walkthru's phone apps call
// this with the signed-in person's own token:
//   - offer:  may this person buy here, who bills them now, and whether the
//             "on our website" button shows. APPLE_SITE_BUTTON=off takes that
//             button away in every app at once, with no new app version.
//   - record: the purchases Apple signed on this phone. Nothing the app says
//             about them is believed, only Apple's signature.
import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { AGENT_REFUSED_MESSAGE, isAgentSession } from '../_shared/agentSession.ts';
import { needsSecondStep, SECOND_STEP_REFUSED_MESSAGE } from '../_shared/secondStep.js';
import { AppleSignatureError } from '../_shared/appleSigned.js';
import { parseBody, s } from '../_shared/inputSchema.js';
import { recordApplePurchase } from '../_shared/applePlanStore.js';
import { GUEST_REFUSED_MESSAGE, isGuestUser } from '../_shared/guestSession.js';
import { edgeRateLimit, rateLimitResponse } from '../_shared/requestRateLimit.js';
import { ACTIVE_STATUSES } from '../_shared/suitePlans.js';

const corsHeaders = {
    // Bearer token, no cookies: see "DO NOT BREAK" in CLAUDE.md.
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const MAX_PURCHASES = 10;

// One purchase: the two things Apple signs about it. A chain of three
// certificates keeps each a few kilobytes.
const SIGNED = { transaction: s.string({ min: 1, max: 24_000 }), renewal: s.string({ max: 24_000, optional: true }) };

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

    try {
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) return json({ error: 'Sign in first.' }, 401);
        const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
            auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
        });
        const { data: { user }, error: userError } = await db.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
        if (userError || !user) return json({ error: 'Sign in first.' }, 401);
        if (isGuestUser(user)) return json({ error: GUEST_REFUSED_MESSAGE }, 403);
        if (isAgentSession(authHeader)) return json({ error: AGENT_REFUSED_MESSAGE }, 403);
        if (needsSecondStep(authHeader, user)) return json({ error: SECOND_STEP_REFUSED_MESSAGE }, 403);

        const retry = await edgeRateLimit(db, 'apple-plan', user.id, 60);
        if (retry) return rateLimitResponse(corsHeaders, retry);

        const parsed = parseBody({
            action: s.enum(['offer', 'record']),
            app: s.enum(['survey', 'walkthru'], { optional: true }),
            purchases: s.array(s.record({ maxBytes: 50_000 }), { max: MAX_PURCHASES, optional: true }),
        }, await req.json().catch(() => null));
        if (!parsed.ok) return json({ error: parsed.error }, 400);
        const { action, app, purchases = [] } = parsed.value as { action: 'offer' | 'record', app?: string, purchases?: unknown[] };

        if (action === 'offer') {
            const email = user.email?.trim().toLowerCase();
            const confirmed = Boolean(user.email_confirmed_at && email);
            const { data: rows, error } = confirmed
                ? await db.from('suite_entitlements')
                    .select('plan, status, source, current_period_end, cancel_at')
                    .eq('email', email!).order('current_period_end', { ascending: false, nullsFirst: false })
                : { data: [], error: null };
            if (error) throw error;
            const live = (rows ?? []).filter((row) => ACTIVE_STATUSES.includes(row.status));
            // The one that opens this app, before another app's.
            const held = live.find((row) => row.plan === 'suite') ?? live.find((row) => row.plan === app) ?? live[0] ?? null;
            return json({
                accountId: user.id,
                // A plan goes by the email, so checkout on our site gets the account's own.
                email: user.email ?? null,
                confirmed,
                siteButton: (Deno.env.get('APPLE_SITE_BUTTON') ?? 'on').trim().toLowerCase() !== 'off',
                // One trial per person on our own site.
                hadPlan: Boolean(rows?.length),
                held: held && {
                    plan: held.plan, source: held.source, status: held.status,
                    currentPeriodEnd: held.current_period_end, cancelAt: held.cancel_at,
                },
            });
        }

        const signed = purchases.map((item) => parseBody(SIGNED, item));
        if (!signed.length) return json({ error: 'purchases: required' }, 400);
        const outcomes: string[] = [];
        for (const item of signed) {
            if (!item.ok) return json({ error: item.error }, 400);
            const { transaction, renewal = null } = item.value as { transaction: string, renewal?: string };
            try {
                const { outcome } = await recordApplePurchase(db, {
                    transaction, renewal: renewal || null, caller: user.id, sandbox: Deno.env.get('APPLE_SANDBOX_PLANS') !== 'off',
                });
                outcomes.push(outcome);
            } catch (error) {
                if (!(error instanceof AppleSignatureError)) throw error;
                console.error('apple-plan: refused a purchase:', error.message);
                outcomes.push('refused');
            }
        }
        return json({ outcomes });
    } catch (error) {
        console.error('apple-plan failed:', error instanceof Error ? error.message : String(error));
        return json({ error: 'Could not reach billing.' }, 500);
    }
});
