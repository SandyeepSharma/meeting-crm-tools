-- T17: client notes PDFs live in a private bucket; the meeting keeps the path so the app can open it by signed URL.
alter table public.meetings add column if not exists client_notes_pdf text;
alter table public.meetings add column if not exists client_notes_pdf_at timestamp with time zone;

insert into storage.buckets (id, name, public) values ('client-notes', 'client-notes', false) on conflict (id) do nothing;
create policy "Client notes read" on storage.objects for select to authenticated using (bucket_id = 'client-notes');
