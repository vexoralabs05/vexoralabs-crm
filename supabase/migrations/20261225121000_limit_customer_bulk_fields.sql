-- Apply after compatible frontend release. Existing customer fields stay stored.
-- Sensitive customer notes and addresses are not needed by current CRM list, reporting or sale flows.
revoke select on public.customers from authenticated;
grant select (id,customer_code,name,customer_type,phone,email,company,internet_provider,internet_package,telegram,created_by,created_at,updated_at,month_key)
 on public.customers to authenticated;

notify pgrst,'reload schema';
