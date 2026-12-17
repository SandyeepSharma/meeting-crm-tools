-- T24: calendar attendees from Wispr, the real head count of a call (extra voices are merged into these people).
alter table public.meetings add column if not exists expected_attendees jsonb;
