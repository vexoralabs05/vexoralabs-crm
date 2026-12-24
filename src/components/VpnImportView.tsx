import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Bell, ClipboardPaste, FileCheck2, RefreshCw, ShieldCheck, UploadCloud } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { businessDay, monthBounds, renewalBucket, renewalCounts, isRetentionCandidate, renewalText, displayDate, displayMonth, providerExpiryDate, RENEWAL_BUCKETS } from './renewalDates'
import type { RenewalBucket } from './renewalDates'
import './renewal-alerts.css'
type Subscription = Pick<Tables<'subscriptions'>, 'id' | 'customer_id' | 'provider_order_id' | 'plan_name' | 'data_allowance' | 'expiry_date' | 'status' | 'order_item_id'>
type Period = 'current' | 'previous' | 'all' | 'alerts'
const PAGE_SIZE = 25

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
export default function VpnImportView({businessDate}: {businessDate?: string} = {}){
 const today=businessDay(businessDate)
 const [raw,setRaw]=useState('')
 const [paid,setPaid]=useState(true)
 const [paymentMethod,setPaymentMethod]=useState('OTHER')
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [subscriptions,setSubscriptions]=useState<(Subscription & {customer_name:string})[]>([])
 const [listLoading,setListLoading]=useState(true)
 const [listError,setListError]=useState('')
 const [namesWarning,setNamesWarning]=useState('')
 const [period,setPeriod]=useState<Period>('current')
 const [bucket,setBucket]=useState<RenewalBucket|null>(null)
 const [query,setQuery]=useState('')
 const [page,setPage]=useState(1)
 const loadToken=useRef(0)
 const loadSubscriptions=useCallback(async()=>{
  const token=++loadToken.current
  setListLoading(true);setListError('');setNamesWarning('')
  try {
   const rows: Subscription[]=[]
   for(let from=0;;from+=500){
    const {data,error}=await supabase.from('subscriptions').select('id,customer_id,provider_order_id,plan_name,data_allowance,expiry_date,status,order_item_id').order('expiry_date',{ascending:true}).order('id').range(from,from+499)
    if(error)throw error
    rows.push(...(data??[]))
    if(!data||data.length<500)break
   }
   const ids=[...new Set(rows.map(row=>row.customer_id))]
   const names=new Map<string,string>()
   let namesUnavailable=false
   // Retrieve only names referenced by the rows (never raw import or private URL).
   for(let from=0;from<ids.length;from+=100){
    const {data,error}=await supabase.from('customers').select('id,name').in('id',ids.slice(from,from+100))
    if(error){namesUnavailable=true;break}
    for(const customer of data??[])names.set(customer.id,customer.name)
   }
   if(token!==loadToken.current)return
   setSubscriptions(rows.map(row=>({...row,customer_name:names.get(row.customer_id)??'Not available'})))
   if(namesUnavailable)setNamesWarning('Customer names are unavailable under your current permissions.')
  } catch(err){
   if(token!==loadToken.current)return
   setSubscriptions([]);setListError(err&&typeof err==='object'&&'message' in err?String(err.message):'Unable to load subscriptions')
  } finally{if(token===loadToken.current)setListLoading(false)}
 },[])
 useEffect(()=>{void loadSubscriptions();return()=>{loadToken.current++}},[loadSubscriptions])
 const bounds=monthBounds(today)
 const counts=useMemo(()=>renewalCounts(subscriptions,today),[subscriptions,today])
 const retention=useMemo(()=>subscriptions.filter(s=>isRetentionCandidate(s,today)),[subscriptions,today])
 const filtered=useMemo(()=>subscriptions.filter(s=>{
  const due=renewalBucket(s,today)
  if(period==='current'&&!(s.expiry_date>=bounds.currentStart&&s.expiry_date<bounds.nextStart))return false
  if(period==='previous'&&!(s.expiry_date>=bounds.previousStart&&s.expiry_date<bounds.currentStart))return false
  if(period==='alerts'&&(!due||(bucket&&bucket!==due)))return false
  const search=query.trim().toLowerCase()
  return !search||[s.provider_order_id,s.customer_name,s.plan_name,s.status].join(' ').toLowerCase().includes(search)
 }),[subscriptions,today,period,bucket,query,bounds.currentStart,bounds.nextStart,bounds.previousStart])
 const totalPages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)), currentPage=Math.min(page,totalPages)
 const visible=filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE)
 const selectPeriod=(next:Period,nextBucket:RenewalBucket|null=null)=>{setPeriod(next);setBucket(nextBucket);setPage(1)}
 const periodChoices: {id:Period;label:string}[]=[{id:'current',label:displayMonth(bounds.currentStart)+' (this month)'},{id:'previous',label:displayMonth(bounds.previousStart)+' (last month)'},{id:'alerts',label:'All renewal alerts'},{id:'all',label:'All retained'}]
 const parsed=useMemo(()=>parse(raw),[raw])
 const expiryDate=useMemo(()=>providerExpiryDate(parsed.expiry),[parsed.expiry])
 const required=[parsed.orderId,parsed.customer,parsed.packageName,parsed.data,expiryDate,parsed.usageUrl]
 const complete=required.every(Boolean)&&/^https:\/\//i.test(parsed.usageUrl)
 const save=async(e:FormEvent)=>{
  e.preventDefault();if(!complete)return;setSaving(true);setError('');setSuccess('')
  try{
   const {error}=await supabase.rpc('import_vpn_sale',{p_provider_order_id:parsed.orderId,p_customer_name:parsed.customer,p_package_name:parsed.packageName,p_connection_type:parsed.connectionType,p_data_allowance:parsed.data,p_expiry_date:expiryDate,p_usage_url:parsed.usageUrl,p_raw_text:raw,p_payment_received:paid,p_payment_method:paymentMethod})
   if(error)throw error
   setSuccess('VPN order imported. Customer, order, subscription and financial records were saved.');setRaw('');setPaid(true);void loadSubscriptions()
  }catch(err){setError(err&&typeof err==='object'&&'message' in err?String(err.message):'Unable to import order')}
  finally{setSaving(false)}
 }
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">VPN OPERATIONS</p><h1>VPN subscription import</h1><p className="muted">Paste the provider order text and review extracted fields before importing.</p></div><span className="pill">AUTO IMPORT</span></div>
 <div className="vpn-grid"><div className="panel"><div className="panel-heading"><div><h2><ClipboardPaste size={16}/> Paste order details</h2><p className="muted">Order, Package, Data, Expires and Usage link are required.</p></div></div><textarea className="paste-area" value={raw} onChange={e=>{setRaw(e.target.value);setError('');setSuccess('')}} placeholder={example}/><div className="form-actions"><button type="button" className="secondary-btn" onClick={()=>setRaw(example)}>Load sample</button><button type="button" className="secondary-btn" onClick={()=>setRaw('')}>Clear</button></div></div>
 <div className="panel"><div className="panel-heading"><div><h2><FileCheck2 size={16}/> Extracted information</h2><p className="muted">Verify the fields and package price match before import.</p></div><span className={`status-pill ${complete?'status-active':'status-muted'}`}>{complete?'Ready':'Incomplete'}</span></div><div className="parsed-list">{[['Order ID',parsed.orderId],['Customer',parsed.customer],['Package',parsed.packageName],['Connection',parsed.connectionType||'Not detected'],['Data',parsed.data],['Expiry',expiryDate?displayDate(expiryDate):parsed.expiry?'Invalid date — use DD Mon YYYY or YYYY-MM-DD':''],['Usage URL',parsed.usageUrl]].map(([label,value])=><div key={label}><small>{label}</small><b>{value||'Not detected'}</b></div>)}</div>
 <form className="vpn-confirm" onSubmit={save}><label className="check-label"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> Payment has been received</label>{paid&&<label>Payment method<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="CASH">Cash</option><option value="BANK TRANSFER">Bank transfer</option><option value="CARD">Card</option><option value="ONLINE">Online</option><option value="OTHER">Other</option></select></label>}{error&&<p className="error-text">{error}</p>}{success&&<p className="success-text">{success}</p>}<button className="primary-btn full" disabled={!complete||saving}><UploadCloud size={16}/>{saving?'Importing…':'Confirm and import VPN sale'}</button></form>
 <div className="bottom-note"><ShieldCheck size={16}/><span>Import checks duplicate order IDs, matches data allowance to the active VPN price list, and creates the customer, sale, subscription and ledger entries in one database transaction. No payment is recorded unless you tick the payment confirmation.</span></div></div></div>
 <div id="vpn-customers" className="renewal-history">
  <div className="page-heading renewal-history-heading"><div><p className="eyebrow">RENEWALS &amp; HISTORY</p><h2>VPN customers</h2><p className="muted">Browse by expiry month or review upcoming and overdue renewals. Dates use Sri Lanka time.</p></div><button type="button" className="secondary-btn" disabled={listLoading} onClick={()=>{void loadSubscriptions()}}><RefreshCw size={15}/> Refresh subscriptions</button></div>
  <div className="renewal-summary panel" aria-label="Renewal alerts from all dates"><div className="renewal-summary-head"><h2><Bell size={16}/> Renewal alerts</h2><span className="pill">IN-APP ONLY</span></div><p className="muted">Select a category to see matching subscriptions, including those in other months.</p>
  {listError?<p className="error-text" role="alert">Could not load subscriptions: {listError}</p>:listLoading?<p className="muted" role="status">Loading subscription history…</p>:<div className="renewal-counts">{RENEWAL_BUCKETS.map(({id,label})=><button type="button" key={id} className={'renewal-count renewal-count-'+id} aria-pressed={period==='alerts'&&bucket===id} onClick={()=>selectPeriod('alerts',id)}><small>{label}</small><strong>{counts[id]}</strong></button>)}</div>}
  </div>
  <div className="renewal-tabs" role="group" aria-label="Subscription expiry month"><span className="muted">Expiry month:</span>{periodChoices.map(({id,label})=><button type="button" className="renewal-tab" key={id} aria-pressed={period===id&&!bucket} onClick={()=>selectPeriod(id)}>{label}</button>)}</div>
  <div className="renewal-history-heading"><label className="muted">Search subscriptions <input className="renewal-search" placeholder="Order, customer, plan, status" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label><p className="muted" aria-live="polite">{listLoading?'Loading…':listError?'Unavailable':`${filtered.length} subscription${filtered.length===1?'':'s'}`}{period==='alerts'&&bucket?' · '+RENEWAL_BUCKETS.find(x=>x.id===bucket)?.label:''}</p></div>
  {namesWarning&&<p className="muted" role="status">{namesWarning}</p>}
  <div className="table-card vpn-subscriptions"><table><thead><tr><th>ORDER ID</th><th>CUSTOMER</th><th>PACKAGE</th><th>DATA</th><th>EXPIRES</th><th>STATUS</th><th>RENEWAL</th></tr></thead><tbody>{!listLoading&&!listError&&visible.map(s=>{const due=renewalBucket(s,today);return <tr key={s.id}><td><b>{s.provider_order_id}</b></td><td>{s.customer_name}</td><td>{s.plan_name}</td><td>{s.data_allowance??'—'}</td><td>{displayDate(s.expiry_date)}</td><td><span className={`status-pill ${s.status==='ACTIVE'?'status-active':'status-muted'}`}>{s.status}</span></td><td><span className={'renewal-status'+(due?' renewal-status-'+due:'')}>{renewalText(s,today)}</span></td></tr>})}</tbody></table>
  {listLoading?<div className="empty-state" role="status">Loading subscriptions…</div>:listError?<div className="empty-state">Subscription data unavailable. Refresh to try again.</div>:filtered.length===0?<div className="empty-state">{subscriptions.length===0?'No VPN subscriptions imported yet.':'No subscriptions match this view.'}</div>:null}</div>
  {!listLoading&&!listError&&filtered.length>PAGE_SIZE&&<div className="renewal-pagination"><button type="button" className="secondary-btn" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><span className="muted">Page {currentPage} of {totalPages}</span><button type="button" className="secondary-btn" disabled={currentPage>=totalPages} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
  {!listLoading&&!listError&&<section className="renewal-retention" aria-label="Historical subscriptions retention preview"><div className="renewal-preview-head"><h3>Retention preview · no deletion</h3><span className="pill">{retention.length} candidates</span></div><p>Potential archive candidates are only records marked EXPIRED or INACTIVE with an expiry date before {displayDate(bounds.previousStart)}. Active subscriptions are never candidates, even when overdue. {retention.filter(s=>s.order_item_id!==null).length} candidate(s) have a linked sale item.</p><p>Sales, accounting, customer and VPN import history must be preserved. This is a read-only preview, not authorization to delete records; no automatic deletion is enabled.</p>{retention.length>0&&<details><summary>Review up to 10 potential candidates</summary><ul className="renewal-retention-list">{retention.slice(0,10).map(s=><li key={s.id}>{s.provider_order_id} · {displayDate(s.expiry_date)} · {s.status}{s.order_item_id?' · linked sale item':''}</li>)}</ul>{retention.length>10&&<p>More records remain visible under All retained.</p>}</details>}</section>}
 </div>
 </section>
}
