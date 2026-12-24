-- Phase C: structured monthly payroll accruals and atomic owner employee writes.
-- This migration does not create any payroll expenses. The hourly job starts thereafter.
-- Never mark salary paid automatically; the existing CEO-only expense update workflow controls payment.

create table private.crm_payroll_accruals (
  employee_id uuid not null references public.profiles(id) on delete restrict,
  month_start date not null check(extract(day from month_start)=1),
  expense_id uuid not null unique references public.expenses(id) on delete restrict,
  planned_amount numeric(14,2) not null check(planned_amount>0 and planned_amount<1000000000000),
  planned_fee numeric(14,2) not null check(planned_fee in (0,25)),
  linked_at timestamptz not null default now(),
  linked_by uuid,
  primary key(employee_id,month_start)
);
alter table private.crm_payroll_accruals enable row level security;
revoke all on private.crm_payroll_accruals from public,anon,authenticated,service_role;

-- Reserved business-settings namespace cannot be changed by client-side settings writes.
-- Only guarded payroll entrypoints below update the salary plan atomically.
alter policy business_settings_ceo_only on public.business_settings using
 (private.is_vexora_ceo() and left(setting_key,16)<>'staff_salary_v1:')
 with check(private.is_vexora_ceo() and left(setting_key,16)<>'staff_salary_v1:');

