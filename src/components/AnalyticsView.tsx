import { useEffect,useMemo,useState } from 'react'
import { Activity,CalendarDays,Download,RefreshCw,TrendingUp,Users } from 'lucide-react'
import { Area,AreaChart,Bar,BarChart,CartesianGrid,Cell,Legend,Pie,PieChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import {useBusinessPeriod,BusinessPeriodPicker} from './BusinessPeriod'
import VpnSalesBreakdown from './VpnSalesBreakdown'
import {MetricLink,ReportNav,ReportPanel} from './ReportNavigation'
import './report-readable.css'
import {reportMoney} from '../lib/report-readability'
import ProductSalesReport from './ProductSalesReport'
import { addDays,emptyAnalytics,loadAnalytics,money,monthlySeries,ranks,summarize,deltaLabel,within,validExpense,hasFinancialRecords } from './analyticsMetrics'
import type { AnalyticsData } from './analyticsMetrics'
import './analytics-pro.css'
const tooltip={background:'#19191f',border:'1px solid #383840',borderRadius:9,fontSize:12}
const axis=(v:number)=>Math.abs(v)>=1000?(v/1000).toFixed(0)+'k':String(v)
const shareColors=['#ed646d','#51c9a5','#75a6ff','#f4b568','#a98dff','#42cad6','#e88dcc','#a4aebd']
type ShareSlice={key:string;name:string;value:number}
const compactNumber=(value:number)=>new Intl.NumberFormat('en-LK',{notation:'compact',maximumFractionDigits:2}).format(value)
function ShareChart({title,subtitle,rows,emptyLabel,totalLabel}:{title:string;subtitle:string;rows:ShareSlice[];emptyLabel:string;totalLabel:string}){
 const positive=rows.filter(x=>Number.isFinite(x.value)&&x.value>0).sort((a,b)=>b.value-a.value)
 const omitted=rows.some(x=>x.value<0)
 const visible=positive.length>7?[...positive.slice(0,6),{key:'__grouped_tail',name:'Other categories',value:positive.slice(6).reduce((sum,x)=>sum+x.value,0)}]:positive
 const total=visible.reduce((sum,x)=>sum+x.value,0)
 const chart=visible.map((x,i)=>({...x,color:shareColors[i]}))
 return <section className="panel analytics-share-panel"><div className="panel-heading"><div><h2>{title}</h2><p className="muted">{subtitle}</p></div></div>
 {total>0?<><div className="analytics-share-body"><div className="analytics-donut-wrap" aria-hidden="true"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={chart} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="64%" outerRadius="94%" paddingAngle={chart.length>1?2:0} stroke="none" isAnimationActive={false}>{chart.map(row=><Cell key={row.key} fill={row.color}/>)}</Pie><Tooltip formatter={v=>money(Number(v))} contentStyle={tooltip}/></PieChart></ResponsiveContainer><div className="analytics-donut-total"><small>{totalLabel}</small><strong>LKR {compactNumber(total)}</strong></div></div>
 <div className="analytics-share-info"><p className="analytics-share-total"><span>{totalLabel}</span><strong>{money(total)}</strong></p><ul className="analytics-share-legend" aria-label={title+' amounts and percentages'}>{chart.map(row=><li key={row.key}><span className="analytics-share-dot" style={{backgroundColor:row.color}} aria-hidden="true"/><span className="analytics-share-label">{row.name}</span><span className="analytics-share-amount">{money(row.value)}</span><b>{(row.value/total*100).toFixed(1)}%</b></li>)}</ul></div></div>{omitted&&<p className="muted analytics-share-note">Share chart shows positive values only; negative adjustments are excluded from the share.</p>}</>:<div className="analytics-share-empty"><div className="analytics-empty-donut" aria-hidden="true"/><p>{emptyLabel}</p>{omitted&&<small className="muted">Negative adjustments cannot be represented as a share.</small>}</div>}</section>
}
export default function AnalyticsView({onFinance,onGrowth}:{onFinance?:()=>void;onGrowth?:()=>void}={}){
 const report=useBusinessPeriod(),today=report.today
 const trailingStart=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7))-12,1)).toISOString().slice(0,10)
 const [view,setView]=useState<'summary'|'products'|'costs'|'trends'|'customers'>('summary')
 const [custom,setCustom]=useState<{start:string;end:string}|null>(null)
 const start=custom?.start??report.start,end=custom?.end??report.through
 const setStart=(value:string)=>setCustom({start:value,end}),setEnd=(value:string)=>setCustom({start,end:value})
 const [data,setData]=useState<AnalyticsData>(emptyAnalytics),[loadedRange,setLoadedRange]=useState('')
 const [revision,refresh]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState('')
 const valid=Boolean(start&&end&&start<=end&&end<=today&&start>='2000-01-01')
 const rangeKey=start+'|'+end
 const period=useMemo(()=>({start,end:valid?addDays(end,1):end}),[start,end,valid])
 useEffect(()=>{
  if(!valid){setBusy(false);return}
  let cancelled=false
  setBusy(true);setError('')
  loadAnalytics(period).then(result=>{if(!cancelled){setData(result);setLoadedRange(rangeKey)}})
   .catch(err=>{if(!cancelled)setError(err instanceof Error?err.message:'Could not load analytics')})
   .finally(()=>{if(!cancelled)setBusy(false)})
  return()=>{cancelled=true}
 },[period,rangeKey,valid,revision])
 const m=useMemo(()=>summarize(data,period),[data,period])
 const trend=useMemo(()=>valid?monthlySeries(data,period):[],[data,period,valid])
 const financialTrend=useMemo(()=>trend.map(x=>x.recorded?x:{...x,sales:null,refunds:null,accrued:null,cash:null,paid:null,netCash:null,result:null}),[trend])
 const divisions=useMemo(()=>ranks(m.items,'division'),[m.items])
 const salesShares=useMemo(()=>divisions.map(x=>({key:x.key,name:x.name,value:x.sales})),[divisions])
 const expenseShares=useMemo(()=>{
  const categories=new Map<string,number>()
  for(const expense of data.expenses){if(!validExpense(expense)||!within(expense.expense_date,period))continue
   const category=expense.category||'OTHER';categories.set(category,(categories.get(category)??0)+Number(expense.amount||0))
  }
  return [...Array.from(categories,([name,value])=>({key:'base:'+name,name,value})),{key:'fees',name:'Transfer fees',value:m.accruedFees}]
 },[data.expenses,period,m.accruedFees])
 const ready=valid&&loadedRange===rangeKey&&!error
 const setRange=(from:string,to:string)=>setCustom({start:from,end:to})
  const presets=[['Last 30 days',addDays(today,-29),today],['This year',today.slice(0,4)+'-01-01',today],['Last 12 months',trailingStart,today]]
 const exportCsv=()=>{if(!ready||busy)return;const rows=[['Month','Booked sales LKR','Completed refunds LKR','Accrued expenses base LKR','Accrued transfer fees LKR','Accrued expenses incl fees LKR','Recorded result LKR','Cash receipts LKR','Paid expenses base LKR','Paid transfer fees LKR','Paid expenses incl fees LKR','Net cash movement LKR','New customers'],...trend.map(x=>x.recorded?[x.month,x.sales,x.refunds,x.accruedBase,x.accruedFees,x.accrued,x.result,x.cash,x.paidBase,x.paidFees,x.paid,x.netCash,x.customers]:[x.month,'','','','','','','','','','', '',x.customers])];const url=URL.createObjectURL(new Blob([rows.map(r=>r.join(',')).join('\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='vexora-analytics-'+start+'-to-'+end+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const active=data.subscriptions.filter(x=>x.status==='ACTIVE')
 const expiring=active.filter(x=>x.expiry_date>=today&&x.expiry_date<=addDays(today,7)).length
 const recorded=ready&&!busy&&hasFinancialRecords(data,period)
 const show=(n:number)=>reportMoney(n,recorded,money)
 const average=m.orders?money(m.averageOrder):'—'
 const sameShared=!custom
 const partial=(key:string)=>(key===start.slice(0,7)&&!start.endsWith('-01'))||(key===end.slice(0,7)&&!period.end.endsWith('-01'))
 const moneyRows=(list:{label:string;value:number;detail:string}[])=><dl className="report-value-list">{list.map(x=><div key={x.label}><dt>{x.label}<small>{x.detail}</small></dt><dd>{show(x.value)}</dd></div>)}</dl>
 const detailCards=(cards:{label:string;value:string;sub:string;icon:typeof Activity}[])=><div className="report-detail-grid">{cards.map(x=><div className="metric-card" key={x.label}><div className="metric-top"><span>{x.label}</span><div className="metric-icon blue"><x.icon size={16}/></div></div><strong>{x.value}</strong><small>{x.sub}</small></div>)}</div>
 return <section className="content-section analytics-pro analytics-readable"><div className="page-heading"><div><p className="eyebrow">BUSINESS INTELLIGENCE</p><h1>Analytics</h1><p className="muted">See what sells, what costs money and what cash actually moved.</p></div><div className="report-actions"><button className="secondary-btn" disabled={!ready||busy} onClick={exportCsv}><Download size={15}/> Export CSV</button><button className="secondary-btn" disabled={busy} onClick={()=>refresh(x=>x+1)}><RefreshCw size={15}/> Refresh</button></div></div>
 <div className="panel report-period-compact"><BusinessPeriodPicker onSelect={value=>{report.selectMonth(value);setCustom(null)}}/><details><summary>{custom?'Custom dates active · '+start+' to '+end:'Custom dates or longer history'}</summary><p className="report-inline-hint">A custom range overrides only Analytics; the shared reporting month remains {report.month}.</p><div className="analytics-preset-row"><button type="button" className={"secondary-btn "+(!custom?"analytics-selected":"")} aria-pressed={!custom} onClick={()=>setCustom(null)}>Use shared month</button>{presets.map(([label,from,to])=><button key={label} type="button" className={'secondary-btn '+(custom&&start===from&&end===to?'analytics-selected':'')} aria-pressed={!!custom&&start===from&&end===to} onClick={()=>setRange(from,to)}>{label}</button>)}</div><div className="analytics-filter"><label><CalendarDays size={14}/> From<input type="date" value={start} min="2000-01-01" max={end||today} onChange={e=>setStart(e.target.value)}/></label><label>To<input type="date" value={end} min={start||'2000-01-01'} max={today} onChange={e=>setEnd(e.target.value)}/></label></div></details>{custom&&<MetricLink label="Return to shared reporting month" onClick={()=>setCustom(null)}/>}</div>
 <div className="report-scope-strip"><b>{start} – {end} · LKR</b><span>{custom?'Custom analytics range':report.followsCurrent?'Current month · auto':'Pinned historical month'} · Colombo</span></div>
 <ReportNav label="Analytics report sections" sections={[{key:'summary',label:'Summary'},{key:'products',label:'Products & VPN'},{key:'costs',label:'Sales & costs'},{key:'trends',label:'Trends & cash'},{key:'customers',label:'Customers'}] as const} value={view} onChange={setView}/>
 {!valid&&<p className="error-text" role="alert">Choose a valid date range ending today or earlier.</p>}
 {error&&<p className="error-text" role="alert">{error}</p>}
 {busy&&<div className="panel" role="status">Updating report…</div>}
 {ready&&!busy&&<>
 {view==='summary'&&<ReportPanel id="analytics-summary" label="Analytics summary">
 {!recorded&&<div className="report-no-data" role="status">No recorded financial activity in the selected dates. A dash means no financial records; zero values appear when records exist.</div>}
 <div className={'report-kpi-hero '+(!recorded?'report-kpi-unknown':m.recordedResult<0?'report-kpi-loss':'')}><div><h2>Recorded business result</h2><strong>{show(m.recordedResult)}</strong></div><span className="pill">{!recorded?'No records':m.recordedResult<0?'Loss':m.recordedResult===0?'Break-even':'Profit'}</span><p>Booked sales − completed refunds − accrued expenses. Opening cash and unrecorded costs are excluded.</p></div>
 <div className="report-summary-grid"><article className="panel report-equation"><h2>Booked performance</h2><p className="muted">Sale, expense and refund dates</p>{moneyRows([{label:'Booked sales',value:m.sales,detail:m.orders+' valid orders · before refunds'},{label:'Accrued expenses',value:m.accrued,detail:show(m.accruedFees)+' fees included'},{label:'Completed refunds',value:m.refunds,detail:'Refund date'}])}<MetricLink label="Sales & cost breakdowns" onClick={()=>setView('costs')}/></article><article className="panel report-equation"><h2>Actual cash movement</h2><p className="muted">Payment and refund dates</p>{moneyRows([{label:'Cash received',value:m.cash,detail:'Recorded receipts'},{label:'Paid expenses incl. fees',value:m.paid,detail:show(m.paidFees)+' fees included'},{label:'Net cash movement',value:m.netCash,detail:'Receipts − refunds − paid expenses'}])}<MetricLink label="Cash & monthly trends" onClick={()=>setView('trends')}/></article></div>
 <div className="report-actions"><button type="button" className="secondary-btn" onClick={()=>setView('products')}>Product & VPN breakdown</button><button type="button" className="secondary-btn" onClick={()=>setView('customers')}>Customer insights</button>{sameShared&&onFinance&&<button type="button" className="secondary-btn" onClick={onFinance}>Finance journal · same month</button>}{sameShared&&onGrowth&&<button type="button" className="secondary-btn" onClick={onGrowth}>Open growth analysis</button>}</div>
 <details className="panel analytics-explainer"><summary>How the figures are calculated</summary><p>Completed refunds: <b>{show(m.refunds)}</b> · Unpaid recorded expenses incl. fees: <b>{show(m.unpaid)}</b>{m.partiallyPaid>0&&<> · Partially paid expense face value incl. fees: <b>{show(m.partiallyPaid)}</b></>}</p><p className="muted">Recorded expenses include their selected transfer fee (LKR 25 by default, or LKR 0 when waived). Cash expense payments include the fee saved on the paid event. Legacy entries without a fee use LKR 25. Refunds are unaffected. Known-cost contribution is a separate estimate and is not added to or deducted again from recorded expenses. Division line totals are before order-level discounts and refunds.</p></details>
 </ReportPanel>}
 {view==='products'&&<ReportPanel id="analytics-products" label="Products and VPN sales">
 <ProductSalesReport data={data} period={period} selectMonth title="Product sales & income by month"/>
 <VpnSalesBreakdown data={data} period={period} ready={ready}/>
 </ReportPanel>}
 {view==='costs'&&<ReportPanel id="analytics-costs" label="Sales and cost breakdowns">
  <div className="analytics-share-grid">
 <ShareChart title="Sales by division" subtitle="Share of positive line sales · before order discounts and refunds" rows={salesShares} emptyLabel="No positive sales to break down for this period." totalLabel="Line sales"/>
 <ShareChart title="Expense breakdown" subtitle="Recorded expense categories plus selected transfer fees" rows={expenseShares} emptyLabel="No recorded expenses for this period." totalLabel="Recorded costs"/>
 </div>

  <div className="panel"><div className="panel-heading"><div><h2>Division performance</h2><p className="muted">Line sales before order discounts</p></div></div>{divisions.length?divisions.map(x=><div className="division-row" key={x.key}><div><b>{x.name}</b><small>{x.qty} units</small></div><div><b>{money(x.sales)}</b>{data.costsVisible&&<small>{x.costed?money(x.margin)+' known-cost contribution':'Cost not recorded'} · {x.costed}/{x.lines} costed</small>}</div></div>):<div className="empty-state">No valid sales in this period.</div>}</div>

 <div className="panel report-equation"><h2>Expense and order details</h2>{moneyRows([{label:'Expense base',value:m.accruedBase,detail:'Before transfer fees'},{label:'Accrued transfer fees',value:m.accruedFees,detail:'Selected fee per non-void expense'},{label:'Unpaid recorded expenses',value:m.unpaid,detail:'Includes selected fees'},...(m.partiallyPaid>0?[{label:'Partly paid expense face value',value:m.partiallyPaid,detail:'Full recorded cost including fee'}]:[])])}<dl className="report-value-list"><div><dt>Average order value<small>Booked sales ÷ valid orders</small></dt><dd>{average}</dd></div>{data.costsVisible&&<div><dt>Known-cost contribution<small>{m.costedLines} / {m.costedLines+m.uncostedLines} order lines costed · before order discounts</small></dt><dd>{m.costedLines?money(m.margin):'—'}</dd></div>}</dl></div>
 </ReportPanel>}
 {view==='trends'&&<ReportPanel id="analytics-trends" label="Cash flow and monthly trends">
 <div className="analytics-grid"> <div className="panel analytics-chart"><div className="panel-heading"><div><h2>Sales and recorded expenses</h2><p className="muted">Accrual performance · by month within selected dates</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={financialTrend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} minTickGap={20}/><YAxis width={56} tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} tickFormatter={axis}/><ReferenceLine y={0} stroke="#8992a4" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={tooltip}/><Legend iconType="circle" iconSize={10} wrapperStyle={{fontSize:12,paddingTop:10,lineHeight:"1.6"}}/><Area dataKey="sales" name="Booked sales" stroke="#ed535b" fill="#ed535b" fillOpacity={.15} strokeWidth={2}/><Area dataKey="accrued" name="Recorded expenses incl. fees" stroke="#e6a15d" fill="transparent" strokeWidth={2}/><Area dataKey="result" name="Recorded result" stroke="#55c99b" fill="transparent" strokeWidth={2}/></AreaChart></ResponsiveContainer></div></div>
 <div className="panel analytics-chart"><div className="panel-heading"><div><h2>Cash flow</h2><p className="muted">Actual payment, refund and expense payment dates</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={financialTrend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} minTickGap={20}/><YAxis width={56} tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} tickFormatter={axis}/><ReferenceLine y={0} stroke="#8992a4" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={tooltip}/><Legend iconType="circle" iconSize={10} wrapperStyle={{fontSize:12,paddingTop:10,lineHeight:"1.6"}}/><Bar dataKey="cash" name="Receipts" fill="#55c99b"/><Bar dataKey="paid" name="Expense payments incl. fees" fill="#e6a15d"/><Bar dataKey="refunds" name="Refunds" fill="#ed535b"/><Bar dataKey="netCash" name="Net movement" fill="#7da5ff"/></BarChart></ResponsiveContainer></div></div>
</div>
 <div className="panel analytics-monthly-history"><div className="panel-heading"><div><h2>Month-by-month history · exact amounts</h2><p className="muted">Chart values in LKR; scroll the table to see every series. Missing financial records are blank; partial months omit growth percentages.</p></div>{sameShared&&onGrowth&&<MetricLink label="Open Growth page" onClick={onGrowth}/>}</div><div className="report-monthly-table" role="region" aria-label="Exact monthly chart data" tabIndex={0}><table><thead><tr><th scope="col">Month</th><th scope="col">Booked sales</th><th scope="col">Accrued costs</th><th scope="col">Refunds</th><th scope="col">Recorded result</th><th scope="col">Cash receipts</th><th scope="col">Paid expenses</th><th scope="col">Net cash</th><th scope="col">Sales growth</th></tr></thead><tbody>{trend.map((x,i)=>{const prior=trend[i-1];return <tr key={x.month}><th scope="row">{x.label}{partial(x.month)&&<small> · Partial</small>}{!x.recorded&&<small> · No financial records</small>}</th><td>{x.recorded?money(x.sales):'—'}</td><td>{x.recorded?money(x.accrued):'—'}{x.recorded&&<small> · Fees {money(x.accruedFees)}</small>}</td><td>{x.recorded?money(x.refunds):'—'}</td><td className={x.recorded?(x.result>=0?'growth-up':'growth-down'):'muted'}>{x.recorded?money(x.result):'—'}</td><td>{x.recorded?money(x.cash):'—'}</td><td>{x.recorded?money(x.paid):'—'}{x.recorded&&<small> · Fees {money(x.paidFees)}</small>}</td><td>{x.recorded?money(x.netCash):'—'}</td><td>{prior&&x.recorded&&prior.recorded&&!partial(x.month)&&!partial(prior.month)?deltaLabel(x.sales,prior.sales):'—'}</td></tr>})}</tbody></table></div></div>
 </ReportPanel>}
 {view==='customers'&&<ReportPanel id="analytics-customers" label="Customer and subscription insights">
 {detailCards([{label:'New customers',value:String(m.customers),sub:'Created during selected dates',icon:Users},{label:'Returning customers',value:String(m.returning),sub:'Existing customers who ordered',icon:Users},{label:'Active VPN subscriptions',value:String(active.length),sub:expiring+' expire in next 7 days · live snapshot',icon:Activity},{label:'VPN LK IP orders',value:String(m.ipOrders),sub:'Distinct valid orders with LK IP add-on',icon:TrendingUp}])}
  <div className="panel analytics-chart customer-growth"><div className="panel-heading"><div><h2>Customer acquisition</h2><p className="muted">New accounts by Sri Lanka business date</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={trend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} minTickGap={20}/><YAxis width={40} tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} allowDecimals={false}/><Tooltip contentStyle={tooltip}/><Bar dataKey="customers" name="New customers" fill="#55c99b" radius={[5,5,0,0]} maxBarSize={44}/></BarChart></ResponsiveContainer></div></div>
 <div className="panel"><h2>New customers by month · exact counts</h2><div className="table-card" role="region" aria-label="Monthly new customer counts" tabIndex={0}><table><thead><tr><th scope="col">Month</th><th scope="col">New customers</th></tr></thead><tbody>{trend.map(x=><tr key={x.month}><th scope="row">{x.label}{partial(x.month)?' · Partial':''}</th><td>{x.customers}</td></tr>)}</tbody></table></div></div>
 </ReportPanel>}
  <p className="muted analytics-scope-note">Historical sales, cash and costs use order and finance records, not current subscription records. Changing or removing a subscription does not change historical sales figures if the linked financial records are retained. Figures reflect records visible to this signed-in account. Opening bank balance is not profit.</p>

 </>}
 </section>
}
