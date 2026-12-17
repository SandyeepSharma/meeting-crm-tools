--
-- Wispr CRM functions, triggers, row level security and grants.
-- See prd/PRD.md sections 9.5 and 9.6.
--

create or replace function public.current_sales_id() returns bigint
    language sql stable security definer
    set search_path to ''
    as $$
  select id from public.sales where user_id = auth.uid() limit 1;
$$;

create or replace function public.is_team_admin() returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (
    select 1 from public.sales
    where user_id = auth.uid() and (administrator = true or role in ('owner', 'admin'))
  );
$$;

-- A meeting is visible to its owner, to admins and to everyone when nobody owns it yet. Private meetings are never
-- visible here, even to the owner: the Private area reads them through passcode-gated functions (11_wispr_private.sql).
create or replace function public.can_see_meeting(m_id bigint) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (
    select 1 from public.meetings m
    where m.id = m_id
      and not m.is_private
      and (m.owner_sales_id = public.current_sales_id() or m.owner_sales_id is null or public.is_team_admin())
  );
$$;

-- Keep tasks.status and Atomic's tasks.done_date in sync, and mark AI rows as edited when a person changes them.
create or replace function public.handle_task_saved() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.status = 'done' and new.done_date is null then
      new.done_date := now();
    elsif new.done_date is not null and new.status = 'open' then
      new.status := 'done';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'done' and new.done_date is null then
      new.done_date := now();
    elsif new.status <> 'done' and old.status = 'done' then
      new.done_date := null;
    end if;
  elsif new.done_date is distinct from old.done_date then
    if new.done_date is not null and new.status in ('open', 'ready_for_review', 'snoozed') then
      new.status := 'done';
    elsif new.done_date is null and new.status = 'done' then
      new.status := 'open';
    end if;
  end if;

  if auth.uid() is not null and old.created_by = 'ai' and (
    new.text is distinct from old.text
    or new.due_date is distinct from old.due_date
    or new.priority is distinct from old.priority
    or new.direction is distinct from old.direction
    or new.owner_sales_id is distinct from old.owner_sales_id
    or new.owner_contact_id is distinct from old.owner_contact_id
  ) then
    new.edited := true;
  end if;
  return new;
end;
$$;

create or replace function public.handle_meeting_updated() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.set_meeting_owner_default() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if new.owner_sales_id is null then
    new.owner_sales_id := public.current_sales_id();
  end if;
  return new;
end;
$$;

-- Network strength (0 to 1) = 0.45 recency + 0.35 frequency + 0.20 reciprocity. PRD 9.5.
create or replace function public.compute_network_strength() returns void
    language sql security definer
    set search_path to ''
    as $$
  with stats as (
    select
      co.id,
      (select max(m.started_at) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id
        where mp.contact_id = co.id and not m.is_private) as last_met,
      (select count(distinct m.id) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id
        where mp.contact_id = co.id and not m.is_private and m.started_at > now() - interval '90 days') as n90,
      (select count(*) from public.tasks t where (t.contact_id = co.id or t.owner_contact_id = co.id)
        and t.due_date < now() and t.status <> 'dropped') as due_total,
      (select count(*) from public.tasks t where (t.contact_id = co.id or t.owner_contact_id = co.id)
        and t.due_date < now() and t.status = 'done') as due_done
    from public.contacts co
  )
  update public.contacts c set network_strength = round((
      0.45 * case
        when s.last_met is null then 0
        when now() - s.last_met <= interval '7 days' then 1
        else greatest(0, 1 - (extract(epoch from now() - s.last_met) / 86400 - 7) / 83)
      end
      + 0.35 * least(s.n90, 6) / 6.0
      + 0.20 * case when s.due_total = 0 then 0.5 else s.due_done::numeric / s.due_total end
    )::numeric, 3)::real
  from stats s
  where s.id = c.id;
$$;

create or replace trigger handle_task_saved
    before insert or update on public.tasks
    for each row execute function public.handle_task_saved();

create or replace trigger handle_meeting_updated
    before update on public.meetings
    for each row execute function public.handle_meeting_updated();

create or replace trigger set_meeting_owner_default
    before insert on public.meetings
    for each row execute function public.set_meeting_owner_default();

--
-- Row level security
--

