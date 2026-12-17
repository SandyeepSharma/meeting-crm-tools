-- People created before T20 defaulted to source 'met' even if they were never on a call.
-- Anyone with no call participation (other than being mentioned) is 'mentioned'.
update public.contacts c
set source = 'mentioned'
where c.source = 'met'
  and not exists (
    select 1 from public.meeting_participants p
    where p.contact_id = c.id and coalesce(p.role, '') <> 'mentioned'
  );
