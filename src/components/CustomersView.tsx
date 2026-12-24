import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Download, Plus, Search, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { downloadXlsx } from '../lib/export-xlsx'
import {matchesRecord,exportScope} from '../lib/record-discovery'
import { requireAuditCEO, customerAttributions } from '../lib/audit-attribution'

type Customer = Pick<Tables<'customers'>,'id'|'name'|'phone'|'email'|'customer_code'|'created_at'>
const code = () => 'CUS-' + crypto.randomUUID().slice(0,8).toUpperCase()

export default function CustomersView({showAttribution=false,canCreate=false,onCustomerRecord}:{showAttribution?:boolean;canCreate?:boolean;onCustomerRecord?:(id:string)=>void}) {
  const [attribution,setAttribution] = useState<Record<string,{createdBy:string;lastEditedBy:string;lastEditedAt:string|null}>>({})
  const [auditError,setAuditError] = useState('')
  const [customers,setCustomers] = useState<Customer[]>([])
  const [search,setSearch] = useState('')
  const [showForm,setShowForm] = useState(false)
  const [name,setName] = useState('')
  const [phone,setPhone] = useState('')
  const [email,setEmail] = useState('')
  const [busy,setBusy] = useState(false)
  const [loading,setLoading] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice]=useState(''),[page,setPage]=useState(1)
  const generation=useRef(0),active=useRef(false)
  const perPage=50
  const load = async () => {
    if(!active.current)return
    const gen=++generation.current;setLoading(true);setError('');const out:Customer[]=[]
    try{for(let start=0;;start+=500){if(gen!==generation.current)return;const {data,error}=await supabase.from('customers').select('id,name,phone,email,customer_code,created_at').order('created_at',{ascending:false}).order('id').range(start,start+499);if(error)throw new Error(error.message);out.push(...(data??[]));if(!data||data.length<500)break}if(gen!==generation.current)return;setCustomers(out);if(showAttribution){try{await requireAuditCEO();const values=await customerAttributions(out.map(c=>c.id));if(gen===generation.current){setAttribution(values);setAuditError('')}}catch{if(gen===generation.current){setAttribution({});setAuditError('Attribution history unavailable. No names have been inferred.')}}}}catch(e){if(gen===generation.current)setError(e instanceof Error?e.message:'Unable to load customer data')}finally{if(gen===generation.current)setLoading(false)}
  }
  useEffect(()=>{active.current=true;setAttribution({});setAuditError('');void load();return()=>{active.current=false;generation.current+=1} },[showAttribution])
  const save = async (e:FormEvent) => {
    e.preventDefault();if(!canCreate||busy||!name.trim())return
    const duplicate=customers.some(c=>c.name.trim().toLowerCase()===name.trim().toLowerCase()||(email.trim()&&c.email?.trim().toLowerCase()===email.trim().toLowerCase())||(phone.trim()&&c.phone?.replace(/\D/g,'')===phone.replace(/\D/g,'')))
    if(duplicate&&!window.confirm('A customer with a matching name or contact already exists. Create a separate customer record?'))return
    setBusy(true);setError('');setNotice('')
    const {error} = await supabase.from('customers').insert({customer_code:code(),name:name.trim(),phone:phone.trim()||null,email:email.trim()||null})
    if(!active.current)return
    if(error){setError(error.message);setBusy(false);return}
    setName('');setPhone('');setEmail('');setShowForm(false);setBusy(false);setNotice('Customer saved.');window.dispatchEvent(new Event('vexora:clear-dirty'));void load()
  }
  const visible=customers.filter(c=>matchesRecord(search,[c.name,c.phone,c.email,c.customer_code,c.id]))
  const maxPage=Math.max(1,Math.ceil(visible.length/perPage)),currentPage=Math.min(page,maxPage),pageRows=visible.slice((currentPage-1)*perPage,currentPage*perPage)
  const download=(items:Customer[],key:string)=>downloadXlsx('vexora-customers-'+key,'Customers',['Customer code','Name','Phone','Email','Added (Colombo)'],items.map(c=>[c.customer_code,c.name,c.phone,c.email,new Date(c.created_at).toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})]))
  return <section className="content-section">
    <div className="page-heading"><div><p className="eyebrow">RELATIONSHIP MANAGEMENT</p><h1>Customers</h1><p className="muted">Customer profiles and contact directory.</p></div>{canCreate&&<button className="primary-btn" onClick={()=>setShowForm(v=>!v)} disabled={busy||loading}><Plus size={16}/> Add customer</button>}</div>
    {showForm && canCreate && <form className="inline-form panel" onSubmit={save}><label>Customer name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="Full name"/></label><label>Phone<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+94…"/></label><label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Optional"/></label><div className="form-actions"><button type="button" className="secondary-btn" disabled={busy} onClick={()=>{if((name||phone||email)&&!window.confirm('Discard the customer draft?'))return;setShowForm(false);setName('');setPhone('');setEmail('')}}>Cancel</button><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Save customer'}</button></div></form>}
    {error&&<p role="alert" className="error-text">{error} <button type="button" className="secondary-btn compact" onClick={()=>void load()} disabled={loading}>Retry</button></p>}{notice&&<p role="status" className="success-text">{notice}</p>}{showAttribution&&auditError&&<p className="error-text">{auditError}</p>}
    <div className="toolbar"><div className="search-box"><Search size={16}/><input aria-label="Search customers by name, phone, email or code" placeholder="Search customers…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/>{search&&<button type="button" className="secondary-btn compact" aria-label="Clear customer search" onClick={()=>{setSearch('');setPage(1)}}>Clear</button>}</div><span className="muted small-text">{loading?'Loading…':exportScope('All retained customers',visible.length,'Added date (Colombo)')}</span><button className="secondary-btn" disabled={loading||!!error||!visible.length} onClick={()=>download(visible,new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'}))}><Download size={15}/> Export Excel ({visible.length})</button></div>
    <div className="table-card customer-directory" role="region" tabIndex={0} aria-label="Customers table"><table><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>EMAIL</th><th>CUSTOMER CODE</th><th>ADDED</th>{showAttribution&&<><th>CREATED BY</th><th>LAST EDITED BY</th></>}<th>EXPORT</th></tr></thead><tbody>{!loading&&!error&&pageRows.map(c=><tr key={c.id}><td data-label="Customer"><div className="product-name"><div className="table-icon"><Users size={15}/></div>{onCustomerRecord?<button type="button" className="secondary-btn compact record-link" onClick={()=>onCustomerRecord(c.id)}>{c.name}</button>:<b>{c.name}</b>}</div></td><td data-label="Phone">{c.phone||'—'}</td><td data-label="Email">{c.email||'—'}</td><td data-label="Customer code"><span className="pill">{c.customer_code}</span></td><td data-label="Added">{new Date(c.created_at).toLocaleDateString('en-GB',{timeZone:'Asia/Colombo'})}</td>{showAttribution&&<><td data-label="Created by">{attribution[c.id]?.createdBy??'Unknown'}</td><td data-label="Last edited by">{attribution[c.id]?.lastEditedBy??'Unknown'}{attribution[c.id]?.lastEditedAt&&<small className="cell-sub">{new Date(attribution[c.id].lastEditedAt!).toLocaleString('en-GB',{timeZone:'Asia/Colombo'})}</small>}</td></>}<td data-label="Export"><button className="secondary-btn compact" onClick={()=>download([c],c.customer_code)} aria-label={'Export customer '+c.name}><Download size={13}/> Excel</button></td></tr>)}</tbody></table>{loading?<div className="empty-state" role="status">Loading customers…</div>:error?<div className="empty-state">Customer records unavailable.</div>:visible.length===0?<div className="empty-state">{search.trim()?'No customers match your search.':'No customer records yet.'}</div>:null}</div>{!loading&&!error&&visible.length>0&&<div className="directory-pagination" aria-label="Customer pages"><button className="secondary-btn compact" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {maxPage} · {visible.length} customers</span><button className="secondary-btn compact" disabled={currentPage>=maxPage} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
  </section>
}
