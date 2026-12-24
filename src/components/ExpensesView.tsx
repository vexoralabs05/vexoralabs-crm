import { useEffect, useState, useCallback } from 'react'
import type { FormEvent } from 'react'
import { CalendarDays, Pencil, Plus, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'

type Expense = Tables<'expenses'>
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',minimumFractionDigits:0,maximumFractionDigits:2}).format(n)
const expenseCode=()=> 'EXP-' + crypto.randomUUID().slice(0,8).toUpperCase()
const categories=['SERVER','SOFTWARE','MARKETING','OPERATIONS','DELIVERY','OTHER']
const divisions=['VPN','DIGITAL','CLOTHING','OTHER']
export default function ExpensesView({isSuperAdmin,canCreate,onSaved}:{isSuperAdmin:boolean;canCreate:boolean;onSaved:()=>Promise<void>}){
 const [rows,setRows]=useState<Expense[]>([])
 const [month,setMonth]=useState(today().slice(0,7))
 const [open,setOpen]=useState(false)
 const [editing,setEditing]=useState<Expense|null>(null)
 const [description,setDescription]=useState('')
 const [amount,setAmount]=useState('')
 const [date,setDate]=useState(today)
 const [category,setCategory]=useState('SERVER')
 const [division,setDivision]=useState('VPN')
 const [vendor,setVendor]=useState('')
 const [status,setStatus]=useState('PAID')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [loading,setLoading]=useState(false)
 const historic=!!editing&&!['PAID','UNPAID'].includes(editing.payment_status)
 const load=useCallback(async()=>{
  if(!month)return
  setLoading(true)
  const [year,n]=month.split('-').map(Number)
  const from=new Date(Date.UTC(year,n-1,1)).toISOString().slice(0,10)
  const to=new Date(Date.UTC(year,n,1)).toISOString().slice(0,10)
  const {data,error}=await supabase.from('expenses').select('*').gte('expense_date',from).lt('expense_date',to).order('expense_date',{ascending:false}).limit(500)
  if(!error)setRows(data??[]);else setError(error.message)
  setLoading(false)
 },[month])
 useEffect(()=>{void load()},[load])
 const begin=(x:Expense|null)=>{
  if(busy|| (x?!isSuperAdmin:!canCreate))return
  setEditing(x);setDescription(x?.description??'');setAmount(x?String(x.amount):'')
  setDate(x?.expense_date??today());setCategory(x?.category??'SERVER');setDivision(x?.division??'VPN')
  setVendor(x?.vendor??'');setStatus(x?.payment_status??'PAID');setError('');setNotice('');setOpen(true)
  window.scrollTo({top:0,behavior:'smooth'})
 }
 const close=()=>{setOpen(false);setEditing(null);setError('')}
 const save=async(e:FormEvent)=>{
  e.preventDefault()
  if(busy||(editing?!isSuperAdmin:!canCreate))return
  const n=Number(amount)
  if(!description.trim()||!date||!Number.isFinite(n)||n<=0){setError('Enter an expense name, date and positive amount.');return}
  setBusy(true);setError('');setNotice('')
  try{
   const result=editing
    ? await supabase.rpc('edit_expense',{p_expense_id:editing.id,p_expected_updated_at:editing.updated_at,p_description:description.trim(),p_amount:n,p_expense_date:date,p_category:category,p_division:division,p_vendor:vendor.trim(),p_payment_status:status})
    : await supabase.rpc('create_expense',{p_expense_number:expenseCode(),p_category:category,p_division:division,p_description:description.trim(),p_amount:n,p_expense_date:date,p_vendor:vendor.trim()||undefined,p_is_paid:status==='PAID',p_payment_method:'OTHER'})
   if(result.error)throw new Error(result.error.message)
   setNotice(editing?'Expense updated successfully.':'Expense added successfully.')
   setOpen(false);setEditing(null)
   if(date.slice(0,7)!==month)setMonth(date.slice(0,7));else await load()
   await onSaved()
  }catch(err){setError(err instanceof Error?err.message:'Unable to save expense. Try again.')}
  finally{setBusy(false)}
 }
 return <section className="content-section">
  <div className="page-heading"><div><p className="eyebrow">COST CONTROL</p><h1>Expenses</h1><p className="muted">Track server, software, marketing and operating costs.</p></div>{canCreate&&<button className="primary-btn" disabled={busy} onClick={()=>begin(null)}><Plus size={16}/> Add expense</button>}</div>
  <div className="analytics-filter panel month-toolbar"><label><CalendarDays size={14}/> Reporting month<input type="month" value={month} disabled={busy} onChange={e=>{if(e.target.value){setMonth(e.target.value);close();setNotice('')}}}/></label><span className="muted">{loading?'Loading…':rows.length+' expenses in '+month}</span></div>
  {notice&&<p className="muted" role="status">{notice}</p>}{error&&!open&&<p className="error-text" role="alert">{error}</p>}
  {open&&<form className="panel inline-form" onSubmit={save}>
   <div style={{gridColumn:'1 / -1'}}><h2>{editing?'Edit expense':'Add expense'}</h2>{editing&&<p className="muted">{editing.expense_number} · Updates the existing record and financial totals.</p>}</div>
   <label>Expense name<input value={description} onChange={e=>setDescription(e.target.value)} required placeholder="e.g. VPN purchase" disabled={busy}/></label>
   <label>Amount (LKR)<input type="number" min="0.01" step="0.01" max="999999999999.99" value={amount} onChange={e=>setAmount(e.target.value)} required disabled={busy||historic}/></label>
   <label>Expense date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required disabled={busy||historic}/></label>
   <label>Category<select value={category} onChange={e=>setCategory(e.target.value)} disabled={busy}>{categories.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <label>Division<select value={division} onChange={e=>setDivision(e.target.value)} disabled={busy}>{divisions.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <label>Vendor (optional)<input value={vendor} onChange={e=>setVendor(e.target.value)} placeholder="Supplier" disabled={busy}/></label>
   <label>Payment status<select value={status} onChange={e=>setStatus(e.target.value)} disabled={busy||historic}><option value="PAID">Paid</option><option value="UNPAID">Unpaid</option>{historic&&<option value={status}>{status}</option>}</select></label>
   {historic&&<p className="muted">Partial or voided payment details require a separate payment correction.</p>}
   {error&&<p className="error-text" role="alert">{error}</p>}
   <div className="form-actions"><button type="button" className="secondary-btn" disabled={busy} onClick={close}>Cancel</button><button className="primary-btn" disabled={busy}>{busy?'Saving…':editing?'Save changes':'Save expense'}</button></div>
  </form>}
  <div className="table-card"><table><thead><tr><th>EXPENSE</th><th>DATE</th><th>CATEGORY</th><th>DIVISION</th><th>STATUS</th><th>AMOUNT</th>{isSuperAdmin&&<th>ACTIONS</th>}</tr></thead>
  <tbody>{rows.map(x=><tr key={x.id}><td><div className="product-name"><div className="table-icon"><Wallet size={15}/></div><div><b>{x.description}</b><small>{x.expense_number}</small></div></div></td><td>{new Date(x.expense_date+'T00:00:00').toLocaleDateString()}</td><td>{x.category}</td><td>{x.division}</td><td><span className={`status-pill ${x.payment_status==='PAID'?'status-active':'status-muted'}`}>{x.payment_status}</span></td><td><b>{money(Number(x.amount))}</b></td>{isSuperAdmin&&<td><button type="button" className="secondary-btn compact" disabled={busy} onClick={()=>begin(x)} aria-label={'Edit '+x.description}><Pencil size={13}/> Edit</button></td>}</tr>)}</tbody></table>{!loading&&rows.length===0&&<div className="empty-state">No expenses recorded for {month}.</div>}</div>
 </section>
}