alter table public.folders enable row level security;
alter table public.saved_filters enable row level security;
alter table public.meetings enable row level security;
alter table public.meeting_participants enable row level security;
alter table public.meeting_decisions enable row level security;
alter table public.upsell_opportunities enable row level security;
alter table public.price_mentions enable row level security;
alter table public.extracted_events enable row level security;
alter table public.crm_change_proposals enable row level security;
alter table public.relationships enable row level security;
alter table public.scorecard_rubrics enable row level security;
alter table public.scorecards enable row level security;
alter table public.scorecard_moments enable row level security;
alter table public.coaching_comments enable row level security;
alter table public.drafts enable row level security;
alter table public.recaps enable row level security;
alter table public.proposals enable row level security;
alter table public.meeting_chunks enable row level security;
alter table public.mindmaps enable row level security;
alter table public.dossiers enable row level security;
alter table public.briefs enable row level security;
alter table public.asks enable row level security;
alter table public.notifications enable row level security;
alter table public.sync_runs enable row level security;
alter table public.crm_memory enable row level security;
alter table public.calendar_watch enable row level security;
alter table public.email_sends enable row level security;

-- Shared CRM data
create policy "Folders access" on public.folders to authenticated using (true) with check (true);
create policy "Saved filters own" on public.saved_filters to authenticated using (sales_id = public.current_sales_id()) with check (sales_id = public.current_sales_id());
create policy "Rubrics read" on public.scorecard_rubrics for select to authenticated using (true);
create policy "Rubrics write" on public.scorecard_rubrics for all to authenticated using (public.is_team_admin()) with check (public.is_team_admin());
create policy "Relationships access" on public.relationships to authenticated
    using (source_meeting_id is null or public.can_see_meeting(source_meeting_id))
    with check (true);
create policy "Proposals access" on public.proposals to authenticated using (true) with check (true);
create policy "Upsell access" on public.upsell_opportunities to authenticated
    using (meeting_id is null or public.can_see_meeting(meeting_id))
    with check (true);
create policy "Price mentions access" on public.price_mentions to authenticated
    using (meeting_id is null or public.can_see_meeting(meeting_id))
    with check (true);
create policy "Events access" on public.extracted_events to authenticated
    using (meeting_id is null or public.can_see_meeting(meeting_id))
    with check (true);

-- Meetings: owner, admins (non-private) and unowned meetings
create policy "Meetings read" on public.meetings for select to authenticated
    using (not is_private and (owner_sales_id = public.current_sales_id() or owner_sales_id is null or public.is_team_admin()));
create policy "Meetings insert" on public.meetings for insert to authenticated with check (true);
create policy "Meetings update" on public.meetings for update to authenticated
    using (owner_sales_id = public.current_sales_id() or owner_sales_id is null or public.is_team_admin())
    with check (true);
create policy "Meetings delete" on public.meetings for delete to authenticated
    using (owner_sales_id = public.current_sales_id() or owner_sales_id is null or public.is_team_admin());

-- Rows derived from a meeting follow the meeting
create policy "Participants access" on public.meeting_participants to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Decisions access" on public.meeting_decisions to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Proposals of changes access" on public.crm_change_proposals to authenticated using (meeting_id is null or public.can_see_meeting(meeting_id)) with check (true);
create policy "Scorecards access" on public.scorecards to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Moments access" on public.scorecard_moments to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Coaching access" on public.coaching_comments to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Drafts access" on public.drafts to authenticated using (meeting_id is null or public.can_see_meeting(meeting_id)) with check (true);
create policy "Recaps access" on public.recaps to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Chunks access" on public.meeting_chunks to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Mindmaps access" on public.mindmaps to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));
create policy "Dossiers access" on public.dossiers to authenticated using (public.can_see_meeting(meeting_id)) with check (public.can_see_meeting(meeting_id));

-- Personal rows
create policy "Briefs access" on public.briefs to authenticated using (sales_id = public.current_sales_id() or public.is_team_admin()) with check (true);
create policy "Asks access" on public.asks to authenticated using (sales_id = public.current_sales_id()) with check (true);
create policy "Notifications access" on public.notifications to authenticated using (sales_id is null or sales_id = public.current_sales_id()) with check (true);
create policy "CRM memory access" on public.crm_memory to authenticated using (true) with check (true);
create policy "Sync runs read" on public.sync_runs for select to authenticated using (true);
create policy "Calendar watch read" on public.calendar_watch for select to authenticated using (true);
create policy "Email sends read" on public.email_sends for select to authenticated using (public.can_see_meeting(meeting_id));

