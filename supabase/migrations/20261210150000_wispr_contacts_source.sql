-- T20: people the CRM learned about from calls. 'met' = was on a call (or invited), 'mentioned' = only talked about.
alter table public.contacts add column if not exists source text not null default 'met';
alter table public.contacts add column if not exists mentioned_in bigint[] not null default '{}'::bigint[];
alter table public.contacts drop constraint if exists contacts_source_check;
alter table public.contacts add constraint contacts_source_check check (source in ('met', 'mentioned'));

-- appended at the end: create or replace view cannot reorder columns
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
    (select count(distinct mp.meeting_id) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where mp.contact_id = co.id and not m.is_private) as nb_meetings,
    (select max(m.started_at) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where mp.contact_id = co.id and not m.is_private) as last_meeting_at,
    (select count(*) from public.tasks t where (t.contact_id = co.id) and t.direction in ('i_owe', 'team') and t.status = 'open') as open_i_owe,
    (select count(*) from public.tasks t where (t.contact_id = co.id or t.owner_contact_id = co.id) and t.direction = 'they_owe' and t.status = 'open') as open_they_owe,
    (select count(*) from public.tasks t where (t.contact_id = co.id or t.owner_contact_id = co.id) and t.status = 'open' and t.due_date < date_trunc('day', now())) as late_count,
    (select array_agg(distinct m.owner_sales_id) from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id where mp.contact_id = co.id and m.owner_sales_id is not null) as met_by_sales_ids,
    co.source,
    co.mentioned_in
from public.contacts co
    left join public.companies c on co.company_id = c.id;
