-- KAL-987: Walkthru's Properties panel takes what Survey's does: a mark can
-- carry a Subject (one line, 80 characters) and a Note (2,000 characters), and
-- a PDF's own rectangle, ellipse or polygon can carry a fill pattern.
-- Adds only. Every mark and every style that is valid today stays valid.
do $walkthru$
declare
  definition text;
  old_keys constant text := $t$'startArrowheadStyle','points'))$t$;
  new_keys constant text := $t$'startArrowheadStyle','points','hatch','subject','note'))$t$;
  old_check constant text := $t$ and (not value ? 'locked' or $t$;
  new_checks constant text := $t$ and (not value ? 'hatch' or coalesce(value->>'hatch' in ('none','diagonal','back-diagonal','crosshatch','horizontal','vertical','grid'), false))
 and (not value ? 'subject' or (jsonb_typeof(value->'subject')='string' and char_length(value->>'subject') between 1 and 80))
 and (not value ? 'note' or (jsonb_typeof(value->'note')='string' and char_length(value->>'note') between 1 and 2000))
$t$;
begin
  if to_regclass('walkthru.floors') is null then
    return;
  end if;
  set local lock_timeout = '5s';

  -- The PDF's own marks: one JSON style per edited mark.
  definition := pg_get_functiondef('walkthru_private.valid_imported_annotation_style(jsonb)'::regprocedure);
  if strpos(definition, new_keys) = 0 then
    if strpos(definition, old_keys) = 0 or strpos(definition, old_check) = 0 then
      raise exception 'Unexpected Walkthru imported annotation style validator';
    end if;
    execute replace(replace(definition, old_keys, new_keys), old_check, new_checks || old_check);
  end if;

  -- Marks drawn in Walkthru. Keep the validator's identity: other functions and
  -- table constraints already call it. Save its body only on the first run.
  if to_regprocedure('walkthru_private.annotation_stroke_point_count_before_subject_note(jsonb)') is null then
    execute replace(
      pg_get_functiondef('walkthru_private.annotation_stroke_point_count(jsonb)'::regprocedure),
      'FUNCTION walkthru_private.annotation_stroke_point_count(',
      'FUNCTION walkthru_private.annotation_stroke_point_count_before_subject_note('
    );
  end if;
  execute $migration$
create or replace function walkthru_private.annotation_stroke_point_count(p_stroke jsonb)
returns integer language plpgsql immutable set search_path = '' as $fn$
begin
  if jsonb_typeof(p_stroke) = 'object' then
    if p_stroke ? 'subject' and (
      jsonb_typeof(p_stroke->'subject') <> 'string' or char_length(p_stroke->>'subject') not between 1 and 80
    ) then
      return -1;
    end if;
    if p_stroke ? 'note' and (
      jsonb_typeof(p_stroke->'note') <> 'string' or char_length(p_stroke->>'note') not between 1 and 2000
    ) then
      return -1;
    end if;
    p_stroke := p_stroke - 'subject' - 'note';
  end if;
  return walkthru_private.annotation_stroke_point_count_before_subject_note(p_stroke);
end;
$fn$;
revoke all on function walkthru_private.annotation_stroke_point_count_before_subject_note(jsonb) from public, anon, authenticated, service_role;
grant execute on function walkthru_private.annotation_stroke_point_count_before_subject_note(jsonb) to postgres;
$migration$;
end
$walkthru$;
