import { useMemo,useState } from 'react'
import { Download,Search,Trophy,Wallet } from 'lucide-react'
import { addDays,money,productSalesSummary } from './analyticsMetrics'
import type { Period,ProductSalesData } from './analyticsMetrics'
const monthWindows=(period:Period)=>{
 const result:{key:string;label:string;period:Period}[]=[]
 if(!period.start||!period.end||period.start>=period.end)return result
 const cursor=new Date(period.start.slice(0,7)+'-01T00:00:00Z')
 while(cursor.toISOString().slice(0,10)<period.end){
  const from=cursor.toISOString().slice(0,10),label=cursor.toLocaleDateString('en',{month:'long',year:'numeric',timeZone:'UTC'})
  cursor.setUTCMonth(cursor.getUTCMonth()+1)
  const to=cursor.toISOString().slice(0,10)
  result.push({key:from.slice(0,7),label:label+(from<period.start||to>period.end?' · partial':''),period:{start:from<period.start?period.start:from,end:to>period.end?period.end:to}})
 }
 return result
}
const csvCell=(value:string|number)=>{
 const raw=String(value),safe=typeof value==='string'&&/^[=+\-@\t\r]/.test(raw)?"'"+raw:raw
 return '"'+safe.replace(/"/g,'""')+'"'
}
export default function ProductSalesReport({data,period,title='Product sales & income',selectMonth=false}:{data:ProductSalesData;period:Period;title?:string;selectMonth?:boolean}){
 const months=useMemo(()=>monthWindows(period),[period.start,period.end])
 const [month,setMonth]=useState('')
 const [search,setSearch]=useState(''),[showInactive,setShowInactive]=useState(true)
 const selected=month==='all'?'all':months.some(x=>x.key===month)?month:(months[months.length-1]?.key??'all')
 const report=selectMonth&&selected!=='all'?(months.find(m=>m.key===selected)?.period??period):period
 const result=useMemo(()=>productSalesSummary(data,report),[data,report.start,report.end])
 const term=search.trim().toLowerCase()
 const filtered=result.rows.filter(x=>(showInactive||x.orders>0||x.received!==0||x.refunds!==0||x.directExpenses!==0)&&(!term||(x.name+' '+x.division+' '+x.variants.map(v=>v.name).join(' ')).toLowerCase().includes(term)))
 const hasUnallocated=result.unallocatedBooked!==0||result.unallocatedCash!==0||result.unallocatedRefunds!==0
 const exportCsv=()=>{
  const rows:(string|number)[][]=[['Product','Division','Units','Orders','Booked sales after discounts LKR','Cash received LKR','Refunds LKR','Net cash LKR','Direct expenses incl fees LKR','Direct transfer fees LKR','Product result before shared costs LKR','Multi-product allocated booked orders'],...result.rows.map(x=>[x.name,x.division,x.units,x.orders,x.booked,x.received,x.refunds,x.netCash,x.directExpenses,x.directFees,x.provisionalProfit,x.allocatedOrders]),['Unallocated mixed or unmatched records','',0,0,result.unallocatedBooked,result.unallocatedCash,result.unallocatedRefunds,result.unallocatedCash-result.unallocatedRefunds,0,0,'',0],['Shared / unassigned expenses','',0,0,0,0,0,0,result.sharedExpenseTotal,result.sharedExpenseFees,'',0],['Total','',result.rows.reduce((s,x)=>s+x.units,0),'',result.totalBooked,result.totalCash,result.totalRefunds,result.totalCash-result.totalRefunds,result.totalDirectExpenses+result.sharedExpenseTotal,'',result.totalBooked-result.totalRefunds-result.totalDirectExpenses-result.sharedExpenseTotal,result.allocatedOrderCount]]
  const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download='vexora-products-'+report.start+'-to-'+addDays(report.end,-1)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const sales=result.leaderBySales,units=result.leaderByUnits
 return <section className="panel product-income-panel" aria-label={title}><div className="product-income-head"><div><p className="eyebrow">PRODUCT PERFORMANCE</p><h2>{title}</h2><p className="muted">{report.start} to {addDays(report.end,-1)} · LKR · Sri Lanka time</p></div><button className="secondary-btn compact" onClick={exportCsv}><Download size={14}/> Product CSV</button></div>
 <div className="product-income-controls">{selectMonth&&<label>Reporting month<select aria-label="Product reporting month" value={selected} onChange={e=>setMonth(e.target.value)}><option value="all">Entire selected report period</option>{months.map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select></label>}<label>Find product / plan<div className="product-income-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="e.g. Canva or VPN"/></div></label><label className="product-income-toggle"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/> Include products with no activity</label></div>
 <div className="product-income-summary"><div><Trophy size={19}/><span>Top product by booked sales</span><strong>{sales?.name||'No sales'}</strong><b>{sales?money(sales.booked):'—'}</b></div><div><Trophy size={19}/><span>Top product by units</span><strong>{units?.name||'No sales'}</strong><b>{units?units.units.toLocaleString()+' units':'—'}</b></div><div><Wallet size={19}/><span>Total cash received · all orders</span><strong>{money(result.totalCash)}</strong><b>{money(result.totalRefunds)} refunds</b></div></div>
 <div className="product-income-table-wrap" role="region" aria-label="Product sales and actual cash by product" tabIndex={0}><table className="product-income-table"><thead><tr><th scope="col">Product / variant</th><th scope="col">Units / orders</th><th scope="col">Booked sales</th><th scope="col">Direct costs incl. fees</th><th scope="col">Direct result*</th><th scope="col">Received cash</th><th scope="col">Refunds</th><th scope="col">Net cash</th></tr></thead><tbody>{filtered.map(x=><tr key={x.key}><td data-label="Product / variant"><div className="product-income-name"><b>{x.name}</b><small>{x.division}{x.active===false?' · Inactive':''}{x.allocatedOrders>0?' · '+x.allocatedOrders+' allocated order'+(x.allocatedOrders===1?'':'s'):''}</small>{x.variants.length>0&&<details className="product-income-variants"><summary>Prices / variants ({x.variants.length})</summary><ul>{x.variants.map(v=><li key={v.key}><span>{v.name}</span><small>{v.units} units · {v.unitPrice===null?'Price not recorded':money(v.unitPrice)+' each'} · {money(v.gross)} gross</small></li>)}</ul></details>}</div></td><td data-label="Units / orders"><b>{x.units.toLocaleString()}</b><small>{x.orders} orders</small></td><td data-label="Booked sales"><b>{money(x.booked)}</b></td><td data-label="Direct costs incl. fees">{money(x.directExpenses)}<small>{money(x.directFees)} fees</small></td><td data-label="Direct result" className={x.provisionalProfit<0?'growth-down':'growth-up'}>{money(x.provisionalProfit)}</td><td data-label="Received cash">{money(x.received)}</td><td data-label="Refunds">{money(x.refunds)}</td><td data-label="Net cash" className={x.netCash<0?'growth-down':'growth-up'}>{money(x.netCash)}</td></tr>)}</tbody></table>{!filtered.length&&<div className="empty-state">No matching products for this period.</div>}</div>
 <div className="product-income-reconcile" role="note"><b>{hasUnallocated?'Mixed or unmatched order amounts':'All visible amounts reconcile'}</b><span>Unallocated booked sales: {money(result.unallocatedBooked)} · Received cash: {money(result.unallocatedCash)} · Refunds: {money(result.unallocatedRefunds)}</span></div>
 <div className="product-income-reconcile" role="note"><b>Shared / unassigned expenses (not deducted from any product)</b><span>{money(result.sharedExpenseTotal)} incl. {money(result.sharedExpenseFees)} fees · Direct product expenses total {money(result.totalDirectExpenses)}{result.totalDirectExpenses===0?' (none assigned; not evidence of zero actual cost)':''}</span></div>
 <p className="muted product-income-note">*Product recorded result (not business net profit) = booked sales − directly linked expense obligations (including the chosen transfer fee) − refunds attributable to one product. It is provisional, before shared costs and unallocated refunds. No expenses are assigned based on division or guessed from descriptions. Booked sales use the order date and total after discounts. Multi-product bookings are allocated proportionally to stored line values; {result.allocatedOrderCount} order{result.allocatedOrderCount===1?'':'s'} allocated in this period. Cash and refunds use transaction dates, including payments on older orders. Only orders linked to exactly one product receive exact product cash attribution; multi-product or unmatched transactions remain unallocated. Variant prices and gross amounts use historical sales snapshots, not current catalogue prices.</p>
 </section>
}
