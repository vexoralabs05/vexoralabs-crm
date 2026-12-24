import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ArrowDownRight, ArrowUpRight, CircleDollarSign, RefreshCw, PieChart as PieIcon } from 'lucide-react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { monthEnd, previousMonth } from '../lib/overview-finance'
import { businessDay } from './renewalDates'
import { expenseFee,financeComposition,financeSummary,journalValue } from './finance-charts'
import './finance-charts.css'
import FinanceGrowthTrend from './FinanceGrowthTrend'

type Tx=Pick<Tables<'financial_transactions'>,'id'|'event_type'|'event_key'|'occurred_on'|'description'|'source_table'|'direction'|'amount'|'expense_transfer_fee'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n)
const fmtDay=(date:string)=>new Date(date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const fmtMonth=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en',{month:'long',year:'numeric',timeZone:'UTC'})
function FinanceDonut({title,subtitle,inflow,base,fees,refunds,remainder,loading,error}:{title:string;subtitle:string;inflow:number;base:number;fees:number;refunds:number;remainder:string;loading:boolean;error:string}){
 const report=financeComposition(inflow,base,fees,refunds,remainder)
 return <article className="panel finance-donut-panel"><div className="panel-heading"><div><h2><PieIcon size={16}/> {title}</h2><p className="muted">{subtitle}</p></div><span className="pill">LKR</span></div>
 {loading||error?<p className="muted finance-chart-empty">{error?'Unable to load chart':'Loading financial records…'}</p>:report.slices.length===0?<p className="muted finance-chart-empty">No amounts recorded in this date range.</p>:<>
  <div className="finance-donut-visual"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={report.slices} dataKey="amount" nameKey="name" cx="50%" cy="50%" innerRadius="56%" outerRadius="91%" paddingAngle={2} stroke="#17171d" strokeWidth={2} isAnimationActive={false}>{report.slices.map(x=><Cell key={x.name} fill={x.color}/>)}</Pie><Tooltip formatter={x=>money(Number(x))} contentStyle={{background:'#17171d',border:'1px solid #4a4a55',borderRadius:10,color:'#f8f8fc'}}/></PieChart></ResponsiveContainer><div className="finance-donut-center"><small>{report.loss?'Recorded outflows':'Total inflow'}</small><strong>{money(report.denominator)}</strong></div></div>
  <div className="finance-donut-legend">{report.slices.map(x=><div key={x.name}><span><i style={{background:x.color}}/>{x.name}</span><b>{money(x.amount)}</b><small>{(x.amount/report.denominator*100).toFixed(1)}%</small></div>)}</div>
  {report.loss&&<div className="finance-chart-loss"><b>{title==='Revenue allocation'?'Recorded loss':'Cash shortfall'}: {money(Math.abs(report.net))}</b><small>Outflows exceed inflow {money(inflow)}. The chart shows positive outflow shares only.</small></div>}
 </>}
 </article>
}
export default function FinanceView({businessDate}:{businessDate?:string}={}){
 const today=businessDay(businessDate),currentMonth=today.slice(0,7),priorMonth=previousMonth(currentMonth)
 const [selectedMonth,setSelectedMonth]=useState<string|null>(null),[asOfOverride,setAsOfOverride]=useState<string|null>(null),[growthTab,setGrowthTab]=useState(false)
 const month=selectedMonth??currentMonth
 const periodEnd=monthEnd(month)<today?monthEnd(month):today
 const asOf=asOfOverride&&asOfOverride>=month+'-01'&&asOfOverride<=periodEnd?asOfOverride:periodEnd
 const [rows,setRows]=useState<Tx[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0)
 const [loadedAt,setLoadedAt]=useState('')
 const selectMonth=(m:string)=>{if(m&&m<=currentMonth){setGrowthTab(false);setSelectedMonth(m===currentMonth?null:m);setAsOfOverride(null);setPage(0)}}
 useEffect(()=>{if(growthTab)return;let active=true;setLoading(true);setError('');setPage(0);setRows([]);setLoadedAt('');void(async()=>{
  try{
   const out:Tx[]=[]
   for(let n=0;;n+=500){
    const {data,error}=await supabase.from('financial_transactions').select('id,event_type,event_key,occurred_on,description,source_table,direction,amount,expense_transfer_fee').gte('occurred_on',month+'-01').lte('occurred_on',asOf).order('occurred_on',{ascending:false}).order('id',{ascending:false}).range(n,n+499)
    if(error)throw new Error(error.message);out.push(...(data??[]));if(!data||data.length<500)break
   }
   if(active){setRows(out);setLoadedAt(new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Colombo',hour:'2-digit',minute:'2-digit'}))}
  }catch(e){if(active)setError(e instanceof Error?e.message:'Could not load finance data.')}
  finally{if(active)setLoading(false)}
 })();return()=>{active=false}},[month,asOf,refresh,growthTab])
 const summary=useMemo(()=>financeSummary(rows),[rows])
 const daily=useMemo(()=>financeSummary(rows.filter(x=>x.occurred_on===asOf)),[rows,asOf])
 const visible=rows.slice(page*50,(page+1)*50)
 const show=(n:number)=>loading||error?'—':money(n)
 return <section className="content-section finance-workspace">
 <div className="page-heading"><div><p className="eyebrow">FINANCIAL CONTROL</p><h1>Finance</h1><p className="muted">Accrual revenue, actual receipts, costs and selected transfer fees.</p></div>{!growthTab&&<button className="secondary-btn" disabled={loading} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/> {loading?'Refreshing…':'Refresh'}</button>}</div>
 <div className="panel finance-period-panel"><div className="finance-period-tabs" aria-label="Reporting period"><button className={!growthTab&&month===currentMonth?'selected':''} aria-pressed={!growthTab&&month===currentMonth} onClick={()=>selectMonth(currentMonth)}><b>Current Month</b><small>{fmtMonth(currentMonth)}</small></button><button className={!growthTab&&month===priorMonth?'selected':''} aria-pressed={!growthTab&&month===priorMonth} onClick={()=>selectMonth(priorMonth)}><b>Previous Month Records</b><small>{fmtMonth(priorMonth)}</small></button><button className={growthTab?'selected':''} aria-pressed={growthTab} onClick={()=>setGrowthTab(true)}><b>Business Growth</b><small>Month-by-month trends</small></button></div>
 {!growthTab&&<div className="finance-date-controls"><label><CalendarDays size={14}/> Reporting month<input aria-label="Reporting month" type="month" value={month} max={currentMonth} onChange={e=>selectMonth(e.target.value)}/></label><label><CalendarDays size={14}/> Through date<input aria-label="Finance through date" type="date" value={asOf} min={month+'-01'} max={periodEnd} onChange={e=>{if(e.target.value>=month+'-01'&&e.target.value<=periodEnd)setAsOfOverride(e.target.value)}}/></label><div className="finance-asof-label"><b>{fmtMonth(month)} · through {fmtDay(asOf)}</b><small className="muted">{loading?'Loading…':rows.length+' journal events'}{loadedAt?' · refreshed '+loadedAt+' Colombo':''}</small></div></div>}</div>
 {growthTab?<FinanceGrowthTrend businessDate={today}/>:<>
 <div className="metrics-grid">
 <div className="metric-card"><div className="metric-top">Sales revenue <div className="metric-icon red"><CircleDollarSign size={17}/></div></div><strong>{show(summary.revenue)}</strong><small>Confirmed order value</small></div>
 <div className="metric-card"><div className="metric-top">Cash received <div className="metric-icon green"><ArrowDownRight size={17}/></div></div><strong>{show(summary.cashIn)}</strong><small>Successful payment records</small></div>
 <div className="metric-card"><div className="metric-top">Accrued expenses <div className="metric-icon orange"><ArrowUpRight size={17}/></div></div><strong>{show(summary.expenses)}</strong><small>{show(summary.expenseFees)} transfer fees included</small></div>
 <div className="metric-card"><div className="metric-top">Monthly Profit <div className={'metric-icon '+(summary.profit>=0?'green':'red')}><CircleDollarSign size={17}/></div></div><strong>{show(summary.profit)}</strong><small>{fmtMonth(month)} through {asOf.slice(-2)} · sales less expenses/refunds</small></div></div>
 <div className="finance-charts-grid">
 <FinanceDonut title="Revenue allocation" subtitle="How recorded sales are allocated to costs, refunds and remaining profit." inflow={summary.revenue} base={summary.expenseBase} fees={summary.expenseFees} refunds={summary.refunds} remainder="Monthly profit" loading={loading} error={error}/>
 <FinanceDonut title="Cash movement" subtitle="How money received was spent; separate from booked sales." inflow={summary.cashIn} base={summary.paidBase} fees={summary.paidFees} refunds={summary.refunds} remainder="Net cash movement" loading={loading} error={error}/>
 </div>
 <div className="panel finance-day-panel"><div className="panel-heading"><div><h2>Selected day · {fmtDay(asOf)}</h2><p className="muted">Activity recorded on this date only, while the cards above show the month to date.</p></div></div><div className="finance-day-grid">{[{label:'Sales revenue',value:daily.revenue},{label:'Cash received',value:daily.cashIn},{label:'Expenses incl. fees',value:daily.expenses},{label:'Recorded profit',value:daily.profit}].map(x=><div key={x.label}><small>{x.label}</small><b>{show(x.value)}</b></div>)}</div></div>
 <div className="panel finance-note"><b>Cash movement</b><span>Cash received {show(summary.cashIn)} · Cash paid {show(summary.cashOut)} · Paid transfer fees {show(summary.paidFees)} · Net movement {show(summary.netCash)}</span></div>
 {error&&<p className="error-text" role="alert">{error}</p>}
 <div className="table-card"><table><thead><tr><th>DATE</th><th>EVENT</th><th>DESCRIPTION</th><th>DIRECTION</th><th>TOTAL</th></tr></thead><tbody>{visible.map(x=><tr key={x.id}><td>{fmtDay(x.occurred_on)}</td><td><span className="pill">{x.event_type}</span></td><td>{x.description||x.source_table}</td><td>{x.direction}</td><td><b>{money(journalValue(x))}</b>{expenseFee(x)>0&&<small className="muted" style={{display:'block'}}>{money(Number(x.amount))} + {money(expenseFee(x))} fee</small>}</td></tr>)}</tbody></table>{!loading&&!error&&rows.length===0&&<div className="empty-state">No financial transactions recorded from {fmtDay(month+'-01')} to {fmtDay(asOf)}.</div>}</div>
 {rows.length>50&&<div className="form-actions"><button className="secondary-btn" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="muted">Page {page+1} of {Math.ceil(rows.length/50)}</span><button className="secondary-btn" disabled={(page+1)*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
 <p className="muted">Monthly profit is based on recorded transactions and is provisional. Opening funds and the manually reported bank balance are separate, in Overview.</p>
 </>}
 </section>
}