create function private.crm_payroll_versions(p_plan jsonb) returns table(month_start date,amount numeric,fee numeric)
language plpgsql immutable security invoker set search_path=''
as $$ declare v jsonb; m text; seen text[]:='{}'; begin
 if p_plan is null then return;end if;
 if jsonb_typeof(p_plan) is distinct from 'object' or jsonb_typeof(p_plan->'versions') is distinct from 'array'
    or jsonb_array_length(p_plan->'versions')>1200 then raise exception 'Invalid saved payroll plan' using errcode='22023';end if;
 for v in select value from jsonb_array_elements(p_plan->'versions') loop
   if jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(v->'month') is distinct from 'string' or not(v?'amount')
     or jsonb_typeof(v->'fee') is distinct from 'number' then raise exception 'Invalid saved payroll version' using errcode='22023';end if;
   m:=v->>'month';
   if m !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' and m !~ '^21[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'Invalid payroll month' using errcode='22023';end if;
   if m<'2026-12' or m>'2199-12' or m=any(seen) then raise exception 'Invalid or duplicate payroll month' using errcode='22023';end if;
   seen:=array_append(seen,m);
   month_start:=(m||'-01')::date;
   fee:=(v->>'fee')::numeric;
   if fee not in (0,25) then raise exception 'Invalid payroll transfer fee' using errcode='22023';end if;
   if jsonb_typeof(v->'amount')='null' then amount:=null;
   elsif jsonb_typeof(v->'amount')='number' then
     amount:=(v->>'amount')::numeric;
     if amount<=0 or amount>=1000000000000 or amount<>round(amount,2) then raise exception 'Invalid payroll amount' using errcode='22023';end if;
   else raise exception 'Invalid payroll amount' using errcode='22023';end if;
   return next;
 end loop;
end $$;
revoke all on function private.crm_payroll_versions(jsonb) from public,anon,authenticated,service_role;

-- Resolve a previously accrued month. A deterministic number is never accepted on its own.
-- Existing linked records keep their original planned amount/fee even if an owner later
-- legitimately corrects the expense. Historical plan drift is detected, never silently rewritten.
create function private.crm_payroll_resolve(p_employee_id uuid,p_month date,p_amount numeric,p_fee numeric,p_actor uuid)
returns uuid language plpgsql security definer set search_path=''
as $$ declare linked private.crm_payroll_accruals%rowtype;e public.expenses%rowtype;num text:='PAYROLL-'||p_employee_id::text||'-'||to_char(p_month,'YYYY-MM');
begin
 select * into linked from private.crm_payroll_accruals a where a.employee_id=p_employee_id and a.month_start=p_month for update;
 if found then
   if linked.planned_amount is distinct from p_amount or linked.planned_fee is distinct from p_fee
     or not exists(select 1 from public.expenses x where x.id=linked.expense_id and x.expense_number=num)
   then raise exception 'Existing payroll association conflicts with its saved plan' using errcode='23514';end if;
   return linked.expense_id;
 end if;
 select * into e from public.expenses x where x.expense_number=num for update;
 if not found then return null;end if;
 if e.expense_date<>p_month or e.category<>'OPERATIONS' or e.division<>'OTHER'
    or e.description<>'Staff salary · '||to_char(p_month,'YYYY-MM') or e.amount<>p_amount or e.transfer_fee<>p_fee
    or e.currency_code<>'LKR' or e.product_id is not null or e.payment_status not in ('UNPAID','PAID')
    or not exists(select 1 from public.financial_transactions t where t.event_key='EXPENSE_ACCRUED:'||e.id::text
      and t.source_table='expenses' and t.source_id=e.id and t.event_type='EXPENSE_ACCRUED'
      and t.direction='OUT' and t.currency_code='LKR' and t.amount=p_amount and t.occurred_on=p_month
      and coalesce(t.expense_transfer_fee,25)=p_fee)
    or (e.payment_status='PAID' and not exists(select 1 from public.financial_transactions t
      where t.event_key='EXPENSE_PAID:'||e.id::text and t.source_table='expenses' and t.source_id=e.id
      and t.event_type='EXPENSE_PAID' and t.direction='OUT' and t.currency_code='LKR' and t.amount=p_amount
      and coalesce(t.expense_transfer_fee,25)=p_fee))
    or (e.payment_status='UNPAID' and exists(select 1 from public.financial_transactions t where t.source_table='expenses'
      and t.source_id=e.id and t.event_type='EXPENSE_PAID'))
 then raise exception 'Existing payroll number requires Super Admin reconciliation' using errcode='23514';end if;
 insert into private.crm_payroll_accruals(employee_id,month_start,expense_id,planned_amount,planned_fee,linked_by)
 values(p_employee_id,p_month,e.id,p_amount,p_fee,p_actor);
 return e.id;
end $$;
revoke all on function private.crm_payroll_resolve(uuid,date,numeric,numeric,uuid) from public,anon,authenticated,service_role;

-- All payroll plan changes and accruals serialize on this advisory lock.
create function private.crm_payroll_save(p_employee_id uuid,p_amount numeric,p_fee numeric,p_allow_inactive boolean default false)
returns date language plpgsql security definer set search_path=''
as $$ declare
 actor uuid:=auth.uid();target public.profiles%rowtype;plan jsonb;effective date;current_month date:=date_trunc('month',now() at time zone 'Asia/Colombo')::date;
 prior record;posted uuid;num text;versions jsonb;old_first date;
begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 if p_fee is null or p_fee not in (0,25) or (p_amount is not null and
   (p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount>=1000000000000 or p_amount<>round(p_amount,2)))
 then raise exception 'Invalid salary amount or transfer fee' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('vexora-crm-payroll',0));
 select * into target from public.profiles p where p.id=p_employee_id and p.role='ADMIN' for update;
 if not found then raise exception 'Employee not found' using errcode='22023';end if;
 if not target.is_active and p_amount is not null and not p_allow_inactive then
   raise exception 'Activate the employee before assigning salary' using errcode='42501';
 end if;
 select setting_value into plan from public.business_settings s where s.setting_key='staff_salary_v1:'||p_employee_id::text for update;
 -- Validate every historical version before changing a plan.
 select min(v.month_start) into old_first from private.crm_payroll_versions(plan)v;
 select * into prior from private.crm_payroll_versions(plan)v where v.month_start<=current_month order by v.month_start desc limit 1;
 num:='PAYROLL-'||p_employee_id::text||'-'||to_char(current_month,'YYYY-MM');
 if exists(select 1 from private.crm_payroll_accruals a where a.employee_id=p_employee_id and a.month_start=current_month)
    or exists(select 1 from public.expenses e where e.expense_number=num)
 then
   if prior.amount is null then raise exception 'Posted payroll has no matching saved version' using errcode='23514';end if;
   posted:=private.crm_payroll_resolve(p_employee_id,current_month,prior.amount,prior.fee,actor);
   if posted is null then raise exception 'Posted payroll could not be reconciled' using errcode='23514';end if;
 end if;
 effective:=case when posted is not null then (current_month+interval '1 month')::date else current_month end;
 select coalesce(jsonb_agg(jsonb_build_object('month',to_char(v.month_start,'YYYY-MM'),'amount',v.amount,'fee',v.fee) order by v.month_start),'[]'::jsonb)
 into versions from private.crm_payroll_versions(plan)v where v.month_start<effective;
 versions:=versions||jsonb_build_array(jsonb_build_object('month',to_char(effective,'YYYY-MM'),'amount',p_amount,'fee',case when p_amount is null then 0 else p_fee end));
 insert into public.business_settings(setting_key,setting_value,updated_by,updated_at)
 values('staff_salary_v1:'||p_employee_id::text,jsonb_build_object('versions',versions),actor,now())
 on conflict(setting_key) do update set setting_value=excluded.setting_value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(actor,case when p_amount is null then 'SALARY_PAUSED' else 'SALARY_ASSIGNED' end,'ADMIN MANAGEMENT',p_employee_id,jsonb_build_object('effective_month',to_char(effective,'YYYY-MM')));
 return effective;
