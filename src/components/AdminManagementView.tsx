import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { RefreshCw, Save, ShieldCheck, UserPlus, Users, Wallet, Pencil, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {PasswordChangeForm} from './AccountMenu'

const MODULES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'sales_orders', label: 'Sales & Orders' },
  { key: 'customers', label: 'Customers' },
  { key: 'canva_customers', label: 'Canva Customers' },
  { key: 'products', label: 'Products' },
  { key: 'vpn_subscriptions', label: 'VPN Subscriptions' },
  { key: 'finance', label: 'Finance' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'activity_logs', label: 'Activity Log' },
] as const
const ACTIONS = ['view', 'create', 'update', 'delete'] as const
type PermissionMap = Record<string, Record<string, boolean>>
type Salary={month:string;amount:number|null;fee:0|25}
type AdminUser = { id: string; display_name: string; email: string; role: string; is_active: boolean; created_at: string; permissions: PermissionMap; salary_current?:Salary|null; salary_next?:Salary|null; salary_expense?:{expense_number:string;payment_status:string;amount:number;transfer_fee:number}|null }

function emptyPermissions(): PermissionMap {
  return Object.fromEntries(MODULES.map(module => [module.key, Object.fromEntries(ACTIONS.map(action => [action, false]))]))
}

const money=(a:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2}).format(a)
const presets=[{key:'none',label:'No access',description:'Start with zero permissions.'},{key:'sales',label:'Sales & customers',description:'Create sales and customer records; view products.'},{key:'vpn',label:'VPN operations',description:'Sales plus VPN subscription creation.'},{key:'canva',label:'Canva support',description:'Sales plus Canva customer records (view).'}] as const
function presetPermissions(key:string):PermissionMap{
 const p=emptyPermissions()
 if(key!=='none'){
  p.sales_orders={...p.sales_orders,view:true,create:true};p.customers={...p.customers,view:true,create:true};p.products={...p.products,view:true}
  if(key==='vpn')p.vpn_subscriptions={...p.vpn_subscriptions,view:true,create:true}
  if(key==='canva')p.canva_customers={...p.canva_customers,view:true}
 }
 return p
}
function amountValue(s:string){if(!s.trim())return null;const n=Number(s);if(!Number.isFinite(n)||n<=0||n>=1e12||Math.abs(n*100-Math.round(n*100))>0.0001)throw new Error('Enter a valid positive monthly salary, or leave it empty.');return n}
export default function AdminManagementView({onExpenses,onActivity}:{onExpenses?:()=>void;onActivity?:()=>void}={}) {
  const [admins, setAdmins] = useState<AdminUser[]>([])
  const [showCreate,setShowCreate]=useState(false),[search,setSearch]=useState(''),[salary,setSalary]=useState(''),[salaryFee,setSalaryFee]=useState<0|25>(25)
  const [employeeEdit,setEmployeeEdit]=useState<string|null>(null),[editName,setEditName]=useState(''),[editEmail,setEditEmail]=useState(''),[editSalary,setEditSalary]=useState(''),[editFee,setEditFee]=useState<0|25>(25)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [permissions, setPermissions] = useState<PermissionMap>(emptyPermissions)
  const [passwordReset,setPasswordReset]=useState<string|null>(null),[passwordBusy,setPasswordBusy]=useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingPermissions, setEditingPermissions] = useState<PermissionMap>(emptyPermissions)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const invoke = async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('manage-admin', { body })
    if (error) throw new Error(error.message)
    if (data?.error) throw new Error(data.error)
    return data
  }

  const loadAdmins = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const data = await invoke({ action: 'list' })
      setAdmins(data.admins ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load administrator accounts')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void loadAdmins() }, [loadAdmins])

  const togglePermission = (module: string, action: string, checked: boolean, target: 'new' | 'edit') => {
    const setter = target === 'new' ? setPermissions : setEditingPermissions
    setter(current => {
      const nextModule = { ...current[module], [action]: checked }
      if (action === 'view' && !checked) {
        for (const key of ACTIONS) nextModule[key] = false
      } else if (action !== 'view' && checked) {
        nextModule.view = true
      }
      return { ...current, [module]: nextModule }
    })
  }

  const syncPayroll=async()=>{const result=await invoke({action:'sync_payroll'});return Number(result.created??0)}
  const syncNow=async()=>{setSaving(true);setError('');setSuccess('');try{const n=await syncPayroll();setSuccess(n?n+' monthly salary expense(s) recorded as unpaid.':'Salary expenses are already up to date.');await loadAdmins()}catch(e){setError(e instanceof Error?e.message:'Salary sync failed. Try again.')}finally{setSaving(false)}}
  const createAdmin = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setSuccess('')
    try {
      if (password !== confirmPassword) throw new Error('Passwords do not match.')
      if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) throw new Error('Use at least 12 characters with uppercase, lowercase, number and symbol.')
      const amount=amountValue(salary)
      await invoke({ action: 'create_admin', email: email.trim(), password, display_name: name.trim(), permissions,monthly_salary:amount,salary_fee:salaryFee })
      setSuccess('Administrator account created. Share the initial credentials with the staff member through a secure channel.')
      setName(''); setEmail(''); setPassword(''); setConfirmPassword(''); setPermissions(emptyPermissions());setSalary('');setSalaryFee(25);setShowCreate(false)
      await loadAdmins()
      try{if(amount!==null){await syncPayroll();await loadAdmins()}}catch{setError('Employee created and salary assigned. Salary expense sync needs retry.')}
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to invite administrator')
    } finally { setSaving(false) }
  }

  const openEmployee=(a:AdminUser)=>{setEmployeeEdit(employeeEdit===a.id?null:a.id);setEditingId(null);setEditName(a.display_name);setEditEmail(a.email);const version=a.salary_next!==undefined?a.salary_next:a.salary_current;setEditSalary(version?.amount==null?'':String(version.amount));setEditFee(version?.fee??25)}
  const saveEmployee=async(event:FormEvent,a:AdminUser)=>{event.preventDefault();setSaving(true);setError('');setSuccess('')
    try{
      if(editEmail.trim().toLowerCase()!==a.email.toLowerCase()&&!window.confirm('Change this employee’s login email? They must use the new address when signing in.'))return
      const amount=amountValue(editSalary),version=a.salary_next!==undefined?a.salary_next:a.salary_current
      if(editName.trim()!==a.display_name||editEmail.trim().toLowerCase()!==a.email.toLowerCase())await invoke({action:'update_employee',user_id:a.id,display_name:editName.trim(),email:editEmail.trim()})
      let effective=''
      if(amount!==(version?.amount??null)||(amount!==null&&editFee!==(version?.fee??25))){const res=await invoke({action:'set_salary',user_id:a.id,amount,fee:editFee});effective=res.effective_month??''}
      setEmployeeEdit(null);setSuccess('Employee details saved.'+(effective?' Salary schedule effective '+effective+'.':''));await loadAdmins()
      try{await syncPayroll();await loadAdmins()}catch{setError('Details saved. Monthly salary sync needs retry.')}
    }catch(e){setError(e instanceof Error?e.message:'Unable to save employee details. Refresh before retrying.')}finally{setSaving(false)}
  }
  const savePermissions = async (userId: string) => {
    setSaving(true); setError(''); setSuccess('')
    try {
      await invoke({ action: 'update_permissions', user_id: userId, permissions: editingPermissions })
      setSuccess('Administrator permissions updated.')
      setEditingId(null)
      await loadAdmins()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update permissions')
    } finally { setSaving(false) }
  }

  const setAdminActive = async (admin: AdminUser) => {
    const next = !admin.is_active
    if (!window.confirm(next ? 'Activate this admin account?' : 'Deactivate this employee? They will lose CRM access and future salary accrual will pause. Existing expense records are retained.')) return
    setSaving(true); setError(''); setSuccess('')
    try {
      await invoke({ action: 'set_active', user_id: admin.id, is_active: next })
      setSuccess(next ? 'Admin account activated.' : 'Admin account deactivated.')
      await loadAdmins()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update admin status')
    } finally { setSaving(false) }
  }

  const permissionEditor = (value: PermissionMap, target: 'new' | 'edit', userId?: string) => (
    <div className="permission-editor" role="group" aria-label="Module permissions">
      <div className="permission-head"><span>MODULE</span>{ACTIONS.map(action => <span key={action}>{action.toUpperCase()}</span>)}</div>
      {MODULES.map(module => <div className="permission-row" key={module.key}>
        <b>{module.label}</b>
        {ACTIONS.map(action => {
          const locked = module.key==='activity_logs' || (module.key === 'sales_orders' && (action === 'update' || action === 'delete')) || (['dashboard', 'analytics', 'activity_logs'].includes(module.key) && action !== 'view')
          return <label className={'permission-check'+(locked?' permission-locked':'')} key={action} title={locked?'This action is restricted to Super Admin or unavailable for this module':module.label+' '+action}>
            <input type="checkbox" aria-label={module.label+' '+action} disabled={locked||saving} checked={module.key!=='activity_logs'&&Boolean(value[module.key]?.[action])} onChange={e=>togglePermission(module.key,action,e.target.checked,target)}/><span className="permission-action-label" aria-hidden="true">{action}</span>
          </label>
        })}
      </div>)}
      {target === 'edit' && userId && <div className="permission-actions"><button type="button" className="secondary-btn" onClick={() => setEditingId(null)}>Cancel</button><button type="button" className="primary-btn" disabled={saving} onClick={() => void savePermissions(userId)}><Save size={15}/>{saving ? 'Saving…' : 'Save permissions'}</button></div>}
    </div>
  )

  const activeCount = useMemo(() => admins.filter(admin => admin.is_active).length, [admins])
  const visible=useMemo(()=>admins.filter(a=>(a.display_name+' '+a.email).toLowerCase().includes(search.toLowerCase())),[admins,search])
  const salaryTotal=admins.filter(a=>a.is_active).reduce((sum,a)=>sum+(a.salary_next!==undefined?(a.salary_next?.amount??0):(a.salary_current?.amount??0)),0)

  return <section className="content-section staff-workspace">
    <div className="page-heading"><div><p className="eyebrow">ACCESS CONTROL</p><h1>Admin Management</h1><p className="muted">Manage employees, monthly salary and access with Super Admin controls.</p></div><div className="staff-actions"><button className="secondary-btn" onClick={() => void loadAdmins()} disabled={loading}><RefreshCw size={15}/>Refresh</button><button className="primary-btn" disabled={saving} onClick={()=>{if(showCreate&&(name||email||password||confirmPassword||salary)&&!window.confirm('Discard the employee draft?'))return;setShowCreate(x=>!x)}}><UserPlus size={16}/>{showCreate?'Close form':'Add employee'}</button></div></div>
    {error && <p className="error-text" role="alert">{error}</p>}{success && <p className="success-text" role="status">{success}</p>}
    <div className="metrics-grid">
      <div className="metric-card"><div className="metric-top"><span>Total administrators</span><div className="metric-icon blue"><Users size={18}/></div></div><strong>{loading||error?'—':admins.length}</strong><small>CEO accounts are protected separately</small></div>
      <div className="metric-card"><div className="metric-top"><span>Active administrators</span><div className="metric-icon green"><ShieldCheck size={18}/></div></div><strong>{loading||error?'—':activeCount}</strong><small>Accounts currently enabled</small></div>
      <div className="metric-card"><div className="metric-top"><span>Scheduled monthly salaries</span><div className="metric-icon orange"><Wallet size={18}/></div></div><strong>{loading||error?'—':money(salaryTotal)}</strong><small>Next month’s assigned base salaries · not yet paid</small></div>
    </div>
    <div className="panel staff-payroll-note"><div><b>Monthly payroll</b><p className="muted">Salary is optional. Unpaid salary expenses are created once per assigned month by the scheduled payroll job or manual sync, including eligible missed months. No funds are transferred. Changes after a month is recorded apply next month. Deactivation pauses future salary while preserving existing and previously due records.</p></div><div className="staff-actions"><button className="secondary-btn" disabled={saving||loading} onClick={()=>void syncNow()}><RefreshCw size={15}/> Sync salary expenses</button>{onExpenses&&<button className="secondary-btn" onClick={onExpenses}>Open expenses</button>}{onActivity&&<button className="secondary-btn" onClick={onActivity}>Employee activity log</button>}</div></div>
    {showCreate&&<div className="panel settings-panel admin-create-panel">
      <div className="panel-heading"><div><h2><UserPlus size={17}/> Create administrator</h2><p className="muted">Create the account directly with CEO-selected login credentials. New accounts receive only the permissions selected below.</p></div></div>
      <form onSubmit={createAdmin}>
        <div className="form-row"><label>Full name<input value={name} onChange={e => setName(e.target.value)} required maxLength={100} placeholder="Administrator name"/></label><label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="off" placeholder="admin@example.com"/></label></div>
        <div className="form-row"><label>Initial password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={12} autoComplete="new-password" placeholder="At least 12 characters"/><small className="muted">12+ characters, uppercase, lowercase, number and symbol.</small></label><label>Confirm password<input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required minLength={12} autoComplete="new-password" placeholder="Re-enter password"/></label></div>
        <div className="staff-salary-form"><label>Optional monthly salary (LKR)<input type="number" min="0.01" step="0.01" value={salary} onChange={e=>setSalary(e.target.value)} placeholder="No salary assigned"/></label>{salary.trim()&&<label className="check-label"><input type="checkbox" checked={salaryFee===25} onChange={e=>setSalaryFee(e.target.checked?25:0)}/> Include LKR 25 transfer fee</label>}<p className="muted small-text">Salary creates one unpaid expense per assigned month. Clear the field for no salary.</p></div>
        <h3 className="permission-title">Assign permissions</h3><div className="staff-presets">{presets.map(p=><button type="button" className="secondary-btn" key={p.key} onClick={()=>setPermissions(presetPermissions(p.key))}><b>{p.label}</b><small>{p.description}</small></button>)}</div>
        <p className="muted small-text">Choose only the work this employee needs. Finance, Growth, expenses, admin management, activity and settings stay restricted by default. Sale editing and deletion remain Super Admin-only.</p>
        {permissionEditor(permissions, 'new')}
        <div className="modal-actions"><span className="muted small-text">No access is granted unless selected. Passwords are never displayed again or stored by this CRM.</span><button className="primary-btn" disabled={saving}><UserPlus size={15}/>{saving ? 'Creating account…' : 'Create administrator'}</button></div>
      </form>
    </div>}
    <div className="panel settings-panel staff-directory">
      <div className="panel-heading"><div><h2><Users size={17}/> Employee accounts</h2><p className="muted">Only CEO accounts can create, change or deactivate administrators.</p></div><span className="pill">{admins.length} ACCOUNTS</span></div><div className="search-box staff-search"><Search size={16}/><input aria-label="Search employees" placeholder="Search employees…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {loading ? <div className="empty-state">Loading administrators…</div> : visible.length === 0 ? <div className="empty-state">{admins.length?'No employees match.':'No employee accounts yet. Add an employee to get started.'}</div> : visible.map(admin => <div className="admin-account" key={admin.id}>
        <div className="admin-account-head"><div className="team-avatar">{admin.display_name.slice(0,1).toUpperCase()}</div><div className="team-info"><b>{admin.display_name}</b><small>{admin.email}</small></div><span className={admin.is_active ? 'status-pill status-active' : 'status-pill status-muted'}>{admin.is_active ? 'ACTIVE' : 'DISABLED'}</span><button type="button" className="secondary-btn compact" disabled={passwordBusy} onClick={()=>{setPasswordReset(null);openEmployee(admin)}}><Pencil size={13}/> Edit details</button><button type="button" className="secondary-btn compact" disabled={passwordBusy} onClick={() => { setPasswordReset(null);setEmployeeEdit(null);setEditingId(editingId === admin.id ? null : admin.id); setEditingPermissions(admin.permissions ?? emptyPermissions()) }}>Permissions</button><button type="button" className="secondary-btn compact" disabled={saving||passwordBusy} onClick={()=>{setEmployeeEdit(null);setEditingId(null);setPasswordReset(passwordReset===admin.id?null:admin.id);setError('');setSuccess('')}}>Reset password</button><button type="button" className="secondary-btn compact" disabled={saving||passwordBusy} onClick={() => void setAdminActive(admin)}>{admin.is_active ? 'Deactivate' : 'Activate'}</button></div>
        <div className="staff-card-summary"><div><small>Monthly salary</small><b>{admin.salary_current?.amount!=null?money(admin.salary_current.amount):'Not assigned'}</b></div><div><small>This month’s expense</small><b>{admin.salary_expense?money(admin.salary_expense.amount+admin.salary_expense.transfer_fee)+' · '+admin.salary_expense.payment_status:'Not recorded'}</b></div><div><small>Modules enabled</small><b>{MODULES.filter(m=>m.key!=='activity_logs'&&admin.permissions?.[m.key]?.view).length}</b></div></div>
        {admin.salary_next?.amount!==admin.salary_current?.amount&&<p className="muted small-text">Next month: {admin.salary_next?.amount==null?'No salary assigned':money(admin.salary_next.amount)}</p>}
        {employeeEdit===admin.id&&<form className="staff-edit-form" onSubmit={e=>void saveEmployee(e,admin)}><div className="form-row"><label>Full name<input value={editName} required maxLength={100} onChange={e=>setEditName(e.target.value)}/></label><label>Login email<input type="email" value={editEmail} required onChange={e=>setEditEmail(e.target.value)}/></label></div><div className="form-row"><label>Monthly salary (LKR)<input type="number" min="0.01" step="0.01" value={editSalary} onChange={e=>setEditSalary(e.target.value)} placeholder="No salary" disabled={!admin.is_active}/></label><label className="check-label"><input type="checkbox" checked={editFee===25} disabled={!admin.is_active||!editSalary.trim()} onChange={e=>setEditFee(e.target.checked?25:0)}/> Include LKR 25 transfer fee</label></div><p className="muted small-text">If this month is already recorded, salary changes apply next month. Existing expense amounts stay unchanged.</p><div className="staff-actions"><button className="secondary-btn" type="button" onClick={()=>setEmployeeEdit(null)}>Cancel</button><button className="primary-btn" disabled={saving}><Save size={15}/> Save employee</button></div></form>}
        {passwordReset===admin.id&&<div className="staff-password-panel panel"><PasswordChangeForm key={admin.id} target={{id:admin.id,name:admin.display_name,email:admin.email}} onBusyChange={setPasswordBusy} onCancel={()=>setPasswordReset(null)} onComplete={result=>{setPasswordReset(null);setError(result.warning??'');setSuccess(result.warning?'Employee password updated; see verification warning.':'Employee password reset. Previous sessions revoked. Share the new password securely outside this CRM.')}}/></div>}
        {editingId === admin.id && <div className="staff-edit-form">{permissionEditor(editingPermissions, 'edit', admin.id)}</div>}
      </div>)}
    </div>
    <div className="bottom-note"><ShieldCheck size={16}/><span>Only the two protected Super Admin accounts can manage employees or salaries. Existing financial records are retained.</span></div>
  </section>
}
