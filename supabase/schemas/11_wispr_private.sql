-- T22: private sessions vault (see migration 20261210180000_wispr_private_vault.sql).

-- T22: private sessions vault. Passcode (bcrypt hash) and unlock tokens live in tables nobody can read directly.
-- Private meetings are invisible to every normal query (even the owner's); the Private area reads them only
-- through the functions below, which need an unlock token that expires after 15 idle minutes.

create table if not exists public.private_vault (
    sales_id bigint primary key references public.sales(id) on delete cascade,
    passcode_hash text not null,
    failed_attempts integer not null default 0,
    locked_until timestamp with time zone,
    updated_at timestamp with time zone not null default now()
);
alter table public.private_vault enable row level security;

create table if not exists public.private_unlocks (
    token uuid primary key default gen_random_uuid(),
    sales_id bigint not null references public.sales(id) on delete cascade,
    expires_at timestamp with time zone not null,
    created_at timestamp with time zone not null default now()
);
alter table public.private_unlocks enable row level security;

-- Analysis of a private session (themes, insights, what to work on). Written by the local agent helper only.
create table if not exists public.private_analyses (
    meeting_id bigint primary key references public.meetings(id) on delete cascade,
    status text not null default 'ready' check (status in ('pending', 'ready', 'failed')),
    content jsonb,
    model text,
    error text,
    analysed_at timestamp with time zone not null default now()
);
alter table public.private_analyses enable row level security;

create or replace function public.private_status() returns jsonb
    language sql stable security definer set search_path to ''
    as $$
  select jsonb_build_object('has_passcode', exists (select 1 from public.private_vault v where v.sales_id = public.current_sales_id()));
$$;

-- Check a passcode with a lockout: 5 wrong tries lock the vault for 5 minutes. Returns false on a wrong passcode so the
-- failed attempt is kept (an exception would roll the counter back).
create or replace function public.private_try(p_sales bigint, p_passcode text) returns boolean
    language plpgsql security definer set search_path to ''
    as $$
declare
  v public.private_vault;
  ok boolean;
begin
  select * into v from public.private_vault where sales_id = p_sales for update;
  if not found then raise exception 'No passcode set'; end if;
  if v.locked_until is not null and v.locked_until > now() then
    raise exception 'Too many wrong tries. Try again in a few minutes.';
  end if;
  ok := v.passcode_hash = extensions.crypt(coalesce(p_passcode, ''), v.passcode_hash);
  if ok then
    update public.private_vault set failed_attempts = 0, locked_until = null where sales_id = p_sales;
  else
    update public.private_vault
      set failed_attempts = failed_attempts + 1,
          locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' else null end
      where sales_id = p_sales;
  end if;
  return ok;
end;
$$;

create or replace function public.private_set_passcode(p_new text, p_old text default null) returns boolean
    language plpgsql security definer set search_path to ''
    as $$
declare
  me bigint := public.current_sales_id();
begin
  if me is null then raise exception 'Not signed in'; end if;
  if length(coalesce(p_new, '')) < 4 then raise exception 'Use at least 4 characters'; end if;
  if exists (select 1 from public.private_vault where sales_id = me) then
    -- a wrong old passcode returns false (not an exception) so the failed attempt stays counted
    if not public.private_try(me, p_old) then return false; end if;
    update public.private_vault set passcode_hash = extensions.crypt(p_new, extensions.gen_salt('bf')), updated_at = now() where sales_id = me;
    delete from public.private_unlocks where sales_id = me;
  else
    insert into public.private_vault (sales_id, passcode_hash) values (me, extensions.crypt(p_new, extensions.gen_salt('bf')));
  end if;
  return true;
end;
$$;

create or replace function public.private_unlock(p_passcode text) returns jsonb
    language plpgsql security definer set search_path to ''
    as $$
declare
  me bigint := public.current_sales_id();
  t public.private_unlocks;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if not public.private_try(me, p_passcode) then return jsonb_build_object('ok', false, 'error', 'Wrong passcode'); end if;
  delete from public.private_unlocks where expires_at < now();
  insert into public.private_unlocks (sales_id, expires_at) values (me, now() + interval '15 minutes') returning * into t;
  return jsonb_build_object('ok', true, 'token', t.token, 'expires_at', t.expires_at);
end;
$$;

create or replace function public.private_lock(p_token uuid) returns void
    language sql security definer set search_path to ''
    as $$
  delete from public.private_unlocks where token = p_token and sales_id = public.current_sales_id();
$$;

-- Validates a token for the signed-in user and slides its idle timeout.
create or replace function public.private_session(p_token uuid) returns bigint
    language plpgsql security definer set search_path to ''
    as $$
declare
  me bigint := public.current_sales_id();
begin
  update public.private_unlocks set expires_at = now() + interval '15 minutes'
    where token = p_token and sales_id = me and expires_at > now();
  if not found then raise exception 'Locked'; end if;
  return me;
end;
$$;

create or replace function public.private_list(p_token uuid) returns jsonb
    language plpgsql security definer set search_path to ''
    as $$
declare
  me bigint := public.private_session(p_token);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'title', m.title, 'started_at', m.started_at, 'duration_min', m.duration_min,
      'private_reason', m.private_reason,
      'analysis_status', coalesce(a.status, 'none'),
      'summary', a.content ->> 'summary'
    ) order by m.started_at desc nulls last)
    from public.meetings m
    left join public.private_analyses a on a.meeting_id = m.id
    where m.is_private and m.owner_sales_id = me
  ), '[]'::jsonb);
end;
$$;