end $$;
revoke all on function private.crm_payroll_save(uuid,numeric,numeric,boolean) from public,anon,authenticated,service_role;

create function private.crm_set_salary_plan(p_employee_id uuid,p_amount numeric,p_fee numeric) returns text
language sql security definer set search_path='' as $$ select to_char(private.crm_payroll_save(p_employee_id,p_amount,p_fee,false),'YYYY-MM'); $$;
create function public.crm_set_salary_plan(p_employee_id uuid,p_amount numeric,p_fee numeric) returns text
language sql security invoker set search_path='' as $$ select private.crm_set_salary_plan(p_employee_id,p_amount,p_fee); $$;
revoke all on function private.crm_set_salary_plan(uuid,numeric,numeric),public.crm_set_salary_plan(uuid,numeric,numeric) from public,anon,authenticated;
grant execute on function private.crm_set_salary_plan(uuid,numeric,numeric),public.crm_set_salary_plan(uuid,numeric,numeric) to authenticated;

-- Deactivation records a pause within the same transaction. Past earned obligations
-- remain due; an unposted current month is paused under the existing versioning policy.
-- Reactivation does NOT restart a paused salary automatically.
create function private.crm_set_employee_active(p_employee_id uuid,p_is_active boolean) returns void
language plpgsql security definer set search_path=''
as $$ declare actor uuid:=auth.uid();target public.profiles%rowtype;plan jsonb;last_version record;begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 if p_is_active is null then raise exception 'Active status is required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('vexora-crm-payroll',0));
 select * into target from public.profiles p where p.id=p_employee_id and p.role='ADMIN' for update;
 if not found then raise exception 'Employee not found' using errcode='22023';end if;
 if target.is_active=p_is_active then return;end if;
 if not p_is_active then
   select setting_value into plan from public.business_settings where setting_key='staff_salary_v1:'||p_employee_id::text for update;
   select * into last_version from private.crm_payroll_versions(plan)v order by v.month_start desc limit 1;
   if last_version.amount is not null or exists (select 1 from private.crm_payroll_versions(plan)v where v.month_start>=date_trunc('month',now() at time zone 'Asia/Colombo')::date and v.amount is not null) then perform private.crm_payroll_save(p_employee_id,null,0,true);end if;
 end if;
 update public.profiles set is_active=p_is_active,updated_at=now() where id=p_employee_id and role='ADMIN';
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(actor,case when p_is_active then 'ADMIN_ACTIVATED' else 'ADMIN_DEACTIVATED' end,'ADMIN MANAGEMENT',p_employee_id,'{}');
end $$;
create function public.crm_set_employee_active(p_employee_id uuid,p_is_active boolean) returns void
language sql security invoker set search_path='' as $$ select private.crm_set_employee_active(p_employee_id,p_is_active); $$;
revoke all on function private.crm_set_employee_active(uuid,boolean),public.crm_set_employee_active(uuid,boolean) from public,anon,authenticated;
grant execute on function private.crm_set_employee_active(uuid,boolean),public.crm_set_employee_active(uuid,boolean) to authenticated;

