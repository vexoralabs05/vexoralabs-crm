import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { RefreshCw, Save, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'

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
type AdminUser = { id: string; display_name: string; email: string; role: string; is_active: boolean; created_at: string; permissions: PermissionMap }

function emptyPermissions(): PermissionMap {
  return Object.fromEntries(MODULES.map(module => [module.key, Object.fromEntries(ACTIONS.map(action => [action, false]))]))
}

export default function AdminManagementView() {
  const [admins, setAdmins] = useState<AdminUser[]>([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [permissions, setPermissions] = useState<PermissionMap>(emptyPermissions)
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

  const createAdmin = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setSuccess('')
    try {
      if (password !== confirmPassword) throw new Error('Passwords do not match.')
      if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) throw new Error('Use at least 12 characters with uppercase, lowercase, number and symbol.')
      await invoke({ action: 'create_admin', email: email.trim(), password, display_name: name.trim(), permissions })
      setSuccess('Administrator account created. Share the initial credentials with the staff member through a secure channel.')
      setName(''); setEmail(''); setPassword(''); setConfirmPassword(''); setPermissions(emptyPermissions())
      await loadAdmins()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to invite administrator')
    } finally { setSaving(false) }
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
    if (!window.confirm(next ? 'Activate this admin account?' : 'Deactivate this admin account? They will lose CRM access.')) return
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
    <div className="permission-editor">
      <div className="permission-head"><span>MODULE</span>{ACTIONS.map(action => <span key={action}>{action.toUpperCase()}</span>)}</div>
      {MODULES.map(module => <div className="permission-row" key={module.key}>
        <b>{module.label}</b>
        {ACTIONS.map(action => {
          const locked = (module.key === 'sales_orders' && (action === 'update' || action === 'delete')) || (['dashboard', 'analytics', 'activity_logs'].includes(module.key) && action !== 'view')
          return <label className="permission-check" key={action} title={locked ? 'Sale editing and deletion remain CEO-only' : module.label + ' ' + action}>
            <input type="checkbox" disabled={locked} checked={Boolean(value[module.key]?.[action])} onChange={e => togglePermission(module.key, action, e.target.checked, target)} />
            <span />
          </label>
        })}
      </div>)}
      {target === 'edit' && userId && <div className="permission-actions"><button type="button" className="secondary-btn" onClick={() => setEditingId(null)}>Cancel</button><button type="button" className="primary-btn" disabled={saving} onClick={() => void savePermissions(userId)}><Save size={15}/>{saving ? 'Saving…' : 'Save permissions'}</button></div>}
    </div>
  )

  const activeCount = useMemo(() => admins.filter(admin => admin.is_active).length, [admins])

  return <section className="content-section">
    <div className="page-heading"><div><p className="eyebrow">ACCESS CONTROL</p><h1>Admin Management</h1><p className="muted">Create staff accounts and control exactly what each administrator can access.</p></div><button className="secondary-btn" onClick={() => void loadAdmins()} disabled={loading}><RefreshCw size={15}/>Refresh</button></div>
    {error && <p className="error-text">{error}</p>}{success && <p className="success-text">{success}</p>}
    <div className="metrics-grid">
      <div className="metric-card"><div className="metric-top"><span>Total administrators</span><div className="metric-icon blue"><Users size={18}/></div></div><strong>{admins.length}</strong><small>CEO accounts are protected separately</small></div>
      <div className="metric-card"><div className="metric-top"><span>Active administrators</span><div className="metric-icon green"><ShieldCheck size={18}/></div></div><strong>{activeCount}</strong><small>Accounts currently enabled</small></div>
    </div>
    <div className="panel settings-panel admin-create-panel">
      <div className="panel-heading"><div><h2><UserPlus size={17}/> Create administrator</h2><p className="muted">Create the account directly with CEO-selected login credentials. New accounts receive only the permissions selected below.</p></div></div>
      <form onSubmit={createAdmin}>
        <div className="form-row"><label>Full name<input value={name} onChange={e => setName(e.target.value)} required maxLength={100} placeholder="Administrator name"/></label><label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="off" placeholder="admin@example.com"/></label></div>
        <div className="form-row"><label>Initial password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={12} autoComplete="new-password" placeholder="At least 12 characters"/><small className="muted">12+ characters, uppercase, lowercase, number and symbol.</small></label><label>Confirm password<input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required minLength={12} autoComplete="new-password" placeholder="Re-enter password"/></label></div>
        <h3 className="permission-title">Assign permissions</h3>
        <p className="muted small-text">To create sales, also enable Customers → Create because each new sale creates a customer record. Sale editing and deletion remain CEO-only. Dashboard and Analytics also need the relevant module View permissions to show their data.</p>
        {permissionEditor(permissions, 'new')}
        <div className="modal-actions"><span className="muted small-text">No access is granted unless selected. Passwords are never displayed again or stored by this CRM.</span><button className="primary-btn" disabled={saving}><UserPlus size={15}/>{saving ? 'Creating account…' : 'Create administrator'}</button></div>
      </form>
    </div>
    <div className="panel settings-panel">
      <div className="panel-heading"><div><h2><Users size={17}/> Administrator accounts</h2><p className="muted">Only CEO accounts can create, change or deactivate administrators.</p></div><span className="pill">{admins.length} ACCOUNTS</span></div>
      {loading ? <div className="empty-state">Loading administrators…</div> : admins.length === 0 ? <div className="empty-state">No administrator accounts yet.</div> : admins.map(admin => <div className="admin-account" key={admin.id}>
        <div className="admin-account-head"><div className="team-avatar">{admin.display_name.slice(0,1).toUpperCase()}</div><div className="team-info"><b>{admin.display_name}</b><small>{admin.email}</small></div><span className={admin.is_active ? 'status-pill status-active' : 'status-pill status-muted'}>{admin.is_active ? 'ACTIVE' : 'DISABLED'}</span><button type="button" className="secondary-btn compact" onClick={() => { setEditingId(editingId === admin.id ? null : admin.id); setEditingPermissions(admin.permissions ?? emptyPermissions()) }}>Permissions</button><button type="button" className="secondary-btn compact" disabled={saving} onClick={() => void setAdminActive(admin)}>{admin.is_active ? 'Deactivate' : 'Activate'}</button></div>
        {editingId === admin.id && permissionEditor(editingPermissions, 'edit', admin.id)}
      </div>)}
    </div>
    <div className="bottom-note"><ShieldCheck size={16}/><span>CEO privileges cannot be assigned through this page. All access checks are also enforced by Supabase Row Level Security.</span></div>
  </section>
}
