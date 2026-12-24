import { useEffect,useMemo,useState } from 'react'
import { Activity,ArrowDownRight,CalendarDays,CircleDollarSign,Download,RefreshCw,TrendingUp,Users,Wallet } from 'lucide-react'
import { Area,AreaChart,Bar,BarChart,CartesianGrid,Cell,Legend,Pie,PieChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import {useBusinessPeriod,BusinessPeriodPicker} from './BusinessPeriod'
import BusinessGrowthView from './BusinessGrowthView'
import ProductSalesReport from './ProductSalesReport'
import { addDays,emptyAnalytics,loadAnalytics,money,monthlySeries,ranks,summarize,deltaLabel,within,validExpense } from './analyticsMetrics'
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
export default function AnalyticsView(){
 const report=useBusinessPeriod(),today=report.today
 const trailingStart=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7))-12,1)).toISOString().slice(0,10)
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
 const cards=[
  {label:'Booked sales',value:money(m.sales),sub:m.orders+' valid orders · before refunds',icon:CircleDollarSign,tone:'red'},
  {label:'Accrued expenses',value:money(m.accrued),sub:money(m.accruedBase)+' base + '+money(m.accruedFees)+' fees · paid or unpaid',icon:Wallet,tone:'orange'},
  {label:'Recorded result',value:money(m.recordedResult),sub:'Sales − completed refunds − recorded expenses',icon:TrendingUp,tone:m.recordedResult>=0?'green':'orange'},
  {label:'Cash received',value:money(m.cash),sub:'Receipts by payment date',icon:ArrowDownRight,tone:'green'},
  {label:'Cash spent on expenses',value:money(m.paid),sub:money(m.paidBase)+' base + '+money(m.paidFees)+' fees · payment date',icon:Wallet,tone:'orange'},
  {label:'Net cash movement',value:money(m.netCash),sub:'Receipts − refunds − paid expenses',icon:TrendingUp,tone:m.netCash>=0?'green':'orange'},
  {label:'New customers',value:String(m.customers),sub:'Created during selected dates',icon:Users,tone:'blue'},
  {label:'Average order value',value:money(m.averageOrder),sub:'Booked sales ÷ valid orders',icon:Activity,tone:'blue'},
  {label:'Returning customers',value:String(m.returning),sub:'Existing customers who ordered',icon:Users,tone:'blue'},
  {label:'Active VPN subscriptions',value:String(active.length),sub:expiring+' expire in next 7 days · live snapshot',icon:Activity,tone:'blue'},
  {label:'VPN LK IP orders',value:String(m.ipOrders),sub:'Distinct valid orders with LK IP add-on',icon:Activity,tone:'blue'},
  ...(data.costsVisible?[{label:'Known-cost contribution',value:m.costedLines?money(m.margin):'—',sub:m.costedLines+' costed / '+(m.costedLines+m.uncostedLines)+' order lines · before order discounts',icon:TrendingUp,tone:'blue'}]:[])
 ]
 return <section className="content-section analytics-pro"><div className="page-heading"><div><p className="eyebrow">BUSINESS INTELLIGENCE</p><h1>Analytics & growth</h1><p className="muted">Understand sales, costs, cash flow and what drives growth.</p></div><div className="analytics-actions"><button className="secondary-btn" disabled={!ready||busy} onClick={exportCsv}><Download size={15}/> Export CSV</button><button className="secondary-btn" disabled={busy} onClick={()=>refresh(x=>x+1)}><RefreshCw size={15}/> Refresh</button></div></div>
 <div className="panel month-toolbar"><BusinessPeriodPicker onSelect={value=>{report.selectMonth(value);setCustom(null)}}/></div><BusinessGrowthView/>
 <div className="panel analytics-period"><div className="panel-heading"><div><h2>{custom?'Custom period report':'Selected month report'}</h2><p className="muted">Sri Lanka business dates · LKR · {custom?'Custom date range overrides only this report; the shared month remains '+report.month:'Follows the shared reporting month'}</p></div></div><div className="analytics-preset-row"><button type="button" className={"secondary-btn "+(!custom?"analytics-selected":"")} aria-pressed={!custom} onClick={()=>setCustom(null)}>Use shared reporting month</button>{presets.map(([label,from,to])=><button key={label} type="button" className={'secondary-btn '+(start===from&&end===to?'analytics-selected':'')} aria-pressed={start===from&&end===to} onClick={()=>setRange(from,to)}>{label}</button>)}</div>
 <div className="analytics-filter"><label><CalendarDays size={14}/> From<input type="date" value={start} min="2000-01-01" max={end||today} onChange={e=>setStart(e.target.value)}/></label><label>To<input type="date" value={end} min={start||'2000-01-01'} max={today} onChange={e=>setEnd(e.target.value)}/></label></div></div>
 {!valid&&<p className="error-text" role="alert">Choose a valid date range ending today or earlier.</p>}
 {error&&<p className="error-text" role="alert">{error}</p>}
 {busy&&<div className="panel" role="status">Updating report…</div>}
 {ready&&<>
 <div className="metrics-grid analytics-metrics">{cards.map(x=><div className="metric-card" key={x.label}><div className="metric-top"><span>{x.label}</span><div className={'metric-icon '+x.tone}><x.icon size={17}/></div></div><strong>{x.value}</strong><small>{x.sub}</small></div>)}</div>
 <div className="panel analytics-explainer"><h2>Profit is different from cash</h2><p>Completed refunds: <b>{money(m.refunds)}</b> · Unpaid recorded expenses incl. fees: <b>{money(m.unpaid)}</b>{m.partiallyPaid>0&&<> · Partially paid expense face value incl. fees: <b>{money(m.partiallyPaid)}</b></>}</p><p className="muted">Recorded expenses include their selected transfer fee (LKR 25 by default, or LKR 0 when waived). Cash expense payments include the fee saved on the paid event. Legacy entries without a fee use LKR 25. Refunds are unaffected. Original expense amounts remain unchanged. Recorded result is provisional; it excludes unrecorded costs and opening bank balance. Known-cost contribution is a separate estimate and is not added to or deducted again from recorded expenses. Product and division values are line totals before order-level discounts and refunds.</p></div>
 <div className="analytics-share-grid">
 <ShareChart title="Sales by division" subtitle="Share of positive line sales · before order discounts and refunds" rows={salesShares} emptyLabel="No positive sales to break down for this period." totalLabel="Line sales"/>
 <ShareChart title="Expense breakdown" subtitle="Recorded expense categories plus selected transfer fees" rows={expenseShares} emptyLabel="No recorded expenses for this period." totalLabel="Recorded costs"/>
 </div>
 <ProductSalesReport data={data} period={period} selectMonth title="Product sales & income by month"/>
 <div className="analytics-grid">
 <div className="panel analytics-chart"><div className="panel-heading"><div><h2>Sales and recorded expenses</h2><p className="muted">Accrual performance · by month within selected dates</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={financialTrend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} minTickGap={20}/><YAxis width={56} tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} tickFormatter={axis}/><ReferenceLine y={0} stroke="#8992a4" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={tooltip}/><Legend iconType="circle" iconSize={10} wrapperStyle={{fontSize:12,paddingTop:10,lineHeight:"1.6"}}/><Area dataKey="sales" name="Booked sales" stroke="#ed535b" fill="#ed535b" fillOpacity={.15} strokeWidth={2}/><Area dataKey="accrued" name="Recorded expenses incl. fees" stroke="#e6a15d" fill="transparent" strokeWidth={2}/><Area dataKey="result" name="Recorded result" stroke="#55c99b" fill="transparent" strokeWidth={2}/></AreaChart></ResponsiveContainer></div></div>
 <div className="panel"><div className="panel-heading"><div><h2>Division performance</h2><p className="muted">Line sales before order discounts</p></div></div>{divisions.length?divisions.map(x=><div className="division-row" key={x.key}><div><b>{x.name}</b><small>{x.qty} units</small></div><div><b>{money(x.sales)}</b>{data.costsVisible&&<small>{x.costed?money(x.margin)+' known-cost contribution':'Cost not recorded'} · {x.costed}/{x.lines} costed</small>}</div></div>):<div className="empty-state">No valid sales in this period.</div>}</div>
 <div className="panel analytics-chart"><div className="panel-heading"><div><h2>Cash flow</h2><p className="muted">Actual payment, refund and expense payment dates</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={financialTrend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} minTickGap={20}/><YAxis width={56} tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} tickFormatter={axis}/><ReferenceLine y={0} stroke="#8992a4" strokeDasharray="3 3"/><Tooltip formatter={v=>money(Number(v))} contentStyle={tooltip}/><Legend iconType="circle" iconSize={10} wrapperStyle={{fontSize:12,paddingTop:10,lineHeight:"1.6"}}/><Bar dataKey="cash" name="Receipts" fill="#55c99b"/><Bar dataKey="paid" name="Expense payments incl. fees" fill="#e6a15d"/><Bar dataKey="refunds" name="Refunds" fill="#ed535b"/><Bar dataKey="netCash" name="Net movement" fill="#7da5ff"/></BarChart></ResponsiveContainer></div></div>
 <div className="panel analytics-chart customer-growth"><div className="panel-heading"><div><h2>Customer acquisition</h2><p className="muted">New accounts by Sri Lanka business date</p></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={trend}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} minTickGap={20}/><YAxis width={40} tick={{fontSize:11,fill:'#aeb5c5'}} tickLine={false} axisLine={false} allowDecimals={false}/><Tooltip contentStyle={tooltip}/><Bar dataKey="customers" name="New customers" fill="#55c99b" radius={[5,5,0,0]} maxBarSize={44}/></BarChart></ResponsiveContainer></div></div></div>
 <div className="panel analytics-monthly-history"><div className="panel-heading"><div><h2>Month-by-month history</h2><p className="muted">Compare full recorded months directly; periods lacking financial records show blanks, and partial months omit growth percentages.</p></div></div><div className="analytics-history-scroll" role="region" aria-label="Monthly financial history" tabIndex={0}><table><thead><tr><th>Month</th><th>Booked sales</th><th>Recorded costs incl. fees</th><th>Recorded result</th><th>Net cash</th><th>Sales growth</th></tr></thead><tbody>{trend.map((x,i)=>{const partial=(key:string)=>(key===start.slice(0,7)&&!start.endsWith('-01'))||(key===end.slice(0,7)&&!period.end.endsWith('-01'));const prior=trend[i-1];return <tr key={x.month}><td>{x.label}{partial(x.month)&&<small> · Partial</small>}{!x.recorded&&<small> · No financial records</small>}</td><td>{x.recorded?money(x.sales):'—'}</td><td>{x.recorded?money(x.accrued):'—'}{x.recorded&&<small> · Fees {money(x.accruedFees)}</small>}</td><td className={x.recorded?(x.result>=0?'growth-up':'growth-down'):'muted'}>{x.recorded?money(x.result):'—'}</td><td className={x.recorded?(x.netCash>=0?'growth-up':'growth-down'):'muted'}>{x.recorded?money(x.netCash):'—'}</td><td>{prior&&x.recorded&&prior.recorded&&!partial(x.month)&&!partial(prior.month)?deltaLabel(x.sales,prior.sales):'—'}</td></tr>})}</tbody></table></div></div>
 <p className="muted analytics-scope-note">Historical sales, cash and costs use order and finance records, not current subscription records. Changing or removing a subscription does not change historical sales figures if the linked financial records are retained. Figures reflect records visible to this signed-in account. Opening bank balance is not profit.</p>
 </>}
 </section>
}
