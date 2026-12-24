import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, RefreshCw, ChevronDown, Search, PieChart as PieIcon } from 'lucide-react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { expenseFee,financeComposition,financeSummary,journalValue } from './finance-charts'
import './finance-charts.css'
import {useBusinessPeriod,BusinessPeriodPicker} from './BusinessPeriod'
import {MetricLink,ReportNav,ReportPanel} from './ReportNavigation'
import './report-readable.css'
import {filterJournal,journalEventOptions,reportMoney} from '../lib/report-readability'
import {downloadXlsx} from '../lib/export-xlsx'
import {exportScope} from '../lib/record-discovery'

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
export default function FinanceView({refreshRevision=0}:{businessDate?:string;refreshRevision?:number}={}){
 const report=useBusinessPeriod()
 const [asOfOverride,setAsOfOverride]=useState<string|null>(null)
 const month=report.month
 const periodEnd=report.through
 const asOf=asOfOverride&&asOfOverride>=month+'-01'&&asOfOverride<=periodEnd?asOfOverride:periodEnd
 const [rows,setRows]=useState<Tx[]>([]),[error,setError]=useState(''),[loadingRaw,setLoading]=useState(true),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0)
 const [loadedAt,setLoadedAt]=useState(''),[loadedPeriod,setLoadedPeriod]=useState('')
 const loading=loadingRaw||(!error&&loadedPeriod!==month+'|'+asOf+'|'+refreshRevision+'|'+refresh)
 const [query,setQuery]=useState(''),[eventFilter,setEventFilter]=useState('ALL')
 const [view,setView]=useState<'summary'|'journal'|'charts'>('summary')
 const openJournal=(event='ALL')=>{setQuery('');setEventFilter(event);setPage(0);setView('journal')}
 const selectMonth=(m:string)=>{report.selectMonth(m);setAsOfOverride(null);setPage(0)}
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
 const events=useMemo(()=>journalEventOptions(rows),[rows])
 const filtered=useMemo(()=>filterJournal(rows,month+'-01',asOf,eventFilter,query),[rows,eventFilter,query,month,asOf])
 const visible=filtered.slice(page*50,(page+1)*50)
 const exportJournal=()=>downloadXlsx('vexora-finance-'+month+'-through-'+asOf,'Journal',['Journal date','Event type','Description','Direction','Base (LKR)','Expense transfer fee (LKR)','Total (LKR)'],filtered.map(x=>[x.occurred_on,x.event_type,x.description||x.source_table,x.direction,Number(x.amount),expenseFee(x),journalValue(x)]))
 useEffect(()=>{setPage(0)},[query,eventFilter])
 const hasRecords=!loading&&!error&&rows.length>0
 const show=(n:number)=>reportMoney(n,hasRecords,money)
 const hasDay=hasRecords&&rows.some(x=>x.occurred_on===asOf)
 const showDay=(n:number)=>reportMoney(n,hasDay,money)
 const dateLabel=month+'-01'+' – '+asOf
 const amountRows=[{label:'Booked revenue',value:summary.revenue,detail:'Order / sale date',event:'SALE'},{label:'Accrued expenses',value:summary.expenses,detail:show(summary.expenseFees)+' transfer fees included',event:'EXPENSE_ACCRUED'},{label:'Completed refunds',value:summary.refunds,detail:'Refund date',event:'REFUND'}]
 const cashRows=[{label:'Cash received',value:summary.cashIn,detail:'Actual receipt date',event:'PAYMENT_RECEIVED'},{label:'Cash paid incl. refunds',value:summary.cashOut,detail:'Paid expenses and refunds',event:'CASH_PAID'},{label:'Net cash movement',value:summary.netCash,detail:'Receipts less cash paid',event:null}]
 const renderMoneyRows=(list:typeof cashRows)=><dl className="report-value-list">{list.map(row=><div key={row.label}><dt>{row.label}<small>{row.detail}</small></dt><dd>{show(row.value)}</dd>{row.event&&<MetricLink label={row.event==='CASH_PAID'?'View expense payments & refunds':'View journal events'} onClick={()=>openJournal(row.event!)} disabled={loading||!!error}/>}</div>)}</dl>
 return <section className="content-section finance-workspace finance-readable">
 <div className="page-heading"><div><p className="eyebrow">FINANCIAL CONTROL</p><h1>Finance</h1><p className="muted">Recorded profit, actual cash and the journal behind every number.</p></div><div className="report-actions"><button className="secondary-btn" onClick={()=>openJournal()} disabled={view==='journal'&&eventFilter==='ALL'}>View transactions</button><button className="secondary-btn" disabled={loading} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/> {loading?'Refreshing…':'Refresh'}</button></div></div>
 <div className="panel finance-period-panel report-period-compact"><BusinessPeriodPicker onSelect={selectMonth}/>
 <details><summary>Through date {asOf!==periodEnd?' · custom cutoff':''}</summary><div className="finance-date-controls"><label><CalendarDays size={14}/> Report through<input aria-label="Finance through date" type="date" value={asOf} min={month+'-01'} max={periodEnd} onChange={e=>{if(e.target.value>=month+'-01'&&e.target.value<=periodEnd)setAsOfOverride(e.target.value)}}/></label>{asOf!==periodEnd&&<button type="button" className="secondary-btn compact" onClick={()=>setAsOfOverride(null)}>Use shared period end</button>}</div></details></div>
 <div className="report-scope-strip"><b>{fmtMonth(month)} · {dateLabel} · LKR</b><span>{asOf!==periodEnd?'Custom cutoff · ':report.followsCurrent?'Current month · auto · ':'Pinned month · '}{loading?'Loading…':error?'Unavailable':rows.length+' journal events'}{loadedAt&&!loading?' · refreshed '+loadedAt+' Colombo':''}</span></div>
 <ReportNav label="Finance report sections" sections={[{key:'summary',label:'Summary'},{key:'journal',label:'Transactions',count:!loading&&!error?String(rows.length):undefined},{key:'charts',label:'Charts & daily'}] as const} value={view} onChange={setView}/>
 {error&&<p className="error-text" role="alert">{error}</p>}
 {view==='summary'&&<ReportPanel id="finance-summary" label="Financial summary">
 {!loading&&!error&&!hasRecords&&<div role="status" className="report-no-data">No financial journal events recorded in this reporting period. Dashes mean no recorded data, not a measured zero.</div>}
 <div className={'report-kpi-hero '+(!hasRecords?'report-kpi-unknown':summary.profit<0?'report-kpi-loss':'')}><div><h2>Monthly profit / loss</h2><strong>{show(summary.profit)}</strong></div><span className="pill">{loading?'Loading':error?'Unavailable':!hasRecords?'No records':summary.profit<0?'Loss':summary.profit===0?'Break-even':'Profit'}</span><p>Booked revenue − accrued expenses − completed refunds. Provisional recorded result, not bank balance.</p></div>
 <div className="report-summary-grid"><article className="panel report-equation"><h2>Booked performance</h2><p className="muted">Recognized by sale, expense and refund dates.</p>{renderMoneyRows(amountRows)}</article><article className="panel report-equation"><h2>Cash movement</h2><p className="muted">Recognized by actual payment and refund dates.</p>{renderMoneyRows(cashRows)}</article></div>
 <div className="report-actions"><button type="button" className="secondary-btn" onClick={()=>openJournal()}>Review all journal records</button><button type="button" className="secondary-btn" onClick={()=>setView('charts')}>Charts &amp; daily breakdown</button></div>
 <details className="panel finance-expand"><summary><span><b>How these figures are calculated</b><small>Transfer fees, paid costs and opening funds</small></span><ChevronDown size={19} aria-hidden="true"/></summary><div className="finance-day-grid"><div><small>Expense base amount</small><b>{show(summary.expenseBase)}</b></div><div><small>Accrued transfer fees</small><b>{show(summary.expenseFees)}</b></div><div><small>Paid expense base</small><b>{show(summary.paidBase)}</b></div><div><small>Paid transfer fees</small><b>{show(summary.paidFees)}</b></div></div><p className="report-inline-hint">Opening funds and manually reported bank balance remain separate in Overview; neither counts as profit. Refunds are counted on their recorded refund dates.</p></details>
 </ReportPanel>}
 {view==='journal'&&<ReportPanel id="finance-journal" label="Financial journal"> <div className="panel finance-records-head"><div className="panel-heading"><div><h2>Transaction records</h2><p className="muted">Review the journal entries behind your totals · {dateLabel}.</p></div><span className="pill">{loading?'Loading':filtered.length+' / '+rows.length+' events'}</span></div><div className="finance-records-filter"><label><Search size={16}/> Search records<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Description, date or event" aria-label="Search financial records"/></label><label>Event type<select value={eventFilter} onChange={e=>setEventFilter(e.target.value)}><option value="ALL">All events</option>{events.map(e=><option key={e} value={e}>{e==='CASH_PAID'?'Cash paid · expense payments and refunds':e.replaceAll('_',' ')}</option>)}</select></label>{(query||eventFilter!=='ALL')&&<button type="button" className="secondary-btn compact" onClick={()=>{setQuery('');setEventFilter('ALL')}}>Clear filters</button>}<button type="button" className="secondary-btn" disabled={loading||!!error||!filtered.length} onClick={exportJournal}>Export Excel ({filtered.length})</button></div><p className="muted">{loading||error?'':exportScope(month+'-01 to '+asOf,filtered.length,'Journal event date · selected filters')}</p></div>
 <div className="table-card finance-records-table mobile-record-table" role="region" tabIndex={0} aria-label="Financial transaction records"><table><thead><tr><th>DATE</th><th>EVENT</th><th>DESCRIPTION</th><th>DIRECTION</th><th>TOTAL</th></tr></thead><tbody>{!loading&&!error&&visible.map(x=><tr key={x.id}><td data-label="Date">{fmtDay(x.occurred_on)}</td><td data-label="Event"><span className="pill">{x.event_type}</span></td><td data-label="Description">{x.description||x.source_table}</td><td data-label="Direction">{x.direction}</td><td data-label="Total"><b>{money(journalValue(x))}</b>{expenseFee(x)>0&&<small className="muted" style={{display:'block'}}>{money(Number(x.amount))} + {money(expenseFee(x))} fee</small>}</td></tr>)}</tbody></table>{loading&&<div className="empty-state" role="status">Loading financial records…</div>}{error&&<div className="empty-state">Financial records unavailable. <button type="button" className="secondary-btn compact" onClick={()=>setRefresh(x=>x+1)}>Retry</button></div>}{!loading&&!error&&filtered.length===0&&<div className="empty-state">{rows.length?'No financial records match your filters.':'No financial transactions recorded from '+fmtDay(month+'-01')+' to '+fmtDay(asOf)+'.'}</div>}</div>
 {!loading&&!error&&filtered.length>50&&<div className="directory-pagination" aria-label="Financial record pages"><button className="secondary-btn" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="muted">Page {page+1} of {Math.ceil(filtered.length/50)}</span><button className="secondary-btn" disabled={(page+1)*50>=filtered.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
</ReportPanel>}
 {view==='charts'&&<ReportPanel id="finance-charts" label="Financial charts and daily figures"> <div className="finance-charts-grid">
 <FinanceDonut title="Revenue allocation" subtitle="How recorded sales are allocated to costs, refunds and remaining profit." inflow={summary.revenue} base={summary.expenseBase} fees={summary.expenseFees} refunds={summary.refunds} remainder="Monthly profit" loading={loading} error={error}/>
 <FinanceDonut title="Cash movement" subtitle="How money received was spent; separate from booked sales." inflow={summary.cashIn} base={summary.paidBase} fees={summary.paidFees} refunds={summary.refunds} remainder="Net cash movement" loading={loading} error={error}/>
 </div>
 <details className="panel finance-day-panel finance-expand"><summary><span><b>Selected day · {fmtDay(asOf)}</b><small>Daily revenue, payments, expenses and profit</small></span><ChevronDown size={19} aria-hidden="true"/></summary><div className="finance-day-grid">{[{label:'Sales revenue',value:daily.revenue},{label:'Cash received',value:daily.cashIn},{label:'Expenses incl. fees',value:daily.expenses},{label:'Recorded profit',value:daily.profit}].map(x=><div key={x.label}><small>{x.label}</small><b>{showDay(x.value)}</b></div>)}</div></details>
 <details className="panel finance-expand"><summary><span><b>Cash movement details</b><small>Paid transfer fees and completed refunds</small></span><ChevronDown size={19} aria-hidden="true"/></summary><div className="finance-day-grid"><div><small>Paid transfer fees</small><b>{show(summary.paidFees)}</b></div><div><small>Completed refunds</small><b>{show(summary.refunds)}</b></div></div></details>
</ReportPanel>}
 <p className="report-inline-hint">All values are LKR; reporting dates use Asia/Colombo. Loaded zero values are shown as zero; unavailable or empty financial data is shown as —.</p>
 </section>
}
