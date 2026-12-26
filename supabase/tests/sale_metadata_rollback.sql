-- Synthetic rollback-only regression: intended for isolated/staging test with an authorized owner-session fixture.
-- No real record is edited or deleted. All generated rows roll back inside the exception block.
do $test$
declare
 actor uuid; session_id uuid; d date:=(now() at time zone 'Asia/Colombo')::date;
 marker text:='SALE-META-'||substr(gen_random_uuid()::text,1,8);
 cid uuid; a uuid; b uuid; ai uuid; sid uuid; pm uuid; rejected boolean;
 item jsonb:='[{"item_name":"Synthetic linked sale","division":"OTHER","quantity":1,"unit_price":100}]'::jsonb;
begin
 select sa.user_id,s.id into actor,session_id from private.protected_super_admins sa
 join auth.sessions s on s.user_id=sa.user_id join public.profiles p on p.id=sa.user_id
 where p.is_active and p.role='CEO' and (s.not_after is null or s.not_after>now())
 order by s.updated_at desc nulls last limit 1;
 if actor is null then raise exception 'No valid protected owner test session';end if;
 begin
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',session_id)::text,true);
  if not private.is_vexora_ceo() then raise exception 'Owner session gate not satisfied';end if;
  insert into public.customers(customer_code,name,created_by) values(marker,'Synthetic rollback fixture',actor) returning id into cid;
  a:=public.create_order_with_items(marker||'-A',cid,item,0,100,'CASH',null,d-2);
  b:=public.create_order_with_items(marker||'-B',cid,item,0,0,'CASH',null,d-2);
  select id into ai from public.order_items where order_id=a;
  select id into pm from public.payments where order_id=a and status='RECEIVED';
  insert into public.subscriptions(customer_id,order_item_id,provider_order_id,plan_name,start_date,expiry_date,selling_price,created_by)
   values(cid,ai,marker||'-SUB','Synthetic fixture',d-2,d+28,100,actor) returning id into sid;
  -- Anonymous/null actor cannot invoke the RPC even if database test operator has SQL access.
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{}',true);
  rejected:=false;
  begin perform public.crm_edit_order_metadata(a,d-1,null,'blocked');exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Metadata edit accepted no actor';end if;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',session_id)::text,true);
  perform public.crm_edit_order_metadata(a,d-1,d+10,'synthetic updated');
  if not exists(select 1 from public.orders where id=a and customer_id=cid and order_date=d-1 and due_date=d+10 and notes='synthetic updated' and status='PAID' and total_amount=100 and month_key=to_char(d-1,'YYYY-MM'))
   or not exists(select 1 from public.order_items where id=ai and order_id=a and unit_price=100)
   or not exists(select 1 from public.subscriptions where id=sid and order_item_id=ai and customer_id=cid and start_date=d-2 and expiry_date=d+28 and selling_price=100)
   or not exists(select 1 from public.payments where id=pm and order_id=a and payment_date=d-2 and amount=100)
   or not exists(select 1 from public.financial_transactions where event_key='SALE:'||a::text and occurred_on=d-1 and amount=100)
   or not exists(select 1 from public.financial_transactions where event_key='PAYMENT_RECEIVED:'||pm::text and occurred_on=d-2 and amount=100)
   then raise exception 'Metadata update corrupted linked service or finance history';end if;
  rejected:=false;begin perform public.delete_unpaid_order(a);exception when others then if sqlerrm like '%history%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Paid linked sale was deleted';end if;
  perform public.delete_unpaid_order(b);
  if exists(select 1 from public.orders where id=b) or exists(select 1 from public.order_items where order_id=b) or exists(select 1 from public.financial_transactions where source_table='orders' and source_id=b) or not exists(select 1 from public.customers where id=cid) then raise exception 'Unpaid deletion did not preserve customer or remove order and journal';end if;
  raise exception using errcode='P9999',message='Synthetic tests pass; roll back';
 exception when sqlstate 'P9999' then null;
 end;
 if exists(select 1 from public.orders where id in(a,b) or order_number like marker||'%') or exists(select 1 from public.customers where id=cid or customer_code=marker) or exists(select 1 from public.subscriptions where id=sid) or exists(select 1 from public.payments where id=pm) then raise exception 'Synthetic records not rolled back';end if;
end $test$;
select 'PASS metadata-only edit preserves linked subscription, item, customer, payment, and cash journal; moves SALE accrual date; rejects unauthorized edit and paid deletion; unpaid order deletion leaves customer intact; rollback complete' as result;
