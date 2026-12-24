-- Run only against a disposable environment, or as an explicitly authorized rollback test.
-- All fixtures synthetic, never use real customer/payment IDs. Existing CEO session UUIDs
-- are read into transaction-local config only, never printed or used as real credentials.
begin;
select set_config('phase_a_test.owner_claims',(
 select jsonb_agg(jsonb_build_object('sub',a.user_id,'role','authenticated','session_id',s.id))::text
 from private.protected_super_admins a
 cross join lateral(select id from auth.sessions where user_id=a.user_id and (not_after is null or not_after>now()) order by created_at desc nulls last limit 1)s
),true) is not null;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
values('242bf9ce-9853-4c81-a5e4-5bfd3e020da1','authenticated','authenticated','phase-a-rollback-staff@example.invalid',now(),now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at)
values('bf3960c1-3267-4109-8c6c-0c3483c41883','242bf9ce-9853-4c81-a5e4-5bfd3e020da1',now(),now());
insert into public.profiles(id,display_name,role,is_active)
values('242bf9ce-9853-4c81-a5e4-5bfd3e020da1','Synthetic Phase A staff','ADMIN',true);
insert into public.admin_permissions(user_id,permissions)
values('242bf9ce-9853-4c81-a5e4-5bfd3e020da1','{}'::jsonb);

set local role authenticated;
do $$ declare claims jsonb; owners int:=0; fixture_payroll uuid; begin
 for claims in select * from jsonb_array_elements(current_setting('phase_a_test.owner_claims')::jsonb) loop
  perform set_config('request.jwt.claims',claims::text,true);
  if not public.current_user_is_super_admin() then raise exception 'Existing owner valid session denied';end if;
  owners:=owners+1;
 end loop;
 if owners<>2 then raise exception 'Expected both protected owners to have valid sessions in test environment';end if;
 -- A CEO may create a payroll row, as the real payroll job uses an owner session.
 fixture_payroll:=public.create_expense_with_fee('PAYROLL-PHASE-A-ROLLBACK','OPERATIONS','OTHER','Staff salary Phase A rollback',12,current_date,'',false,0);
 perform set_config('phase_a_test.payroll_id',fixture_payroll::text,true);
 if not exists(select 1 from public.expenses where id=fixture_payroll) then raise exception 'CEO payroll access denied';end if;
 -- Substitution of the correct user with another session UUID must not be sufficient.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(claims->>'sub'),'session_id','4a94727c-6099-4d4a-a222-68efc7d35282','role','authenticated')::text,true);
 if public.current_user_is_super_admin() then raise exception 'Nonexistent-session owner authorized';end if;
 -- Real synthetic active staff with no modules.
 perform set_config('request.jwt.claims','{"sub":"242bf9ce-9853-4c81-a5e4-5bfd3e020da1","session_id":"bf3960c1-3267-4109-8c6c-0c3483c41883","role":"authenticated"}',true);
 if not private.crm_session_active() or public.current_user_is_super_admin() or not private.crm_chat_allowed() then raise exception 'Active staff session/role incorrect';end if;
 begin perform public.create_expense('PHASE-A-NO-PERMISSION','OPERATIONS','OTHER','Synthetic denied',1);raise exception 'legacy expense bypass';exception when insufficient_privilege then null;end;
 begin perform public.create_refund(gen_random_uuid(),1);raise exception 'refund bypass';exception when insufficient_privilege then null;end;
 begin perform public.record_order_payment(gen_random_uuid(),1);raise exception 'payment bypass';exception when insufficient_privilege then null;end;
 begin perform public.mark_expense_paid(gen_random_uuid());raise exception 'mark paid bypass';exception when insufficient_privilege then null;end;
 begin perform private.create_order_with_items('PHASE-A-DENIED',gen_random_uuid(),'[]'::jsonb);raise exception 'private sale bypass';exception when insufficient_privilege then null;end;
 begin perform private.import_vpn_sale('','','','','',current_date,'','');raise exception 'private import bypass';exception when insufficient_privilege then null;end;
end $$;
reset role;
update public.admin_permissions set permissions='{"expenses":{"view":true,"create":true,"update":true},"finance":{"view":true}}'::jsonb
where user_id='242bf9ce-9853-4c81-a5e4-5bfd3e020da1';

set local role authenticated;
do $$ declare payroll_id uuid:=current_setting('phase_a_test.payroll_id')::uuid; normal_id uuid; begin
 perform set_config('request.jwt.claims','{"sub":"242bf9ce-9853-4c81-a5e4-5bfd3e020da1","session_id":"bf3960c1-3267-4109-8c6c-0c3483c41883","role":"authenticated"}',true);
 if not private.has_admin_permission('expenses','create') or private.has_admin_permission('finance','create') then raise exception 'Explicit permission boundary incorrect';end if;
 normal_id:=public.create_expense_with_fee('PHASE-A-NORMAL-ROLLBACK','OPERATIONS','OTHER','Synthetic normal expense',10,current_date,'',false,0);
 if not exists(select 1 from public.expenses where id=normal_id) or not exists(select 1 from public.financial_transactions where source_table='expenses' and source_id=normal_id) then raise exception 'Delegated nonpayroll access broken';end if;
 perform public.mark_expense_paid(normal_id);
 if exists(select 1 from public.expenses where id=payroll_id) or exists(select 1 from public.financial_transactions where source_table='expenses' and source_id=payroll_id) then raise exception 'Payroll leaked through expense or finance RLS';end if;
 begin perform public.create_expense('  payroll-FOREIGN-ROLLBACK','OPERATIONS','OTHER','Synthetic denied payroll',1);raise exception 'Payroll prefix spoof not blocked';exception when insufficient_privilege then null;end;
 begin perform public.create_expense('PHASE-A-ALT-PAYROLL','OPERATIONS','OTHER','Staff salary synthetic denied',1);raise exception 'Payroll description spoof not blocked';exception when insufficient_privilege then null;end;
 begin perform public.mark_expense_paid(payroll_id);raise exception 'Payroll mark-paid was allowed';exception when insufficient_privilege then null;end;
 begin perform public.record_order_payment(gen_random_uuid(),1);raise exception 'Finance read-only client can mutate';exception when insufficient_privilege then null;end;
end $$;
reset role;

-- Revocation disables the still-active profile's DB permissions and chat actor checks.
delete from auth.sessions where id='bf3960c1-3267-4109-8c6c-0c3483c41883';
set local role authenticated;
do $$ begin
 perform set_config('request.jwt.claims','{"sub":"242bf9ce-9853-4c81-a5e4-5bfd3e020da1","session_id":"bf3960c1-3267-4109-8c6c-0c3483c41883","role":"authenticated"}',true);
 if private.crm_session_active() or private.has_admin_permission('expenses','view') or private.crm_chat_allowed() then raise exception 'Revoked session retains permissions';end if;
 if exists(select 1 from public.profiles where id=auth.uid()) then raise exception 'Revoked session still reads profile';end if;
 begin perform public.crm_chat_history(null,null,10);raise exception 'Revoked chat accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
select not exists(select 1 from auth.users where id='242bf9ce-9853-4c81-a5e4-5bfd3e020da1') fixture_user_absent,
not exists(select 1 from public.expenses where expense_number in ('PAYROLL-PHASE-A-ROLLBACK','PHASE-A-NORMAL-ROLLBACK','PHASE-A-ALT-PAYROLL','PHASE-A-NO-PERMISSION')) fixture_expenses_absent,
true as assertions_passed;
