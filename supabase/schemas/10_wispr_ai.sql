--
-- Wispr CRM AI helpers (W3). See prd/PRD.md sections 10.3 and 10.5.
--

-- Ask your meetings: top chunks by cosine similarity, never from private meetings.
-- security invoker, so the caller's row level security on meetings and meeting_chunks still applies.
create or replace function public.match_meeting_chunks(
    query_embedding extensions.vector(384),
    match_count integer default 24,
    filter_contact_id bigint default null,
    filter_company_id bigint default null,
    filter_folder_id bigint default null,
    filter_since timestamp with time zone default null,
    filter_until timestamp with time zone default null
) returns table (
    id bigint,
    meeting_id bigint,
    chunk_index integer,
    start_sec integer,
    end_sec integer,
    speaker text,
    text text,
    text_en text,
    similarity double precision,
    meeting_title text,
    started_at timestamp with time zone
)
    language sql stable security invoker
    set search_path to ''
    as $$
  select c.id, c.meeting_id, c.chunk_index, c.start_sec, c.end_sec, c.speaker, c.text, c.text_en,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity,
         m.title, m.started_at
  from public.meeting_chunks c
  join public.meetings m on m.id = c.meeting_id
  where c.embedding is not null
    and not m.is_private
    and m.status <> 'private'
    and (filter_company_id is null or m.company_id = filter_company_id)
    and (filter_contact_id is null or exists (
          select 1 from public.meeting_participants mp
          where mp.meeting_id = m.id and mp.contact_id = filter_contact_id))
    and (filter_folder_id is null or filter_folder_id = any(m.folder_ids))
    and (filter_since is null or m.started_at >= filter_since)
    and (filter_until is null or m.started_at < filter_until)
  order by c.embedding operator(extensions.<=>) query_embedding
  limit greatest(1, least(match_count, 100));
$$;

grant all on function public.match_meeting_chunks(extensions.vector, integer, bigint, bigint, bigint, timestamp with time zone, timestamp with time zone) to authenticated, service_role;
