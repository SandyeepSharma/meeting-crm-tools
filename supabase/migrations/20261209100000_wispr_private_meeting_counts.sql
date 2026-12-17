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
