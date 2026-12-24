-- CEO-only atomic expense corrections. Existing records are not modified by migration.
create or replace function private.edit_expense(
 p_expense_id uuid, p_expected_updated_at timestamptz, p_description text,
 p_amount numeric, p_expense_date date, p_category text, p_division text,
 p_vendor text, p_payment_status text
) returns void language plpgsql security definer set search_path=''
as $$
declare
 v_actor uuid:=auth.uid();
 v_old public.expenses%rowtype;
 v_old_paid public.financial_transactions%rowtype;
 v_paid_date date;
begin
 if v_actor is null or not private.is_vexora_ceo() then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 select * into v_old from public.expenses where id=p_expense_id for update;
 if not found then raise exception 'Expense not found'; end if;
 if p_expected_updated_at is null or p_expected_updated_at is distinct from v_old.updated_at then
  raise exception 'Expense changed since opening. Reload and try again.' using errcode='40001';
 end if;
 if p_description is null or length(btrim(p_description))=0 or p_amount is null
    or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2)
    or p_amount>=1000000000000 or p_expense_date is null or not isfinite(p_expense_date) then
  raise exception 'Enter a name, valid date and positive amount with at most two decimals';
 end if;
 if p_category is null or p_category not in ('SERVER','SOFTWARE','MARKETING','OPERATIONS','DELIVERY','OTHER')
    or p_division is null or p_division not in ('VPN','DIGITAL','CLOTHING','OTHER') then
  raise exception 'Invalid category or division';
 end if;
 if v_old.payment_status not in ('PAID','UNPAID') then
  if p_payment_status is distinct from v_old.payment_status or p_amount is distinct from v_old.amount
     or p_expense_date is distinct from v_old.expense_date then
   raise exception 'Partially paid or voided records require a separate payment correction';
  end if;
 elsif p_payment_status is null or p_payment_status not in ('PAID','UNPAID') then
  raise exception 'Choose Paid or Unpaid';
 end if;
 select * into v_old_paid from public.financial_transactions
 where event_key='EXPENSE_PAID:'||p_expense_id::text and source_table='expenses'
 and source_id=p_expense_id and event_type='EXPENSE_PAID' for update;
 update public.expenses set description=btrim(p_description), amount=p_amount,
  expense_date=p_expense_date, category=p_category, division=p_division,
  vendor=nullif(btrim(p_vendor),''),payment_status=p_payment_status,updated_at=clock_timestamp()
  where id=p_expense_id;
 -- Match existing journal convention used by audited sale corrections. Keep the canonical
 -- event keys unique and retain any distinct historical payment date.
 if v_old.payment_status in ('PAID','UNPAID') then
  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('EXPENSE_ACCRUED:'||p_expense_id::text,'EXPENSE_ACCRUED','OUT',p_amount,'LKR',p_expense_date,'expenses',p_expense_id,btrim(p_description),v_actor)
  on conflict(event_key) do update set amount=excluded.amount,occurred_on=excluded.occurred_on,description=excluded.description;
  if p_payment_status='PAID' then
   v_paid_date:=case when v_old_paid.id is not null and v_old_paid.occurred_on<>v_old.expense_date then v_old_paid.occurred_on else p_expense_date end;
   insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
   values('EXPENSE_PAID:'||p_expense_id::text,'EXPENSE_PAID','OUT',p_amount,'LKR',v_paid_date,'expenses',p_expense_id,btrim(p_description),v_actor)
   on conflict(event_key) do update set amount=excluded.amount,occurred_on=excluded.occurred_on,description=excluded.description;
  else
   delete from public.financial_transactions where event_key='EXPENSE_PAID:'||p_expense_id::text
    and source_table='expenses' and source_id=p_expense_id and event_type='EXPENSE_PAID';
  end if;
 else
  update public.financial_transactions set description=btrim(p_description)
  where source_table='expenses' and source_id=p_expense_id and event_type in ('EXPENSE_PAID','EXPENSE_ACCRUED');
 end if;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(v_actor,'UPDATE','EXPENSES',p_expense_id,jsonb_build_object(
  'expense_number',v_old.expense_number,
  'old',jsonb_build_object('description',v_old.description,'amount',v_old.amount,'date',v_old.expense_date,'category',v_old.category,'division',v_old.division,'vendor',v_old.vendor,'status',v_old.payment_status,'paid_date',v_old_paid.occurred_on),
  'new',jsonb_build_object('description',btrim(p_description),'amount',p_amount,'date',p_expense_date,'category',p_category,'division',p_division,'vendor',nullif(btrim(p_vendor),''),'status',p_payment_status,'paid_date',v_paid_date)
 ));
end;
$$;
create or replace function public.edit_expense(
 p_expense_id uuid, p_expected_updated_at timestamptz, p_description text,
 p_amount numeric, p_expense_date date, p_category text, p_division text,
 p_vendor text, p_payment_status text
) returns void language sql security invoker set search_path=''
as $$ select private.edit_expense($1,$2,$3,$4,$5,$6,$7,$8,$9); $$;
revoke all on function private.edit_expense(uuid,timestamptz,text,numeric,date,text,text,text,text) from public,anon;
revoke all on function public.edit_expense(uuid,timestamptz,text,numeric,date,text,text,text,text) from public,anon;
grant execute on function private.edit_expense(uuid,timestamptz,text,numeric,date,text,text,text,text) to authenticated;
grant execute on function public.edit_expense(uuid,timestamptz,text,numeric,date,text,text,text,text) to authenticated;
notify pgrst, 'reload schema';
