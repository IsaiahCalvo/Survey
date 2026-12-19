-- Recheck batch 4 and team-plus passed on main (Dec 8): turn these flags on
-- for everyone. The same flags move from beta to rollout in src/featureFlags.js.
update public.feature_flags
   set mode = 'on'
 where key in (
   'survey-report', 'own-excel-layouts', 'drive-sync-back', 'sheet-team-sync',
   'survey-connector-writes', 'suite-match', 'team-plus'
 );
