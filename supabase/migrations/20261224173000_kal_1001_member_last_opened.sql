-- KAL-1001: Document access in Walkthru and Plot shows when each person last
-- opened the file, as Survey's does (get_document_member_activity).
--
-- walkthrough_opens and plot.job_opens are private to each person, so these two
-- calls hand over only the time, and only for people who have the file now:
--   walkthrough_member_activity: to someone who manages the walkthrough, for its
--     owner (share_id null) and each person whose invite is still live;
--   plot_job_member_activity: to anyone in the job's Project, for its owner and
--     its active members.
-- A guest session gets nothing. Adds functions only; the file can run twice.
do $kal_1001$
declare
  target record;
begin
  for target in
    select * from (values
      ('walkthru', 'walkthru_private'),
      ('public', 'private')
    ) as places(app, guard)
  loop
    if to_regclass(format('%I.walkthrough_opens', target.app)) is null
       or to_regclass(format('%I.walkthrough_shares', target.app)) is null
       or to_regprocedure(format('%I.current_user_can_manage_walkthrough(uuid)', target.guard)) is null then
      continue;
    end if;

    execute format($sql$
      create or replace function %1$I.walkthrough_member_activity(p_walkthrough_id uuid)
      returns table (share_id uuid, last_opened_at timestamptz)
      language plpgsql stable security definer set search_path = '' as $function$
      begin
        if auth.uid() is null
           or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true'
           or %2$I.current_user_can_manage_walkthrough(p_walkthrough_id) is not true then
          return;
        end if;
        return query
          select null::uuid, o.opened_at
            from %1$I.walkthroughs w
            join %1$I.walkthrough_opens o on o.walkthrough_id = w.id and o.user_id = w.owner_id
           where w.id = p_walkthrough_id
          union all
          select s.id, o.opened_at
            from %1$I.walkthrough_shares s
            join %1$I.walkthrough_opens o on o.walkthrough_id = s.walkthrough_id and o.user_id = s.invitee_user_id
           where s.walkthrough_id = p_walkthrough_id
             and s.revoked_at is null
             and s.accepted_at is not null;
      end;
      $function$
    $sql$, target.app, target.guard);
    execute format('revoke all on function %I.walkthrough_member_activity(uuid) from public, anon', target.app);
    execute format('grant execute on function %I.walkthrough_member_activity(uuid) to authenticated', target.app);
  end loop;

  if to_regclass('plot.job_opens') is not null and to_regclass('plot.jobs') is not null then
    execute $sql$
      create or replace function public.plot_job_member_activity(p_job_id uuid)
      returns table (user_id uuid, last_opened_at timestamptz)
      language plpgsql stable security definer set search_path = '' as $function$
      declare
        v_project uuid;
      begin
        select j.project_id into v_project from plot.jobs j where j.id = p_job_id;
        if v_project is null
           or auth.uid() is null
           or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true'
           or public.user_can_access_project(v_project, 'viewer') is not true then
          return;
        end if;
        return query
          select o.user_id, o.opened_at
            from plot.job_opens o
           where o.job_id = p_job_id
             and (
               o.user_id = (select p.user_id from public.projects p where p.id = v_project)
               or exists (
                 select 1 from public.project_collaborators c
                  where c.project_id = v_project and c.user_id = o.user_id and c.status = 'active'
               )
             );
      end;
      $function$
    $sql$;
    revoke all on function public.plot_job_member_activity(uuid) from public, anon;
    grant execute on function public.plot_job_member_activity(uuid) to authenticated;
  end if;
end
$kal_1001$;