-- One shared automatic/manual accrual implementation. No caller may pass an arbitrary
-- actor or salary amount to this private worker. Cron passes NULL (system action).
create function private.crm_run_payroll(p_actor uuid) returns jsonb
language plpgsql security definer set search_path=''
as $$ declare
 current_month date:=date_trunc('month',now() at time zone 'Asia/Colombo')::date;
 employee record;first_month date;last_version record;due_month date;version record;e_id uuid;
 employee_created int;created int:=0;blocked int:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('vexora-crm-payroll',0));
 for employee in select p.id,p.is_active,s.setting_value from public.profiles p
   join public.business_settings s on s.setting_key='staff_salary_v1:'||p.id::text
   where p.role='ADMIN' order by p.id
 loop
   employee_created:=0;
   begin
     select min(v.month_start) into first_month from private.crm_payroll_versions(employee.setting_value)v;
     select * into last_version from private.crm_payroll_versions(employee.setting_value)v order by v.month_start desc limit 1;
     if first_month is null then continue;end if;
     -- An inactive legacy plan without an explicit effective pause is ambiguous.
     -- Do not infer a termination month or manufacture obligations.
     if not employee.is_active and (last_version.amount is not null or last_version.month_start>(current_month+interval '1 month')::date) then
       raise exception 'Inactive payroll plan needs an explicit pause' using errcode='23514';
     end if;
     for due_month in select d::date from generate_series(first_month,current_month,interval '1 month')d loop
       select * into version from private.crm_payroll_versions(employee.setting_value)v
        where v.month_start<=due_month order by v.month_start desc limit 1;
       if version.amount is null then continue;end if;
       e_id:=private.crm_payroll_resolve(employee.id,due_month,version.amount,version.fee,p_actor);
       if e_id is not null then continue;end if;
       insert into public.expenses(expense_number,expense_date,category,division,description,vendor,payment_method,amount,currency_code,payment_status,transfer_fee,created_by)
       values('PAYROLL-'||employee.id::text||'-'||to_char(due_month,'YYYY-MM'),due_month,'OPERATIONS','OTHER',
         'Staff salary · '||to_char(due_month,'YYYY-MM'),null,'OTHER',version.amount,'LKR','UNPAID',version.fee,p_actor)
       returning id into e_id;
       insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
       values('EXPENSE_ACCRUED:'||e_id::text,'EXPENSE_ACCRUED','OUT',version.amount,'LKR',due_month,'expenses',e_id,
         'Staff salary · '||to_char(due_month,'YYYY-MM'),p_actor);
       insert into private.crm_payroll_accruals(employee_id,month_start,expense_id,planned_amount,planned_fee,linked_by)
       values(employee.id,due_month,e_id,version.amount,version.fee,p_actor);
       employee_created:=employee_created+1;
     end loop;
     created:=created+employee_created;
   exception when others then
     -- Roll back this employee's entire accrual batch; continue independent plans.
     -- Never log SQL error details, employees, or salary amounts.
     blocked:=blocked+1;
   end;
 end loop;
 if blocked>0 then raise warning 'Payroll reconciliation required for % plan(s)',blocked;end if;
 return jsonb_build_object('created',created,'blocked_plans',blocked);
end $$;
revoke all on function private.crm_run_payroll(uuid) from public,anon,authenticated,service_role;

