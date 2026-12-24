-- Private CRM team chat. No existing business tables or policies are changed.
create table public.crm_chat_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000 and octet_length(body) <= 16000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  check (recipient_id is null or recipient_id <> sender_id)
);
create index crm_chat_messages_created_idx on public.crm_chat_messages(created_at);
create index crm_chat_messages_sender_recipient_idx on public.crm_chat_messages(sender_id,recipient_id,id desc);
create index crm_chat_messages_recipient_sender_idx on public.crm_chat_messages(recipient_id,sender_id,id desc);
create table private.crm_chat_reads (
  message_id bigint not null references public.crm_chat_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (message_id,user_id)
);
create index crm_chat_reads_user_idx on private.crm_chat_reads(user_id,message_id);
create table private.crm_chat_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null
);

alter table public.crm_chat_messages enable row level security;
alter table private.crm_chat_reads enable row level security;
alter table private.crm_chat_presence enable row level security;
revoke all on public.crm_chat_messages from public,anon,authenticated;
revoke all on sequence public.crm_chat_messages_id_seq from public,anon,authenticated;
revoke all on private.crm_chat_reads,private.crm_chat_presence from public,anon,authenticated;
grant select on public.crm_chat_messages to authenticated;

create function private.crm_chat_active(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from public.profiles p join auth.users u on u.id=p.id
   where p.id=p_user_id and p.is_active and u.email_confirmed_at is not null
     and (p.role='ADMIN' or (p.role='CEO' and exists
       (select 1 from private.protected_super_admins s where s.user_id=p.id)))
 );
$$;
revoke all on function private.crm_chat_active(uuid) from public,anon,authenticated;

create function private.crm_chat_allowed() returns boolean
language sql stable security definer set search_path=''
as $$ select private.crm_chat_active(auth.uid()); $$;
revoke all on function private.crm_chat_allowed() from public,anon,authenticated;
grant execute on function private.crm_chat_allowed() to authenticated;

create policy crm_chat_participant_read on public.crm_chat_messages for select to authenticated
using ((select private.crm_chat_allowed()) and created_at > now()-interval '168 hours'
and (recipient_id is null or sender_id=(select auth.uid()) or recipient_id=(select auth.uid())));

create function private.crm_chat_assert_active() returns void
language plpgsql stable security definer set search_path=''
as $$ begin
 if not private.crm_chat_active(auth.uid()) then raise exception using errcode='42501', message='Chat is restricted to active CRM team members';end if;
end $$;
revoke all on function private.crm_chat_assert_active() from public,anon,authenticated;

create function private.crm_chat_unread() returns table(thread_user_id uuid,unread_count bigint)
language plpgsql stable security definer set search_path=''
as $$ begin
 perform private.crm_chat_assert_active();
 return query select case when m.recipient_id is null then null else m.sender_id end,count(*)
 from public.crm_chat_messages m
 where m.created_at > now()-interval '168 hours' and m.sender_id<>auth.uid()
 and (m.recipient_id is null or m.recipient_id=auth.uid())
 and not exists(select 1 from private.crm_chat_reads r where r.message_id=m.id and r.user_id=auth.uid())
 group by case when m.recipient_id is null then null else m.sender_id end;
end $$;

create function private.crm_chat_roster() returns table(user_id uuid,display_name text,unread_count bigint,last_seen timestamptz,online boolean)
language plpgsql stable security definer set search_path=''
as $$ begin
 perform private.crm_chat_assert_active();
 return query select p.id,p.display_name,coalesce(u.unread_count,0::bigint),
   pr.last_seen,coalesce(pr.last_seen>now()-interval '120 seconds',false)
 from public.profiles p
 left join private.crm_chat_unread() u on u.thread_user_id=p.id
 left join private.crm_chat_presence pr on pr.user_id=p.id and pr.last_seen>now()-interval '168 hours' 
 where p.id<>auth.uid() and private.crm_chat_active(p.id)
 order by lower(p.display_name),p.id;
end $$;

