import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { emailPlainText } from '../_shared/emailPlainText.js';
import { edgeRateLimit } from '../_shared/requestRateLimit.js';
import {
  AGENT_SIGN_IN_PER_MINUTE,
  handleAgentSignInLink,
} from '../_shared/agentSignInLink/service.js';

const url = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const brevoKey = Deno.env.get('BREVO_API_KEY');

const admin = url && serviceRoleKey
  ? createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

Deno.serve((request) => handleAgentSignInLink(request, {
  generateLink: admin
    ? (email: string) => admin.auth.admin.generateLink({ type: 'magiclink', email })
    : undefined,
  rateLimit: admin
    ? () => edgeRateLimit(admin, 'agent-sign-in-link', 'all', AGENT_SIGN_IN_PER_MINUTE)
    : undefined,
  sendMail: brevoKey
    ? async ({ to, subject, htmlContent }: { to: string; subject: string; htmlContent: string }) => {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevoKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: 'Kal Voe', email: 'no-reply@surveytool.app' },
          to: [{ email: to }],
          subject,
          htmlContent,
          textContent: emailPlainText(htmlContent),
        }),
      });
      return response.ok;
    }
    : undefined,
}));
