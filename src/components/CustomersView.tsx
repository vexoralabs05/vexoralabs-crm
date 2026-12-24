import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Download, Plus, Search, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import { downloadXlsx } from '../lib/export-xlsx'
import { requireAuditCEO, auditProfiles, auditLogs, attributeCustomers } from '../lib/audit-attribution'

type Customer = Pick<Tables<'customers'>,'id'|'name'|'phone'|'email'|'customer_code'|'created_at'|'created_by'|'updated_at'>
const code = () => 'CUS-' + crypto.randomUUID().slice(0,8).toUpperCase()

export default function CustomersView({showAttribution=false}:{showAttribution?:boolean}) {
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
  const load = async () => {
    setLoading(true);setError('');const out:Customer[]=[]
    try{for(let start=0;;start+=500){const {data,error}=await supabase.from('customers').select('id,name,phone,email,customer_code,created_at,created_by,updated_at').order('created_at',{ascending:false}).order('id').range(start,start+499);if(error)throw new Error(error.message);out.push(...(data??[]));if(!data||data.length<500)break}setCustomers(out);if(showAttribution){try{await requireAuditCEO();const [logs,profiles]=await Promise.all([auditLogs(true),auditProfiles()]);setAttribution(attributeCustomers(out,logs,profiles));setAuditError('')}catch{setAttribution({});setAuditError('Attribution history unavailable. No names have been inferred.')}}}catch(e){setError(e instanceof Error?e.message:'Unable to load customer data')}finally{setLoading(false)}
  }
  useEffect(()=>{ setAttribution({});setAuditError('');void load() },[showAttribution])
  const save = async (e:FormEvent) => {
    e.preventDefault();setBusy(true);setError('')
    const {error} = await supabase.from('customers').insert({customer_code:code(),name:name.trim(),phone:phone.trim()||null,email:email.trim()||null})
    if(error){setError(error.message);setBusy(false);return}
    setName('');setPhone('');setEmail('');setShowForm(false);setBusy(false);void load()
  }
  const visible=customers.filter(c=>(c.name+' '+(c.phone??'')+' '+(c.email??'')).toLowerCase().includes(search.toLowerCase()))
  const download=(items:Customer[],key:string)=>downloadXlsx('vexora-customers-'+key,'Customers',['Customer code','Name','Phone','Email','Added (Colombo)'],items.map(c=>[c.customer_code,c.name,c.phone,c.email,new Date(c.created_at).toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})]))
  return <section className="content-section">
    <div className="page-heading"><div><p className="eyebrow">RELATIONSHIP MANAGEMENT</p><h1>Customers</h1><p className="muted">Customer profiles and contact directory.</p></div><button className="primary-btn" onClick={()=>setShowForm(v=>!v)}><Plus size={16}/> Add customer</button></div>
    {showForm && <form className="inline-form panel" onSubmit={save}><label>Customer name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="Full name"/></label><label>Phone<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+94…"/></label><label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Optional"/></label><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Save customer'}</button></form>}
    {error&&<p className="error-text">{error}</p>}{showAttribution&&auditError&&<p className="error-text">{auditError}</p>}
    <div className="toolbar"><div className="search-box"><Search size={16}/><input placeholder="Search customers…" value={search} onChange={e=>setSearch(e.target.value)}/></div><span className="muted small-text">{loading?'Loading…':visible.length+' customers'}</span><button className="secondary-btn" disabled={loading||!!error||!visible.length} onClick={()=>download(visible,new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'}))}><Download size={15}/> Export Excel</button></div>
    <div className="table-card"><table><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>EMAIL</th><th>CUSTOMER CODE</th><th>ADDED</th>{showAttribution&&<><th>CREATED BY</th><th>LAST EDITED BY</th></>}<th>EXPORT</th></tr></thead><tbody>{visible.map(c=><tr key={c.id}><td><div className="product-name"><div className="table-icon"><Users size={15}/></div><b>{c.name}</b></div></td><td>{c.phone||'—'}</td><td>{c.email||'—'}</td><td><span className="pill">{c.customer_code}</span></td><td>{new Date(c.created_at).toLocaleDateString('en-GB',{timeZone:'Asia/Colombo'})}</td>{showAttribution&&<><td>{attribution[c.id]?.createdBy??'Unknown'}</td><td>{attribution[c.id]?.lastEditedBy??'Unknown'}{attribution[c.id]?.lastEditedAt&&<small className="cell-sub">{new Date(attribution[c.id].lastEditedAt!).toLocaleString('en-GB',{timeZone:'Asia/Colombo'})}</small>}</td></>}<td><button className="secondary-btn compact" onClick={()=>download([c],c.customer_code)} aria-label={'Export customer '+c.name}><Download size={13}/> Excel</button></td></tr>)}</tbody></table>{visible.length===0&&<div className="empty-state">No customer records yet.</div>}</div>
  </section>
}
