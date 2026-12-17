-- T27: Private as a folder. Marking a meeting private also clears its folder ids (private never sits in a shared folder).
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
