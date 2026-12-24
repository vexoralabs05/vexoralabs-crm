-- Execute in staging or an explicitly authorized rollback transaction.
-- Synthetic identities only. No real customer or business data is displayed.
begin;
select set_config('cost_test.owner_claims',(
 select jsonb_build_object('sub',a.user_id,'role','authenticated','session_id',s.id,'aal','aal2')::text
 from private.protected_super_admins a
 join public.profiles p on p.id=a.user_id and p.is_active and p.role='CEO'
 cross join lateral(select id from auth.sessions where user_id=a.user_id and (not_after is null or not_after>now()) order by created_at desc nulls last limit 1)s
 limit 1),true) is not null;
select set_config('cost_test.marker','COST-TEST-'||replace(gen_random_uuid()::text,'-',''),true) is not null;
select set_config('cost_test.user',gen_random_uuid()::text,true) is not null;
select set_config('cost_test.session',gen_random_uuid()::text,true) is not null;
insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
values(current_setting('cost_test.user')::uuid,'authenticated','authenticated',current_setting('cost_test.marker')||'@example.invalid',now(),now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at)
values(current_setting('cost_test.session')::uuid,current_setting('cost_test.user')::uuid,now(),now());
insert into public.profiles(id,display_name,role,is_active)
values(current_setting('cost_test.user')::uuid,'Synthetic cost access staff','ADMIN',true);
insert into public.admin_permissions(user_id,permissions)
values(current_setting('cost_test.user')::uuid,'{"sales_orders":{"view":true,"create":true},"customers":{"view":true,"create":true,"update":true}}'::jsonb);
with p as (
 insert into public.products(sku,name,division,unit_cost) values(current_setting('cost_test.marker'),'Synthetic catalogue','OTHER',43.25)
 returning id
) select set_config('cost_test.product',id::text,true) is not null from p;

set local role authenticated;
do $test$
declare actor uuid:=current_setting('cost_test.user')::uuid; product uuid:=current_setting('cost_test.product')::uuid;
 customer uuid; sale uuid; item uuid; birth timestamptz; creator uuid; marker text:=current_setting('cost_test.marker');
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',current_setting('cost_test.session'),'role','authenticated','aal','aal2')::text,true);
 if not private.has_admin_permission('sales_orders','create') or private.has_admin_permission('products','view') or public.current_user_is_super_admin() then raise exception 'Staff fixture permission mismatch';end if;
 if not exists(select 1 from public.products p where p.id=product and p.name='Synthetic catalogue') then raise exception 'Sales catalogue blocked';end if;
 begin perform p.unit_cost from public.products p where p.id=product;raise exception 'Direct catalog cost leaked';exception when insufficient_privilege then null;end;
 begin perform p.id from public.products p where p.unit_cost=43.25;raise exception 'Catalog cost filter leaked';exception when insufficient_privilege then null;end;
 begin perform public.crm_catalog_costs(array[product]);raise exception 'Catalog cost RPC leaked';exception when insufficient_privilege then null;end;
 insert into public.customers(customer_code,name) values(marker,'Synthetic customer') returning id,created_at,created_by into customer,birth,creator;
 if creator is distinct from actor or birth is null then raise exception 'Creation metadata not assigned';end if;
 begin update public.customers set created_by=gen_random_uuid() where id=customer;raise exception 'Creator overwrite allowed';exception when insufficient_privilege then null;end;
 begin update public.customers set id=gen_random_uuid() where id=customer;raise exception 'Identity overwrite allowed';exception when insufficient_privilege then null;end;
 begin update public.customers set created_at=now()-interval '1 year' where id=customer;raise exception 'Creation timestamp overwrite allowed';exception when insufficient_privilege then null;end;
 begin insert into public.customers(id,customer_code,name,created_at,created_by) values(gen_random_uuid(),marker||'-spoof','Synthetic spoof',now()-interval '1 year',gen_random_uuid());raise exception 'Creation metadata spoof allowed';exception when insufficient_privilege then null;end;
 update public.customers set name='Synthetic edited customer' where id=customer;
 if not exists(select 1 from public.customers c where c.id=customer and c.name='Synthetic edited customer' and c.created_at=birth and c.created_by=creator) then raise exception 'Legitimate customer update did not preserve metadata';end if;
 sale:=public.create_order_with_items(marker,customer,jsonb_build_array(jsonb_build_object('product_id',product,'item_name','Synthetic ledger line','division','OTHER','quantity',1,'unit_price',100,'unit_cost',0)),0,0,'CASH',null,current_date);
 select oi.id into item from public.order_items oi where oi.order_id=sale and oi.unit_price=100;
 if item is null then raise exception 'Sales item ordinary read blocked';end if;
 begin perform oi.unit_cost from public.order_items oi where oi.id=item;raise exception 'Direct order cost leaked';exception when insufficient_privilege then null;end;
 begin perform public.crm_order_item_costs(array[item]);raise exception 'Order cost RPC leaked';exception when insufficient_privilege then null;end;
 perform set_config('cost_test.item',item::text,true);
end $test$;
reset role;
-- Same synthetic staff delegated catalog view is allowed to read current catalog
-- cost; historical line-level reporting remains CEO-only.
update public.admin_permissions set permissions='{"sales_orders":{"view":true},"products":{"view":true}}'
 where user_id=current_setting('cost_test.user')::uuid;
set local role authenticated;
do $test$
declare product uuid:=current_setting('cost_test.product')::uuid; item uuid:=current_setting('cost_test.item')::uuid;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('cost_test.user'),'session_id',current_setting('cost_test.session'),'role','authenticated','aal','aal2')::text,true);
 if not exists(select 1 from public.crm_catalog_costs(array[product]) where unit_cost=43.25) then raise exception 'Authorized product cost read failed';end if;
 begin perform public.crm_order_item_costs(array[item]);raise exception 'Historical cost leaked to nonCEO product viewer';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',current_setting('cost_test.owner_claims'),true);
 if not public.current_user_is_super_admin() then raise exception 'Valid owner fixture session required';end if;
 if not exists(select 1 from public.crm_catalog_costs(array[product]) where unit_cost=43.25) then raise exception 'Owner catalog cost unavailable';end if;
 if not exists(select 1 from public.crm_order_item_costs(array[item]) where unit_cost=43.25) then raise exception 'Staff-supplied forged cost persisted or owner cost unavailable';end if;
 begin perform p.unit_cost from public.products p where p.id=product;raise exception 'Owner bypassed explicit column gateway';exception when insufficient_privilege then null;end;
end $test$;
reset role;
rollback;
select 'PASS synthetic sales and customer permissions, owner/product cost gateways, server cost snapshot; transaction rolled back' as result;
