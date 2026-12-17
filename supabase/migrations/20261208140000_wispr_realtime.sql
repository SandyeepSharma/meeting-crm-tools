-- Live pipeline progress, ledger ticks from the recap page and notifications (PRD 10.1, 19.3).
alter publication supabase_realtime add table public.meetings, public.tasks, public.notifications, public.recaps;
