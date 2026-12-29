import Stripe from 'npm:stripe@20.4.1';
import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { acceptsCompanySubscription, companyBillingStatus, companyIdOf } from '../_shared/companyBilling.js';
import { paymentStillOwed, subscriptionDbStatus } from '../_shared/stripeSubscriptionState.js';
import { PLAN_NAMES, planForPrice, planIncludesSurvey } from '../_shared/suitePlans.js';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') as string, {
    apiVersion: '2026-02-25.clover',
    httpClient: Stripe.createFetchHttpClient(),
});

const cryptoProvider = Stripe.createSubtleCryptoProvider();

type LegacySubscriptionPeriod = {
    current_period_start?: number | null;
    current_period_end?: number | null;
};

type LegacyInvoiceSubscription = {
    subscription?: string | Stripe.Subscription | null;
};

function subscriptionPeriod(subscription: Stripe.Subscription) {
    const legacy = subscription as Stripe.Subscription & LegacySubscriptionPeriod;
    const firstItem = subscription.items.data[0];
    return {
        start: legacy.current_period_start ?? firstItem?.current_period_start ?? null,
        end: legacy.current_period_end ?? firstItem?.current_period_end ?? null,
    };
}

function stripeResourceId(value: string | { id: string } | null | undefined) {
    return typeof value === 'string' ? value : value?.id ?? null;
}

function invoiceSubscriptionId(invoice: Stripe.Invoice) {
    const current = invoice.parent?.subscription_details?.subscription;
    const legacy = (invoice as Stripe.Invoice & LegacyInvoiceSubscription).subscription;
    return stripeResourceId(current ?? legacy);
}

// Helper function to send email notifications
// A dropped email is not worth failing the webhook (Stripe would resend the
// whole event), so it gets a few quick tries of its own: network errors, 429
// and 5xx only, with doubling waits, capped at EMAIL_ATTEMPTS.
const EMAIL_ATTEMPTS = 3;
const EMAIL_BACKOFF_MS = 500;

