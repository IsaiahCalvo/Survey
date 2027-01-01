import { needsSecondStep, SECOND_STEP_REFUSED_MESSAGE } from '../_shared/secondStep.js';
import { stripeCheckoutHistory, suiteCheckoutHistory } from '../_shared/stripeCheckoutHistory.js';

import Stripe from "npm:stripe@20.4.1";
import { createClient } from 'npm:@supabase/supabase-js@2.110.8'
import { resolveBillingReturnUrl, withBillingResult } from '../_shared/billingReturn.ts';
import { deleteStripeCustomer } from '../_shared/accountDeletion.ts';
import { ensurePersistedStripeCustomer } from '../_shared/stripeCustomerPersistence.ts';
import { isAgentSession, AGENT_REFUSED_MESSAGE } from '../_shared/agentSession.ts';
import { parseBody, s } from '../_shared/inputSchema.js';
import { APPLE_PLAN_MESSAGE } from '../_shared/applePlans.js';
import { LOOKUP_KEYS } from '../_shared/suitePlans.js';
import { GUEST_REFUSED_MESSAGE, isGuestUser } from '../_shared/guestSession.js';

const corsHeaders = {
    // ⚠️ INTENTIONAL — do NOT tighten to an origin allowlist (false positive if an
    // audit flags it). Same bundle ships to web + Electron prod (file:// → Origin:
    // null) + Capacitor iOS/Android; an allowlist CORS-breaks email/Excel/payments
    // on desktop+mobile, and Electron would then need Origin:null allowed — the very
    // hole tightening tries to close. Bearer-token auth (not cookies) ⇒ '*' is
    // non-exploitable. Why: CLAUDE.md "DO NOT BREAK" + HANDOFF-post-launch-hardening.md
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Price ID mapping - Set these in Supabase Dashboard -> Edge Functions -> Secrets
// STRIPE_PRO_MONTHLY_PRICE_ID = price_xxx (survey_pro_monthly, $12/month)
// STRIPE_PRO_ANNUAL_PRICE_ID = price_yyy (survey_pro_yearly, $120/year)
// STRIPE_ENTERPRISE_PRICE_ID = price_zzz (not set: Enterprise is sold through sales, KAL-414)

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    try {
        // Initialize Stripe
        const secretKey = Deno.env.get('STRIPE_SECRET_KEY');
        if (!secretKey) {
            throw new Error('STRIPE_SECRET_KEY is not set in environment variables.');
        }

        const stripe = new Stripe(secretKey, {
            apiVersion: '2026-02-25.clover',
            httpClient: Stripe.createFetchHttpClient(),
        })

        // Initialize Supabase client
        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const supabase = createClient(supabaseUrl, supabaseServiceKey);

        // Get user from JWT
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) {
            throw new Error('No authorization header');
        }

        const token = authHeader.replace('Bearer ', '');
        const { data: { user }, error: userError } = await supabase.auth.getUser(token);

        if (userError || !user) {
            throw new Error('Invalid user token');
        }

        if (isGuestUser(user)) {
            return new Response(
                JSON.stringify({ error: GUEST_REFUSED_MESSAGE }),
                { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        if (isAgentSession(authHeader)) {
            return new Response(
                JSON.stringify({ error: AGENT_REFUSED_MESSAGE }),
                { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        if (needsSecondStep(authHeader, user)) {
            return new Response(
                JSON.stringify({ error: SECOND_STEP_REFUSED_MESSAGE }),
                { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Parse request body
        const parsed = parseBody({
            tier: s.enum(['pro', 'enterprise'], { optional: true }),
            billingPeriod: s.enum(['monthly', 'annual'], { optional: true }),
            returnUrl: s.string({ max: 2048, optional: true }),
            // Enterprise is bought by a company workspace for a number of seats.
            orgId: s.string({ max: 64, pattern: /^[0-9a-f-]{36}$/i, optional: true }),
            seats: s.integer({ min: 1, max: 100000, optional: true }),
        }, await req.json().catch(() => ({})));
        if (!parsed.ok) {
            return new Response(JSON.stringify({ error: parsed.error }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
        const { tier = 'pro', billingPeriod = 'monthly', returnUrl, orgId, seats } = parsed.value as { tier?: string, billingPeriod?: string, returnUrl?: string, orgId?: string, seats?: number };

        // Validate tier
        if (!['pro', 'enterprise'].includes(tier)) {
            throw new Error('Invalid tier. Must be "pro" or "enterprise"');
        }

        // Get price ID based on tier and billing period. Fail loudly if the
        // required price secret is unset — never silently fall back to a shared
        // placeholder price, which would charge the pro-monthly amount for an
        // annual/enterprise checkout while still granting the higher tier.
        const requirePrice = (name: string): string => {
            const v = Deno.env.get(name);
            if (!v) throw new Error(`Billing is not fully configured (missing ${name})`);
            return v;
        };
        let priceId: string;
        if (tier === 'pro') {
            // The Kal Voe price for Survey Pro (KAL-856), found by its lookup
            // key so the app and kalvoe.com always sell the same plan. The
            // secret is the fallback if the lookup key is ever missing.
            const lookupKey = LOOKUP_KEYS.survey[billingPeriod === 'annual' ? 'yearly' : 'monthly'];
            const found = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
            priceId = found.data[0]?.id
                ?? requirePrice(billingPeriod === 'annual' ? 'STRIPE_PRO_ANNUAL_PRICE_ID' : 'STRIPE_PRO_MONTHLY_PRICE_ID');
        } else if (tier === 'enterprise') {
            priceId = requirePrice('STRIPE_ENTERPRISE_PRICE_ID');
        } else {
            throw new Error('Invalid tier');
        }

        // Enterprise seats belong to a company workspace the caller owns. The
        // quantity is never below 3 (the plan minimum) or below the people and
        // open invites already holding seats.
        let company: { id: string, quantity: number } | null = null;
        if (tier === 'enterprise') {
            if (!orgId) {
                return new Response(JSON.stringify({ error: 'Enterprise is bought for a company workspace. Create one in Settings, Company.' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
            }
            const { data: membership } = await supabase.from('organization_members')
                .select('role').eq('organization_id', orgId).eq('user_id', user.id).maybeSingle();
            if (membership?.role !== 'owner') {
                return new Response(JSON.stringify({ error: 'Only a company owner can buy seats.' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
            }
            const { data: org } = await supabase.from('organizations')
                .select('id, billing_status').eq('id', orgId).single();
            if (org && ['active', 'trialing', 'past_due'].includes(org.billing_status)) {
                return new Response(JSON.stringify({ error: 'This company already has a plan. Change seats from Manage billing.' }), { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
            }
            const [{ count: members }, { count: invites }] = await Promise.all([
                supabase.from('organization_members').select('user_id', { count: 'exact', head: true }).eq('organization_id', orgId),
                supabase.from('organization_invites').select('id', { count: 'exact', head: true }).eq('organization_id', orgId)
                    .is('accepted_at', null).is('revoked_at', null).is('declined_at', null).gt('expires_at', new Date().toISOString()),
            ]);
            const wanted = seats ?? 3;
            if (wanted > 1000) {
                return new Response(JSON.stringify({ error: 'For more than 1000 seats, email us.' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
            }
            company = { id: orgId, quantity: Math.max(3, wanted, (members || 0) + (invites || 0)) };
        }

        // Check if user already has a Stripe customer ID
        const { data: subscription, error: subscriptionError } = await supabase
            .from('user_subscriptions')
            .select('stripe_customer_id, stripe_subscription_id, status, tier, trial_ends_at')
            .eq('user_id', user.id)
            .maybeSingle();
        if (subscriptionError) throw subscriptionError;

        // A stored customer id can be stale: ids persisted while the account ran
        // on TEST keys do not exist in live mode (seen 2026-08-20: "No such
        // customer ... a similar object exists in test mode"), and a customer
        // deleted in the Stripe dashboard leaves the same dangling reference.
        // Validate before trusting; on resource_missing, clear the stored id so
        // a fresh live customer is created instead of failing the checkout.
        let storedCustomerId = subscription?.stripe_customer_id ?? null;
        let storedCustomerEmail = null;
        if (storedCustomerId) {
            try {
                const existing = await stripe.customers.retrieve(storedCustomerId);
                if (existing.deleted) storedCustomerId = null;
                else storedCustomerEmail = existing.email?.trim().toLowerCase() ?? null;
            } catch (err) {
                if ((err as { code?: string })?.code === 'resource_missing') {
                    storedCustomerId = null;
                } else {
                    throw err;
                }
            }
            if (!storedCustomerId) {
                const { error: clearError } = await supabase
                    .from('user_subscriptions')
                    .update({ stripe_customer_id: null })
                    .eq('user_id', user.id)
                    .eq('stripe_customer_id', subscription!.stripe_customer_id);
                if (clearError) throw clearError;
            }
        }

        const customerId = await ensurePersistedStripeCustomer({
            existingCustomerId: storedCustomerId,
            createCustomer: () => stripe.customers.create({
                email: user.email,
                metadata: {
                    supabase_user_id: user.id,
                },
            }),
            persistCandidate: async (candidateId) => {
                const { error } = await supabase
                    .from('user_subscriptions')
                    .update({ stripe_customer_id: candidateId })
                    .eq('user_id', user.id)
                    .is('stripe_customer_id', null);
                if (error) throw error;
            },
            readAuthoritative: async () => {
                const { data, error } = await supabase
                    .from('user_subscriptions')
                    .select('stripe_customer_id')
                    .eq('user_id', user.id)
                    .maybeSingle();
                if (error) throw error;
                return data?.stripe_customer_id || null;
            },
            removeCustomer: (candidateId) => deleteStripeCustomer(stripe, candidateId),
        });

        const billingReturnUrl = resolveBillingReturnUrl(returnUrl, req.headers.get('origin'));

        const email = user.email?.trim().toLowerCase();
        const stored = await suiteCheckoutHistory(supabase, email);
        if (!company && stored.liveApple) {
            return new Response(JSON.stringify({ error: APPLE_PLAN_MESSAGE, code: 'apple_plan', portalUrl: null }), {
                status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
        }
        const history = await stripeCheckoutHistory(stripe, email, customerId);
        const personalLive = subscription?.stripe_subscription_id
            && ['active', 'trialing', 'past_due'].includes(subscription.status);
        const liveCustomerId = history.liveCustomerId || stored.liveCustomerId || (personalLive && customerId);
        if (!company && liveCustomerId) {
            let portalUrl = null;
            if (user.email_confirmed_at && liveCustomerId === storedCustomerId && storedCustomerEmail === email) {
                try {
                    portalUrl = (await stripe.billingPortal.sessions.create({
                        customer: liveCustomerId, return_url: billingReturnUrl,
                    })).url;
                } catch (error) {
                    console.error('Could not create billing portal:', error);
                }
            }
            return new Response(JSON.stringify({ error: 'A subscription already exists.', code: 'already_subscribed', portalUrl }), {
                status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
        }
        const trial = tier === 'pro' && !stored.hadSubscription && !history.hadSubscription
            && !subscription?.stripe_subscription_id && !subscription?.trial_ends_at;

        // Create checkout session
        const sessionParams: Stripe.Checkout.SessionCreateParams = {
            customer: customerId,
            payment_method_types: ['card', 'link'],
            line_items: [
                {
                    price: priceId,
                    quantity: company ? company.quantity : 1,
                },
            ],
            mode: 'subscription',
            success_url: withBillingResult(billingReturnUrl, 'success'),
            cancel_url: withBillingResult(billingReturnUrl, 'cancelled'),
            metadata: {
                user_id: user.id,
                tier: tier,
                billing_period: billingPeriod,
            },
            subscription_data: {
                metadata: {
                    user_id: user.id,
                    tier: tier,
                },
            },
        };

        if (company) {
            sessionParams.metadata = { org_id: company.id, payer_id: user.id, tier: 'enterprise' };
            sessionParams.subscription_data = { metadata: { org_id: company.id, payer_id: user.id, tier: 'enterprise' } };
        }

        // Add 7-day trial for Pro tier
        if (trial) {
            sessionParams.subscription_data = {
                ...sessionParams.subscription_data,
                trial_period_days: 7,
            };
        }

        // Auto-renewal terms beside the pay button (US ROSCA and state
        // auto-renewal laws; Terms of Service, "Subscriptions, free trial and
        // billing"). Stripe already shows the price and billing period above.
        sessionParams.custom_text = {
            submit: {
                message: trial
                    ? 'Your 7-day free trial starts today. Unless you cancel before it ends, it becomes a paid subscription at the price shown and renews automatically each billing period until you cancel. Cancel any time in Survey under Settings, Subscription. We email you to confirm.'
                    : 'Your subscription renews automatically each billing period at the price shown until you cancel. Cancel any time in Survey under Settings, Subscription. We email you to confirm.',
            },
        };

        const session = await stripe.checkout.sessions.create(sessionParams);

        return new Response(
            JSON.stringify({ url: session.url }),
            {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
                status: 200,
            }
        )
    } catch (error) {
        // A real error status (not 200 with an error inside), so the app
        // treats it as a failure and the crash reporter counts it. Stripe's
        // own message stays in the function log, not in the page.
        console.error('Error creating checkout session:', error);
        return new Response(
            JSON.stringify({ error: 'Could not start checkout' }),
            {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
                status: 500,
            }
        )
    }
})
