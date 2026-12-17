-- Client-facing end-to-end summary of a call (Share with client). Cached so it is generated once, editable by hand.
alter table public.meetings add column if not exists client_summary jsonb;
