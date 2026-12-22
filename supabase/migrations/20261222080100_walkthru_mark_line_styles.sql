-- KAL-979: marks keep every line style and arrowhead the app offers.
--
-- The app offers Long dash and Dash-dot on every mark, and Reverse open arrow
-- and Reverse closed arrow on lines, arrows, polylines and callouts, but these
-- checks did not know them, so such a mark was refused and lost. Only the
-- three lists change. The file can run twice, and skips a database without
-- schema walkthru_private.
do $walkthru_mark_line_styles$
declare
  v_name text;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_name, v_old, v_new in values
    ('annotation_stroke_point_count_base_20261017',
     $q$('solid', 'dashed', 'dotted')$q$,
     $q$('solid', 'dashed', 'dotted', 'longDash', 'dashDot')$q$),
    ('annotation_stroke_point_count_before_shared_stack',
     $q$'diamond','square','slash')$q$,
     $q$'diamond','square','slash','rOpenArrow','rClosedArrow')$q$),
    ('annotation_text_format_valid',
     $q$'diamond', 'slash')$q$,
     $q$'diamond', 'slash', 'rOpenArrow', 'rClosedArrow')$q$)
  loop
    if to_regprocedure('walkthru_private.' || v_name || '(jsonb)') is null then
      raise notice 'Walkthru mark styles skipped: walkthru_private.% is not in this database', v_name;
      continue;
    end if;
    v_def := pg_get_functiondef(to_regprocedure('walkthru_private.' || v_name || '(jsonb)'));
    continue when strpos(v_def, v_new) > 0;
    if strpos(v_def, v_old) = 0 then
      raise exception 'walkthru_private.% has changed: its style list was not found', v_name;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end
$walkthru_mark_line_styles$;
