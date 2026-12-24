-- Prospective daily rollups; the 50 retained raw events cannot reconstruct history.
create table private.crm_staff_daily_coverage (
  singleton boolean primary key default true check(singleton),
  started_at timestamptz not null
);
alter table private.crm_staff_daily_coverage enable row level security;
revoke all on private.crm_staff_daily_coverage from public,anon,authenticated,service_role;
create table private.crm_staff_daily_activity (
  business_day date not null,
  actor_id uuid,
  actor_name text,
  total_events bigint not null check(total_events>=0),
  customers_created bigint not null check(customers_created>=0),
  orders_created bigint not null check(orders_created>=0),
  expenses_created bigint not null check(expenses_created>=0),
  subscriptions_created bigint not null check(subscriptions_created>=0),
  products_created bigint not null check(products_created>=0),
  unique nulls not distinct(business_day,actor_id)
);
alter table private.crm_staff_daily_activity enable row level security;
revoke all on private.crm_staff_daily_activity from public,anon,authenticated,service_role;

-- Block audit writers until the coverage marker and existing trigger replacement
-- become visible atomically. No backfill is done, including the retained 50 events.
lock table public.activity_logs in share row exclusive mode;
insert into private.crm_staff_daily_coverage(singleton,started_at) values(true,clock_timestamp());
create or replace function private.crm_accumulate_staff_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
 v_name text;
 v_day date:=(new.created_at at time zone 'Asia/Colombo')::date;
 v_start_day date;
 v_customer bigint:=case when new.action='INSERT' and new.module='CUSTOMERS' then 1 else 0 end;
 v_order bigint:=case when new.action='INSERT' and new.module='ORDERS' then 1 else 0 end;
 v_expense bigint:=case when new.action='INSERT' and new.module='EXPENSES' then 1 else 0 end;
 v_subscription bigint:=case when new.action='INSERT' and new.module='SUBSCRIPTIONS' then 1 else 0 end;
 v_product bigint:=case when new.action='INSERT' and new.module='PRODUCTS' then 1 else 0 end;
begin
 select p.display_name into v_name from public.profiles p where p.id=new.actor_id;
 insert into private.crm_staff_monthly_activity as ag
 (month_start,actor_id,actor_name,total_events,customers_created,orders_created,expenses_created,subscriptions_created,products_created)
 values(date_trunc('month',v_day)::date,new.actor_id,v_name,1,v_customer,v_order,v_expense,v_subscription,v_product)
 on conflict(month_start,actor_id) do update set
   actor_name=coalesce(excluded.actor_name,ag.actor_name),
   total_events=ag.total_events+excluded.total_events,
   customers_created=ag.customers_created+excluded.customers_created,
   orders_created=ag.orders_created+excluded.orders_created,
   expenses_created=ag.expenses_created+excluded.expenses_created,
   subscriptions_created=ag.subscriptions_created+excluded.subscriptions_created,
   products_created=ag.products_created+excluded.products_created;
 select (started_at at time zone 'Asia/Colombo')::date into strict v_start_day
 from private.crm_staff_daily_coverage where singleton;
 -- The trigger only sees newly inserted audit events, never past retained rows.
 -- A transaction started before cutover but committed after it may have an
 -- earlier timestamp on the cutover day; count it as newly captured activity.
 if v_day>=v_start_day then
  insert into private.crm_staff_daily_activity as ag
  (business_day,actor_id,actor_name,total_events,customers_created,orders_created,expenses_created,subscriptions_created,products_created)
  values(v_day,new.actor_id,v_name,1,v_customer,v_order,v_expense,v_subscription,v_product)
  on conflict(business_day,actor_id) do update set
   actor_name=coalesce(excluded.actor_name,ag.actor_name),
   total_events=ag.total_events+excluded.total_events,
   customers_created=ag.customers_created+excluded.customers_created,
   orders_created=ag.orders_created+excluded.orders_created,
   expenses_created=ag.expenses_created+excluded.expenses_created,
   subscriptions_created=ag.subscriptions_created+excluded.subscriptions_created,
   products_created=ag.products_created+excluded.products_created;
 end if;
 return new;
end
$$;
create or replace function private.crm_staff_performance_daily(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_today date:=(now() at time zone 'Asia/Colombo')::date;v_started timestamptz;v_first date;v_rows jsonb;
begin
 if not private.is_vexora_ceo() then raise exception using errcode='42501',message='Staff performance is restricted to Super Admins';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to>v_today or p_to-p_from>365 then
   raise exception using errcode='22023',message='Select an ordered date range of at most 366 days through today';
 end if;
 select started_at into strict v_started from private.crm_staff_daily_coverage where singleton;
 v_first:=(v_started at time zone 'Asia/Colombo')::date;
 select coalesce(jsonb_agg(jsonb_build_object(
 'day_key',to_char(a.business_day,'YYYY-MM-DD'),'actor_id',a.actor_id,
 'display_name',coalesce(nullif(p.display_name,''),nullif(a.actor_name,''),case when a.actor_id is null then 'Unknown actor' else 'Unknown account' end),
 'total_events',a.total_events,'new_entries',a.customers_created+a.orders_created+a.expenses_created+a.subscriptions_created+a.products_created,
 'customers_created',a.customers_created,'orders_created',a.orders_created,'expenses_created',a.expenses_created,'subscriptions_created',a.subscriptions_created,'products_created',a.products_created
 ) order by a.business_day,a.actor_id nulls last),'[]'::jsonb) into v_rows
 from private.crm_staff_daily_activity a left join public.profiles p on p.id=a.actor_id
 where a.business_day between greatest(p_from,v_first) and p_to;
 return jsonb_build_object('coverage_started_at',v_started,'first_tracked_day',to_char(v_first,'YYYY-MM-DD'),
 'business_today',to_char(v_today,'YYYY-MM-DD'),'rows',v_rows);
end
$$;
create or replace function public.crm_staff_performance_daily(p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path=''
as $$select private.crm_staff_performance_daily(p_from,p_to)$$;
revoke all on function private.crm_staff_performance_daily(date,date) from public,anon,authenticated;
revoke all on function public.crm_staff_performance_daily(date,date) from public,anon,authenticated;
grant execute on function private.crm_staff_performance_daily(date,date) to authenticated;
grant execute on function public.crm_staff_performance_daily(date,date) to authenticated;
comment on table private.crm_staff_daily_activity is 'Prospective Colombo business-day aggregate of each newly captured audit event; no reconstruction from retained raw logs.';
comment on table private.crm_staff_daily_coverage is 'First capture timestamp; its Colombo date is partial. Dates preceding it are unavailable.';
