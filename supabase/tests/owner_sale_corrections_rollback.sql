-- Run against a disposable/staging database with an authorized protected owner fixture.
-- Every operation involves generated synthetic IDs and rolls back at the end.
do $test$
declare actor uuid; non_owner uuid; session_id uuid; d date:=(now() at time zone 'Asia/Colombo')::date;
 marker text:='CORR-'||substr(gen_random_uuid()::text,1,8);
 cid uuid;o uuid;other_o uuid;refund_o uuid;oi uuid;sid uuid;import_id uuid;pm uuid;stamp timestamptz;
 item jsonb:='[{"item_name":"Synthetic correction fixture","division":"VPN","quantity":1,"unit_price":100}]'::jsonb;
 rejected boolean;before_count bigint;
begin
 select sa.user_id,s.id into actor,session_id from private.protected_super_admins sa
 join auth.sessions s on s.user_id=sa.user_id join public.profiles p on p.id=sa.user_id
 where p.is_active and p.role='CEO' and (s.not_after is null or s.not_after>now())
 order by s.updated_at desc nulls last limit 1;
 if actor is null then raise exception 'No protected owner test session';end if;
 select count(*) into before_count from public.crm_sale_correction_audit;
 begin
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',session_id)::text,true);
  if not private.is_vexora_ceo() then raise exception 'Owner fixture not valid';end if;
  insert into public.customers(customer_code,name,created_by) values(marker,'Synthetic correction only',actor) returning id into cid;
  o:=public.create_order_with_items(marker||'-A',cid,item,0,100,'CASH',null,d-2);
  other_o:=public.create_order_with_items(marker||'-B',cid,item,0,0,'CASH',null,d-2);
  refund_o:=public.create_order_with_items(marker||'-C',cid,item,0,100,'CASH',null,d-2);
  select id into oi from public.order_items where order_id=o;
  select id into pm from public.payments where order_id=o;
  select updated_at into stamp from public.orders where id=o;
  insert into public.subscriptions(customer_id,order_item_id,provider_order_id,plan_name,start_date,expiry_date,selling_price,created_by)
   values(cid,oi,marker||'-SUB','Synthetic',d-2,d+28,100,actor) returning id into sid;
  insert into public.vpn_imports(provider_order_id,raw_text,parsed_payload,parser_version,status,subscription_id,imported_by)
   values(marker||'-SUB','Synthetic fixture only','{}'::jsonb,'test','CONFIRMED',sid,actor) returning id into import_id;
  insert into private.crm_sale_requests(request_key,actor_id,request_digest,order_id)
   values(marker||'-REQ',actor,'synthetic',o);
  -- Confirmation, stale snapshots and unauthorized actor are rejected.
  rejected:=false;begin perform public.crm_delete_erroneous_sale(o,'wrong',stamp,'synthetic');exception when others then if sqlerrm like '%exact order number%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Wrong confirmation accepted';end if;
  rejected:=false;begin perform public.crm_correct_sale_amount(o,marker||'-A',stamp-interval '1 day',150,'synthetic',null);exception when others then if sqlerrm like '%Sale changed%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Stale order snapshot accepted';end if;
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{}',true);
  rejected:=false;begin perform public.crm_delete_erroneous_sale(o,marker||'-A',stamp,'synthetic');exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Untrusted actor could delete';end if;
  -- Authenticated-looking non-owner identity (select existing non-CEO if available, otherwise synthetic UID).
  select p.id into non_owner from public.profiles p where p.role<>'CEO' and p.is_active limit 1;
  non_owner:=coalesce(non_owner,gen_random_uuid());
  perform set_config('request.jwt.claim.sub',non_owner::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',non_owner,'role','authenticated')::text,true);
  rejected:=false;begin perform public.crm_correct_sale_amount(o,marker||'-A',stamp,150,'Synthetic non-owner',null);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Non-owner amount correction accepted';end if;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',session_id)::text,true);
  -- Amount-only changes preserve actual receipt and change status to partial.
  perform public.crm_correct_sale_amount(o,marker||'-A',stamp,150,'Synthetic amount correction',null);
  if not exists(select 1 from public.orders where id=o and total_amount=150 and subtotal=150 and status='PARTIALLY_PAID' and customer_id=cid)
   or not exists(select 1 from public.order_items where id=oi and order_id=o and unit_price=150 and line_total=150)
   or not exists(select 1 from public.subscriptions where id=sid and order_item_id=oi and selling_price=150 and customer_id=cid and expiry_date=d+28)
   or not exists(select 1 from public.vpn_imports where id=import_id and subscription_id=sid and parsed_payload='{}'::jsonb)
   or not exists(select 1 from public.payments where id=pm and amount=100 and payment_date=d-2)
   or not exists(select 1 from public.financial_transactions where event_key='SALE:'||o::text and amount=150 and occurred_on=d-2)
   or not exists(select 1 from public.financial_transactions where event_key='PAYMENT_RECEIVED:'||pm::text and amount=100 and occurred_on=d-2)
  then raise exception 'Amount-only correction failed to preserve linked records and receipt';end if;
  select updated_at into stamp from public.orders where id=o;
  rejected:=false;begin perform public.crm_correct_sale_amount(o,marker||'-A',stamp,80,'Synthetic invalid correction',null);exception when others then if sqlerrm like '%Received amount%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Amount-only reduction below actual receipt accepted';end if;
  perform public.crm_correct_sale_amount(o,marker||'-A',stamp,80,'Synthetic explicit receipt recording error',80);
  if not exists(select 1 from public.orders where id=o and total_amount=80 and status='PAID')
   or not exists(select 1 from public.payments where id=pm and amount=80 and payment_date=d-2)
   or not exists(select 1 from public.financial_transactions where event_key='PAYMENT_RECEIVED:'||pm::text and amount=80 and occurred_on=d-2)
   or exists(select 1 from public.refunds where order_id=o)
  then raise exception 'Explicit receipt correction inconsistent or created a refund';end if;
  select updated_at into stamp from public.orders where id=o;
  perform public.crm_delete_erroneous_sale(o,marker||'-A',stamp,'Synthetic erroneous full sale');
  if exists(select 1 from public.orders where id=o)
    or exists(select 1 from public.order_items where id=oi)
    or exists(select 1 from public.subscriptions where id=sid)
    or exists(select 1 from public.vpn_imports where id=import_id)
    or exists(select 1 from public.payments where id=pm)
    or exists(select 1 from public.financial_transactions where source_id in (o,pm))
    or not exists(select 1 from public.customers where id=cid)
    or not exists(select 1 from public.orders where id=other_o)
    or not exists(select 1 from private.crm_sale_requests where request_key=marker||'-REQ' and order_id is null)
    or (select count(*) from public.crm_sale_correction_audit where order_id=o)<>3
  then raise exception 'Deletion affected unrelated records or durable audit/idempotency failed';end if;
  perform public.create_refund(refund_o,10,'Synthetic refund',null,d);
  select updated_at into stamp from public.orders where id=refund_o;
  rejected:=false;begin perform public.crm_delete_erroneous_sale(refund_o,marker||'-C',stamp,'Synthetic blocked deletion');exception when others then if sqlerrm like '%refund history%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Refunded history erased';end if;
  raise exception using errcode='P9999',message='Synthetic pass; roll back';
 exception when sqlstate 'P9999' then null;
 end;
 if exists(select 1 from public.customers where id=cid) or exists(select 1 from public.orders where id in(o,other_o,refund_o)) or exists(select 1 from public.crm_sale_correction_audit where order_id in(o,other_o,refund_o)) or (select count(*) from public.crm_sale_correction_audit)<>before_count then raise exception 'Fixture failed rollback or concurrent audit change';end if;
end $test$;
select 'PASS owner correction gate, exact confirmation, stale snapshot, amount/receipt distinction, linked price sync, target-only paid deletion, refund guard and durable audit; synthetic rollback complete' as result;
