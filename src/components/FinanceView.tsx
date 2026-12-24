import { useEffect, useState } from 'react'
import { CalendarDays, ArrowDownRight, ArrowUpRight, CircleDollarSign } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { EXPENSE_TRANSFER_FEE,monthEnd } from '../lib/overview-finance'
type Tx=Pick<Tables<'financial_transactions'>,'id'|'event_type'|'event_key'|'occurred_on'|'description'|'source_table'|'direction'|'amount'|'expense_transfer_fee'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n)
const fee=(x:Tx)=>x.source_table==='expenses'&&['EXPENSE_ACCRUED','EXPENSE_PAID'].includes(x.event_type)?x.expense_transfer_fee??EXPENSE_TRANSFER_FEE:0
const value=(x:Tx)=>Number(x.amount)+fee(x)
export default function FinanceView(){
 const [rows,setRows]=useState<Tx[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(false),[month,setMonth]=useState(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'}).slice(0,7)),[page,setPage]=useState(0)
 useEffect(()=>{let active=true;setLoading(true);setError('');setPage(0);setRows([]);void(async()=>{
  try{
   const out:Tx[]=[]
   for(let n=0;;n+=500){
    const {data,error}=await supabase.from('financial_transactions').select('id,event_type,event_key,occurred_on,description,source_table,direction,amount,expense_transfer_fee').gte('occurred_on',month+'-01').lte('occurred_on',monthEnd(month)).order('occurred_on',{ascending:false}).order('id',{ascending:false}).range(n,n+499)
    if(error)throw new Error(error.message);out.push(...(data??[]));if(!data||data.length<500)break
   }
   if(active)setRows(out)
  }catch(e){if(active)setError(e instanceof Error?e.message:'Could not load finance data.')}
  finally{if(active)setLoading(false)}
 })();return()=>{active=false}},[month])
 const sum=(types:string[])=>rows.filter(x=>types.includes(x.event_type)).reduce((s,x)=>s+Math.round(value(x)*100),0)/100
 const revenue=sum(['SALE']),refunds=sum(['REFUND']),expenses=sum(['EXPENSE_ACCRUED']),net=revenue-refunds-expenses,cashIn=sum(['PAYMENT_RECEIVED']),cashOut=sum(['EXPENSE_PAID','REFUND'])
 const paidFees=rows.filter(x=>x.event_type==='EXPENSE_PAID').reduce((s,x)=>s+fee(x),0)
 const accruedFees=rows.filter(x=>x.event_type==='EXPENSE_ACCRUED').reduce((s,x)=>s+fee(x),0)
 const visible=rows.slice(page*50,(page+1)*50)
 const show=(n:number)=>loading||error?'—':money(n)
 const reportingMonth=new Date(month+'-01T00:00:00Z').toLocaleDateString('en',{month:'long',year:'numeric',timeZone:'UTC'})
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">FINANCIAL CONTROL</p><h1>Finance</h1><p className="muted">Accrual revenue, actual receipts, costs and selected transfer fees.</p></div></div>
 <div className="analytics-filter panel month-toolbar"><label><CalendarDays size={14}/> Reporting month<input type="month" value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/></label><span className="muted">{loading?'Loading…':rows.length+' journal events'}</span></div>
 <div className="metrics-grid"><div className="metric-card"><div className="metric-top">Sales revenue <div className="metric-icon red"><CircleDollarSign size={17}/></div></div><strong>{show(revenue)}</strong><small>Confirmed order value</small></div><div className="metric-card"><div className="metric-top">Cash received <div className="metric-icon green"><ArrowDownRight size={17}/></div></div><strong>{show(cashIn)}</strong><small>Successful payment records</small></div><div className="metric-card"><div className="metric-top">Accrued expenses <div className="metric-icon orange"><ArrowUpRight size={17}/></div></div><strong>{show(expenses)}</strong><small>{show(accruedFees)} transfer fees included</small></div><div className="metric-card"><div className="metric-top">Monthly Profit <div className="metric-icon blue"><CircleDollarSign size={17}/></div></div><strong>{show(net)}</strong><small>{reportingMonth} · sales less refunds and recorded expenses</small></div></div>
 <div className="panel finance-note"><b>Cash movement</b><span>Cash received {show(cashIn)} · Cash paid {show(cashOut)} · Paid transfer fees {show(paidFees)} · Net movement {show(cashIn-cashOut)}</span></div>
 {error&&<p className="error-text" role="alert">{error}</p>}<div className="table-card"><table><thead><tr><th>DATE</th><th>EVENT</th><th>DESCRIPTION</th><th>DIRECTION</th><th>TOTAL</th></tr></thead><tbody>{visible.map(x=><tr key={x.id}><td>{new Date(x.occurred_on+'T00:00:00').toLocaleDateString()}</td><td><span className="pill">{x.event_type}</span></td><td>{x.description||x.source_table}</td><td>{x.direction}</td><td><b>{money(value(x))}</b>{fee(x)>0&&<small className="muted" style={{display:'block'}}>{money(Number(x.amount))} + {money(fee(x))} fee</small>}</td></tr>)}</tbody></table>{!loading&&rows.length===0&&<div className="empty-state">No financial transactions for {month}.</div>}</div>
 {rows.length>50&&<div className="form-actions"><button className="secondary-btn" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="muted">Page {page+1} of {Math.ceil(rows.length/50)}</span><button className="secondary-btn" disabled={(page+1)*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
 <p className="muted">Monthly profit is based on recorded transactions and is provisional; the bank balance and opening funds are shown separately in Overview.</p>
 </section>
}