create function private.crm_chat_history(p_thread_user_id uuid,p_before_id bigint,p_limit integer)
returns table(id bigint,sender_id uuid,sender_name text,recipient_id uuid,body text,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$ begin
 perform private.crm_chat_assert_active();
 if p_limit is null or p_limit not between 1 and 100 then raise exception using errcode='22023',message='History page size must be between 1 and 100';end if;
 if p_thread_user_id=auth.uid() then raise exception using errcode='22023',message='Invalid thread';end if;
 return query select m.id,m.sender_id,coalesce(p.display_name,'Former staff'),m.recipient_id,m.body,m.created_at
 from public.crm_chat_messages m
 left join public.profiles p on p.id=m.sender_id
 where m.created_at > now()-interval '168 hours' and (p_before_id is null or m.id<p_before_id)
 and ((p_thread_user_id is null and m.recipient_id is null)
   or (p_thread_user_id is not null and ((m.sender_id=auth.uid() and m.recipient_id=p_thread_user_id)
                                  or (m.sender_id=p_thread_user_id and m.recipient_id=auth.uid()))))
 order by m.id desc limit p_limit;
end $$;

create function private.crm_chat_send(p_recipient_id uuid,p_body text) returns bigint
language plpgsql security definer set search_path=''
as $$ declare result_id bigint; begin
 perform private.crm_chat_assert_active();
 if p_recipient_id is not null and (p_recipient_id=auth.uid() or not private.crm_chat_active(p_recipient_id)) then
   raise exception using errcode='22023',message='Chat recipient is unavailable';
 end if;
 if p_body is null or char_length(btrim(p_body)) not between 1 and 4000 or octet_length(p_body)>16000 or p_body !~ '[^[:space:]]' then
   raise exception using errcode='22023',message='Message must contain 1 to 4000 characters';
 end if;
 -- Serialize sends by this actor so rapid concurrent requests cannot bypass the abuse limit.
 perform pg_advisory_xact_lock(hashtextextended('crm-chat-'||auth.uid()::text,0));
 if (select count(*) from public.crm_chat_messages m where m.sender_id=auth.uid() and m.created_at > now()-interval '1 minute')>=60 then
   raise exception using errcode='22023',message='Please wait before sending more messages';
 end if;
 insert into public.crm_chat_messages(sender_id,recipient_id,body) values(auth.uid(),p_recipient_id,btrim(p_body))
 returning id into result_id;
 return result_id;
end $$;

create function private.crm_chat_mark_read(p_thread_user_id uuid,p_through_id bigint) returns void
language plpgsql security definer set search_path=''
as $$ begin
 perform private.crm_chat_assert_active();
 if p_through_id is null or p_through_id<1 or p_thread_user_id=auth.uid() then
   raise exception using errcode='22023',message='Invalid chat read cursor';
 end if;
 -- Per-message receipts survive reloads and avoid skipping later-committing lower IDs.
 insert into private.crm_chat_reads(message_id,user_id)
 select m.id,auth.uid() from public.crm_chat_messages m
 where m.id<=p_through_id and m.created_at>now()-interval '168 hours'
 and m.sender_id<>auth.uid()
 and ((p_thread_user_id is null and m.recipient_id is null)
 or (p_thread_user_id is not null and m.sender_id=p_thread_user_id and m.recipient_id=auth.uid()))
 on conflict do nothing;
end $$;

-- Heartbeat is derived from the authenticated caller; no user-specified identity or timestamp.
create function private.crm_chat_heartbeat() returns void
language plpgsql security definer set search_path=''
as $$ begin
 perform private.crm_chat_assert_active();
 insert into private.crm_chat_presence as presence(user_id,last_seen) values(auth.uid(),clock_timestamp())
 on conflict (user_id) do update set last_seen=excluded.last_seen
 where presence.last_seen < excluded.last_seen - interval '45 seconds';
end $$;

-- Exposed functions are invoker wrappers; actual elevated implementations stay private.
create function public.crm_chat_roster() returns table(user_id uuid,display_name text,unread_count bigint,last_seen timestamptz,online boolean)
language sql stable security invoker set search_path='' as $$ select * from private.crm_chat_roster(); $$;
create function public.crm_chat_heartbeat() returns void
language sql security invoker set search_path='' as $$ select private.crm_chat_heartbeat(); $$;
create function public.crm_chat_unread() returns table(thread_user_id uuid,unread_count bigint)
language sql stable security invoker set search_path='' as $$ select * from private.crm_chat_unread(); $$;
create function public.crm_chat_history(p_thread_user_id uuid default null,p_before_id bigint default null,p_limit integer default 50)
returns table(id bigint,sender_id uuid,sender_name text,recipient_id uuid,body text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from private.crm_chat_history(p_thread_user_id,p_before_id,p_limit); $$;
create function public.crm_chat_send(p_recipient_id uuid,p_body text) returns bigint
language sql security invoker set search_path='' as $$ select private.crm_chat_send(p_recipient_id,p_body); $$;
create function public.crm_chat_mark_read(p_thread_user_id uuid,p_through_id bigint) returns void
language sql security invoker set search_path='' as $$ select private.crm_chat_mark_read(p_thread_user_id,p_through_id); $$;

revoke all on function private.crm_chat_heartbeat(),public.crm_chat_heartbeat(),private.crm_chat_roster(),private.crm_chat_unread(),private.crm_chat_history(uuid,bigint,integer),private.crm_chat_send(uuid,text),private.crm_chat_mark_read(uuid,bigint),
public.crm_chat_roster(),public.crm_chat_unread(),public.crm_chat_history(uuid,bigint,integer),public.crm_chat_send(uuid,text),public.crm_chat_mark_read(uuid,bigint)
from public,anon,authenticated;
grant execute on function private.crm_chat_heartbeat(),public.crm_chat_heartbeat(),private.crm_chat_roster(),private.crm_chat_unread(),private.crm_chat_history(uuid,bigint,integer),private.crm_chat_send(uuid,text),private.crm_chat_mark_read(uuid,bigint),
public.crm_chat_roster(),public.crm_chat_unread(),public.crm_chat_history(uuid,bigint,integer),public.crm_chat_send(uuid,text),public.crm_chat_mark_read(uuid,bigint)
to authenticated;

-- Access checks hide expired data immediately, irrespective of cron timing.
-- The hourly schedule removes expired messages, their cascaded receipts, and stale chat presence only.
create function private.crm_chat_cleanup() returns void
language plpgsql security invoker set search_path=''
as $$ begin
 delete from public.crm_chat_messages where created_at<=now()-interval '168 hours';
 delete from private.crm_chat_presence where last_seen<=now()-interval '168 hours' or not private.crm_chat_active(user_id);
end $$;
revoke all on function private.crm_chat_cleanup() from public,anon,authenticated;
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule('vexora-crm-team-chat-retention','0 * * * *',
  $$ select private.crm_chat_cleanup() $$);
