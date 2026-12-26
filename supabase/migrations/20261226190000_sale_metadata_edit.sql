-- Preserve item IDs (and subscription foreign keys) when changing only sale metadata.
create or replace function private.crm_edit_order_metadata(
 p_order_id uuid,p_order_date date,p_due_date date default null,p_notes text default null
) returns void language plpgsql security definer set search_path=''
as $$
declare
 v_actor uuid:=auth.uid();
 v_order public.orders%rowtype;
begin
 if v_actor is null or not private.is_vexora_ceo() then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 if p_order_date is null or not isfinite(p_order_date) or (p_due_date is not null and not isfinite(p_due_date)) then
  raise exception 'Enter a valid purchase date and due date';
 end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Sale not found';end if;
 if v_order.status in ('CANCELLED','REFUNDED','DRAFT','VOIDED') then raise exception 'Closed sales cannot be edited';end if;
 if exists(select 1 from public.refunds where order_id=p_order_id and status='COMPLETED') then
  raise exception 'Orders with recorded refunds cannot be edited';
 end if;
 -- Never reassign the customer or replace an order item; payment and refund history are unchanged.
 -- SALE is accrual revenue; move only that event with the purchase date, not cash receipts.
 if v_order.order_date is distinct from p_order_date then
  update public.financial_transactions set occurred_on=p_order_date
   where event_key='SALE:'||p_order_id::text and source_table='orders' and source_id=p_order_id;
  if not found and v_order.total_amount>0 then
   raise exception 'Sale revenue record unavailable; purchase date was not changed';
  end if;
 end if;
 update public.orders set order_date=p_order_date,month_key=to_char(p_order_date,'YYYY-MM'),
  due_date=p_due_date,notes=p_notes,updated_at=now() where id=p_order_id;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(v_actor,'UPDATE','SALES',p_order_id,jsonb_build_object('order_number',v_order.order_number,
  'metadata_only',true,'old_order_date',v_order.order_date,'new_order_date',p_order_date));
end;
$$;
create or replace function public.crm_edit_order_metadata(
 p_order_id uuid,p_order_date date,p_due_date date default null,p_notes text default null
) returns void language sql security invoker set search_path=''
as $$ select private.crm_edit_order_metadata($1,$2,$3,$4); $$;
revoke all on function private.crm_edit_order_metadata(uuid,date,date,text) from public,anon;
grant execute on function private.crm_edit_order_metadata(uuid,date,date,text) to authenticated;
revoke all on function public.crm_edit_order_metadata(uuid,date,date,text) from public,anon;
grant execute on function public.crm_edit_order_metadata(uuid,date,date,text) to authenticated;
notify pgrst,'reload schema';
