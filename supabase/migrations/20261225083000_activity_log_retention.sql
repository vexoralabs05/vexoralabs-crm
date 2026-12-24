-- Keep only the newest 50 activity events, without losing customer attribution.
-- Backfill and trigger installation occur before the first prune in one transaction.
-- Lock customer writes while the provenance snapshot is taken.
lock table public.customers in share row exclusive mode;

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
