import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity, ArrowUpRight, Box, BriefcaseBusiness,
  CalendarDays, ChartNoAxesCombined, ChevronDown, CircleDollarSign, Clock3, CreditCard,
  LayoutDashboard, LogOut, Menu, MessageCircle, Package, Plus, Search, Settings, ShieldCheck,
  ShoppingBag, TrendingUp, Users, Wallet, Wifi, X,
} from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Session } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import {PROFILE_AVATARS_KEY,profileAvatar} from './lib/profile-avatar'
import type { Tables } from './types/database'
import CustomersView from './components/CustomersView'
import SalesView from './components/SalesView'
import ExpensesView from './components/ExpensesView'
import OwnerOverview from './components/OwnerOverview'
import RenewalAlerts from './components/RenewalAlerts'
import { EXPENSE_TRANSFER_FEE } from './lib/overview-finance'
import FinanceView from './components/FinanceView'
import FinanceGrowthTrend from './components/FinanceGrowthTrend'
import VpnImportView from './components/VpnImportView'
import AnalyticsView from './components/AnalyticsView'
import ActivityLogView from './components/ActivityLogView'
import SettingsView from './components/SettingsView'
import CanvaCustomersView from './components/CanvaCustomersView'
import AdminManagementView from './components/AdminManagementView'
import TeamChatView from './components/TeamChatView'
import StaffPerformanceView from './components/StaffPerformanceView'
import SystemHealthView from './components/SystemHealthView'
import TeamChatNotifier from './components/TeamChatNotifier'
import './admin-management.css'

type Profile = { display_name: string; role: string; is_active: boolean; is_super_admin: boolean; avatar_path: string|null }
type Product = Tables<'products'>
type Price = Tables<'product_prices'>
type Section = 'Overview' | 'Sales & Orders' | 'Customers' | 'Products' | 'VPN Subscriptions' | 'Finance' | 'Expenses' | 'Analytics' | 'Growth' | 'Staff Performance' | 'System Health' | 'Chat' | 'Activity Log' | 'Settings' | 'Canva Customers' | 'Admin Management'
type PermissionMap = Record<string, Record<string, boolean>>
const SECTION_MODULE: Partial<Record<Section, string>> = { 'Overview': 'dashboard', 'Sales & Orders': 'sales_orders', 'Customers': 'customers', 'Canva Customers': 'canva_customers', 'Products': 'products', 'VPN Subscriptions': 'vpn_subscriptions', 'Finance': 'finance', 'Expenses': 'expenses', 'Analytics': 'analytics', 'Growth': 'finance', 'Activity Log': 'activity_logs' }

const navigation: { label: Section; icon: typeof LayoutDashboard; group: string }[] = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' },
  { label: 'Sales & Orders', icon: ShoppingBag, group: 'WORKSPACE' },
  { label: 'Customers', icon: Users, group: 'WORKSPACE' },
  { label: 'Canva Customers', icon: Users, group: 'WORKSPACE' },
  { label: 'Chat', icon: MessageCircle, group: 'WORKSPACE' },
  { label: 'Products', icon: Package, group: 'MANAGEMENT' },
  { label: 'VPN Subscriptions', icon: Wifi, group: 'MANAGEMENT' },
  { label: 'Finance', icon: Wallet, group: 'FINANCE' },
  { label: 'Expenses', icon: CreditCard, group: 'FINANCE' },
  { label: 'Analytics', icon: ChartNoAxesCombined, group: 'INSIGHTS' },
  { label: 'Growth', icon: TrendingUp, group: 'INSIGHTS' },
  { label: 'Staff Performance', icon: Users, group: 'INSIGHTS' },
  { label: 'System Health', icon: Activity, group: 'SYSTEM' },
  { label: 'Activity Log', icon: Activity, group: 'SYSTEM' },
  { label: 'Settings', icon: Settings, group: 'SYSTEM' },
  { label: 'Admin Management', icon: ShieldCheck, group: 'SYSTEM' },
]

const money = (value: number) => new Intl.NumberFormat('en-LK', {
  style: 'currency', currency: 'LKR', maximumFractionDigits: 0,
}).format(value)

