-- Synthetic-only rollback tests. If appended after migration, remove this BEGIN
-- and retain the terminal ROLLBACK. No real rows survive or are modified.
begin;
create temporary table phase_2b_before on commit drop as
select coalesce(sum(total_events),0) events,coalesce(sum(customers_created+orders_created+expenses_created+subscriptions_created+products_created),0) entries from private.crm_staff_monthly_activity;
create temporary table phase_2b_dates on commit drop as
select (date_trunc('month',now() at time zone 'Asia/Colombo')-interval '1 month')::date day2,
       (date_trunc('month',now() at time zone 'Asia/Colombo')-interval '1 month 1 day')::date day1;
-- No historical daily rows are seeded by the migration.
do $$begin
 if exists(select 1 from private.crm_staff_daily_activity) then raise exception 'Daily rollup unexpectedly backfilled';end if;
end$$;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
values('e3117a17-0a8b-4370-a012-000000000001','authenticated','authenticated','daily-owner-fixture@example.invalid',now(),now(),now()),
('e3117a17-0a8b-4370-a012-000000000002','authenticated','authenticated','daily-staff-fixture@example.invalid',now(),now(),now());
insert into public.profiles(id,display_name,role,is_active) values
('e3117a17-0a8b-4370-a012-000000000001','Daily test owner','CEO',true),
('e3117a17-0a8b-4370-a012-000000000002','Daily test staff','ADMIN',true);
insert into private.protected_super_admins(user_id) values('e3117a17-0a8b-4370-a012-000000000001');
insert into auth.sessions(id,user_id,aal,created_at,updated_at) values
('e3117a17-0a8b-4370-a012-000000000011','e3117a17-0a8b-4370-a012-000000000001','aal1',now(),now()),
('e3117a17-0a8b-4370-a012-000000000012','e3117a17-0a8b-4370-a012-000000000002','aal1',now(),now());
-- Simulate prospective cutover before a month boundary without supplying real historical values.
update private.crm_staff_daily_coverage set started_at=(select (day1+time '12:00') at time zone 'Asia/Colombo' from phase_2b_dates);
insert into public.activity_logs(actor_id,action,module,details,created_at)
select 'e3117a17-0a8b-4370-a012-000000000001'::uuid,'INSERT','CUSTOMERS','{}'::jsonb,(day1+time '23:59:59') at time zone 'Asia/Colombo' from phase_2b_dates union all
select 'e3117a17-0a8b-4370-a012-000000000001','UPDATE','CUSTOMERS','{}'::jsonb,(day2+time '00:00:00') at time zone 'Asia/Colombo' from phase_2b_dates union all
select 'e3117a17-0a8b-4370-a012-000000000001','INSERT','ORDERS','{}'::jsonb,(day2+time '00:00:01') at time zone 'Asia/Colombo' from phase_2b_dates union all
select null,'CREATE','ORDERS','{}'::jsonb,(day2+time '00:00:02') at time zone 'Asia/Colombo' from phase_2b_dates;
-- Confirm total once per captured event, no double counting primary report events.
do $$begin
 if (select sum(total_events) from private.crm_staff_monthly_activity)<>(select events+4 from phase_2b_before) then raise exception 'Monthly event totals changed unexpectedly';end if;
 if (select sum(customers_created+orders_created+expenses_created+subscriptions_created+products_created) from private.crm_staff_monthly_activity)<>(select entries+2 from phase_2b_before) then raise exception 'Monthly primary entries incorrect';end if;
 if (select count(*) from private.crm_staff_daily_activity)<>3 then raise exception 'Daily buckets incorrect';end if;
 if (select sum(total_events) from private.crm_staff_daily_activity)<>4 then raise exception 'Daily event total incorrect';end if;
 if (select sum(customers_created+orders_created+expenses_created+subscriptions_created+products_created) from private.crm_staff_daily_activity)<>2 then raise exception 'Daily primary entries incorrect';end if;
 if (select total_events from private.crm_staff_daily_activity where actor_id='e3117a17-0a8b-4370-a012-000000000001' and business_day=(select day1 from phase_2b_dates))<>1 then raise exception 'Colombo day 1 incorrect';end if;
 if (select total_events from private.crm_staff_daily_activity where actor_id='e3117a17-0a8b-4370-a012-000000000001' and business_day=(select day2 from phase_2b_dates))<>2 then raise exception 'Colombo day 2 incorrect';end if;
end$$;
-- Run existing retention inside rollback and prove rollups survive raw prune.
select private.crm_prune_activity_log();
do $$begin
 if (select count(*) from public.activity_logs)>50 then raise exception 'Raw retention broken';end if;
 if (select sum(total_events) from private.crm_staff_daily_activity)<>4 then raise exception 'Daily rollup pruned';end if;
 if (select sum(total_events) from private.crm_staff_monthly_activity)<>(select events+4 from phase_2b_before) then raise exception 'Monthly rollup pruned';end if;
end$$;
select set_config('phase2b.day1',(select day1::text from phase_2b_dates),true),set_config('phase2b.day2',(select day2::text from phase_2b_dates),true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"e3117a17-0a8b-4370-a012-000000000001","role":"authenticated","session_id":"e3117a17-0a8b-4370-a012-000000000011","aal":"aal1"}',true);
do $$declare r jsonb;d1 date:=current_setting('phase2b.day1')::date;d2 date:=current_setting('phase2b.day2')::date;begin
 r:=public.crm_staff_performance_daily(d1,d2);
 if jsonb_array_length(r->'rows')<>3 or r->>'first_tracked_day'<>d1::text then raise exception 'CEO daily RPC mismatch';end if;
 r:=public.crm_staff_performance_daily(d1-2,d1-1);
 if jsonb_array_length(r->'rows')<>0 then raise exception 'Precoverage dates fabricated';end if;
 begin perform public.crm_staff_performance_daily(d1,d1+366);raise exception 'Invalid range allowed';exception when sqlstate '22023' then null;end;
end$$;
select set_config('request.jwt.claims','{"sub":"e3117a17-0a8b-4370-a012-000000000002","role":"authenticated","session_id":"e3117a17-0a8b-4370-a012-000000000012","aal":"aal1"}',true);
do $$begin
 begin perform public.crm_staff_performance_daily(current_date,current_date);raise exception 'Staff could read performance';exception when insufficient_privilege then null;end;
 if has_table_privilege('authenticated','private.crm_staff_daily_activity','select') then raise exception 'Private daily table exposed';end if;
end$$;
reset role;
do $$begin
 if has_function_privilege('anon','public.crm_staff_performance_daily(date,date)','execute') then raise exception 'Anon RPC exposed';end if;
end$$;
rollback;
select count(*)=0 as fixture_removed from auth.users where id in ('e3117a17-0a8b-4370-a012-000000000001','e3117a17-0a8b-4370-a012-000000000002');
