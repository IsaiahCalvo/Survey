// scripts/platform-rules.mjs — the part of our database `supabase db dump` leaves out.
//
// The dump skips Supabase's own schemas, and with them OUR access rules and
// triggers on their tables: who may read a stored file (storage.objects), who
// may join a live channel (realtime.messages), and what happens when a person
// signs up (auth.users). A database restored without them holds every row but
// opens no file and gives new people no profile. It skips pg_cron's jobs too.
//
// appendPlatformRules() adds them to the end of schema.sql, so every restore
// gets them with no extra step. Jobs go in as comments: some call the live
// apps, so a test restore must not start them (docs/ROLLBACK.md).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const OURS = "('auth', 'storage', 'realtime')";
// The expressions print as this session's search_path reads them, so the
// restore reads them back under the same one.
const RULES_SQL = `
with rules as (
  select format('policy %s.%s %s', schemaname, tablename, policyname) as name,
    format('CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s;', policyname, schemaname, tablename, permissive, cmd,
      (select string_agg(quote_ident(role), ', ' order by role) from unnest(roles::text[]) role),
      ' USING (' || qual || ')', ' WITH CHECK (' || with_check || ')') as sql
  from pg_policies where schemaname in ${OURS}
  union all
  select format('trigger %s.%s %s', n.nspname, c.relname, t.tgname), pg_get_triggerdef(t.oid) || ';'
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_proc f on f.oid = t.tgfoid join pg_namespace fn on fn.oid = f.pronamespace
  where not t.tgisinternal and t.tgparentid = 0 and n.nspname in ${OURS} and fn.nspname not in ${OURS}
)
select current_setting('search_path') as path, to_regclass('cron.job') is not null as cron,
  (select json_agg(rules order by name) from rules) as rules`;
const JOBS_SQL = `select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) as sql from cron.job where active order by jobname`;
const HEADING = '-- Our rules and triggers on Supabase\'s own tables (scripts/platform-rules.mjs)';
const MARK = '-- platform rule: ';

/**
 * Asks a database for rows. `source` is ['--linked'], through the CLI's own
 * sign-in, or ['--db-url', url], through psql, as the CLI insists on TLS there.
 */
export function ask(cli, source) {
  return (sql) => {
    const [cmd, ...args] = source[0] === '--linked'
      ? [...cli, 'db', 'query', '--linked', '-o', 'json', sql]
      : ['psql', '--no-psqlrc', '-At', '-c', `select coalesce(json_agg(q), '[]') from (${sql.replace(/;\s*$/, '')}) q`, source[1]];
    const result = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    // Never the tool's own words: they can hold the connection address.
    if (result.status !== 0) throw new Error(`${cmd} could not read the database's rules (exit ${result.status})`);
    // Under an agent the CLI wraps the rows in an object.
    const answer = JSON.parse(result.stdout.slice(result.stdout.search(/[[{]/)));
    return Array.isArray(answer) ? answer : answer.rows;
  };
}

/** { path, rules: Map(name -> statement), jobs } of a database. */
export function readPlatformRules(query) {
  const [row] = query(RULES_SQL);
  const rules = typeof row.rules === 'string' ? JSON.parse(row.rules) : row.rules;
  return {
    path: row.path,
    rules: new Map((rules || []).map(({ name, sql }) => [name, sql])),
    jobs: row.cron === true || row.cron === 't' ? query(JOBS_SQL).map(({ sql }) => sql) : [],
  };
}

export function platformRulesSql({ path, rules, jobs }) {
  return [
    '', HEADING, `SET search_path = ${path};`,
    ...[...rules].flatMap(([name, sql]) => [`${MARK}${name}`, sql]),
    "SELECT pg_catalog.set_config('search_path', '', false);",
    '', '-- Scheduled jobs. Run by hand, last, and only on the database that takes over from live.',
    ...jobs.flatMap((sql) => sql.split('\n').map((line) => `-- ${line}`)), '',
  ].join('\n');
}

/** The rules a schema dump holds, name -> statement. Empty when it has none. */
export function rulesInDump(sql) {
  const from = sql.indexOf(`\n${HEADING}\n`);
  if (from < 0) return new Map();
  return new Map(sql.slice(from).split(`\n${MARK}`).slice(1).map((part) => {
    const end = part.indexOf('\n');
    return [part.slice(0, end), part.slice(end + 1).split("\nSELECT pg_catalog.set_config('search_path'")[0]];
  }));
}

export function appendPlatformRules(schemaFile, query) {
  const found = readPlatformRules(query);
  // Our apps can't work without them, so none means the question went wrong.
  if (!found.rules.size) throw new Error("no rules found on Supabase's own tables");
  fs.appendFileSync(schemaFile, platformRulesSql(found));
  return found;
}
