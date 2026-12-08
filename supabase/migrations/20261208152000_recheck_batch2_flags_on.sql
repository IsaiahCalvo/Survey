-- Recheck batch 2 passed on main (Dec 7): turn these flags on for everyone.
-- The same flags move from beta to rollout in src/featureFlags.js.
update public.feature_flags
   set mode = 'on'
 where key in (
   'company-admin', 'sheet-revisions', 'project-export', 'restrict-editing',
   'upload-check', 'upload-review', 'document-review', 'photo-upload'
 );