create function private.crm_sync_payroll() returns jsonb
language plpgsql security definer set search_path=''
as $$ begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 return private.crm_run_payroll(auth.uid());
end $$;
create function public.crm_sync_payroll() returns jsonb
language sql security invoker set search_path='' as $$ select private.crm_sync_payroll(); $$;
revoke all on function private.crm_sync_payroll(),public.crm_sync_payroll() from public,anon,authenticated;
grant execute on function private.crm_sync_payroll(),public.crm_sync_payroll() to authenticated;

-- Sanitize permissions in the database as well as the Edge function.
create function private.crm_sanitize_staff_permissions(p_permissions jsonb) returns jsonb
language plpgsql immutable security invoker set search_path=''
as $$ declare m text;a text;v jsonb;result jsonb:='{}';begin
 if jsonb_typeof(p_permissions) is distinct from 'object' then raise exception 'Invalid permissions' using errcode='22023';end if;
 foreach m in array array['dashboard','sales_orders','customers','canva_customers','products','vpn_subscriptions','finance','expenses','analytics','activity_logs'] loop
  v:='{}';
  foreach a in array array['view','create','update','delete'] loop
   v:=v||jsonb_build_object(a,coalesce(p_permissions->m->a='true'::jsonb,false));
  end loop;
  if m='sales_orders' then v:=v||'{"update":false,"delete":false}'::jsonb;end if;
  if m in ('dashboard','analytics','activity_logs') then v:=v||'{"create":false,"update":false,"delete":false}'::jsonb;end if;
  if m='activity_logs' then v:=v||'{"view":false}'::jsonb;end if;
  if (v->>'create')::boolean or (v->>'update')::boolean or (v->>'delete')::boolean then v:=v||'{"view":true}'::jsonb;end if;
  result:=result||jsonb_build_object(m,v);
 end loop;
 return result;
end $$;
revoke all on function private.crm_sanitize_staff_permissions(jsonb) from public,anon,authenticated,service_role;

-- Create a profile, permissions, optional salary plan, and audit record in one DB
-- transaction AFTER the Auth user is created; the Edge compensates Auth on DB error.
create function private.crm_setup_employee(p_employee_id uuid,p_display_name text,p_permissions jsonb,p_amount numeric,p_fee numeric)
returns void language plpgsql security definer set search_path=''
as $$ declare actor uuid:=auth.uid();permissions jsonb;begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 100 then raise exception 'Invalid employee name' using errcode='22023';end if;
 if not exists(select 1 from auth.users u where u.id=p_employee_id and u.email_confirmed_at is not null)
   or exists(select 1 from private.protected_super_admins a where a.user_id=p_employee_id) then raise exception 'Invalid employee account' using errcode='22023';end if;
 permissions:=private.crm_sanitize_staff_permissions(p_permissions);
 perform pg_advisory_xact_lock(hashtextextended('vexora-crm-payroll',0));
 insert into public.profiles(id,display_name,role,is_active) values(p_employee_id,btrim(p_display_name),'ADMIN',true);
 insert into public.admin_permissions(user_id,permissions,updated_by) values(p_employee_id,permissions,actor);
 if p_amount is not null then perform private.crm_payroll_save(p_employee_id,p_amount,p_fee,false);end if;
 insert into public.activity_logs(actor_id,action,module,record_id,details) values(actor,'ADMIN_CREATED','ADMIN MANAGEMENT',p_employee_id,'{}');
end $$;
create function public.crm_setup_employee(p_employee_id uuid,p_display_name text,p_permissions jsonb,p_amount numeric,p_fee numeric)
returns void language sql security invoker set search_path='' as $$ select private.crm_setup_employee(p_employee_id,p_display_name,p_permissions,p_amount,p_fee); $$;
revoke all on function private.crm_setup_employee(uuid,text,jsonb,numeric,numeric),public.crm_setup_employee(uuid,text,jsonb,numeric,numeric) from public,anon,authenticated;
grant execute on function private.crm_setup_employee(uuid,text,jsonb,numeric,numeric),public.crm_setup_employee(uuid,text,jsonb,numeric,numeric) to authenticated;

