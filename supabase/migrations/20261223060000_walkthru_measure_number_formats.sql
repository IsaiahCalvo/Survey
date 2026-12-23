-- KAL-990: a Walkthru page scale keeps how its lengths read, as Survey's does.
-- Survey's "Set page scale" card saves three more fields on a scale: the units
-- (`display`), the rounding (`precision`) and what was typed for a custom scale
-- (`custom`). Walkthru's stroke rules took exactly { ptPerUnit, unit, label }.
-- Adds only: a scale without the new fields is checked just as before.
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
    if to_regprocedure(format('%I.annotation_stroke_point_count_before_scale_format(jsonb)', ns)) is null then
      execute replace(
        pg_get_functiondef(format('%I.annotation_stroke_point_count(jsonb)', ns)::regprocedure),
        format('FUNCTION %s.annotation_stroke_point_count(', ns),
        format('FUNCTION %s.annotation_stroke_point_count_before_scale_format(', ns)
      );
    end if;

    execute format($fn$
create or replace function %1$I.annotation_stroke_point_count(p_stroke jsonb)
returns integer language plpgsql immutable set search_path = '' as $body$
declare
  v jsonb := p_stroke;
  at text[];
  sc jsonb;
  typed jsonb;
begin
  foreach at slice 1 in array array[array['measure', 'scale'], array['pageScale', null]] loop
    at := array_remove(at, null);
    sc := v #> at;
    if jsonb_typeof(sc) is distinct from 'object'
       or not (sc ?| array['display', 'precision', 'custom']) then
      continue;
    end if;

    -- The three travel on `display`: without it the others mean nothing.
    if jsonb_typeof(sc->'display') is distinct from 'string'
       or jsonb_typeof(sc->'precision') is distinct from 'number' then
      return -1;
    end if;
    if (sc->>'display') in ('infrac', 'ftin') then
      if (sc->>'precision')::numeric not in (1, 2, 4, 8, 16) then return -1; end if;
    elsif (sc->>'display') in ('in', 'ft', 'yd', 'mi', 'mm', 'cm', 'm', 'km') then
      if (sc->>'precision')::numeric not in (0, 1, 2, 3, 4) then return -1; end if;
    else
      return -1;
    end if;

    if sc ? 'custom' then
      typed := sc->'custom';
      if jsonb_typeof(typed) <> 'object'
         or not (typed ?& array['paper', 'paperUnit', 'real'])
         or exists (
           select 1 from jsonb_each(typed) e
           where e.key not in ('paper', 'paperUnit', 'real', 'title')
              or jsonb_typeof(e.value) <> 'string'
              or length(e.value #>> '{}') > 60
         )
         or (typed->>'paperUnit') not in ('in', 'mm', 'cm') then
        return -1;
      end if;
    end if;

    v := jsonb_set(v, at, sc - 'display' - 'precision' - 'custom');
  end loop;

  return %1$I.annotation_stroke_point_count_before_scale_format(v);
exception when others then return -1;
end;
$body$;
$fn$, ns);

    execute format(
      'revoke all on function %I.annotation_stroke_point_count_before_scale_format(jsonb) from public, anon, authenticated, service_role',
      ns
    );
    execute format(
      'grant execute on function %I.annotation_stroke_point_count_before_scale_format(jsonb) to postgres',
      ns
    );
  end loop;
end;
$migration$;
