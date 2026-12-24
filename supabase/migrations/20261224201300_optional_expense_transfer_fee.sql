-- Add separate optional transfer-fee metadata without rewriting existing base amounts.
alter table public.expenses add column if not exists transfer_fee numeric(14,2) not null default 25 check (transfer_fee in (0,25));
alter table public.financial_transactions add column if not exists expense_transfer_fee numeric(14,2) check (expense_transfer_fee in (0,25));
-- Legacy expense journal rows have NULL (interpreted as default LKR25 for canonical expense events).
-- Newly created or newly paid expense journal rows snapshot the chosen fee.
create or replace function private.capture_expense_transfer_fee()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 select e.transfer_fee into new.expense_transfer_fee from public.expenses e where e.id=new.source_id;
 if new.expense_transfer_fee is null then raise exception 'Expense not found for journal event'; end if;
 return new;
end;$$;
revoke all on function private.capture_expense_transfer_fee() from public,anon,authenticated;
drop trigger if exists expense_fee_snapshot on public.financial_transactions;
create trigger expense_fee_snapshot before insert on public.financial_transactions for each row
when(new.source_table='expenses' and new.event_type in ('EXPENSE_ACCRUED','EXPENSE_PAID'))
execute function private.capture_expense_transfer_fee();

create or replace function private.create_expense_with_fee(
 p_expense_number text,p_category text,p_division text,p_description text,p_amount numeric,
 p_expense_date date,p_vendor text,p_is_paid boolean,p_transfer_fee numeric
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_id uuid;
begin
 if v_actor is null or not private.has_admin_permission('expenses','create') then raise exception 'Expense create permission required' using errcode='42501';end if;
 if p_transfer_fee is null or p_transfer_fee not in (0,25) then raise exception 'Transfer fee must be 0 or 25 LKR';end if;
 if p_description is null or length(btrim(p_description))=0 or p_expense_date is null or not isfinite(p_expense_date)
    or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2)
    or p_amount>=1000000000000 then raise exception 'Enter valid name, date and base amount';end if;
 v_id:=private.create_expense(p_expense_number,p_category,p_division,p_description,p_amount,p_expense_date,nullif(btrim(p_vendor),''),'OTHER',p_is_paid,null,null);
 if p_transfer_fee<>25 then
  update public.expenses set transfer_fee=p_transfer_fee where id=v_id;
  update public.financial_transactions set expense_transfer_fee=p_transfer_fee
   where source_table='expenses' and source_id=v_id and event_type in ('EXPENSE_ACCRUED','EXPENSE_PAID');
 end if;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(v_actor,'CREATE','EXPENSE FEES',v_id,jsonb_build_object('transfer_fee',p_transfer_fee,'base_amount',p_amount));
 return v_id;
end;$$;
create or replace function public.create_expense_with_fee(
 p_expense_number text,p_category text,p_division text,p_description text,p_amount numeric,
 p_expense_date date,p_vendor text,p_is_paid boolean,p_transfer_fee numeric
) returns uuid language sql security invoker set search_path='' as $$
 select private.create_expense_with_fee($1,$2,$3,$4,$5,$6,$7,$8,$9);
$$;
revoke all on function private.create_expense_with_fee(text,text,text,text,numeric,date,text,boolean,numeric) from public,anon;
revoke all on function public.create_expense_with_fee(text,text,text,text,numeric,date,text,boolean,numeric) from public,anon;
grant execute on function private.create_expense_with_fee(text,text,text,text,numeric,date,text,boolean,numeric) to authenticated;
grant execute on function public.create_expense_with_fee(text,text,text,text,numeric,date,text,boolean,numeric) to authenticated;

create or replace function private.edit_expense_with_fee(
 p_expense_id uuid,p_expected_updated_at timestamptz,p_description text,p_amount numeric,
 p_expense_date date,p_category text,p_division text,p_vendor text,p_payment_status text,p_transfer_fee numeric
) returns void language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_old public.expenses%rowtype;
begin
 if v_actor is null or not private.is_vexora_ceo() then raise exception 'Owner access required' using errcode='42501';end if;
 if p_transfer_fee is null or p_transfer_fee not in (0,25) then raise exception 'Transfer fee must be 0 or 25 LKR';end if;
 select * into v_old from public.expenses where id=p_expense_id for update;
 if not found then raise exception 'Expense not found';end if;
 if v_old.payment_status not in ('PAID','UNPAID') and v_old.transfer_fee is distinct from p_transfer_fee then raise exception 'Partially paid or voided records require a separate payment correction';end if;
 perform private.edit_expense(p_expense_id,p_expected_updated_at,p_description,p_amount,p_expense_date,p_category,p_division,p_vendor,p_payment_status);
 if v_old.transfer_fee is distinct from p_transfer_fee then
  update public.expenses set transfer_fee=p_transfer_fee where id=p_expense_id;
 end if;
 -- On conflict the canonical rows retain their old metadata, so explicitly synchronize it.
 update public.financial_transactions set expense_transfer_fee=p_transfer_fee
 where source_table='expenses' and source_id=p_expense_id and event_type in ('EXPENSE_ACCRUED','EXPENSE_PAID') and expense_transfer_fee is distinct from p_transfer_fee;
 if v_old.transfer_fee is distinct from p_transfer_fee then
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'UPDATE','EXPENSE FEES',p_expense_id,jsonb_build_object('old_transfer_fee',v_old.transfer_fee,'new_transfer_fee',p_transfer_fee));
 end if;
end;$$;
create or replace function public.edit_expense_with_fee(
 p_expense_id uuid,p_expected_updated_at timestamptz,p_description text,p_amount numeric,
 p_expense_date date,p_category text,p_division text,p_vendor text,p_payment_status text,p_transfer_fee numeric
) returns void language sql security invoker set search_path='' as $$
 select private.edit_expense_with_fee($1,$2,$3,$4,$5,$6,$7,$8,$9,$10);
$$;
revoke all on function private.edit_expense_with_fee(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric) from public,anon;
revoke all on function public.edit_expense_with_fee(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric) from public,anon;
grant execute on function private.edit_expense_with_fee(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric) to authenticated;
grant execute on function public.edit_expense_with_fee(uuid,timestamptz,text,numeric,date,text,text,text,text,numeric) to authenticated;
notify pgrst,'reload schema';
