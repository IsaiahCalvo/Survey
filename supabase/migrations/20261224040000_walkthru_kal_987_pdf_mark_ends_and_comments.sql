-- KAL-987: Walkthru gives a PDF's own pen marks and lines what Survey gives
-- them: line ends to set, and comments on every kind of mark.
-- Adds only. Every style and comment that is valid today stays valid.
do $walkthru$
declare
  definition text;
  old_keys constant text := $t$'opacity','lineStyle','locked','order'))$t$;
  new_keys constant text := $t$'opacity','lineStyle','locked','order','arrowheadStyle','startArrowheadStyle'))$t$;
  old_check constant text := $t$ and (not value ? 'locked' or $t$;
  end_check constant text := $t$ and (not value ? '%1$s' or coalesce(value->>'%1$s' in ('none','solidTriangle','openTriangle','openCircle','vShape','rOpenArrow','rClosedArrow','horizontalLine','diamond','square','slash'), false))
$t$;
  old_kinds constant text := $t$v_type not in ('Square','Circle')$t$;
  new_kinds constant text := $t$v_type not in ('Square','Circle','Ink','Line','PolyLine','Polygon','Highlight','Underline','StrikeOut','Squiggly','FreeText','Stamp')$t$;
  comment_function constant regprocedure :=
    to_regprocedure('walkthru.add_imported_shape_comment(uuid,uuid,integer,text,jsonb,uuid[],uuid)');
begin
  if to_regclass('walkthru.floors') is null then
    return;
  end if;
  set local lock_timeout = '5s';

  definition := pg_get_functiondef('walkthru_private.valid_imported_annotation_style(jsonb)'::regprocedure);
  if strpos(definition, new_keys) = 0 then
    if strpos(definition, old_keys) = 0 or strpos(definition, old_check) = 0 then
      raise exception 'Unexpected Walkthru imported annotation style validator';
    end if;
    execute replace(
      replace(definition, old_keys, new_keys),
      old_check,
      format(end_check, 'arrowheadStyle') || format(end_check, 'startArrowheadStyle') || old_check
    );
  end if;

  if comment_function is null then
    return;
  end if;
  definition := pg_get_functiondef(comment_function);
  if strpos(definition, new_kinds) = 0 then
    if strpos(definition, old_kinds) = 0 then
      raise exception 'Unexpected Walkthru imported shape comment function';
    end if;
    execute replace(definition, old_kinds, new_kinds);
  end if;
end
$walkthru$;
