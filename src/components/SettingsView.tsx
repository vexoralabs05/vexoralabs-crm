import { useEffect, useState } from 'react'
import { Building2, Check, Clock3, Mail, Save, ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
type SettingsMap={company_name:string;timezone:string;currency:string;support_email:string;business_note:string}
const defaults:SettingsMap={company_name:'VEXORA LABS',timezone:'Asia/Colombo',currency:'LKR',support_email:'',business_note:''}
const team=[{name:'Shenol Perera',email:'shenolperera5@gmail.com',role:'CEO'},{name:'Thenul Vidusitha',email:'thenulvidusitha10@gmail.com',role:'CEO'}]
export default function SettingsView(){
 const [values,setValues]=useState(defaults),[busy,setBusy]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('')
 useEffect(()=>{void(async()=>{const {data,error}=await supabase.from('business_settings').select('setting_key,setting_value');if(error){setError(error.message);setBusy(false);return}const next={...defaults};for(const row of data??[]){if(row.setting_key in next){const key=row.setting_key as keyof SettingsMap;const value=row.setting_value;if(typeof value==='string')next[key]=value}}setValues(next);setBusy(false)})()},[])
 const update=(key:keyof SettingsMap,value:string)=>setValues(v=>({...v,[key]:value}))
 const save=async()=>{setSaving(true);setError('');setSuccess('');const {data:{user}}=await supabase.auth.getUser();const rows=Object.entries(values).map(([setting_key,setting_value])=>({setting_key,setting_value,updated_by:user?.id??null}));const {error}=await supabase.from('business_settings').upsert(rows,{onConflict:'setting_key'});if(error)setError(error.message);else setSuccess('Business settings saved successfully.');setSaving(false)}
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">WORKSPACE CONFIGURATION</p><h1>Settings</h1><p className="muted">Manage business identity, reporting defaults and administrator access information.</p></div><button className="primary-btn" onClick={()=>void save()} disabled={busy||saving}><Save size={15}/>{saving?'Saving…':'Save settings'}</button></div>
 {error&&<p className="error-text">{error}</p>}{success&&<p className="success-text">{success}</p>}
 <div className="settings-layout"><div className="panel settings-panel"><div className="panel-heading"><div><h2><Building2 size={17}/> Business profile</h2><p className="muted">These values are used as workspace defaults.</p></div></div>
 <label>Business name<input value={values.company_name} onChange={e=>update('company_name',e.target.value)}/></label><div className="form-row"><label>Reporting currency<select value={values.currency} onChange={e=>update('currency',e.target.value)}><option value="LKR">LKR · Sri Lankan Rupee</option></select></label><label>Business timezone<select value={values.timezone} onChange={e=>update('timezone',e.target.value)}><option value="Asia/Colombo">Asia/Colombo</option><option value="Asia/Singapore">Asia/Singapore</option><option value="UTC">UTC</option></select></label></div>
 <label>Support email<input type="email" value={values.support_email} onChange={e=>update('support_email',e.target.value)} placeholder="support@vexoralabs.com.lk"/></label><label>Internal business note<textarea value={values.business_note} onChange={e=>update('business_note',e.target.value)} rows={4} placeholder="Operational notes for administrators…"/></label>
 <div className="settings-readonly"><Clock3 size={15}/> Reporting currency is locked to LKR because existing finance tables enforce LKR.</div></div>
 <div className="panel settings-panel"><div className="panel-heading"><div><h2><ShieldCheck size={17}/> Administrator access</h2><p className="muted">Authorized CEO team roster.</p></div><span className="pill">2 ADMINS</span></div>
 {team.map(t=><div className="team-row" key={t.email}><div className="team-avatar">{t.name[0]}</div><div className="team-info"><b>{t.name}</b><small><Mail size={12}/>{t.email}</small></div><span className="status-pill status-active">{t.role}</span></div>)}
 <div className="admin-invite-note"><b>Account activation</b><p>These addresses are the approved admin roster. Create/invite each user through Supabase Dashboard → Authentication → Users → Add user. After the Auth user exists, its matching active CEO profile must be provisioned. Do not enable public sign-up or expose a service-role key in this website.</p><a href="https://supabase.com/dashboard/project/wytjckywezidzlzemgys/auth/users" target="_blank" rel="noreferrer">Open Supabase Auth Users ↗</a></div>
 </div></div>
 <div className="bottom-note"><Check size={16}/><span>Changes are stored in the shared Supabase business_settings table and apply to both administrators.</span></div>
 </section>
}