create or replace function public.private_get(p_token uuid, p_meeting_id bigint) returns jsonb
    language plpgsql security definer set search_path to ''
    as $$
declare
  me bigint := public.private_session(p_token);
  r jsonb;
begin
  select jsonb_build_object(
    'id', m.id, 'title', m.title, 'started_at', m.started_at, 'duration_min', m.duration_min,
    'private_reason', m.private_reason, 'transcript_text', m.transcript_text,
    'participants', coalesce((select jsonb_agg(p.display_name order by p.id) from public.meeting_participants p where p.meeting_id = m.id), '[]'::jsonb),
    'analysis', (select jsonb_build_object('status', a.status, 'content', a.content, 'model', a.model, 'error', a.error, 'analysed_at', a.analysed_at)
                 from public.private_analyses a where a.meeting_id = m.id)
  ) into r
  from public.meetings m where m.id = p_meeting_id and m.is_private and m.owner_sales_id = me;
  if r is null then raise exception 'Not found'; end if;
  return r;
end;
$$;

-- Marking a meeting private needs no passcode (it only hides things); making it visible again does.
create or replace function public.set_meetings_private(p_ids bigint[], p_private boolean, p_token uuid default null) returns integer
    language plpgsql security definer set search_path to ''
    as $$
declare
  me bigint := public.current_sales_id();
  n integer;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_private then
    update public.meetings set is_private = true, status = 'private', meeting_type = 'personal',
        company_id = null, deal_id = null, folder_ids = '{}'::bigint[], private_reason = coalesce(private_reason, 'Marked private')
      where id = any (p_ids) and not is_private and (owner_sales_id = me or owner_sales_id is null or public.is_team_admin());
  else
    perform public.private_session(p_token);
    update public.meetings set is_private = false, status = 'synced', private_reason = null, pipeline_version = null
      where id = any (p_ids) and is_private and owner_sales_id = me;
    delete from public.private_analyses where meeting_id = any (p_ids);
  end if;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.private_try(bigint, text) from public, anon, authenticated;
revoke all on function public.private_session(uuid) from public, anon, authenticated;
grant execute on function public.private_status() to authenticated;
grant execute on function public.private_set_passcode(text, text) to authenticated;
grant execute on function public.private_unlock(text) to authenticated;
grant execute on function public.private_lock(uuid) to authenticated;
grant execute on function public.private_list(uuid) to authenticated;
grant execute on function public.private_get(uuid, bigint) to authenticated;
grant execute on function public.set_meetings_private(bigint[], boolean, uuid) to authenticated;
grant all on table public.private_analyses to service_role;
grant all on table public.private_vault, public.private_unlocks to service_role;

-- True while the token is valid (and slides its timeout). The edge function uses it before starting an analysis.
create or replace function public.private_touch(p_token uuid) returns boolean
    language plpgsql security definer set search_path to ''
    as $$
begin
  perform public.private_session(p_token);
  return true;
exception when others then
  return false;
end;
$$;
grant execute on function public.private_touch(uuid) to authenticated;

-- Passkey (WebAuthn platform authenticator: Touch ID or the Mac login). Only the credential id and public key are stored;
-- the edge function verifies the signed assertion and then issues the unlock token. The passcode above stays as a fallback.
create table if not exists public.private_passkeys (
    id bigint generated by default as identity primary key,
    sales_id bigint not null references public.sales(id) on delete cascade,
    credential_id text not null unique,
    public_key text not null,
    rp_id text not null,
    sign_count bigint not null default 0,
    created_at timestamp with time zone not null default now()
);
alter table public.private_passkeys enable row level security;

create table if not exists public.private_challenges (
    challenge text primary key,
    sales_id bigint not null references public.sales(id) on delete cascade,
    kind text not null check (kind in ('register', 'auth')),
    expires_at timestamp with time zone not null
);
alter table public.private_challenges enable row level security;
grant all on table public.private_passkeys, public.private_challenges to service_role;

create or replace function public.private_status() returns jsonb
    language sql stable security definer set search_path to ''
    as $$
  select jsonb_build_object(
    'has_passcode', exists (select 1 from public.private_vault v where v.sales_id = public.current_sales_id()),
    'has_passkey', exists (select 1 from public.private_passkeys k where k.sales_id = public.current_sales_id())
  );
$$;

-- Lets the meeting page tell "this is one of my private sessions" from "no such meeting", revealing nothing else.
create or replace function public.private_meeting_exists(p_id bigint) returns boolean
    language sql stable security definer set search_path to ''
    as $$
  select exists (select 1 from public.meetings m where m.id = p_id and m.is_private and m.owner_sales_id = public.current_sales_id());
$$;
grant execute on function public.private_meeting_exists(bigint) to authenticated;


-- Count only, no titles, for the Private tile in the Folders tab.
create or replace function public.private_count() returns integer
    language sql stable security definer set search_path to ''
    as $$
  select count(*)::integer from public.meetings m where m.is_private and m.owner_sales_id = public.current_sales_id();
$$;
grant execute on function public.private_count() to authenticated;

-- Deleting a folder removes only the folder: its id is dropped from every meeting, meetings stay.
create or replace function public.folders_detach_meetings() returns trigger
    language plpgsql security definer set search_path to ''
    as $$
begin
  update public.meetings set folder_ids = array_remove(folder_ids, old.id) where old.id = any (folder_ids);
  return old;
end;
$$;
drop trigger if exists folders_detach_meetings on public.folders;
create trigger folders_detach_meetings before delete on public.folders for each row execute function public.folders_detach_meetings();