function Login({ onLogin }: { onLogin: (email: string, password: string) => Promise<string | null> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('')
    const message = await onLogin(email.trim(), password)
    if (message) setError(message)
    setBusy(false)
  }
  return <main className="auth-shell">
    <div className="auth-glow" />
    <form className="login-card" onSubmit={submit}>
      <img className="brand-logo" src="/vex.jpg" alt="VEXORA LABS" />
      <p className="eyebrow">VEXORA LABS · BUSINESS OS</p>
      <h1>Welcome back.</h1>
      <p className="muted">Sign in to your business workspace.</p>
      {!isSupabaseConfigured && <div className="notice">Supabase is not configured. Add the project URL and publishable key to your environment.</div>}
      <label>Email address<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="admin@company.com" required /></label>
      <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required /></label>
      {error && <p className="error-text">{error}</p>}
      <button className="primary-btn full" disabled={busy || !isSupabaseConfigured}>{busy ? 'Signing in…' : 'Sign in'} <span>↗</span></button>
      <p className="auth-foot"><ShieldCheck size={14}/> Private workspace · Authorized admins only</p>
    </form>
  </main>
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [adminPermissions, setAdminPermissions] = useState<PermissionMap>({})
  const [authReady, setAuthReady] = useState(false)
  const [authError, setAuthError] = useState('')
  const [section, setSection] = useState<Section>('Overview')
  const [chatTarget,setChatTarget]=useState<{thread:string|null;version:number}|null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [openSale,setOpenSale]=useState(false)
  const [openExpense,setOpenExpense]=useState(false)
  const [revenue, setRevenue] = useState(0)
  const [expenses, setExpenses] = useState(0)
  const [customers, setCustomers] = useState(0)
  const [subscriptions, setSubscriptions] = useState(0)
  const [salesCount, setSalesCount] = useState(0)
  const [businessDate, setBusinessDate] = useState(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'}))
  const [products, setProducts] = useState<Product[]>([])
  const [prices, setPrices] = useState<Price[]>([])
  const [showProduct, setShowProduct] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const payrollSeen=useRef('')
  const [payrollRevision,setPayrollRevision]=useState(0)
  const [payrollWarning,setPayrollWarning]=useState(false)

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase.from('profiles').select('display_name,role,is_active').eq('id', userId).maybeSingle()
    if (error) throw error
    if (!data || !data.is_active) {
      await supabase.auth.signOut()
      setProfile(null)
      throw new Error('This account is not enabled for the VEXORA LABS workspace. Contact an existing CEO admin.')
    }
    let verifiedOwner=false
    if (data.role === 'CEO') {
      const ownerCheck=await supabase.rpc('current_user_is_super_admin')
      if(ownerCheck.error||ownerCheck.data!==true){await supabase.auth.signOut();setProfile(null);throw new Error('Protected supervisor access could not be verified.')}
      verifiedOwner=true
    } else if(data.role!=='ADMIN'){await supabase.auth.signOut();setProfile(null);throw new Error('Workspace role is not authorized.')}
    if (data.role === 'ADMIN') {
      const { data: accessData, error: accessError } = await supabase.functions.invoke('manage-admin', { body: { action: 'my_permissions' } })
      if (accessError || accessData?.error) throw new Error(accessError?.message ?? accessData?.error ?? 'Unable to load administrator permissions')
      setAdminPermissions(accessData?.permissions ?? {})
    } else {
      setAdminPermissions({})
    }
    let avatar_path:string|null=null
    if(verifiedOwner){const {data:avatars}=await supabase.from('business_settings').select('setting_value').eq('setting_key',PROFILE_AVATARS_KEY).maybeSingle();avatar_path=profileAvatar(avatars?.setting_value,userId)}
    setProfile({...data,is_super_admin:verifiedOwner,avatar_path})
  }, [])

  const loadWorkspace = useCallback(async () => {
    if (!session) return
    setLoading(true)
    const [year, monthNumber] = businessDate.slice(0,7).split('-').map(Number)
    const monthFrom = new Date(Date.UTC(year, monthNumber - 1, 1)).toISOString().slice(0,10)
    const monthTo = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0,10)
    const owner=profile?.is_super_admin===true
    const [orders, expenseRows, customerRows, subscriptionRows, productRows, priceRows] = await Promise.all([
      owner?Promise.resolve({data:[],error:null}):supabase.from('orders').select('total_amount,status').gte('order_date',monthFrom).lt('order_date',monthTo),
      owner?Promise.resolve({data:[],error:null}):supabase.from('expenses').select('amount,payment_status,transfer_fee').gte('expense_date',monthFrom).lt('expense_date',monthTo),
      supabase.from('customers').select('id', { count: 'exact', head: true }),
      supabase.from('subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'ACTIVE').gte('expiry_date',businessDate).lte('start_date',businessDate),
      supabase.from('products').select('*').order('created_at', { ascending: false }),
      supabase.from('product_prices').select('*').eq('is_active', true).order('amount'),
    ])
    if (!orders.error) {
      const valid = (orders.data ?? []).filter(row => !['CANCELLED', 'DRAFT'].includes(row.status))
      setRevenue(valid.reduce((sum, row) => sum + Number(row.total_amount), 0))
      setSalesCount(valid.length)
    }
    if (!expenseRows.error) setExpenses((expenseRows.data ?? []).filter(row => row.payment_status === 'PAID').reduce((sum, row) => sum + Number(row.amount)+(row.transfer_fee??EXPENSE_TRANSFER_FEE), 0))
    if (!customerRows.error) setCustomers(customerRows.count ?? 0)
    if (!subscriptionRows.error) setSubscriptions(subscriptionRows.count ?? 0)
    if (!productRows.error) setProducts(productRows.data ?? [])
    if (!priceRows.error) setPrices(priceRows.data ?? [])
    setLoading(false)
  }, [session, businessDate, profile?.role])

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return
      setSession(data.session)
      if (data.session) {
        try { await loadProfile(data.session.user.id) }
        catch (error) { setAuthError(error instanceof Error ? error.message : 'Unable to load profile') }
      }
      if (alive) setAuthReady(true)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) setProfile(null)
      else queueMicrotask(() => loadProfile(next.user.id).catch(error => setAuthError(error instanceof Error ? error.message : 'Profile error')))
    })
    return () => { alive = false; listener.subscription.unsubscribe() }
  }, [loadProfile])

  useEffect(() => { if (session && profile) void loadWorkspace() }, [session, profile, loadWorkspace])

  useEffect(() => {
    const timer = window.setInterval(() => setBusinessDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error?.message ?? null
  }
  const signOut = async () => { await supabase.auth.signOut(); setSession(null); setProfile(null); setAdminPermissions({}) }

  const isCEO = profile?.is_super_admin===true
  useEffect(()=>{if(!isCEO||!session)return;const key=session.user.id+'-'+businessDate.slice(0,7);if(payrollSeen.current===key)return;payrollSeen.current=key;void supabase.functions.invoke('manage-admin',{body:{action:'sync_payroll'}}).then(({data,error})=>{if(error||data?.error){setPayrollWarning(true);return}setPayrollWarning(false);if(Number(data?.created)>0){setPayrollRevision(x=>x+1);void loadWorkspace()}}).catch(()=>setPayrollWarning(true))},[isCEO,session?.user.id,businessDate.slice(0,7),loadWorkspace])
  const visibleNavigation = navigation.filter(item => {
    if (isCEO) return true
    if (item.label==='Chat') return profile?.role==='ADMIN'&&profile.is_active===true
    if (item.label==='Activity Log'||item.label==='Staff Performance'||item.label==='System Health') return false
    const moduleName = SECTION_MODULE[item.label]
    return Boolean(moduleName && adminPermissions[moduleName]?.view === true)
  })
  const canCreateProduct = isCEO || adminPermissions.products?.create === true
  const canUpdateProduct = isCEO || adminPermissions.products?.update === true
  const filteredProducts = useMemo(() => products.filter(product =>
    (product.name + ' ' + product.sku + ' ' + product.division).toLowerCase().includes(search.toLowerCase())
  ), [products, search])

  if (!authReady) return <div className="boot-screen"><img className="brand-logo" src="/vex.jpg" alt="VEXORA LABS" /><span>Loading secure workspace…</span></div>
  if (!session || !profile) return <><Login onLogin={signIn}/>{authError && <div className="toast-error">{authError}<button onClick={() => setAuthError('')}><X size={14}/></button></div>}</>

  const groups = [...new Set(visibleNavigation.map(item => item.group))]
  return <div className="app-shell">
    {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close menu" />}
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="sidebar-brand"><img className="brand-logo brand-logo-small" src="/vex.jpg" alt="VEXORA LABS" /><div><strong>VEXORA</strong><small>LABS · BUSINESS OS</small></div><button className="icon-btn close-nav" onClick={() => setMobileNav(false)}><X size={18}/></button></div>
      <div className="workspace-switch"><div className="workspace-icon"><BriefcaseBusiness size={16}/></div><div><b>VEXORA LABS</b><small>Primary workspace</small></div><ChevronDown size={15}/></div>
      <nav className="side-nav" aria-label="Workspace navigation">
        {groups.map(group => <div className="nav-group" key={group}><p>{group}</p>{visibleNavigation.filter(item => item.group === group).map(item => {
          const Icon = item.icon
          return <button key={item.label} className={`nav-item ${section === item.label ? 'active' : ''}`} aria-current={section===item.label?'page':undefined} onClick={() => { setOpenSale(false);setOpenExpense(false);setSection(item.label); setMobileNav(false) }}><Icon size={17}/><span>{item.label}</span>{item.label === 'VPN Subscriptions' && <i className="nav-count">{subscriptions}</i>}</button>
        })}</div>)}
      </nav>
      <div className="sidebar-bottom"><div className="secure-note"><ShieldCheck size={16}/><div><b>Secure workspace</b><small>Supabase protected</small></div></div><button className="profile-row" onClick={signOut}>{profile.avatar_path?<img className="avatar avatar-photo" src={profile.avatar_path} alt={profile.display_name}/>:<div className="avatar">{profile.display_name.slice(0,1).toUpperCase()}</div>}<div className="profile-meta"><b>{profile.display_name}</b><small>{isCEO ? 'SUPER ADMIN' : profile.role}</small></div><LogOut size={16}/></button></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="top-left"><button className="icon-btn mobile-menu" aria-label="Open navigation" aria-expanded={mobileNav} onClick={() => setMobileNav(true)}><Menu size={20}/></button><div className="crumb">Workspace <span>/</span> {section}</div><div className="business-date-chip"><CalendarDays size={15}/><span>{new Date(businessDate+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}</span></div></div><div className="top-actions"><div className="live-status"><i/> LIVE DATA</div>{(isCEO || adminPermissions.vpn_subscriptions?.view===true) && <RenewalAlerts businessDate={businessDate} dismissalKey={session.user.id} compact onOpen={()=>{setSection('VPN Subscriptions');setMobileNav(false)}}/>}{profile.avatar_path?<img className="top-avatar top-avatar-photo" src={profile.avatar_path} alt={profile.display_name}/>:<div className="top-avatar">{profile.display_name.slice(0,1).toUpperCase()}</div>}</div></header>
      <div className="page-content">
        {isCEO&&payrollWarning&&<div className="panel"><p className="muted">Monthly salary sync needs attention. <button className="secondary-btn compact" onClick={()=>{setPayrollWarning(false);setSection('Admin Management')}}>Open Admin Management</button></p></div>}
        {section === 'Overview' && (isCEO?<OwnerOverview key={'overview-'+payrollRevision} today={businessDate} name={profile.display_name} customers={customers} subscriptions={subscriptions} onNewSale={()=>{setOpenSale(true);setSection('Sales & Orders')}} onNewExpense={()=>{setOpenExpense(true);setSection('Expenses')}} onAnalytics={()=>setSection('Analytics')} onFinance={()=>setSection('Finance')}/>:<Dashboard revenue={revenue} expenses={expenses} customers={customers} subscriptions={subscriptions} salesCount={salesCount} loading={loading} month={businessDate.slice(0,7)} onRefresh={loadWorkspace}/>) }
        {section === 'Products' && <section className="content-section"><div className="page-heading"><div><p className="eyebrow">CATALOGUE MANAGEMENT</p><h1>Products</h1><p className="muted">Manage your services, packages and selling prices.</p></div>{canCreateProduct && <button className="primary-btn" onClick={() => { setEditingProduct(null); setShowProduct(true) }}><Plus size={17}/> Add product</button>}</div><div className="toolbar"><div className="search-box"><Search size={16}/><input placeholder="Search products…" value={search} onChange={e => setSearch(e.target.value)}/></div><span className="muted small-text">{products.length} products</span></div><div className="table-card"><table><thead><tr><th>PRODUCT</th><th>DIVISION</th><th>COST</th><th>SELLING PRICES</th><th>STATUS</th>{canUpdateProduct && <th>ACTIONS</th>}</tr></thead><tbody>{filteredProducts.map(product => <tr key={product.id}><td><div className="product-name"><div className="table-icon"><Box size={16}/></div><div><b>{product.name}</b><small>{product.sku}</small></div></div></td><td><span className="pill">{product.division}</span></td><td>{product.unit_cost == null ? <span className="muted">Not set</span> : money(Number(product.unit_cost))}</td><td><div className="price-chips">{prices.filter(price => price.product_id === product.id).map(price => <span key={price.id}>{price.label}: <b>{money(Number(price.amount))}</b></span>)}</div></td><td><span className={`status-pill ${product.is_active ? 'status-active' : 'status-muted'}`}>{product.is_active ? 'Active' : 'Inactive'}</span></td>{canUpdateProduct && <td><div className="row-actions"><button className="secondary-btn compact" onClick={() => { setEditingProduct(product); setShowProduct(true) }}>Edit</button><button className="secondary-btn compact" onClick={async () => { await supabase.from('products').update({is_active:!product.is_active}).eq('id',product.id); void loadWorkspace() }}>{product.is_active ? 'Archive' : 'Restore'}</button></div></td>}</tr>)}</tbody></table>{filteredProducts.length === 0 && <div className="empty-state">No products found.</div>}</div></section>}
        {section === 'Sales & Orders' && <SalesView isSuperAdmin={isCEO} initialOpen={openSale} canImportVpn={isCEO || adminPermissions.vpn_subscriptions?.create === true} canCreate={isCEO || adminPermissions.sales_orders?.create === true} onSaved={loadWorkspace}/>}
        {section === 'Customers' && <CustomersView showAttribution={isCEO}/>}
        {section === 'Canva Customers' && <CanvaCustomersView/>}
        {section === 'VPN Subscriptions' && <VpnImportView businessDate={businessDate} canImport={isCEO || adminPermissions.vpn_subscriptions?.create === true}/>}
        {section === 'Finance' && <FinanceView key={'finance-'+payrollRevision} businessDate={businessDate}/>}
        {section === 'Expenses' && <ExpensesView isSuperAdmin={isCEO} initialOpen={openExpense} canCreate={isCEO || adminPermissions.expenses?.create === true} onSaved={loadWorkspace}/>}
        {section === 'Analytics' && <AnalyticsView/>}
        {section === 'Growth' && (isCEO || adminPermissions.finance?.view === true) && <section className="content-section finance-workspace"><div className="page-heading"><div><p className="eyebrow">BUSINESS PERFORMANCE</p><h1>Growth</h1><p className="muted">Track your whole business, month by month, and explore a future run-rate estimate.</p></div></div><FinanceGrowthTrend businessDate={businessDate}/></section>}
        {section === 'Activity Log' && isCEO && <ActivityLogView/>}
        {section === 'Staff Performance' && isCEO && <StaffPerformanceView businessDate={businessDate}/>}
        {section === 'System Health' && isCEO && <SystemHealthView/>}
        {section === 'Settings' && isCEO && <SettingsView/>}
        {section === 'Chat' && <TeamChatView key={session.user.id} userId={session.user.id} openThread={chatTarget}/>}
        {section === 'Admin Management' && isCEO && <AdminManagementView onExpenses={()=>setSection('Expenses')} onActivity={()=>setSection('Activity Log')}/>}
      </div>
    </main>
    <TeamChatNotifier key={session.user.id} userId={session.user.id} onOpen={(thread)=>{setChatTarget(thread===undefined?null:{thread,version:Date.now()});setOpenSale(false);setOpenExpense(false);setSection('Chat');setMobileNav(false)}}/>
    {showProduct && (canCreateProduct || canUpdateProduct) && <ProductModal product={editingProduct} existingPrices={prices.filter(p => p.product_id === editingProduct?.id)} onClose={() => setShowProduct(false)} onSaved={() => { setShowProduct(false); setEditingProduct(null); void loadWorkspace() }}/>}
  </div>
}

function Dashboard({ revenue, expenses, customers, subscriptions, salesCount, loading, month, onRefresh }: {
  revenue: number; expenses: number; customers: number; subscriptions: number; salesCount: number; loading: boolean; month: string; onRefresh: () => Promise<void>
}) {
  const net = revenue - expenses
  const cards = [
    { label: 'Total revenue', value: money(revenue), sub: `${salesCount} recorded orders`, icon: CircleDollarSign, tone: 'red' },
    { label: 'Operating expenses', value: money(expenses), sub: 'Paid expenses including fees', icon: Wallet, tone: 'orange' },
    { label: 'Provisional result', value: money(net), sub: 'Revenue less recorded expenses', icon: ChartNoAxesCombined, tone: net >= 0 ? 'green' : 'orange' },
    { label: 'Active customers', value: customers.toLocaleString(), sub: `${subscriptions} active VPN subscriptions`, icon: Users, tone: 'blue' },
  ]
  return <section className="content-section">
    <div className="page-heading"><div><p className="eyebrow">BUSINESS OVERVIEW</p><h1>Good to see you.</h1><p className="muted">Here is what is happening across VEXORA LABS.</p></div><button className="secondary-btn" onClick={() => void onRefresh()}><Activity size={16}/> {loading ? 'Refreshing…' : 'Refresh data'}</button></div>
    <div className="analytics-filter panel month-toolbar"><span><b>Reporting month</b> · {new Date(month + '-01T00:00:00').toLocaleDateString('en', { month: 'long', year: 'numeric' })}</span><span className="muted">Automatically follows the Asia/Colombo business calendar.</span></div>
    <div className="metrics-grid">{cards.map(card => { const Icon = card.icon; return <div className="metric-card" key={card.label}><div className="metric-top"><span>{card.label}</span><div className={`metric-icon ${card.tone}`}><Icon size={18}/></div></div><strong>{card.value}</strong><small>{card.sub}</small></div> })}</div>
    <div className="dashboard-grid"><div className="panel chart-panel"><div className="panel-heading"><div><h2>Financial snapshot</h2><p className="muted">Current reporting month totals · LKR</p></div><span className="pill">{month}</span></div><div className="chart-summary"><div><small>Revenue</small><b>{money(revenue)}</b></div><div><small>Expenses</small><b>{money(expenses)}</b></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{ name: 'Revenue', amount: revenue }, { name: 'Expenses', amount: expenses }, { name: 'Net result', amount: Math.max(0, net) }]} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}><CartesianGrid stroke="#28282f" vertical={false}/><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#8c8c98', fontSize: 11 }}/><YAxis axisLine={false} tickLine={false} tick={{ fill: '#8c8c98', fontSize: 10 }} tickFormatter={v => v >= 1000 ? `${v/1000}k` : String(v)}/><Tooltip contentStyle={{ background: '#19191f', border: '1px solid #34343d', borderRadius: 12 }} formatter={(value) => money(Number(value))}/><Bar dataKey="amount" fill="#e32932" radius={[6,6,0,0]} maxBarSize={48}/></BarChart></ResponsiveContainer></div></div>
      <div className="panel quick-panel"><div className="panel-heading"><div><h2>Business pulse</h2><p className="muted">Live workspace indicators</p></div><span className="pulse-dot"/></div><div className="pulse-row"><div className="pulse-icon"><ShoppingBag size={17}/></div><div><b>{salesCount} orders</b><small>Recorded sales</small></div><ArrowUpRight size={16}/></div><div className="pulse-row"><div className="pulse-icon"><Users size={17}/></div><div><b>{customers} customers</b><small>Customer records</small></div><ArrowUpRight size={16}/></div><div className="pulse-row"><div className="pulse-icon"><Wifi size={17}/></div><div><b>{subscriptions} active</b><small>VPN subscriptions</small></div><ArrowUpRight size={16}/></div><div className="pulse-note"><Clock3 size={15}/> Metrics update from Supabase when refreshed.</div></div></div>
    <div className="bottom-note"><ShieldCheck size={16}/><span>Financial figures are live database totals. Profit is provisional until product costs, refunds and accrual rules are fully configured.</span></div>
  </section>
}

