import { useEffect,useMemo,useState } from 'react'
import { CalendarDays,RefreshCw,TrendingUp } from 'lucide-react'
import { CartesianGrid,Legend,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import { EXPENSE_TRANSFER_FEE,monthEnd,previousMonth } from '../lib/overview-finance'
import { dayInColombo,money } from './analyticsMetrics'
import './finance-growth-trend.css'
export type FinanceTrendRow={id:string;event_type:string;occurred_on:string;source_table:string;amount:number;expense_transfer_fee:number|null}
const shiftMonth=(month:string,n:number)=>{const [year,m]=month.split('-').map(Number);return new Date(Date.UTC(year,m-1+n,1)).toISOString().slice(0,7)}
const prettyMonth=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en',{month:'short',year:'2-digit',timeZone:'UTC'})
const amountCents=(value:number)=>Math.round(Number(value)*100)
function compute(rows:FinanceTrendRow[],from:string,to:string){
 let sales=0,expenses=0,refunds=0,fees=0,count=0
 for(const r of rows){if(r.occurred_on<from||r.occurred_on>to)continue
  const amount=amountCents(r.amount);count++
  if(r.event_type==='SALE')sales+=amount
  if(r.event_type==='REFUND')refunds+=amount
  if(r.event_type==='EXPENSE_ACCRUED'){const fee=r.source_table==='expenses'?amountCents(r.expense_transfer_fee??EXPENSE_TRANSFER_FEE):0;fees+=fee;expenses+=amount+fee}
 }
 return count?{sales:sales/100,expenses:expenses/100,refunds:refunds/100,profit:(sales-refunds-expenses)/100,fees:fees/100,count}:null
}
export function buildFinanceTrend(rows:FinanceTrendRow[],from:string,to:string,today:string){
 const result=[]
 const current=today.slice(0,7)
 for(let month=from;month<=to&&month<=current;month=shiftMonth(month,1)){
  const end=month===current?today:monthEnd(month)
  const values=compute(rows,month+'-01',end)
  const prev=previousMonth(month)
  const priorEnd=month===current?prev+'-'+String(Math.min(Number(today.slice(8,10)),Number(monthEnd(prev).slice(8,10)))).padStart(2,'0'):monthEnd(prev)
  const prior=compute(rows,prev+'-01',priorEnd)
  const salesDiff=values&&prior?fromCentsDiff(values.sales,prior.sales):null
  const profitDiff=values&&prior?fromCentsDiff(values.profit,prior.profit):null
  const salesPct=values&&prior&&prior.sales>0?(values.sales-prior.sales)/prior.sales*100:null
  result.push({month,label:prettyMonth(month),partial:month===current,hasRecords:Boolean(values),baseline:Boolean(prior),sales:values?.sales??null,expenses:values?.expenses??null,refunds:values?.refunds??null,profit:values?.profit??null,fees:values?.fees??null,salesDiff,profitDiff,salesPct})
 }
 return result
}
export function nextMonthEstimate(rows:FinanceTrendRow[],today:string){
 const current=today.slice(0,7),next=shiftMonth(current,1)
 const relevant=rows.filter(r=>['SALE','REFUND','EXPENSE_ACCRUED'].includes(r.event_type)&&r.occurred_on<=today)
 const fullMonths=[-3,-2,-1].map(n=>shiftMonth(current,n))
 const complete=fullMonths.every(m=>relevant.some(r=>r.occurred_on.startsWith(m)))
 const days=complete?fullMonths.reduce((s,m)=>s+Number(monthEnd(m).slice(8,10)),0):Number(today.slice(8,10))
 const from=complete?fullMonths[0]+'-01':current+'-01'
 const end=complete?monthEnd(fullMonths[2]):today
 const sourceRows=relevant.filter(r=>r.occurred_on>=from&&r.occurred_on<=end)
 if(!complete&&(days<7||new Set(sourceRows.map(r=>r.occurred_on)).size<3))return null
 const sum=compute(sourceRows,from,end)
 if(!sum||days<=0)return null
 const factor=Number(monthEnd(next).slice(8,10))/days
 const projected=(n:number)=>Math.round(n*factor*100)/100
 const sales=projected(sum.sales),expenses=projected(sum.expenses),refunds=projected(sum.refunds)
 return {month:next,sales,expenses,refunds,profit:Math.round((sales-expenses-refunds)*100)/100,complete,from,end}
}
const fromCentsDiff=(a:number,b:number)=>(amountCents(a)-amountCents(b))/100
const axis=(v:number)=>Math.abs(v)>=1000?(v/1000).toFixed(0)+'k':String(v)
const chartTip={background:'#19191f',border:'1px solid #383840',borderRadius:9,fontSize:12}
const change=(value:number|null)=>value===null?'—':(value>0?'+':'')+money(value)
const trendTone=(value:number|null)=>value===null?'muted':value<0?'growth-down':value>0?'growth-up':'muted'
export default function FinanceGrowthTrend({businessDate,refreshRevision=0}:{businessDate?:string;refreshRevision?:number}){
 const today=/^\d{4}-\d{2}-\d{2}$/.test(businessDate??'')?businessDate!:dayInColombo(new Date()),current=today.slice(0,7)
 const [rows,setRows]=useState<FinanceTrendRow[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[version,refresh]=useState(0)
 const [mode,setMode]=useState<'12'|'year'|'all'|'custom'>('12'),[customFrom,setCustomFrom]=useState(shiftMonth(current,-11)),[customTo,setCustomTo]=useState(current)
 useEffect(()=>{let active=true;setLoading(true);setError('')
  void(async()=>{try{
   const out:FinanceTrendRow[]=[]
   for(let n=0;;n+=500){
    const {data,error}=await supabase.from('financial_transactions').select('id,event_type,occurred_on,source_table,amount,expense_transfer_fee').in('event_type',['SALE','REFUND','EXPENSE_ACCRUED','PAYMENT_RECEIVED','EXPENSE_PAID']).lte('occurred_on',today).order('occurred_on').order('id').range(n,n+499)
    if(error)throw new Error(error.message);out.push(...(data??[]));if(!data||data.length<500)break
   }
   if(active)setRows(out)
  }catch(e){if(active)setError(e instanceof Error?e.message:'Unable to load financial trends.')}
  finally{if(active)setLoading(false)}})()
  return()=>{active=false}
 },[today,version,refreshRevision])
 const first=rows[0]?.occurred_on.slice(0,7)
 const from=mode==='all'?first??current:mode==='year'?current.slice(0,4)+'-01':mode==='12'?shiftMonth(current,-11):customFrom
 const to=mode==='custom'?customTo:current
 const valid=Boolean(from&&to&&from<=to&&to<=current&&from>='2000-01')
 const trend=useMemo(()=>valid?buildFinanceTrend(rows,from,to,today):[],[rows,from,to,today,valid])
 const currentRow=buildFinanceTrend(rows,current,current,today)[0]
 const ready=!loading&&!error&&valid
 const forecast=useMemo(()=>nextMonthEstimate(rows,today),[rows,today])
 return <section className="finance-trend"><div className="panel-heading"><div><p className="eyebrow">BUSINESS GROWTH</p><h2>Monthly financial trend</h2><p className="muted">Booked sales, recorded expenses, provisional profit and month-to-month growth · LKR · Sri Lanka time</p></div><button className="secondary-btn compact" disabled={loading} onClick={()=>refresh(x=>x+1)}><RefreshCw size={15}/> Refresh</button></div>
 <div className="panel finance-trend-filters"><div className="finance-trend-presets">{([{key:'12',label:'Last 12 months'},{key:'year',label:'This year'},{key:'all',label:'All recorded history'},{key:'custom',label:'Custom range'}] as const).map(x=><button className={'secondary-btn '+(mode===x.key?'finance-trend-selected':'')} key={x.key} aria-pressed={mode===x.key} onClick={()=>setMode(x.key)}>{x.label}</button>)}</div><div className="finance-trend-dates"><label><CalendarDays size={15}/> From month<input type="month" min="2000-01" max={to||current} value={from} onChange={e=>{setCustomFrom(e.target.value);setCustomTo(to);setMode('custom')}}/></label><label>To month<input type="month" min={from||'2000-01'} max={current} value={to} onChange={e=>{setCustomFrom(from);setCustomTo(e.target.value);setMode('custom')}}/></label></div><p className="muted">{first?'First visible journal month: '+prettyMonth(first):'No recorded journal history found.'} · Current month is month-to-date, not a forecast.</p></div>
 {!valid&&<p className="error-text" role="alert">Choose a valid reporting range ending this month or earlier.</p>}{loading&&<p role="status">Loading monthly financial history…</p>}{error&&<p className="error-text" role="alert">{error}</p>}
 {ready&&<><div className="finance-trend-mtd"><div><span>{prettyMonth(current)} · month-to-date</span><strong>{currentRow.profit===null?'No journal entries':money(currentRow.profit)}</strong><small>Provisional recorded profit</small></div><div><span>Profit change vs prior month to same day</span><strong className={trendTone(currentRow.profitDiff)}>{change(currentRow.profitDiff)}</strong><small>{currentRow.baseline?'Previous month capped at its last calendar day':'No recorded comparable baseline'}</small></div><div><span>Booked sales growth vs same days</span><strong className={trendTone(currentRow.salesPct)}>{currentRow.salesPct===null?'—':(currentRow.salesPct>0?'+':'')+currentRow.salesPct.toFixed(1)+'%'}</strong><small>Positive previous sales required for %</small></div></div>
 <div className="panel finance-trend-chart"><div className="panel-heading"><div><h3>Sales, expenses & provisional profit</h3><p className="muted">All reported months · negative profit indicates a loss · gaps mean no recorded journal entries</p></div></div>{trend.some(x=>x.hasRecords)?<div className="finance-trend-chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} minTickGap={18}/><YAxis width={56} tick={{fontSize:11,fill:'#aeb5c5'}} tickFormatter={axis}/><ReferenceLine y={0} stroke="#8992a4" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={chartTip}/><Legend iconType="circle" wrapperStyle={{fontSize:12}}/><Line dataKey="sales" name="Booked sales" stroke="#76a7ff" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line dataKey="expenses" name="Accrued expenses incl. fees" stroke="#f2aa67" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line dataKey="profit" name="Provisional profit" stroke="#55c99b" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/></LineChart></ResponsiveContainer></div>:<div className="empty-state">No journal entries in this range.</div>}</div>
 <div className="panel finance-trend-chart"><div className="panel-heading"><div><h3><TrendingUp size={17}/> Growth up / down</h3><p className="muted">Absolute change in booked sales and profit vs preceding month · current month uses comparable days</p></div></div>{trend.some(x=>x.salesDiff!==null)?<div className="finance-trend-chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} minTickGap={18}/><YAxis width={56} tick={{fontSize:11,fill:'#aeb5c5'}} tickFormatter={axis}/><ReferenceLine y={0} stroke="#8992a4" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={chartTip}/><Legend iconType="circle" wrapperStyle={{fontSize:12}}/><Line dataKey="salesDiff" name="Sales change" stroke="#76a7ff" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/><Line dataKey="profitDiff" name="Profit change" stroke="#55c99b" strokeWidth={2.5} dot={{r:3}} connectNulls={false}/></LineChart></ResponsiveContainer></div>:<div className="empty-state">No consecutive comparable months recorded yet.</div>}</div>
 <div className="panel finance-trend-chart finance-forecast"><div className="panel-heading"><div><p className="eyebrow">ESTIMATE · NOT ACTUAL RESULTS</p><h3>Next month outlook · {prettyMonth(shiftMonth(current,1))}</h3><p className="muted">Illustrative run-rate projection, not a guaranteed result.</p></div></div>{forecast?<><div className="finance-trend-mtd"><div><span>Estimated sales</span><strong>{money(forecast.sales)}</strong></div><div><span>Estimated expenses incl. fees</span><strong>{money(forecast.expenses)}</strong></div><div><span>Estimated profit after refunds</span><strong className={trendTone(forecast.profit)}>{money(forecast.profit)}</strong></div></div><p className="muted finance-trend-note">{forecast.complete?'Based on daily averages from the last three recorded completed months.':'Early estimate using this month’s recorded daily average; limited history makes it uncertain.'} Source: {forecast.from} to {forecast.end}. Assumes the same pace continues, with no seasonality or changes in sales or costs. Estimated refunds: {money(forecast.refunds)}. Never counted as actual profit.</p></>:<div className="empty-state">Not enough recorded history for a useful estimate. At least seven calendar days and three recorded activity dates are required, or three consecutive completed months.</div>}</div>
 <div className="panel finance-trend-table"><h3>Monthly financial history</h3><div role="region" aria-label="Monthly financial history values" tabIndex={0}><table><thead><tr><th>Month</th><th>Booked sales</th><th>Expenses incl. fees</th><th>Refunds</th><th>Profit</th><th>Sales growth</th><th>Profit change</th></tr></thead><tbody>{trend.map(x=><tr key={x.month}><td>{x.label}{x.partial&&<small> · MTD</small>}{!x.hasRecords&&<small> · No records</small>}</td><td>{x.sales===null?'—':money(x.sales)}</td><td>{x.expenses===null?'—':money(x.expenses)}{x.fees!==null&&x.fees>0&&<small> · {money(x.fees)} fees</small>}</td><td>{x.refunds===null?'—':money(x.refunds)}</td><td className={trendTone(x.profit)}>{x.profit===null?'—':money(x.profit)}</td><td className={trendTone(x.salesPct)}>{x.salesPct===null?'—':(x.salesPct>0?'+':'')+x.salesPct.toFixed(1)+'%'}</td><td className={trendTone(x.profitDiff)}>{change(x.profitDiff)}</td></tr>)}</tbody></table></div></div>
 <p className="muted finance-trend-note">Profit = journal sales − completed refund events − accrued expense events, including the selected transfer fee (LKR 25 default or LKR 0). Bank/opening balances are not profit. Dates follow visible journal records; periods with no events or no comparator stay blank, not fabricated zeros. All recorded history starts from the earliest visible transaction month.</p></>}
 </section>
}
