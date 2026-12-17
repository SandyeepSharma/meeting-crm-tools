--
-- Views
-- This file declares all views in the public schema.
--

create or replace view public.activity_log with (security_invoker = on) as
select
    ('company.' || c.id || '.created') as id,
    'company.created' as type,
    c.created_at as date,
    c.id as company_id,
    c.sales_id,
    (to_jsonb(c.*) - 'fts')::json as company,
    null::json as contact,
    null::json as deal,
    null::json as contact_note,
    null::json as deal_note
from public.companies c
union all
select
    ('contact.' || co.id || '.created') as id,
    'contact.created' as type,
    co.first_seen as date,
    co.company_id,
    co.sales_id,
    null::json as company,
    (to_jsonb(co.*) - 'fts')::json as contact,
    null::json as deal,
    null::json as contact_note,
    null::json as deal_note
from public.contacts co
union all
select
    ('contactNote.' || cn.id || '.created') as id,
    'contactNote.created' as type,
    cn.date,
    co.company_id,
    cn.sales_id,
    null::json as company,
    null::json as contact,
    null::json as deal,
    (to_jsonb(cn.*) - 'fts')::json as contact_note,
    null::json as deal_note
from public.contact_notes cn
    left join public.contacts co on co.id = cn.contact_id
union all
select
    ('deal.' || d.id || '.created') as id,
    'deal.created' as type,
    d.created_at as date,
    d.company_id,
    d.sales_id,
    null::json as company,
    null::json as contact,
    (to_jsonb(d.*) - 'fts')::json as deal,
    null::json as contact_note,
    null::json as deal_note
from public.deals d
union all
select
    ('dealNote.' || dn.id || '.created') as id,
    'dealNote.created' as type,
    dn.date,
    d.company_id,
    dn.sales_id,
    null::json as company,
    null::json as contact,
    null::json as deal,
    null::json as contact_note,
    (to_jsonb(dn.*) - 'fts')::json as deal_note
from public.deal_notes dn
    left join public.deals d on d.id = dn.deal_id;

create or replace view public.companies_summary with (security_invoker = on) as
select
    c.id,
    c.created_at,
    c.name,
    c.sector,
    c.size,
    c.linkedin_url,
    c.website,
    c.phone_number,
    c.address,
    c.zipcode,
    c.city,
    c.state_abbr,
    c.sales_id,
    c.context_links,
    c.country,
    c.description,
    c.revenue,
    c.tax_identifier,
    c.logo,
    (select count(*) from public.deals d where d.company_id = c.id) as nb_deals,
    (select count(*) from public.contacts co where co.company_id = c.id) as nb_contacts,
    c.priority,
    c.source,
    c.funding_stage,
    c.stage_entered_at,
    c.custom,
    (select count(*) from public.meetings m where m.company_id = c.id and not m.is_private and m.archived_at is null) as nb_meetings,
    (select max(m.started_at) from public.meetings m where m.company_id = c.id and not m.is_private and m.archived_at is null) as last_meeting_at,
    (select count(distinct mp.contact_id) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where m.company_id = c.id and mp.contact_id is not null) as people_talked_to,
    (select count(*) from public.tasks t where t.company_id = c.id and t.status = 'open' and t.due_date < date_trunc('day', now())) as late_count,
    (select array_agg(distinct m.owner_sales_id) from public.meetings m where m.company_id = c.id and m.owner_sales_id is not null) as met_by_sales_ids,
    extract(day from now() - coalesce(c.stage_entered_at, c.created_at))::integer as days_in_pipeline
from public.companies c;

-- T29: every call a person appears in (as participant or mentioned), private ones never (RLS). kind = met | mentioned.
create or replace function public.contact_calls(p_contact bigint, p_mentioned bigint[])
returns table (meeting_id bigint, title text, started_at timestamp with time zone, folder_ids bigint[], archived boolean, kind text)
language sql stable security invoker set search_path to ''
as $$
  select m.id, m.title, m.started_at, m.folder_ids, m.archived_at is not null,
    case when bool_or(mp.id is not null and coalesce(mp.role, '') <> 'mentioned') then 'met' else 'mentioned' end
  from public.meetings m
    left join public.meeting_participants mp on mp.meeting_id = m.id and mp.contact_id = p_contact
  where not m.is_private and (mp.id is not null or m.id = any (coalesce(p_mentioned, '{}'::bigint[])))
  group by m.id
