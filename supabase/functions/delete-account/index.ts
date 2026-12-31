import Stripe from 'npm:stripe@20.4.1';
import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { COMPANY_OWNER_MESSAGE, deleteStripeCustomer, planOwnedCompanies, runAccountDeletionStages } from '../_shared/accountDeletion.ts';
import { isAgentSession, AGENT_REFUSED_MESSAGE } from '../_shared/agentSession.ts';
import { parseBody, s } from '../_shared/inputSchema.js';
import { plotR2Env } from '../_shared/plotJobFile.js';
import { removePlotFiles } from '../_shared/plotAccountDeletion.js';
import { r2ConfigFromEnv } from '../_shared/r2.js';
import { needsSecondStep, SECOND_STEP_REFUSED_MESSAGE } from '../_shared/secondStep.js';

type AdminClient = ReturnType<typeof createClient<any>>;

const corsHeaders = {
  // INTENTIONAL: this Bearer-authenticated function is called from web,
  // Electron file://, Expo, and Capacitor. See CLAUDE.md CORS invariant.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

type StoredObject = { bucket_id: string; name: string };
type SidecarMove = { name: string; document_id: string };
type PlotFile = { job_id: string; key: string };

// PostgREST caps each response at max_rows, which may be below the asked
// range, so page until a response comes back empty.
async function readAllRows<T>(admin: AdminClient, fn: string, userId: string): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await admin
      .rpc(fn, { target_user_id: userId })
      .range(rows.length, rows.length + 999);
    if (error) throw new Error(`Could not inspect stored files: ${error.message}`);
    if (!data?.length) break;
    rows.push(...(data as T[]));
  }
  return rows;
}

// Names PDFs, sidecars, avatars, survey media, thumbnails and the person's
// own Walkthru files (not the ones Walkthru just handed to another member of a
// shared organization). Media is keyed by document id, so this must run while
// the document rows still exist.
const listOwnedStorage = (admin: AdminClient, userId: string) =>
  readAllRows<StoredObject>(admin, 'account_deletion_storage_objects_suite', userId);

const listSidecarMoves = (admin: AdminClient, userId: string) =>
  readAllRows<SidecarMove>(admin, 'account_deletion_sidecar_moves', userId);

async function moveKeptSidecars(admin: AdminClient, moves: SidecarMove[]) {
  // Other people's documents left the person's projects; their survey JSON
  // follows them to <new project>/<document>_data.json.
  for (let offset = 0; offset < moves.length; offset += 100) {
    const batch = moves.slice(offset, offset + 100);
    const { data, error } = await admin
      .from('documents')
      .select('id, project_id')
      .in('id', batch.map((move) => move.document_id));
    if (error) throw new Error(`Could not look up moved documents: ${error.message}`);
    const projectOf = new Map((data || []).map((row: { id: string; project_id: string | null }) => [row.id, row.project_id]));
    for (const move of batch) {
      const projectId = projectOf.get(move.document_id);
      const target = projectId ? `${projectId}/${move.document_id}_data.json` : null;
      if (!target || target === move.name) continue;
      const { error: moveError } = await admin.storage.from('documents').move(move.name, target);
      // A retry finds the sidecar already moved.
      if (moveError && !/not.?found/i.test(moveError.message)) {
        throw new Error(`Could not keep a shared document's survey data: ${moveError.message}`);
      }
    }
  }
}

async function removeOwnedStorage(admin: AdminClient, objects: StoredObject[]) {
  const byBucket = new Map<string, string[]>();
  for (const { bucket_id, name } of objects) {
    byBucket.set(bucket_id, [...(byBucket.get(bucket_id) || []), name]);
  }
  for (const [bucket, paths] of byBucket) {
    for (let offset = 0; offset < paths.length; offset += 100) {
      const { error } = await admin.storage.from(bucket).remove(paths.slice(offset, offset + 100));
      if (error) throw new Error(`Could not remove stored files: ${error.message}`);
    }
  }
}

// Plot job files in R2 (bucket plot-files): every file of every job in a
// Project the person owns. The jobs go with the projects in the last stage,
// so until then a retry still finds the files that are left.
const listPlotFiles = (admin: AdminClient, userId: string) =>
  readAllRows<PlotFile>(admin, 'account_deletion_plot_files', userId);

// Counts only: never a key, a name or a user id.
const logPlotFiles = (event: string, fields: Record<string, unknown> = {}) => {
  try {
    console.log(JSON.stringify({ fn: 'delete-account', event, ...fields }));
  } catch {
    /* logging must never throw */
  }
};

async function removeOwnedPlotFiles(admin: AdminClient, userId: string, config: ReturnType<typeof r2ConfigFromEnv>) {
  await removePlotFiles({
    rows: await listPlotFiles(admin, userId),
    config,
    forget: async (keys: string[]) => {
      const { error } = await admin.rpc('account_deletion_forget_plot_files', { target_user_id: userId, p_keys: keys });
      if (error) throw new Error(`Could not update Plot's file list: ${error.message}`);
    },
    log: logPlotFiles,
  });
}

// Walkthru shares this auth user. Its delete guard refuses anyone with a walk
// or an organization until walkthru.prepare_account_deletion has handed shared
// organizations to the next member; without this the Auth delete failed after
// every Survey row and file was already gone (#2491).
async function prepareSuiteDeletion(admin: AdminClient, userId: string) {
  const { error } = await admin.rpc('account_deletion_prepare_suite', { target_user_id: userId });
  if (error) throw new Error(`Could not prepare Walkthru data for deletion: ${error.message}`);
}

