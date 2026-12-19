-- Recheck batch 3 passed on main (Dec 7): turn these flags on for everyone.
-- The same flags move from beta to rollout in src/featureFlags.js.
update public.feature_flags
   set mode = 'on'
 where key in (
   'project-issues', 'sheet-set-view', 'sheet-register', 'project-activity',
   'project-photos', 'project-access', 'item-assign-email', 'offline-docs',
   'page-op-sync', 'page-records'
 );
