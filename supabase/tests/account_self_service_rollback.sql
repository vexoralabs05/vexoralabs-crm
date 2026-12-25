begin;
-- Test guarded data-only RPCs with rollback synthetic users, not real passwords.
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) values
 ('a1b2c3d4-0000-4000-8000-000000000001','authenticated','authenticated','profile-owner-fixture@example.invalid',now(),now(),now()),
 ('a1b2c3d4-0000-4000-8000-000000000002','authenticated','authenticated','profile-staff-fixture@example.invalid',now(),now(),now()),
 ('a1b2c3d4-0000-4000-8000-000000000003','authenticated','authenticated','profile-other-owner-fixture@example.invalid',now(),now(),now());
insert into public.profiles(id,display_name,role,is_active) values
 ('a1b2c3d4-0000-4000-8000-000000000001','Fixture owner','CEO',true),
 ('a1b2c3d4-0000-4000-8000-000000000002','Fixture staff','ADMIN',true),
 ('a1b2c3d4-0000-4000-8000-000000000003','Fixture other owner','CEO',true);
insert into private.protected_super_admins(user_id) values('a1b2c3d4-0000-4000-8000-000000000001'),('a1b2c3d4-0000-4000-8000-000000000003');
insert into auth.sessions(id,user_id,aal,created_at,updated_at) values
 ('a1b2c3d4-0000-4000-8000-000000000011','a1b2c3d4-0000-4000-8000-000000000001','aal1',now(),now()),
 ('a1b2c3d4-0000-4000-8000-000000000012','a1b2c3d4-0000-4000-8000-000000000002','aal1',now(),now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a1b2c3d4-0000-4000-8000-000000000002","role":"authenticated","session_id":"a1b2c3d4-0000-4000-8000-000000000012","aal":"aal1"}',true);
do $$begin
 if public.crm_set_own_display_name('  Updated fixture staff ')<>'Updated fixture staff' then raise exception 'Own name failed';end if;
 perform public.crm_authorize_password_change(null);
 begin perform public.crm_authorize_password_change('a1b2c3d4-0000-4000-8000-000000000001');raise exception 'Staff reset owner allowed';exception when insufficient_privilege then null;end;
 begin perform public.crm_set_own_display_name('  ');raise exception 'Blank name allowed';exception when sqlstate '22023' then null;end;
 if has_function_privilege('authenticated','public.crm_complete_password_change(uuid,uuid,boolean,timestamptz)','execute') then raise exception 'Completion spoofable';end if;
end$$;
select set_config('request.jwt.claims','{"sub":"a1b2c3d4-0000-4000-8000-000000000001","role":"authenticated","session_id":"a1b2c3d4-0000-4000-8000-000000000011","aal":"aal1"}',true);
do $$begin
 if public.crm_set_own_display_name('Updated fixture owner')<>'Updated fixture owner' then raise exception 'Owner self name failed';end if;
 if not public.current_user_is_super_admin() then raise exception 'Owner role altered';end if;
 perform public.crm_authorize_password_change('a1b2c3d4-0000-4000-8000-000000000002');
 begin perform public.crm_authorize_password_change('a1b2c3d4-0000-4000-8000-000000000003');raise exception 'Protected CEO reset allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Service completion verifies old sessions (no provider password update simulated).
set local role service_role;
do $$begin
 if public.crm_complete_password_change('a1b2c3d4-0000-4000-8000-000000000001','a1b2c3d4-0000-4000-8000-000000000002',true,now()) then raise exception 'Session revocation incorrectly confirmed';end if;
 begin perform public.crm_complete_password_change('a1b2c3d4-0000-4000-8000-000000000001','a1b2c3d4-0000-4000-8000-000000000003',true,now());raise exception 'Protected owner reset audit allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
delete from auth.sessions where id='a1b2c3d4-0000-4000-8000-000000000012';
set local role service_role;
do $$begin
 if not public.crm_complete_password_change('a1b2c3d4-0000-4000-8000-000000000001','a1b2c3d4-0000-4000-8000-000000000002',true,now()) then raise exception 'Synthetic prior session gone but not confirmed';end if;
end$$;
reset role;
do $$begin
 if has_function_privilege('anon','public.crm_set_own_display_name(text)','execute') or has_function_privilege('anon','public.crm_authorize_password_change(uuid)','execute') or has_function_privilege('anon','public.crm_complete_password_change(uuid,uuid,boolean,timestamptz)','execute') then raise exception 'Anonymous access exposed';end if;
 if (select count(*) from public.activity_logs where actor_id='a1b2c3d4-0000-4000-8000-000000000001' and action='STAFF_PASSWORD_RESET' and details?'prior_sessions_revoked')<>2 then raise exception 'Reset audit missing';end if;
end$$;
rollback;
select count(*)=0 as fixture_removed from auth.users where id in ('a1b2c3d4-0000-4000-8000-000000000001','a1b2c3d4-0000-4000-8000-000000000002','a1b2c3d4-0000-4000-8000-000000000003');
