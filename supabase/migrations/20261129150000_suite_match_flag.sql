-- Nightly flag suite-match (owner 2026-11-29): Survey and Walkthru belong
-- together. Pen menu sized like Walkthru's with whole words, opacity menus for
-- pen, highlighter and shapes, a calmer View card, draw tools in order and the
-- Ruler under Measure.
INSERT INTO public.feature_flags (key, mode, description) VALUES
  ('suite-match', 'off', 'Match Walkthru: smaller pen menu, opacity menus, calmer View card, draw tools in order, Ruler under Measure.')
ON CONFLICT (key) DO NOTHING;
