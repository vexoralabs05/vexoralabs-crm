import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity, Box, BriefcaseBusiness,
  CalendarDays, ChartNoAxesCombined, ChevronDown, CircleDollarSign, CreditCard,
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

type VerifiedWorkspace={session:Session;profile:Profile;permissions:PermissionMap}
type MetricStatus='loading'|'ready'|'unavailable'
const slug=(section:Section)=>section.toLowerCase().replace(/\s*&\s*/g,'-and-').replaceAll(' ','-')
const routeSection=()=>navigation.find(item=>'#'+slug(item.label)===window.location.hash)?.label??'Overview'

function App(){
 const [verified,setVerified]=useState<VerifiedWorkspace|null>(null)
 const [checking,setChecking]=useState(true)
 const [authError,setAuthError]=useState('')
 const generation=useRef(0),activeUid=useRef<string|null>(null),signingOut=useRef(false)
 useEffect(()=>{
  let alive=true,sawEvent=false
  const apply=(next:Session|null)=>{
   if(!alive||(next&&signingOut.current))return
   const uid=next?.user.id??null,version=++generation.current,changed=uid!==activeUid.current
   activeUid.current=uid
   if(changed||!next)setVerified(null)
   if(!next){setChecking(false);return}
   if(changed)setChecking(true)
   setAuthError('')
   const current=()=>alive&&generation.current===version&&activeUid.current===uid
   queueMicrotask(async()=>{
    if(!current())return
    try{
     const {data,error}=await supabase.from('profiles').select('display_name,role,is_active').eq('id',next.user.id).maybeSingle()
     if(!current())return
     if(error)throw error
     if(!data||!data.is_active)throw new Error('This account is not enabled for the VEXORA LABS workspace.')
     let verifiedOwner=false,permissions:PermissionMap={}
     if(data.role==='CEO'){
      const check=await supabase.rpc('current_user_is_super_admin')
      if(!current())return
      if(check.error||check.data!==true)throw new Error('Protected supervisor access could not be verified.')
      verifiedOwner=true
     }else if(data.role==='ADMIN'){
      const {data:access,error:accessError}=await supabase.functions.invoke('manage-admin',{body:{action:'my_permissions'}})
      if(!current())return
      if(accessError||access?.error)throw new Error(accessError?.message??access?.error??'Unable to load administrator permissions')
      permissions=access?.permissions??{}
     }else throw new Error('Workspace role is not authorized.')
     let avatar_path:string|null=null
     if(verifiedOwner){
      const {data:avatars}=await supabase.from('business_settings').select('setting_value').eq('setting_key',PROFILE_AVATARS_KEY).maybeSingle()
      if(!current())return
      avatar_path=profileAvatar(avatars?.setting_value,next.user.id)
     }
     if(current()){setVerified({session:next,profile:{...data,is_super_admin:verifiedOwner,avatar_path},permissions});setChecking(false)}
    }catch(error){if(current()){setVerified(null);setChecking(false);setAuthError(error instanceof Error?error.message:'Unable to verify workspace access')}}
   })
  }
  const {data:listener}=supabase.auth.onAuthStateChange((_event,next)=>{sawEvent=true;apply(next)})
  void supabase.auth.getSession().then(({data,error})=>{if(!alive||sawEvent)return;if(error){setChecking(false);setAuthError(error.message);return}apply(data.session)}).catch(()=>{if(alive&&!sawEvent){setChecking(false);setAuthError('Unable to check your session. Please sign in again.')}})
  return()=>{alive=false;generation.current+=1;activeUid.current=null;listener.subscription.unsubscribe()}
 },[])
 const signIn=async(email:string,password:string)=>{
  signingOut.current=false
  const {error}=await supabase.auth.signInWithPassword({email,password})
  return error?.message??null
 }
 const signOut=async()=>{
  signingOut.current=true;generation.current+=1;activeUid.current=null;setVerified(null);setChecking(true)
  try{const {error}=await supabase.auth.signOut();if(error)throw error;setAuthError('')}
  catch{setAuthError('Sign-out could not be confirmed by the server. Workspace access is locked here; sign in again to continue.')}
  finally{setChecking(false)}
 }
 if(checking&&!verified)return <div className="boot-screen"><img className="brand-logo" src="/vex.jpg" alt="VEXORA LABS"/><span role="status">Verifying secure workspace…</span></div>
 if(!verified||verified.session.user.id!==activeUid.current)return <><Login onLogin={signIn}/>{authError&&<div className="toast-error" role="alert">{authError}<button aria-label="Dismiss error" onClick={()=>setAuthError('')}><X size={14}/></button></div>}</>
 return <Workspace key={verified.session.user.id+'|'+verified.profile.role+'|'+JSON.stringify(verified.permissions)} session={verified.session} profile={verified.profile} adminPermissions={verified.permissions} onSignOut={signOut}/>
}

