-- Flag: Home filter chips. The review status, discipline and open-items chip
-- rows over the Home documents list are hidden everywhere, Nightly too (owner
-- 2026-12-12: "Just hide it behind a flag"). A hidden beta flag, off; the
-- review and register data stay. Keep in step with src/featureFlags.js.
insert into public.feature_flags (key, mode, description) values
  ('home-filter-chips', 'off', 'Home filter chips: review status, discipline and open-items chip rows over the documents list.')
on conflict (key) do nothing;
