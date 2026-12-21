-- KAL-959: Walkthru's text box and callout frames keep their line style.
--
-- Walkthru web and phone save a callout's (and now a text box's) frame line
-- style in stroke.text.format.lineStyle, and a cloud frame's size in
-- format.cloudIntensity (apps/web/src/lib/text-format.ts normalizeTextFormat).
-- This check refused both keys, so every mark with a dashed, dotted or cloud
-- frame failed to save on the server and sat in the phone's retry queue.
--
-- A database without schema walkthru_private (Survey's local test stack)
-- skips this file cleanly. It can run twice.
do $walkthru_text_frame_line_style$
begin
  if to_regnamespace('walkthru_private') is null
     or to_regprocedure('walkthru_private.annotation_text_format_valid(jsonb)') is null then
    raise notice 'Walkthru text frame line style skipped: schema walkthru_private is not in this database';
    return;
  end if;

  execute $sql$
-- Same check as before, plus the two keys with the app's own limits.
create or replace function walkthru_private.annotation_text_format_valid(p_format jsonb)
returns boolean
language plpgsql
immutable
set search_path to ''
as $function$
declare k text; v jsonb;
begin
  if jsonb_typeof(p_format) is distinct from 'object' then return false; end if;
  for k, v in select key, value from jsonb_each(p_format) loop
    if k in ('bold', 'italic', 'underline', 'strike') then
      if jsonb_typeof(v) <> 'boolean' then return false; end if;
    elsif k = 'fontFamily' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[a-zA-Z0-9 -]{1,64}$' then return false; end if;
    elsif k = 'textAlign' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('left', 'center', 'right', 'justify') then return false; end if;
    elsif k = 'verticalAlign' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('top', 'middle', 'bottom') then return false; end if;
    elsif k = 'arrowheadStyle' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('none', 'solidTriangle', 'vShape', 'openCircle', 'square', 'horizontalLine', 'openTriangle', 'diamond', 'slash') then return false; end if;
    elsif k in ('borderColor', 'fillColor') then
      if jsonb_typeof(v) <> 'string' or ((v #>> '{}') !~* '^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$' and not (k = 'fillColor' and v = '"transparent"'::jsonb)) then return false; end if;
    elsif k in ('borderOpacity', 'fillOpacity') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 1 then return false; end if;
    elsif k = 'borderWidth' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 200 then return false; end if;
    -- The frame's line style and cloud size (Walkthru web's TEXT_LINE_STYLES and
    -- normalizeTextFormat): the apps save them, so the database takes them too.
    elsif k = 'lineStyle' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('solid', 'dashed', 'dotted', 'longDash', 'dashDot', 'cloud') then return false; end if;
    elsif k = 'cloudIntensity' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 20 then return false; end if;
    else return false;
    end if;
  end loop;
  return true;
exception when others then return false;
end;
$function$;
  $sql$;
end
$walkthru_text_frame_line_style$;
