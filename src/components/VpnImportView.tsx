import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { monthBounds, renewalBucket, renewalCounts, isRetentionCandidate, renewalText, displayDate, displayMonth, RENEWAL_BUCKETS } from './renewalDates'
import type { RenewalBucket } from './renewalDates'
import './renewal-alerts.css'
import {BusinessPeriodPicker,useBusinessPeriod} from './BusinessPeriod'
import VpnSaleForm from './VpnSaleForm'
import {hasSriLankanIp} from './vpnSaleParser'
import {downloadXlsx} from '../lib/export-xlsx'
import {matchesRecord,exportScope} from '../lib/record-discovery'
type Subscription = Pick<Tables<'subscriptions'>, 'id' | 'customer_id' | 'provider_order_id' | 'plan_name' | 'data_allowance' | 'start_date' | 'expiry_date' | 'status' | 'order_item_id' | 'notes' | 'selling_price'>
type Period = 'selected' | 'all' | 'alerts'
const PAGE_SIZE = 25

export default function VpnImportView({canImport=true,canManageLinks=false,canSeeContact=false,initialSearch='',onCustomerRecord}: {businessDate?: string;canImport?:boolean;canManageLinks?:boolean;canSeeContact?:boolean;initialSearch?:string;onCustomerRecord?:(id:string)=>void} = {}){
 const report=useBusinessPeriod(),today=report.today
 const [subscriptions,setSubscriptions]=useState<(Subscription & {customer_name:string;customer_phone?:string|null;customer_email?:string|null;customer_code?:string|null})[]>([])
 const [listLoading,setListLoading]=useState(true)
 const [listError,setListError]=useState('')
 const [namesWarning,setNamesWarning]=useState('')
 const [period,setPeriod]=useState<Period>(initialSearch?'all':'selected')
 const [bucket,setBucket]=useState<RenewalBucket|null>(null)
 const [query,setQuery]=useState(initialSearch)
 const [page,setPage]=useState(1)
 const [linkStatus,setLinkStatus]=useState(''),[linkBusy,setLinkBusy]=useState<string|null>(null)
 const copyLink=async(id:string)=>{
  if(!canManageLinks||linkBusy)return;setLinkBusy(id);setLinkStatus('')
  try{const {data,error}=await (supabase as unknown as {rpc(name:string,args:{p_subscription_id:string}):PromiseLike<{data:string|null;error:unknown}>}).rpc('crm_subscription_usage_link',{p_subscription_id:id});if(error||!data)throw Error('Unavailable');await navigator.clipboard.writeText(data);setLinkStatus('Usage link copied. Only share it with the correct customer.')}
  catch{setLinkStatus('Usage link could not be copied. Check your permission and browser clipboard access.')}finally{setLinkBusy(null)}
 }
 const loadToken=useRef(0)
 const loadSubscriptions=useCallback(async()=>{
  const token=++loadToken.current
  setListLoading(true);setListError('');setNamesWarning('')
  try {
   const rows: Subscription[]=[]
   for(let from=0;;from+=500){
    const {data,error}=await supabase.from('subscriptions').select('id,customer_id,provider_order_id,plan_name,data_allowance,start_date,expiry_date,status,order_item_id,notes,selling_price').order('expiry_date',{ascending:true}).order('id').range(from,from+499)
    if(error)throw error
    rows.push(...(data??[]))
    if(!data||data.length<500)break
   }
   const ids=[...new Set(rows.map(row=>row.customer_id))]
   const names=new Map<string,{name:string;phone?:string|null;email?:string|null;customer_code?:string|null}>()
   let namesUnavailable=false
   // Retrieve only names referenced by the rows (never raw import or private URL).
   for(let from=0;from<ids.length;from+=100){
    const batch=ids.slice(from,from+100);const {data,error}=canSeeContact?await supabase.from('customers').select('id,name,phone,email,customer_code').in('id',batch):await supabase.from('customers').select('id,name').in('id',batch)
    if(error){namesUnavailable=true;break}
    for(const customer of data??[])names.set(customer.id,customer as {name:string;phone?:string|null;email?:string|null;customer_code?:string|null})
   }
   if(token!==loadToken.current)return
   setSubscriptions(rows.map(row=>{const c=names.get(row.customer_id);return {...row,customer_name:c?.name??'Not available',customer_phone:canSeeContact?c?.phone:null,customer_email:canSeeContact?c?.email:null,customer_code:canSeeContact?c?.customer_code:null}}))
   if(namesUnavailable)setNamesWarning('Customer names are unavailable under your current permissions.')
  } catch(err){
   if(token!==loadToken.current)return
   setSubscriptions([]);setListError(err&&typeof err==='object'&&'message' in err?String(err.message):'Unable to load subscriptions')
  } finally{if(token===loadToken.current)setListLoading(false)}
 },[canSeeContact])
 useEffect(()=>{void loadSubscriptions();return()=>{loadToken.current++}},[loadSubscriptions])
 const bounds=monthBounds(today)
 const counts=useMemo(()=>renewalCounts(subscriptions,today),[subscriptions,today])
 const retention=useMemo(()=>subscriptions.filter(s=>isRetentionCandidate(s,today)),[subscriptions,today])
 const filtered=useMemo(()=>subscriptions.filter(s=>{
  const due=renewalBucket(s,today)
  if(period==='selected'&&!(s.expiry_date>=report.start&&s.expiry_date<report.nextMonth))return false
  if(period==='alerts'&&(!due||(bucket&&bucket!==due)))return false
  return matchesRecord(query,[s.provider_order_id,s.id,s.customer_id,s.customer_name,canSeeContact?s.customer_phone:null,canSeeContact?s.customer_email:null,canSeeContact?s.customer_code:null,s.plan_name,s.data_allowance,s.status])
 }),[subscriptions,today,period,bucket,query,report.start,report.nextMonth,canSeeContact])
 const totalPages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)), currentPage=Math.min(page,totalPages)
 const visible=filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE)
 const exportCustomers=()=>downloadXlsx('Vexora-VPN-customers-'+period+'-'+(period==='selected'?report.month:today)+'.xlsx','VPN Customers',['Customer name','Provider order ID','Package','Data allowance','Purchase/start date','Expiry date','Status','Sri Lankan IP','Sale total (LKR)'],filtered.map(s=>[s.customer_name,s.provider_order_id,s.plan_name,s.data_allowance,s.start_date,s.expiry_date,s.status,hasSriLankanIp(s.plan_name,s.notes)?'Included':'',Number(s.selling_price)]))
 const selectPeriod=(next:Period,nextBucket:RenewalBucket|null=null)=>{setPeriod(next);setBucket(nextBucket);setPage(1)}
 const periodChoices: {id:Period;label:string}[]=[{id:'selected',label:'Selected expiry month · '+displayMonth(report.start)},{id:'alerts',label:'All renewal alerts'},{id:'all',label:'All retained'}]
 return <section className="content-section vpn-workspace"><div className="page-heading"><div><p className="eyebrow">VPN OPERATIONS</p><h1>VPN subscriptions</h1><p className="muted">Manage expiry dates, renewals and customer history, or import a new provider order.</p></div><span className="pill">RENEWALS &amp; HISTORY</span></div>
 {canImport&&<details className="panel vpn-import-disclosure"><summary><span><b>Import a new VPN sale</b><small>Paste the provider order, verify its matched price, and import.</small></span><span className="pill">Open / close</span></summary><VpnSaleForm canImport={canImport} onImported={loadSubscriptions}/></details>}
 <div id="vpn-customers" className="renewal-history">
  <div className="page-heading renewal-history-heading"><div><p className="eyebrow">RENEWALS &amp; HISTORY</p><h2>VPN customers</h2><p className="muted">Browse by expiry month or review upcoming and overdue renewals. Excel exports respect the selected filters and omit private usage links. Dates use Sri Lanka time. Export includes all matching records, not just this page.</p></div><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="secondary-btn" disabled={listLoading||!!listError||!!namesWarning||filtered.length===0} onClick={exportCustomers}>Export Excel ({filtered.length})</button><button type="button" className="secondary-btn" disabled={listLoading} onClick={()=>{void loadSubscriptions()}}><RefreshCw size={15}/> Refresh subscriptions</button></div></div>
  <div className="renewal-summary panel" aria-label="Renewal alerts from all dates"><div className="renewal-summary-head"><h2><Bell size={16}/> Renewal alerts</h2><span className="pill">IN-APP ONLY</span></div><p className="muted">Select a category to see matching subscriptions, including those in other months.</p>
  {listError?<p className="error-text" role="alert">Could not load subscriptions: {listError}</p>:listLoading?<p className="muted" role="status">Loading subscription history…</p>:<div className="renewal-counts">{RENEWAL_BUCKETS.map(({id,label})=><button type="button" key={id} className={'renewal-count renewal-count-'+id} aria-pressed={period==='alerts'&&bucket===id} onClick={()=>selectPeriod('alerts',id)}><small>{label}</small><strong>{counts[id]}</strong></button>)}</div>}
  </div>
  <div className="panel month-toolbar"><BusinessPeriodPicker label="Subscription expiry month" onSelect={m=>{report.selectMonth(m);selectPeriod('selected')}}/><small className="muted">Expiry date is not sale date. Full expiry month includes upcoming renewals; alert counts always use today's actual date, across all months.</small></div><div className="renewal-tabs" role="group" aria-label="Subscription expiry history"><span className="muted">Expiry month:</span>{periodChoices.map(({id,label})=><button type="button" className="renewal-tab" key={id} aria-pressed={period===id&&!bucket} onClick={()=>selectPeriod(id)}>{label}</button>)}</div>
  <div className="renewal-history-heading"><label className="muted">Search subscriptions <input className="renewal-search" placeholder={canSeeContact?'Order ID, customer, phone, email or plan':'Order ID, customer, plan or status'} value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label><p className="muted" aria-live="polite">{listLoading?'Loading…':listError?'Unavailable':`${filtered.length} subscription${filtered.length===1?'':'s'}`}{period==='alerts'&&bucket?' · '+RENEWAL_BUCKETS.find(x=>x.id===bucket)?.label:''}</p></div>
  {linkStatus&&<p className="muted" role="status">{linkStatus}</p>}{namesWarning&&<p className="muted" role="status">{namesWarning}</p>}
  <p className="muted">{listLoading||listError?'':exportScope(period==='selected'?report.month:period==='alerts'?'All renewal alerts':'All retained subscriptions',filtered.length,'Expiry/start dates (Colombo)')}</p><div className="table-card vpn-subscriptions mobile-record-table" role="region" tabIndex={0} aria-label="VPN subscription records"><table><thead><tr><th>ORDER ID</th><th>CUSTOMER</th><th>PACKAGE</th><th>DATA</th><th>EXPIRES</th><th>STATUS</th><th>RENEWAL</th>{canManageLinks&&<th>USAGE LINK</th>}</tr></thead><tbody>{!listLoading&&!listError&&visible.map(s=>{const due=renewalBucket(s,today);return <tr key={s.id}><td data-label="Order ID"><b>{s.provider_order_id}</b></td><td data-label="Customer">{onCustomerRecord&&s.customer_name!=='Not available'?<button type="button" className="secondary-btn compact record-link" onClick={()=>onCustomerRecord(s.customer_id)}>{s.customer_name}</button>:s.customer_name}</td><td data-label="Package">{s.plan_name}{hasSriLankanIp(s.plan_name,s.notes)&&<small className="muted" style={{display:'block'}}>Sri Lankan IP included</small>}</td><td data-label="Data">{s.data_allowance??'—'}</td><td data-label="Expires">{displayDate(s.expiry_date)}</td><td data-label="Status"><span className={`status-pill ${s.status==='ACTIVE'?'status-active':'status-muted'}`}>{s.status}</span></td><td data-label="Renewal"><span className={'renewal-status'+(due?' renewal-status-'+due:'')}>{renewalText(s,today)}</span></td>{canManageLinks&&<td data-label="Usage link"><button type="button" className="secondary-btn compact" disabled={Boolean(linkBusy)} onClick={()=>void copyLink(s.id)}>{linkBusy===s.id?'Copying…':'Copy link'}</button></td>}</tr>})}</tbody></table>
  {listLoading?<div className="empty-state" role="status">Loading subscriptions…</div>:listError?<div className="empty-state">Subscription data unavailable. Refresh to try again.</div>:filtered.length===0?<div className="empty-state">{subscriptions.length===0?'No VPN subscriptions imported yet.':'No subscriptions match this view.'}</div>:null}</div>
  {!listLoading&&!listError&&filtered.length>PAGE_SIZE&&<div className="renewal-pagination" aria-label="Subscription pages"><button type="button" className="secondary-btn" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><span className="muted">Page {currentPage} of {totalPages}</span><button type="button" className="secondary-btn" disabled={currentPage>=totalPages} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
  {!listLoading&&!listError&&<section className="renewal-retention" aria-label="Historical subscriptions retention preview"><div className="renewal-preview-head"><h3>Retention preview · no deletion</h3><span className="pill">{retention.length} candidates</span></div><p>Potential archive candidates are only records marked EXPIRED or INACTIVE with an expiry date before {displayDate(bounds.previousStart)}. Active subscriptions are never candidates, even when overdue. {retention.filter(s=>s.order_item_id!==null).length} candidate(s) have a linked sale item.</p><p>Sales, accounting, customer and VPN import history must be preserved. This is a read-only preview, not authorization to delete records; no automatic deletion is enabled.</p>{retention.length>0&&<details><summary>Review up to 10 potential candidates</summary><ul className="renewal-retention-list">{retention.slice(0,10).map(s=><li key={s.id}>{s.provider_order_id} · {displayDate(s.expiry_date)} · {s.status}{s.order_item_id?' · linked sale item':''}</li>)}</ul>{retention.length>10&&<p>More records remain visible under All retained.</p>}</details>}</section>}
 </div>
 </section>
}
