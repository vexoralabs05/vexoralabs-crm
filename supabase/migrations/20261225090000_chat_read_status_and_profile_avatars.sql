-- Expose only the sender's own retained-message receipt counts, not private receipt rows.
create function private.crm_chat_read_status(p_message_ids bigint[]) returns table(message_id bigint,read_count bigint,recipient_count bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.crm_chat_assert_active();
 if p_message_ids is null or cardinality(p_message_ids)>100 then raise exception using errcode='22023',message='At most 100 message IDs per request';end if;
 return query
 with active_members as (
  select p.id from public.profiles p where p.id<>auth.uid() and private.crm_chat_active(p.id)
 ), team_size as (select count(*) as n from active_members)
 select m.id,case when m.recipient_id is null then
   (select count(*) from private.crm_chat_reads r join active_members a on a.id=r.user_id where r.message_id=m.id)
   else (select count(*) from private.crm_chat_reads r where r.message_id=m.id and r.user_id=m.recipient_id) end,
   case when m.recipient_id is null then team_size.n else 1::bigint end
 from public.crm_chat_messages m cross join team_size
 where m.sender_id=auth.uid() and m.id=any(p_message_ids) and m.created_at>now()-interval '168 hours';
end $$;
create function public.crm_chat_read_status(p_message_ids bigint[]) returns table(message_id bigint,read_count bigint,recipient_count bigint)
language sql stable security invoker set search_path='' as $$ select * from private.crm_chat_read_status(p_message_ids); $$;

-- Mark only displayed incoming rows, rather than assuming every older row was viewed.
create function private.crm_chat_mark_visible(p_message_ids bigint[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.crm_chat_assert_active();
 if p_message_ids is null or cardinality(p_message_ids)>100 then raise exception using errcode='22023',message='At most 100 message IDs per request';end if;
 insert into private.crm_chat_reads(message_id,user_id)
 select m.id,auth.uid() from public.crm_chat_messages m
 where m.id=any(p_message_ids) and m.created_at>now()-interval '168 hours'
 and m.sender_id<>auth.uid() and (m.recipient_id is null or m.recipient_id=auth.uid())
 on conflict do nothing;
end $$;
create function public.crm_chat_mark_visible(p_message_ids bigint[]) returns void
language sql security invoker set search_path='' as $$ select private.crm_chat_mark_visible(p_message_ids); $$;

-- Share only valid local profile photo paths with active CRM team members.
create function private.crm_chat_avatars() returns table(user_id uuid,avatar_path text)
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.crm_chat_assert_active();
 return query select p.id,s.setting_value->>p.id::text
 from public.profiles p cross join public.business_settings s
 where s.setting_key='profile_avatars_v1' and private.crm_chat_active(p.id)
 and (s.setting_value->>p.id::text) ~ '^/profile-photo-[0-9]{2}\.jpg$';
end $$;
create function public.crm_chat_avatars() returns table(user_id uuid,avatar_path text)
language sql stable security invoker set search_path='' as $$ select * from private.crm_chat_avatars(); $$;

revoke all on function private.crm_chat_read_status(bigint[]),public.crm_chat_read_status(bigint[]),private.crm_chat_mark_visible(bigint[]),public.crm_chat_mark_visible(bigint[]),private.crm_chat_avatars(),public.crm_chat_avatars() from public,anon,authenticated;
grant execute on function private.crm_chat_read_status(bigint[]),public.crm_chat_read_status(bigint[]),private.crm_chat_mark_visible(bigint[]),public.crm_chat_mark_visible(bigint[]),private.crm_chat_avatars(),public.crm_chat_avatars() to authenticated;
notify pgrst,'reload schema';
