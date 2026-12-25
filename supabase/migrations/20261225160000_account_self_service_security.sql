-- Own profile update is limited to the current active caller; no target input.
create or replace function private.crm_set_own_display_name(p_name text)
returns text language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid();v_role text;v_name text:=btrim(p_name);v_previous text;
begin
 if not private.crm_session_active() then raise exception 'Active session required' using errcode='42501';end if;
 select role,display_name into v_role,v_previous from public.profiles where id=v_actor and is_active for update;
 if v_role is null or (v_role<>'ADMIN' and not private.is_vexora_ceo()) then raise exception 'Account not authorized' using errcode='42501';end if;
 if v_name is null or char_length(v_name) not between 1 and 100 or v_name~'[[:cntrl:]]' then raise exception 'Invalid display name' using errcode='22023';end if;
 if v_previous is distinct from v_name then
  update public.profiles set display_name=v_name where id=v_actor;
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'DISPLAY_NAME_CHANGED','ACCOUNT_SECURITY',v_actor,'{}'::jsonb);
 end if;
 return v_name;
end$$;
create or replace function public.crm_set_own_display_name(p_name text)
returns text language sql security invoker set search_path=''
as $$select private.crm_set_own_display_name(p_name)$$;
revoke all on function private.crm_set_own_display_name(text) from public,anon,authenticated;
revoke all on function public.crm_set_own_display_name(text) from public,anon,authenticated;
grant execute on function private.crm_set_own_display_name(text) to authenticated;
grant execute on function public.crm_set_own_display_name(text) to authenticated;

-- Used by Edge immediately before and after fresh password verification.
-- NULL means self; an explicit target is ordinary staff only and never an owner.
create or replace function private.crm_authorize_password_change(p_target uuid)
returns timestamptz language plpgsql stable security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid();v_role text;
begin
 if not private.crm_session_active() then raise exception 'Active session required' using errcode='42501';end if;
 select role into v_role from public.profiles where id=v_actor and is_active;
 if v_role is null or (v_role<>'ADMIN' and not private.is_vexora_ceo()) then raise exception 'Account not authorized' using errcode='42501';end if;
 if p_target is not null and (not private.is_vexora_ceo() or p_target=v_actor
    or exists(select 1 from private.protected_super_admins where user_id=p_target)
    or not exists(select 1 from public.profiles where id=p_target and role='ADMIN')) then
  raise exception 'Staff reset is restricted to ordinary administrator accounts' using errcode='42501';
 end if;
 return statement_timestamp();
end$$;
create or replace function public.crm_authorize_password_change(p_target uuid default null)
returns timestamptz language sql stable security invoker set search_path=''
as $$select private.crm_authorize_password_change(p_target)$$;
revoke all on function private.crm_authorize_password_change(uuid) from public,anon,authenticated;
revoke all on function public.crm_authorize_password_change(uuid) from public,anon,authenticated;
grant execute on function private.crm_authorize_password_change(uuid) to authenticated;
grant execute on function public.crm_authorize_password_change(uuid) to authenticated;

-- Service-only completion audit. No password, hash, email or session ID is
-- accepted or returned. The supported Auth admin password-update operation
-- revokes target sessions; independently check for any pre-change survivor.
-- Public definer is deliberately service_role-only (no private schema grant).
create or replace function public.crm_complete_password_change(p_actor uuid,p_target uuid,p_staff_reset boolean,p_started_at timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_revoked boolean;
begin
 if p_actor is null or p_target is null or p_staff_reset is null or p_started_at is null
    or p_started_at>clock_timestamp()+interval '10 seconds' or p_started_at<clock_timestamp()-interval '5 minutes' then
  raise exception 'Invalid completion' using errcode='22023';end if;
 if not exists(select 1 from public.profiles p where p.id=p_actor and p.is_active and
   (p.role='ADMIN' or (p.role='CEO' and exists(select 1 from private.protected_super_admins a where a.user_id=p_actor)))) then
   raise exception 'Account not authorized' using errcode='42501';end if;
 if (not p_staff_reset and p_actor<>p_target) or
   (p_staff_reset and (p_actor=p_target or not exists(select 1 from private.protected_super_admins where user_id=p_actor)
    or not exists(select 1 from public.profiles p where p.id=p_actor and p.role='CEO' and p.is_active)
    or exists(select 1 from private.protected_super_admins where user_id=p_target)
    or not exists(select 1 from public.profiles where id=p_target and role='ADMIN'))) then
    raise exception 'Invalid password change target' using errcode='42501';
 end if;
 select not exists(select 1 from auth.sessions where user_id=p_target and (created_at is null or created_at<=p_started_at)) into v_revoked;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(p_actor,case when p_staff_reset then 'STAFF_PASSWORD_RESET' else 'PASSWORD_CHANGED' end,'ACCOUNT_SECURITY',p_target,jsonb_build_object('prior_sessions_revoked',v_revoked));
 return v_revoked;
end$$;
revoke all on function public.crm_complete_password_change(uuid,uuid,boolean,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.crm_complete_password_change(uuid,uuid,boolean,timestamptz) to service_role;
