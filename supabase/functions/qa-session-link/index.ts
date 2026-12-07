import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { handleQaSessionLink } from '../_shared/qaSessionLink/service.js';

Deno.serve((request) => {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  return handleQaSessionLink(request, {
    secret: Deno.env.get('QA_SESSION_SECRET'),
    testEmails: Deno.env.get('QA_TEST_EMAILS'),
    generateLink: url && serviceRoleKey
      ? (email, redirectTo) => {
        const client = createClient(url, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        return client.auth.admin.generateLink({
          type: 'magiclink',
          email,
          options: { redirectTo },
        });
      }
      : undefined,
  });
});
