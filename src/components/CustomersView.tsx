import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Plus, Search, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'

type Customer = Tables<'customers'>
const code = () => 'CUS-' + crypto.randomUUID().slice(0,8).toUpperCase()

export default function CustomersView() {
  const [customers,setCustomers] = useState<Customer[]>([])
  const [search,setSearch] = useState('')
  const [showForm,setShowForm] = useState(false)
  const [name,setName] = useState('')
  const [phone,setPhone] = useState('')
  const [email,setEmail] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const load = async () => {
    const {data,error} = await supabase.from('customers').select('*').order('created_at',{ascending:false})
    if (!error) setCustomers(data ?? [])
    else setError(error.message)
  }
  useEffect(()=>{ void load() },[])
  const save = async (e:FormEvent) => {
    e.preventDefault();setBusy(true);setError('')
    const {error} = await supabase.from('customers').insert({customer_code:code(),name:name.trim(),phone:phone.trim()||null,email:email.trim()||null})
    if(error){setError(error.message);setBusy(false);return}
    setName('');setPhone('');setEmail('');setShowForm(false);setBusy(false);void load()
  }
  const visible=customers.filter(c=>(c.name+' '+(c.phone??'')+' '+(c.email??'')).toLowerCase().includes(search.toLowerCase()))
  return <section className="content-section">
    <div className="page-heading"><div><p className="eyebrow">RELATIONSHIP MANAGEMENT</p><h1>Customers</h1><p className="muted">Customer profiles and contact directory.</p></div><button className="primary-btn" onClick={()=>setShowForm(v=>!v)}><Plus size={16}/> Add customer</button></div>
    {showForm && <form className="inline-form panel" onSubmit={save}><label>Customer name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="Full name"/></label><label>Phone<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+94…"/></label><label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Optional"/></label><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Save customer'}</button></form>}
    {error&&<p className="error-text">{error}</p>}
    <div className="toolbar"><div className="search-box"><Search size={16}/><input placeholder="Search customers…" value={search} onChange={e=>setSearch(e.target.value)}/></div><span className="muted small-text">{customers.length} customers</span></div>
    <div className="table-card"><table><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>EMAIL</th><th>CUSTOMER CODE</th><th>ADDED</th></tr></thead><tbody>{visible.map(c=><tr key={c.id}><td><div className="product-name"><div className="table-icon"><Users size={15}/></div><b>{c.name}</b></div></td><td>{c.phone||'—'}</td><td>{c.email||'—'}</td><td><span className="pill">{c.customer_code}</span></td><td>{new Date(c.created_at).toLocaleDateString()}</td></tr>)}</tbody></table>{visible.length===0&&<div className="empty-state">No customer records yet.</div>}</div>
  </section>
}
