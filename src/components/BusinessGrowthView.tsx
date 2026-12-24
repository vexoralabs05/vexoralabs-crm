import { useEffect,useMemo,useState } from 'react'
import { Activity,ArrowDownRight,CircleDollarSign,RefreshCw,TrendingUp,Users,Wallet } from 'lucide-react'
import { Bar,BarChart,CartesianGrid,Legend,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import { addDays,comparablePeriods,deltaLabel,emptyAnalytics,loadAnalytics,money,ranks,summarize,TZ,hasFinancialRecords } from './analyticsMetrics'
import type { AnalyticsData } from './analyticsMetrics'
import {useBusinessPeriod} from './BusinessPeriod'
import {lastBusinessDay,shiftBusinessMonth,nextBusinessDay} from '../lib/business-period'
import ProductSalesReport from './ProductSalesReport'

export default function BusinessGrowthView(){
 const report=useBusinessPeriod()
 const requested=useMemo(()=>{
  const base=comparablePeriods(report.through)
  if(report.month===report.currentMonth)return base
  const prior=shiftBusinessMonth(report.month,-1)
  return {...base,previous:{start:prior+'-01',end:nextBusinessDay(lastBusinessDay(prior))}}
 },[report.through,report.month,report.currentMonth])
 const [data,setData]=useState<AnalyticsData>(emptyAnalytics),[loadedPeriod,setLoadedPeriod]=useState('')
 const periods=requested,periodKey=periods.current.start+'|'+periods.current.end+'|'+periods.previous.end
 const [refreshing,setRefreshing]=useState(true),[error,setError]=useState(''),[updatedAt,setUpdatedAt]=useState(''),[version,refresh]=useState(0)
 useEffect(()=>{const timer=window.setInterval(()=>refresh(x=>x+1),60_000);return()=>clearInterval(timer)},[])
 useEffect(()=>{
  let cancelled=false
  setRefreshing(true);setError('')
  loadAnalytics({start:requested.previous.start,end:requested.current.end},false).then(result=>{
    if(!cancelled){setData(result);setLoadedPeriod(periodKey);setUpdatedAt(new Date().toLocaleTimeString('en',{hour:'2-digit',minute:'2-digit',timeZone:TZ}))}
  }).catch(err=>{if(!cancelled)setError(err instanceof Error?err.message:'Could not load growth report')}).finally(()=>{if(!cancelled)setRefreshing(false)})
  return()=>{cancelled=true}
 },[version,requested,periodKey])
 const snapshots=useMemo(()=>({current:summarize(data,periods.current),previous:summarize(data,periods.previous)}),[data,periods])
 const priorRecorded=hasFinancialRecords(data,periods.previous)
 const currentRecorded=hasFinancialRecords(data,periods.current)
 const priorCustomersRecorded=priorRecorded||snapshots.previous.customers>0
 const divisions=useMemo(()=>ranks(snapshots.current.items,'division'),[snapshots.current.items])
 const cards=[
  {label:'Booked sales',key:'sales' as const,icon:CircleDollarSign,format:money},
  {label:'Orders placed',key:'orders' as const,icon:Activity,format:String},
  {label:'New customers',key:'customers' as const,icon:Users,format:String},
  {label:'Cash received',key:'cash' as const,icon:ArrowDownRight,format:money},
  {label:'Accrued expenses incl. fees',key:'accrued' as const,icon:Wallet,format:money},
  {label:'Recorded result',key:'recordedResult' as const,icon:TrendingUp,format:money},
 ]
 const ready=Boolean(updatedAt)&&loadedPeriod===periodKey&&!error
 return <section className="growth-panel panel"><div className="growth-heading"><div><p className="eyebrow">PERFORMANCE SNAPSHOT</p><h2>Month-over-month growth</h2><p className="muted">{periods.currentTitle} {report.followsCurrent?'to date':'full month'} vs {periods.previousTitle} {report.followsCurrent?'through day '+periods.comparableDay:'full month'} · Sri Lanka time</p></div><div className="growth-live-actions"><span className="growth-live-dot">{error?'OFFLINE':refreshing?'UPDATING':'AUTO REFRESH'}</span><button className="secondary-btn compact" disabled={refreshing} onClick={()=>refresh(x=>x+1)}><RefreshCw size={14}/> Refresh</button></div></div>
 {error&&<p className="error-text" role="alert">{error}</p>}{!ready&&refreshing&&<p role="status">Calculating comparison…</p>}
 {ready&&<>
 <div className="growth-period-labels"><span><b>Selected month</b> · {periods.current.start} to {periods.today}</span><span><b>Previous</b> · {periods.previous.start} to {addDays(periods.previous.end,-1)}</span></div>
 <div className="growth-metric-grid">{cards.map(({label,key,icon:Icon,format})=>{const curr=snapshots.current[key],prev=snapshots.previous[key];const baseline=key==='customers'?priorCustomersRecorded:priorRecorded;const currentAvailable=key==='customers'?currentRecorded||curr>0:currentRecorded;const delta=key==='recordedResult'&&prev<=0?(curr-prev>=0?'+':'')+money(curr-prev):deltaLabel(curr,prev);return <div className="growth-metric" key={key}><div className="growth-metric-top"><span>{label}</span><Icon size={16}/></div><strong>{currentAvailable?format(curr):'—'}</strong><div className="growth-comparison"><span>Prev. {baseline?format(prev):'Not recorded'}</span><b className={!baseline||!currentAvailable||prev===0||key==='accrued'?'growth-new':curr>=prev?'growth-up':'growth-down'}>{baseline&&currentAvailable?delta:'No baseline'}</b></div></div>})}</div>
 <div className="growth-analysis-grid"><div className="growth-chart-card"><div className="panel-heading"><div><h3>Selected vs previous month</h3><p className="muted">Compare actual values on a shared zero baseline · LKR</p></div></div><div className="growth-chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={([{metric:'Sales',key:'sales'},{metric:'Cash',key:'cash'},{metric:'Expenses',key:'accrued'},{metric:'Result',key:'recordedResult'}] as const).map(x=>({metric:x.metric,current:currentRecorded?snapshots.current[x.key]:null,previous:priorRecorded?snapshots.previous[x.key]:null}))}><CartesianGrid stroke="rgba(190,226,237,.10)" vertical={false}/><XAxis dataKey="metric" tick={{fill:'#aeb5c5',fontSize:11}} tickLine={false} axisLine={false}/><YAxis width={55} tick={{fill:'#aeb5c5',fontSize:10}} tickLine={false} axisLine={false} tickFormatter={v=>Math.abs(v)>=1000?`${Math.round(v/1000)}k`:String(v)}/><ReferenceLine y={0} stroke="#9fb0b8" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={{background:'#101b21',border:'1px solid rgba(190,226,237,.18)',borderRadius:10,fontSize:12}}/><Legend iconType="circle" iconSize={10} wrapperStyle={{fontSize:12,paddingTop:10,lineHeight:"1.6"}}/><Bar dataKey="previous" name="Previous month" fill="#73838c" radius={4} maxBarSize={30}/><Bar dataKey="current" name="Selected month" fill="#35d8e8" radius={4} maxBarSize={30}/></BarChart></ResponsiveContainer></div><p className="growth-footnote">The comparison cards above show exact values and percentage changes. A loss is shown below zero, never as a pie slice.</p></div>
 <div className="growth-insight-card"><div className="panel-heading"><div><h3>Business health signals</h3><p className="muted">Selected reporting month</p></div></div><div className="growth-insight-row"><span>Average order value</span><b>{money(snapshots.current.averageOrder)}</b></div><div className="growth-insight-row"><span>Cash spent on expenses incl. fees</span><b>{money(snapshots.current.paid)}</b></div><div className="growth-insight-row"><span>Cash expense transfer fees</span><b>{money(snapshots.current.paidFees)}</b></div><div className="growth-insight-row"><span>Accrued expense transfer fees</span><b>{money(snapshots.current.accruedFees)}</b></div><div className="growth-insight-row"><span>Net cash movement</span><b className={snapshots.current.netCash>=0?'growth-up':'growth-down'}>{money(snapshots.current.netCash)}</b></div><div className="growth-insight-row"><span>Completed refunds</span><b>{money(snapshots.current.refunds)}</b></div><div className="growth-insight-row"><span>Unpaid expense obligations incl. fees</span><b>{money(snapshots.current.unpaid)}</b></div>{data.costsVisible&&<div className="growth-insight-row"><span>Known-cost contribution</span><b>{snapshots.current.costedLines?money(snapshots.current.margin):'—'}</b></div>}<p className="growth-footnote">Recorded result = booked sales − refunds − recorded expenses including their selected transfer fees (LKR 25 default or LKR 0). Cash expense payments include the saved fee; legacy entries use LKR 25. Refunds do not incur this fee. Opening bank balance is not profit. Cash movement uses payment dates. Known-cost contribution is separate, before discounts; do not deduct it again from recorded expenses.</p></div></div>
 <div className="growth-bottom-grid product-income-full"><div className="growth-table-card"><div className="panel-heading"><div><h3>Division performance</h3><p className="muted">Selected month line sales before discounts/refunds</p></div></div>{divisions.length?divisions.map(x=><div className="growth-list-row" key={x.key}><div><b>{x.name}</b><small>{x.qty} units</small></div><div><b>{money(x.sales)}</b>{data.costsVisible&&<small>{x.costed?money(x.margin)+' costed contribution':'Cost not recorded'} · {x.costed}/{x.lines} lines</small>}</div></div>):<div className="empty-state">No valid order items this month.</div>}</div></div>
 <ProductSalesReport data={data} period={periods.current} title="Selected month product sales & income"/>
 </>}
 <div className="growth-footer"><span>Auto-refresh every 60 seconds · visible records only</span><span>Last update: {updatedAt||'Not yet loaded'}</span></div></section>
}
