import { useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, CircleDollarSign } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
type Tx=Tables<'financial_transactions'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:0}).format(n)
export default function FinanceView(){
 const [rows,setRows]=useState<Tx[]>([]);const [error,setError]=useState('')
 useEffect(()=>{supabase.from('financial_transactions').select('*').order('occurred_on',{ascending:false}).limit(100).then(({data,error})=>{if(error)setError(error.message);else setRows(data??[])})},[])
 const sum=(types:string[])=>rows.filter(x=>types.includes(x.event_type)).reduce((s,x)=>s+Number(x.amount),0)
 const revenue=sum(['SALE']);const refunds=sum(['REFUND']);const expenses=sum(['EXPENSE_ACCRUED']);const net=revenue-refunds-expenses;const cashIn=sum(['PAYMENT_RECEIVED']);const cashOut=sum(['EXPENSE_PAID','REFUND'])
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">FINANCIAL CONTROL</p><h1>Finance</h1><p className="muted">Accrual revenue, actual cash receipts and business costs.</p></div></div>
 <div className="metrics-grid"><div className="metric-card"><div className="metric-top">Sales revenue <div className="metric-icon red"><CircleDollarSign size={17}/></div></div><strong>{money(revenue)}</strong><small>Confirmed order value</small></div><div className="metric-card"><div className="metric-top">Cash received <div className="metric-icon green"><ArrowDownRight size={17}/></div></div><strong>{money(cashIn)}</strong><small>Successful payment records</small></div><div className="metric-card"><div className="metric-top">Accrued expenses <div className="metric-icon orange"><ArrowUpRight size={17}/></div></div><strong>{money(expenses)}</strong><small>Recorded expense obligations</small></div><div className="metric-card"><div className="metric-top">Pre-cost result <div className="metric-icon blue"><CircleDollarSign size={17}/></div></div><strong>{money(net)}</strong><small>Revenue less refunds and recorded expenses</small></div></div>
 <div className="panel finance-note"><b>Cash movement</b><span>Cash received {money(cashIn)} · Cash paid {money(cashOut)} · Net movement {money(cashIn-cashOut)}</span></div>
 {error&&<p className="error-text">{error}</p>}<div className="table-card"><table><thead><tr><th>DATE</th><th>EVENT</th><th>DESCRIPTION</th><th>DIRECTION</th><th>AMOUNT</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{new Date(x.occurred_on+'T00:00:00').toLocaleDateString()}</td><td><span className="pill">{x.event_type}</span></td><td>{x.description||x.source_table}</td><td>{x.direction}</td><td><b>{money(Number(x.amount))}</b></td></tr>)}</tbody></table>{rows.length===0&&<div className="empty-state">No financial transactions recorded yet.</div>}</div>
 </section>
}
