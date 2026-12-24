import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ArrowDownRight, ArrowUpRight, CircleDollarSign, RefreshCw, ChevronDown, Search, PieChart as PieIcon } from 'lucide-react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { monthEnd, previousMonth } from '../lib/overview-finance'
import { businessDay } from './renewalDates'
import { expenseFee,financeComposition,financeSummary,journalValue } from './finance-charts'
import './finance-charts.css'

type Tx=Pick<Tables<'financial_transactions'>,'id'|'event_type'|'event_key'|'occurred_on'|'description'|'source_table'|'direction'|'amount'|'expense_transfer_fee'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n)
const fmtDay=(date:string)=>new Date(date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const fmtMonth=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en',{month:'long',year:'numeric',timeZone:'UTC'})
function FinanceDonut({title,subtitle,inflow,base,fees,refunds,remainder,loading,error}:{title:string;subtitle:string;inflow:number;base:number;fees:number;refunds:number;remainder:string;loading:boolean;error:string}){
 const report=financeComposition(inflow,base,fees,refunds,remainder)
 return <article className="panel finance-donut-panel"><div className="panel-heading"><div><h2><PieIcon size={16}/> {title}</h2><p className="muted">{subtitle}</p></div><span className="pill">LKR</span></div>
 {loading||error?<p className="muted finance-chart-empty">{error?'Unable to load chart':'Loading financial records…'}</p>:report.slices.length===0?<p className="muted finance-chart-empty">No amounts recorded in this date range.</p>:<>
  <div className="finance-donut-visual" role="img" aria-label={title+' · '+money(report.denominator)+' total. Exact values are listed below the chart.'}><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={report.slices} dataKey="amount" nameKey="name" cx="50%" cy="50%" innerRadius="56%" outerRadius="91%" paddingAngle={2} stroke="#17171d" strokeWidth={2} isAnimationActive={false}>{report.slices.map(x=><Cell key={x.name} fill={x.color}/>)}</Pie><Tooltip formatter={x=>money(Number(x))} contentStyle={{background:'#17171d',border:'1px solid #4a4a55',borderRadius:10,color:'#f8f8fc'}}/></PieChart></ResponsiveContainer><div className="finance-donut-center"><small>{report.loss?'Recorded outflows':'Total inflow'}</small><strong>{money(report.denominator)}</strong></div></div>
  <div className="finance-donut-legend">{report.slices.map(x=><div key={x.name}><span><i style={{background:x.color}}/>{x.name}</span><b>{money(x.amount)}</b><small>{(x.amount/report.denominator*100).toFixed(1)}%</small></div>)}</div>
  {report.loss&&<div className="finance-chart-loss"><b>{title==='Revenue allocation'?'Recorded loss':'Cash shortfall'}: {money(Math.abs(report.net))}</b><small>Outflows exceed inflow {money(inflow)}. The chart shows positive outflow shares only.</small></div>}
 </>}
 </article>
}
export default function FinanceView({businessDate,refreshRevision=0}:{businessDate?:string;refreshRevision?:number}={}){
 const today=businessDay(businessDate),currentMonth=today.slice(0,7),priorMonth=previousMonth(currentMonth)
 const [selectedMonth,setSelectedMonth]=useState<string|null>(null),[asOfOverride,setAsOfOverride]=useState<string|null>(null)
 const month=selectedMonth??currentMonth
 const periodEnd=monthEnd(month)<today?monthEnd(month):today
 const asOf=asOfOverride&&asOfOverride>=month+'-01'&&asOfOverride<=periodEnd?asOfOverride:periodEnd
 const [rows,setRows]=useState<Tx[]>([]),[error,setError]=useState(''),[loadingRaw,setLoading]=useState(true),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0)
 const [loadedAt,setLoadedAt]=useState(''),[loadedPeriod,setLoadedPeriod]=useState('')
 const loading=loadingRaw||(!error&&loadedPeriod!==month+'|'+asOf+'|'+refreshRevision+'|'+refresh)
 const [query,setQuery]=useState(''),[eventFilter,setEventFilter]=useState('ALL')
 const selectMonth=(m:string)=>{if(m&&m<=currentMonth){setSelectedMonth(m===currentMonth?null:m);setAsOfOverride(null);setPage(0)}}
 useEffect(()=>{setQuery('');setEventFilter('ALL')},[month,asOf])
 useEffect(()=>{let active=true;setLoading(true);setError('');setPage(0);setRows([]);setLoadedAt('');void(async()=>{
  try{
   const out:Tx[]=[]
   for(let n=0;;n+=500){
    const {data,error}=await supabase.from('financial_transactions').select('id,event_type,event_key,occurred_on,description,source_table,direction,amount,expense_transfer_fee').gte('occurred_on',month+'-01').lte('occurred_on',asOf).order('occurred_on',{ascending:false}).order('id',{ascending:false}).range(n,n+499)
    if(error)throw new Error(error.message);out.push(...(data??[]));if(!data||data.length<500)break
   }
   if(active){setRows(out);setLoadedPeriod(month+'|'+asOf+'|'+refreshRevision+'|'+refresh);setLoadedAt(new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Colombo',hour:'2-digit',minute:'2-digit'}))}
  }catch(e){if(active)setError(e instanceof Error?e.message:'Could not load finance data.')}
  finally{if(active)setLoading(false)}
 })();return()=>{active=false}},[month,asOf,refresh,refreshRevision])
 const summary=useMemo(()=>financeSummary(rows),[rows])
 const daily=useMemo(()=>financeSummary(rows.filter(x=>x.occurred_on===asOf)),[rows,asOf])
 const events=useMemo(()=>[...new Set(rows.map(r=>r.event_type))].sort(),[rows])
 const filtered=useMemo(()=>rows.filter(r=>(eventFilter==='ALL'||r.event_type===eventFilter)&&(!query.trim()||[r.description??'',r.source_table,r.event_type,r.occurred_on].join(' ').toLowerCase().includes(query.trim().toLowerCase()))),[rows,eventFilter,query])
 const visible=filtered.slice(page*50,(page+1)*50)
 useEffect(()=>{setPage(0)},[query,eventFilter])
 const show=(n:number)=>loading||error?'—':money(n)
 return <section className="content-section finance-workspace">
 <div className="page-heading"><div><p className="eyebrow">FINANCIAL CONTROL</p><h1>Finance</h1><p className="muted">Understand profit, revenue, spending and actual cash movement in one place.</p></div>{<button className="secondary-btn" disabled={loading} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/> {loading?'Refreshing…':'Refresh'}</button>}</div>
 <div className="panel finance-period-panel"><div className="finance-period-tabs" aria-label="Reporting period"><button className={month===currentMonth?'selected':''} aria-pressed={month===currentMonth} onClick={()=>selectMonth(currentMonth)}><b>Current Month</b><small>{fmtMonth(currentMonth)}</small></button><button className={month===priorMonth?'selected':''} aria-pressed={month===priorMonth} onClick={()=>selectMonth(priorMonth)}><b>Previous Month Records</b><small>{fmtMonth(priorMonth)}</small></button></div>
 <div className="finance-date-controls"><label><CalendarDays size={14}/> Reporting month<input aria-label="Reporting month" type="month" value={month} max={currentMonth} onChange={e=>selectMonth(e.target.value)}/></label><label><CalendarDays size={14}/> Through date<input aria-label="Finance through date" type="date" value={asOf} min={month+'-01'} max={periodEnd} onChange={e=>{if(e.target.value>=month+'-01'&&e.target.value<=periodEnd)setAsOfOverride(e.target.value)}}/></label><div className="finance-asof-label"><b>{fmtMonth(month)} · through {fmtDay(asOf)}</b><small className="muted">{loading?'Loading…':rows.length+' journal events'}{loadedAt?' · refreshed '+loadedAt+' Colombo':''}</small></div></div></div>
 <div className="finance-summary-head"><div><p className="eyebrow">PERFORMANCE AT A GLANCE</p><h2>{fmtMonth(month)}</h2></div><span className="pill">Through {fmtDay(asOf)}</span></div>
 <div className="finance-focus-grid">
  <article className={'panel finance-profit-focus '+(summary.profit<0?'finance-profit-negative':'')}><div className="finance-profit-title"><span>Monthly Profit</span><div className={'metric-icon '+(summary.profit>=0?'green':'red')}><CircleDollarSign size={20}/></div></div><strong>{show(summary.profit)}</strong><small>Booked revenue − accrued expenses − completed refunds</small><div className="finance-focus-status"><span>{loading?'Loading…':error?'Unavailable':summary.profit<0?'Recorded loss':summary.profit>0?'Recorded profit':'Break-even / no recorded profit'}</span><span>Profit is not the bank balance</span></div></article>
  <div className="finance-focus-metrics">
   <div className="metric-card"><div className="metric-top">Sales revenue <div className="metric-icon red"><CircleDollarSign size={17}/></div></div><strong>{show(summary.revenue)}</strong><small>Confirmed sales, paid or unpaid</small></div>
   <div className="metric-card"><div className="metric-top">Cash received <div className="metric-icon green"><ArrowDownRight size={17}/></div></div><strong>{show(summary.cashIn)}</strong><small>Actual recorded customer payments</small></div>
   <div className="metric-card"><div className="metric-top">Accrued expenses <div className="metric-icon orange"><ArrowUpRight size={17}/></div></div><strong>{show(summary.expenses)}</strong><small>{show(summary.expenseFees)} transfer fees included</small></div>
  </div>
 </div>
 <div className="finance-cash-strip panel"><div><small>Cash received</small><b>{show(summary.cashIn)}</b></div><div><small>Cash paid incl. refunds</small><b>{show(summary.cashOut)}</b></div><div><small>Net cash movement</small><b className={summary.netCash<0?'finance-cash-loss':'finance-cash-positive'}>{show(summary.netCash)}</b></div></div>
 <div className="finance-charts-grid">
 <FinanceDonut title="Revenue allocation" subtitle="How recorded sales are allocated to costs, refunds and remaining profit." inflow={summary.revenue} base={summary.expenseBase} fees={summary.expenseFees} refunds={summary.refunds} remainder="Monthly profit" loading={loading} error={error}/>
 <FinanceDonut title="Cash movement" subtitle="How money received was spent; separate from booked sales." inflow={summary.cashIn} base={summary.paidBase} fees={summary.paidFees} refunds={summary.refunds} remainder="Net cash movement" loading={loading} error={error}/>
 </div>
 <details className="panel finance-day-panel finance-expand"><summary><span><b>Selected day · {fmtDay(asOf)}</b><small>Daily revenue, payments, expenses and profit</small></span><ChevronDown size={19} aria-hidden="true"/></summary><div className="finance-day-grid">{[{label:'Sales revenue',value:daily.revenue},{label:'Cash received',value:daily.cashIn},{label:'Expenses incl. fees',value:daily.expenses},{label:'Recorded profit',value:daily.profit}].map(x=><div key={x.label}><small>{x.label}</small><b>{show(x.value)}</b></div>)}</div></details>
 <details className="panel finance-expand"><summary><span><b>Cash movement details</b><small>Paid transfer fees and completed refunds</small></span><ChevronDown size={19} aria-hidden="true"/></summary><div className="finance-day-grid"><div><small>Paid transfer fees</small><b>{show(summary.paidFees)}</b></div><div><small>Completed refunds</small><b>{show(summary.refunds)}</b></div></div></details>
 {error&&<p className="error-text" role="alert">{error}</p>}
 <div className="panel finance-records-head"><div className="panel-heading"><div><h2>Transaction records</h2><p className="muted">Review the journal entries behind your totals.</p></div><span className="pill">{loading?'Loading':filtered.length+' / '+rows.length+' events'}</span></div><div className="finance-records-filter"><label><Search size={16}/> Search records<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Description, date or event" aria-label="Search financial records"/></label><label>Event type<select value={eventFilter} onChange={e=>setEventFilter(e.target.value)}><option value="ALL">All events</option>{events.map(e=><option key={e} value={e}>{e.replaceAll('_',' ')}</option>)}</select></label>{(query||eventFilter!=='ALL')&&<button type="button" className="secondary-btn compact" onClick={()=>{setQuery('');setEventFilter('ALL')}}>Clear filters</button>}</div></div>
 <div className="table-card finance-records-table mobile-record-table" role="region" tabIndex={0} aria-label="Financial transaction records"><table><thead><tr><th>DATE</th><th>EVENT</th><th>DESCRIPTION</th><th>DIRECTION</th><th>TOTAL</th></tr></thead><tbody>{!loading&&!error&&visible.map(x=><tr key={x.id}><td data-label="Date">{fmtDay(x.occurred_on)}</td><td data-label="Event"><span className="pill">{x.event_type}</span></td><td data-label="Description">{x.description||x.source_table}</td><td data-label="Direction">{x.direction}</td><td data-label="Total"><b>{money(journalValue(x))}</b>{expenseFee(x)>0&&<small className="muted" style={{display:'block'}}>{money(Number(x.amount))} + {money(expenseFee(x))} fee</small>}</td></tr>)}</tbody></table>{loading&&<div className="empty-state" role="status">Loading financial records…</div>}{error&&<div className="empty-state">Financial records unavailable. <button type="button" className="secondary-btn compact" onClick={()=>setRefresh(x=>x+1)}>Retry</button></div>}{!loading&&!error&&filtered.length===0&&<div className="empty-state">{rows.length?'No financial records match your filters.':'No financial transactions recorded from '+fmtDay(month+'-01')+' to '+fmtDay(asOf)+'.'}</div>}</div>
 {!loading&&!error&&filtered.length>50&&<div className="directory-pagination" aria-label="Financial record pages"><button className="secondary-btn" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="muted">Page {page+1} of {Math.ceil(filtered.length/50)}</span><button className="secondary-btn" disabled={(page+1)*50>=filtered.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
 <p className="muted">Monthly profit is based on recorded transactions and is provisional. Opening funds and the manually reported bank balance are separate, in Overview.</p>
 </section>
}
