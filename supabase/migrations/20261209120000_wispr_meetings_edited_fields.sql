-- Fields a person changed by hand on a meeting. Re-processing must not overwrite these (PRD 6.1).
alter table public.meetings add column if not exists edited_fields text[] not null default '{}'::text[];
