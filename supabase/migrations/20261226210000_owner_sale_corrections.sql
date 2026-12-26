-- Explicit correction of an erroneous sale, not a refund, provider cancellation or cash movement.
create table public.crm_sale_correction_audit(
 id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),
 actor_id uuid not null,order_id uuid not null,order_number text not null,order_date date not null,
 operation text not null check(operation in ('DELETE_ERROR','CORRECT_AMOUNT')),
 reason text not null check(char_length(reason) between 1 and 300),
 old_total numeric(14,2) not null,new_total numeric(14,2),old_received numeric(14,2) not null,new_received numeric(14,2),
 item_count integer not null,subscription_count integer not null,import_count integer not null,canva_count integer not null
);
alter table public.crm_sale_correction_audit enable row level security;
revoke all on public.crm_sale_correction_audit from public,anon,authenticated;
grant select on public.crm_sale_correction_audit to authenticated;
create policy crm_sale_correction_audit_owner_read on public.crm_sale_correction_audit for select to authenticated
using ((select private.is_vexora_ceo()));

-- Lock and validate all target dependencies before touching any journal.
create function private.crm_lock_correctable_order(p_order_id uuid,p_order_number text,p_expected_updated_at timestamptz,p_reason text)
returns public.orders language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype; received numeric; expected_count integer; actual_count integer;
begin
 if auth.uid() is null or not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 if coalesce(char_length(btrim(p_reason)),0) not between 1 and 300 then raise exception 'Enter a correction reason (1–300 characters)';end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found then raise exception 'Sale not found; refresh before retrying';end if;
 if p_order_number is distinct from o.order_number then raise exception 'Type the exact order number to confirm';end if;
 if p_expected_updated_at is null or p_expected_updated_at is distinct from o.updated_at then raise exception 'Sale changed. Refresh and review before retrying';end if;
 if o.status not in ('CONFIRMED','PARTIALLY_PAID','PAID','PENDING') or o.currency_code<>'LKR' then raise exception 'Closed or unsupported sale cannot be corrected here';end if;
 perform 1 from public.order_items where order_id=o.id order by id for update;
 perform 1 from public.payments where order_id=o.id order by id for update;
 perform 1 from public.refunds where order_id=o.id or payment_id in(select id from public.payments where order_id=o.id) order by id for update;
 if found then raise exception 'Sale has refund history; preserve it and review separately';end if;
 if exists(select 1 from public.payments where order_id=o.id and (status<>'RECEIVED' or currency_code<>'LKR' or amount<=0)) then raise exception 'Ambiguous payment history; review separately';end if;
 select coalesce(sum(amount),0) into received from public.payments where order_id=o.id;
 if received>o.total_amount or o.total_amount<0 or o.discount_amount<0 or o.subtotal-o.discount_amount<>o.total_amount then raise exception 'Inconsistent sale or receipt totals';end if;
 if not exists(select 1 from public.order_items where order_id=o.id)
   or exists(select 1 from public.order_items where order_id=o.id and line_total<>round(quantity*unit_price,2))
   or (select sum(line_total) from public.order_items where order_id=o.id) is distinct from o.subtotal then raise exception 'Inconsistent order item totals';end if;
 perform 1 from public.subscriptions where order_item_id in(select id from public.order_items where order_id=o.id) order by id for update;
 if exists(select 1 from public.subscriptions s join public.order_items i on i.id=s.order_item_id where i.order_id=o.id and s.customer_id is distinct from o.customer_id) then raise exception 'Linked subscription belongs to another customer';end if;
 perform 1 from public.vpn_imports where subscription_id in(select s.id from public.subscriptions s join public.order_items i on i.id=s.order_item_id where i.order_id=o.id) order by id for update;
 if exists(select 1 from public.vpn_imports vi join public.subscriptions s on s.id=vi.subscription_id join public.order_items i on i.id=s.order_item_id where i.order_id=o.id and vi.provider_order_id is distinct from s.provider_order_id) then raise exception 'Ambiguous linked provider import; review separately';end if;
 perform 1 from public.canva_customers where order_id=o.id order by id for update;
 if exists(select 1 from public.canva_customers where order_id=o.id and customer_id is distinct from o.customer_id) then raise exception 'Linked Canva record belongs to another customer';end if;
 -- Both source coordinates and exact event keys must agree. Unrecognized journal rows are not erased.
 perform 1 from public.financial_transactions f where (f.source_table='orders' and f.source_id=o.id) or
 (f.source_table='payments' and f.source_id in(select id from public.payments where order_id=o.id)) or
 f.event_key='SALE:'||o.id::text or f.event_key in(select 'PAYMENT_RECEIVED:'||id::text from public.payments where order_id=o.id) order by id for update;
 select count(*) into actual_count from public.financial_transactions f where (f.source_table='orders' and f.source_id=o.id) or
 (f.source_table='payments' and f.source_id in(select id from public.payments where order_id=o.id)) or
 f.event_key='SALE:'||o.id::text or f.event_key in(select 'PAYMENT_RECEIVED:'||id::text from public.payments where order_id=o.id);
 select count(*)+case when o.total_amount>0 then 1 else 0 end into expected_count from public.payments where order_id=o.id;
 if actual_count<>expected_count then raise exception 'Journal contains missing or extra sale/receipt records; review separately';end if;
 if o.total_amount>0 and not exists(select 1 from public.financial_transactions f where f.event_key='SALE:'||o.id::text and f.source_table='orders' and f.source_id=o.id and f.event_type='SALE' and f.direction='IN' and f.currency_code='LKR' and f.amount=o.total_amount and f.occurred_on=o.order_date) then raise exception 'Sale journal does not match order';end if;
 if exists(select 1 from public.payments p where p.order_id=o.id and not exists(select 1 from public.financial_transactions f where f.event_key='PAYMENT_RECEIVED:'||p.id::text and f.source_table='payments' and f.source_id=p.id and f.event_type='PAYMENT_RECEIVED' and f.direction='IN' and f.currency_code='LKR' and f.amount=p.amount and f.occurred_on=p.payment_date)) then raise exception 'Receipt journal does not match payment';end if;
 return o;
