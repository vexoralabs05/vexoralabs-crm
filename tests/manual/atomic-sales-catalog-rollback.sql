-- MANUAL STAGING / explicitly authorized rollback test only. Requires active protected owner session.
-- Never expose session claims. All fixtures synthetic; transaction must roll back.
begin;
do $audit$
declare v_owner uuid; v_session uuid; v_claims jsonb; v_id uuid; v_first uuid; v_other uuid; v_new uuid; v_ver timestamptz; v_old_ver timestamptz; v_order uuid; v_retry uuid; v_items jsonb; v_count integer; v_today date:=(now() at time zone 'Asia/Colombo')::date; v_prefix text:='AUDIT-ROLLBACK-SALES-20261225-X7K-';
begin
 select p.user_id,s.id into v_owner,v_session from private.protected_super_admins p join auth.sessions s on s.user_id=p.user_id join auth.users u on u.id=p.user_id join public.profiles pr on pr.id=p.user_id where pr.role='CEO' and pr.is_active and u.email_confirmed_at is not null and (s.not_after is null or s.not_after>now()) and (u.banned_until is null or u.banned_until<=now()) limit 1;
 if v_owner is null then raise exception 'No valid owner session for rollback test';end if;
 v_claims:=jsonb_build_object('sub',v_owner,'session_id',v_session,'role','authenticated');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'session_id',gen_random_uuid(),'role','authenticated')::text,true);
 set local role authenticated;
 begin
  perform public.crm_save_catalog_product(null,null,v_prefix||'Unauthorized',v_prefix||'DENIED','OTHER',null,null,'[]'::jsonb);
  raise exception 'Unauthorized catalog unexpectedly passed';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.crm_create_customer_sale(v_prefix||'DENIED',v_prefix||'Unauthorized',null,null,'[]'::jsonb,0,0,'CASH',null,v_today,null);
  raise exception 'Unauthorized sale unexpectedly passed';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claims',v_claims::text,true);
 if not public.current_user_is_super_admin() then raise exception 'Invalid owner test context';end if;
 v_id:=public.crm_save_catalog_product(null,null,v_prefix||'Catalog',v_prefix||'SKU','OTHER',null,5,
 '[{"label":"First","amount":100,"data_allowance":"100 GB","validity_days":30,"retire":false},{"label":"Other","amount":200,"data_allowance":"250 GB","validity_days":30,"retire":false}]'::jsonb);
 select id into v_first from public.product_prices where product_id=v_id and label='First' and is_active;
 select id into v_other from public.product_prices where product_id=v_id and label='Other' and is_active;
 select updated_at into v_old_ver from public.products where id=v_id;
 perform public.crm_save_catalog_product(v_id,v_old_ver,v_prefix||'Catalog',v_prefix||'SKU','OTHER',null,5,
 jsonb_build_array(jsonb_build_object('id',v_first,'label','First','amount',120,'data_allowance','100 GB','validity_days',30,'retire',false),jsonb_build_object('id',v_other,'label','Other','amount',200,'data_allowance','250 GB','validity_days',30,'retire',false)));
 select id into v_new from public.product_prices where product_id=v_id and label='First' and is_active;
 if v_new is null or v_new=v_first or not exists(select 1 from public.product_prices where id=v_first and not is_active and amount=100) or not exists(select 1 from public.product_prices where id=v_other and is_active and amount=200) then raise exception 'Versioned tier or unchanged tier assertion failed';end if;
 begin
  perform public.crm_save_catalog_product(v_id,v_old_ver,v_prefix||'Stale',v_prefix||'SKU','OTHER',null,5,'[]'::jsonb);
  raise exception 'Stale catalog unexpectedly passed';
 exception when serialization_failure then null;
 end;
 select updated_at into v_ver from public.products where id=v_id;
 begin
  perform public.crm_save_catalog_product(v_id,v_ver,v_prefix||'Bad tier',v_prefix||'SKU','OTHER',null,5,jsonb_build_array(jsonb_build_object('id',v_new,'label','Invalid','amount',-2,'retire',false)));
  raise exception 'Negative tier unexpectedly passed';
 exception when others then if sqlerrm not like '%Invalid price tier%' then raise;end if;
 end;
 if not exists(select 1 from public.product_prices where id=v_new and is_active and amount=120) or not exists(select 1 from public.products where id=v_id and name=v_prefix||'Catalog') then raise exception 'Partial catalog write survived failed update';end if;
 perform public.crm_save_catalog_product(v_id,v_ver,v_prefix||'Catalog',v_prefix||'SKU','OTHER',null,5,jsonb_build_array(jsonb_build_object('id',v_other,'retire',true)));
 if not exists(select 1 from public.product_prices where id=v_other and not is_active and amount=200) or not exists(select 1 from public.product_prices where id=v_new and is_active) then raise exception 'Retirement did not preserve other tier/history';end if;
 v_items:=jsonb_build_array(jsonb_build_object('product_id',v_id,'price_id',v_new,'item_name',v_prefix||'Catalog','sku_snapshot',v_prefix||'SKU','division','OTHER','quantity',1,'unit_price',120,'unit_cost',5));
 begin
  perform public.crm_create_customer_sale(v_prefix||'BAD',v_prefix||'Bad Customer',null,null,v_items,0,121,'CASH',null,v_today-2,v_today-1);
  raise exception 'Overpayment unexpectedly passed';
 exception when others then if sqlerrm not like '%Payment exceeds order total%' then raise;end if;
 end;
 if exists(select 1 from public.customers where name=v_prefix||'Bad Customer') or exists(select 1 from public.orders where order_number=v_prefix||'BAD') then raise exception 'Failed sale left orphan/customer or order';end if;
 v_order:=public.crm_create_customer_sale(v_prefix||'ORDER',v_prefix||'Customer',null,null,v_items,0,120,'CASH',null,v_today-2,v_today-1);
 v_retry:=public.crm_create_customer_sale(v_prefix||'ORDER',v_prefix||'Customer',null,null,v_items,0,120,'CASH',null,v_today-2,v_today-1);
 if v_order is distinct from v_retry then raise exception 'Idempotency order ID mismatch';end if;
 if (select count(*) from public.customers where name=v_prefix||'Customer')<>1 or (select count(*) from public.payments where order_id=v_order and payment_date=v_today-1 and amount=120)<>1 or not exists(select 1 from public.orders where id=v_order and order_date=v_today-2) then raise exception 'Duplicate or payment date assertion failed';end if;
 if not exists(select 1 from public.financial_transactions f join public.payments p on p.id=f.source_id where p.order_id=v_order and f.event_type='PAYMENT_RECEIVED' and f.occurred_on=v_today-1 and f.amount=120) or not exists(select 1 from public.financial_transactions where source_id=v_order and event_type='SALE' and occurred_on=v_today-2) then raise exception 'Journal date mismatch';end if;
 begin
  perform public.crm_create_customer_sale(v_prefix||'ORDER',v_prefix||'Another Customer',null,null,v_items,0,120,'CASH',null,v_today-2,v_today-1);
  raise exception 'Different replay unexpectedly passed';
 exception when unique_violation then null;
 end;
 reset role;
end $audit$;
rollback;
select count(*) as synthetic_products_remaining from public.products where sku like 'AUDIT-ROLLBACK-SALES-20261225-X7K-%';
