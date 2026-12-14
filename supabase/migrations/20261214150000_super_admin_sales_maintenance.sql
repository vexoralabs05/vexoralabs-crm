-- VEXORA LABS CRM: Super Admin sales maintenance
-- Keep financial writes atomic and preserve cash/payment history.
create or replace function private.edit_order_with_items(
  p_order_id uuid,
  p_customer_id uuid,
  p_order_date date,
  p_items jsonb,
  p_discount_amount numeric default 0,
  p_due_date date default null,
  p_notes text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_subtotal numeric(14,2);
  v_total numeric(14,2);
  v_received numeric(14,2);
  v_refunded numeric(14,2);
  v_order public.orders%rowtype;
  v_item_count integer;
begin
  if v_actor is null or not private.is_vexora_ceo() then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'Sale not found'; end if;
  if v_order.status='CANCELLED' then raise exception 'Cancelled sales cannot be edited'; end if;
  if jsonb_typeof(p_items)<>'array' then raise exception 'Sale items must be an array'; end if;
  v_item_count:=jsonb_array_length(p_items);
  if v_item_count=0 then raise exception 'At least one sale item is required'; end if;
  if exists(select 1 from public.order_items oi join public.subscriptions s on s.order_item_id=oi.id where oi.order_id=p_order_id) then
    raise exception 'This sale has linked VPN subscriptions. Update its customer/date/notes separately or manage the subscription first.';
  end if;
  select round(sum(x.quantity*x.unit_price),2) into v_subtotal
  from jsonb_to_recordset(p_items) as x(item_name text,quantity numeric,unit_price numeric)
  where x.quantity>0 and x.unit_price>=0 and x.item_name is not null;
  if v_subtotal is null or p_discount_amount<0 or p_discount_amount>v_subtotal then
    raise exception 'Invalid sale items or discount amount';
  end if;
  v_total:=v_subtotal-coalesce(p_discount_amount,0);
  select coalesce(sum(amount),0) into v_received from public.payments where order_id=p_order_id and status='RECEIVED';
  select coalesce(sum(amount),0) into v_refunded from public.refunds where order_id=p_order_id and status='COMPLETED';
  if v_total < greatest(v_received-v_refunded,0) then
    raise exception 'New total cannot be less than net payments already received. Record a refund first.';
  end if;

  delete from public.order_items where order_id=p_order_id;
  insert into public.order_items(order_id,product_id,price_id,item_name,sku_snapshot,division,quantity,unit_price,unit_cost,line_total)
  select p_order_id,nullif(x.product_id,'')::uuid,nullif(x.price_id,'')::uuid,x.item_name,x.sku_snapshot,
    coalesce(nullif(x.division,''),'OTHER'),x.quantity,x.unit_price,x.unit_cost,round(x.quantity*x.unit_price,2)
  from jsonb_to_recordset(p_items) as x(
    product_id text,price_id text,item_name text,sku_snapshot text,division text,
    quantity numeric,unit_price numeric,unit_cost numeric
  );

  update public.orders set customer_id=p_customer_id,order_date=coalesce(p_order_date,current_date),
    subtotal=v_subtotal,discount_amount=coalesce(p_discount_amount,0),total_amount=v_total,
    due_date=p_due_date,notes=p_notes,
    status=case when v_refunded>=v_total and v_refunded>0 then 'REFUNDED'
      when v_received-v_refunded>=v_total and v_total>0 then 'PAID'
      when v_received>v_refunded then 'PARTIALLY_PAID' else 'CONFIRMED' end,
    month_key=to_char(coalesce(p_order_date,current_date),'YYYY-MM'),updated_at=now()
  where id=p_order_id;

  if v_total>0 then
    update public.financial_transactions set amount=v_total,occurred_on=coalesce(p_order_date,current_date),
      description='Updated sales revenue for order '||v_order.order_number
    where event_key='SALE:'||p_order_id::text;
    if not found then
      insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
      values('SALE:'||p_order_id::text,'SALE','IN',v_total,'LKR',coalesce(p_order_date,current_date),'orders',p_order_id,
        'Updated sales revenue for order '||v_order.order_number,v_actor);
    end if;
  else
    delete from public.financial_transactions where event_key='SALE:'||p_order_id::text;
  end if;
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'UPDATE','SALES',p_order_id,jsonb_build_object('order_number',v_order.order_number,'old_total',v_order.total_amount,'new_total',v_total));
end;
$$;

create or replace function private.cancel_order(p_order_id uuid,p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid:=auth.uid();
  v_order public.orders%rowtype;
begin
  if v_actor is null or not private.is_vexora_ceo() then
    raise exception 'Super Admin access required' using errcode='42501';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'Sale not found'; end if;
  if v_order.status='CANCELLED' then raise exception 'Sale is already cancelled'; end if;
  if exists(select 1 from public.order_items oi join public.subscriptions s on s.order_item_id=oi.id where oi.order_id=p_order_id) then
    raise exception 'This sale has a linked VPN subscription. Cancel/manage the subscription before cancelling the sale.';
  end if;
  update public.orders set status='CANCELLED',notes=concat_ws(E'\n',nullif(notes,''),case when nullif(trim(p_reason),'') is not null then 'Cancellation reason: '||trim(p_reason) end),updated_at=now()
  where id=p_order_id;
  delete from public.financial_transactions where event_key='SALE:'||p_order_id::text;
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CANCEL','SALES',p_order_id,jsonb_build_object('order_number',v_order.order_number,'reason',p_reason,'total_amount',v_order.total_amount));
end;
$$;

create or replace function public.edit_order_with_items(
  p_order_id uuid,p_customer_id uuid,p_order_date date,p_items jsonb,
  p_discount_amount numeric default 0,p_due_date date default null,p_notes text default null
) returns void
language sql security invoker set search_path=''
as $$ select private.edit_order_with_items($1,$2,$3,$4,$5,$6,$7); $$;

create or replace function public.cancel_order(p_order_id uuid,p_reason text default null)
returns void language sql security invoker set search_path=''
as $$ select private.cancel_order($1,$2); $$;

revoke all on function private.edit_order_with_items(uuid,uuid,date,jsonb,numeric,date,text) from public,anon;
revoke all on function private.cancel_order(uuid,text) from public,anon;
grant execute on function private.edit_order_with_items(uuid,uuid,date,jsonb,numeric,date,text) to authenticated;
grant execute on function private.cancel_order(uuid,text) to authenticated;
revoke all on function public.edit_order_with_items(uuid,uuid,date,jsonb,numeric,date,text) from public,anon;
revoke all on function public.cancel_order(uuid,text) from public,anon;
grant execute on function public.edit_order_with_items(uuid,uuid,date,jsonb,numeric,date,text) to authenticated;
grant execute on function public.cancel_order(uuid,text) to authenticated;
