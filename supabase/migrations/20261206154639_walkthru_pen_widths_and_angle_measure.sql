-- Walkthru marks fix (Walkthru PR 715): pen widths, pen type and angle measures.
-- This change was applied to the shared database on 2026-12-06 before it was in
-- Survey's migrations. The file records exactly what ran, so `supabase db push`
-- finds the version here and deploys go through. It is safe to run again.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $migration$
declare
  ns text;
begin
  foreach ns in array array['private', 'walkthru_private'] loop
    if to_regprocedure(format('%I.annotation_stroke_point_count(jsonb)', ns)) is null then
      continue;
    end if;

    -- Keep the validator's identity: other functions and table constraints
    -- already call it. Save its previous definition only on the first run.
    if to_regprocedure(format('%I.annotation_stroke_point_count_before_pen_widths(jsonb)', ns)) is null then
      execute replace(
        pg_get_functiondef(format('%I.annotation_stroke_point_count(jsonb)', ns)::regprocedure),
        format('FUNCTION %s.annotation_stroke_point_count(', ns),
        format('FUNCTION %s.annotation_stroke_point_count_before_pen_widths(', ns)
      );
    end if;

    execute format($fn$
create or replace function %1$I.annotation_stroke_point_count(p_stroke jsonb)
returns integer language plpgsql immutable set search_path = '' as $body$
declare
  v jsonb := p_stroke;
  m jsonb;
  widths jsonb;
begin
  if jsonb_typeof(v) <> 'object' then
    return %1$I.annotation_stroke_point_count_before_pen_widths(v);
  end if;

  if v ? 'penType' then
    if jsonb_typeof(v->'penType') <> 'string'
       or (v->>'penType') not in ('basic', 'pro', 'calligraphy') then
      return -1;
    end if;
    v := v - 'penType';
  end if;

  if v ? 'penWidths' then
    widths := v->'penWidths';
    if jsonb_typeof(widths) <> 'array'
       or v#>>'{geometry,type}' is distinct from 'centerline'
       or jsonb_typeof(v#>'{geometry,segments,0}') <> 'array'
       or jsonb_array_length(widths) <> jsonb_array_length(v#>'{geometry,segments,0}')
       or exists (
         select 1 from jsonb_array_elements(widths) w
         where jsonb_typeof(w) <> 'number' or w::numeric <= 0 or w::numeric > 5
       ) then
      return -1;
    end if;
    v := v - 'penWidths';
  end if;

  -- An angle is read off a polyline's corner. Below this layer it is checked
  -- like a polyline length, which also checks any scale it carries.
  m := v->'measure';
  if jsonb_typeof(m) = 'object' and m->>'kind' = 'angle' then
    if v#>>'{shape,kind}' is distinct from 'polyline'
       or exists (select 1 from jsonb_object_keys(m) k where k not in ('kind', 'scale')) then
      return -1;
    end if;
    v := jsonb_set(v, '{measure,kind}', '"length"');
  end if;

  return %1$I.annotation_stroke_point_count_before_pen_widths(v);
exception when others then return -1;
end;
$body$;
$fn$, ns);

    execute format(
      'revoke all on function %I.annotation_stroke_point_count_before_pen_widths(jsonb) from public, anon, authenticated, service_role',
      ns
    );
    execute format(
      'grant execute on function %I.annotation_stroke_point_count_before_pen_widths(jsonb) to postgres',
      ns
    );
  end loop;
end;
$migration$;