function ProductModal({ product: editing, existingPrices, onClose, onSaved }: { product: Product | null; existingPrices: Price[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(editing?.name ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [validityDays, setValidityDays] = useState(existingPrices[0]?.validity_days == null ? '30' : String(existingPrices[0].validity_days))
  const [sku, setSku] = useState(editing?.sku ?? '')
  const [division, setDivision] = useState(editing?.division ?? 'OTHER')
  const [priceLabel, setPriceLabel] = useState(existingPrices[0]?.label ?? '')
  const [amount, setAmount] = useState(existingPrices[0] ? String(existingPrices[0].amount) : '')
  const [cost, setCost] = useState(editing?.unit_cost == null ? '' : String(editing.unit_cost))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('')
    const payload = { name: name.trim(), sku: sku.trim().toUpperCase(), division, description: description.trim() || null, unit_cost: cost.trim() ? Number(cost) : null }
    const { data: product, error: productError } = editing
      ? await supabase.from('products').update(payload).eq('id', editing.id).select().single()
      : await supabase.from('products').insert(payload).select().single()
    if (productError || !product) { setError(productError?.message ?? 'Unable to create product'); setBusy(false); return }
    if (amount.trim()) {
      if (editing) await supabase.from('product_prices').update({is_active:false,effective_until:new Date().toISOString().slice(0,10)}).eq('product_id',editing.id).eq('is_active',true)
      const { error: priceError } = await supabase.from('product_prices').insert({
        product_id: product.id, price_code: sku.trim().toUpperCase() + '-' + Date.now(),
        label: priceLabel.trim() || 'Standard', amount: Number(amount), currency_code: 'LKR', validity_days: validityDays.trim() ? Number(validityDays) : null,
      })
      if (priceError) { setError('Product saved, but price could not be saved: ' + priceError.message); setBusy(false); return }
    }
    onSaved()
  }
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}><form className="modal-card" onSubmit={save}><div className="modal-heading"><div><p className="eyebrow">CATALOGUE</p><h2>{editing ? 'Edit product' : 'Add new product'}</h2></div><button type="button" className="icon-btn" onClick={onClose}><X size={18}/></button></div><label>Product name<input value={name} onChange={e => setName(e.target.value)} required placeholder="e.g. Canva Pro Access"/></label><label>Description<input value={description} onChange={e => setDescription(e.target.value)} placeholder="Short product description"/></label><div className="form-row"><label>SKU<input value={sku} onChange={e => setSku(e.target.value)} required placeholder="DIG-CANVA"/></label><label>Division<select value={division} onChange={e => setDivision(e.target.value)}><option value="VPN">VPN</option><option value="DIGITAL">Digital</option><option value="CLOTHING">Clothing</option><option value="OTHER">Other</option></select></label></div><div className="form-row"><label>Unit cost (LKR)<input type="number" min="0" step="0.01" value={cost} onChange={e => setCost(e.target.value)} placeholder="Leave blank if unknown"/></label><label>Initial selling price (LKR)<input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Optional"/></label></div><div className="form-row"><label>Price label<input value={priceLabel} onChange={e => setPriceLabel(e.target.value)} placeholder="Standard / 100 GB / Lifetime"/></label><label>Validity (days)<input type="number" min="1" value={validityDays} onChange={e => setValidityDays(e.target.value)} placeholder="30"/></label></div>{error && <p className="error-text">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Save product'}</button></div></form></div>
}

export default App