$$;

-- T29: a person is archived when marked so by hand, or when every call they appear in is archived and they have no open deal.
create or replace function public.contact_is_archived(p_id bigint) returns boolean
language sql stable security invoker set search_path to ''
as $$
  select c.archived_at is not null or (
    exists (select 1 from public.contact_calls(c.id, c.mentioned_in))
    and not exists (select 1 from public.contact_calls(c.id, c.mentioned_in) k where not k.archived)
    and not exists (
      select 1 from public.deals d
      where c.id = any (d.contact_ids) and d.archived_at is null and d.stage not in ('won', 'lost', 'discarded', 'done')
    )
  )
  from public.contacts c where c.id = p_id
$$;
grant execute on function public.contact_calls(bigint, bigint[]) to authenticated, service_role;
grant execute on function public.contact_is_archived(bigint) to authenticated, service_role;

create or replace view public.contacts_summary with (security_invoker = on) as
select
    co.id,
    co.first_name,
    co.last_name,
    co.gender,
    co.title,
    co.background,
    co.avatar,
    co.first_seen,
    co.last_seen,
    co.has_newsletter,
    co.status,
    co.tags,
    co.company_id,
    co.sales_id,
    co.linkedin_url,
    co.email_jsonb,
    co.phone_jsonb,
    (jsonb_path_query_array(co.email_jsonb, '$[*]."email"'))::text as email_fts,
    (jsonb_path_query_array(co.phone_jsonb, '$[*]."number"'))::text as phone_fts,
    c.name as company_name,
    (select count(*) from public.tasks t where t.contact_id = co.id and t.done_date is null) as nb_tasks,
    co.importance,
    co.relationship_type,
    co.relation_note,
    co.first_contact_date,
    co.last_follow_up,
    co.next_follow_up,
    co.network_strength,
    co.introduced_by_contact_id,
    co.language,
    co.city,
    co.custom,
    co.ai_summary,
    co.ai_summary_updated_at,
    (select count(distinct mp.meeting_id) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where mp.contact_id = co.id and not m.is_private and m.archived_at is null) as nb_meetings,
    (select max(m.started_at) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where mp.contact_id = co.id and not m.is_private and m.archived_at is null) as last_meeting_at,
    (select count(*) from public.tasks t where (t.contact_id = co.id) and t.direction in ('i_owe', 'team') and t.status = 'open') as open_i_owe,
    (select count(*) from public.tasks t where (t.contact_id = co.id or t.owner_contact_id = co.id) and t.direction = 'they_owe' and t.status = 'open') as open_they_owe,
    (select count(*) from public.tasks t where (t.contact_id = co.id or t.owner_contact_id = co.id) and t.status = 'open' and t.due_date < date_trunc('day', now())) as late_count,
    (select array_agg(distinct m.owner_sales_id) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where mp.contact_id = co.id and m.owner_sales_id is not null) as met_by_sales_ids,
    co.source,
    co.mentioned_in,
    co.next_follow_up_note,
    co.next_follow_up_meeting_id,
    co.archived_at,
    public.contact_is_archived(co.id) as is_archived,
    (select coalesce(jsonb_agg(jsonb_build_object('id', k.meeting_id, 'title', k.title, 'started_at', k.started_at, 'kind', k.kind, 'archived', k.archived) order by k.started_at desc nulls last), '[]'::jsonb) from public.contact_calls(co.id, co.mentioned_in) k) as met_in,
    (select array_agg(k.meeting_id) from public.contact_calls(co.id, co.mentioned_in) k) as met_meeting_ids,
    (select array_agg(distinct f) from public.contact_calls(co.id, co.mentioned_in) k, unnest(k.folder_ids) f) as met_folder_ids
from public.contacts co
    left join public.companies c on co.company_id = c.id;

create or replace view public.init_state with (security_invoker = off) as
select count(sub.id) as is_initialized
from (
    select sales.id from public.sales limit 1
) sub;

create or replace view public.promise_ledger with (security_invoker = on) as
select
    t.*,
    m.title as meeting_title,
    m.started_at as meeting_started_at,
    trim(coalesce(co.first_name, '') || ' ' || coalesce(co.last_name, '')) as contact_name,
    trim(coalesce(oc.first_name, '') || ' ' || coalesce(oc.last_name, '')) as owner_contact_name,
    cp.name as company_name,
    case
        when t.status = 'open' and t.due_date is not null and t.due_date < date_trunc('day', now())
        then (date_trunc('day', now())::date - t.due_date::date)
        else 0
    end as days_late
