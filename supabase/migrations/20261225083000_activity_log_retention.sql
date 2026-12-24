-- Keep only the newest 50 activity events, without losing customer attribution.
-- Backfill and trigger installation occur before the first prune in one transaction.
-- Lock customer writes while the provenance snapshot is taken.
lock table public.customers in share row exclusive mode;
-- Balance aggregate seed against future writes: no audit insert can slip between seed and trigger.
lock table public.activity_logs in share row exclusive mode;

create table private.crm_customer_provenance (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  created_actor_id uuid,
  created_actor_name text,
  created_at timestamptz not null,
  edited_actor_id uuid,
  edited_actor_name text,
  last_edited_at timestamptz
);
alter table private.crm_customer_provenance enable row level security;
revoke all on private.crm_customer_provenance from public, anon, authenticated, service_role;

-- Historical values come from existing audit records, never invented.
-- Use the recorded creator field only when an INSERT audit row is absent and its actor
-- resolves to a real profile. An explicit unknown audit actor remains unknown.
insert into private.crm_customer_provenance(customer_id,created_actor_id,created_actor_name,created_at,edited_actor_id,edited_actor_name,last_edited_at)
select c.id,
  case when ins.id is not null then ins.actor_id when cp.id is not null then c.created_by end,
  cp.display_name,
  coalesce(ins.created_at,c.created_at),
  upd.actor_id,
  ep.display_name,
  case when upd.id is not null then upd.created_at when c.updated_at>c.created_at then c.updated_at end
from public.customers c
left join lateral (
  select a.id,a.actor_id,a.created_at from public.activity_logs a
  where a.module='CUSTOMERS' and a.action='INSERT' and a.record_id=c.id
  order by a.created_at desc,a.id desc limit 1
) ins on true
left join lateral (
  select a.id,a.actor_id,a.created_at from public.activity_logs a
  where a.module='CUSTOMERS' and a.action='UPDATE' and a.record_id=c.id
  order by a.created_at desc,a.id desc limit 1
) upd on true
left join public.profiles cp on cp.id=(case when ins.id is not null then ins.actor_id else c.created_by end)
left join public.profiles ep on ep.id=upd.actor_id;

do $$ begin
 if (select count(*) from private.crm_customer_provenance)<>(select count(*) from public.customers) then
  raise exception 'Customer attribution backfill incomplete; audit prune cancelled';
 end if;
end $$;

create function private.crm_capture_customer_provenance() returns trigger
language plpgsql security definer set search_path=''
as $$ declare v_actor uuid:=auth.uid(); v_name text; begin
 select p.display_name into v_name from public.profiles p where p.id=v_actor;
 if tg_op='INSERT' then
   insert into private.crm_customer_provenance(customer_id,created_actor_id,created_actor_name,created_at)
     values(new.id,v_actor,v_name,clock_timestamp());
 elsif tg_op='UPDATE' then
   update private.crm_customer_provenance set edited_actor_id=v_actor,
     edited_actor_name=v_name,last_edited_at=clock_timestamp()
   where customer_id=new.id;
   if not found then raise exception 'Customer provenance missing';end if;
 end if;
 return new;
end $$;
revoke all on function private.crm_capture_customer_provenance() from public,anon,authenticated,service_role;
create trigger crm_capture_customer_provenance after insert or update on public.customers
for each row execute function private.crm_capture_customer_provenance();