async function deleteOwnedRows(admin: AdminClient, userId: string) {
  // One RPC means all owned database rows commit or roll back together.
  const { error } = await admin.rpc('delete_account_owned_rows', { target_user_id: userId });
  if (error) throw new Error(`Could not remove account data: ${error.message}`);
}

async function ownedCompanies(admin: AdminClient, userId: string) {
  const { data: mine, error } = await admin
    .from('organization_members')
    .select('organization_id, organizations(billing_status)')
    .eq('user_id', userId)
    .eq('role', 'owner');
  if (error) throw new Error(`Could not read the person's companies: ${error.message}`);
  // One company a row, but the untyped client calls the joined row a list.
  const rows = (mine ?? []) as unknown as { organization_id: string; organizations: { billing_status: string | null } | null }[];
  return Promise.all(rows.map(async (row) => {
    const others = (role?: string) => {
      const query = admin.from('organization_members')
        .select('user_id', { count: 'exact', head: true })
        .eq('organization_id', row.organization_id)
        .neq('user_id', userId);
      return role ? query.eq('role', role) : query;
    };
    const [people, owners] = await Promise.all([others(), others('owner')]);
    if (people.error || owners.error) throw new Error('Could not count the people in a company');
    return {
      id: row.organization_id,
      billingStatus: row.organizations?.billing_status ?? null,
      otherOwners: owners.count ?? 0,
      otherPeople: people.count ?? 0,
    };
  }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json(401, { error: 'Missing authorization header' });
    const parsed = parseBody({ confirmation: s.enum(['DELETE']) }, await req.json().catch(() => ({})));
    const body = parsed.ok ? parsed.value : null;
    if (body?.confirmation !== 'DELETE') return json(400, { error: 'Deletion confirmation is required' });

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(503, { error: 'Account deletion is temporarily unavailable' });
    }

    const caller = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await caller.auth.getUser();
    if (userError || !user) return json(401, { error: 'Unauthorized' });
    if (isAgentSession(authHeader)) return json(403, { error: AGENT_REFUSED_MESSAGE });
    if (needsSecondStep(authHeader, user)) return json(403, { error: SECOND_STEP_REFUSED_MESSAGE });

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: subscription, error: subscriptionError } = await admin
      .from('user_subscriptions')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;

    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (subscription?.stripe_customer_id && !stripeKey) {
      return json(503, { error: 'Account deletion cannot safely cancel billing right now. Please try again later.' });
    }
    const stripe = stripeKey ? new Stripe(stripeKey, {
      apiVersion: '2026-02-25.clover',
      httpClient: Stripe.createFetchHttpClient(),
    }) : null;

    // Like billing above: when Plot files exist but R2 is not configured here,
    // say so before anything is removed instead of failing halfway.
    const plotConfig = r2ConfigFromEnv(plotR2Env((name: string) => Deno.env.get(name)));
    if (!plotConfig && (await listPlotFiles(admin, user.id)).length) {
      return json(503, { error: 'Account deletion cannot remove your Plot files right now. Please try again later.' });
    }

    // Asked before billing is cancelled, so a refusal leaves everything as it was.
    const companies = planOwnedCompanies(await ownedCompanies(admin, user.id));
    if (companies.refuse) return json(409, { error: COMPANY_OWNER_MESSAGE });

    let storedObjects: StoredObject[] = [];
    let sidecarMoves: SidecarMove[] = [];
    await runAccountDeletionStages({
      // Billing remains first so no account can be removed while still billable.
      // Missing Stripe customers are accepted for safe retries.
      cancelBilling: async () => {
        if (stripe) await deleteStripeCustomer(stripe, subscription?.stripe_customer_id);
      },
      // Before anything is removed, so a refusal leaves the account whole.
      prepareSuite: () => prepareSuiteDeletion(admin, user.id),
      deleteDatabaseRows: async () => {
        storedObjects = await listOwnedStorage(admin, user.id);
        sidecarMoves = await listSidecarMoves(admin, user.id);
        await deleteOwnedRows(admin, user.id);
      },
      removeStorage: async () => {
        await moveKeptSidecars(admin, sidecarMoves);
        await removeOwnedStorage(admin, storedObjects);
        await removeOwnedPlotFiles(admin, user.id, plotConfig);
      },
      deleteAuthUser: async () => {
        // The emptied projects outlive the rows stage so a retry can still
        // find unmoved sidecars. Delete them here, which takes their issues
        // and walk links with them. (Left to cascade from the auth user, their
        // metric trigger used to write a usage row for the user being deleted
        // and fail the delete; record_usage_metric now skips that row.)
        // Walks the person owns cascade from the auth user.
        const { error: projectsError } = await admin.from('projects').delete().eq('user_id', user.id);
        if (projectsError) throw new Error(`Could not remove projects: ${projectsError.message}`);
        if (companies.remove.length) {
          const { error: companyError } = await admin.from('organizations').delete().in('id', companies.remove);
          if (companyError) throw new Error(`Could not remove an empty company: ${companyError.message}`);
        }
        const { error } = await admin.auth.admin.deleteUser(user.id);
        if (error) throw error;
      },
    });

    return json(200, { deleted: true });
  } catch (error) {
    console.error('delete-account failed', error instanceof Error ? error.message : String(error));
    return json(500, { error: 'Account deletion could not finish. Please try again or contact support.' });
  }
});
