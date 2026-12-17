-- The schema diff drops the security_invoker option when it recreates views. Without it a view
-- runs as its owner and skips row level security, which would leak private meetings.
alter view public.activity_log set (security_invoker = on);
alter view public.companies_summary set (security_invoker = on);
alter view public.contacts_summary set (security_invoker = on);
alter view public.meetings_summary set (security_invoker = on);
alter view public.promise_ledger set (security_invoker = on);
alter view public.team_stats set (security_invoker = on);
