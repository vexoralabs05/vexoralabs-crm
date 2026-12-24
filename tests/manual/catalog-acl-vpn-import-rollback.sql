-- Explicitly authorized disposable regression test only; no permanent changes.
begin;
do $audit$
declare v_owner uuid;v_session uuid;v_claims jsonb; v_id uuid;v_price uuid;v_version timestamptz;v_code text:='AUDIT-CATALOG-ACL-X7K-20261225';
v_sub uuid;v_base numeric;v_data text;v_today date:=(now() at time zone 'Asia/Colombo')::date;
begin
 if has_table_privilege('authenticated','public.products','INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated','public.products','INSERT,UPDATE') or
    has_table_privilege('authenticated','public.product_prices','INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('authenticated','public.product_prices','INSERT,UPDATE') then raise exception 'Client catalog mutation privilege remains';end if;
 if has_function_privilege('authenticated','public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text)','EXECUTE') or has_function_privilege('authenticated','private.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text)','EXECUTE') then raise exception 'Legacy VPN import still callable';end if;
 select p.user_id,s.id into v_owner,v_session from private.protected_super_admins p join auth.sessions s on s.user_id=p.user_id join auth.users u on u.id=p.user_id join public.profiles pr on pr.id=p.user_id where pr.role='CEO' and pr.is_active and u.email_confirmed_at is not null and (s.not_after is null or s.not_after>now()) and (u.banned_until is null or u.banned_until<=now()) order by s.updated_at desc limit 1;
 if v_owner is null then raise exception 'No active protected owner session';end if;
 v_claims:=jsonb_build_object('sub',v_owner,'session_id',v_session,'role','authenticated');
 -- Use only an authenticated SQL test role and synthetic inputs.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'session_id',gen_random_uuid(),'role','authenticated')::text,true);
 set local role authenticated;
 begin
  perform public.crm_set_product_status(gen_random_uuid(),null,false);
  raise exception 'Unauthorized status change passed';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.crm_save_catalog_product(null,null,v_code||'denied',v_code||'denied','OTHER',null,null,'[]'::jsonb);
  raise exception 'Unauthorized catalog creation passed';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claims',v_claims::text,true);
 if not public.current_user_is_super_admin() then raise exception 'Owner session guard failed';end if;
 v_id:=public.crm_save_catalog_product(null,null,v_code,v_code,'OTHER',null,5,'[{"label":"Tier","amount":100,"data_allowance":"100 GB","validity_days":30,"retire":false}]'::jsonb);
 select id into v_price from public.product_prices where product_id=v_id and is_active;
 select updated_at into v_version from public.products where id=v_id;
 begin
  update public.products set is_active=false where id=v_id;raise exception 'Direct DML unexpectedly allowed';
 exception when insufficient_privilege then null;
 end;
 begin
  update public.product_prices set amount=0 where id=v_price;raise exception 'Direct price DML unexpectedly allowed';
 exception when insufficient_privilege then null;
 end;
 perform public.crm_set_product_status(v_id,v_version,false);
 if exists(select 1 from public.products where id=v_id and is_active) then raise exception 'Archive did not work';end if;
 begin
  perform public.crm_set_product_status(v_id,v_version,true);raise exception 'Stale restore unexpectedly allowed';
 exception when serialization_failure then null;
 end;
 select updated_at into v_version from public.products where id=v_id;
 perform public.crm_set_product_status(v_id,v_version,true);
 if not exists(select 1 from public.products where id=v_id and is_active) or not exists(select 1 from public.product_prices where id=v_price and amount=100 and is_active) then raise exception 'Restore changed catalog tiers';end if;
 -- Choose one existing unambiguous current VPN offer without exposing prices or changing real catalog records.
 select pp.data_allowance,pp.amount into v_data,v_base from public.products p join public.product_prices pp on pp.product_id=p.id
 where p.sku='VPN-SG' and p.is_active and pp.is_active and pp.data_allowance is not null and pp.effective_from<=v_today and (pp.effective_until is null or pp.effective_until>=v_today)
 and not exists(select 1 from public.product_prices q where q.product_id=p.id and q.id<>pp.id and q.is_active and q.effective_from>=pp.effective_from and q.effective_from<=v_today and (q.effective_until is null or q.effective_until>=v_today) and regexp_replace(regexp_replace(lower(trim(coalesce(q.data_allowance,''))), '\s*gb\s*$', '', 'i'),'\s+','','g')=regexp_replace(regexp_replace(lower(trim(pp.data_allowance)), '\s*gb\s*$', '', 'i'),'\s+','','g'))
 order by pp.id limit 1;
 if v_data is null then raise exception 'No unambiguous active VPN offer for authorized rollback check';end if;
 begin
  perform public.import_vpn_sale(v_code||'-DENIED',v_code||'-DENIED','Network','ROUTER',v_data,v_today+30,'https://example.invalid/sub/test','',false,'CASH');
  raise exception 'Legacy public import unexpectedly allowed';
 exception when insufficient_privilege then null;
 end;
 v_sub:=public.import_vpn_sale_with_ip(v_code||'-VPN',v_code||'-Customer','Network','ROUTER',v_data,v_today+30,'https://example.invalid/sub/test',E'Order: test\nPackage: Network Sri Lankan IP (ROUTER)',true,'CASH',false);
 if not exists(select 1 from public.subscriptions where id=v_sub and selling_price=v_base+150) or not exists(select 1 from public.orders where order_number=v_code||'-VPN' and total_amount=v_base+150) then raise exception 'Canonical raw marker surcharge not applied';end if;
 reset role;
end $audit$;
rollback;
select (select count(*) from public.products where sku like 'AUDIT-CATALOG-ACL-X7K-20261225%') synthetic_products,(select count(*) from public.orders where order_number like 'AUDIT-CATALOG-ACL-X7K-20261225%') synthetic_orders,(select count(*) from public.customers where name like 'AUDIT-CATALOG-ACL-X7K-20261225%') synthetic_customers;
