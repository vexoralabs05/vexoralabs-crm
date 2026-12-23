import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ClipboardPaste, FileCheck2, ShieldCheck, UploadCloud } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
type Subscription = Tables<'subscriptions'>

type Parsed={orderId:string;customer:string;packageName:string;connectionType:string;data:string;expiry:string;usageUrl:string}
function parse(raw:string):Parsed{
 const order=raw.match(/^Order:\s*([^—\r\n]+)\s*[—-]\s*(.+)$/im)
 const pkg=raw.match(/^Package:\s*(.+)$/im)
 const data=raw.match(/^Data:\s*(.+)$/im)
 const expires=raw.match(/^Expires:\s*(.+)$/im)
 const usage=raw.match(/^Usage link:\s*(https?:\/\/\S+)/im)
 const packageLine=pkg?.[1]?.trim()??''
 const connection=packageLine.match(/\(([^)]+)\)\s*$/)
 return {orderId:order?.[1]?.trim()??'',customer:order?.[2]?.trim()??'',packageName:packageLine.replace(/\s*\([^)]+\)\s*$/,'').trim(),connectionType:connection?.[1]?.trim()??'',data:data?.[1]?.trim()??'',expiry:expires?.[1]?.trim()??'',usageUrl:usage?.[1]?.trim()??''}
}
const example='Order: U4BUPV — Dilmith\nPackage: DIALOG ZOOM 298/724 (ROUTER)\nData: 100 GB\nExpires: 13 Jan 2027\nUsage link: https://sg8.n-x-p.store:2087/sub/example'
export default function VpnImportView(){
 const [raw,setRaw]=useState('')
 const [paid,setPaid]=useState(true)]
 const [paymentMethod,setPaymentMethod]=useState('OTHER')
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [subscriptions,setSubscriptions]=useState<(Subscription & {customer_name:string})[]>([])
 const loadSubscriptions=async()=>{const [{data},{data:customers}]=await Promise.all([supabase.from('subscriptions').select('*').order('created_at',{ascending:false}).limit(100),supabase.from('customers').select('id,name')]);const names=new Map((customers??[]).map(x=>[x.id,x.name]));setSubscriptions((data??[]).map(x=>({...x,customer_name:names.get(x.customer_id)??'Unknown'})))}
 useEffect(()=>{void loadSubscriptions()},[])
 const parsed=useMemo(()=>parse(raw),[raw])
 const expiryDate=useMemo(()=>{const d=new Date(parsed.expiry);return Number.isNaN(d.getTime())?'':d.toISOString().slice(0,10)},[parsed.expiry])
 const required=[parsed.orderId,parsed.customer,parsed.packageName,parsed.data,expiryDate,parsed.usageUrl]
 const complete=required.every(Boolean)&&/^https:\/\//i.test(parsed.usageUrl)
 const save=async(e:FormEvent)=>{e.preventDefault();if(!complete)return;setSaving(true);setError('');setSuccess('')
  const {error}=await supabase.rpc('import_vpn_sale',{p_provider_order_id:parsed.orderId,p_customer_name:parsed.customer,p_package_name:parsed.packageName,p_connection_type:parsed.connectionType,p_data_allowance:parsed.data,p_expiry_date:expiryDate,p_usage_url:parsed.usageUrl,p_raw_text:raw,p_payment_received:paid,p_payment_method:paymentMethod})
  if(error){setError(error.message);setSaving(false);return}
  setSuccess('VPN order imported. Customer, order, subscription and financial records were saved.');setRaw('');setPaid(true);setSaving(false);void loadSubscriptions()
 }
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">VPN OPERATIONS</p><h1>VPN subscription import</h1><p className="muted">Paste the provider order text and review extracted fields before importing.</p></div><span className="pill">AUTO IMPORT</span></div>
 <div className="vpn-grid"><div className="panel"><div className="panel-heading"><div><h2><ClipboardPaste size={16}/> Paste order details</h2><p className="muted">Order, Package, Data, Expires and Usage link are required.</p></div></div><textarea className="paste-area" value={raw} onChange={e=>{setRaw(e.target.value);setError('');setSuccess('')}} placeholder={example}/><div className="form-actions"><button type="button" className="secondary-btn" onClick={()=>setRaw(example)}>Load sample</button><button type="button" className="secondary-btn" onClick={()=>setRaw('')}>Clear</button></div></div>
 <div className="panel"><div className="panel-heading"><div><h2><FileCheck2 size={16}/> Extracted information</h2><p className="muted">Verify the fields and package price match before import.</p></div><span className={`status-pill ${complete?'status-active':'status-muted'}`}>{complete?'Ready':'Incomplete'}</span></div><div className="parsed-list">{[['Order ID',parsed.orderId],['Customer',parsed.customer],['Package',parsed.packageName],['Connection',parsed.connectionType||'Not detected'],['Data',parsed.data],['Expiry',parsed.expiry],['Usage URL',parsed.usageUrl]].map(([label,value])=><div key={label}><small>{label}</small><b>{value||'Not detected'}</b></div>)}</div>
 <form className="vpn-confirm" onSubmit={save}><label className="check-label"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> Payment has been received</label>{paid&&<label>Payment method<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="CASH">Cash</option><option value="BANK TRANSFER">Bank transfer</option><option value="CARD">Card</option><option value="ONLINE">Online</option><option value="OTHER">Other</option></select></label>}{error&&<p className="error-text">{error}</p>}{success&&<p className="success-text">{success}</p>}<button className="primary-btn full" disabled={!complete||saving}><UploadCloud size={16}/>{saving?'Importing…':'Confirm and import VPN sale'}</button></form>
 <div className="bottom-note"><ShieldCheck size={16}/><span>Import checks duplicate order IDs, matches data allowance to the active VPN price list, and creates the customer, sale, subscription and ledger entries in one database transaction. No payment is recorded unless you tick the payment confirmation.</span></div></div></div>
 <div id="vpn-customers" className="page-heading"><div><h2>VPN customers</h2><p className="muted">Imported subscriptions</p></div></div><div className="table-card vpn-subscriptions"><table><thead><tr><th>ORDER ID</th><th>CUSTOMER</th><th>PACKAGE</th><th>DATA</th><th>EXPIRES</th><th>STATUS</th></tr></thead><tbody>{subscriptions.map(s=><tr key={s.id}><td><b>{s.provider_order_id}</b></td><td>{s.customer_name}</td><td>{s.plan_name}</td><td>{s.data_allowance}</td><td>{new Date(s.expiry_date+'T00:00:00').toLocaleDateString()}</td><td><span className={`status-pill ${s.status==='ACTIVE'?'status-active':'status-muted'}`}>{s.status}</span></td></tr>)}</tbody></table>{subscriptions.length===0&&<div className="empty-state">No VPN subscriptions imported yet.</div>}</div>
 </section>
}
