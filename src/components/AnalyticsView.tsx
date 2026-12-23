import { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDownRight, CalendarDays, CircleDollarSign, Download, RefreshCw, TrendingUp, Users, Wallet } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import BusinessGrowthView from './BusinessGrowthView'

const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:0}).format(n)
const businessToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const monthKey=(date:string)=>date.slice(0,7)
const monthLabel=(key:string)=>new Date(key+'-01T00:00:00Z').toLocaleDateString('en',{month:'short',year:'2-digit',timeZone:'UTC'})
const startMonth=()=>{const [year,month]=businessToday().split('-').map(Number);return new Date(Date.UTC(year,month-12,1)).toISOString().slice(0,10)}
export default function AnalyticsView(){
 const [start,setStart]=useState(startMonth),[end,setEnd]=useState(businessToday)
 const [orders,setOrders]=useState<any[]>([]),[payments,setPayments]=useState<any[]>([]),[refunds,setRefunds]=useState<any[]>([]),[expenses,setExpenses]=useState<any[]>([]),[customers,setCustomers]=useState<any[]>([]),[items,setItems]=useState<any[]>([]),[products,setProducts]=useState<any[]>([]),[subscriptions,setSubscriptions]=useState<any[]>([])
 const [busy,setBusy]=useState(true),[error,setError]=useState('')
 const load=async()=>{setBusy(true);setError('')
  const [o,p,r,e,c,i,pr,sub]=await Promise.all([
   supabase.from('orders').select('id,order_date,total_amount,status,customer_id').gte('order_date',start).lte('order_date',end),
   supabase.from('payments').select('amount,payment_date,status').gte('payment_date',start).lte('payment_date',end),
   supabase.from('refunds').select('amount,refund_date,status').gte('refund_date',start).lte('refund_date',end),
   supabase.from('expenses').select('amount,expense_date,payment_status,division,category').gte('expense_date',start).lte('expense_date',end),
   supabase.from('customers').select('id,created_at'),
   supabase.from('order_items').select('product_id,item_name,division,quantity,unit_price,unit_cost,line_total,created_at'),
   supabase.from('products').select('id,name,division'),
   supabase.from('subscriptions').select('id,status,expiry_date')
  ])
  const err=[o.error,p.error,r.error,e.error,c.error,i.error,pr.error,sub.error].find(Boolean)
  if(err){setError(err.message);setBusy(false);return}
  setOrders(o.data??[]);setPayments(p.data??[]);setRefunds(r.data??[]);setExpenses(e.data??[]);setCustomers(c.data??[])
  setItems((i.data??[]).filter(x=>x.created_at.slice(0,10)>=start&&x.created_at.slice(0,10)<=end));setProducts(pr.data??[]);setSubscriptions(sub.data??[]);setBusy(false)
 }
 useEffect(()=>{void load()},[start,end])
 const metrics=useMemo(()=>{
  const valid=orders.filter(x=>!['CANCELLED','DRAFT','VOIDED'].includes(x.status))
  const revenue=valid.reduce((s,x)=>s+Number(x.total_amount),0)
  const collected=payments.filter(x=>x.status==='RECEIVED').reduce((s,x)=>s+Number(x.amount),0)
  const returned=refunds.filter(x=>x.status==='COMPLETED').reduce((s,x)=>s+Number(x.amount),0)
  const paid=expenses.filter(x=>x.payment_status==='PAID').reduce((s,x)=>s+Number(x.amount),0)
  const pending=expenses.filter(x=>['UNPAID','PARTIALLY_PAID'].includes(x.payment_status)).reduce((s,x)=>s+Number(x.amount),0)
  const costed=items.filter(x=>x.unit_cost!==null);const gross=costed.reduce((s,x)=>s+(Number(x.line_total)-Number(x.unit_cost)*Number(x.quantity)),0)
  return {revenue,collected,returned,paid,pending,netCash:collected-returned-paid,gross,costedCount:costed.length,orders:valid.length,customers:customers.filter(x=>x.created_at.slice(0,10)>=start&&x.created_at.slice(0,10)<=end).length,returningCustomers:new Set(orders.map(x=>x.customer_id).filter(id=>id&&customers.some(customer=>customer.id===id&&customer.created_at.slice(0,10)<start))).size,lkIpOrders:items.filter(x=>String(x.item_name).includes('[LK IP Included]')).length,activeVpn:subscriptions.filter(x=>x.status==='ACTIVE').length,expiringVpn:subscriptions.filter(x=>x.status==='ACTIVE'&&x.expiry_date<=new Date(Date.now()+7*86400000).toISOString().slice(0,10)).length}
 },[orders,payments,refunds,expenses,items,customers,subscriptions,start,end])
 const trend=useMemo(()=>{const map=new Map<string,{month:string;sales:number;expenses:number;cash:number;newCustomers:number}>()
  const d=new Date(start+'T00:00:00Z');const last=new Date(end+'T00:00:00Z')
  while(d<=last){const k=monthKey(d.toISOString());map.set(k,{month:monthLabel(k),sales:0,expenses:0,cash:0,newCustomers:0});d.setMonth(d.getMonth()+1)}
  for(const x of orders)if(!['CANCELLED','DRAFT','VOIDED'].includes(x.status)){const k=monthKey(x.order_date);if(map.has(k))map.get(k)!.sales+=Number(x.total_amount)}
  for(const x of expenses)if(x.payment_status==='PAID'){const k=monthKey(x.expense_date);if(map.has(k))map.get(k)!.expenses+=Number(x.amount)}
  for(const x of payments)if(x.status==='RECEIVED'){const k=monthKey(x.payment_date);if(map.has(k))map.get(k)!.cash+=Number(x.amount)}
  for(const x of customers){const localCreated=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x.created_at));const k=monthKey(localCreated);if(map.has(k))map.get(k)!.newCustomers+=1}
  return [...map.values()]
 },[start,end,orders,expenses,payments,customers])
 const currentSales=trend[trend.length-1]?.sales??0;const previousSales=trend[trend.length-2]?.sales??0;const momGrowth=previousSales===0?(currentSales>0?100:0):((currentSales-previousSales)/previousSales)*100
 const division=useMemo(()=>{const map=new Map<string,{name:string;sales:number;cost:number;qty:number}>()
  for(const x of items){const k=x.division||'OTHER';const v=map.get(k)??{name:k,sales:0,cost:0,qty:0};v.sales+=Number(x.line_total);v.cost+=Number(x.unit_cost??0)*Number(x.quantity);v.qty+=Number(x.quantity);map.set(k,v)}
  return [...map.values()].sort((a,b)=>b.sales-a.sales)
 },[items])
 const productRank=useMemo(()=>{const names=new Map(products.map(p=>[p.id,p.name]));const map=new Map<string,{name:string;sales:number;qty:number}>()
  for(const x of items){const k=x.product_id||x.item_name;const v=map.get(k)??{name:names.get(k)||x.item_name,sales:0,qty:0};v.sales+=Number(x.line_total);v.qty+=Number(x.quantity);map.set(k,v)}
  return [...map.values()].sort((a,b)=>b.sales-a.sales).slice(0,6)
 },[items,products])
 const exportCsv=()=>{const rows=[['Month','Sales LKR','Paid expenses LKR','Cash received LKR'],...trend.map(x=>[x.month,x.sales,x.expenses,x.cash])];const csv=rows.map(r=>r.join(',')).join('\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download='vexora-analytics.csv';a.click();URL.revokeObjectURL(url)}
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">BUSINESS INTELLIGENCE</p><h1>Analytics & growth</h1><p className="muted">Performance, cash collection, customer acquisition and product mix.</p></div><div className="analytics-actions"><button className="secondary-btn" onClick={exportCsv}><Download size={15}/> Export CSV</button><button className="secondary-btn" onClick={()=>void load()}><RefreshCw size={15}/> Refresh</button></div></div>
 <BusinessGrowthView/>
<div className="analytics-actions" style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}><button type="button" className="secondary-btn" onClick={()=>{setEnd(businessToday());setStart(businessToday().slice(0,7)+'-01')}}>This month</button><button type="button" className="secondary-btn" onClick={()=>{setEnd(businessToday());setStart(new Date(Date.parse(businessToday()+'T00:00:00Z')-29*86400000).toISOString().slice(0,10))}}>Last 30 days</button><button type="button" className="secondary-btn" onClick={()=>{setEnd(businessToday());setStart(businessToday().slice(0,4)+'-01-01')}}>This year</button></div> <div className="analytics-filter panel"><label><CalendarDays size={14}/> From<input type="date" value={start} max={end} onChange={e=>setStart(e.target.value)}/></label><label>To<input type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></label><span className="muted">All figures are LKR · selected month range · month-by-month comparison</span></div>
 {error&&<p className="error-text">{error}</p>}
 <div className="metrics-grid analytics-metrics">
  {[{label:'Sales booked',value:money(metrics.revenue),sub:metrics.orders+' valid orders',icon:CircleDollarSign,tone:'red'},{label:'Cash collected',value:money(metrics.collected),sub:'Received payments',icon:ArrowDownRight,tone:'green'},{label:'Paid expenses',value:money(metrics.paid),sub:money(metrics.pending)+' pending',icon:Wallet,tone:'orange'},{label:'Net cash movement',value:money(metrics.netCash),sub:'Collections − refunds − paid costs',icon:TrendingUp,tone:metrics.netCash>=0?'green':'orange'},{label:'New customers',value:String(metrics.customers),sub:'Created in selected period',icon:Users,tone:'blue'},{label:'Active VPN subscriptions',value:String(metrics.activeVpn),sub:metrics.expiringVpn+' expire within 7 days',icon:Activity,tone:'blue'},{label:'Gross margin estimate',value:money(metrics.gross),sub:metrics.costedCount+' costed order lines only',icon:Activity,tone:'green'},{label:'MoM revenue growth',value:trend.length>1&&previousSales>0?momGrowth.toFixed(1)+'%':'—',sub:'Within selected dates; prior month must have sales',icon:TrendingUp,tone:momGrowth>=0?'green':'orange'},{label:'VPN LK IP add-ons',value:String(metrics.lkIpOrders),sub:'Orders tagged [LK IP Included]',icon:Activity,tone:'blue'},{label:'Returning customers',value:String(Math.max(0,metrics.returningCustomers)),sub:'Customers with orders in the selected period',icon:Users,tone:'blue'}].map(x=><div className="metric-card" key={x.label}><div className="metric-top"><span>{x.label}</span><div className={'metric-icon '+x.tone}><x.icon size={17}/></div></div><strong>{x.value}</strong><small>{x.sub}</small></div>)}
 </div>
 <div className="analytics-grid"><div className="panel analytics-chart"><div className="panel-heading"><div><h2>Monthly performance</h2><p className="muted">Booked sales, paid expenses and cash collected</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend}><defs><linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#e32932" stopOpacity={.3}/><stop offset="95%" stopColor="#e32932" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#303039" strokeDasharray="3 3"/><XAxis dataKey="month" stroke="#888" tick={{fontSize:10}}/><YAxis stroke="#888" tick={{fontSize:9}} tickFormatter={v=>v>=1000?(v/1000)+'k':v}/><Tooltip formatter={(v)=>money(Number(v))} contentStyle={{background:'#19191f',border:'1px solid #383840',borderRadius:9,fontSize:11}}/><Area type="monotone" dataKey="sales" name="Sales" stroke="#ed535b" fill="url(#salesFill)" strokeWidth={2}/><Area type="monotone" dataKey="expenses" name="Paid expenses" stroke="#e6a15d" fill="transparent" strokeWidth={2}/><Area type="monotone" dataKey="cash" name="Cash collected" stroke="#55c99b" fill="transparent" strokeWidth={2}/></AreaChart></ResponsiveContainer></div></div>
 <div className="panel"><div className="panel-heading"><div><h2>Division performance</h2><p className="muted">Sales and estimated gross margin</p></div></div>{division.length?division.map(x=><div className="division-row" key={x.name}><div><b>{x.name}</b><small>{x.qty} units</small></div><div><b>{money(x.sales)}</b><small>Margin {money(x.sales-x.cost)}</small></div></div>):<div className="empty-state">No sales in this period.</div>}</div></div>
 <div className="panel analytics-chart customer-growth"><div className="panel-heading"><div><h2>Customer acquisition</h2><p className="muted">New customer accounts created each month</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={trend}><CartesianGrid stroke="#303039" strokeDasharray="3 3"/><XAxis dataKey="month" stroke="#888" tick={{fontSize:10}}/><YAxis stroke="#888" tick={{fontSize:9}} allowDecimals={false}/><Tooltip contentStyle={{background:'#19191f',border:'1px solid #383840',borderRadius:9,fontSize:11}}/><Bar dataKey="newCustomers" name="New customers" fill="#55c99b" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div></div>
 <div className="panel product-performance"><div className="panel-heading"><div><h2>Top products</h2><p className="muted">Ranked by sales value for the selected period</p></div></div>{productRank.length?productRank.map((x,i)=><div className="product-rank" key={x.name}><span className="rank-number">{String(i+1).padStart(2,'0')}</span><div className="rank-info"><b>{x.name}</b><div className="rank-bar"><i style={{width:(x.sales/Math.max(...productRank.map(p=>p.sales),1)*100)+'%'}}/></div></div><div className="rank-value"><b>{money(x.sales)}</b><small>{x.qty} sold</small></div></div>):<div className="empty-state">No product sales recorded yet.</div>}</div>
 <div className="bottom-note"><TrendingUp size={16}/><span>Net cash movement uses actual received payments, completed refunds and paid expenses. Gross margin is an estimate and excludes costs that have not been entered against order items.</span></div>
 {busy&&<div className="loading-overlay">Updating analytics…</div>}
 </section>
}
