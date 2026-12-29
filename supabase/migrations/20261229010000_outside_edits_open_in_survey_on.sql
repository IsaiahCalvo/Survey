-- KAL-978: these two passed their tests, so they are on for everyone. The same
-- flags move from beta to rollout in src/featureFlags.js.
insert into public.feature_flags (key, mode) values
  ('outside-edits', 'on'),
  ('open-in-survey', 'on')
on conflict (key) do update set mode = excluded.mode;
