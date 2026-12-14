create or replace function private.delete_unpaid_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=''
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
 if exists(select 1 from public.payments where order_id=p_order_id)
    or exists(select 1 from public.refunds where order_id=p_order_id)
    or exists(select 1 from public.order_items oi join public.subscriptions s on s.order_item_id=oi.id where oi.order_id=p_order_id) then
  raise exception 'This sale has payment, refund or subscription history. Use Void to preserve the audit trail.';
 end if;
 delete from public.financial_transactions where source_table='orders' and source_id=p_order_id;
 delete from public.orders where id=p_order_id;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(v_actor,'DELETE','SALES',p_order_id,jsonb_build_object('order_number',v_order.order_number,'total_amount',v_order.total_amount));
end;
$$;
create or replace function public.delete_unpaid_order(p_order_id uuid)
returns void language sql security invoker set search_path=''
as $$ select private.delete_unpaid_order($1); $$;
revoke all on function private.delete_unpaid_order(uuid) from public,anon;
grant execute on function private.delete_unpaid_order(uuid) to authenticated;
revoke all on function public.delete_unpaid_order(uuid) from public,anon;
grant execute on function public.delete_unpaid_order(uuid) to authenticated;