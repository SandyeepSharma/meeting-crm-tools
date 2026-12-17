-- T21: a "they owe" promise belongs to someone on the other side. Its owner is a contact, never
-- a team member. Soft "will connect back" promises start at P3.

create or replace function public.they_owe_contact(p_meeting_id bigint, p_text text) returns bigint
    language sql stable
    set search_path to ''
    as $$
  select case when count(*) = 1 then min(contact_id) end
  from (
    select distinct mp.contact_id
    from public.meeting_participants mp
    where mp.meeting_id = p_meeting_id
      and mp.contact_id is not null
      and coalesce(mp.role, '') <> 'self'
      and lower(split_part(btrim(mp.display_name), ' ', 1)) = lower(split_part(btrim(p_text), ' ', 1))
  ) x
$$;

create or replace function public.normalize_they_owe() returns trigger
    language plpgsql
    set search_path to ''
    as $$
declare
  named bigint;
begin
  if new.direction = 'they_owe' then
    new.owner_sales_id := null;
    if tg_op = 'INSERT' and new.created_by = 'ai' and new.meeting_id is not null then
      named := public.they_owe_contact(new.meeting_id, new.text);
      if named is not null then
        new.contact_id := named;
        new.owner_contact_id := named;
      end if;
    end if;
    if new.owner_contact_id is null then
      new.owner_contact_id := new.contact_id;
    end if;
    if tg_op = 'INSERT' and new.created_by = 'ai' and new.priority = 2
       and new.text ~* '(connect|get back|come back|circle back|reach out|touch base|catch up)' then
      new.priority := 3;
    end if;
  end if;
  return new;
end;
$$;

create or replace trigger normalize_they_owe_trigger
    before insert or update on public.tasks
    for each row execute function public.normalize_they_owe();

-- Fix existing rows: the person named in the promise text wins, then the stored contact.
update public.tasks t
set contact_id = c.id, owner_contact_id = c.id
from (
  select t2.id as task_id, public.they_owe_contact(t2.meeting_id, t2.text) as id
  from public.tasks t2
  where t2.direction = 'they_owe' and t2.meeting_id is not null
) c
where t.id = c.task_id and c.id is not null
  and (t.contact_id is distinct from c.id or t.owner_contact_id is distinct from c.id);

update public.tasks
set owner_sales_id = null, owner_contact_id = coalesce(owner_contact_id, contact_id)
where direction = 'they_owe' and (owner_sales_id is not null or owner_contact_id is null);

update public.tasks
set priority = 3
where direction = 'they_owe' and priority = 2 and created_by = 'ai' and edited = false
  and text ~* '(connect|get back|come back|circle back|reach out|touch base|catch up)';
