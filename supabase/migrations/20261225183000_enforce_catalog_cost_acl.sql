-- Apply only after verifying compatible frontend asset deployment. Neither restriction edits existing rows.
revoke select on public.products,public.order_items from public,anon,authenticated;
revoke select(unit_cost) on public.products,public.order_items from public,anon,authenticated;
grant select(id,sku,name,division,category,description,track_stock,stock_quantity,is_active,created_by,created_at,updated_at)
 on public.products to authenticated;
grant select(id,order_id,product_id,price_id,item_name,sku_snapshot,division,quantity,unit_price,line_total,created_at)
 on public.order_items to authenticated;


revoke insert,update,delete,truncate,references,trigger on public.products,public.product_prices from public,anon,authenticated;
-- No per-column grants may preserve alternate client mutation authority.
do $$ declare r record;begin
 for r in select table_name,column_name,privilege_type,grantee from information_schema.column_privileges where table_schema='public' and table_name in ('products','product_prices') and privilege_type in ('INSERT','UPDATE','REFERENCES') and grantee in ('PUBLIC','anon','authenticated')
 loop execute format('revoke %s (%I) on public.%I from %s',r.privilege_type,r.column_name,r.table_name,case when r.grantee='PUBLIC' then 'PUBLIC' else quote_ident(r.grantee) end);end loop;
end $$;


notify pgrst,'reload schema';
