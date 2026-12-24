import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CalendarDays, CheckCircle2, Edit3, Plus, Search, ShoppingBag, Trash2, Wallet, X, Package, ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import './SalesView.css'
import VpnSaleForm from './VpnSaleForm'

type Customer=Tables<'customers'>;type Product=Tables<'products'>;type Price=Tables<'product_prices'>;type Order=Tables<'orders'>;type Item=Tables<'order_items'>;type Payment=Tables<'payments'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n)
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})
const code=()=> 'VX-'+crypto.randomUUID().slice(0,8).toUpperCase()
const bounds=(v:string)=>{const [y,m]=v.split('-').map(Number);return{from:new Date(Date.UTC(y,m-1,1)).toISOString().slice(0,10),to:new Date(Date.UTC(y,m,1)).toISOString().slice(0,10)}}

export default function SalesView({isSuperAdmin=false,initialOpen=false,canCreate=true,canImportVpn=false,onSaved}:{isSuperAdmin?:boolean;initialOpen?:boolean;canCreate?:boolean;canImportVpn?:boolean;onSaved?:()=>void|Promise<void>}){
 const [orders,S]=useState<Order[]>([]),[items,SI]=useState<Item[]>([]),[customers,SC]=useState<Customer[]>([]),[products,SP]=useState<Product[]>([]),[prices,SR]=useState<Price[]>([]),[payments,SM]=useState<Payment[]>([])
 const [businessDate,setBusinessDate]=useState(today()),[search,setSearch]=useState(''),[open,setOpen]=useState(initialOpen&&canCreate),[editing,setEditing]=useState<Order|null>(null)
 const [reportMonth,setReportMonth]=useState(''),[statusFilter,setStatusFilter]=useState('ALL'),[productSearch,setProductSearch]=useState(''),[periodFilter,setPeriodFilter]=useState('ALL')
 const month=reportMonth||businessDate.slice(0,7)
 const [customerId,setCustomerId]=useState(''),[customerName,setCustomerName]=useState(''),[phone,setPhone]=useState(''),[email,setEmail]=useState('')
 const [productId,setProductId]=useState(''),[priceId,setPriceId]=useState(''),[qty,setQty]=useState('1'),[unitPrice,setUnitPrice]=useState(''),[lkIp,setLkIp]=useState(false)
 const [saleDate,setSaleDate]=useState(today()),[dueDate,setDueDate]=useState(''),[discount,setDiscount]=useState('0'),[received,setReceived]=useState(''),[paid,setPaid]=useState(true),[method,setMethod]=useState('CASH'),[reference,setReference]=useState(''),[notes,setNotes]=useState('')
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true)
 const submitLock=useRef(false),editorRef=useRef<HTMLDivElement>(null),requestVersion=useRef(0)
 const draftCustomer=useRef<{id:string;key:string}|null>(null),draftOrderCode=useRef('')
 const load=async(targetMonth=month)=>{const currentRequest=++requestVersion.current;setLoading(true);const b=bounds(targetMonth);S([]);try{const [o,i,c,p,r,m]=await Promise.all([
  supabase.from('orders').select('*').gte('order_date',b.from).lt('order_date',b.to).order('order_date',{ascending:false}).order('created_at',{ascending:false}).limit(1000),
  supabase.from('order_items').select('*').order('created_at'),supabase.from('customers').select('*').order('name'),
  supabase.from('products').select('*').eq('is_active',true).order('name'),supabase.from('product_prices').select('*').eq('is_active',true).order('amount'),
  supabase.from('payments').select('*').eq('status','RECEIVED')])
  if(currentRequest!==requestVersion.current)return
  setLoading(false);const err=[o.error,i.error,c.error,p.error,r.error,m.error].find(Boolean);if(err){setError(err.message);return}
  S(o.data??[]);SI(i.data??[]);SC(c.data??[]);SP(p.data??[]);SR(r.data??[]);SM(m.data??[])
 }catch(err){if(currentRequest===requestVersion.current){setLoading(false);setError(err instanceof Error?err.message:'Unable to load sales. Please retry.')}}
 }
 useEffect(()=>{void load()},[month])
 useEffect(()=>{const timer=window.setInterval(()=>setBusinessDate(today()),60_000);return()=>window.clearInterval(timer)},[])
 const selected=prices.find(x=>x.id===priceId&&x.product_id===productId),product=products.find(x=>x.id===productId)
 const productPrices=prices.filter(x=>x.product_id===productId)
 const isCanva=product?.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)
 const vpnImport=!editing&&product?.sku==='VPN-SG'
 const periodOf=(p:Price)=>isCanva?'LIFETIME':p.validity_days?String(p.validity_days):'NO_PERIOD'
 const periodLabel=(period:string)=>period==='LIFETIME'?'Lifetime':period==='NO_PERIOD'?'No fixed period':period+' days'
 const periodChoices=Array.from(new Set(productPrices.map(periodOf))).sort((a,b)=>(Number(a)||0)-(Number(b)||0))
 const displayedPlans=productPrices.filter(p=>periodFilter==='ALL'||periodOf(p)===periodFilter)
 const planName=(p:Price)=>isCanva?'Lifetime':p.label
 const price=Number(unitPrice||0)+(lkIp&&product?.division==='VPN'?150:0),subtotal=Math.round(price*Number(qty||0)*100)/100,total=Math.max(0,Math.round((subtotal-Number(discount||0))*100)/100)
 const [receivedEdited,setReceivedEdited]=useState(false)
 const receivedValue=editing?received:paid?(receivedEdited?received:String(total)):'0'
    const paidByOrder=useMemo(()=>{const m=new Map<string,number>();payments.forEach(p=>m.set(p.order_id,(m.get(p.order_id)||0)+Number(p.amount)));return m},[payments])
 const visible=orders.filter(o=>{if(statusFilter!=='ALL'&&o.status!==statusFilter)return false;const c=customers.find(x=>x.id===o.customer_id);const its=items.filter(x=>x.order_id===o.id);return(o.order_number+' '+(c?.name||'')+' '+its.map(x=>x.item_name).join(' ')).toLowerCase().includes(search.toLowerCase())})
 const reset=()=>{setProductSearch('');setPeriodFilter('ALL');setPaid(true);draftCustomer.current=null;draftOrderCode.current='';setEditing(null);setReceivedEdited(false);setCustomerId('');setCustomerName('');setPhone('');setEmail('');setProductId('');setPriceId('');setQty('1');setUnitPrice('');setLkIp(false);setSaleDate(today());setDueDate('');setDiscount('0');setReceived('');setMethod('CASH');setReference('');setNotes('');setError('')}
 const chooseProduct=(id:string)=>{if(busy)return;setError('');setPeriodFilter('ALL');setProductId(id);setPriceId('');setUnitPrice('');if(!editing){setReceivedEdited(false);setQty('1');setDiscount('0')}setLkIp(false)}
 const choosePrice=(id:string)=>{setPriceId(id);const p=productPrices.find(x=>x.id===id);setUnitPrice(p?String(p.amount):'');if(!editing)setReceivedEdited(false)}
 const edit=(o:Order)=>{if(busy||!isSuperAdmin)return;setProductSearch('');setPeriodFilter('ALL');draftCustomer.current=null;draftOrderCode.current='';const lines=items.filter(x=>x.order_id===o.id);if(lines.length!==1){setError('This order has multiple products. Multi-line editing is not enabled yet; the record has not been changed.');return}const i=lines[0];setEditing(o);setCustomerId(o.customer_id||'');setProductId(i.product_id||'');setPriceId(i.price_id||'');setQty(String(i.quantity));setUnitPrice(String(Number(i.unit_price)-(i.item_name.includes('[LK IP Included]')?150:0)));setLkIp(i.item_name.includes('[LK IP Included]'));setSaleDate(o.order_date);setDueDate(o.due_date||'');setDiscount(String(o.discount_amount));setReceived('');setMethod('CASH');setReference('');setNotes(o.notes||'');setError('');setOpen(true)}
 const save=async(e:FormEvent)=>{e.preventDefault();if(submitLock.current||(!editing&&!canCreate)||(editing&&!isSuperAdmin))return;submitLock.current=true;setBusy(true);setError('');setNotice('');try{
  if(vpnImport)throw Error('Import this provider order using the VPN import form.')
  if(!product||!selected)throw Error('Select a product and package.')
  if(!editing&&!customerName.trim())throw Error('Customer name is required.')
  const existingCustomer=editing?customers.find(x=>x.id===customerId):null
  if(editing&&!customerId)throw Error('This sale has no linked customer record. It cannot be edited safely.')
  if(product.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)){const mail=editing?existingCustomer?.email||'':email.trim();if(!mail)throw Error('Canva sales require the customer email address.')}
  const itemName=product.name+' · '+(isCanva?'Lifetime':selected.label)+(lkIp&&product.division==='VPN'?' [LK IP Included]':'')
  const payload=[{product_id:product.id,price_id:selected.id,item_name:itemName,sku_snapshot:product.sku,division:product.division,quantity:Number(qty),unit_price:price,unit_cost:product.unit_cost}]
  if(!saleDate||!Number.isInteger(Number(qty))||Number(qty)<=0||!Number.isFinite(price)||price<0||!Number.isFinite(Number(discount))||Number(discount)<0||Number(discount)>subtotal)throw Error('Check sale date, quantity, price and discount.')
  const paymentAmount=Number(receivedValue||0)
  if(!Number.isFinite(paymentAmount)||paymentAmount<0||paymentAmount>total)throw Error('Amount received must be between zero and the sale total.')
  let cid=customerId
  if(!editing){const key=JSON.stringify([customerName.trim(),phone.trim(),email.trim()]);if(draftCustomer.current?.key===key){cid=draftCustomer.current.id}else{const {data,error}=await supabase.from('customers').insert({customer_code:'CUS-'+crypto.randomUUID().slice(0,8).toUpperCase(),name:customerName.trim(),phone:phone.trim()||null,email:email.trim()||null}).select('id').single();if(error)throw error;cid=data.id;draftCustomer.current={id:cid,key}}}
  if(editing){const {error}=await (supabase as any).rpc('edit_order_with_items',{p_order_id:editing.id,p_customer_id:cid,p_order_date:saleDate,p_items:payload,p_discount_amount:Number(discount),p_due_date:dueDate||null,p_notes:notes.trim()||null,p_payment_amount:paymentAmount,p_payment_method:method,p_payment_reference:reference||null,p_payment_date:today()});if(error)throw error
   setNotice('Sale updated. Existing customer and payment history were preserved.')
  }else{const {error}=await supabase.rpc('create_order_with_items',{p_order_number:(draftOrderCode.current||(draftOrderCode.current=code())),p_customer_id:cid,p_items:payload,p_discount_amount:Number(discount),p_payment_amount:paymentAmount,p_payment_method:method,p_payment_reference:reference||undefined,p_order_date:saleDate});if(error)throw error;setNotice('Sale and a new customer record created successfully.')}
  const savedMonth=saleDate.slice(0,7);setOpen(false);reset();setReportMonth(savedMonth===businessDate.slice(0,7)?'':savedMonth);setStatusFilter('ALL');setSearch('');await load(savedMonth);try{await onSaved?.()}catch{setNotice('Sale saved. Refresh the Overview to see updated totals.')}
 }catch(e){setError(e instanceof Error?e.message:'Unable to save sale.')}finally{setBusy(false);submitLock.current=false}}
 const hardDelete=async(o:Order)=>{if(!isSuperAdmin||busy||!window.confirm('Permanently delete '+o.order_number+'? This is allowed only when there is no payment, refund or linked subscription.'))return;setBusy(true);const {error}=await(supabase as any).rpc('delete_unpaid_order',{p_order_id:o.id});if(error)setError(error.message);else{setNotice(o.order_number+' permanently deleted.');await load();try{await onSaved?.()}catch{/* mutation succeeded */}}setBusy(false)}
 const cancel=async(o:Order)=>{if(busy||!isSuperAdmin)return;const reason=window.prompt('Cancellation reason (optional):','');if(reason===null)return;setBusy(true);const {error}=await(supabase as any).rpc('cancel_order',{p_order_id:o.id,p_reason:reason||null});if(error)setError(error.message);else{setNotice(o.order_number+' cancelled. Payment history retained.');await load();try{await onSaved?.()}catch{/* mutation succeeded */}}setBusy(false)}

 const filteredProducts=products.filter(p=>p.id===productId||[p.name,p.sku,p.division].join(' ').toLowerCase().includes(productSearch.trim().toLowerCase()))
 const close=()=>{if(!busy){setOpen(false);reset()}}
 const start=()=>{if(busy||!canCreate)return;reset();setNotice('');setOpen(true)}
 useEffect(()=>{if(open)editorRef.current?.scrollIntoView({block:'nearest',behavior:'auto'})},[open,editing?.id])
 const currentPayment=Number(receivedValue||0),priorReceived=editing?(paidByOrder.get(editing.id)||0):0
 const projectedBalance=Math.max(0,Math.round((total-priorReceived-currentPayment)*100)/100)
 const dateLabel=new Date(month+'-01T00:00:00').toLocaleDateString('en',{month:'long',year:'numeric'})
 const statuses=Array.from(new Set(orders.map(o=>o.status))).sort()
 const displayedStatuses=statusFilter==='ALL'||statuses.includes(statusFilter)?statuses:[...statuses,statusFilter]
 return <section className="content-section sales-workspace">
  <div className="page-heading sales-title"><div><p className="eyebrow">REVENUE OPERATIONS</p><h1>Sales &amp; Orders</h1><p className="muted">Create a sale, track payments and find past orders in one place.</p></div>{canCreate&&<button className="primary-btn" disabled={busy||open} onClick={start}><Plus size={19}/> New sale</button>}</div>
  {notice&&<div className="sales-notice" role="status"><CheckCircle2 size={18}/><span>{notice}</span><button className="icon-btn" aria-label="Dismiss notification" onClick={()=>setNotice('')}><X size={16}/></button></div>}
  {error&&!open&&<p className="error-text" role="alert">{error}</p>}
  {open&&<div className="panel sales-editor sale-form" ref={editorRef}>
   <div className="sale-form-heading"><div><p className="eyebrow">{editing?'SUPER ADMIN · EDIT SALE':'RECORD A SALE'}</p><h2>{editing?'Edit '+editing.order_number:'New sale'}</h2><p className="muted">{editing?'Update the order while retaining its customer and payment history.':'Start by choosing an active catalog product.'}</p></div><button type="button" className="icon-btn" disabled={busy} aria-label="Close sale editor" onClick={close}><X size={20}/></button></div>
   <fieldset className="sales-step sales-product-picker" disabled={busy}><legend><span>1</span> Choose a product</legend>
    <div className="sales-input-grid"><label className="sales-wide">Find products<div className="sales-search-input"><Search size={17}/><input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search product name, SKU or division…" aria-label="Filter product catalogue"/></div></label></div>
    <div className="sales-catalog-grid" role="group" aria-label="Active products">{filteredProducts.map(p=>{const canva=p.division==='DIGITAL'&&/CANVA/i.test(p.name+' '+p.sku),matches=prices.filter(x=>x.product_id===p.id),min=matches.length?Math.min(...matches.map(x=>Number(x.amount))):null;return <button type="button" key={p.id} className={'sales-catalog-card'+(productId===p.id?' chosen':'')} aria-pressed={productId===p.id} onClick={()=>{if(productId!==p.id)chooseProduct(p.id)}}><span className="sales-catalog-icon">{p.division==='VPN'?<ShieldCheck size={23}/>:<Package size={23}/>}</span><span className="sales-catalog-body"><strong>{p.name}</strong><small>{p.division} · {canva?'Lifetime':p.sku}</small><span>{min===null?'No active plan':(matches.length===1?money(min):'From '+money(min))}</span></span>{productId===p.id&&<CheckCircle2 size={20} className="sales-catalog-check"/>}</button>})}</div>
    {!filteredProducts.length&&<p className="muted">{loading?'Loading active products…':productSearch?'No matching products. Try another search.':'No active catalog products available.'}</p>}
   </fieldset>
   {!product&&<div className="sales-select-hint"><ShoppingBag size={20}/><p>Choose a product above to see its available plans and sale form.</p></div>}
   {product&&vpnImport&&<div className="sales-vpn-flow"><div className="sales-vpn-intro"><h3>2 · Import the VPN subscription</h3><p className="muted">Use the same provider order template as VPN Subscriptions. The data allowance selects the matching active VPN price automatically, then one import records the sale and subscription together.</p></div>
    <details className="sales-vpn-plans" open><summary>Available {product.name} plans ({productPrices.length})</summary>
     <div className="sales-period-filter" role="group" aria-label="VPN plan periods">{['ALL',...periodChoices].map(period=><button type="button" className="secondary-btn" key={period} aria-pressed={periodFilter===period} onClick={()=>setPeriodFilter(period)} disabled={busy}>{period==='ALL'?'All periods':periodLabel(period)}</button>)}</div>
     <div className="sales-plan-grid">{displayedPlans.map(p=><div key={p.id} className="sales-plan-card sales-plan-readonly"><strong>{p.label}</strong><span>{money(Number(p.amount))}</span><small>{p.data_allowance||'No data allowance'}{p.validity_days?' · '+periodLabel(periodOf(p)):''}</small></div>)}</div>
     {!productPrices.length&&<p className="error-text">No active catalog plans configured for this product.</p>}
    </details>
    <VpnSaleForm key={product.id} canImport={canCreate&&(canImportVpn||isSuperAdmin)} salesMode prices={productPrices} onBusyChange={setBusy} onImported={async()=>{const savedMonth=new Date().toISOString().slice(0,7);setOpen(false);reset();setNotice('VPN sale imported. Customer, order, subscription and ledger were saved together.');setReportMonth(savedMonth===businessDate.slice(0,7)?'':savedMonth);setStatusFilter('ALL');setSearch('');await load(savedMonth);try{await onSaved?.()}catch{/* saved successfully */}}}/>
   </div>}
   {product&&!vpnImport&&<form onSubmit={save} className="sales-editor-layout sales-product-form">
    <div className="sales-editor-content">
     <fieldset className="sales-step" disabled={busy}><legend><span>2</span> Select a plan</legend>
      {product.division==='VPN'&&!editing&&<p className="muted">This is a catalog sale only. The provider subscription paste importer is configured for the Singapore VPN product (VPN-SG).</p>}
      <div className="sales-period-filter" role="group" aria-label="Plan periods">{['ALL',...periodChoices].map(period=><button type="button" className="secondary-btn" key={period} aria-pressed={periodFilter===period} onClick={()=>{setPeriodFilter(period);if(selected&&period!=='ALL'&&periodOf(selected)!==period)choosePrice('')}}>{period==='ALL'?'All periods':periodLabel(period)}</button>)}</div>
      <div className="sales-plan-grid" role="group" aria-label="Matching active plans">{displayedPlans.map(p=><button type="button" key={p.id} className={'sales-plan-card'+(priceId===p.id?' chosen':'')} aria-pressed={priceId===p.id} onClick={()=>choosePrice(p.id)}><strong>{planName(p)}</strong><span>{money(Number(p.amount))}</span><small>{isCanva?'Lifetime access':(p.data_allowance||'')+(p.validity_days?' · '+periodLabel(periodOf(p)):'')}</small>{priceId===p.id&&<CheckCircle2 size={17}/>}</button>)}</div>
      {!productPrices.length&&<p className="error-text">No active prices are configured. Add a price in Products first.</p>}
      {selected&&<div className="sales-input-grid">
       {product.division==='VPN'&&<label className="sales-wide lk-ip-toggle"><input type="checkbox" checked={lkIp} onChange={e=>setLkIp(e.target.checked)}/> Sri Lankan IP add-on <b>+ LKR 150</b></label>}
       <label>Unit price (LKR)<input type="number" min="0" step="0.01" inputMode="decimal" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)} required/><small>Auto-filled from the selected catalog price.</small></label>
       <label>Quantity<input type="number" min="1" step="1" inputMode="numeric" value={qty} onChange={e=>setQty(e.target.value)} required/></label>
      </div>}
     </fieldset>
     {selected&&<><fieldset className="sales-step" disabled={busy}><legend><span>3</span> Customer &amp; order details</legend>
      {editing?(()=>{const c=customers.find(x=>x.id===customerId);return <div className="sale-product-details"><b>{c?.name||'Customer record unavailable'}</b><span>{c?.phone||'No phone'} · {c?.email||'No email'}</span><small>Original customer stays linked to this sale.</small></div>})():<div className="sales-input-grid"><label className="sales-wide">Customer name<input value={customerName} onChange={e=>setCustomerName(e.target.value)} required placeholder="Full name" autoComplete="off"/></label><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required={!!isCanva} placeholder={isCanva?'Required for Canva':'Optional'}/></label><label>Phone number<input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+94…"/></label><small className="muted sales-wide">{isCanva?'Lifetime Canva access · a separate customer record is created for this sale.':'A separate customer record is created for each new sale.'}</small></div>}
      <div className="sales-input-grid"><label>Purchase date<input type="date" value={saleDate} onChange={e=>setSaleDate(e.target.value)} required/><small>Defaults to today in Sri Lanka time.</small></label><label>Discount (LKR)<input type="number" min="0" step="0.01" inputMode="decimal" value={discount} onChange={e=>setDiscount(e.target.value)}/></label></div>
     </fieldset>
     <fieldset className="sales-step" disabled={busy}><legend><span>4</span> Payment</legend>
      {!editing&&<div className="sales-paid-state"><label><input type="checkbox" checked={paid} onChange={e=>{setPaid(e.target.checked);setReceivedEdited(false);setReceived(e.target.checked?String(total):'0')}}/> Paid / payment received</label><span className={'status-pill '+(paid?'status-active':'status-muted')}>{!paid?'UNPAID':currentPayment===total?'PAID':currentPayment>0?'PARTIAL':'UNPAID'}</span></div>}
      <div className="sales-input-grid">
       <label>{editing?'Additional payment (LKR)':'Amount received (LKR)'}<input type="number" min="0" max={Math.max(0,total)} step="0.01" inputMode="decimal" value={receivedValue} onChange={e=>{setReceivedEdited(true);setReceived(e.target.value)}} placeholder="0 if unpaid" disabled={!editing&&!paid}/><small>{editing?'Existing payments stay unchanged.':'Defaults to the order total. Change if a partial amount was received.'}</small></label>
       <label>Payment method<select value={method} onChange={e=>setMethod(e.target.value)} disabled={!editing&&!paid}><option value="CASH">CASH</option><option value="BANK TRANSFER">BANK TRANSFER</option>{editing&&<><option>CARD</option><option>ONLINE</option><option>OTHER</option></>}</select></label>
      </div>
      <details className="sales-more"><summary>More options</summary><div className="sales-input-grid"><label className={editing?'':'sales-wide'}>Payment reference<input value={reference} onChange={e=>setReference(e.target.value)} placeholder="Optional"/></label>{editing&&<><label>Due date<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label><label className="sales-wide">Notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2}/></label></>}</div></details>
     </fieldset></>}
    </div>
    <aside className="sales-summary">
     <div className="sales-summary-head"><Wallet size={21}/><div><h3>Order summary</h3><p className="muted">Review before saving</p></div></div>
     <div className="sales-summary-product"><strong>{product.name}</strong><span>{selected?planName(selected):'Select a plan to see pricing'}{lkIp&&product.division==='VPN'?' · LK IP':''}</span></div>
     <dl><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Discount</dt><dd>{money(Number(discount||0))}</dd></div></dl>
     <div className="sales-summary-total"><span>Order total</span><strong>{money(total)}</strong></div>
     <dl>{editing&&<div><dt>Previously received</dt><dd>{money(priorReceived)}</dd></div>}<div><dt>{editing?'Additional payment':'Received now'}</dt><dd>{money(currentPayment)}</dd></div><div><dt>Estimated balance</dt><dd className={projectedBalance>0?'balance-due':''}>{money(projectedBalance)}</dd></div></dl>
     {editing&&<small className="muted">Final balance is validated by the existing order workflow.</small>}
     {error&&<p className="error-text sales-submit-error" role="alert">{error}</p>}
     <div className="sales-summary-actions"><button type="submit" className="primary-btn" disabled={busy||!selected}>{busy?'Saving…':editing?'Save changes':'Create sale'}</button><button type="button" className="secondary-btn" disabled={busy} onClick={close}>Cancel</button></div>
    </aside>
   </form>}
  </div>}
  <div className="panel sales-list-filters">
   <div className="sales-history-heading"><div><h2>Order history</h2><p className="muted">{dateLabel} · {loading?'Loading…':orders.length+' orders'}</p></div><button className="secondary-btn" disabled={loading||busy||open} onClick={()=>{setReportMonth('');setStatusFilter('ALL');setSearch('')}}>Current month</button></div>
   <div className="sales-filter-grid"><label>Reporting month<div className="sales-month-input"><CalendarDays size={16}/><input aria-label="Reporting month" type="month" value={month} onChange={e=>{if(e.target.value){setReportMonth(e.target.value);setStatusFilter('ALL')}}} disabled={busy||open}/></div></label><label>Find an order<div className="sales-search-input"><Search size={17}/><input placeholder="Order, customer or product…" value={search} onChange={e=>setSearch(e.target.value)}/></div></label><label>Status<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="ALL">All statuses</option>{displayedStatuses.map(s=><option value={s} key={s}>{s.replaceAll('_',' ')}</option>)}</select></label></div>
   <span className="small-text muted">{visible.length} matching sale{visible.length===1?'':'s'}</span>
  </div>
  <div className="table-card sales-table"><table><thead><tr><th>ORDER / DATE</th><th>CUSTOMER</th><th>PRODUCT / PLAN</th><th>TOTAL</th><th>RECEIVED</th><th>BALANCE</th><th>STATUS</th>{isSuperAdmin&&<th>ACTIONS</th>}</tr></thead><tbody>{visible.map(o=>{const c=customers.find(x=>x.id===o.customer_id),lines=items.filter(x=>x.order_id===o.id),got=paidByOrder.get(o.id)||0,balance=Math.max(0,Number(o.total_amount)-got);return <tr key={o.id}><td data-label="Order / Date"><b>{o.order_number}</b><small className="muted">{o.order_date}</small></td><td data-label="Customer">{c?.name||'—'}<small className="muted">{c?.phone||c?.email||''}</small></td><td data-label="Product / Plan"><div className="order-item-list">{lines.map(i=><span key={i.id}>{i.item_name} × {i.quantity}</span>)}</div></td><td data-label="Total"><b>{money(Number(o.total_amount))}</b></td><td data-label="Received">{money(got)}</td><td data-label="Balance"><b className={balance>0?'balance-due':''}>{money(balance)}</b></td><td data-label="Status"><span className={'status-pill '+(o.status==='PAID'?'status-active':o.status==='CANCELLED'?'status-muted':'status-pending')}>{o.status}</span></td>{isSuperAdmin&&<td data-label="Actions"><div className="row-actions"><button className="secondary-btn compact" disabled={busy||open||loading||o.status==='CANCELLED'} onClick={()=>edit(o)}><Edit3 size={13}/> Edit</button>{got===0?<button className="secondary-btn compact danger-btn" disabled={busy||open||loading||o.status==='CANCELLED'} onClick={()=>void hardDelete(o)}><Trash2 size={13}/> Delete</button>:<button className="secondary-btn compact danger-btn" disabled={busy||open||loading||o.status==='CANCELLED'} onClick={()=>void cancel(o)}><Trash2 size={13}/> Void</button>}</div></td>}</tr>})}</tbody></table>{!loading&&visible.length===0&&<div className="empty-state"><ShoppingBag size={22}/><p>{orders.length?'No matching sales. Change your filters.':'No sales recorded for '+dateLabel+'.'}</p>{canCreate&&!orders.length&&!open&&<button className="secondary-btn" onClick={start}><Plus size={15}/> New sale</button>}</div>}{loading&&<div className="empty-state" role="status">Loading sales…</div>}</div>
  {!isSuperAdmin&&<p className="muted small-text">Sale editing and cancellation are restricted to Super Admin accounts.</p>}
 </section>
}