function Workspace({session,profile,adminPermissions,onSignOut}:{session:Session;profile:Profile;adminPermissions:PermissionMap;onSignOut:()=>Promise<void>}){
 const [requestedSection,setRequestedSection]=useState<Section>(routeSection)
 const [chatTarget,setChatTarget]=useState<{thread:string|null;version:number}|null>(null)
 const [mobileNav,setMobileNav]=useState(false)
 const [openSale,setOpenSale]=useState(false),[openExpense,setOpenExpense]=useState(false)
 const [revenue,setRevenue]=useState<number|null>(null),[expenses,setExpenses]=useState<number|null>(null)
 const [customers,setCustomers]=useState<number|null>(null),[subscriptions,setSubscriptions]=useState<number|null>(null),[salesCount,setSalesCount]=useState<number|null>(null)
 const [businessDate,setBusinessDate]=useState(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'}))
 const [products,setProducts]=useState<Product[]>([]),[prices,setPrices]=useState<Price[]>([])
 const [showProduct,setShowProduct]=useState(false),[editingProduct,setEditingProduct]=useState<Product|null>(null)
 const [loading,setLoading]=useState(true),[search,setSearch]=useState('')
 const [workspaceState,setWorkspaceState]=useState<MetricStatus>('loading')
 const [workspaceError,setWorkspaceError]=useState(''),[lastRefresh,setLastRefresh]=useState('')
 const [productNotice,setProductNotice]=useState(''),[productActionBusy,setProductActionBusy]=useState<string|null>(null)
 const payrollSeen=useRef(''),[payrollRevision,setPayrollRevision]=useState(0),[payrollWarning,setPayrollWarning]=useState(false)
 const mounted=useRef(false),requestVersion=useRef(0)
 const dirtyForms=useRef(new Set<HTMLFormElement>())
 const sidebarRef=useRef<HTMLElement>(null),menuRef=useRef<HTMLButtonElement>(null),mainRef=useRef<HTMLElement>(null)
 const isCEO=profile.is_super_admin===true
 const visibleNavigation=navigation.filter(item=>{
  if(isCEO)return true
  if(item.label==='Chat')return profile.role==='ADMIN'&&profile.is_active===true
  if(item.label==='Activity Log'||item.label==='Staff Performance'||item.label==='System Health')return false
  const key=SECTION_MODULE[item.label]
  return Boolean(key&&adminPermissions[key]?.view===true)
 })
 const section=visibleNavigation.some(x=>x.label===requestedSection)?requestedSection:visibleNavigation[0]?.label??'Chat'
 const analyticsAccess=isCEO||['sales_orders','customers','expenses','finance','vpn_subscriptions','products'].every(key=>adminPermissions[key]?.view===true)
 const hasDirty=()=>[...dirtyForms.current].some(form=>form.isConnected)
 const clearDirty=()=>dirtyForms.current.clear()
 const leave=()=>!hasDirty()||window.confirm('Leave this page? Unsaved changes will be discarded.')
 const setSection=(target:Section)=>{
  if(!visibleNavigation.some(x=>x.label===target))return false
  if(target!==section&&!leave())return false
  if(target!==section){clearDirty();window.history.pushState(null,'','#'+slug(target));setOpenSale(false);setOpenExpense(false);setChatTarget(null)}
  setRequestedSection(target);setMobileNav(false);if(target===section&&mobileNav)requestAnimationFrame(()=>menuRef.current?.focus());return true
 }
 const captureDirty=(event:FormEvent)=>{
  const target=event.target
  if(!(target instanceof HTMLElement))return
  const form=target.closest('form')
  if(form instanceof HTMLFormElement)dirtyForms.current.add(form)
 }
 const closeDrawer=()=>{setMobileNav(false);requestAnimationFrame(()=>menuRef.current?.focus())}
 useEffect(()=>{window.scrollTo({top:0});mainRef.current?.focus({preventScroll:true})},[section])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;requestVersion.current+=1;dirtyForms.current.clear()}},[])
 useEffect(()=>{
  const clear=()=>clearDirty()
  const unload=(e:BeforeUnloadEvent)=>{if(hasDirty()){e.preventDefault();e.returnValue=''}}
  window.addEventListener('vexora:clear-dirty',clear);window.addEventListener('beforeunload',unload)
  return()=>{window.removeEventListener('vexora:clear-dirty',clear);window.removeEventListener('beforeunload',unload)}
 },[])
 useEffect(()=>{
  const onHash=()=>{const target=routeSection();if(target===section)return;if(!visibleNavigation.some(item=>item.label===target)||!leave()){window.history.replaceState(null,'','#'+slug(section));return}clearDirty();setOpenSale(false);setOpenExpense(false);setChatTarget(null);setRequestedSection(target);setMobileNav(false)}
  if(requestedSection!==section){setRequestedSection(section);clearDirty()}
  if(requestedSection!==section||!window.location.hash||routeSection()!==section)window.history.replaceState(null,'','#'+slug(section))
  window.addEventListener('hashchange',onHash);return()=>window.removeEventListener('hashchange',onHash)
 },[requestedSection,section,adminPermissions,isCEO])
 useEffect(()=>{
  if(!mobileNav)return
  const drawer=sidebarRef.current
  if(!drawer)return
  const frame=requestAnimationFrame(()=>drawer.querySelector<HTMLButtonElement>('.close-nav')?.focus())
  const keyboard=(e:KeyboardEvent)=>{
   if(e.key==='Escape'){e.preventDefault();closeDrawer();return}
   if(e.key!=='Tab')return
   const nodes=[...drawer.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],[tabindex="0"]')].filter(el=>el.getClientRects().length>0)
   if(!nodes.length)return
   const first=nodes[0],last=nodes[nodes.length-1]
   if(e.shiftKey&&(document.activeElement===first||!drawer.contains(document.activeElement))){e.preventDefault();last.focus()}
   else if(!e.shiftKey&&(document.activeElement===last||!drawer.contains(document.activeElement))){e.preventDefault();first.focus()}
  }
  const resize=()=>{if(window.innerWidth>1024)setMobileNav(false)}
  window.addEventListener('keydown',keyboard);window.addEventListener('resize',resize)
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('keydown',keyboard);window.removeEventListener('resize',resize)}
 },[mobileNav])
 const loadWorkspace=useCallback(async()=>{
  if(!mounted.current)return
  const version=++requestVersion.current,valid=()=>mounted.current&&requestVersion.current===version
  setLoading(true);setWorkspaceState('loading');setWorkspaceError('')
  const [year,n]=businessDate.slice(0,7).split('-').map(Number),from=new Date(Date.UTC(year,n-1,1)).toISOString().slice(0,10),to=new Date(Date.UTC(year,n,1)).toISOString().slice(0,10)
  const allowed=(key:string)=>isCEO||adminPermissions[key]?.view===true
  const paginate=async<T,>(query:(first:number,last:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>)=>{
   const rows:T[]=[]
   for(let offset=0;;offset+=500){
    if(!valid())throw new Error('Stale workspace request')
    const {data,error}=await query(offset,offset+499)
    if(error)throw error
    rows.push(...(data??[]));if((data??[]).length<500)return rows
   }
  }
  type OrderMetric={total_amount:number;status:string}
  type ExpenseMetric={amount:number;payment_status:string;transfer_fee:number|null}
  const count=async(query:PromiseLike<{count:number|null;error:{message:string}|null}>)=>{const result=await query;if(result.error)throw result.error;return result.count??0}
  const jobs=await Promise.allSettled([
   !isCEO&&allowed('sales_orders')?paginate<OrderMetric>((a,b)=>supabase.from('orders').select('total_amount,status').gte('order_date',from).lt('order_date',to).order('id').range(a,b)):Promise.resolve(null),
   !isCEO&&allowed('expenses')?paginate<ExpenseMetric>((a,b)=>supabase.from('expenses').select('amount,payment_status,transfer_fee').gte('expense_date',from).lt('expense_date',to).order('id').range(a,b)):Promise.resolve(null),
   allowed('customers')?count(supabase.from('customers').select('id',{count:'exact',head:true})):Promise.resolve(null),
   allowed('vpn_subscriptions')?count(supabase.from('subscriptions').select('id',{count:'exact',head:true}).eq('status','ACTIVE').gte('expiry_date',businessDate).lte('start_date',businessDate)):Promise.resolve(null),
   allowed('products')?paginate<Product>((a,b)=>supabase.from('products').select('*').order('created_at',{ascending:false}).order('id').range(a,b)):Promise.resolve(null),
   allowed('products')?paginate<Price>((a,b)=>supabase.from('product_prices').select('*').eq('is_active',true).order('amount').order('id').range(a,b)):Promise.resolve(null)
  ] as const)
  if(!valid())return
  const [o,e,c,s,p,r]=jobs
  const orders=o.status==='fulfilled'&&o.value!==null?o.value.filter(row=>!['CANCELLED','DRAFT','VOIDED'].includes(row.status)):null
  setRevenue(orders?orders.reduce((sum,row)=>sum+Number(row.total_amount),0):null);setSalesCount(orders?.length??null)
  setExpenses(e.status==='fulfilled'&&e.value!==null?e.value.filter(row=>row.payment_status==='PAID').reduce((sum,row)=>sum+Number(row.amount)+(row.transfer_fee??EXPENSE_TRANSFER_FEE),0):null)
  setCustomers(c.status==='fulfilled'?c.value:null);setSubscriptions(s.status==='fulfilled'?s.value:null)
  setProducts(p.status==='fulfilled'?p.value??[]:[]);setPrices(r.status==='fulfilled'?r.value??[]:[])
  const failed=jobs.some(job=>job.status==='rejected')
  setWorkspaceError(failed?'Some workspace data could not be loaded. Unavailable values are shown as —. Refresh to retry.':'')
  setWorkspaceState(failed?'unavailable':'ready');setLastRefresh(new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Colombo'}));setLoading(false)
 },[businessDate,isCEO,adminPermissions])
 useEffect(()=>{void loadWorkspace()},[loadWorkspace])
 useEffect(()=>{const timer=window.setInterval(()=>setBusinessDate(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})),60000);return()=>window.clearInterval(timer)},[])
 useEffect(()=>{
  if(!isCEO)return
  const key=session.user.id+'-'+businessDate.slice(0,7);if(payrollSeen.current===key)return
  payrollSeen.current=key;let alive=true
  void supabase.functions.invoke('manage-admin',{body:{action:'sync_payroll'}}).then(({data,error})=>{if(!alive||!mounted.current)return;if(error||data?.error){setPayrollWarning(true);return}setPayrollWarning(false);if(Number(data?.created)>0){setPayrollRevision(x=>x+1);void loadWorkspace()}}).catch(()=>{if(alive&&mounted.current)setPayrollWarning(true)})
  return()=>{alive=false}
 },[isCEO,session.user.id,businessDate.slice(0,7)])
 const canCreateProduct=isCEO||adminPermissions.products?.create===true
 const canUpdateProduct=isCEO||adminPermissions.products?.update===true
 const filteredProducts=useMemo(()=>products.filter(p=>(p.name+' '+p.sku+' '+p.division).toLowerCase().includes(search.toLowerCase())),[products,search])
 const signOut=()=>{if(leave()){clearDirty();void onSignOut()}}
 const toggleProduct=async(product:Product)=>{
  if(!canUpdateProduct||productActionBusy)return
  if(!window.confirm(product.is_active?'Archive '+product.name+'? It will no longer be available for new sales.':'Restore '+product.name+' to the catalogue?'))return
  setProductActionBusy(product.id);setProductNotice('')
  try{const {error}=await supabase.from('products').update({is_active:!product.is_active}).eq('id',product.id).select('id').single();if(error)throw error;if(!mounted.current)return;setProductNotice(product.is_active?'Product archived.':'Product restored.');await loadWorkspace()}
  catch{if(mounted.current)setProductNotice('Product change could not be saved. Refresh and try again.')}
  finally{if(mounted.current)setProductActionBusy(null)}
 }
  const groups = [...new Set(visibleNavigation.map(item => item.group))]
  return <div className="app-shell" onChangeCapture={captureDirty} onInputCapture={captureDirty}>
    {mobileNav && <button className="mobile-scrim" onClick={closeDrawer} aria-label="Close menu" />}
    <aside ref={sidebarRef} id="workspace-sidebar" className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`} role={mobileNav?'dialog':undefined} aria-modal={mobileNav?true:undefined} aria-label="Workspace menu">
      <div className="sidebar-brand"><img className="brand-logo brand-logo-small" src="/vex.jpg" alt="VEXORA LABS" /><div><strong>VEXORA</strong><small>LABS · BUSINESS OS</small></div><button className="icon-btn close-nav" aria-label="Close navigation" onClick={closeDrawer}><X size={18}/></button></div>
      <div className="workspace-switch"><div className="workspace-icon"><BriefcaseBusiness size={16}/></div><div><b>VEXORA LABS</b><small>Primary workspace</small></div><ChevronDown size={15}/></div>
      <nav className="side-nav" aria-label="Workspace navigation">
        {groups.map(group => <div className="nav-group" key={group}><p>{group}</p>{visibleNavigation.filter(item => item.group === group).map(item => {
          const Icon = item.icon
          return <button key={item.label} className={`nav-item ${section === item.label ? 'active' : ''}`} aria-current={section===item.label?'page':undefined} onClick={() => { setSection(item.label) }}><Icon size={17}/><span>{item.label}</span>{item.label === 'VPN Subscriptions' && <i className="nav-count">{subscriptions}</i>}</button>
        })}</div>)}
      </nav>
      <div className="sidebar-bottom"><div className="secure-note"><ShieldCheck size={16}/><div><b>Secure workspace</b><small>Supabase protected</small></div></div><button className="profile-row" aria-label="Sign out of the workspace" title="Sign out" onClick={signOut}>{profile.avatar_path?<img className="avatar avatar-photo" src={profile.avatar_path} alt={profile.display_name}/>:<div className="avatar">{profile.display_name.slice(0,1).toUpperCase()}</div>}<div className="profile-meta"><b>{profile.display_name}</b><small>{isCEO ? 'SUPER ADMIN' : profile.role}</small></div><LogOut size={16}/></button></div>
    </aside>

    <main className="main-area" ref={mainRef} tabIndex={-1} inert={mobileNav}>
      <header className="topbar"><div className="top-left"><button ref={menuRef} className="icon-btn mobile-menu" aria-label="Open navigation" aria-controls="workspace-sidebar" aria-expanded={mobileNav} onClick={() => setMobileNav(true)}><Menu size={20}/></button><div className="crumb">Workspace <span>/</span> {section}</div><div className="business-date-chip"><CalendarDays size={15}/><span>{new Date(businessDate+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}</span></div></div><div className="top-actions"><div className={'live-status workspace-status workspace-'+workspaceState} role="status" title={lastRefresh?'Last checked at '+lastRefresh+' Colombo time':undefined}><i/> {workspaceState==='ready'?'DATA READY':workspaceState==='loading'?'LOADING':'CHECK DATA'}</div>{(isCEO || adminPermissions.vpn_subscriptions?.view===true) && <RenewalAlerts businessDate={businessDate} dismissalKey={session.user.id} compact onOpen={()=>{setSection('VPN Subscriptions')}}/>}{profile.avatar_path?<img className="top-avatar top-avatar-photo" src={profile.avatar_path} alt={profile.display_name}/>:<div className="top-avatar">{profile.display_name.slice(0,1).toUpperCase()}</div>}</div></header>
      <div className="page-content">{workspaceError&&<div className="workspace-data-warning panel" role="alert"><span>{workspaceError}</span><button type="button" className="secondary-btn compact" onClick={()=>void loadWorkspace()} disabled={loading}>Refresh</button></div>}
        {isCEO&&payrollWarning&&<div className="panel"><p className="muted">Monthly salary sync needs attention. <button className="secondary-btn compact" onClick={()=>{setPayrollWarning(false);setSection('Admin Management')}}>Open Admin Management</button></p></div>}
        {section === 'Overview' && (isCEO?<OwnerOverview refreshRevision={payrollRevision} today={businessDate} name={profile.display_name} customers={customers} subscriptions={subscriptions} onNewSale={()=>{if(setSection('Sales & Orders'))setOpenSale(true)}} onNewExpense={()=>{if(setSection('Expenses'))setOpenExpense(true)}} onAnalytics={()=>setSection('Analytics')} onFinance={()=>setSection('Finance')}/>:<Dashboard revenue={revenue} expenses={expenses} customers={customers} subscriptions={subscriptions} salesCount={salesCount} loading={loading} month={businessDate.slice(0,7)} onRefresh={loadWorkspace} unavailable={workspaceState==='unavailable'}/>) }
        {section === 'Products' && <section className="content-section"><div className="page-heading"><div><p className="eyebrow">CATALOGUE MANAGEMENT</p><h1>Products</h1><p className="muted">Manage your services, packages and selling prices.</p></div>{canCreateProduct && <button className="primary-btn" onClick={() => { setEditingProduct(null); setShowProduct(true) }}><Plus size={17}/> Add product</button>}</div><div className="toolbar"><div className="search-box"><Search size={16}/><input aria-label="Search products" placeholder="Search products…" value={search} onChange={e => setSearch(e.target.value)}/></div><span className="muted small-text">{loading?'Loading…':filteredProducts.length+' products'}</span></div>{productNotice&&<p role={productNotice.includes('could not')?'alert':'status'} className={productNotice.includes('could not')?'error-text':'success-text'}>{productNotice}</p>}<div className="table-card product-directory" tabIndex={0} role="region" aria-label="Products table"><table><thead><tr><th>PRODUCT</th><th>DIVISION</th><th>COST</th><th>SELLING PRICES</th><th>STATUS</th>{canUpdateProduct && <th>ACTIONS</th>}</tr></thead><tbody>{filteredProducts.map(product => <tr key={product.id}><td data-label="Product"><div className="product-name"><div className="table-icon"><Box size={16}/></div><div><b>{product.name}</b><small>{product.sku}</small></div></div></td><td data-label="Division"><span className="pill">{product.division}</span></td><td data-label="Cost">{product.unit_cost == null ? <span className="muted">Not set</span> : money(Number(product.unit_cost))}</td><td data-label="Selling prices"><div className="price-chips">{prices.filter(price => price.product_id === product.id).map(price => <span key={price.id}>{price.label}: <b>{money(Number(price.amount))}</b></span>)}</div></td><td data-label="Status"><span className={`status-pill ${product.is_active ? 'status-active' : 'status-muted'}`}>{product.is_active ? 'Active' : 'Inactive'}</span></td>{canUpdateProduct && <td data-label="Actions"><div className="row-actions"><button className="secondary-btn compact" onClick={() => { setEditingProduct(product); setShowProduct(true) }}>Edit</button><button className="secondary-btn compact" disabled={Boolean(productActionBusy)} onClick={()=>void toggleProduct(product)}>{product.is_active ? 'Archive' : 'Restore'}</button></div></td>}</tr>)}</tbody></table>{filteredProducts.length === 0 && <div className="empty-state">{loading?'Loading products…':workspaceError?'Products unavailable. Refresh to retry.':search.trim()?'No products match this search.':'No products recorded.'}</div>}</div></section>}
        {section === 'Sales & Orders' && <SalesView isSuperAdmin={isCEO} initialOpen={openSale} canImportVpn={isCEO || adminPermissions.vpn_subscriptions?.create === true} canCreate={isCEO || adminPermissions.sales_orders?.create === true} onSaved={loadWorkspace}/>}
        {section === 'Customers' && <CustomersView showAttribution={isCEO} canCreate={isCEO || adminPermissions.customers?.create===true}/>}
        {section === 'Canva Customers' && <CanvaCustomersView/>}
        {section === 'VPN Subscriptions' && <VpnImportView businessDate={businessDate} canImport={isCEO || adminPermissions.vpn_subscriptions?.create === true}/>}
        {section === 'Finance' && <FinanceView refreshRevision={payrollRevision} businessDate={businessDate}/>}
        {section === 'Expenses' && <ExpensesView isSuperAdmin={isCEO} initialOpen={openExpense} canCreate={isCEO || adminPermissions.expenses?.create === true} onSaved={loadWorkspace}/>}
        {section === 'Analytics' && (analyticsAccess?<AnalyticsView/>:<section className="content-section"><div className="page-heading"><h1>Analytics</h1></div><div className="panel"><h2>Full-report access is required</h2><p className="muted">This report combines sales, costs, finance, customers, catalog and subscription data. Ask a Super Admin to grant the relevant read permissions. Partial results are not shown as zero.</p></div></section>)}
        {section === 'Growth' && (isCEO || adminPermissions.finance?.view === true) && <section className="content-section finance-workspace"><div className="page-heading"><div><p className="eyebrow">BUSINESS PERFORMANCE</p><h1>Growth</h1><p className="muted">Track your whole business, month by month, and explore a future run-rate estimate.</p></div></div><FinanceGrowthTrend businessDate={businessDate}/></section>}
        {section === 'Activity Log' && isCEO && <ActivityLogView/>}
        {section === 'Staff Performance' && isCEO && <StaffPerformanceView businessDate={businessDate}/>}
        {section === 'System Health' && isCEO && <SystemHealthView/>}
        {section === 'Settings' && isCEO && <SettingsView/>}
        {section === 'Chat' && <TeamChatView key={session.user.id} userId={session.user.id} openThread={chatTarget}/>}
        {section === 'Admin Management' && isCEO && <AdminManagementView onExpenses={()=>setSection('Expenses')} onActivity={()=>setSection('Activity Log')}/>}
      </div>
    </main>
    <TeamChatNotifier key={session.user.id} userId={session.user.id} onOpen={(thread)=>{if(setSection('Chat'))setChatTarget(thread===undefined?null:{thread,version:Date.now()})}}/>
    {showProduct && (canCreateProduct || canUpdateProduct) && <ProductModal product={editingProduct} existingPrices={prices.filter(p => p.product_id === editingProduct?.id)} onClose={() => setShowProduct(false)} onSaved={() => { setShowProduct(false); setEditingProduct(null); void loadWorkspace() }}/>}
  </div>
}

function Dashboard({revenue,expenses,customers,subscriptions,salesCount,loading,month,onRefresh,unavailable}:{revenue:number|null;expenses:number|null;customers:number|null;subscriptions:number|null;salesCount:number|null;loading:boolean;month:string;onRefresh:()=>Promise<void>;unavailable:boolean}){
 const value=(n:number|null)=>loading||n===null?'—':money(n)
 const count=(n:number|null)=>loading||n===null?'—':n.toLocaleString()
 const cards=[
  {label:'Booked sales',value:value(revenue),sub:salesCount===null?'Not available':count(salesCount)+' recorded orders',icon:CircleDollarSign,tone:'red'},
  {label:'Paid expenses',value:value(expenses),sub:'Recorded payments including fees',icon:Wallet,tone:'orange'},
  {label:'Customer records',value:count(customers),sub:'Total accessible records',icon:Users,tone:'blue'},
  {label:'Active VPN subscriptions',value:count(subscriptions),sub:'Active on business date',icon:Wifi,tone:'green'}
 ]
 return <section className="content-section">
  <div className="page-heading"><div><p className="eyebrow">BUSINESS OVERVIEW</p><h1>Good to see you.</h1><p className="muted">Current figures available to your workspace role.</p></div><button className="secondary-btn" disabled={loading} onClick={()=>void onRefresh()}><Activity size={16}/>{loading?'Refreshing…':'Refresh data'}</button></div>
  <div className="analytics-filter panel month-toolbar"><span><b>Reporting month</b> · {new Date(month+'-01T00:00:00').toLocaleDateString('en',{month:'long',year:'numeric'})}</span><span className="muted">Sri Lanka business calendar · LKR</span></div>
  {loading&&<p role="status" className="muted">Loading workspace metrics…</p>}
  {unavailable&&<p role="status" className="muted">Some values are unavailable. Refresh to retry.</p>}
  <div className="metrics-grid">{cards.map(card=>{const Icon=card.icon;return <div className="metric-card" key={card.label}><div className="metric-top"><span>{card.label}</span><div className={`metric-icon ${card.tone}`}><Icon size={18}/></div></div><strong>{card.value}</strong><small>{card.sub}</small></div>})}</div>
  <div className="panel chart-panel"><div className="panel-heading"><div><h2>Recorded sales and paid costs</h2><p className="muted">Booked sales and actual expense payments are different bases; this comparison is not profit.</p></div><span className="pill">{month}</span></div><div className="chart-summary"><div><small>Booked sales</small><b>{value(revenue)}</b></div><div><small>Paid expenses</small><b>{value(expenses)}</b></div></div>
  {loading||revenue===null||expenses===null?<p className="muted">{loading?'Loading chart…':'Complete sales and expense data is required for this comparison.'}</p>:<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{name:'Booked sales',amount:revenue},{name:'Paid expenses',amount:expenses}]} margin={{top:8,right:12,left:0,bottom:0}}><CartesianGrid stroke="#28282f" vertical={false}/><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:'#aeb5c5',fontSize:12}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#aeb5c5',fontSize:11}} tickFormatter={v=>v>=1000?`${v/1000}k`:String(v)}/><Tooltip contentStyle={{background:'#19191f',border:'1px solid #34343d',borderRadius:12}} formatter={x=>money(Number(x))}/><Bar dataKey="amount" fill="#00d8ee" radius={[6,6,0,0]} maxBarSize={48} isAnimationActive={false}/></BarChart></ResponsiveContainer></div>}</div>
  <div className="bottom-note"><ShieldCheck size={16}/><span>Unavailable values are not zero. Booked sales do not represent cash received, and paid expenses do not represent all accrued costs.</span></div>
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
