import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Edit3, Plus, Search, ShoppingBag, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'

type Customer=Tables<'customers'>;type Product=Tables<'products'>;type Price=Tables<'product_prices'>;type Order=Tables<'orders'>;type Item=Tables<'order_items'>;type Payment=Tables<'payments'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:0}).format(n)
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})
const code=()=> 'VX-'+crypto.randomUUID().slice(0,8).toUpperCase()
const bounds=(v:string)=>{const [y,m]=v.split('-').map(Number);return{from:new Date(Date.UTC(y,m-1,1)).toISOString().slice(0,10),to:new Date(Date.UTC(y,m,1)).toISOString().slice(0,10)}}

export default function SalesView({isSuperAdmin=false}:{isSuperAdmin?:boolean}){
 const [orders,S]=useState<Order[]>([]),[items,SI]=useState<Item[]>([]),[customers,SC]=useState<Customer[]>([]),[products,SP]=useState<Product[]>([]),[prices,SR]=useState<Price[]>([]),[payments,SM]=useState<Payment[]>([])
 const [businessDate,setBusinessDate]=useState(today()),[search,setSearch]=useState(''),[open,setOpen]=useState(false),[editing,setEditing]=useState<Order|null>(null)
 const month=businessDate.slice(0,7)
 const [customerId,setCustomerId]=useState(''),[customerName,setCustomerName]=useState(''),[phone,setPhone]=useState(''),[email,setEmail]=useState('')
 const [productId,setProductId]=useState(''),[priceId,setPriceId]=useState(''),[qty,setQty]=useState('1'),[unitPrice,setUnitPrice]=useState(''),[lkIp,setLkIp]=useState(false)
 const [saleDate,setSaleDate]=useState(today()),[dueDate,setDueDate]=useState(''),[discount,setDiscount]=useState('0'),[received,setReceived]=useState(''),[method,setMethod]=useState('CASH'),[reference,setReference]=useState(''),[notes,setNotes]=useState('')
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const load=async()=>{const b=bounds(month);const [o,i,c,p,r,m]=await Promise.all([
  supabase.from('orders').select('*').gte('order_date',b.from).lt('order_date',b.to).order('order_date',{ascending:false}).order('created_at',{ascending:false}).limit(1000),
  supabase.from('order_items').select('*').order('created_at'),supabase.from('customers').select('*').order('name'),
  supabase.from('products').select('*').eq('is_active',true).order('name'),supabase.from('product_prices').select('*').eq('is_active',true).order('amount'),
  supabase.from('payments').select('*').eq('status','RECEIVED')])
  const err=[o.error,i.error,c.error,p.error,r.error,m.error].find(Boolean);if(err){setError(err.message);return}
  S(o.data??[]);SI(i.data??[]);SC(c.data??[]);SP(p.data??[]);SR(r.data??[]);SM(m.data??[])
 }
 useEffect(()=>{void load()},[month])
 useEffect(()=>{const timer=window.setInterval(()=>setBusinessDate(today()),60_000);return()=>window.clearInterval(timer)},[])
 const selected=prices.find(x=>x.id===priceId&&x.product_id===productId),product=products.find(x=>x.id===productId)
 const productPrices=prices.filter(x=>x.product_id===productId)
 const price=Number(unitPrice||0)+(lkIp&&product?.division==='VPN'?150:0),subtotal=price*Number(qty||0),total=Math.max(0,subtotal-Number(discount||0))
 const [receivedEdited,setReceivedEdited]=useState(false)
 useEffect(()=>{if(!editing&&!receivedEdited)setReceived(product?.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)?String(total):'')},[editing,receivedEdited,product,total])
    const paidByOrder=useMemo(()=>{const m=new Map<string,number>();payments.forEach(p=>m.set(p.order_id,(m.get(p.order_id)||0)+Number(p.amount)));return m},[payments])
 const visible=orders.filter(o=>{const c=customers.find(x=>x.id===o.customer_id);const its=items.filter(x=>x.order_id===o.id);return(o.order_number+' '+(c?.name||'')+' '+its.map(x=>x.item_name).join(' ')).toLowerCase().includes(search.toLowerCase())})
 const reset=()=>{setEditing(null);setReceivedEdited(false);setCustomerId('');setCustomerName('');setPhone('');setEmail('');setProductId('');setPriceId('');setQty('1');setUnitPrice('');setLkIp(false);setSaleDate(today());setDueDate('');setDiscount('0');setReceived('');setMethod('CASH');setReference('');setNotes('');setError('')}
 const chooseProduct=(id:string)=>{if(!editing)setReceivedEdited(false);setProductId(id);const first=prices.filter(x=>x.product_id===id).sort((a,b)=>Number(a.amount)-Number(b.amount))[0];setPriceId(first?.id||'');setUnitPrice(first?String(first.amount):'');setLkIp(false)}
 const edit=(o:Order)=>{const lines=items.filter(x=>x.order_id===o.id);if(lines.length!==1){setError('This order has multiple products. Multi-line editing is not enabled yet; the record has not been changed.');return}const i=lines[0];setEditing(o);setCustomerId(o.customer_id||'');setProductId(i.product_id||'');setPriceId(i.price_id||'');setQty(String(i.quantity));setUnitPrice(String(Number(i.unit_price)-(i.item_name.includes('[LK IP Included]')?150:0)));setLkIp(i.item_name.includes('[LK IP Included]'));setSaleDate(o.order_date);setDueDate(o.due_date||'');setDiscount(String(o.discount_amount));setReceived('');setMethod('CASH');setReference('');setNotes(o.notes||'');setError('');setOpen(true)}
 const save=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');setNotice('');try{
  if(!product||!selected)throw Error('Select a product and package.')
  if(!editing&&!customerName.trim())throw Error('Customer name is required.')
  const existingCustomer=editing?customers.find(x=>x.id===customerId):null
  if(editing&&!customerId)throw Error('This sale has no linked customer record. It cannot be edited safely.')
  if(product.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)){const mail=editing?existingCustomer?.email||'':email.trim();if(!mail)throw Error('Canva sales require the customer email address.')}
  const itemName=product.name+' · '+selected.label+(lkIp&&product.division==='VPN'?' [LK IP Included]':'')
  const payload=[{product_id:product.id,price_id:selected.id,item_name:itemName,sku_snapshot:product.sku,division:product.division,quantity:Number(qty),unit_price:price,unit_cost:product.unit_cost}]
  if(!saleDate||Number(qty)<=0||!Number.isFinite(price)||price<0||Number(discount)<0||Number(discount)>subtotal)throw Error('Check sale date, quantity, price and discount.')
  if(Number(received)<0||Number(received)>total)throw Error('Amount received must be between zero and the sale total.')
  let cid=customerId
  if(!editing){const {data,error}=await supabase.from('customers').insert({customer_code:'CUS-'+crypto.randomUUID().slice(0,8).toUpperCase(),name:customerName.trim(),phone:phone.trim()||null,email:email.trim()||null}).select('id').single();if(error)throw error;cid=data.id}
  if(editing){const {error}=await (supabase as any).rpc('edit_order_with_items',{p_order_id:editing.id,p_customer_id:cid,p_order_date:saleDate,p_items:payload,p_discount_amount:Number(discount),p_due_date:dueDate||null,p_notes:notes.trim()||null,p_payment_amount:Number(received||0),p_payment_method:method,p_payment_reference:reference||null,p_payment_date:today()});if(error)throw error
   setNotice('Sale updated. Existing customer and payment history were preserved.')
  }else{const {error}=await supabase.rpc('create_order_with_items',{p_order_number:code(),p_customer_id:cid,p_items:payload,p_discount_amount:Number(discount),p_payment_amount:Number(received||0),p_payment_method:method,p_payment_reference:reference||undefined,p_order_date:saleDate});if(error)throw error;setNotice('Sale and a new customer record created successfully.')}
  setOpen(false);reset();await load()
 }catch(e){setError(e instanceof Error?e.message:'Unable to save sale.')}finally{setBusy(false)}}
 const hardDelete=async(o:Order)=>{if(!window.confirm('Permanently delete '+o.order_number+'? This is allowed only when there is no payment, refund or linked subscription.'))return;setBusy(true);const {error}=await(supabase as any).rpc('delete_unpaid_order',{p_order_id:o.id});if(error)setError(error.message);else{setNotice(o.order_number+' permanently deleted.');await load()}setBusy(false)}
 const cancel=async(o:Order)=>{const reason=window.prompt('Cancellation reason (optional):','');if(reason===null)return;setBusy(true);const {error}=await(supabase as any).rpc('cancel_order',{p_order_id:o.id,p_reason:reason||null});if(error)setError(error.message);else{setNotice(o.order_number+' cancelled. Payment history retained.');await load()}setBusy(false)}
 return <section className="content-section">
  <div className="page-heading"><div><p className="eyebrow">REVENUE OPERATIONS</p><h1>Sales & Orders</h1><p className="muted">Product-first sales, customer details, payments and outstanding balances.</p></div><button className="primary-btn" onClick={()=>{reset();setOpen(v=>!v)}}><Plus size={16}/> New sale</button></div>
  <div className="analytics-filter panel month-toolbar"><span><b>Current month</b> · {new Date(month+'-01T00:00:00').toLocaleDateString('en',{month:'long',year:'numeric'})}</span><span className="muted">{orders.length} orders · Automatically rolls over each month</span></div>
  {notice&&<div className="notice">{notice}<button className="icon-btn" onClick={()=>setNotice('')}><X size={14}/></button></div>}{error&&<p className="error-text">{error}</p>}
  {open&&<form className="panel inline-form sale-form" onSubmit={save}>
   <div className="sale-form-heading"><div><p className="eyebrow">{editing?'SUPER ADMIN · EDIT SALE':'NEW TRANSACTION'}</p><h2>{editing?'Edit '+editing.order_number:'Create a sale'}</h2><p className="muted">Select a product first. Its available packages and prices will appear below.</p></div><button type="button" className="icon-btn" onClick={()=>{setOpen(false);reset()}}><X size={18}/></button></div>
   <label>1 · Product / service<select value={productId} onChange={e=>chooseProduct(e.target.value)} required><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.division}</option>)}</select></label>
   <label>2 · Package / plan<select value={priceId} onChange={e=>{setPriceId(e.target.value);const p=prices.find(x=>x.id===e.target.value);setUnitPrice(p?String(p.amount):'')}} required disabled={!productId}><option value="">Select package</option>{productPrices.map(p=><option key={p.id} value={p.id}>{p.label} · {money(Number(p.amount))}{p.data_allowance?' · '+p.data_allowance:''}{p.validity_days?' · '+p.validity_days+' days':''}</option>)}</select></label>
   <div className="sale-customer-block"><p className="eyebrow">{editing?'LINKED CUSTOMER':'NEW CUSTOMER RECORD'}</p>{editing?(()=>{const c=customers.find(x=>x.id===customerId);return <div className="sale-product-details"><b>{c?.name||'Customer record unavailable'}</b><span>{c?.phone||'No phone'} · {c?.email||'No email'}</span><small>This sale remains linked to its original customer. Editing this sale will not create another customer.</small></div>})():<><label>Customer name<input value={customerName} onChange={e=>setCustomerName(e.target.value)} required placeholder="Enter customer name"/></label><label>Phone number<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+94…"/></label><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Optional, required for Canva"/></label><small className="muted">A new customer record will be created automatically for every new sale. Existing customers are not selected or merged.</small></>}</div>
   {product&&<div className="sale-product-details"><b>{product.name}</b><span>{product.division} · {product.sku}</span>{product.description&&<small>{product.description}</small>}{product.unit_cost!==null&&<small>Unit cost: {money(Number(product.unit_cost))}</small>}</div>}
   <label>Order placement date<input type="date" value={saleDate} onChange={e=>setSaleDate(e.target.value)} required/><small className="muted">Defaults to today in Sri Lanka time. You can edit this date when recording a backdated or corrected order.</small></label>
   <label>Unit selling price (LKR)<input type="number" min="0" step="0.01" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)} disabled={!selected} required/><small className="muted">Auto-filled from package; editable for custom pricing.</small></label>
   {product?.division==='VPN'&&<label className="check-label lk-ip-toggle"><input type="checkbox" checked={lkIp} onChange={e=>setLkIp(e.target.checked)}/> Sri Lankan IP add-on <b>+ LKR 150</b></label>}
   <label>Quantity<input type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)} required/></label>
   <label>Discount (LKR)<input type="number" min="0" step="0.01" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
   <label>Amount received now (LKR)<input type="number" min="0" step="0.01" value={received} onChange={e=>{setReceivedEdited(true);setReceived(e.target.value)}} placeholder="0 if unpaid"/></label>
   <label>Payment method<select value={method} onChange={e=>setMethod(e.target.value)}><option>CASH</option><option>BANK TRANSFER</option><option>CARD</option><option>ONLINE</option><option>OTHER</option></select></label>
   <details style={{gridColumn:'1 / -1'}}><summary>More options</summary><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:'12px'}}><label>Payment reference><input value={reference} onChange={e=>setReference(e.target.value)} placeholder="Optional"/></label>
   <label>Due date<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>
   <label>Notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2}/></label></div></details>
   <div className="sale-total"><span>Order total</span><b>{money(total)}</b><small>Received now: {money(Number(received||0))} · Existing collections: {money(editing?paidByOrder.get(editing.id)||0:0)}</small></div>
   <div className="form-actions"><button type="button" className="secondary-btn" onClick={()=>{setOpen(false);reset()}}>Cancel</button><button className="primary-btn" disabled={busy||!selected}>{busy?'Saving…':editing?'Save changes':'Create sale'}</button></div>
  </form>}
  <div className="toolbar"><div className="search-box"><Search size={16}/><input placeholder="Search order, customer or product…" value={search} onChange={e=>setSearch(e.target.value)}/></div><span className="muted small-text">{visible.length} sales</span></div>
  <div className="table-card"><table><thead><tr><th>ORDER / DATE</th><th>CUSTOMER</th><th>PRODUCT / PLAN</th><th>TOTAL</th><th>RECEIVED</th><th>BALANCE</th><th>STATUS</th>{isSuperAdmin&&<th>ACTIONS</th>}</tr></thead><tbody>{visible.map(o=>{const c=customers.find(x=>x.id===o.customer_id),lines=items.filter(x=>x.order_id===o.id),got=paidByOrder.get(o.id)||0,balance=Math.max(0,Number(o.total_amount)-got);return <tr key={o.id}><td><b>{o.order_number}</b><small className="muted">{o.order_date}</small></td><td>{c?.name||'—'}<small className="muted">{c?.phone||c?.email||''}</small></td><td><div className="order-item-list">{lines.map(i=><span key={i.id}>{i.item_name} × {i.quantity}</span>)}</div></td><td><b>{money(Number(o.total_amount))}</b></td><td>{money(got)}</td><td><b className={balance>0?'balance-due':''}>{money(balance)}</b></td><td><span className={`status-pill ${o.status==='PAID'?'status-active':o.status==='CANCELLED'?'status-muted':'status-pending'}`}>{o.status}</span></td>{isSuperAdmin&&<td><div className="row-actions"><button className="secondary-btn compact" disabled={busy||o.status==='CANCELLED'} onClick={()=>edit(o)}><Edit3 size={13}/> Edit</button>{got===0?<button className="secondary-btn compact danger-btn" disabled={busy||o.status==='CANCELLED'} onClick={()=>void hardDelete(o)}><Trash2 size={13}/> Delete</button>:<button className="secondary-btn compact danger-btn" disabled={busy||o.status==='CANCELLED'} onClick={()=>void cancel(o)}><Trash2 size={13}/> Void</button>}</div></td>}</tr>})}</tbody></table>{visible.length===0&&<div className="empty-state"><ShoppingBag size={22}/><p>No sales recorded for {month}.</p></div>}</div>
  {!isSuperAdmin&&<p className="muted small-text">Sale editing and cancellation are restricted to Super Admin accounts.</p>}
 </section>
}
