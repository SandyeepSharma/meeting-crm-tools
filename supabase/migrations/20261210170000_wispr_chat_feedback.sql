-- T23: feedback for the AI per meeting, the per-meeting chat history, and a note on accept/reject decisions.
alter table public.meetings add column if not exists ai_feedback text;
alter table public.meetings add column if not exists chat_history jsonb not null default '[]'::jsonb;
alter table public.crm_change_proposals add column if not exists decision_note text;