create function private.crm_set_employee_permissions(p_employee_id uuid,p_permissions jsonb) returns void
language plpgsql security definer set search_path=''
as $$ declare actor uuid:=auth.uid();permissions jsonb;begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 perform 1 from public.profiles p where p.id=p_employee_id and p.role='ADMIN' for update;
 if not found then raise exception 'Employee not found' using errcode='22023';end if;
 permissions:=private.crm_sanitize_staff_permissions(p_permissions);
 insert into public.admin_permissions(user_id,permissions,updated_by,updated_at)
 values(p_employee_id,permissions,actor,now())
 on conflict(user_id) do update set permissions=excluded.permissions,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 insert into public.activity_logs(actor_id,action,module,record_id,details) values(actor,'ADMIN_PERMISSIONS_UPDATED','ADMIN MANAGEMENT',p_employee_id,'{}');
end $$;
create function public.crm_set_employee_permissions(p_employee_id uuid,p_permissions jsonb) returns void
language sql security invoker set search_path='' as $$ select private.crm_set_employee_permissions(p_employee_id,p_permissions); $$;
revoke all on function private.crm_set_employee_permissions(uuid,jsonb),public.crm_set_employee_permissions(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.crm_set_employee_permissions(uuid,jsonb),public.crm_set_employee_permissions(uuid,jsonb) to authenticated;

create function private.crm_set_employee_name(p_employee_id uuid,p_display_name text,p_email_changed boolean) returns void
language plpgsql security definer set search_path=''
as $$ declare actor uuid:=auth.uid();old_name text;begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 100 then raise exception 'Invalid employee name' using errcode='22023';end if;
 select display_name into old_name from public.profiles where id=p_employee_id and role='ADMIN' for update;
 if not found then raise exception 'Employee not found' using errcode='22023';end if;
 if old_name is distinct from btrim(p_display_name) then update public.profiles set display_name=btrim(p_display_name),updated_at=now() where id=p_employee_id;end if;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(actor,'EMPLOYEE_DETAILS_UPDATED','ADMIN MANAGEMENT',p_employee_id,jsonb_build_object('name_changed',old_name is distinct from btrim(p_display_name),'email_change_reported',coalesce(p_email_changed,false)));
end $$;
create function public.crm_set_employee_name(p_employee_id uuid,p_display_name text,p_email_changed boolean) returns void
language sql security invoker set search_path='' as $$ select private.crm_set_employee_name(p_employee_id,p_display_name,p_email_changed); $$;
revoke all on function private.crm_set_employee_name(uuid,text,boolean),public.crm_set_employee_name(uuid,text,boolean) from public,anon,authenticated;
grant execute on function private.crm_set_employee_name(uuid,text,boolean),public.crm_set_employee_name(uuid,text,boolean) to authenticated;

-- Only actual protected active owner identities appear in the owner roster.
create function private.crm_super_admin_roster() returns table(user_id uuid,display_name text,role text)
language plpgsql stable security definer set search_path=''
as $$ begin
 if not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query select p.id,p.display_name,p.role from private.protected_super_admins a
 join public.profiles p on p.id=a.user_id where p.role='CEO' and p.is_active order by p.display_name,p.id;
end $$;
create function public.crm_super_admin_roster() returns table(user_id uuid,display_name text,role text)
language sql stable security invoker set search_path='' as $$ select * from private.crm_super_admin_roster(); $$;
revoke all on function private.crm_super_admin_roster(),public.crm_super_admin_roster() from public,anon,authenticated;
grant execute on function private.crm_super_admin_roster(),public.crm_super_admin_roster() to authenticated;

-- Retain CEO read access to salary plan settings while preventing arbitrary client writes.
-- PostgreSQL permissive policies OR together; the all-policy above denies salary namespace for writes.
create policy business_settings_salary_ceo_read on public.business_settings for select to authenticated
using (private.is_vexora_ceo() and left(setting_key,16)='staff_salary_v1:');

-- Execute only after deployment; no initial accrual in the migration itself.
select cron.schedule('vexora-crm-payroll-accrual','15 * * * *',$$ select private.crm_run_payroll(null) $$);
notify pgrst,'reload schema';
