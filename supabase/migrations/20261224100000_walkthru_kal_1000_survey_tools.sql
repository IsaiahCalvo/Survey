-- KAL-1000: Walkthru's plan page takes the tools Survey has. Marks can now be
--   * a Polylength, a Wall area or a Volume (with a height or depth), and any
--     measurement can carry Survey's caption settings;
--   * a Hyperlink (a box with `link`), an Audio note (a picture with `audio`)
--     or a Counter pin (an ellipse with `counter`);
-- and a page comment can be a pin: a Comment, an Issue or a Task at a spot on
-- the page. An audio note is up to 900 KB, so one save may now be 1 MB.
-- Adds only. Everything that is valid today stays valid.
do $walkthru$
declare
  ns text;
  definition text;
  target regprocedure;
begin
  if to_regclass('walkthru.floors') is null and to_regprocedure('private.annotation_stroke_point_count(jsonb)') is null then
    return;
  end if;
  set local lock_timeout = '5s';

  foreach ns in array array['private', 'walkthru_private'] loop
    if to_regprocedure(format('%I.annotation_stroke_point_count(jsonb)', ns)) is null then
      continue;
    end if;

    -- Keep the validator's identity: other functions and table constraints
    -- already call it. Save its body only on the first run.
    if to_regprocedure(format('%I.annotation_stroke_point_count_before_survey_tools(jsonb)', ns)) is null then
      execute replace(
        pg_get_functiondef(format('%I.annotation_stroke_point_count(jsonb)', ns)::regprocedure),
        format('FUNCTION %s.annotation_stroke_point_count(', ns),
        format('FUNCTION %s.annotation_stroke_point_count_before_survey_tools(', ns)
      );
    end if;

    execute format($fn$
create or replace function %1$I.annotation_stroke_point_count(p_stroke jsonb)
returns integer language plpgsql immutable set search_path = '' as $body$
declare
  v jsonb := p_stroke;
  shape text := p_stroke #>> '{shape,kind}';
  m jsonb;
  d jsonb;
  kind text;
  k text;
begin
  if jsonb_typeof(v) is distinct from 'object' then
    return %1$I.annotation_stroke_point_count_before_survey_tools(v);
  end if;

  -- Measurements: three more kinds, and how the caption reads.
  m := v->'measure';
  if jsonb_typeof(m) = 'object' and (
       (m->>'kind') in ('polylength', 'wallArea', 'volume')
       or m ?| array['depth', 'label', 'fields', 'captionSize', 'segments', 'ownScale', 'dim']
     ) then
    kind := m->>'kind';
    if (kind = 'polylength' and shape is distinct from 'polyline')
       or (kind in ('wallArea', 'volume') and shape is distinct from 'polygon')
       or ((kind in ('wallArea', 'volume')) <> (m ? 'depth')) then
      return -1;
    end if;
    if m ? 'depth' and (
      jsonb_typeof(m->'depth') <> 'number' or (m->>'depth')::numeric <= 0 or (m->>'depth')::numeric > 10000000
    ) then return -1; end if;
    if m ? 'label' and (
      jsonb_typeof(m->'label') <> 'string' or char_length(m->>'label') not between 1 and 320
    ) then return -1; end if;
    if m ? 'fields' then
      if jsonb_typeof(m->'fields') <> 'array' or jsonb_array_length(m->'fields') > 8 or exists (
        select 1 from jsonb_array_elements(m->'fields') f
        where jsonb_typeof(f) <> 'string'
           or (f #>> '{}') not in ('label', 'length', 'perimeter', 'area', 'depth', 'wallArea', 'volume', 'angle')
      ) then return -1; end if;
    end if;
    if m ? 'captionSize' and (
      jsonb_typeof(m->'captionSize') <> 'number' or (m->>'captionSize')::numeric not between 8 and 24
    ) then return -1; end if;
    if m ? 'segments' and (
      kind not in ('polylength', 'perimeter') or jsonb_typeof(m->'segments') <> 'string'
      or (m->>'segments') not in ('off', 'inline', 'upright', 'above')
    ) then return -1; end if;
    if m ? 'ownScale' and jsonb_typeof(m->'ownScale') <> 'boolean' then return -1; end if;
    if m ? 'dim' then
      d := m->'dim';
      if kind <> 'length' or jsonb_typeof(d) <> 'object' or exists (
        select 1 from jsonb_object_keys(d) x
        where x not in ('leader', 'caption', 'size', 'color', 'bg', 'bgOpacity', 'captionOffset', 'captionTurn')
      ) then return -1; end if;
      if d ? 'leader' and (jsonb_typeof(d->'leader') <> 'number' or abs((d->>'leader')::numeric) > 1000) then return -1; end if;
      if d ? 'caption' and (d->>'caption') not in ('inline', 'above') then return -1; end if;
      if d ? 'size' and (jsonb_typeof(d->'size') <> 'number' or (d->>'size')::numeric not between 2 and 24) then return -1; end if;
      foreach k in array array['color', 'bg'] loop
        if d ? k and (jsonb_typeof(d->k) <> 'string' or (d->>k) !~ '^#[0-9A-Fa-f]{6}$') then return -1; end if;
      end loop;
      if d ? 'bgOpacity' and (jsonb_typeof(d->'bgOpacity') <> 'number' or (d->>'bgOpacity')::numeric not in (0.25, 0.5, 0.75, 1)) then return -1; end if;
      if d ? 'captionTurn' and (jsonb_typeof(d->'captionTurn') <> 'number' or abs((d->>'captionTurn')::numeric) > 180) then return -1; end if;
      if d ? 'captionOffset' and (
        jsonb_typeof(d->'captionOffset') <> 'object' or not (d->'captionOffset' ?& array['x', 'y'])
        or exists (
          select 1 from jsonb_each(d->'captionOffset') e
          where e.key not in ('x', 'y') or jsonb_typeof(e.value) <> 'number' or abs((e.value #>> '{}')::numeric) > 100000
        )
      ) then return -1; end if;
    end if;
    m := m - array['depth', 'label', 'fields', 'captionSize', 'segments', 'ownScale', 'dim'];
    m := jsonb_set(m, '{kind}', to_jsonb(case kind
      when 'polylength' then 'length' when 'wallArea' then 'area' when 'volume' then 'area' else kind end));
    v := jsonb_set(v, '{measure}', m);
  end if;

  -- One mark is one thing.
  if (v ? 'link')::int + (v ? 'audio')::int + (v ? 'counter')::int > 1 then return -1; end if;

  -- Hyperlink: a box that goes to a website, a page or an area of a page.
  if v ? 'link' then
    d := v->'link';
    if jsonb_typeof(d) <> 'object' or shape is distinct from 'rect'
       or v ?| array['text', 'measure', 'textMarkup', 'image']
       or exists (select 1 from jsonb_object_keys(d) x where x not in ('kind', 'href', 'floorId', 'pageIndex', 'rect', 'style'))
       or coalesce(d->>'style', 'box') not in ('box', 'dashed', 'underline', 'none') then
      return -1;
    end if;
    if d->>'kind' = 'url' then
      if d ?| array['floorId', 'pageIndex', 'rect'] or jsonb_typeof(d->'href') is distinct from 'string'
         or length(d->>'href') > 2048 or (d->>'href') !~* '^(https?://|mailto:|tel:)[^[:space:]]+$' then return -1; end if;
    elsif d->>'kind' in ('page', 'area') then
      if d ? 'href' or jsonb_typeof(d->'floorId') is distinct from 'string'
         or (d->>'floorId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or jsonb_typeof(d->'pageIndex') is distinct from 'number'
         or (d->>'pageIndex') !~ '^[0-9]{1,9}$'
         or (d->>'kind' = 'area') <> (d ? 'rect') then return -1; end if;
      if d ? 'rect' and (
        jsonb_typeof(d->'rect') <> 'object' or not (d->'rect' ?& array['x', 'y', 'width', 'height'])
        or exists (
          select 1 from jsonb_each(d->'rect') e
          where e.key not in ('x', 'y', 'width', 'height') or jsonb_typeof(e.value) <> 'number'
             or (e.value #>> '{}')::numeric not between 0 and 1
        )
      ) then return -1; end if;
    else
      return -1;
    end if;
    v := v - 'link';
  end if;

  -- Audio note: a picture (the badge) that carries a short clip.
  if v ? 'audio' then
    d := v->'audio';
    if jsonb_typeof(d) <> 'object' or not (v ? 'image')
       or exists (select 1 from jsonb_object_keys(d) x where x not in ('src', 'durationMs', 'name'))
       or jsonb_typeof(d->'src') is distinct from 'string' or length(d->>'src') > 921600
       or (d->>'src') !~* '^data:audio/(webm|ogg|mp4|mpeg|mp3|aac|wav|x-wav|wave|x-m4a|m4a|flac|x-flac)(;[^,;]*)*;base64,[A-Za-z0-9+/=]+$'
       or jsonb_typeof(d->'durationMs') is distinct from 'number' or (d->>'durationMs')::numeric not between 0 and 3600000
       or jsonb_typeof(d->'name') is distinct from 'string' or char_length(d->>'name') not between 1 and 120 then
      return -1;
    end if;
    v := v - 'audio';
  end if;

  -- Counter: a numbered pin in a series.
  if v ? 'counter' then
    d := v->'counter';
    if jsonb_typeof(d) <> 'object' or shape is distinct from 'ellipse'
       or v ?| array['text', 'measure', 'textMarkup', 'image']
       or exists (
         select 1 from jsonb_object_keys(d) x
         where x not in ('seriesId', 'createdAt', 'seriesStart', 'displayNumber', 'pointerAngle', 'seriesName', 'seriesOrder', 'numberColor')
       )
       or jsonb_typeof(d->'seriesId') is distinct from 'string' or (d->>'seriesId') !~ '^[A-Za-z0-9_-]{1,64}$'
       or jsonb_typeof(d->'createdAt') is distinct from 'number'
       or jsonb_typeof(d->'seriesStart') is distinct from 'number' or (d->>'seriesStart') !~ '^[0-9]{1,6}$'
       or jsonb_typeof(d->'displayNumber') is distinct from 'number' or (d->>'displayNumber') !~ '^[0-9]{1,7}$'
       or jsonb_typeof(d->'pointerAngle') is distinct from 'number' or abs((d->>'pointerAngle')::numeric) > 720
       or (d ? 'seriesName' and (jsonb_typeof(d->'seriesName') <> 'string' or char_length(d->>'seriesName') not between 1 and 120))
       or (d ? 'seriesOrder' and (jsonb_typeof(d->'seriesOrder') <> 'number' or abs((d->>'seriesOrder')::numeric) > 1000000000))
       or (d ? 'numberColor' and (jsonb_typeof(d->'numberColor') <> 'string' or (d->>'numberColor') !~ '^#[0-9A-Fa-f]{6}$')) then
      return -1;
    end if;
    v := v - 'counter';
  end if;

  return %1$I.annotation_stroke_point_count_before_survey_tools(v);
exception when others then return -1;
end;
$body$;
$fn$, ns);

    execute format(
      'revoke all on function %I.annotation_stroke_point_count_before_survey_tools(jsonb) from public, anon, authenticated, service_role', ns);
    execute format(
      'grant execute on function %I.annotation_stroke_point_count_before_survey_tools(jsonb) to postgres', ns);

    -- One save may be 1 MB: an audio note is up to 900 KB.
    for target, definition in
      select p.oid::regprocedure, pg_get_functiondef(p.oid)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = ns and p.proname in ('mutate_saved_annotations_internal', 'commit_selected_annotation_edits_internal')
    loop
      if definition ~ '524288|655360' then
        execute replace(replace(definition, '524288', '1048576'), '655360', '1179648');
      end if;
    end loop;
    if to_regclass(format('%I.annotation_mutation_receipts', ns)) is not null then
      execute format('alter table %I.annotation_mutation_receipts drop constraint if exists annotation_mutation_receipts_result_metadata_size', ns);
      execute format('alter table %I.annotation_mutation_receipts add constraint annotation_mutation_receipts_result_metadata_size
        check (result_metadata is null or octet_length(convert_to(result_metadata::text, ''UTF8''::name)) <= 1048576) not valid', ns);
      execute format('alter table %I.annotation_mutation_receipts validate constraint annotation_mutation_receipts_result_metadata_size', ns);
    end if;
  end loop;
end
$walkthru$;

-- Page pins, as Survey's (20261110178000_comment_pins.sql): a page thread
-- with a spot on the page (fractions of its width and height, from the top
-- left). Issues and tasks carry a status and a number per walk (ISS-7, TSK-1).
do $pins$
declare
  ns text;
  priv text;
begin
  foreach ns in array array['public', 'walkthru'] loop
    if to_regclass(format('%I.annotation_comments', ns)) is null then
      continue;
    end if;
    priv := case ns when 'walkthru' then 'walkthru_private' else 'private' end;
    set local lock_timeout = '5s';

    execute format('alter table %I.annotation_comments
      add column if not exists pin_x double precision,
      add column if not exists pin_y double precision,
      add column if not exists pin_kind text,
      add column if not exists pin_status text,
      add column if not exists pin_number integer', ns);

    if not exists (
      select 1 from pg_constraint
      where conname = 'annotation_comments_pin_shape' and conrelid = format('%I.annotation_comments', ns)::regclass
    ) then
      execute format($sql$alter table %I.annotation_comments add constraint annotation_comments_pin_shape check (
        (pin_kind is null and pin_x is null and pin_y is null and pin_status is null and pin_number is null)
        or (
          pin_kind in ('comment', 'issue', 'task')
          and thread_id is null and annotation_id is null and imported_mark is null
          and pin_x is not null and pin_y is not null and pin_x between 0 and 1 and pin_y between 0 and 1
          and (
            (pin_kind = 'comment' and pin_status is null and pin_number is null)
            or (pin_kind = 'issue' and pin_number is not null and pin_number >= 1 and pin_status is not null
                and pin_status in ('draft', 'open', 'pending', 'in-review', 'closed', 'approved', 'rejected'))
            or (pin_kind = 'task' and pin_number is not null and pin_number >= 1 and pin_status is not null
                and pin_status in ('draft', 'open', 'pending', 'in-review', 'on-hold', 'closed'))
          )
        )
      )$sql$, ns);
    end if;
    execute format('create unique index if not exists annotation_comments_pin_number_idx
      on %I.annotation_comments (walkthrough_id, pin_kind, pin_number) where pin_number is not null', ns);

    execute format($fn$
create or replace function %1$I.add_page_pin(
  p_walkthrough_id uuid,
  p_floor_id uuid,
  p_page_index integer,
  p_x double precision,
  p_y double precision,
  p_kind text,
  p_body text,
  p_status text default null,
  p_mentions uuid[] default '{}',
  p_id uuid default null
)
returns %1$I.annotation_comments
language plpgsql security definer set search_path = '' as $body$
declare
  v_uid uuid := auth.uid();
  v_row %1$I.annotation_comments;
  v_body text := btrim(coalesce(p_body, ''));
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  v_number integer;
begin
  if v_uid is null or not coalesce(%2$I.current_user_can_write_walkthrough(p_walkthrough_id), false) then
    raise exception 'Walkthrough not found' using errcode = '42501';
  end if;
  if v_kind not in ('comment', 'issue', 'task') then
    raise exception 'A pin is a comment, an issue or a task' using errcode = '22023';
  end if;
  if p_page_index is null or p_page_index < 0 or p_floor_id is null
     or not exists (select 1 from %1$I.floors f where f.id = p_floor_id and f.walkthrough_id = p_walkthrough_id) then
    raise exception 'A page is needed' using errcode = '22023';
  end if;
  if p_x is null or p_y is null or not (p_x between 0 and 1) or not (p_y between 0 and 1) then
    raise exception 'A spot on the page is needed' using errcode = '22023';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'A comment needs 1 to 4000 characters' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_mentions), 0) > 20 then
    raise exception 'Too many mentions' using errcode = '22023';
  end if;
  if v_kind = 'comment' then
    v_status := null;
  else
    v_status := coalesce(v_status, 'draft');
    -- One number per kind per walk: hold the walk while counting.
    perform pg_advisory_xact_lock(hashtextextended('page-pin:' || p_walkthrough_id::text || ':' || v_kind, 0));
  end if;
  -- A pin sent again after a dropped connection is the same pin.
  if p_id is not null then
    select * into v_row from %1$I.annotation_comments where id = p_id;
    if v_row.id is not null then
      if v_row.walkthrough_id <> p_walkthrough_id or v_row.author_id is distinct from v_uid then
        raise exception 'Comment not found' using errcode = '42501';
      end if;
      return v_row;
    end if;
  end if;
  if v_kind <> 'comment' then
    select coalesce(max(pin_number), 0) + 1 into v_number
      from %1$I.annotation_comments where walkthrough_id = p_walkthrough_id and pin_kind = v_kind;
  end if;
  insert into %1$I.annotation_comments
    (id, walkthrough_id, floor_id, page_index, author_id, body, mentions, pin_x, pin_y, pin_kind, pin_status, pin_number)
  values (coalesce(p_id, gen_random_uuid()), p_walkthrough_id, p_floor_id, p_page_index, v_uid, v_body,
          %2$I.annotation_comment_clean_mentions(p_walkthrough_id, p_mentions),
          p_x, p_y, v_kind, v_status, v_number)
  returning * into v_row;
  return v_row;
end;
$body$;

create or replace function %1$I.update_page_pin(
  p_comment_id uuid,
  p_floor_id uuid default null,
  p_page_index integer default null,
  p_x double precision default null,
  p_y double precision default null,
  p_status text default null
)
returns %1$I.annotation_comments
language plpgsql security definer set search_path = '' as $body$
declare
  v_uid uuid := auth.uid();
  v_row %1$I.annotation_comments;
  v_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
begin
  select * into v_row from %1$I.annotation_comments where id = p_comment_id for update;
  if v_uid is null or v_row.id is null or v_row.pin_kind is null or v_row.deleted_at is not null
     or not coalesce(%2$I.current_user_can_write_walkthrough(v_row.walkthrough_id), false) then
    raise exception 'Pin not found' using errcode = '42501';
  end if;
  if (p_x is null) <> (p_y is null) or not coalesce(p_x between 0 and 1, true) or not coalesce(p_y between 0 and 1, true) then
    raise exception 'A spot needs both x and y' using errcode = '22023';
  end if;
  if (p_floor_id is null) <> (p_page_index is null) or p_page_index < 0 or (p_floor_id is not null and not exists (
       select 1 from %1$I.floors f where f.id = p_floor_id and f.walkthrough_id = v_row.walkthrough_id)) then
    raise exception 'A page is needed' using errcode = '22023';
  end if;
  if v_status is not null and v_row.pin_kind = 'comment' then
    raise exception 'A comment pin has no status' using errcode = '22023';
  end if;
  update %1$I.annotation_comments
     set floor_id = coalesce(p_floor_id, floor_id),
         page_index = coalesce(p_page_index, page_index),
         pin_x = coalesce(p_x, pin_x),
         pin_y = coalesce(p_y, pin_y),
         pin_status = coalesce(v_status, pin_status)
   where id = v_row.id
  returning * into v_row;
  return v_row;
end;
$body$;

revoke all on function %1$I.add_page_pin(uuid, uuid, integer, double precision, double precision, text, text, text, uuid[], uuid) from public, anon;
grant execute on function %1$I.add_page_pin(uuid, uuid, integer, double precision, double precision, text, text, text, uuid[], uuid) to authenticated;
revoke all on function %1$I.update_page_pin(uuid, uuid, integer, double precision, double precision, text) from public, anon;
grant execute on function %1$I.update_page_pin(uuid, uuid, integer, double precision, double precision, text) to authenticated;
$fn$, ns, priv);
  end loop;
end
$pins$;
