-- Recheck batch 1 passed on main (Dec 7): turn these flags on for everyone.
-- The same flags move from beta to rollout in src/featureFlags.js.
update public.feature_flags
   set mode = 'on'
 where key in (
   'home-tags', 'home-shared-views', 'home-columns', 'share-extras',
   'version-delete', 'tracking-filters', 'spotlight', 'area-redact',
   'commenter-role', 'phone-sign'
 );