end;$$;
revoke all on function private.crm_lock_correctable_order(uuid,text,timestamptz,text) from public,anon,authenticated;

create function private.crm_delete_erroneous_sale(p_order_id uuid,p_order_number text,p_expected_updated_at timestamptz,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype; received numeric; items uuid[]; subs uuid[]; imports integer; canva integer;
begin
 o:=private.crm_lock_correctable_order(p_order_id,p_order_number,p_expected_updated_at,p_reason);
 select coalesce(sum(amount),0) into received from public.payments where order_id=o.id;
 select coalesce(array_agg(id),'{}'::uuid[]) into items from public.order_items where order_id=o.id;
 select coalesce(array_agg(id),'{}'::uuid[]) into subs from public.subscriptions where order_item_id=any(items);
 select count(*) into imports from public.vpn_imports where subscription_id=any(subs);
 select count(*) into canva from public.canva_customers where order_id=o.id;
 insert into public.crm_sale_correction_audit(actor_id,order_id,order_number,order_date,operation,reason,old_total,new_total,old_received,new_received,item_count,subscription_count,import_count,canva_count)
 values(auth.uid(),o.id,o.order_number,o.order_date,'DELETE_ERROR',btrim(p_reason),o.total_amount,null,received,null,cardinality(items),cardinality(subs),imports,canva);
 delete from public.financial_transactions where source_table='orders' and source_id=o.id and event_key='SALE:'||o.id::text;
 delete from public.financial_transactions f using public.payments p where p.order_id=o.id and f.source_table='payments' and f.source_id=p.id and f.event_key='PAYMENT_RECEIVED:'||p.id::text;
 delete from public.vpn_imports where subscription_id=any(subs);
 delete from public.subscriptions where id=any(subs);
 delete from public.payments where order_id=o.id;
 delete from public.order_items where order_id=o.id;
 -- Existing FK deletes only Canva entitlement(s) for this specific order; CRM customers remain.
 -- Existing FK leaves the original request key with NULL order_id; the create RPC rejects stale retries.
 delete from public.orders where id=o.id;
 insert into public.activity_logs(actor_id,action,module,record_id,details) values(auth.uid(),'DELETE','SALES',o.id,jsonb_build_object('order_number',o.order_number,'correction',true,'old_total',o.total_amount,'old_received',received));
end;$$;

create function private.crm_correct_sale_amount(p_order_id uuid,p_order_number text,p_expected_updated_at timestamptz,p_new_total numeric,p_reason text,p_new_received numeric default null)
returns void language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype;i public.order_items%rowtype;p public.payments%rowtype;s public.subscriptions%rowtype;
 old_received numeric;new_received numeric;unit numeric;new_subtotal numeric;payment_count integer;sub_count integer;import_count integer;canva_count integer;
begin
 o:=private.crm_lock_correctable_order(p_order_id,p_order_number,p_expected_updated_at,p_reason);
 if p_new_total is null or p_new_total<0 or p_new_total>999999999999.99 or round(p_new_total,2)<>p_new_total then raise exception 'Enter a valid sale total in LKR (two decimal places)';end if;
 if (select count(*) from public.order_items where order_id=o.id)<>1 then raise exception 'Only single-item sales can be corrected here';end if;
 select * into i from public.order_items where order_id=o.id;
 new_subtotal:=p_new_total+o.discount_amount;
 if new_subtotal>999999999999.99 or i.quantity<=0 then raise exception 'New subtotal or quantity is invalid';end if;
 unit:=round(new_subtotal/i.quantity,2);
 if round(unit*i.quantity,2)<>new_subtotal then raise exception 'Total cannot be represented by a two-decimal unit price for this quantity';end if;
 select count(*),coalesce(sum(amount),0) into payment_count,old_received from public.payments where order_id=o.id;
 new_received:=coalesce(p_new_received,old_received);
 if new_received<0 or new_received>p_new_total or new_received>999999999999.99 or round(new_received,2)<>new_received then raise exception 'Received amount must be valid and no greater than the corrected total. Preserve actual receipts or explicitly correct a recording mistake.';end if;
 if p_new_received is not null and payment_count<>1 then raise exception 'Receipt correction requires exactly one existing receipt. Use Payment to record an actual new receipt.';end if;
 select count(*) into sub_count from public.subscriptions where order_item_id=i.id;
 if sub_count>1 then raise exception 'Multiple linked subscriptions require separate review';end if;
 if sub_count=1 then
  select * into s from public.subscriptions where order_item_id=i.id;
  if i.quantity<>1 or o.discount_amount<>0 or s.selling_price<>o.total_amount then raise exception 'Linked subscription selling price is inconsistent; review separately';end if;
 end if;
 select count(*) into import_count from public.vpn_imports where subscription_id=s.id;
 select count(*) into canva_count from public.canva_customers where order_id=o.id;
 insert into public.crm_sale_correction_audit(actor_id,order_id,order_number,order_date,operation,reason,old_total,new_total,old_received,new_received,item_count,subscription_count,import_count,canva_count)
 values(auth.uid(),o.id,o.order_number,o.order_date,'CORRECT_AMOUNT',btrim(p_reason),o.total_amount,p_new_total,old_received,new_received,1,sub_count,import_count,canva_count);
 update public.order_items set unit_price=unit,line_total=new_subtotal where id=i.id;
 -- Preserve raw provider import and original catalog snapshot; only the recorded sale price changes.
 if sub_count=1 then update public.subscriptions set selling_price=p_new_total,updated_at=now() where id=s.id;end if;
 if p_new_total=0 then delete from public.financial_transactions where event_key='SALE:'||o.id::text;
 elsif o.total_amount=0 then
  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('SALE:'||o.id::text,'SALE','IN',p_new_total,'LKR',o.order_date,'orders',o.id,'Corrected sale revenue '||o.order_number,auth.uid());
 else update public.financial_transactions set amount=p_new_total where event_key='SALE:'||o.id::text;end if;
 if p_new_received is not null and new_received<>old_received then
  select * into p from public.payments where order_id=o.id;
  if new_received=0 then
   delete from public.financial_transactions where event_key='PAYMENT_RECEIVED:'||p.id::text;
   delete from public.payments where id=p.id;
  else
   update public.payments set amount=new_received where id=p.id;
   update public.financial_transactions set amount=new_received where event_key='PAYMENT_RECEIVED:'||p.id::text;
  end if;
 end if;
 update public.orders set subtotal=new_subtotal,total_amount=p_new_total,
  status=case when new_received>=p_new_total and p_new_total>0 then 'PAID' when new_received>0 then 'PARTIALLY_PAID' else 'CONFIRMED' end,updated_at=now() where id=o.id;
 insert into public.activity_logs(actor_id,action,module,record_id,details) values(auth.uid(),'UPDATE','SALES',o.id,jsonb_build_object('order_number',o.order_number,'correction',true,'old_total',o.total_amount,'new_total',p_new_total,'old_received',old_received,'new_received',new_received));
end;$$;

create function public.crm_delete_erroneous_sale(p_order_id uuid,p_order_number text,p_expected_updated_at timestamptz,p_reason text)
returns void language sql security invoker set search_path='' as $$select private.crm_delete_erroneous_sale($1,$2,$3,$4)$$;
create function public.crm_correct_sale_amount(p_order_id uuid,p_order_number text,p_expected_updated_at timestamptz,p_new_total numeric,p_reason text,p_new_received numeric default null)
returns void language sql security invoker set search_path='' as $$select private.crm_correct_sale_amount($1,$2,$3,$4,$5,$6)$$;
revoke all on function private.crm_delete_erroneous_sale(uuid,text,timestamptz,text),public.crm_delete_erroneous_sale(uuid,text,timestamptz,text) from public,anon;
revoke all on function private.crm_correct_sale_amount(uuid,text,timestamptz,numeric,text,numeric),public.crm_correct_sale_amount(uuid,text,timestamptz,numeric,text,numeric) from public,anon;
grant execute on function private.crm_delete_erroneous_sale(uuid,text,timestamptz,text),public.crm_delete_erroneous_sale(uuid,text,timestamptz,text) to authenticated;
grant execute on function private.crm_correct_sale_amount(uuid,text,timestamptz,numeric,text,numeric),public.crm_correct_sale_amount(uuid,text,timestamptz,numeric,text,numeric) to authenticated;
notify pgrst,'reload schema';
