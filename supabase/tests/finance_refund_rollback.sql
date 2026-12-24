-- Synthetic regression test for the finance refund and credit-note lifecycle.
-- Requires migrations 20261225100000, 20261225101000 and 20261225113000.
-- Run as an authorized database operator in a disposable/staging environment
-- with an active protected CEO session fixture. No IDs or credentials hardcoded.
-- The exception subtransaction deliberately rolls back every synthetic operation.
-- Counts before/after are checked; avoid concurrent writes during this test.
do $test$
declare actor uuid; session_id uuid; d date:=(now() at time zone 'Asia/Colombo')::date; marker text:='PHB-'||substr(gen_random_uuid()::text,1,8); cid uuid; a uuid; b uuid; c uuid; pm_a uuid; pm_b uuid; ra uuid; rb uuid; total numeric; state text; rejected boolean; item jsonb:='[{"item_name":"Synthetic rollback","division":"OTHER","quantity":1,"unit_price":100}]'::jsonb;n_before bigint[];n_after bigint[];
begin
 select array[(select count(*) from public.customers),(select count(*) from public.orders),(select count(*) from public.payments),(select count(*) from public.refunds),(select count(*) from public.financial_transactions),(select count(*) from public.activity_logs)] into n_before;
 select sa.user_id,s.id into actor,session_id from private.protected_super_admins sa join auth.sessions s on s.user_id=sa.user_id join public.profiles p on p.id=sa.user_id where p.is_active and p.role='CEO' and (s.not_after is null or s.not_after>now()) order by s.updated_at desc nulls last limit 1;
 if actor is null then raise exception 'No valid protected owner session for rollback test';end if;
 begin
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',session_id)::text,true);
  if not private.is_vexora_ceo() then raise exception 'Owner session gate not satisfied';end if;
  insert into public.customers(customer_code,name,created_by) values(marker,'Synthetic rollback test',actor) returning id into cid;
  a:=public.create_order_with_items(marker||'-A',cid,item,0,100,'CASH',null,d-2);
  b:=public.create_order_with_items(marker||'-B',cid,item,0,0,'CASH',null,d-2);
  c:=public.create_order_with_items(marker||'-C',cid,item,0,0,'CASH',null,d-2);
  select id into pm_a from public.payments where order_id=a and status='RECEIVED';
  pm_b:=public.record_order_payment(b,40,'CASH',null,d);
  if not exists(select 1 from public.payments where id=pm_b and payment_date=d) or not exists(select 1 from public.financial_transactions where event_key='PAYMENT_RECEIVED:'||pm_b::text and occurred_on=d) then raise exception 'Independent receipt date not recorded in payment and journal';end if;
  if (select status from public.orders where id=b)<>'PARTIALLY_PAID' then raise exception 'Partial payment status wrong';end if;
  rejected:=false;
  begin perform public.create_refund(a,5,'Synthetic',pm_b,d);exception when others then if sqlerrm like '%belonging to this order%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Cross-order payment refund accepted';end if;
  rejected:=false;begin perform public.create_refund(a,5,'Synthetic',pm_a,d-3);exception when others then if sqlerrm like '%precede%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Refund before receipt date accepted';end if;
  rejected:=false;begin perform public.create_refund(a,5,'Synthetic',pm_a,d+1);exception when others then if sqlerrm like '%no later than today%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Future refund accepted';end if;
  rejected:=false;begin perform public.cancel_order(a,'Synthetic');exception when others then if sqlerrm like '%cannot be voided%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Paid cancellation accepted';end if;
  ra:=public.create_refund(a,30,'Synthetic',pm_a,d);
  if (select status from public.orders where id=a)<>'PAID' then raise exception 'Paid order did not remain paid after partial credit note';end if;
  rejected:=false;begin perform public.record_order_payment(a,1,'CASH',null,d);exception when others then if sqlerrm like '%outstanding balance%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Partial refund generated collectible balance';end if;
  rejected:=false;begin perform public.create_refund(a,71,'Synthetic',pm_a,d);exception when others then if sqlerrm like '%remaining%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Over-refund accepted';end if;
  rejected:=false;begin perform public.edit_order_with_items(a,cid,d-2,item,0,null,null,0,'CASH',null,d);exception when others then if sqlerrm like '%recorded refunds%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Refunded order structural edit accepted';end if;
  rb:=public.create_refund(a,70,'Synthetic',pm_a,d);
  if (select status from public.orders where id=a)<>'REFUNDED' then raise exception 'Full refund status wrong';end if;
  if not exists(select 1 from public.financial_transactions where event_key='SALE:'||a::text and amount=100) then raise exception 'Full refund removed SALE history';end if;
  select coalesce(sum(amount),0) into total from public.financial_transactions where event_key in ('REFUND:'||ra::text,'REFUND:'||rb::text) and event_type='REFUND';
  if total<>100 then raise exception 'Refund journal amount inconsistent';end if;
  rejected:=false;begin perform public.record_order_payment(a,1,'CASH',null,d);exception when others then if sqlerrm like '%cannot receive%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Fully refunded payment accepted';end if;
  rejected:=false;begin perform public.create_refund(a,1,'Synthetic',pm_a,d);exception when others then if sqlerrm like '%eligible%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Fully refunded refund accepted';end if;
  perform public.create_refund(b,10,'Synthetic',pm_b,d);
  rejected:=false;begin perform public.record_order_payment(b,61,'CASH',null,d);exception when others then if sqlerrm like '%outstanding balance%' then rejected:=true;else raise;end if;end;
  if not rejected then raise exception 'Credit-note order recollected refunded amount';end if;
  perform public.record_order_payment(b,60,'CASH',null,d);
  if (select status from public.orders where id=b)<>'PAID' then raise exception 'Ordinary top-up failed';end if;
  perform public.cancel_order(c,'Synthetic');
  if (select status from public.orders where id=c)<>'CANCELLED' or exists(select 1 from public.financial_transactions where event_key='SALE:'||c::text) then raise exception 'Unpaid cancellation did not reverse sale';end if;
  raise exception using errcode='P9999',message='Synthetic lifecycle passed; roll back';
 exception when sqlstate 'P9999' then null;
 end;
 select array[(select count(*) from public.customers),(select count(*) from public.orders),(select count(*) from public.payments),(select count(*) from public.refunds),(select count(*) from public.financial_transactions),(select count(*) from public.activity_logs)] into n_after;
 if exists(select 1 from public.customers where id=cid or customer_code=marker) or exists(select 1 from public.orders where order_number like marker||'%') or exists(select 1 from public.payments where order_id in (a,b,c)) or exists(select 1 from public.refunds where order_id in (a,b,c)) or exists(select 1 from public.financial_transactions where source_id in (a,b,c,pm_a,pm_b,ra,rb)) or n_before<>n_after then raise exception 'Rollback did not preserve baseline counts (or concurrent write occurred)';end if;
end $test$;
select 'PASS credit note paid status remains paid, no payment recollection, over-refund rejected, independent receipt date, partial payment/credit-note top-up, cross-order refund rejection, refund chronology, paid void rejection, partial/full refund, retained sale and refund journal, closed payment/refund rejected, unpaid cancel, rollback counts unchanged' as result;