--
-- Grants
--

grant all on function public.current_sales_id() to authenticated, service_role;
grant all on function public.is_team_admin() to authenticated, service_role;
grant all on function public.can_see_meeting(bigint) to authenticated, service_role;
grant all on function public.compute_network_strength() to authenticated, service_role;
grant all on function public.handle_task_saved() to authenticated, service_role;
grant all on function public.handle_meeting_updated() to authenticated, service_role;
grant all on function public.set_meeting_owner_default() to authenticated, service_role;

grant all on table public.folders to authenticated, service_role;
grant all on table public.saved_filters to authenticated, service_role;
grant all on table public.meetings to authenticated, service_role;
grant all on table public.meeting_participants to authenticated, service_role;
grant all on table public.meeting_decisions to authenticated, service_role;
grant all on table public.upsell_opportunities to authenticated, service_role;
grant all on table public.price_mentions to authenticated, service_role;
grant all on table public.extracted_events to authenticated, service_role;
grant all on table public.crm_change_proposals to authenticated, service_role;
grant all on table public.relationships to authenticated, service_role;
grant all on table public.scorecard_rubrics to authenticated, service_role;
grant all on table public.scorecards to authenticated, service_role;
grant all on table public.scorecard_moments to authenticated, service_role;
grant all on table public.coaching_comments to authenticated, service_role;
grant all on table public.drafts to authenticated, service_role;
grant all on table public.recaps to authenticated, service_role;
grant all on table public.proposals to authenticated, service_role;
grant all on table public.meeting_chunks to authenticated, service_role;
grant all on table public.mindmaps to authenticated, service_role;
grant all on table public.dossiers to authenticated, service_role;
grant all on table public.briefs to authenticated, service_role;
grant all on table public.asks to authenticated, service_role;
grant all on table public.notifications to authenticated, service_role;
grant all on table public.sync_runs to authenticated, service_role;
grant all on table public.crm_memory to authenticated, service_role;
grant all on table public.calendar_watch to authenticated, service_role;
grant all on table public.email_sends to authenticated, service_role;
grant all on table public.promise_ledger to authenticated, service_role;
grant all on table public.meetings_summary to authenticated, service_role;
grant all on table public.team_stats to authenticated, service_role;

-- T21: owner of a "they owe" promise is a contact, never a team member; soft promises start at P3.
create or replace function public.they_owe_contact(p_meeting_id bigint, p_text text) returns bigint
    language sql stable
    set search_path to ''
    as $$
  select case when count(*) = 1 then min(contact_id) end
  from (
    select distinct mp.contact_id
    from public.meeting_participants mp
    where mp.meeting_id = p_meeting_id
      and mp.contact_id is not null
      and coalesce(mp.role, '') <> 'self'
      and lower(split_part(btrim(mp.display_name), ' ', 1)) = lower(split_part(btrim(p_text), ' ', 1))
  ) x
$$;

create or replace function public.normalize_they_owe() returns trigger
    language plpgsql
    set search_path to ''
    as $$
declare
  named bigint;
begin
  if new.direction = 'they_owe' then
    new.owner_sales_id := null;
    if tg_op = 'INSERT' and new.created_by = 'ai' and new.meeting_id is not null then
      named := public.they_owe_contact(new.meeting_id, new.text);
      if named is not null then
        new.contact_id := named;
        new.owner_contact_id := named;
      end if;
    end if;
    if new.owner_contact_id is null then
      new.owner_contact_id := new.contact_id;
    end if;
    if tg_op = 'INSERT' and new.created_by = 'ai' and new.priority = 2
       and new.text ~* '(connect|get back|come back|circle back|reach out|touch base|catch up)' then
      new.priority := 3;
    end if;
  end if;
  return new;
end;
$$;

create or replace trigger normalize_they_owe_trigger
    before insert or update on public.tasks
    for each row execute function public.normalize_they_owe();
