import { createClient } from 'npm:@supabase/supabase-js@2.110.8'
import { agentOverLimit, AGENT_RATE_LIMITED_MESSAGE } from '../_shared/agentSession.ts';
import { parseBody, s } from '../_shared/inputSchema.js';
import {
  renderEmailLayout,
  EMAIL_DANGER,
  EMAIL_CORAL,
  EMAIL_TILE,
  EMAIL_FRAME,
  EMAIL_INK,
  EMAIL_P_STYLE as P,
  EMAIL_FINE_STYLE as FINE,
} from '../_shared/emailLayout.ts'
import { emailPlainText } from '../_shared/emailPlainText.js'
import { GUEST_REFUSED_MESSAGE, isGuestUser } from '../_shared/guestSession.js';
import { needsSecondStep, SECOND_STEP_REFUSED_MESSAGE } from '../_shared/secondStep.js';

// Transactional email via Brevo (consolidated to one email service 2026-07-05).
const BREVO_API_KEY = Deno.env.get('BREVO_API_KEY')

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

const escapeHtml = (v: unknown) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }
  try {
    // Get the authorization header
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'No authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Create Supabase client with the user's auth token
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: { Authorization: authHeader },
        },
      }
    )

    // Verify the user is authenticated
    const {
      data: { user },
      error: userError,
    } = await supabaseClient.auth.getUser()

    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (isGuestUser(user)) {
      return new Response(JSON.stringify({ error: GUEST_REFUSED_MESSAGE }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (needsSecondStep(authHeader, user)) {
      return new Response(JSON.stringify({ error: SECOND_STEP_REFUSED_MESSAGE }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (await agentOverLimit(authHeader, 'send-profile-change-notification', supabaseClient)) {
      return new Response(JSON.stringify({ error: AGENT_RATE_LIMITED_MESSAGE }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Get request body
    // Only what a person can change on their account; anything else would put
    // caller-chosen text into the email subject.
    const parsed = parseBody({
      changedFields: s.array(s.enum(['name', 'password', 'passkey', 'second_step']), { max: 2 }),
    }, await req.json().catch(() => ({})))
    const asked = parsed.ok ? [...new Set(parsed.value.changedFields as string[])] : []
    // The sign-in server sends the password one itself, however it was changed
    // (mailer_notifications_password_changed_enabled, KAL-1086).
    const changedFields = asked.filter((field) => field !== 'password')
    if (asked.length > 0 && changedFields.length === 0) {
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (changedFields.length === 0) {
      return new Response(JSON.stringify({ error: 'No changed fields provided' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Get user's email and name
    const userEmail = user.email

    // Same per-person email ledger as send-email: 30 an hour overall and 5
    // profile-change notices an hour, so one account cannot spend the shared
    // Brevo quota.
    const { data: claim, error: claimError } = await supabaseClient.rpc('claim_email_send', {
      p_template: 'profile-change',
      p_recipient: userEmail ?? '',
      p_is_invite: false,
    })
    if (claimError || claim !== 'allowed') {
      if (claimError) console.error('[send-profile-change-notification] claim_email_send failed:', claimError.message)
      return new Response(JSON.stringify({ error: claim === 'rate_limited' ? 'Too many emails, try again later' : 'Could not send' }), {
        status: claim === 'rate_limited' ? 429 : 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const userName = user.user_metadata?.full_name || user.email

    // Create field list for email
    const fieldList = changedFields.map((field: string) => {
      if (field === 'name') return 'name'
      if (field === 'passkey') return 'list of passkeys'
      if (field === 'second_step') return 'two-step sign-in'
      return field
    }).join(' and ')

    // Email HTML content — rendered through the shared branded frame
    // (supabase/functions/_shared/emailLayout.ts, docs/design/email-style-guide.md).
    const emailHtml = renderEmailLayout({
      brand: { name: 'Kal Voe', logoUrl: null, link: null },
      heading: 'Your account was updated',
      headingColor: EMAIL_DANGER,
      preheader: `Your ${fieldList} was changed. If this wasn't you, act now.`,
      footerReason: `You're receiving this because your Kal Voe account changed.`,
      bodyHtml:
        `<p style="${P}">Hello ${escapeHtml(userName)},</p>` +
        `<p style="${P}">The <strong>${escapeHtml(fieldList)}</strong> on your Kal Voe account was just changed. If you made this change, no action is needed.</p>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-tile em-lead" ` +
        `style="margin:20px 0 0;background-color:${EMAIL_TILE};border:1px solid ${EMAIL_FRAME};border-left:4px solid ${EMAIL_CORAL};border-radius:8px;">` +
        `<tr><td style="padding:14px 16px;font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;font-size:14px;line-height:1.5;">` +
        `<span class="em-ink" style="color:${EMAIL_INK};"><strong>If this wasn't you:</strong> reset your password immediately and contact us at ` +
        `<strong>support@kalvoe.com</strong> &#8212; someone may have access to your account.</span>` +
        `</td></tr></table>` +
        `<p style="${FINE}" class="em-mut">This is an automated security notification from Kal Voe.</p>`,
    })

    // Send email via Brevo transactional API (one email service across the app)
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': String(BREVO_API_KEY),
        'content-type': 'application/json',
        'accept': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'Kal Voe', email: 'no-reply@surveytool.app' },
        to: [{ email: userEmail }],
        subject: `Security alert: your ${fieldList} was changed`,
        htmlContent: emailHtml,
        textContent: emailPlainText(emailHtml),
      }),
    })

    if (!res.ok) {
      const error = await res.text()
      console.error('Brevo API error:', error)
      return new Response(
        JSON.stringify({ error: 'Failed to send email', details: error }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    const data = await res.json()

    return new Response(JSON.stringify({ success: true, data }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    console.error('Error:', error)
    const message = error instanceof Error ? error.message : String(error)
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
