drop policy if exists canva_customers_ceo_all on public.canva_customers;
create policy canva_customers_active_read on public.canva_customers
for select to authenticated
using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy canva_customers_ceo_insert on public.canva_customers
for insert to authenticated with check (private.is_vexora_ceo());
create policy canva_customers_ceo_update on public.canva_customers
for update to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
create policy canva_customers_ceo_delete on public.canva_customers
for delete to authenticated using (private.is_vexora_ceo());