import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, ArrowDownRight, ArrowUpRight, Banknote, CalendarDays, ChartNoAxesCombined, CreditCard, ChevronDown, Landmark, Plus, Save, ShieldCheck, ShoppingBag, Users, Wallet, Wifi } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import { expenseCategoryBreakdown, hasProfitRecords, inferredOpening, monthEnd, parseBaseline, periodSummary, previousMonth, profitGrowth, projectedFunds } from '../lib/overview-finance'
import type { Baseline, ExpenseTotal, FinanceEvent, OrderTotal, RefundTotal } from '../lib/overview-finance'
import '../overview.css'
import OverviewRevenueDonut from './OverviewRevenueDonut'
import {useBusinessPeriod,BusinessPeriodPicker} from './BusinessPeriod'
import VpnSalesBreakdown from './VpnSalesBreakdown'
import { emptyProductSales, loadProductSales, productSalesSummary } from './analyticsMetrics'
import type { ProductSalesData } from './analyticsMetrics'
type Page<T>={data:T[]|null;error:{message:string}|null}
async function allRows<T>(read:(from:number,to:number)=>PromiseLike<Page<T>>):Promise<T[]>{
 const out:T[]=[]
 for(let start=0;;start+=500){
  const {data,error}=await read(start,start+499)
  if(error)throw new Error(error.message)
  out.push(...(data??[]))
  if(!data||data.length<500)return out
 }
}
const overviewProductName=(name:string)=>/^singapore vpn$/i.test(name.trim())?'VPN':name
const money=(n:number|null)=>n===null?'Not set':new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n)
const monthLabel=(s:string)=>new Date(s+'-01T00:00:00').toLocaleDateString('en',{month:'long',year:'numeric'})
const dataKey='finance_baseline_v1'
type Data={orders:OrderTotal[];expenses:ExpenseTotal[];refunds:RefundTotal[];events:FinanceEvent[]}
const empty:Data={orders:[],expenses:[],refunds:[],events:[]}
export default function OwnerOverview({today,name,customers,subscriptions,onNewSale,onNewExpense,onAnalytics,onFinance,refreshRevision=0}:{refreshRevision?:number;today:string;name:string;customers:number|null;subscriptions:number|null;onNewSale:()=>void;onNewExpense:()=>void;onAnalytics:()=>void;onFinance:()=>void}){
 const report=useBusinessPeriod(),month=report.month
 const [reportsOpen,setReportsOpen]=useState(false)
 const [trendOpen,setTrendOpen]=useState(false)
 const [chartRange,setChartRange]=useState<'week'|'month'>('week')
 const [baseline,setBaseline]=useState<Baseline>(()=>parseBaseline(null,today))
 const [draft,setDraft]=useState<Baseline>(()=>parseBaseline(null,today))
 const [form,setForm]=useState(false)
 const [data,setData]=useState<Data>(empty)
 const [productData,setProductData]=useState<ProductSalesData>(emptyProductSales)
 const [productLoaded,setProductReady]=useState(false)
 const [productError,setProductError]=useState('')
 const [loading,setLoading]=useState(true)
 const [saving,setSaving]=useState(false)
 const [loadedReady,setReady]=useState(false)
 const [loadedKey,setLoadedKey]=useState(''),[loadedProductDate,setLoadedProductDate]=useState('')
 const requestVersion=useRef(0),productVersion=useRef(0)
 const ready=loadedReady&&loadedKey===month+'|'+today+'|'+refreshRevision
 const productReady=productLoaded&&loadedProductDate===month+'|'+today+'|'+refreshRevision
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const load=useCallback(async()=>{
  const request=++requestVersion.current;setLoading(true);setReady(false);setError('')
  try{
   const setting=await supabase.from('business_settings').select('setting_value').eq('setting_key',dataKey).maybeSingle()
   if(setting.error)throw new Error(setting.error.message)
   const b=parseBaseline(setting.data?.setting_value,today)
   const previous=[previousMonth(month)+'-01',previousMonth(today.slice(0,7))+'-01'].sort()[0]
   const from=b.opening_date<previous?b.opening_date:previous
   const [orders,expenses,refunds,events]=await Promise.all([
    allRows<OrderTotal>((a,z)=>supabase.from('orders').select('order_date,total_amount,status').gte('order_date',from).lte('order_date',today).order('order_date').order('id').range(a,z)),
    allRows<ExpenseTotal>((a,z)=>supabase.from('expenses').select('expense_date,amount,payment_status,transfer_fee,category').gte('expense_date',from).lte('expense_date',today).order('expense_date').order('id').range(a,z)),
    allRows<RefundTotal>((a,z)=>supabase.from('refunds').select('refund_date,amount,status').gte('refund_date',from).lte('refund_date',today).order('refund_date').order('id').range(a,z)),
    allRows<FinanceEvent>((a,z)=>supabase.from('financial_transactions').select('occurred_on,event_type,amount,expense_transfer_fee').gte('occurred_on',from).lte('occurred_on',today).in('event_type',['PAYMENT_RECEIVED','EXPENSE_PAID','REFUND']).order('occurred_on').order('id').range(a,z))
   ])
   if(request!==requestVersion.current)return
   setBaseline(b);setData({orders,expenses,refunds,events});setLoadedKey(month+'|'+today+'|'+refreshRevision);setReady(true)
  }catch(err){if(request===requestVersion.current){setReady(false);setError(err instanceof Error?err.message:'Unable to load business overview')}}
  finally{if(request===requestVersion.current)setLoading(false)}
 },[month,today,refreshRevision])
 useEffect(()=>{void load();return()=>{requestVersion.current++}},[load])
 const productPeriod=useMemo(()=>({start:report.start,end:report.endExclusive}),[report.start,report.endExclusive])
 const loadProducts=useCallback(async()=>{const request=++productVersion.current;setProductReady(false);setProductError('');try{const result=await loadProductSales(productPeriod);if(request===productVersion.current){setProductData(result);setLoadedProductDate(month+'|'+today+'|'+refreshRevision);setProductReady(true)}}catch(err){if(request===productVersion.current)setProductError(err instanceof Error?err.message:'Could not load product sales')}},[productPeriod,month,today,refreshRevision])
 useEffect(()=>{void loadProducts();return()=>{productVersion.current++}},[loadProducts])
 const save=async(e:FormEvent)=>{
  e.preventDefault();if(saving)return
  if(!draft.opening_date||draft.opening_date>today||!draft.bank_as_of||draft.bank_as_of>today){setError('Enter a valid balance date no later than today.');return}
  if([draft.opening_amount,draft.bank_balance,draft.prior_result,draft.previous_profit_amount??null].some(n=>n!==null&&(!Number.isFinite(n)||Math.abs(n)>=1e12||Math.abs(n*100-Math.round(n*100))>0.0001))){setError('Enter valid LKR amounts with no more than two decimal places.');return}
  if(draft.prior_result!==null&&draft.opening_amount===null){setError('Set the opening balance and its date before entering earlier profit.');return}
  setSaving(true);setNotice('');setError('')
  try{
   const user=await supabase.auth.getUser()
   if(user.error||!user.data.user)throw new Error('Please sign in again.')
   const r=await supabase.from('business_settings').upsert({setting_key:dataKey,setting_value:draft,updated_by:user.data.user.id,updated_at:new Date().toISOString()},{onConflict:'setting_key'})
   if(r.error)throw new Error(r.error.message)
   setNotice('Balance details saved. No sales or expense records were changed.');setForm(false);await load()
  }catch(err){setError(err instanceof Error?err.message:'Could not save balances.')}
  finally{setSaving(false)}
 }
 const calculateOpening=async()=>{
  if(draft.bank_balance===null||!draft.opening_date||!draft.bank_as_of||draft.opening_date>draft.bank_as_of||draft.bank_as_of>today){setError('Enter the opening date and actual bank balance with an as-of date on or after the opening date.');return}
  if(!window.confirm('Calculate combined opening funds from this snapshot? Continue only if the amount includes all business bank, cash and other funds represented in recorded payment methods, and all cash movements are recorded. A bank-only balance cannot be reconciled to combined funds.'))return
  setSaving(true);setError('')
  try{
   const events=await allRows<FinanceEvent>((a,z)=>supabase.from('financial_transactions').select('occurred_on,event_type,amount,expense_transfer_fee').gte('occurred_on',draft.opening_date).lte('occurred_on',draft.bank_as_of).in('event_type',['PAYMENT_RECEIVED','EXPENSE_PAID','REFUND']).order('occurred_on').order('id').range(a,z))
   const amount=inferredOpening(draft.bank_balance,events,draft.opening_date,draft.bank_as_of)
   setDraft(x=>({...x,opening_amount:amount}));setNotice('Combined opening funds inferred from the confirmed combined snapshot less recorded net cash. Review before saving.')
  }catch(err){setError(err instanceof Error?err.message:'Could not calculate opening balance.')}
  finally{setSaving(false)}
 }
 const current=useMemo(()=>periodSummary(data.orders,data.expenses,data.refunds,data.events,report.start,report.through),[data,report.start,report.through])
 const prevMonth=previousMonth(month)
 const previous=useMemo(()=>periodSummary(data.orders,data.expenses,data.refunds,data.events,prevMonth+'-01',monthEnd(prevMonth)),[data,prevMonth])

 const actualMonth=today.slice(0,7),prevActualMonth=previousMonth(actualMonth)
 const prevActualEnd=monthEnd(prevActualMonth)
 const priorComparableEnd=prevActualMonth+'-'+String(Math.min(Number(today.slice(-2)),Number(prevActualEnd.slice(-2)))).padStart(2,'0')
 const dailyStats=useMemo(()=>periodSummary(data.orders,data.expenses,data.refunds,data.events,today,today),[data,today])
 const productReport=useMemo(()=>productSalesSummary(productData,productPeriod),[productData,productPeriod])
 const productRows=productReport.rows.filter(x=>x.active!==false||x.booked!==0||x.received!==0||x.refunds!==0||x.directExpenses!==0)
 const formattedToday=new Date(today+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
 const actualStats=useMemo(()=>periodSummary(data.orders,data.expenses,data.refunds,data.events,actualMonth+'-01',today),[data,actualMonth,today])
 const prevActualStats=useMemo(()=>periodSummary(data.orders,data.expenses,data.refunds,data.events,prevActualMonth+'-01',prevActualEnd),[data,prevActualMonth,prevActualEnd])
 const priorComparable=useMemo(()=>periodSummary(data.orders,data.expenses,data.refunds,data.events,prevActualMonth+'-01',priorComparableEnd),[data,prevActualMonth,priorComparableEnd])
 const priorHasRecords=hasProfitRecords(data.orders,data.expenses,data.refunds,prevActualMonth+'-01',prevActualEnd)
 const priorHasComparable=hasProfitRecords(data.orders,data.expenses,data.refunds,prevActualMonth+'-01',priorComparableEnd)
 const manualPrior=baseline.previous_profit_month===prevActualMonth?baseline.previous_profit_amount??null:null
 const priorProfit=priorHasRecords?prevActualStats.profit:manualPrior
 const comparableProfit=priorHasComparable?priorComparable.profit:(today===monthEnd(actualMonth)?priorProfit:null)
 const historicalBaseline=hasProfitRecords(data.orders,data.expenses,data.refunds,prevMonth+'-01',monthEnd(prevMonth))
 const growth=month===actualMonth?profitGrowth(actualStats.profit,comparableProfit):profitGrowth(current.profit,historicalBaseline?previous.profit:null)
 const categories=useMemo(()=>expenseCategoryBreakdown(data.expenses,report.start,report.through),[data,report.start,report.through])
 const expected=ready?projectedFunds(baseline,data.events,today):null
 const expectedAtBank=ready?projectedFunds(baseline,data.events,baseline.bank_as_of):null
 const historicProfit=baseline.prior_result===null||baseline.opening_amount===null?null:baseline.prior_result+periodSummary(data.orders,data.expenses,data.refunds,data.events,baseline.opening_date,today).profit
 const chart=useMemo(()=>Array.from({length:Number(monthEnd(month).slice(-2))},(_,i)=>{
  const key=month+'-'+String(i+1).padStart(2,'0')
  const p=periodSummary(data.orders,data.expenses,data.refunds,data.events,key,key)
  return {day:i+1,label:new Date(key+'T00:00:00').toLocaleDateString('en',{month:'short',day:'numeric'}),Sales:p.booked,Expenses:p.accrued}
 }).filter(x=>month<today.slice(0,7)||x.day<=Number(today.slice(-2))),[data,month,today])
 const graphRows=chartRange==='week'?chart.slice(-7):chart
 const graphSales=graphRows.reduce((sum,x)=>sum+x.Sales,0),graphExpenses=graphRows.reduce((sum,x)=>sum+x.Expenses,0)
 const shown=(n:number)=>ready?money(n):'—'
 const change=(now:number,before:number,hasBaseline:boolean,partial:boolean)=>hasBaseline&&before>0?((now-before)/before*100>0?'+':'')+((now-before)/before*100).toFixed(1)+(partial?'% vs prior month to same day':'% vs previous full month'):'No comparable positive-sales baseline'
 const amountField=(field:'opening_amount'|'bank_balance'|'prior_result',value:string)=>setDraft(v=>({...v,[field]:value===''?null:Number(value)}))
 return <section className="content-section pro-overview">
  <div className="pro-welcome panel"><div><p className="eyebrow">VEXORA · BUSINESS OVERVIEW</p><h1>Welcome back, {name.split(' ')[0]}.</h1><p className="muted">Sales, costs, cash and renewals in one place.</p></div><div className="pro-action-row"><button className="primary-btn" onClick={onNewSale}><Plus size={17}/> New sale</button><button className="secondary-btn" onClick={onNewExpense}><CreditCard size={16}/> Add expense</button><button className="secondary-btn" disabled={loading} onClick={()=>{void load();void loadProducts()}}><Activity size={16}/> {loading?'Refreshing…':'Refresh'}</button></div></div>
  {error&&<p role="alert" className="error-text">{error}</p>}{notice&&<p role="status" className="success-text">{notice}</p>}
  <div className="panel month-toolbar"><BusinessPeriodPicker/></div><div className="pro-current-scope"><div><h2>{report.followsCurrent?'Current month':'Selected month'} · at a glance</h2><p className="muted">{monthLabel(month)} · through {report.through} · LKR · Colombo</p></div></div>
  <div className="pro-profit-strip pro-current-metrics" role="region" aria-label="Selected month performance">
    <div className="pro-profit-card pro-profit-current">
     <span><ChartNoAxesCombined size={16}/> Reporting month profit</span>
     <strong className={current.profit<0?'pro-loss':''}>{shown(current.profit)}</strong>
     <small>Net recorded result</small>
     <div className="pro-growth-indicator"><span className="pro-growth-label">Profit growth</span>{ready&&growth!==null?<b className={growth.difference>=0?'pro-positive':'pro-loss'}>{growth.percent!==null?(growth.percent>=0?'+':'')+growth.percent.toFixed(1)+'%':(growth.difference>=0?'+':'')+money(growth.difference)}</b>:<b>Not available</b>}<small>{month===actualMonth?'vs previous month to the same day':'vs previous full month'}</small></div>
    </div>
    <div className="pro-profit-card"><span><ShoppingBag size={16}/> Booked sales</span><strong>{shown(current.booked)}</strong><small>{ready?current.count+' recorded orders':'—'}</small></div>
    <div className="pro-profit-card"><span><Banknote size={16}/> Cash received</span><strong>{shown(current.cashIn)}</strong><small>Actual recorded payments</small></div>
    <div className="pro-profit-card pro-profit-cost"><span><Wallet size={16}/> Expenses incl. fees</span><strong>{shown(current.accrued)}</strong><small>{monthLabel(month)} · {shown(current.accruedFees)} transfer fees included</small></div>
  </div>
  <div className="pro-date-summary panel"><div className="pro-date-label"><CalendarDays size={19}/><div><small>Today's business date</small><b>{formattedToday}</b><small>Asia/Colombo</small></div></div><div><small>Today's booked revenue</small><strong>{shown(dailyStats.booked)}</strong><small>{ready?dailyStats.count+' recorded sales':'Loading'}</small></div><div><small>Today's cash received</small><strong>{shown(dailyStats.cashIn)}</strong><small>Actual recorded payments</small></div></div>
  <OverviewRevenueDonut booked={ready?current.booked:null} accrued={ready?current.accrued:null} refunds={ready?current.refunds:null} profit={ready?current.profit:null} periodLabel={monthLabel(month)+' · through '+report.through} loading={loading}/>
  <details className="pro-overview-details pro-detail-group"><summary><span><b>Business funds &amp; balances</b><small>Estimated combined funds: {ready?money(expected):'—'} · opening balance and manual snapshot</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="pro-bank panel">
   <div className="panel-heading"><div><p className="eyebrow">CASH POSITION</p><h2><Landmark size={19}/> Business funds</h2><p className="muted">Cash position and monthly business performance. Opening cash is not income.</p></div><button className="secondary-btn" disabled={loading||saving||!ready} onClick={()=>{setDraft({...baseline,previous_profit_month:prevActualMonth,previous_profit_amount:baseline.previous_profit_month===prevActualMonth?baseline.previous_profit_amount??null:null});setForm(v=>!v);setError('')}}>{form?'Close':'Manage balances'}</button></div>

   <div className="pro-profit-strip pro-previous-only">    <div className="pro-profit-card"><span><CalendarDays size={16}/> Previous month profit</span><strong className={priorProfit!==null&&priorProfit<0?'pro-loss':''}>{ready&&priorProfit!==null?money(priorProfit):ready?'Not recorded':'—'}</strong><small>{monthLabel(prevActualMonth)} · {priorHasRecords?'recorded business result':manualPrior!==null?'manually recorded total':'no CRM profit records'}</small>{ready&&!priorHasRecords&&<small>Use Manage balances to enter a known previous-month profit.</small>}</div>
   </div>
   <div className="pro-bank-grid">
    <div className="pro-bank-card pro-bank-primary"><span>Estimated combined business funds today</span><strong>{ready?money(expected):'—'}</strong><small>{baseline.opening_amount===null?'Set the opening balance to start tracking':`Opening funds + all recorded cash movements since ${baseline.opening_date}`}</small></div>
    <div className="pro-bank-card"><span>Opening balance</span><strong>{ready?money(baseline.opening_amount):'—'}</strong><small>Beginning of {baseline.opening_date}</small></div>
    <div className="pro-bank-card"><span>Reported balance · manual</span><strong>{ready?money(baseline.bank_balance):'—'}</strong><small>{baseline.bank_balance===null?'No balance entered; not connected to any bank':`Reported as of ${baseline.bank_as_of}`}</small></div>
    <div className="pro-bank-card"><span>Snapshot vs combined funds · not bank reconciliation</span><strong>{ready&&baseline.bank_balance!==null&&expectedAtBank!==null?money(baseline.bank_balance-expectedAtBank):'—'}</strong><small>Difference across all payment methods; meaningful only if snapshot includes every business fund.</small></div>
   </div>
   {form&&<form className="pro-balance-form" onSubmit={save}>
    <div className="pro-balance-intro"><b>Set combined opening funds and a reported snapshot</b><p className="muted">Enter combined business opening funds (bank, cash and other accounts) before the first recorded transactions. A bank-only balance can be recorded for reference but is not directly comparable to combined funds. Neither balance counts as revenue.</p></div>
    <label>Opening date<input type="date" value={draft.opening_date} max={today} onChange={e=>setDraft(v=>({...v,opening_date:e.target.value}))} required disabled={saving}/></label>
    <label>Combined opening funds (LKR)<input type="number" step="0.01" value={draft.opening_amount??''} onChange={e=>amountField('opening_amount',e.target.value)} placeholder="Not set" disabled={saving}/></label>
    <label>Bank balance as of<input type="date" value={draft.bank_as_of} max={today} onChange={e=>setDraft(v=>({...v,bank_as_of:e.target.value}))} required disabled={saving}/></label>
    <label>Reported balance / bank snapshot (LKR)<input type="number" step="0.01" value={draft.bank_balance??''} onChange={e=>amountField('bank_balance',e.target.value)} placeholder="Optional" disabled={saving}/></label>
    {!priorHasRecords&&<label>Previous month profit · {monthLabel(prevActualMonth)} (optional)<input type="number" step="0.01" value={draft.previous_profit_month===prevActualMonth?draft.previous_profit_amount??'':''} onChange={e=>setDraft(v=>({...v,previous_profit_month:prevActualMonth,previous_profit_amount:e.target.value===''?null:Number(e.target.value)}))} placeholder="Only enter if known" disabled={saving}/></label>}
    <label>Profit from before opening date (optional)<input type="number" step="0.01" value={draft.prior_result??''} onChange={e=>amountField('prior_result',e.target.value)} placeholder="Only if known" disabled={saving}/></label>
    <div><button type="button" className="secondary-btn" disabled={saving||draft.bank_balance===null} onClick={()=>void calculateOpening()}>Calculate opening balance</button><p className="muted pro-note">Uses a combined-funds snapshot less all recorded cash movements, including cash and bank/other payment methods. Do not use a bank-only snapshot unless it covers all business funds and movements.</p></div><p className="muted">Prior profit is a separate historical figure, not your opening bank balance. Leave blank if you don't know it.</p>
    <div className="form-actions"><button type="button" className="secondary-btn" disabled={saving} onClick={()=>setForm(false)}>Cancel</button><button className="primary-btn" disabled={saving}><Save size={16}/> {saving?'Saving…':'Save balances'}</button></div>
   </form>}
   <p className="muted pro-note">This is a manual reconciliation of all recorded cash movements, not a live bank connection. Cash in hand, transfers and withdrawals not entered in CRM may cause differences.</p>
  </div></details>

  <details className="pro-overview-details pro-detail-group" onToggle={e=>setReportsOpen(e.currentTarget.open)}><summary><span><b>Monthly reports &amp; financial details</b><small>Choose another month, compare sales and review cash movements</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="pro-detail-content"><div className="analytics-filter panel month-toolbar"><span className="muted">{monthLabel(month)} · selected reporting month · Colombo · LKR</span></div>
  <div className="pro-section-heading"><div><h2>{monthLabel(month)} · performance</h2><p className="muted">Recorded business result, separate from available funds</p></div><button className="secondary-btn" onClick={onAnalytics}><ChartNoAxesCombined size={16}/> Product & sales analytics</button></div>
  <div className="metrics-grid">
   {[{label:'Booked sales',val:shown(current.booked),sub:ready?current.count+' orders · '+change(current.booked,month===actualMonth?priorComparable.booked:previous.booked,hasProfitRecords(data.orders,data.expenses,data.refunds,prevMonth+'-01',month===actualMonth?priorComparableEnd:monthEnd(prevMonth)),month===actualMonth):'Loading',icon:ShoppingBag,tone:'red'},
   {label:'Accrued expenses',val:shown(current.accrued),sub:ready?money(current.accruedFees)+' transfer fees included · '+money(current.pending)+' pending':'Loading',icon:Wallet,tone:'orange'},
   {label:'Recorded net result',val:shown(current.profit),sub:'Sales − completed refunds − recorded expenses',icon:ChartNoAxesCombined,tone:current.profit>=0?'green':'red'}].map(x=><div className="metric-card" key={x.label}><div className="metric-top"><span>{x.label}</span><div className={'metric-icon '+x.tone}><x.icon size={18}/></div></div><strong>{x.val}</strong><small>{x.sub}</small></div>)}
  </div>
  <details className="panel pro-overview-details pro-more-finance"><summary><span><b>More financial details</b><small>Refunds, receipts, cash paid and net cash movement</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="metrics-grid">{[{label:'Refunds',val:shown(current.refunds),sub:'Completed in reporting period',icon:ArrowDownRight,tone:'orange'},
   {label:'Cash received',val:shown(current.cashIn),sub:'Actual recorded payments',icon:ArrowDownRight,tone:'green'},
   {label:'Cash paid',val:shown(current.cashOut),sub:ready?money(current.paidFees)+' transfer fees included':'Paid expenses + refunds',icon:ArrowUpRight,tone:'orange'},
   {label:'Net cash movement',val:shown(current.cashNet),sub:'Cash received less cash paid',icon:Banknote,tone:current.cashNet>=0?'green':'red'},
   {label:'Business result incl. earlier profit',val:ready&&historicProfit!==null?money(historicProfit):'Not set',sub:'Optional earlier profit + recorded result from opening date',icon:Activity,tone:'blue'}].map(x=><div className="metric-card" key={x.label}><div className="metric-top"><span>{x.label}</span><div className={'metric-icon '+x.tone}><x.icon size={18}/></div></div><strong>{x.val}</strong><small>{x.sub}</small></div>)}</div></details>
  <details className="pro-overview-details pro-detail-group" onToggle={e=>setTrendOpen(e.currentTarget.open)}><summary><span><b>Sales trend &amp; previous month</b><small>Daily chart, comparison and customer counts</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="dashboard-grid"><div className="panel chart-panel pro-daily-chart"><div className="panel-heading"><div><h2>Daily sales & costs</h2><p className="muted">{monthLabel(month)} · {graphRows.length?graphRows[0].label+' – '+graphRows[graphRows.length-1].label:'No dates'}</p></div><div className="pro-chart-switch" aria-label="Chart date range"><button type="button" className={chartRange==='week'?'selected':''} aria-pressed={chartRange==='week'} onClick={()=>setChartRange('week')}>Last 7 days</button><button type="button" className={chartRange==='month'?'selected':''} aria-pressed={chartRange==='month'} onClick={()=>setChartRange('month')}>Full month</button></div></div>
 <div className="pro-chart-totals"><div><span><i className="pro-legend-dot sales"/> Booked sales</span><strong>{shown(graphSales)}</strong></div><div><span><i className="pro-legend-dot costs"/> Expenses incl. fees</span><strong>{shown(graphExpenses)}</strong></div></div>
 <div className="pro-graph-scroll" role="region" aria-label="Scrollable daily sales and costs chart" tabIndex={0}><div className={'chart-wrap pro-chart-inner '+(chartRange==='month'?'pro-full-month':'')}>{reportsOpen&&trendOpen&&<ResponsiveContainer width="100%" height="100%" debounce={80}><BarChart data={ready?graphRows:[]} margin={{top:12,right:12,bottom:12,left:3}} barCategoryGap="22%" maxBarSize={32}><CartesianGrid stroke="#393941" vertical={false} strokeDasharray="3 3"/><XAxis dataKey="label" tick={{fill:'#c4c4ce',fontSize:11}} axisLine={false} tickLine={false} minTickGap={12}/><YAxis width={51} tick={{fill:'#c4c4ce',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={value=>value>=1000?(value/1000).toFixed(value%1000===0?0:1)+'k':String(value)}/><Tooltip formatter={x=>money(Number(x))} cursor={{fill:'rgba(255,255,255,.06)'}} contentStyle={{background:'#18181e',border:'1px solid #494954',borderRadius:10,color:'#fff'}} labelStyle={{color:'#fff',fontWeight:600}}/><Bar dataKey="Sales" name="Booked sales" fill="#43bf9c" radius={[5,5,0,0]}/><Bar dataKey="Expenses" name="Expenses incl. fees" fill="#f0ad59" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer>}</div></div>
 {ready&&!graphRows.some(x=>x.Sales||x.Expenses)&&<p className="muted pro-chart-note">No sales or expenses recorded in this range.</p>}<p className="muted pro-chart-note">Tap a bar for daily amounts in LKR. Full-month view can scroll horizontally on smaller screens.</p></div>
   <div className="panel quick-panel"><div className="panel-heading"><div><h2>Previous month</h2><p className="muted">{monthLabel(prevMonth)}</p></div><span className="pill">COMPARE</span></div><div className="pulse-row"><ShoppingBag size={17}/><div><b>{shown(previous.booked)}</b><small>Booked sales</small></div></div><div className="pulse-row"><Wallet size={17}/><div><b>{shown(previous.accrued)}</b><small>Accrued expenses</small></div></div><div className="pulse-row"><Activity size={17}/><div><b>{shown(previous.profit)}</b><small>Recorded net result</small></div></div><div className="pulse-row"><Users size={17}/><div><b>{customers??'—'} customers</b><small>Total customer records</small></div></div><div className="pulse-row"><Wifi size={17}/><div><b>{subscriptions??'—'} active</b><small>VPN subscription records</small></div></div><button className="secondary-btn" onClick={onFinance}>Open finance <ArrowUpRight size={14}/></button></div></div></details>
  </div></details>
  <details className="pro-overview-details pro-detail-group"><summary><span><b>Product and VPN performance</b><small>Product sales, costs and detailed VPN breakdown</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="panel pro-product-performance">
   <div className="panel-heading"><div><h2>Product sales in reporting month</h2><p className="muted">{monthLabel(month)} · product revenue after discounts and received payments</p></div><button className="secondary-btn" onClick={onAnalytics}>Product analytics <ArrowUpRight size={14}/></button></div>
   <div className="pro-product-leader"><span>Top-selling product</span><b>{productReady?(productReport.leaderBySales?overviewProductName(productReport.leaderBySales.name):'No recorded sales'):'—'}</b><strong>{productReady&&productReport.leaderBySales?money(productReport.leaderBySales.booked):'—'}</strong></div>
   {productError?<p className="error-text" role="alert">{productError}</p>:!productReady?<p className="muted">Loading product sales…</p>:<div className="pro-product-grid">{productRows.map((row,i)=><article className="pro-product-card" key={row.key}><div><b>{overviewProductName(row.name)}</b><span className="pill">{i===0&&row.booked>0?'TOP SALES':row.division}</span></div><strong>{money(row.booked)}</strong><small>Booked sales · {row.units} units</small><div className="pro-product-cash"><span>Cash received <b>{money(row.received)}</b></span><span>After refunds <b>{money(row.netCash)}</b></span><span>Direct expenses incl. fees <b>{money(row.directExpenses)}</b></span><span>Product result* <b>{money(row.provisionalProfit)}</b></span></div></article>)}</div>}
   {productReady&&<p className="muted pro-note">Shared / unassigned expenses: {money(productReport.sharedExpenseTotal)} incl. fees. {productReport.totalDirectExpenses===0?'No expenses assigned directly to products. ':''} *Product result excludes shared costs and unallocated refunds; unlinked expenses are not deducted from individual products.</p>}
   {productReady&&(productReport.unallocatedCash!==0||productReport.unallocatedRefunds!==0||productReport.unallocatedBooked!==0)&&<p className="muted pro-note">Some mixed-product or unknown records cannot be attributed to a single product. See Analytics for unallocated amounts and details.</p>}
  </div>
  <VpnSalesBreakdown data={productData} period={productPeriod} ready={productReady} error={productError}/></details>
  <details className="pro-overview-details pro-detail-group"><summary><span><b>Expense analysis</b><small>Base expenses, transfer fees and categories</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="panel pro-expense-analysis">
   <div className="panel-heading"><div><h2>Reporting month expense analysis</h2><p className="muted">{monthLabel(month)} · recorded costs including transfer fees</p></div><span className="pill">{ready?categories.length+' CATEGORIES':'LOADING'}</span></div>
   <div className="pro-cost-totals"><div><small>Base expenses</small><b>{shown(current.accruedBase)}</b></div><div><small>Transfer fees</small><b>{shown(current.accruedFees)}</b></div><div><small>Total cost</small><b>{shown(current.accrued)}</b></div></div>
   <details className="pro-overview-details"><summary><span><b>Expense category breakdown</b><small>{ready?categories.length+' categories':'Loading'}</small></span><ChevronDown size={18} aria-hidden="true"/></summary><div className="pro-category-list">{ready&&categories.length?categories.map(row=><div className="pro-category-row" key={row.category}><span>{row.category}</span><div className="pro-category-track"><div style={{width:current.accrued>0?(row.amount/current.accrued*100)+'%':'0%'}}/></div><b>{money(row.amount)}</b><small>{current.accrued>0?(row.amount/current.accrued*100).toFixed(1)+'%':'0%'}</small></div>):<p className="muted">{ready?'No expenses recorded for this month.':'Loading expenses…'}</p>}</div></details>
  </div></details>
  <div className="bottom-note"><ShieldCheck size={17}/><span>Recorded net result includes the selected transfer fee (default LKR 25) per non-void expense and completed refunds. It excludes unrecorded costs and separate inventory accounting. Earlier bank balances are never treated as profit.</span></div>
 </section>
}
