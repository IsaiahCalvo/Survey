-- KAL-1011: the product and door type a company picks for each Category of a
-- walk in Plot, kept for everyone in the company.
--
-- A walk from Walkthru says "Card reader" and never which door type it is. The
-- first designer who brings one into Plot picks the Block and the Typical once.
-- Plot keeps that here, so the next walk starts there on every computer in the
-- company (Plot: src/suite/company-picks.ts).
--
-- block_id and typical_id are Plot's own library ids ('block-cr',
-- 'lib-door-a7'). An empty typical_id means the Block's own Typical.
--
-- Who may read and change a row: the company's people, any role, as with
-- adding to the Company library. Nobody else, signed in or not.
--
-- New table only: no existing table or row is changed.
-- To undo: DROP TABLE public.plot_category_picks;

CREATE TABLE IF NOT EXISTS public.plot_category_picks (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  category        text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 1 AND 250),
  block_id        text NOT NULL CHECK (char_length(block_id) BETWEEN 1 AND 120),
  typical_id      text NOT NULL DEFAULT '' CHECK (char_length(typical_id) <= 120),
  PRIMARY KEY (organization_id, category)
);

ALTER TABLE public.plot_category_picks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plot_category_picks FROM anon;
REVOKE ALL ON public.plot_category_picks FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.plot_category_picks TO authenticated;

DROP POLICY IF EXISTS plot_category_picks_select ON public.plot_category_picks;
CREATE POLICY plot_category_picks_select ON public.plot_category_picks
  FOR SELECT TO authenticated USING (public.my_org_role(organization_id) IS NOT NULL);

DROP POLICY IF EXISTS plot_category_picks_insert ON public.plot_category_picks;
CREATE POLICY plot_category_picks_insert ON public.plot_category_picks
  FOR INSERT TO authenticated WITH CHECK (public.my_org_role(organization_id) IS NOT NULL);

DROP POLICY IF EXISTS plot_category_picks_update ON public.plot_category_picks;
CREATE POLICY plot_category_picks_update ON public.plot_category_picks
  FOR UPDATE TO authenticated
  USING (public.my_org_role(organization_id) IS NOT NULL)
  WITH CHECK (public.my_org_role(organization_id) IS NOT NULL);
