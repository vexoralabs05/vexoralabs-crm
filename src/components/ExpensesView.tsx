import { useEffect, useState, useCallback, useRef } from 'react'
import type { FormEvent } from 'react'
import { Pencil, Plus, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import {allPages} from '../lib/paging'
import {downloadXlsx} from '../lib/export-xlsx'
import {exportScope} from '../lib/record-discovery'
import {useBusinessPeriod,BusinessPeriodPicker} from './BusinessPeriod'
import { EXPENSE_TRANSFER_FEE } from '../lib/overview-finance'

type Expense = Tables<'expenses'>
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',minimumFractionDigits:0,maximumFractionDigits:2}).format(n)
const expenseCode=()=> 'EXP-' + crypto.randomUUID().slice(0,8).toUpperCase()
const categories=['SERVER','SOFTWARE','MARKETING','OPERATIONS','DELIVERY','OTHER']
const divisions=['VPN','DIGITAL','CLOTHING','OTHER']
export default function ExpensesView({isSuperAdmin,canCreate,onSaved,initialOpen=false}:{isSuperAdmin:boolean;canCreate:boolean;onSaved:()=>Promise<void>;initialOpen?:boolean}){
 const [rows,setRows]=useState<Expense[]>([])
 const [products,setProducts]=useState<Pick<Tables<'products'>,'id'|'name'|'division'|'is_active'>[]>([])
 const [productId,setProductId]=useState('')
 const [productError,setProductError]=useState('')
 const report=useBusinessPeriod(),month=report.month
 const [open,setOpen]=useState(initialOpen&&canCreate)
 const [editing,setEditing]=useState<Expense|null>(null)
 const [description,setDescription]=useState('')
 const [amount,setAmount]=useState('')
 const [date,setDate]=useState(today)
 const [category,setCategory]=useState('SERVER')
 const [division,setDivision]=useState('VPN')
 const [vendor,setVendor]=useState('')
 const [status,setStatus]=useState('PAID')
 const [fee,setFee]=useState(EXPENSE_TRANSFER_FEE)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [loadingRaw,setLoading]=useState(true),[loadedMonth,setLoadedMonth]=useState('')
 const loading=loadingRaw||(!error&&loadedMonth!==month)
 const activeMonth=useRef(month);activeMonth.current=month
 const [search,setSearch]=useState(''),[filterStatus,setFilterStatus]=useState('ALL'),[page,setPage]=useState(1)
const filtered=rows.filter(x=>(filterStatus==='ALL'||x.payment_status===filterStatus)&&[x.description,x.expense_number,x.vendor,x.category,x.division,products.find(p=>p.id===x.product_id)?.name].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 const exportExpenses=()=>downloadXlsx('vexora-expenses-'+month,'Expenses',['Expense code','Expense date','Description','Category','Division','Related product','Payment status','Base (LKR)','Transfer fee (LKR)','Total with fee (LKR)'],filtered.map(x=>{const fee=x.payment_status==='VOIDED'?0:(x.transfer_fee??EXPENSE_TRANSFER_FEE);return[x.expense_number,x.expense_date,x.description,x.category,x.division,x.product_id?(products.find(p=>p.id===x.product_id)?.name??'Linked product'):'Shared / unassigned',x.payment_status,Number(x.amount),fee,Number(x.amount)+fee]}))
 const maxPage=Math.max(1,Math.ceil(filtered.length/50)),currentPage=Math.min(page,maxPage),pageRows=filtered.slice((currentPage-1)*50,currentPage*50)
 const request=useRef(0)
 const historic=!!editing&&!['PAID','UNPAID'].includes(editing.payment_status)
 const load=useCallback(async()=>{
  if(!month)return
  const token=++request.current;setLoading(true);setRows([]);setError('')
  const from=report.start,to=report.nextMonth
  try{
   const data=await allPages<Expense>((a,b)=>supabase.from('expenses').select('*').gte('expense_date',from).lt('expense_date',to).order('expense_date',{ascending:false}).order('id').range(a,b))
   if(token===request.current&&activeMonth.current===month){setRows(data);setLoadedMonth(month)}
  }catch(err){if(token===request.current)setError(err instanceof Error?err.message:'Expenses could not be loaded.')}
  finally{if(token===request.current)setLoading(false)}
 },[report.start,report.nextMonth])
 useEffect(()=>{void load();return()=>{request.current++}},[load])
 useEffect(()=>{let active=true;void(async()=>{try{const all:typeof products=[];for(let n=0;;n+=500){const {data,error}=await supabase.from('products').select('id,name,division,is_active').order('name').order('id').range(n,n+499);if(error)throw error;all.push(...(data??[]));if(!data||data.length<500)break}if(active)setProducts(all)}catch{if(active)setProductError('Product list unavailable. Existing product link is retained unless you clear it.')}})();return()=>{active=false}},[])
 const begin=(x:Expense|null)=>{
  if(busy|| (x?!isSuperAdmin:!canCreate))return
  if(open&&!window.confirm('Discard the current expense draft?'))return
  if(open)window.dispatchEvent(new Event('vexora:clear-dirty'))
  setEditing(x);setProductId(x?.product_id??'');setDescription(x?.description??'');setAmount(x?String(x.amount):'')
  setDate(x?.expense_date??today());setCategory(x?.category??'SERVER');setDivision(x?.division??'VPN')
  setVendor(x?.vendor??'');setStatus(x?.payment_status??'PAID');setFee(x?.transfer_fee??EXPENSE_TRANSFER_FEE);setError('');setNotice('');setOpen(true)
  window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
 }
 const close=()=>{setOpen(false);setEditing(null);setError('');window.dispatchEvent(new Event('vexora:clear-dirty'))}
 const save=async(e:FormEvent)=>{
  e.preventDefault()
  if(busy||(editing?!isSuperAdmin:!canCreate))return
  const n=Number(amount)
  if(!description.trim()||!date||!Number.isFinite(n)||n<=0){setError('Enter an expense name, date and positive amount.');return}
  setBusy(true);setError('');setNotice('')
  try{
   const result=editing
    ? await supabase.rpc('edit_expense_with_product',{p_expense_id:editing.id,p_expected_updated_at:editing.updated_at,p_description:description.trim(),p_amount:n,p_expense_date:date,p_category:category,p_division:division,p_vendor:vendor.trim(),p_payment_status:status,p_transfer_fee:fee,p_product_id:productId||null})
    : await supabase.rpc('create_expense_with_product',{p_expense_number:expenseCode(),p_category:category,p_division:division,p_description:description.trim(),p_amount:n,p_expense_date:date,p_vendor:vendor.trim(),p_is_paid:status==='PAID',p_transfer_fee:fee,p_product_id:productId||null})
   if(result.error)throw new Error(result.error.message)
   setNotice(editing?'Expense updated successfully.':'Expense added successfully.')
   setOpen(false);setEditing(null);window.dispatchEvent(new Event('vexora:clear-dirty'))
   if(date.slice(0,7)!==activeMonth.current)setNotice((editing?'Expense updated':'Expense added')+' in '+date.slice(0,7)+'. Reporting month kept unchanged.');else if(activeMonth.current===month)await load()
   await onSaved()
  }catch(err){setError(err instanceof Error?err.message:'Unable to save expense. Try again.')}
  finally{setBusy(false)}
 }
 return <section className="content-section">
  <div className="page-heading"><div><p className="eyebrow">COST CONTROL</p><h1>Expenses</h1><p className="muted">Track server, software, marketing and operating costs.</p></div>{canCreate&&<button className="primary-btn" disabled={busy} onClick={()=>begin(null)}><Plus size={16}/> Add expense</button>}</div>
  <div className="analytics-filter panel month-toolbar"><BusinessPeriodPicker disabled={busy} onSelect={m=>{if(!open||window.confirm('Discard the current expense draft and change reporting month?')){report.selectMonth(m);setPage(1);setFilterStatus('ALL');close();setNotice('')}}}/><span className="muted">{loading?'Loading…':rows.length+' expenses in '+month} · by expense date, full calendar month (including future-dated entries)</span></div>
  {notice&&<p className="muted" role="status">{notice}</p>}{error&&!open&&<p className="error-text" role="alert">{error}</p>}
  {open&&<form className="panel inline-form" onSubmit={save}>
   <div style={{gridColumn:'1 / -1'}}><h2>{editing?'Edit expense':'Add expense'}</h2>{editing&&<p className="muted">{editing.expense_number} · Updates the existing record and financial totals.</p>}</div>
   <label>Expense name<input value={description} onChange={e=>setDescription(e.target.value)} required placeholder="e.g. VPN purchase" disabled={busy}/></label>
   <label>Base amount (LKR)<input type="number" min="0.01" step="0.01" max="999999999999.99" value={amount} onChange={e=>setAmount(e.target.value)} required disabled={busy||historic}/></label>
   <label>Expense date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required disabled={busy||historic}/></label>
   <label>Category<select value={category} onChange={e=>setCategory(e.target.value)} disabled={busy}>{categories.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <label>Division<select value={division} onChange={e=>setDivision(e.target.value)} disabled={busy||Boolean(productId)}>{divisions.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <label>Related product (optional)<select value={productId} onChange={e=>{const id=e.target.value;setProductId(id);const product=products.find(p=>p.id===id);if(product)setDivision(product.division)}} disabled={busy}><option value="">Shared / unassigned expense</option>{productId&&!products.some(p=>p.id===productId)&&<option value={productId}>Existing linked product</option>}{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.division}{!p.is_active?' (archived)':''}</option>)}</select><small className="muted">Select only when this cost directly belongs to that product. Salary and shared costs stay unassigned.</small>{productError&&<small className="muted">{productError}</small>}</label>
   <label>Vendor (optional)<input value={vendor} onChange={e=>setVendor(e.target.value)} placeholder="Supplier" disabled={busy}/></label>
   <label>Payment status<select value={status} onChange={e=>setStatus(e.target.value)} disabled={busy||historic}><option value="PAID">Paid</option><option value="UNPAID">Unpaid</option>{historic&&<option value={status}>{status}</option>}</select></label>
   <label className="check-label"><input type="checkbox" checked={fee===EXPENSE_TRANSFER_FEE} onChange={e=>setFee(e.target.checked?EXPENSE_TRANSFER_FEE:0)} disabled={busy||historic}/> Add LKR 25 transfer fee</label><div className="panel" style={{padding:'12px',minWidth:0}}><small className="muted">Expense total</small><h3>{money(Number(amount||0)+fee)}</h3><small>Base {money(Number(amount||0))} + fee {money(fee)}</small></div>
   {historic&&<p className="muted">Partial or voided payment details require a separate payment correction.</p>}
   {error&&<p className="error-text" role="alert">{error}</p>}
   <div className="form-actions"><button type="button" className="secondary-btn" disabled={busy} onClick={()=>{if(window.confirm('Discard this expense draft?'))close()}}>Cancel</button><button className="primary-btn" disabled={busy}>{busy?'Saving…':editing?'Save changes':'Save expense'}</button></div>
  </form>}
  <div className="toolbar expense-list-toolbar"><label className="muted">Search expenses<input className="record-search" aria-label="Search expenses" value={search} placeholder="Name, category, vendor or code" onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label><label className="muted">Payment status<select className="filter-select" value={filterStatus} onChange={e=>{setFilterStatus(e.target.value);setPage(1)}}><option value="ALL">All statuses</option>{[...new Set(rows.map(x=>x.payment_status))].sort().map(v=><option key={v}>{v}</option>)}</select></label><button className="secondary-btn compact" onClick={()=>{setSearch('');setFilterStatus('ALL');setPage(1)}}>Clear filters</button><span className="muted" role="status">{loading?'Loading…':exportScope(month,filtered.length,'Expense date · full calendar month')}</span><button className="secondary-btn" disabled={loading||!!error||!filtered.length||busy||!!productError} onClick={exportExpenses}>Export Excel ({filtered.length})</button></div><div className="table-card mobile-record-table expense-directory" role="region" tabIndex={0} aria-label="Expense records"><table><thead><tr><th>EXPENSE</th><th>DATE</th><th>CATEGORY</th><th>DIVISION</th><th>RELATED PRODUCT</th><th>STATUS</th><th>TOTAL WITH FEE</th>{isSuperAdmin&&<th>ACTIONS</th>}</tr></thead>
  <tbody>{!loading&&!error&&pageRows.map(x=><tr key={x.id}><td data-label="Expense"><div className="product-name"><div className="table-icon"><Wallet size={15}/></div><div><b>{x.description}</b><small>{x.expense_number}</small></div></div></td><td data-label="Date">{new Date(x.expense_date+'T00:00:00').toLocaleDateString('en-GB')}</td><td data-label="Category">{x.category}</td><td data-label="Division">{x.division}</td><td data-label="Related product">{x.product_id?(products.find(p=>p.id===x.product_id)?.name??'Linked product'):'Shared / unassigned'}</td><td data-label="Status"><span className={`status-pill ${x.payment_status==='PAID'?'status-active':'status-muted'}`}>{x.payment_status}</span></td><td data-label="Total with fee"><b>{money(Number(x.amount)+(x.payment_status==='VOIDED'?0:(x.transfer_fee??EXPENSE_TRANSFER_FEE)))}</b>{x.payment_status!=='VOIDED'&&<small className="muted" style={{display:'block'}}>{money(Number(x.amount))} + {money(x.transfer_fee??EXPENSE_TRANSFER_FEE)} fee</small>}</td>{isSuperAdmin&&<td data-label="Actions"><button type="button" className="secondary-btn compact" disabled={busy} onClick={()=>begin(x)} aria-label={'Edit '+x.description}><Pencil size={13}/> Edit</button></td>}</tr>)}</tbody></table>{loading?<div className="empty-state" role="status">Loading expenses…</div>:error?<div className="empty-state">Expense records unavailable. <button className="secondary-btn compact" disabled={busy} onClick={()=>void load()}>Retry</button></div>:filtered.length===0?<div className="empty-state">{rows.length?'No expenses match your filters.':'No expenses recorded for '+month+'.'}</div>:null}</div>{!loading&&!error&&filtered.length>50&&<div className="directory-pagination" aria-label="Expense pages"><button className="secondary-btn compact" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {maxPage}</span><button className="secondary-btn compact" disabled={currentPage>=maxPage} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
 </section>
}
