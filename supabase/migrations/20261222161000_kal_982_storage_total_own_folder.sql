-- KAL-982 (2026-12-22): the storage total read the name of every file in the
-- documents bucket to find the caller's own, each time Survey's Home opened.
-- It now goes straight to the caller's folder by the (bucket_id, name) index,
-- as Walkthru's total does since 20261222080000: 57 pages in place of 257 on
-- the test copy, and no longer more as other people add files.
--
-- The answer, the caller-is-always-yourself rule (KAL-390) and who may call it
-- stay the same. No rows change. The file can run twice.
create or replace function public.get_actual_storage_usage(p_user_id uuid)
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
           select sum((o.metadata->>'size')::bigint)
             from storage.objects o
            where o.bucket_id = 'documents'
              -- Every name that starts with "<uid>/": "0" is the character after "/".
              and o.name collate "C" >= coalesce(auth.uid(), p_user_id)::text || '/'
              and o.name collate "C" < coalesce(auth.uid(), p_user_id)::text || '0'
         ), 0)
       + coalesce((
           select sum((o.metadata->>'size')::bigint)
             from storage.objects o
            where o.bucket_id = 'survey-media'
              and o.owner_id = coalesce(auth.uid(), p_user_id)::text
         ), 0);
$function$;
