-- Fills the LOCAL test stack with made-up rows, about three times the size of
-- the live tables, so slow plans show. Run by evals/db/run.mjs. Never live.
-- :heavy and :light are the ids of the two sign-ins the evals use.
set session_replication_role = replica;
set client_min_messages = warning;

create or replace function pg_temp.id(kind int, n bigint) returns uuid language sql immutable as
$$ select (lpad(to_hex(kind), 8, 'e') || '-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid $$;

create temp table people as
  select n, case n when 1 then :'heavy'::uuid when 2 then :'light'::uuid else pg_temp.id(1, n) end as uid
  from generate_series(1, 300) n;
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  select uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'db-eval-' || n || '@example.com', now(), now()
  from people where n > 2 on conflict do nothing;
insert into public.users (id, email, token_identifier) select uid, 'db-eval-' || n || '@example.com', uid::text from people on conflict do nothing;
insert into public.user_subscriptions (user_id, tier, status) select uid, 'pro', 'active' from people on conflict do nothing;
insert into walkthru.profiles (id, email) select uid, 'db-eval-' || n || '@example.com' from people on conflict do nothing;

-- Survey: the heavy account has 150 projects and 250 documents.
insert into public.projects (id, user_id, name)
  select pg_temp.id(2, p.n * 1000 + k), p.uid, 'Project ' || k
  from people p, lateral generate_series(1, case p.n when 1 then 150 else 3 end) k on conflict do nothing;
insert into public.documents (id, user_id, project_id, name, file_path, file_size, page_count, agent_page_sizes)
  select pg_temp.id(3, p.n * 1000 + k), p.uid,
    pg_temp.id(2, p.n * 1000 + 1 + k % case p.n when 1 then 150 else 3 end),
    'Drawing ' || k || '.pdf', p.uid || '/' || pg_temp.id(3, p.n * 1000 + k) || '.pdf', 900000, 12, null
  from people p, lateral generate_series(1, case p.n when 1 then 250 else 8 end) k on conflict do nothing;
insert into public.document_annotations (document_id, user_id, annotation_id, annotation_type, page_number, bounds, annotation_data)
  select d.id, d.user_id, 'mark-' || k, 'ink', 1 + k % 12, '{"x":1,"y":2,"width":30,"height":20}',
    jsonb_build_object('type', 'path', 'id', k, 'path', repeat('M 10 20 L 30 40 ', 30))
  from public.documents d, generate_series(1, 25) k where d.id::text like '%e3-0000-4000%' on conflict do nothing;

-- Walkthru: the heavy account has 60 walks, everyone else 2.
insert into walkthru.walkthroughs (id, owner_id, client_id, name)
  select pg_temp.id(16, p.n * 1000 + k), p.uid, 'w' || p.n || '-' || k, 'Walk ' || k
  from people p, lateral generate_series(1, case p.n when 1 then 60 else 2 end) k on conflict do nothing;
create temp table walks as select id, owner_id, row_number() over (order by id) as w from walkthru.walkthroughs where id::text like '%10-0000-4000%';
insert into walkthru.floors (id, owner_id, walkthrough_id, client_id, name, active_asset_id)
  select pg_temp.id(17, w * 100 + f), owner_id, id, 'f' || f, 'Floor ' || f, pg_temp.id(18, w * 100 + f)
  from walks, generate_series(1, 4) f on conflict do nothing;
insert into walkthru.floor_assets (id, owner_id, walkthrough_id, floor_id, client_id, kind, format, storage_path, original_filename, width, height, source_asset_id)
  select pg_temp.id(18, w * 100 + f), owner_id, id, pg_temp.id(17, w * 100 + f), 'a' || f, 'source', 'pdf',
    owner_id || '/' || id || '/' || pg_temp.id(18, w * 100 + f) || '.pdf', 'plan.pdf', 612, 792, null::uuid
  from walks, generate_series(1, 4) f
  union all
  select pg_temp.id(19, w * 100 + f), owner_id, id, pg_temp.id(17, w * 100 + f), 'p' || f, 'raster', 'jpeg',
    owner_id || '/' || id || '/' || pg_temp.id(18, w * 100 + f) || '/first-page.jpg', 'first-page.jpg', 1224, 1584, pg_temp.id(18, w * 100 + f)
  from walks, generate_series(1, 4) f on conflict do nothing;
insert into walkthru.node_types (id, owner_id, walkthrough_id, client_id, name, color, icon_storage_path)
  select pg_temp.id(20, p.n * 100 + k), p.uid, null, 't' || k, 'Category ' || k, '#e07a5e',
    case when k <= 6 then p.uid || '/icons/' || k || '.png' end
  from people p, generate_series(1, 24) k on conflict do nothing;
insert into walkthru.nodes (id, owner_id, walkthrough_id, floor_id, node_type_id, client_id, title, x_pct, y_pct, page_index)
  select pg_temp.id(21, w * 100 + k), walks.owner_id, id, pg_temp.id(17, w * 100 + 1 + k % 4), t.type_id, 'n' || k, 'C-' || k, 0.4, 0.4, 0
  from walks, generate_series(1, 30) k, lateral (select nt.id as type_id from walkthru.node_types nt where nt.owner_id = walks.owner_id order by nt.id offset k % 24 limit 1) t on conflict do nothing;
insert into walkthru.media_assets (id, owner_id, walkthrough_id, floor_id, node_id, client_id, kind, storage_path, captured_at_ms)
  select pg_temp.id(22, w * 100 + k), owner_id, id, pg_temp.id(17, w * 100 + 1 + k % 4), pg_temp.id(21, w * 100 + k), 'm' || k, 'photo',
    owner_id || '/' || id || '/media/' || k || '.jpg', 0
  from walks, generate_series(1, 20) k on conflict do nothing;

-- One storage row per file above, as Storage writes them.
insert into storage.objects (bucket_id, name, owner, owner_id, metadata, version)
  select bucket, name, owner, owner::text, jsonb_build_object('size', 200000, 'eTag', '"' || md5(name) || '"', 'mimetype', 'image/jpeg'), md5(name)
  from (
    select 'walkthrough-assets' as bucket, storage_path as name, owner_id as owner from walkthru.floor_assets
    union all select 'walkthrough-assets', storage_path, owner_id from walkthru.media_assets
    union all select 'walkthrough-assets', icon_storage_path, owner_id from walkthru.node_types where icon_storage_path is not null
    union all select 'documents', file_path, user_id from public.documents where id::text like '%e3-0000-4000%'
  ) files on conflict do nothing;
insert into walkthru.r2_object_copies (path, size, src_etag, copied_at)
  select name, 200000, md5(name), now() from storage.objects where bucket_id = 'walkthrough-assets' on conflict do nothing;

set session_replication_role = origin;
analyze;