from public.tasks t
    left join public.meetings m on m.id = t.meeting_id
    left join public.contacts co on co.id = t.contact_id
    left join public.contacts oc on oc.id = t.owner_contact_id
    left join public.companies cp on cp.id = t.company_id;

create or replace view public.meetings_summary with (security_invoker = on) as
select
    m.id,
    m.source,
    m.external_id,
    m.title,
    m.started_at,
    m.ended_at,
    m.duration_min,
    m.owner_sales_id,
    m.company_id,
    m.deal_id,
    m.meeting_type,
    m.language,
    m.share_link,
    m.calendar_event_id,
    m.summary_en,
    m.is_private,
    m.status,
    m.pipeline_step,
    m.pipeline_steps,
    m.processing_error,
    m.folder_ids,
    m.created_at,
    m.updated_at,
    c.name as company_name,
    s.overall as score,
    s.price_discussed,
    s.next_step_locked,
    (select count(*) from public.tasks t where t.meeting_id = m.id) as nb_promises,
    (select count(*) from public.tasks t where t.meeting_id = m.id and t.status = 'open' and t.due_date < date_trunc('day', now())) as nb_late,
    (select count(*) from public.upsell_opportunities u where u.meeting_id = m.id) as nb_upsell,
    (select coalesce(jsonb_agg(jsonb_build_object('id', mp.id, 'contact_id', mp.contact_id, 'sales_id', mp.sales_id, 'name', mp.display_name, 'role', mp.role, 'talk_pct', mp.talk_pct)), '[]'::jsonb) from public.meeting_participants mp where mp.meeting_id = m.id and mp.role <> 'mentioned') as participants,
    (select array_agg(mp.contact_id) from public.meeting_participants mp where mp.meeting_id = m.id and mp.contact_id is not null) as contact_ids,
    m.archived_at,
    (m.archived_at is not null) as is_archived
from public.meetings m
    left join public.companies c on c.id = m.company_id
    left join public.scorecards s on s.meeting_id = m.id;

create or replace function public.private_meeting_counts()
returns table (sales_id bigint, n bigint)
language sql stable security definer
set search_path = public
as $$
    select m.owner_sales_id, count(*)::bigint from public.meetings m where m.is_private group by m.owner_sales_id;
$$;

grant execute on function public.private_meeting_counts() to authenticated, service_role;

create or replace view public.team_stats with (security_invoker = on) as
select
    sa.id,
    sa.first_name,
    sa.last_name,
    sa.avatar,
    sa.role,
    sa.administrator,
    (select count(*) from public.meetings m where m.owner_sales_id = sa.id and not m.is_private and m.started_at > now() - interval '7 days') as calls_this_week,
    (select coalesce(sum(m.duration_min), 0) from public.meetings m where m.owner_sales_id = sa.id and not m.is_private and m.started_at > now() - interval '7 days') as minutes_this_week,
    coalesce((select pc.n from public.private_meeting_counts() pc where pc.sales_id = sa.id), 0) as private_meetings,
    (select count(*) from public.tasks t where coalesce(t.owner_sales_id, t.sales_id) = sa.id and t.direction in ('i_owe', 'team')) as promises_total,
    (select count(*) from public.tasks t where coalesce(t.owner_sales_id, t.sales_id) = sa.id and t.direction in ('i_owe', 'team') and t.status = 'done') as promises_done,
    (select count(*) from public.tasks t where coalesce(t.owner_sales_id, t.sales_id) = sa.id and t.direction in ('i_owe', 'team') and t.status = 'open' and t.due_date < date_trunc('day', now())) as promises_late,
    (select round(avg(s.overall)) from public.scorecards s join public.meetings m on m.id = s.meeting_id where m.owner_sales_id = sa.id) as avg_score,
    (select round(avg((x ->> 'pct')::numeric)) from public.scorecards s join public.meetings m on m.id = s.meeting_id, jsonb_array_elements(coalesce(s.talk, '[]'::jsonb)) x where m.owner_sales_id = sa.id and (x ->> 'is_self')::boolean) as avg_talk_pct
from public.sales sa
where not sa.disabled;