-- CEO-only, bounded request by the customer IDs already loaded in the UI.
create function private.crm_customer_attribution(p_customer_ids uuid[])
returns table(customer_id uuid,created_by_name text,created_at timestamptz,last_edited_by_name text,last_edited_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$ begin
 if not private.is_vexora_ceo() then raise exception using errcode='42501',message='Customer attribution is restricted to Super Admins';end if;
 if p_customer_ids is null or cardinality(p_customer_ids)>500 then raise exception using errcode='22023',message='At most 500 customer IDs per request';end if;
 return query select v.customer_id,
    coalesce(nullif(v.created_actor_name,''),case when v.created_actor_id is null then 'Unknown' else 'Unknown account' end),
    v.created_at,
    case when v.last_edited_at is null then 'Not edited'
       else coalesce(nullif(v.edited_actor_name,''),case when v.edited_actor_id is null then 'Unknown' else 'Unknown account' end) end,
    v.last_edited_at
 from private.crm_customer_provenance v where v.customer_id=any(p_customer_ids);
end $$;
create function public.crm_customer_attribution(p_customer_ids uuid[])
returns table(customer_id uuid,created_by_name text,created_at timestamptz,last_edited_by_name text,last_edited_at timestamptz)
language sql stable security invoker set search_path=''
as $$ select * from private.crm_customer_attribution(p_customer_ids); $$;
revoke all on function private.crm_customer_attribution(uuid[]),public.crm_customer_attribution(uuid[]) from public,anon,authenticated;
grant execute on function private.crm_customer_attribution(uuid[]),public.crm_customer_attribution(uuid[]) to authenticated;

-- Compact monthly staff performance aggregates, preserved before pruning raw logs.
-- Stored counts measure recorded events, not productivity or hours worked.
-- NULL actor deliberately remains a separate unknown-actor bucket.
create table private.crm_staff_monthly_activity (
  month_start date not null,
  actor_id uuid,
  actor_name text,
  total_events bigint not null check(total_events>=0),
  customers_created bigint not null check(customers_created>=0),
  orders_created bigint not null check(orders_created>=0),
  expenses_created bigint not null check(expenses_created>=0),
  subscriptions_created bigint not null check(subscriptions_created>=0),
  products_created bigint not null check(products_created>=0),
  unique nulls not distinct (month_start,actor_id),
  check(customers_created+orders_created+expenses_created+subscriptions_created+products_created<=total_events)
);
alter table private.crm_staff_monthly_activity enable row level security;
revoke all on private.crm_staff_monthly_activity from public,anon,authenticated,service_role;

insert into private.crm_staff_monthly_activity(month_start,actor_id,actor_name,total_events,customers_created,orders_created,expenses_created,subscriptions_created,products_created)
select date_trunc('month',a.created_at at time zone 'Asia/Colombo')::date,a.actor_id,p.display_name,count(*),
  count(*) filter(where a.action='INSERT' and a.module='CUSTOMERS'),
  count(*) filter(where a.action='INSERT' and a.module='ORDERS'),
  count(*) filter(where a.action='INSERT' and a.module='EXPENSES'),
  count(*) filter(where a.action='INSERT' and a.module='SUBSCRIPTIONS'),
  count(*) filter(where a.action='INSERT' and a.module='PRODUCTS')
from public.activity_logs a left join public.profiles p on p.id=a.actor_id
group by 1,2,3;
do $$ begin
 if coalesce((select sum(total_events) from private.crm_staff_monthly_activity),0)<>(select count(*) from public.activity_logs) then
  raise exception 'Staff aggregate backfill incomplete; activity prune cancelled';
 end if;
end $$;

create function private.crm_accumulate_staff_activity() returns trigger
language plpgsql security definer set search_path=''
as $$ declare v_name text; begin
 select p.display_name into v_name from public.profiles p where p.id=new.actor_id;
 insert into private.crm_staff_monthly_activity as ag
 (month_start,actor_id,actor_name,total_events,customers_created,orders_created,expenses_created,subscriptions_created,products_created)
 values(date_trunc('month',new.created_at at time zone 'Asia/Colombo')::date,new.actor_id,v_name,1,
   case when new.action='INSERT' and new.module='CUSTOMERS' then 1 else 0 end,
   case when new.action='INSERT' and new.module='ORDERS' then 1 else 0 end,
   case when new.action='INSERT' and new.module='EXPENSES' then 1 else 0 end,
   case when new.action='INSERT' and new.module='SUBSCRIPTIONS' then 1 else 0 end,
   case when new.action='INSERT' and new.module='PRODUCTS' then 1 else 0 end)
 on conflict(month_start,actor_id) do update set
   actor_name=coalesce(excluded.actor_name,ag.actor_name),
   total_events=ag.total_events+excluded.total_events,
   customers_created=ag.customers_created+excluded.customers_created,
   orders_created=ag.orders_created+excluded.orders_created,
   expenses_created=ag.expenses_created+excluded.expenses_created,
   subscriptions_created=ag.subscriptions_created+excluded.subscriptions_created,
   products_created=ag.products_created+excluded.products_created;
 return new;
end $$;
revoke all on function private.crm_accumulate_staff_activity() from public,anon,authenticated,service_role;
create trigger crm_accumulate_staff_activity after insert on public.activity_logs
for each row execute function private.crm_accumulate_staff_activity();

create function private.crm_staff_performance(p_months integer)
returns table(month_key text,actor_id uuid,display_name text,total_events bigint,new_entries bigint,
 customers_created bigint,orders_created bigint,expenses_created bigint,subscriptions_created bigint,products_created bigint)
language plpgsql stable security definer set search_path=''
as $$ begin
 if not private.is_vexora_ceo() then raise exception using errcode='42501',message='Staff performance is restricted to Super Admins';end if;
 if p_months is null or p_months not between 1 and 60 then raise exception using errcode='22023',message='Month count must be 1 to 60';end if;
 return query select to_char(a.month_start,'YYYY-MM'),a.actor_id,
  coalesce(nullif(p.display_name,''),nullif(a.actor_name,''),case when a.actor_id is null then 'Unknown' else 'Unknown account' end),
  a.total_events,a.customers_created+a.orders_created+a.expenses_created+a.subscriptions_created+a.products_created,
  a.customers_created,a.orders_created,a.expenses_created,a.subscriptions_created,a.products_created
 from private.crm_staff_monthly_activity a left join public.profiles p on p.id=a.actor_id
 where a.month_start>= (date_trunc('month',now() at time zone 'Asia/Colombo')::date-make_interval(months=>p_months-1))::date
   and a.month_start<=date_trunc('month',now() at time zone 'Asia/Colombo')::date
 order by a.month_start,a.actor_id nulls last;
end $$;
create function public.crm_staff_performance(p_months integer default 12)
returns table(month_key text,actor_id uuid,display_name text,total_events bigint,new_entries bigint,
 customers_created bigint,orders_created bigint,expenses_created bigint,subscriptions_created bigint,products_created bigint)
language sql stable security invoker set search_path=''
as $$ select * from private.crm_staff_performance(p_months); $$;
revoke all on function private.crm_staff_performance(integer),public.crm_staff_performance(integer) from public,anon,authenticated;
grant execute on function private.crm_staff_performance(integer),public.crm_staff_performance(integer) to authenticated;

-- This cleanup touches activity_logs only; no customer, financial, chat, or other data.
-- Deterministic sorting agrees with the recent-history UI.
create function private.crm_prune_activity_log() returns void
language plpgsql security invoker set search_path=''
as $$ begin
 delete from public.activity_logs a using (
    select id from public.activity_logs order by created_at desc,id desc offset 50
 ) expired where a.id=expired.id;
end $$;
revoke all on function private.crm_prune_activity_log() from public,anon,authenticated,service_role;

-- The initial trim is intentionally last, after attribution exists for every customer.
select private.crm_prune_activity_log();
select cron.schedule('vexora-crm-activity-log-retention','0 * * * *',
  $$ select private.crm_prune_activity_log() $$);
