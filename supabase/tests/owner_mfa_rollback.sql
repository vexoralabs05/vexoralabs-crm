-- Rollback-only fixture: no real owner IDs, credentials, factors, or records.
-- Run with migration inside same transaction (omit duplicate begin/rollback).
begin;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
values
 ('cb8f960a-3a2b-4531-90a2-400000000001','authenticated','authenticated','mfa-fixture-owner@example.invalid',now(),now(),now()),
 ('cb8f960a-3a2b-4531-90a2-400000000002','authenticated','authenticated','mfa-fixture-staff@example.invalid',now(),now(),now());
insert into public.profiles(id,display_name,role,is_active) values
 ('cb8f960a-3a2b-4531-90a2-400000000001','MFA fixture CEO','CEO',true),
 ('cb8f960a-3a2b-4531-90a2-400000000002','MFA fixture ADMIN','ADMIN',true);
insert into private.protected_super_admins(user_id) values ('cb8f960a-3a2b-4531-90a2-400000000001');
insert into auth.sessions(id,user_id,aal,created_at,updated_at) values
 ('cb8f960a-3a2b-4531-90a2-400000000011','cb8f960a-3a2b-4531-90a2-400000000001','aal1',now(),now()),
 ('cb8f960a-3a2b-4531-90a2-400000000012','cb8f960a-3a2b-4531-90a2-400000000002','aal1',now(),now());
-- An enrolled but unverified factor must not block enrollment/recovery access.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at) values
 ('cb8f960a-3a2b-4531-90a2-400000000021','cb8f960a-3a2b-4531-90a2-400000000001','totp','unverified',now(),now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb8f960a-3a2b-4531-90a2-400000000001","role":"authenticated","session_id":"cb8f960a-3a2b-4531-90a2-400000000011","aal":"aal1"}',true);
do $$ begin
 if not public.current_user_is_super_admin() then raise exception 'Unverified-only owner must retain access'; end if;
 if not exists (select 1 from public.profiles where id=auth.uid()) then raise exception 'Unverified owner must see own profile'; end if;
end $$;
reset role;
update auth.mfa_factors set status='verified' where id='cb8f960a-3a2b-4531-90a2-400000000021';
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at) values
 ('cb8f960a-3a2b-4531-90a2-400000000022','cb8f960a-3a2b-4531-90a2-400000000002','totp','verified',now(),now());
set local role authenticated;
do $$ begin
 if public.current_user_is_super_admin() then raise exception 'Enrolled owner AAL1 gained CEO privilege'; end if;
 if exists (select 1 from public.profiles where id=auth.uid()) then raise exception 'Enrolled owner AAL1 sees profile'; end if;
 if exists (select 1 from public.activity_logs) then raise exception 'Enrolled owner AAL1 sees audit logs'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"cb8f960a-3a2b-4531-90a2-400000000001","role":"authenticated","session_id":"cb8f960a-3a2b-4531-90a2-400000000011","aal":"aal2"}',true);
do $$ begin if public.current_user_is_super_admin() then raise exception 'Mismatched AAL1 live session accepted'; end if; end $$;
reset role;
update auth.sessions set aal='aal2' where id='cb8f960a-3a2b-4531-90a2-400000000011';
set local role authenticated;
do $$ begin
 if not public.current_user_is_super_admin() then raise exception 'Enrolled owner AAL2 denied'; end if;
 if not exists (select 1 from public.profiles where id=auth.uid()) then raise exception 'Enrolled AAL2 owner profile denied'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"cb8f960a-3a2b-4531-90a2-400000000001","role":"authenticated","session_id":"cb8f960a-3a2b-4531-90a2-400000000011","aal":"aal1"}',true);
do $$ begin if public.current_user_is_super_admin() then raise exception 'Old AAL1 token accepted after session upgrade'; end if; end $$;
select set_config('request.jwt.claims','{"sub":"cb8f960a-3a2b-4531-90a2-400000000002","role":"authenticated","session_id":"cb8f960a-3a2b-4531-90a2-400000000012","aal":"aal1"}',true);
do $$ begin
 if public.current_user_is_super_admin() then raise exception 'Staff gained CEO privilege'; end if;
 if not exists(select 1 from public.profiles where id=auth.uid()) then raise exception 'Staff authorization unexpectedly changed'; end if;
end $$;
reset role;
rollback;
select count(*)=0 as fixture_removed from auth.users where id in ('cb8f960a-3a2b-4531-90a2-400000000001','cb8f960a-3a2b-4531-90a2-400000000002');
