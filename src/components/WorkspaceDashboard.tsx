import { Activity, CircleDollarSign, ShieldCheck, Users, Wallet, Wifi } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
const money=(value:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:0}).format(value)
export default function Dashboard({revenue,expenses,customers,subscriptions,salesCount,loading,month,onRefresh,unavailable}:{revenue:number|null;expenses:number|null;customers:number|null;subscriptions:number|null;salesCount:number|null;loading:boolean;month:string;onRefresh:()=>Promise<void>;unavailable:boolean}){
 const value=(n:number|null)=>loading||n===null?'—':money(n)
 const count=(n:number|null)=>loading||n===null?'—':n.toLocaleString()
 const cards=[
  {label:'Booked sales',value:value(revenue),sub:salesCount===null?'Not available':count(salesCount)+' recorded orders',icon:CircleDollarSign,tone:'red'},
  {label:'Paid expenses',value:value(expenses),sub:'Recorded payments including fees',icon:Wallet,tone:'orange'},
  {label:'Customer records',value:count(customers),sub:'Total accessible records',icon:Users,tone:'blue'},
  {label:'Active VPN subscriptions',value:count(subscriptions),sub:'Active on business date',icon:Wifi,tone:'green'}
 ]
 return <section className="content-section">
  <div className="page-heading"><div><p className="eyebrow">BUSINESS OVERVIEW</p><h1>Good to see you.</h1><p className="muted">Current figures available to your workspace role.</p></div><button className="secondary-btn" disabled={loading} onClick={()=>void onRefresh()}><Activity size={16}/>{loading?'Refreshing…':'Refresh data'}</button></div>
  <div className="analytics-filter panel month-toolbar"><span><b>Reporting month</b> · {new Date(month+'-01T00:00:00').toLocaleDateString('en',{month:'long',year:'numeric'})}</span><span className="muted">Sri Lanka business calendar · LKR</span></div>
  {loading&&<p role="status" className="muted">Loading workspace metrics…</p>}
  {unavailable&&<p role="status" className="muted">Some values are unavailable. Refresh to retry.</p>}
  <div className="metrics-grid">{cards.map(card=>{const Icon=card.icon;return <div className="metric-card" key={card.label}><div className="metric-top"><span>{card.label}</span><div className={`metric-icon ${card.tone}`}><Icon size={18}/></div></div><strong>{card.value}</strong><small>{card.sub}</small></div>})}</div>
  <div className="panel chart-panel"><div className="panel-heading"><div><h2>Recorded sales and paid costs</h2><p className="muted">Booked sales and actual expense payments are different bases; this comparison is not profit.</p></div><span className="pill">{month}</span></div><div className="chart-summary"><div><small>Booked sales</small><b>{value(revenue)}</b></div><div><small>Paid expenses</small><b>{value(expenses)}</b></div></div>
  {loading||revenue===null||expenses===null?<p className="muted">{loading?'Loading chart…':'Complete sales and expense data is required for this comparison.'}</p>:<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{name:'Booked sales',amount:revenue},{name:'Paid expenses',amount:expenses}]} margin={{top:8,right:12,left:0,bottom:0}}><CartesianGrid stroke="#28282f" vertical={false}/><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:'#aeb5c5',fontSize:12}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#aeb5c5',fontSize:11}} tickFormatter={v=>v>=1000?`${v/1000}k`:String(v)}/><Tooltip contentStyle={{background:'#19191f',border:'1px solid #34343d',borderRadius:12}} formatter={x=>money(Number(x))}/><Bar dataKey="amount" fill="#00d8ee" radius={[6,6,0,0]} maxBarSize={48} isAnimationActive={false}/></BarChart></ResponsiveContainer></div>}</div>
  <div className="bottom-note"><ShieldCheck size={16}/><span>Unavailable values are not zero. Booked sales do not represent cash received, and paid expenses do not represent all accrued costs.</span></div>
 </section>
}

