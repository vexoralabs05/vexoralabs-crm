-- Optional direct product expense attribution. Existing expenses remain shared/unassigned.
alter table public.expenses add column if not exists product_id uuid references public.products(id) on delete restrict;
create index if not exists expenses_product_id_idx on public.expenses(product_id) where product_id is not null;

-- Keep old RPC contract intact. New wrappers preserve atomic journal/fee operations.
create or replace function private.create_expense_with_product(
 p_expense_number text,p_category text,p_division text,p_description text,p_amount numeric,
 p_expense_date date,p_vendor text,p_is_paid boolean,p_transfer_fee numeric,p_product_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_id uuid;
begin
 if v_actor is null or not private.has_admin_permission('expenses','create') then raise exception 'Expense create permission required' using errcode='42501';end if;
 if p_product_id is not null then
  perform 1 from public.products where id=p_product_id and division=p_division for key share;
  if not found then raise exception 'Select a product from the expense division';end if;
 end if;
 v_id:=private.create_expense_with_fee(p_expense_number,p_category,p_division,p_description,p_amount,p_expense_date,p_vendor,p_is_paid,p_transfer_fee);
 if p_product_id is not null then
  update public.expenses set product_id=p_product_id where id=v_id;
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CREATE','EXPENSES',v_id,jsonb_build_object('product_id',p_product_id));
 end if;
 return v_id;
end;$$;
create or replace function public.create_expense_with_product(
 p_expense_number text,p_category text,p_division text,p_description text,p_amount numeric,
 p_expense_date date,p_vendor text,p_is_paid boolean,p_transfer_fee numeric,p_product_id uuid
) returns uuid language sql security invoker set search_path='' as $$
 select private.create_expense_with_product($1,$2,$3,$4,$5,$6,$7,$8,$9,$10);
$$;
revoke all on function private.create_expense_with_product(text,text,text,text,numeric,date,text,boolean,numeric,uuid) from public,anon;
revoke all on function public.create_expense_with_product(text,text,text,text,numeric,date,text,boolean,numeric,uuid) from public,anon;
grant execute on function private.create_expense_with_product(text,text,text,text,numeric,date,text,boolean,numeric,uuid) to authenticated;
grant execute on function public.create_expense_with_product(text,text,text,text,numeric,date,text,boolean,numeric,uuid) to authenticated;

create or replace function private.edit_expense_with_product(
 p_expense_id uuid,p_expected_updated_at timestamptz,p_description text,p_amount numeric,
 p_expense_date date,p_category text,p_division text,p_vendor text,p_payment_status text,p_transfer_fee numeric,p_product_id uuid
) returns void language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_old public.expenses%rowtype;
begin
 if v_actor is null or not private.is_vexora_ceo() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into v_old from public.expenses where id=p_expense_id for update;
 if not found then raise exception 'Expense not found';end if;
 if p_product_id is not null and (p_product_id is distinct from v_old.product_id or p_division is distinct from v_old.division) then
  perform 1 from public.products where id=p_product_id and division=p_division for key share;
  if not found then raise exception 'Select a product from the expense division';end if;
 end if;
 perform private.edit_expense_with_fee(p_expense_id,p_expected_updated_at,p_description,p_amount,p_expense_date,p_category,p_division,p_vendor,p_payment_status,p_transfer_fee);
 if v_old.product_id is distinct from p_product_id then
  update public.expenses set product_id=p_product_id where id=p_expense_id;
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'UPDATE','EXPENSES',p_expense_id,jsonb_build_object('old_product_id',v_old.product_id,'new_product_id',p_product_id));
 end if;
end;$$;
create or replace function public.edit_expense_with_product(
 p_expense_id uuid,p_expected_updated_at timestamptz,p_description text,p_amount numeric,
 p_expense_date date,p_category text,p_division text,p_vendor text,p_payment_status text,p_transfer_fee numeric,p_product_id uuid
) returns void language sql security invoker set search_path='' as $$
 select private.edit_expense_with_product($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11);
$$;
revoke all on function private.edit_expense_with_product(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric,uuid) from public,anon;
revoke all on function public.edit_expense_with_product(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric,uuid) from public,anon;
grant execute on function private.edit_expense_with_product(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric,uuid) to authenticated;
grant execute on function public.edit_expense_with_product(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric,uuid) to authenticated;
notify pgrst,'reload schema';
