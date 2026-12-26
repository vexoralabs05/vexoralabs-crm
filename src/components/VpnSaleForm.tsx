import {useEffect,useMemo,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {ClipboardPaste,FileCheck2,ShieldCheck,UploadCloud} from 'lucide-react'
import {supabase} from '../lib/supabase'
import type {Tables} from '../types/database'
import {colomboDate,displayDate} from './renewalDates'
import {parseVpnOrder,exampleVpnOrder,normalizeAllowance,vpnExpiryDate,isVpnOrderComplete,LK_IP_SURCHARGE} from './vpnSaleParser'

type VpnPrice=Pick<Tables<'product_prices'>,'id'|'label'|'amount'|'validity_days'|'data_allowance'|'is_active'|'effective_from'|'effective_until'>
type Props={canImport?:boolean;salesMode?:boolean;prices?:VpnPrice[];onImported?:(orderNumber:string)=>void|Promise<void>;onBusyChange?:(busy:boolean)=>void}
const currency=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',minimumFractionDigits:0,maximumFractionDigits:2}).format(n)
export default function VpnSaleForm({canImport=true,salesMode=false,prices,onImported,onBusyChange}:Props){
 const [raw,setRaw]=useState('')
 const [paid,setPaid]=useState(true)
 const [customerOverride,setCustomerOverride]=useState<string|null>(null)
 const [manualIp,setManualIp]=useState(false)
 const [localPrices,setLocalPrices]=useState<VpnPrice[]>([])
 const [priceLoading,setPriceLoading]=useState(false)
 const [priceError,setPriceError]=useState('')
 const [paymentMethod,setPaymentMethod]=useState('BANK TRANSFER')
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [sample,setSample]=useState(false)
 const submitLock=useRef(false)
 const parsed=useMemo(()=>parseVpnOrder(raw),[raw])
 const customer=customerOverride??parsed.customer
 const lkIp=parsed.lkIp||manualIp
 useEffect(()=>{if(prices!==undefined||!canImport)return;let active=true;setPriceLoading(true);setPriceError('');void(async()=>{try{const p=await supabase.from('products').select('id').eq('sku','VPN-SG').eq('is_active',true).maybeSingle();if(p.error||!p.data)throw new Error(p.error?.message??'No active VPN catalog product');const result=await supabase.from('product_prices').select('id,label,amount,validity_days,data_allowance,is_active,effective_from,effective_until').eq('product_id',p.data.id).eq('is_active',true).order('effective_from',{ascending:false});if(result.error)throw result.error;if(active)setLocalPrices(result.data??[])}catch(err){if(active)setPriceError(err&&typeof err==='object'&&'message' in err?String(err.message):'Unable to load VPN catalog prices')}finally{if(active)setPriceLoading(false)}})();return()=>{active=false}},[prices,canImport])
 const expiryDate=useMemo(()=>vpnExpiryDate(parsed),[parsed])
 const complete=isVpnOrderComplete({...parsed,customer:customer.trim()},raw,expiryDate)
 const importDate=colomboDate()
 const candidates=(prices??localPrices).filter(p=>p.is_active&&p.effective_from<=importDate&&(!p.effective_until||p.effective_until>=importDate)&&normalizeAllowance(p.data_allowance)===normalizeAllowance(parsed.data)).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))??[]
 const latest=candidates[0]
 const ambiguous=!!latest&&candidates.filter(p=>p.effective_from===latest.effective_from).length>1
 const matchOK=!!latest&&!ambiguous&&!priceLoading&&!priceError
 const fee=lkIp?LK_IP_SURCHARGE:0
 const total=latest?Number(latest.amount)+fee:0
 const demo=sample||parsed.orderId==='SAMPLE-001'||/^https:\/\/example\.invalid(?:[/:]|$)/i.test(parsed.usageUrl)
 const save=async(e:FormEvent)=>{
  e.preventDefault(); if(!complete||demo||!matchOK||!canImport||submitLock.current)return
  submitLock.current=true;setSaving(true);onBusyChange?.(true);setError('');setSuccess('')
  try{
   const {error}=await supabase.rpc('import_vpn_sale_with_ip',{p_provider_order_id:parsed.orderId,p_customer_name:customer.trim(),p_package_name:parsed.packageName,p_connection_type:parsed.connectionType,p_data_allowance:parsed.data,p_expiry_date:expiryDate,p_usage_url:parsed.usageUrl,p_raw_text:raw,p_payment_received:paid,p_payment_method:paymentMethod,p_lk_ip:lkIp})
   if(error)throw error
   setSuccess('VPN order imported. Customer, order, subscription and financial records were saved.');setRaw('');setPaid(true);setSample(false);setCustomerOverride(null);setManualIp(false)
   try{await onImported?.(parsed.orderId.trim())}catch{setSuccess('VPN order saved. Refresh the page to update your list.')}
  }catch(err){setError(err&&typeof err==='object'&&'message' in err?String(err.message):'Unable to import order')}
  finally{submitLock.current=false;setSaving(false);onBusyChange?.(false)}
 }
 return <div className={'vpn-grid'+(salesMode?' sales-vpn-grid':'')}><div className="panel"><div className="panel-heading"><div><h2><ClipboardPaste size={16}/> Paste order details</h2><p className="muted">Order, Package, Data, Expires and Usage link are required.</p></div></div><textarea className="paste-area" aria-label="VPN provider order details" value={raw} onChange={e=>{if(parseVpnOrder(e.target.value).orderId!==parsed.orderId){setCustomerOverride(null);setManualIp(false)}setRaw(e.target.value);setSample(false);setError('');setSuccess('')}} placeholder={exampleVpnOrder} disabled={saving} maxLength={20000}/><div className="form-actions"><button type="button" className="secondary-btn" disabled={saving} onClick={()=>{setRaw(exampleVpnOrder);setCustomerOverride(null);setManualIp(false);setSample(true);setError('');setSuccess('')}}>Load sample</button><button type="button" className="secondary-btn" disabled={saving} onClick={()=>{setRaw('');setCustomerOverride(null);setManualIp(false);setSample(false);setError('');setSuccess('')}}>Clear</button></div>{demo&&<small className="muted">Sample only. Replace the sample with a real provider order before importing.</small>}</div>
 <div className="panel"><div className="panel-heading"><div><h2><FileCheck2 size={16}/> Extracted information</h2><p className="muted">Verify the data and matched price before import.</p></div><span className={'status-pill '+(complete&&matchOK&&!demo?'status-active':'status-muted')}>{complete&&matchOK&&!demo?'Ready':'Incomplete'}</span></div><div className="parsed-list">{[['Order ID',parsed.orderId],['Customer',customer],['Package',parsed.packageName],['Connection',parsed.connectionType||'Not detected'],['Data',parsed.data],['Expiry',expiryDate?displayDate(expiryDate):parsed.expiry?'Invalid date — use DD Mon YYYY or YYYY-MM-DD':''],['Usage URL',parsed.usageUrl]].map(([label,value])=><div key={label}><small>{label}</small><b>{value||'Not detected'}</b></div>)}</div>
 <label className="vpn-customer-name">Customer name<input aria-label="Customer name" value={customer} onChange={e=>setCustomerOverride(e.target.value)} placeholder="Enter customer name" disabled={saving} required/></label><div className="sales-vpn-match"><p className="eyebrow">MATCHED CATALOG PRICE</p>{priceLoading?<p className="muted">Loading catalog prices…</p>:priceError?<p className="error-text">{priceError}</p>:!parsed.data?<p className="muted">Paste an order to match its data allowance.</p>:ambiguous?<p className="error-text">More than one active price has the same data allowance and effective date. Resolve the duplicate catalog pricing first.</p>:latest?<><b>{latest.label} · {currency(Number(latest.amount))}</b><small className="muted">{latest.validity_days?latest.validity_days+' days · ':''}Matches the provider data allowance. Import date: {displayDate(importDate)}.</small></>:<p className="error-text">No active catalog price matches {parsed.data}. Configure the correct GB-based price in Products before importing.</p>}</div>
 <form className="vpn-confirm" onSubmit={save}><label className="check-label"><input type="checkbox" checked={lkIp} onChange={e=>setManualIp(e.target.checked)} disabled={saving||parsed.lkIp}/> Sri Lankan IP add-on <b>+ LKR 150</b></label>{parsed.lkIp&&<p className="muted">Auto-detected from the package name. The additional charge is required.</p>}<label className="check-label"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)} disabled={saving}/> Payment has been received {paid?'(Paid)':'(Unpaid)'}</label>{paid&&<label>Payment method<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)} disabled={saving}><option value="CASH">Cash</option><option value="BANK TRANSFER">Bank transfer</option>{!salesMode&&<><option value="CARD">Card</option><option value="ONLINE">Online</option><option value="OTHER">Other</option></>}</select></label>}{latest&&!ambiguous&&<div className="vpn-import-charge-summary"><div><span>Base price</span><b>{currency(Number(latest.amount))}</b></div><div><span>Sri Lankan IP</span><b>{currency(fee)}</b></div><div><span>Sale total</span><strong>{currency(total)}</strong></div><div><span>Amount received</span><strong>{currency(paid?total:0)}</strong></div></div>}{!canImport&&<p className="error-text">VPN Subscriptions create permission is required.</p>}{error&&<p className="error-text" role="alert">{error}</p>}{success&&<p className="success-text" role="status">{success}</p>}<button className="primary-btn full" disabled={!complete||saving||!canImport||!matchOK||demo}><UploadCloud size={16}/>{saving?'Importing…':'Confirm and import VPN sale'}</button></form>
 <div className="bottom-note"><ShieldCheck size={16}/><span>One checked import creates the customer, sale, subscription and financial entries together. The usage link is saved to the subscription. Duplicate provider order IDs are rejected. Sri Lankan IP adds LKR 150 to the matched catalog price. No payment is recorded unless confirmed.</span></div></div></div>
}
