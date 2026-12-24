-- Explicit rollback test for Phase C, after Phase A/B and this migration.
-- Synthetic users/expense numbers only. Run in a transaction; never COMMIT.
begin;
select set_config('payroll_test.owner',(select jsonb_build_object('sub',a.user_id,'role','authenticated','session_id',s.id)::text
 from private.protected_super_admins a cross join lateral(select id from auth.sessions where user_id=a.user_id and (not_after is null or not_after>now()) order by created_at desc nulls last limit 1)s limit 1),true) is not null;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) values
 ('71baf7bc-384d-4cb1-8ae8-5009ee1f4d11','authenticated','authenticated','payroll-fixture-one@example.invalid',now(),now(),now()),
 ('71baf7bc-384d-4cb1-8ae8-5009ee1f4d12','authenticated','authenticated','payroll-fixture-two@example.invalid',now(),now(),now()),
 ('71baf7bc-384d-4cb1-8ae8-5009ee1f4d13','authenticated','authenticated','payroll-fixture-three@example.invalid',now(),now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('61baf7bc-384d-4cb1-8ae8-5009ee1f4d11','71baf7bc-384d-4cb1-8ae8-5009ee1f4d11',now(),now());

set local role authenticated;
do $$ declare a uuid:='71baf7bc-384d-4cb1-8ae8-5009ee1f4d11';b uuid:='71baf7bc-384d-4cb1-8ae8-5009ee1f4d12';c uuid:='71baf7bc-384d-4cb1-8ae8-5009ee1f4d13';result jsonb;effective text;payroll_id uuid;cur date:=date_trunc('month',now() at time zone 'Asia/Colombo')::date;begin
 perform set_config('request.jwt.claims',current_setting('payroll_test.owner'),true);
 if not public.current_user_is_super_admin() then raise exception 'owner mock unauthorized';end if;
 perform public.crm_setup_employee(a,'Synthetic payroll A','{"expenses":{"view":true,"create":true},"finance":{"view":true}}',100,0);
 perform public.crm_setup_employee(b,'Synthetic payroll B','{}',null,0);
 perform public.crm_setup_employee(c,'Synthetic payroll C','{}',200,25);
 -- Explicitly corrupt ONLY the synthetic C deterministic ID to prove it won't be silently adopted.
 perform public.create_expense_with_fee('PAYROLL-'||c::text||'-'||to_char(cur,'YYYY-MM'),'OPERATIONS','OTHER','Synthetic wrong payroll collision',1,cur,'',false,25);
 result:=public.crm_sync_payroll();
 if coalesce((result->>'created')::int,0)<1 or coalesce((result->>'blocked_plans')::int,0)<1 then raise exception 'sync did not report accrual and conflict';end if;
 select id into payroll_id from public.expenses where expense_number='PAYROLL-'||a::text||'-'||to_char(cur,'YYYY-MM');
 if payroll_id is null or not exists(select 1 from public.expenses where id=payroll_id and amount=100 and transfer_fee=0 and payment_status='UNPAID') then raise exception 'salary accrual is incorrect';end if;
 if not exists(select 1 from public.financial_transactions where source_table='expenses' and source_id=payroll_id and event_type='EXPENSE_ACCRUED' and amount=100 and expense_transfer_fee=0) then raise exception 'accrual ledger incorrect';end if;
 if exists(select 1 from public.financial_transactions where source_id=payroll_id and event_type='EXPENSE_PAID') then raise exception 'scheduler paid salary automatically';end if;
 effective:=public.crm_set_salary_plan(a,150,25);
 if effective<>to_char(cur+interval '1 month','YYYY-MM') then raise exception 'posted current month was changed retroactively';end if;
 perform public.crm_set_employee_active(a,false);
 if exists(select 1 from public.profiles where id=a and is_active) then raise exception 'employee deactivation failed';end if;
 perform public.crm_set_employee_active(a,true);
 -- Explicit salary payment is still allowed for an owner; no background payment.
 perform public.mark_expense_paid(payroll_id);
 if not exists(select 1 from public.expenses where id=payroll_id and payment_status='PAID') then raise exception 'owner salary payment capability broken';end if;
 perform set_config('payroll_test.payroll_a',payroll_id::text,true);
end $$;
reset role;

-- Explicit inactive B plan has a positive month before its pause. No active-only
-- filter may silently skip this already scheduled month, even though B is now inactive.
update public.profiles set is_active=false where id='71baf7bc-384d-4cb1-8ae8-5009ee1f4d12';
insert into public.business_settings(setting_key,setting_value) values
 ('staff_salary_v1:71baf7bc-384d-4cb1-8ae8-5009ee1f4d12',jsonb_build_object('versions',jsonb_build_array(
  jsonb_build_object('month',to_char(now() at time zone 'Asia/Colombo','YYYY-MM'),'amount',120,'fee',25),
  jsonb_build_object('month',to_char((now() at time zone 'Asia/Colombo')+interval '1 month','YYYY-MM'),'amount',null,'fee',0))));
-- Scheduled path actor is explicitly NULL.
select private.crm_run_payroll(null);
do $$ declare cur date:=date_trunc('month',now() at time zone 'Asia/Colombo')::date;a uuid:='71baf7bc-384d-4cb1-8ae8-5009ee1f4d11';b uuid:='71baf7bc-384d-4cb1-8ae8-5009ee1f4d12';c uuid:='71baf7bc-384d-4cb1-8ae8-5009ee1f4d13';begin
 if not exists(select 1 from private.crm_payroll_accruals x join public.expenses e on e.id=x.expense_id where x.employee_id=b and x.month_start=cur and x.planned_amount=120 and e.created_by is null and e.payment_status='UNPAID') then raise exception 'deactivated explicit historical obligation not accrued';end if;
 if (select count(*) from private.crm_payroll_accruals where employee_id=a)<>1 then raise exception 'duplicate or future salary posted';end if;
 if exists(select 1 from private.crm_payroll_accruals where employee_id=c) then raise exception 'conflicting payroll ID silently linked';end if;
 if not exists(select 1 from private.crm_payroll_versions((select setting_value from public.business_settings where setting_key='staff_salary_v1:'||a::text))v where v.month_start=cur and v.amount=100 and v.fee=0) then raise exception 'historic salary plan changed';end if;
 if not exists(select 1 from private.crm_payroll_versions((select setting_value from public.business_settings where setting_key='staff_salary_v1:'||a::text))v where v.month_start=(cur+interval '1 month')::date and v.amount is null) then raise exception 'deactivation pause not preserved';end if;
end $$;

set local role authenticated;
do $$ declare n int;begin
 perform set_config('request.jwt.claims','{"sub":"71baf7bc-384d-4cb1-8ae8-5009ee1f4d11","session_id":"61baf7bc-384d-4cb1-8ae8-5009ee1f4d11","role":"authenticated"}',true);
 begin perform public.crm_sync_payroll();raise exception 'staff payroll sync allowed';exception when insufficient_privilege then null;end;
 begin perform public.crm_set_salary_plan('71baf7bc-384d-4cb1-8ae8-5009ee1f4d11',1,0);raise exception 'staff salary change allowed';exception when insufficient_privilege then null;end;
 if exists(select 1 from public.expenses where id=current_setting('payroll_test.payroll_a')::uuid) then raise exception 'staff payroll data visible';end if;
end $$;
reset role;
rollback;
select not exists(select 1 from auth.users where id in ('71baf7bc-384d-4cb1-8ae8-5009ee1f4d11','71baf7bc-384d-4cb1-8ae8-5009ee1f4d12','71baf7bc-384d-4cb1-8ae8-5009ee1f4d13')) fixture_users_absent,
not exists(select 1 from public.expenses where expense_number like 'PAYROLL-71baf7bc-384d-4cb1-8ae8-5009ee1f4d1%') fixture_expenses_absent,
true as assertions_passed;
