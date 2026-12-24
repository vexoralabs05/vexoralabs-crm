import {useMemo,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {ClipboardPaste,FileCheck2,ShieldCheck,UploadCloud} from 'lucide-react'
import {supabase} from '../lib/supabase'
import type {Tables} from '../types/database'
import {displayDate} from './renewalDates'
import {parseVpnOrder,exampleVpnOrder,normalizeAllowance,vpnExpiryDate,isVpnOrderComplete} from './vpnSaleParser'

type VpnPrice=Pick<Tables<'product_prices'>,'id'|'label'|'amount'|'validity_days'|'data_allowance'|'is_active'|'effective_from'|'effective_until'>
type Props={canImport?:boolean;salesMode?:boolean;prices?:VpnPrice[];onImported?:()=>void|Promise<void>;onBusyChange?:(busy:boolean)=>void}
const currency=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',minimumFractionDigits:0,maximumFractionDigits:2}).format(n)
export default function VpnSaleForm({canImport=true,salesMode=false,prices,onImported,onBusyChange}:Props){
 const [raw,setRaw]=useState('')
 const [paid,setPaid]=useState(true)
 const [paymentMethod,setPaymentMethod]=useState(salesMode?'CASH':'OTHER')
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [sample,setSample]=useState(false)
 const submitLock=useRef(false)
 const parsed=useMemo(()=>parseVpnOrder(raw),[raw])
 const expiryDate=useMemo(()=>vpnExpiryDate(parsed),[parsed])
 const complete=isVpnOrderComplete(parsed,raw,expiryDate)
 const importDate=new Date().toISOString().slice(0,10)
 const candidates=prices?.filter(p=>p.is_active&&p.effective_from<=importDate&&(!p.effective_until||p.effective_until>=importDate)&&normalizeAllowance(p.data_allowance)===normalizeAllowance(parsed.data)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))??[]
 const latest=candidates[0]
 const ambiguous=!!latest&&candidates.filter(p=>p.effective_from===latest.effective_from).length>1
 const matchOK=!salesMode||(!!latest&&!ambiguous)
 const demo=sample||parsed.orderId==='SAMPLE-001'||/^https:\/\/example\.invalid(?:[/:]|$)/i.test(parsed.usageUrl)
 const save=async(e:FormEvent)=>{
  e.preventDefault(); if(!complete||demo||!matchOK||!canImport||submitLock.current)return
  submitLock.current=true;setSaving(true);onBusyChange?.(true);setError('');setSuccess('')
  try{
   const {error}=await supabase.rpc('import_vpn_sale',{p_provider_order_id:parsed.orderId,p_customer_name:parsed.customer,p_package_name:parsed.packageName,p_connection_type:parsed.connectionType,p_data_allowance:parsed.data,p_expiry_date:expiryDate,p_usage_url:parsed.usageUrl,p_raw_text:raw,p_payment_received:paid,p_payment_method:paymentMethod})
   if(error)throw error
   setSuccess('VPN order imported. Customer, order, subscription and financial records were saved.');setRaw('');setPaid(true);setSample(false)
   try{await onImported?.()}catch{setSuccess('VPN order saved. Refresh the page to update your list.')}
  }catch(err){setError(err&&typeof err==='object'&&'message' in err?String(err.message):'Unable to import order')}
  finally{submitLock.current=false;setSaving(false);onBusyChange?.(false)}
 }
 return <div className={'vpn-grid'+(salesMode?' sales-vpn-grid':'')}><div className="panel"><div className="panel-heading"><div><h2><ClipboardPaste size={16}/> Paste order details</h2><p className="muted">Order, Package, Data, Expires and Usage link are required.</p></div></div><textarea className="paste-area" aria-label="VPN provider order details" value={raw} onChange={e=>{setRaw(e.target.value);setSample(false);setError('');setSuccess('')}} placeholder={exampleVpnOrder} disabled={saving} maxLength={20000}/><div className="form-actions"><button type="button" className="secondary-btn" disabled={saving} onClick={()=>{setRaw(exampleVpnOrder);setSample(true);setError('');setSuccess('')}}>Load sample</button><button type="button" className="secondary-btn" disabled={saving} onClick={()=>{setRaw('');setSample(false);setError('');setSuccess('')}}>Clear</button></div>{demo&&<small className="muted">Sample only. Replace the sample with a real provider order before importing.</small>}</div>
 <div className="panel"><div className="panel-heading"><div><h2><FileCheck2 size={16}/> Extracted information</h2><p className="muted">Verify the data and matched price before import.</p></div><span className={'status-pill '+(complete&&matchOK&&!demo?'status-active':'status-muted')}>{complete&&matchOK&&!demo?'Ready':'Incomplete'}</span></div><div className="parsed-list">{[['Order ID',parsed.orderId],['Customer',parsed.customer],['Package',parsed.packageName],['Connection',parsed.connectionType||'Not detected'],['Data',parsed.data],['Expiry',expiryDate?displayDate(expiryDate):parsed.expiry?'Invalid date — use DD Mon YYYY or YYYY-MM-DD':''],['Usage URL',parsed.usageUrl]].map(([label,value])=><div key={label}><small>{label}</small><b>{value||'Not detected'}</b></div>)}</div>
 {salesMode&&<div className="sales-vpn-match"><p className="eyebrow">MATCHED CATALOG PRICE</p>{!parsed.data?<p className="muted">Paste an order to match its data allowance.</p>:ambiguous?<p className="error-text">More than one active price has the same data allowance and effective date. Resolve the duplicate catalog pricing first.</p>:latest?<><b>{latest.label} · {currency(Number(latest.amount))}</b><small className="muted">{latest.validity_days?latest.validity_days+' days · ':''}Matches the provider data allowance. Import date: {displayDate(importDate)}.</small></>:<p className="error-text">No currently effective plan matches this allowance.</p>}</div>}
 <form className="vpn-confirm" onSubmit={save}><label className="check-label"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)} disabled={saving}/> Payment has been received {paid?'(Paid)':'(Unpaid)'}</label>{paid&&<label>Payment method<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)} disabled={saving}><option value="CASH">Cash</option><option value="BANK TRANSFER">Bank transfer</option>{!salesMode&&<><option value="CARD">Card</option><option value="ONLINE">Online</option><option value="OTHER">Other</option></>}</select></label>}{salesMode&&latest&&!ambiguous&&<div className="sales-vpn-received"><span>Amount received</span><strong>{currency(paid?Number(latest.amount):0)}</strong></div>}{!canImport&&<p className="error-text">VPN Subscriptions create permission is required.</p>}{error&&<p className="error-text" role="alert">{error}</p>}{success&&<p className="success-text" role="status">{success}</p>}<button className="primary-btn full" disabled={!complete||saving||!canImport||!matchOK||demo}><UploadCloud size={16}/>{saving?'Importing…':'Confirm and import VPN sale'}</button></form>
 <div className="bottom-note"><ShieldCheck size={16}/><span>One checked import creates the customer, sale, subscription and financial entries together. The usage link is saved to the subscription. Duplicate provider order IDs are rejected. No payment is recorded unless confirmed.</span></div></div></div>
}