async function sendEmail(template: string, to: string, subject: string, data: any) {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    for (let attempt = 1; attempt <= EMAIL_ATTEMPTS; attempt += 1) {
        let retryable = true;
        try {
            const response = await fetch(`${supabaseUrl}/functions/v1/send-email`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${supabaseServiceKey}`,
                },
                body: JSON.stringify({ to, subject, template, data }),
            });

            if (response.ok) {
                console.log(`Email sent: ${template}`);
                return;
            }
            retryable = response.status === 429 || response.status >= 500;
            const error = await response.json().catch(() => ({}));
            console.error(`Failed to send email (attempt ${attempt}, status ${response.status}):`, error);
        } catch (error) {
            console.error(`Error sending email (attempt ${attempt}):`, error);
        }
        if (!retryable || attempt === EMAIL_ATTEMPTS) return;
        await new Promise((resolve) => setTimeout(resolve, EMAIL_BACKOFF_MS * 2 ** (attempt - 1)));
    }
}

// Thrown when a database write fails. The handler answers 500 so Stripe sends
// the event again; Stripe's own retries are capped (about three days) with
// growing waits, so a short outage never loses a paid upgrade.
class WebhookWriteError extends Error {}

function failWrite(what: string, error: unknown): never {
    console.error(`ERROR ${what}:`, error);
    throw new WebhookWriteError(what);
}

// Stripe sends events late, twice, or out of order (it retries for days and
// never promises order), so the subscription inside an event can be older
// than what an earlier event already wrote. Plan state is read from Stripe at
// handling time instead; the event only says which subscription changed.
// A failed read answers 500 so Stripe sends the event again.
async function liveSubscription(subscription: Stripe.Subscription | string): Promise<Stripe.Subscription> {
    const id = typeof subscription === 'string' ? subscription : subscription.id;
    try {
        return await stripe.subscriptions.retrieve(id);
    } catch (error) {
        failWrite('reading subscription from Stripe', error);
    }
}

Deno.serve(async (req) => {
    console.log('=== WEBHOOK REQUEST RECEIVED ===');
    const signature = req.headers.get('Stripe-Signature');
    const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');

    console.log('Signature present:', !!signature);
    console.log('Webhook secret present:', !!webhookSecret);

    if (!signature || !webhookSecret) {
        console.error('Missing signature or webhook secret');
        return new Response('Missing signature or webhook secret', { status: 400 });
    }

    try {
        const body = await req.text();
        console.log('Request body length:', body.length);

        const event = await stripe.webhooks.constructEventAsync(
            body,
            signature,
            webhookSecret,
            undefined,
            cryptoProvider
        );

        console.log(`✅ Successfully verified webhook event: ${event.type}`);

        // Initialize Supabase client with service role (bypasses RLS)
        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

        console.log('Initializing Supabase client...');
        console.log('Supabase URL:', supabaseUrl);
        console.log('Service key present:', !!supabaseServiceKey);

        const supabase = createClient(supabaseUrl, supabaseServiceKey, {
            auth: {
                autoRefreshToken: false,
                persistSession: false,
                detectSessionInUrl: false
            }
        });

        // Enterprise seats bought by a company workspace carry org_id instead
        // of user_id, and only ever change that company's row.
        const companyId = companyIdOf(event);
        if (companyId) {
            await handleCompanyEvent(supabase, companyId, event);
            return new Response(JSON.stringify({ received: true }), {
                headers: { 'Content-Type': 'application/json' },
                status: 200,
            });
        }

        // Handle different event types
        switch (event.type) {
            case 'checkout.session.completed': {
                const session = event.data.object as Stripe.Checkout.Session;
                // Suite plans (KAL-856) are recorded by email first, so the
                // Survey account with that email is found and made Pro below.
                if (session.subscription) {
                    await syncSuiteEntitlement(supabase, await liveSubscription(session.subscription as string));
                }
                await handleCheckoutCompleted(supabase, session);
                break;
            }

            case 'customer.updated': {
                if (!Object.hasOwn(event.data.previous_attributes || {}, 'email')) break;
                const customer = event.data.object as Stripe.Customer;
                for await (const subscription of stripe.subscriptions.list({ customer: customer.id, status: 'all' })) {
                    await syncSuiteEntitlement(supabase, subscription);
                }
                break;
            }

            case 'customer.subscription.created':
            case 'customer.subscription.paused':
            case 'customer.subscription.resumed':
            case 'customer.subscription.updated': {
                const subscription = await liveSubscription(event.data.object as Stripe.Subscription);
                await syncSuiteEntitlement(supabase, subscription);
                if (subscription.status === 'unpaid' || subscription.status === 'paused') {
                    await handleSubscriptionDeleted(supabase, subscription, { retainSubscriptionId: true });
                } else {
                    await handleSubscriptionUpdate(supabase, subscription, event.data.previous_attributes);
                    await sendSuitePlanCancelScheduled(supabase, subscription, event.data.previous_attributes);
                }
                break;
            }

            case 'customer.subscription.deleted': {
                const subscription = event.data.object as Stripe.Subscription;
                await syncSuiteEntitlement(supabase, subscription);
                await sendSuitePlanEnded(supabase, subscription);
                await handleSubscriptionDeleted(supabase, subscription);
                break;
            }

            case 'customer.subscription.trial_will_end': {
                const subscription = event.data.object as Stripe.Subscription;
                await handleTrialWillEnd(supabase, subscription);
                break;
            }

            case 'invoice.payment_succeeded': {
                const invoice = event.data.object as Stripe.Invoice;
                await handlePaymentSucceeded(supabase, invoice);
                break;
            }

            case 'invoice.payment_failed': {
                const invoice = event.data.object as Stripe.Invoice;
                await handlePaymentFailed(supabase, invoice);
                break;
            }

            default:
                console.log(`Unhandled event type: ${event.type}`);
        }

        return new Response(JSON.stringify({ received: true }), {
            headers: { 'Content-Type': 'application/json' },
            status: 200,
        });
    } catch (error) {
        const parsedError = error instanceof Error ? error : new Error(String(error));
        console.error('❌ WEBHOOK ERROR:', error);
        console.error('Error type:', parsedError.constructor.name);
        console.error('Error message:', parsedError.message);
        console.error('Error stack:', parsedError.stack);
        // 400 for a bad signature or payload, 500 when our own write failed.
        // Stripe resends on either; 500 keeps the two apart in its dashboard.
        return new Response(
            JSON.stringify({ error: parsedError.message }),
            {
                headers: { 'Content-Type': 'application/json' },
                status: error instanceof WebhookWriteError ? 500 : 400,
            }
        );
    }
});

// Handle checkout session completion
async function handleCheckoutCompleted(supabase: any, session: Stripe.Checkout.Session) {
    console.log('=== handleCheckoutCompleted START ===');
    console.log('Session ID:', session.id);
    console.log('Customer ID:', session.customer);
    console.log('Subscription ID:', session.subscription);
    console.log('Metadata:', session.metadata);

    const userId = session.metadata?.user_id;

    if (!userId) {
        // A suite checkout (kalvoe.com or another app) carries no Survey user:
        // syncSuiteEntitlement already recorded it by email and made the Survey
        // account with that confirmed email Pro, if there is one.
        if (session.metadata?.kalvoe_plan) {
            await sendSuitePlanStarted(supabase, session);
            return;
        }
        console.error('CRITICAL: No user_id in checkout session metadata');
        return;
    }

    // Get subscription details
    const subscriptionId = session.subscription as string;
    const customerId = session.customer as string;

    console.log('Fetching subscription from Stripe...');
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    console.log('Subscription status:', subscription.status);
    console.log('Trial end:', subscription.trial_end);

    const status = subscriptionDbStatus(subscription.status);
    if (status !== 'active' && status !== 'trialing' && status !== 'past_due') return;

    const { data: currentOwner, error: ownerError } = await supabase.from('user_subscriptions')
        .select('user_id').eq('stripe_subscription_id', subscriptionId).maybeSingle();
    if (ownerError) failWrite('checking checkout subscription owner', ownerError);
    if (currentOwner && currentOwner.user_id !== userId) return;

    // SECURITY: grant the tier that matches the ACTUAL price paid, never the
    // client-supplied metadata.tier — a price/tier mismatch must never grant an
    // unpaid tier. (handleSubscriptionUpdate already derives tier this way.)
    const actualPriceId = subscription.items.data[0].price.id;
    const tier = getTierFromPriceId(actualPriceId, subscription.items.data[0].price);
    if (tier === 'free') {
        console.error('WARNING: checkout price', actualPriceId, 'maps to no configured tier (metadata said', session.metadata?.tier, ') — granting free; check STRIPE_*_PRICE_ID secrets');
    }

    const period = subscriptionPeriod(subscription);
    const updateData = {
        tier: tier,
        status: status,
        stripe_customer_id: customerId,
        stripe_subscription_id: subscriptionId,
        stripe_price_id: subscription.items.data[0].price.id,
        trial_ends_at: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
        current_period_start: period.start ? new Date(period.start * 1000).toISOString() : null,
        current_period_end: period.end ? new Date(period.end * 1000).toISOString() : null,
    };

    console.log('Update data prepared:', updateData);
    console.log('Attempting to update user_subscriptions for user_id:', userId);

    // First, check if a subscription record exists for this user
    console.log('Checking if subscription record exists...');
    const { data: existingRecord, error: checkError } = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', userId)
        .single();

    if (checkError) {
        console.error('ERROR checking for existing record:', checkError);
        console.error('Check error details:', JSON.stringify(checkError, null, 2));

        // If no record exists, create one
        if (checkError.code === 'PGRST116') {
            console.log('No existing record found, creating new subscription record...');
            const { data: insertData, error: insertError } = await supabase
                .from('user_subscriptions')
                .insert({
                    user_id: userId,
                    ...updateData
                })
                .select();

            if (insertError) {
                failWrite('inserting new subscription', insertError);
            } else {
                console.log('SUCCESS: Created new subscription record');
                console.log('Inserted data:', insertData);
                if (tier !== 'free') await restoreAfterUpgrade(supabase, userId);
            }
            await sendSubscriptionStarted(supabase, session, subscription, tier, userId);
            console.log('=== handleCheckoutCompleted END ===');
            return;
        }
    } else {
        console.log('Found existing subscription record:', existingRecord);
    }

    // Try to update by user_id first
    console.log('Updating subscription record...');
    const { data, error } = await supabase
        .from('user_subscriptions')
        .update(updateData)
        .eq('user_id', userId)
        .select();

    if (error) {
        console.error('ERROR updating user subscription:', error);
        console.error('Error details:', JSON.stringify(error, null, 2));

        // Try fallback: update by customer_id if user_id failed
        console.log('Trying fallback: update by customer_id');
        const { data: fallbackData, error: fallbackError } = await supabase
            .from('user_subscriptions')
            .update(updateData)
            .eq('stripe_customer_id', customerId)
            .select();

        if (fallbackError) {
            failWrite('updating subscription by customer id', fallbackError);
        } else {
            console.log('Fallback success! Updated via customer_id');
            console.log('Updated rows:', fallbackData);
        }
    } else {
        console.log(`SUCCESS: Updated subscription for user ${userId} to ${tier} (${status})`);
        console.log('Updated rows:', data);
        console.log('Number of rows updated:', data?.length || 0);
    }

    // Both branches above either wrote the paid tier or threw.
    if (tier !== 'free') await restoreAfterUpgrade(supabase, userId);

    await sendSubscriptionStarted(supabase, session, subscription, tier, userId);
    console.log('=== handleCheckoutCompleted END ===');
}

/** True once: on the event that schedules a cancellation, not on later changes. */
function cancelJustScheduled(cancelAtTs: number | null | undefined, previousAttributes?: Record<string, unknown>): boolean {
    return Boolean(cancelAtTs) && Boolean(previousAttributes)
        && ('cancel_at' in previousAttributes! || 'cancel_at_period_end' in previousAttributes!);
}

// Handle subscription updates
async function handleSubscriptionUpdate(supabase: any, subscription: Stripe.Subscription, previousAttributes?: Record<string, unknown>) {
    const userId = subscription.metadata?.user_id;

    if (!userId) {
        // Try to find user by customer ID, or by the subscription itself (a
        // suite plan bought outside Survey is tied by subscription id only).
        const { data: existingSubscription } = await supabase
            .from('user_subscriptions')
            .select('user_id')
            .or(`stripe_customer_id.eq.${subscription.customer},stripe_subscription_id.eq.${subscription.id}`)
            .limit(1)
            .maybeSingle();

        if (!existingSubscription) {
            console.error('No user found for subscription');
            return;
        }
    }

    // Determine tier from price ID
    const priceId = subscription.items.data[0].price.id;
    const tier = getTierFromPriceId(priceId, subscription.items.data[0].price);

    // Check for downgrade
    const { data: currentSubscription } = await supabase
        .from('user_subscriptions')
        .select('tier, user_id, metadata')
        .eq('stripe_subscription_id', subscription.id)
        .single();

    if (currentSubscription) {
        const oldTier = currentSubscription.tier;
        const actualUserId = userId || currentSubscription.user_id;

        // Handle downgrade from Pro to Free (KAL-404: archived server-side
        // below, mirroring handleSubscriptionDeleted — no frontend/login-time
        // hook exists to do it).
        const isDowngradeToFree = oldTier === 'pro' && tier === 'free';
        if (isDowngradeToFree) {
            console.log(`Detected downgrade for user ${actualUserId}`);
        }
        const isUpgradeFromFree = oldTier === 'free' && tier !== 'free'
            && (subscription.status === 'active' || subscription.status === 'trialing');

        // Update subscription with null-safe date handling
        const period = subscriptionPeriod(subscription);
        // A portal cancellation does NOT end the subscription — it schedules the
        // end (cancel_at / cancel_at_period_end) while status stays 'active'.
        // Persist that schedule in metadata so the app can say "ends on X, won't
        // renew" instead of the false "renews on X" (owner-hit 2026-08-30).
        const cancelAtTs = (subscription as any).cancel_at
            ?? (subscription.cancel_at_period_end ? period.end : null);
        const mergedMetadata = { ...(currentSubscription.metadata || {}) } as Record<string, unknown>;
        if (cancelAtTs) mergedMetadata.cancel_at = new Date(cancelAtTs * 1000).toISOString();
        else delete mergedMetadata.cancel_at;
        const status = subscriptionDbStatus(subscription.status);
        if (!status) {
            console.error(`Subscription ${subscription.id} has unknown Stripe status ${subscription.status}; left as is`);
            return;
        }
        const { error } = await supabase
            .from('user_subscriptions')
            .update({
                tier: tier,
                status,
                stripe_price_id: priceId,
                trial_ends_at: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
                current_period_start: period.start ? new Date(period.start * 1000).toISOString() : null,
                current_period_end: period.end ? new Date(period.end * 1000).toISOString() : null,
                metadata: mergedMetadata,
            })
            .eq('stripe_subscription_id', subscription.id);
        if (error) failWrite('updating subscription', error);

        // Confirmation email the moment cancellation is SCHEDULED. Stripe's
        // previous_attributes lists only fields this event changed, so keying
        // on it fires exactly once per scheduling and never on the other
        // subscription.updated chatter (owner-reported gap 2026-08-30: the only
        // cancellation email used to arrive when the plan lapsed weeks later).
        if (cancelJustScheduled(cancelAtTs, previousAttributes)) {
            const actorId = userId || currentSubscription.user_id;
            const { data: user } = await supabase.auth.admin.getUserById(actorId);
            if (user?.user?.email) {
                const endDate = new Date(cancelAtTs * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
                const plan = planForMail(subscription);
                await sendEmail(
                    'subscription-cancel-scheduled',
                    user.user.email,
                    `Cancellation confirmed — ${plan.planName} until ${endDate}`,
                    {
                        firstName: user.user.user_metadata?.firstName || user.user.user_metadata?.first_name,
                        endDate,
                        // Nothing was paid yet: the mail must not say it was.
                        trial: subscription.status === 'trialing',
                        ...plan,
                    }
                );
            }
        }

        if (error) {
            console.error('Error updating subscription:', error);
        } else {
            console.log(`Subscription updated for user ${actualUserId}: ${oldTier} → ${tier}`);

            // KAL-404: a tier change without a full cancellation must archive
            // overage too, same as the customer.subscription.deleted path.
            if (isDowngradeToFree && actualUserId) {
                console.log('Archiving excess projects/documents for downgrade to Free tier...');
                const { data: archiveResult, error: archiveError } = await supabase.rpc('handle_downgrade_to_free', {
                    p_user_id: actualUserId
                });

                if (archiveError) {
                    console.error('Error archiving excess items:', archiveError);
                } else {
                    console.log('Archive result:', archiveResult);
                    console.log(`Archived ${archiveResult?.projects_archived_count || 0} projects and ${archiveResult?.documents_archived_count || 0} documents`);
                }
            }
            if (isUpgradeFromFree && actualUserId) {
                await restoreAfterUpgrade(supabase, actualUserId);
            }
        }
    }
}

// Back on a paid tier: un-archive what a downgrade to Free archived (only rows
// the downgrade marked, never ones the person archived). Never fails the
// webhook: the tier is already written, and Stripe retrying would not help.
async function restoreAfterUpgrade(supabase: any, userId: string) {
    try {
        const { data: restoreResult, error: restoreError } = await supabase.rpc('restore_after_upgrade', {
            p_user_id: userId
        });
        if (restoreError) {
            console.error('Error restoring archived items after upgrade:', restoreError);
        } else {
            console.log(`Restored ${restoreResult?.projects_restored_count || 0} projects and ${restoreResult?.documents_restored_count || 0} documents after upgrade`);
        }
    } catch (restoreErr) {
        console.error('Error restoring archived items after upgrade:', restoreErr);
    }
}

// Handle subscription deletion (cancellation)
async function handleSubscriptionDeleted(
    supabase: any,
    subscription: Stripe.Subscription,
    { retainSubscriptionId = false } = {},
) {
    console.log('=== handleSubscriptionDeleted START ===');
    console.log('Stripe subscription ID:', subscription.id);

    // Get user email before deleting subscription info
    const { data: userSubscription, error: fetchError } = await supabase
        .from('user_subscriptions')
        .select('user_id, stripe_subscription_id, tier, status')
        .eq('stripe_subscription_id', subscription.id)
        .single();

    console.log('Found user subscription:', userSubscription);
    console.log('Fetch error:', fetchError);

    if (!userSubscription) {
        console.error('ERROR: No subscription found with stripe_subscription_id:', subscription.id);
        console.log('=== handleSubscriptionDeleted END (no subscription found) ===');
        return;
    }

    if (retainSubscriptionId && userSubscription.tier === 'free' && userSubscription.status === 'canceled') return;

    const { data: updatedData, error } = await supabase
        .from('user_subscriptions')
        .update({
            tier: 'free',
            status: 'canceled',
            stripe_subscription_id: retainSubscriptionId ? subscription.id : null,
            stripe_price_id: null,
            trial_ends_at: null,
        })
        .eq('stripe_subscription_id', subscription.id)
        .select();

    if (error) {
        failWrite('handling subscription deletion', error);
    } else {
        console.log('Update result:', updatedData);
        console.log('Number of rows updated:', updatedData?.length || 0);
        console.log(`Subscription canceled, downgraded to free tier`);

        // Archive excess projects and documents for Free tier
        console.log('Archiving excess projects/documents for downgrade to Free tier...');
        const { data: archiveResult, error: archiveError } = await supabase.rpc('handle_downgrade_to_free', {
            p_user_id: userSubscription.user_id
        });

        if (archiveError) {
            console.error('Error archiving excess items:', archiveError);
        } else {
            console.log('Archive result:', archiveResult);
            console.log(`Archived ${archiveResult?.projects_archived_count || 0} projects and ${archiveResult?.documents_archived_count || 0} documents`);
        }

        // Send cancellation confirmation email
        if (userSubscription) {
            const { data: user } = await supabase.auth.admin.getUserById(userSubscription.user_id);

            if (user) {
                const plan = planForMail(subscription);
                await sendEmail(
                    'subscription-canceled',
                    user.user.email,
                    `Your ${plan.planName} plan has ended`,
                    {
                        firstName: user.user.user_metadata?.firstName || user.user.user_metadata?.first_name,
                        ...plan
                    }
                );
            }
        }
    }
    console.log('=== handleSubscriptionDeleted END ===');
}

// Handle trial ending soon
const longDate = (unixSeconds: number | null | undefined) => unixSeconds
    ? new Date(unixSeconds * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : '';

// Confirmation the moment a plan starts, with the trial end, price, billing
// period, automatic renewal and how to cancel (US ROSCA / state auto-renewal
// laws; Terms of Service, "Subscriptions, free trial and billing"). A dropped
// email never fails the webhook.
async function sendSubscriptionStarted(supabase: any, session: Stripe.Checkout.Session, subscription: Stripe.Subscription, tier: string, userId: string) {
    if (tier === 'free') return;
    try {
        let to = session.customer_details?.email || session.customer_email || '';
        let firstName = '';
        const { data: user } = await supabase.auth.admin.getUserById(userId);
        if (!to) to = user?.user?.email || '';
        firstName = user?.user?.user_metadata?.first_name || user?.user?.user_metadata?.firstName || '';
        if (!to) return;
        const price = subscription.items.data[0]?.price;
        const amount = typeof price?.unit_amount === 'number'
            ? `${(price.unit_amount / 100).toFixed(2)} ${String(price.currency || 'usd').toUpperCase()}`
            : '';
        const interval = price?.recurring?.interval || 'month';
        const planName = tier === 'enterprise' ? 'Survey Enterprise' : 'Survey Pro';
        const trialEndDate = subscription.status === 'trialing' ? longDate(subscription.trial_end) : '';
        await sendEmail(
            'subscription-started',
            to,
            trialEndDate ? `Your ${planName} trial has started` : `Your ${planName} subscription has started`,
            { firstName, planName, amount, interval, trialEndDate, portalUrl: 'https://survey.kalvoe.com' },
        );
    } catch (error) {
        console.error('Could not send the subscription confirmation:', error);
    }
}

async function handleTrialWillEnd(supabase: any, subscription: Stripe.Subscription) {
    // Canceled already: it ends with no charge, so there is nothing to warn about.
    if ((subscription as any).cancel_at || subscription.cancel_at_period_end) return;
    const { data: userSubscription } = await supabase
        .from('user_subscriptions')
        .select('user_id, stripe_customer_id')
        .eq('stripe_subscription_id', subscription.id)
        .single();

    if (userSubscription) {
        console.log(`Trial ending soon for user ${userSubscription.user_id}`);

        // Get user email
        const { data: user } = await supabase.auth.admin.getUserById(userSubscription.user_id);

        if (user && subscription.trial_end) {
            const trialEndDate = new Date(subscription.trial_end * 1000);
            const daysLeft = Math.ceil((trialEndDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

            // EMAIL LINK RULE (owner-reported 2026-08-20): never put a billing-portal
        // session URL in an email. Portal sessions are single-use and expire within
        // minutes, so every emailed link died before it was clicked ('For security
        // reasons, this page has expired'). Emails link to the app instead; the app
        // mints a fresh portal session at click time via create-portal-session.

            await sendEmail(
                'trial-ending',
                user.user.email,
                `Your Pro trial ends in ${daysLeft} days`,
                {
                    firstName: user.user.user_metadata?.firstName || user.user.user_metadata?.first_name,
                    daysLeft: daysLeft,
                    trialEndDate: trialEndDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
                    portalUrl: 'https://survey.kalvoe.com'
                }
            );
        }
    } else {
        await sendSuitePlanTrialEnding(subscription);
    }
}

// Handle successful payment
async function handlePaymentSucceeded(supabase: any, invoice: Stripe.Invoice) {
    const subscriptionId = invoiceSubscriptionId(invoice);
    if (!subscriptionId) return;

    // The plan's status now, not 'active' by assumption: a trial's $0 first
    // invoice must leave it trialing, and a payment from an earlier period
    // arriving late must not undo a failure or cancellation since.
    const status = subscriptionDbStatus((await liveSubscription(subscriptionId)).status);
    const { error } = status ? await supabase
        .from('user_subscriptions')
        .update({ status })
        .eq('stripe_subscription_id', subscriptionId) : { error: null };
    if (error) failWrite('marking subscription active', error);

    if (!error) {
        console.log(`Payment succeeded for subscription ${subscriptionId}`);

        // A trial's first invoice is $0: subscription-started already confirmed it.
        if (invoice.customer_email && invoice.customer && invoice.amount_paid > 0) {
            // EMAIL LINK RULE (owner-reported 2026-08-20): never put a billing-portal
        // session URL in an email. Portal sessions are single-use and expire within
        // minutes, so every emailed link died before it was clicked ('For security
        // reasons, this page has expired'). Emails link to the app instead; the app
        // mints a fresh portal session at click time via create-portal-session.

            const subscription = await liveSubscription(subscriptionId);
            await sendEmail(
                'payment-succeeded',
                invoice.customer_email,
                'Payment Received - Thank You!',
                {
                    amount: (invoice.amount_paid / 100).toFixed(2),
                    // Not invoice.period_end: on a subscription's invoice that is
                    // the end of the period before, so it named the day of the mail.
                    nextBillingDate: subscription.cancel_at_period_end || subscription.cancel_at
                        ? '' : longDate(subscriptionPeriod(subscription).end),
                    ...planForMail(subscription),
                }
            );
        }
    }
}

// Handle failed payment
async function handlePaymentFailed(supabase: any, invoice: Stripe.Invoice) {
    const subscriptionId = invoiceSubscriptionId(invoice);
    if (!subscriptionId) return;

    // The plan's status now: a failed attempt that a retry already paid, seen
    // late or twice, must not mark a paid plan past due.
    const status = subscriptionDbStatus((await liveSubscription(subscriptionId)).status);
    const { error } = status ? await supabase
        .from('user_subscriptions')
        .update({ status })
        .eq('stripe_subscription_id', subscriptionId) : { error: null };
    if (error) failWrite('marking subscription past due', error);

    if (!error) {
        console.log(`Payment failed for subscription ${subscriptionId}`);

        // Email only while the plan really is unpaid: a retry that already
        // paid (or a canceled plan) must not ask the customer to fix a card.
        if (paymentStillOwed(status) && invoice.customer_email && invoice.customer) {
            // EMAIL LINK RULE (owner-reported 2026-08-20): never put a billing-portal
        // session URL in an email. Portal sessions are single-use and expire within
        // minutes, so every emailed link died before it was clicked ('For security
        // reasons, this page has expired'). Emails link to the app instead; the app
        // mints a fresh portal session at click time via create-portal-session.

            await sendEmail(
                'payment-failed',
                invoice.customer_email,
                'Payment Failed - Action Required',
                planForMail(await liveSubscription(subscriptionId))
            );
        }
    }
}

// ---------- Company workspace (Enterprise seats) ----------

async function handleCompanyEvent(supabase: any, orgId: string, event: Stripe.Event) {
    // The subscription events carry the state; the checkout event only says
    // a checkout finished, and the subscription.created that follows sets it.
    if (!event.type.startsWith('customer.subscription.')) {
        console.log(`Company ${orgId}: ${event.type} (state comes with the subscription events)`);
        return;
    }
    const deleted = event.type === 'customer.subscription.deleted';
    // Seats and status as Stripe has them now (see liveSubscription): a late
    // update must not put back an old seat count.
    const subscription = deleted
        ? event.data.object as Stripe.Subscription
        : await liveSubscription(event.data.object as Stripe.Subscription);
    const item = subscription.items?.data?.[0];
    // Only the Enterprise price buys seats; anything else grants nothing.
    if (!item || getTierFromPriceId(item.price?.id || '') !== 'enterprise') {
        console.error(`Company ${orgId}: subscription ${subscription.id} is not on the Enterprise price; ignored`);
        return;
    }
    const billingStatus = deleted ? 'canceled' : companyBillingStatus(subscription.status);
    // A late event from an earlier plan must not end the plan bought since.
    const { data: current, error: readError } = await supabase.from('organizations')
        .select('stripe_subscription_id, billing_status').eq('id', orgId).maybeSingle();
    if (readError) failWrite('reading company billing', readError);
    if (!current) {
        console.error(`Company ${orgId} not found for subscription ${subscription.id}`);
        return;
    }
    if (!acceptsCompanySubscription(current, subscription.id)) {
        console.log(`Company ${orgId}: ${event.type} for older subscription ${subscription.id}; ignored`);
        return;
    }
    const update: Record<string, unknown> = {
        billing_status: billingStatus,
        // Back to the 3-seat starting size once the plan ends.
        seat_limit: billingStatus === 'canceled' ? 3 : Math.max(0, item.quantity ?? 0),
        stripe_customer_id: stripeResourceId(subscription.customer),
        stripe_subscription_id: subscription.id,
        updated_at: new Date().toISOString(),
    };
    const write = supabase.from('organizations').update(update).eq('id', orgId).eq('billing_status', current.billing_status);
    const { data, error } = await (current.stripe_subscription_id
        ? write.eq('stripe_subscription_id', current.stripe_subscription_id)
        : write.is('stripe_subscription_id', null)).select('id');
    if (error) failWrite('updating company billing', error);
    if (!data?.length) {
        console.error(`Company ${orgId} not found for subscription ${subscription.id}`);
        return;
    }
    const { error: logError } = await supabase.rpc('_org_log', {
        p_org: orgId, p_actor: subscription.metadata?.payer_id || null, p_action: 'billing.updated',
        p_target_type: 'billing', p_target_id: subscription.id, p_target_label: 'Company plan',
        p_project: null, p_document: null,
        p_details: { status: billingStatus, seats: update.seat_limit },
    });
    if (logError) console.error('company billing log failed', logError.message);
}

// Helper function to determine tier from price ID. A Survey Pro or Kal Voe
// Suite price (found by its Stripe lookup key, KAL-856) is Pro in Survey; a
// Walkthru or Plot price alone is not.
function getTierFromPriceId(priceId: string, price?: Stripe.Price | null): string {
    const proMonthlyPriceId = Deno.env.get('STRIPE_PRO_MONTHLY_PRICE_ID');
    const proAnnualPriceId = Deno.env.get('STRIPE_PRO_ANNUAL_PRICE_ID');
    const enterprisePriceId = Deno.env.get('STRIPE_ENTERPRISE_PRICE_ID');

    if (priceId === proMonthlyPriceId || priceId === proAnnualPriceId || planIncludesSurvey(planForPrice(price))) {
        return 'pro';
    } else if (priceId === enterprisePriceId) {
        return 'enterprise';
    } else {
        return 'free';
    }
}

// ---------- Kal Voe suite plans (KAL-856) ----------
// Every subscription to a suite price (Survey Pro, Walkthru Pro, Plot Pro, the
// Suite) is kept in suite_entitlements under the email it was paid with. The
// apps read that: Walkthru through the suite-entitlement function, Survey
// through apply_suite_plan, which makes the Survey account with that confirmed
// email Pro for a Survey or Suite plan.
async function syncSuiteEntitlement(supabase: any, subscription: Stripe.Subscription) {
    const price = subscription.items.data[0]?.price;
    const plan = planForPrice(price);
    if (!plan) return;

    const customerId = stripeResourceId(subscription.customer as any);
    if (!customerId) return;
    let email = '';
    try {
        const customer = await stripe.customers.retrieve(customerId);
        email = String((customer as Stripe.Customer).email || '').trim().toLowerCase();
    } catch (error) {
        failWrite('reading customer for suite plan', error);
    }
    if (!email) {
        console.error('Suite subscription', subscription.id, 'has a customer with no email; not recorded');
        return;
    }

    const period = subscriptionPeriod(subscription);
    const cancelAt = (subscription as any).cancel_at
        ?? (subscription.cancel_at_period_end ? period.end : null);
    const { error } = await supabase.from('suite_entitlements').upsert({
        stripe_subscription_id: subscription.id,
        stripe_customer_id: customerId,
        stripe_price_id: price?.id ?? null,
        email,
        plan,
        status: ['unpaid', 'paused'].includes(subscription.status) ? 'canceled' : subscription.status,
        current_period_end: period.end ? new Date(period.end * 1000).toISOString() : null,
        cancel_at: cancelAt ? new Date(cancelAt * 1000).toISOString() : null,
        updated_at: new Date().toISOString(),
    }, { onConflict: 'stripe_subscription_id' });
    if (error) failWrite('recording suite plan', error);

    if (planIncludesSurvey(plan) && ['active', 'trialing', 'past_due'].includes(subscription.status)) {
        const { data: userId, error: applyError } = await supabase.rpc('apply_suite_plan_for_email', { p_email: email });
        if (applyError) failWrite('applying suite plan to Survey account', applyError);
        if (userId) await restoreAfterUpgrade(supabase, userId);
    }
}

/** Where the buyer of a suite plan manages it: the app that has it in Settings, under Subscription. */
function suitePlanApp(plan: string) {
    return plan === 'walkthru'
        ? { app: 'walkthru', portalUrl: 'https://walkthru.kalvoe.com' }
        : { app: 'survey', portalUrl: 'https://survey.kalvoe.com' };
}

/** The plan's own name and the app to manage it in, for a mail about any subscription. */
function planForMail(subscription: Stripe.Subscription) {
    const price = subscription.items.data[0]?.price;
    const plan = planForPrice(price) as keyof typeof PLAN_NAMES | null;
    if (plan) return { planName: PLAN_NAMES[plan], ...suitePlanApp(plan) };
    const enterprise = getTierFromPriceId(price?.id || '', price) === 'enterprise';
    return { planName: enterprise ? 'Survey Enterprise' : 'Survey Pro', ...suitePlanApp('survey') };
}

async function suitePlanBuyer(subscription: Stripe.Subscription) {
    const plan = planForPrice(subscription.items.data[0]?.price) as keyof typeof PLAN_NAMES | null;
    const customerId = plan && stripeResourceId(subscription.customer as any);
    if (!plan || !customerId) return null;
    const customer = await stripe.customers.retrieve(customerId) as Stripe.Customer;
    return customer.email ? { plan, email: customer.email, firstName: customer.name?.split(' ')[0] || '' } : null;
}

async function sendSuitePlanTrialEnding(subscription: Stripe.Subscription) {
    try {
        const buyer = subscription.trial_end ? await suitePlanBuyer(subscription) : null;
        if (!buyer) return;
        const daysLeft = Math.ceil((subscription.trial_end! * 1000 - Date.now()) / (1000 * 60 * 60 * 24));
        const planName = PLAN_NAMES[buyer.plan];
        await sendEmail('trial-ending', buyer.email, `Your ${planName} trial ends in ${daysLeft} days`, {
            firstName: buyer.firstName, planName, daysLeft, trialEndDate: longDate(subscription.trial_end), ...suitePlanApp(buyer.plan),
        });
    } catch (error) {
        console.error('Could not send the suite plan trial reminder:', error);
    }
}

async function hasSurveyAccountRow(supabase: any, subscription: Stripe.Subscription) {
    const { data } = await supabase
        .from('user_subscriptions')
        .select('user_id')
        .eq('stripe_subscription_id', subscription.id)
        .limit(1)
        .maybeSingle();
    return Boolean(data);
}

// The same for the day it ends: handleSubscriptionDeleted mails only the Survey
// accounts, so a Walkthru Pro plan ended without a word (KAL-1046).
async function sendSuitePlanEnded(supabase: any, subscription: Stripe.Subscription) {
    try {
        if (!planForPrice(subscription.items.data[0]?.price) || await hasSurveyAccountRow(supabase, subscription)) return;
        const buyer = await suitePlanBuyer(subscription);
        if (!buyer) return;
        const plan = planForMail(subscription);
        await sendEmail('subscription-canceled', buyer.email, `Your ${plan.planName} plan has ended`, { firstName: buyer.firstName, ...plan });
    } catch (error) {
        console.error('Could not send the suite plan ended mail:', error);
    }
}

// A plan bought on kalvoe.com or in Walkthru, with no Survey account row of its
// own: handleSubscriptionUpdate mails only those that have one, so without this
// the buyer heard nothing after they canceled (KAL-1046).
async function sendSuitePlanCancelScheduled(supabase: any, subscription: Stripe.Subscription, previousAttributes?: Record<string, unknown>) {
    try {
        const cancelAt = (subscription as any).cancel_at
            ?? (subscription.cancel_at_period_end ? subscriptionPeriod(subscription).end : null);
        if (!planForPrice(subscription.items.data[0]?.price) || !cancelJustScheduled(cancelAt, previousAttributes)) return;
        const surveyRow = await hasSurveyAccountRow(supabase, subscription);
        if (surveyRow) return;
        const buyer = await suitePlanBuyer(subscription);
        if (!buyer) return;
        const planName = PLAN_NAMES[buyer.plan];
        const endDate = longDate(cancelAt);
        await sendEmail(
            'subscription-cancel-scheduled',
            buyer.email,
            `Cancellation confirmed — ${planName} until ${endDate}`,
            {
                firstName: buyer.firstName,
                planName,
                endDate,
                trial: subscription.status === 'trialing',
                ...suitePlanApp(buyer.plan),
            },
        );
    } catch (error) {
        console.error('Could not send the suite plan cancellation mail:', error);
    }
}

async function sendSuitePlanStarted(supabase: any, session: Stripe.Checkout.Session) {
    try {
        const plan = session.metadata?.kalvoe_plan as keyof typeof PLAN_NAMES;
        const planName = PLAN_NAMES[plan];
        const to = session.customer_details?.email || session.customer_email || '';
        if (!planName || !to || !session.subscription) return;
        const subscription = await stripe.subscriptions.retrieve(session.subscription as string);
        const price = subscription.items.data[0]?.price;
        const amount = typeof price?.unit_amount === 'number'
            ? `${(price.unit_amount / 100).toFixed(2)} ${String(price.currency || 'usd').toUpperCase()}`
            : '';
        const interval = price?.recurring?.interval || 'month';
        const trialEndDate = subscription.status === 'trialing' ? longDate(subscription.trial_end) : '';
        await sendEmail(
            'subscription-started',
            to,
            trialEndDate ? `Your ${planName} trial has started` : `Your ${planName} subscription has started`,
            { firstName: session.customer_details?.name?.split(' ')[0] || '', planName, amount, interval, trialEndDate, ...suitePlanApp(plan) },
        );
    } catch (error) {
        console.error('Could not send the suite plan confirmation:', error);
    }
}
