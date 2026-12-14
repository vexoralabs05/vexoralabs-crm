import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { CalendarDays, Plus, ShoppingBag } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'

type Customer=Tables<'customers'>;type Product=Tables<'products'>;type Price=Tables<'product_prices'>;type Order=Tables<'orders'>;type OrderItem=Tables<'order_items'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:0}).format(n)
const orderCode=()=> 'VX-' + crypto.randomUUID().slice(0,8).toUpperCase()
const currentMonth=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'}).slice(0,7)
const monthBounds=(month:string)=>{const [y,m]=month.split('-').map(Number);const start=new Date(Date.UTC(y,m-1,1));const end=new Date(Date.UTC(y,m,1));return {from:start.toISOString().slice(0,10),to:end.toISOString().slice(0,10)}}

export default function SalesView(){
 const [orders,setOrders]=useState<Order[]>([]);const [orderItems,setOrderItems]=useState<OrderItem[]>([]);const [customers,setCustomers]=useState<Customer[]>([]);const [products,setProducts]=useState<Product[]>([]);const [prices,setPrices]=useState<Price[]>([])
 const [open,setOpen]=useState(false);const [month,setMonth]=useState(currentMonth());const [customerId,setCustomerId]=useState('');const [productId,setProductId]=useState('');const [priceId,setPriceId]=useState('');const [qty,setQty]=useState('1');const [unitPrice,setUnitPrice]=useState('');const [hasLkIp,setHasLkIp]=useState(false);const [paid,setPaid]=useState('');const [method,setMethod]=useState('CASH');const [busy,setBusy]=useState(false);const [error,setError]=useState('')
 const load=async()=>{const bounds=monthBounds(month);const [o,oi,c,p,pr]=await Promise.all([supabase.from('orders').select('*').gte('order_date',bounds.from).lt('order_date',bounds.to).order('created_at',{ascending:false}).limit(500),supabase.from('order_items').select('*').order('created_at',{ascending:true}),supabase.from('customers').select('*').order('name'),supabase.from('products').select('*').eq('is_active',true).order('name'),supabase.from('product_prices').select('*').eq('is_active',true).order('amount')]);if(!o.error)setOrders(o.data??[]);if(!oi.error)setOrderItems(oi.data??[]);if(!c.error)setCustomers(c.data??[]);if(!p.error)setProducts(p.data??[]);if(!pr.error)setPrices(pr.data??[])}
 useEffect(()=>{void load()},[month])
 const productPrices=useMemo(()=>prices.filter(p=>p.product_id===productId),[prices,productId])
 const selected=prices.find(p=>p.id===priceId&&p.product_id===productId);const product=products.find(p=>p.id===productId)
 const calculated=(Number(unitPrice||0)+(hasLkIp&&product?.division==='VPN'?150:0))*Number(qty||0)
 const priceOptions=useMemo(()=>products.map(p=>({product:p,prices:prices.filter(x=>x.product_id===p.id)})).filter(x=>x.prices.length),[prices,products])
 const changeProduct=(id:string)=>{setProductId(id);const first=prices.filter(p=>p.product_id===id).sort((a,b)=>Number(a.amount)-Number(b.amount))[0];setPriceId(first?.id??'');setUnitPrice(first?String(first.amount):'');setHasLkIp(false)}
 const save=async(e:FormEvent)=>{e.preventDefault();if(!selected||!product||!customerId){setError('Choose a customer and a product.');return}const customer=customers.find(c=>c.id===customerId);if(product.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)&&!customer?.email){setError('Canva orders require the customer Gmail/email. Add it to the customer record first.');return}if(Number(unitPrice)<0||!Number.isFinite(Number(unitPrice))){setError('Enter a valid selling price.');return}setBusy(true);setError('')
  const finalUnit=Number(unitPrice)+(hasLkIp&&product.division==='VPN'?150:0)
  const itemName=product.name+' · '+selected.label+(hasLkIp&&product.division==='VPN'?' [LK IP Included]':'')
  const {error}=await supabase.rpc('create_order_with_items',{p_order_number:orderCode(),p_customer_id:customerId,p_items:[{product_id:product.id,price_id:selected.id,item_name:itemName,sku_snapshot:product.sku,division:product.division,quantity:Number(qty),unit_price:finalUnit,unit_cost:product.unit_cost}],p_discount_amount:0,p_payment_amount:Number(paid||0),p_payment_method:method})
  if(error){setError(error.message);setBusy(false);return}setOpen(false);setPaid('');setQty('1');setProductId('');setPriceId('');setUnitPrice('');setHasLkIp(false);setBusy(false);void load()
 }
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">REVENUE OPERATIONS</p><h1>Sales & Orders</h1><p className="muted">Fast product-first order entry with editable pricing and automatic ledger records.</p></div><button className="primary-btn" onClick={()=>setOpen(v=>!v)}><Plus size={16}/> New sale</button></div>
 <div className="analytics-filter panel month-toolbar"><label><CalendarDays size={14}/> Reporting month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><span className="muted">{orders.length} orders in {month}</span></div>
 {open&&<form className="panel inline-form sale-form" onSubmit={save}>
 <label>1 · Customer<select value={customerId} onChange={e=>setCustomerId(e.target.value)} required><option value="">Select customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name} · {c.customer_code}{c.email?' · '+c.email:''}</option>)}</select></label>
 <label>2 · Product<select value={productId} onChange={e=>changeProduct(e.target.value)} required><option value="">Select product / service</option>{priceOptions.map(({product})=><option key={product.id} value={product.id}>{product.name} · {product.division}</option>)}</select></label>
 <label>Package / validity<select value={priceId} onChange={e=>{setPriceId(e.target.value);const p=prices.find(x=>x.id===e.target.value);setUnitPrice(p?String(p.amount):'')}} required disabled={!productId}><option value="">Select package</option>{productPrices.map(p=><option key={p.id} value={p.id}>{p.label} · {money(Number(p.amount))}{p.validity_days?' · '+p.validity_days+' days':''}</option>)}</select></label>
 <label>3 · Selling price (LKR)<input type="number" min="0" step="0.01" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)} required disabled={!selected}/><small className="muted">Auto-filled from the selected package. Editable for discounts or custom deals.</small></label>
 <label>Quantity<input type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)} required/></label>
 {product?.division==='VPN'&&<label className="check-label lk-ip-toggle"><input type="checkbox" checked={hasLkIp} onChange={e=>setHasLkIp(e.target.checked)}/> Add Sri Lankan (LK) IP <b>+ LKR 150</b></label>}
 <label>Amount received now (LKR)<input type="number" min="0" max={calculated} step="0.01" value={paid} onChange={e=>setPaid(e.target.value)} placeholder="0 if unpaid"/></label>
 <label>Payment method<select value={method} onChange={e=>setMethod(e.target.value)}><option>CASH</option><option>BANK TRANSFER</option><option>CARD</option><option>ONLINE</option><option>OTHER</option></select></label>
 <div className="sale-total"><span>Order total {hasLkIp&&product?.division==='VPN'?'· LK IP included':''}</span><b>{money(calculated)}</b></div>{error&&<p className="error-text">{error}</p>}<div className="form-actions"><button type="button" className="secondary-btn" onClick={()=>setOpen(false)}>Cancel</button><button className="primary-btn" disabled={busy||!customers.length||!selected}>{busy?'Saving…':'Create order'}</button></div>{!customers.length&&<p className="muted small-text">Add a customer before creating a sale.</p>}
 </form>}
 <div className="table-card"><table><thead><tr><th>ORDER</th><th>DATE</th><th>STATUS</th><th>CUSTOMER</th><th>ITEMS / ADD-ONS</th><th>TOTAL</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td><b>{o.order_number}</b></td><td>{new Date(o.order_date+'T00:00:00').toLocaleDateString()}</td><td><span className={`status-pill ${o.status==='PAID'?'status-active':'status-muted'}`}>{o.status}</span></td><td>{customers.find(c=>c.id===o.customer_id)?.name??'—'}</td><td><div className="order-item-list">{orderItems.filter(item=>item.order_id===o.id).map(item=><span key={item.id}>{item.item_name} × {item.quantity}</span>)}</div></td><td><b>{money(Number(o.total_amount))}</b></td></tr>)}</tbody></table>{orders.length===0&&<div className="empty-state"><ShoppingBag size={22}/><p>No sales recorded for {month}.</p></div>}</div>
 </section>
}
