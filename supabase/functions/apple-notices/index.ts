// Apple's notices about plans bought in the iPhone apps (KAL-1087): renewed,
// cancelled, payment failed, refunded, ran out. App Store Server Notifications
// version 2. Set as the Production and the Sandbox address of both apps in App
// Store Connect.
//
// Public: Apple sends no key. The body is one JWS, and only Apple's signature
// makes it count. A 5xx has Apple send it again (five times over three days).
import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { recordApplePurchase } from '../_shared/applePlanStore.js';
import { AppleSignatureError, readAppleSigned } from '../_shared/appleSigned.js';
import { parseBody, s } from '../_shared/inputSchema.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const MAX_LENGTH = 256 * 1024;

Deno.serve(async (req) => {
    // Only so the release health check can see the function is up.
    if (req.method === 'OPTIONS') return new Response('ok', { headers: { 'Cache-Control': 'no-store' } });
    if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

    try {
        const parsed = parseBody({ signedPayload: s.string({ min: 1, max: MAX_LENGTH }) }, await req.json().catch(() => null));
        if (!parsed.ok) return json({ error: parsed.error }, 400);
        const notice = await readAppleSigned((parsed.value as { signedPayload: string }).signedPayload);
        const kind = [notice.notificationType, notice.subtype].filter(Boolean).join(' ');

        // A test notice, and the ones that aren't about one purchase.
        const transaction = notice.data?.signedTransactionInfo;
        if (typeof transaction !== 'string') {
            console.log(`apple-notices: ${kind}, nothing to record`);
            return json({ received: true });
        }
        const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
            auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
        });
        const { outcome } = await recordApplePurchase(db, {
            transaction,
            renewal: typeof notice.data.signedRenewalInfo === 'string' ? notice.data.signedRenewalInfo : null,
            sandbox: Deno.env.get('APPLE_SANDBOX_PLANS') !== 'off',
        });
        console.log(`apple-notices: ${kind}: ${outcome}`);
        return json({ received: true });
    } catch (error) {
        if (error instanceof AppleSignatureError) {
            console.error('apple-notices: refused:', error.message);
            return json({ error: 'Not signed by Apple.' }, 400);
        }
        console.error('apple-notices failed:', error instanceof Error ? error.message : String(error));
        return json({ error: 'Could not record this.' }, 500);
    }
});
