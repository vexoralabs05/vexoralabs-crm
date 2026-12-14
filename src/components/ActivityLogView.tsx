import { useEffect, useState } from 'react'
import { Activity, RefreshCw, Search, ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
type Log={id:string;actor_id:string|null;action:string;module:string;record_id:string|null;details:unknown;created_at:string}
const knownAdmins=['shenolperera5@gmail.com','thenulvidusitha10@gmail.com']
const actionLabel=(s:string)=>s.replaceAll('_',' ').toLowerCase().replace(/\b\w/g,c=>c.toUpperCase())
export default function ActivityLogView(){
 const [rows,setRows]=useState<Log[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState(''),[search,setSearch]=useState(''),[module,setModule]=useState('ALL')
 const load=async()=>{setBusy(true);setError('');const {data,error}=await supabase.from('activity_logs').select('*').order('created_at',{ascending:false}).limit(250);if(error)setError(error.message);setRows(data??[]);setBusy(false)}
 useEffect(()=>{void load()},[])
 const filtered=rows.filter(x=>(module==='ALL'||x.module===module)&&[x.action,x.module,x.actor_id??'',JSON.stringify(x.details)].join(' ').toLowerCase().includes(search.toLowerCase()))
 const actor=(id:string|null)=>id?'Admin · '+id.slice(0,8):'System'
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">SECURITY & ACCOUNTABILITY</p><h1>Activity log</h1><p className="muted">A chronological record of important workspace operations.</p></div><button className="secondary-btn" onClick={()=>void load()}><RefreshCw size={15}/> Refresh</button></div>
 <div className="metrics-grid activity-metrics"><div className="metric-card"><div className="metric-top">Recorded events<div className="metric-icon red"><Activity size={17}/></div></div><strong>{rows.length}</strong><small>Latest 250 events</small></div><div className="metric-card"><div className="metric-top">Modules represented<div className="metric-icon blue"><ShieldCheck size={17}/></div></div><strong>{new Set(rows.map(x=>x.module)).size}</strong><small>Distinct activity areas</small></div></div>
 <div className="toolbar"><div className="search-box"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search action, module or details…"/></div><select className="filter-select" value={module} onChange={e=>setModule(e.target.value)}><option value="ALL">All modules</option>{[...new Set(rows.map(x=>x.module))].sort().map(x=><option key={x}>{x}</option>)}</select></div>
 {error&&<p className="error-text">{error}</p>}
 <div className="table-card activity-table"><table><thead><tr><th>EVENT</th><th>MODULE</th><th>ACTOR</th><th>DETAILS</th><th>DATE & TIME</th></tr></thead><tbody>{filtered.map(x=><tr key={x.id}><td><b>{actionLabel(x.action)}</b><small className="cell-sub">{x.record_id?'Record '+x.record_id.slice(0,8):'Workspace event'}</small></td><td><span className="pill">{x.module}</span></td><td>{actor(x.actor_id)}</td><td className="activity-details">{JSON.stringify(x.details)}</td><td>{new Date(x.created_at).toLocaleString()}</td></tr>)}</tbody></table>{!filtered.length&&!busy&&<div className="empty-state">No activity records match these filters.</div>}{busy&&<div className="empty-state">Loading activity history…</div>}</div>
 <div className="bottom-note"><ShieldCheck size={16}/><span>Activity is read-only here. Event history is retained in Supabase and is visible only to active authenticated workspace admins.</span></div>
 </section>
}
