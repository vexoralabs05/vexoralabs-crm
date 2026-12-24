-- No records are removed. Restrict direct bulk access to subscription secrets
-- and imported provider payloads; usage links stay available through a scoped RPC.
alter policy vpn_imports_admin_select on public.vpn_imports
using (private.is_vexora_ceo());
alter policy vpn_imports_admin_update on public.vpn_imports
using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
alter policy vpn_imports_admin_delete on public.vpn_imports using (private.is_vexora_ceo());

revoke select on public.subscriptions from authenticated;
grant select (id,customer_id,order_item_id,provider_order_id,plan_name,connection_type,data_allowance,
 internet_package,start_date,expiry_date,selling_price,status,parser_version,notes,created_by,created_at,updated_at)
 on public.subscriptions to authenticated;

create function private.crm_subscription_usage_link(p_subscription_id uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare v_link text;
begin
 if auth.uid() is null or not (private.is_vexora_ceo() or
    (private.has_admin_permission('vpn_subscriptions','view') and
    (private.has_admin_permission('vpn_subscriptions','create') or private.has_admin_permission('vpn_subscriptions','update')))) then
  raise exception 'Subscription link access requires authorized VPN operations' using errcode='42501';
 end if;
 select usage_url into v_link from public.subscriptions where id=p_subscription_id;
 if v_link is not null and v_link !~* '^https://' then return null; end if;
 return v_link;
end $$;
create function public.crm_subscription_usage_link(p_subscription_id uuid) returns text
language sql stable security invoker set search_path=''
as $$ select private.crm_subscription_usage_link($1); $$;
revoke all on function private.crm_subscription_usage_link(uuid),public.crm_subscription_usage_link(uuid) from public,anon,authenticated;
grant execute on function private.crm_subscription_usage_link(uuid),public.crm_subscription_usage_link(uuid) to authenticated;
notify pgrst,'reload schema';
