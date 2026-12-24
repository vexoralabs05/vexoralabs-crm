import { useEffect,useMemo,useState } from 'react'
import { Activity,CalendarDays,RefreshCw,ShieldCheck,Trophy,Users } from 'lucide-react'
import { CartesianGrid,Legend,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import { dayInColombo } from './analyticsMetrics'
import './staff-performance.css'
type StaffMonth={month_key:string;actor_id:string|null;display_name:string;total_events:number;new_entries:number;customers_created:number;orders_created:number;expenses_created:number;subscriptions_created:number;products_created:number}
const fields=['total_events','new_entries','customers_created','orders_created','expenses_created','subscriptions_created','products_created'] as const
type Field=typeof fields[number]
type ActorTotal={key:string;name:string;known:boolean}&Record<Field,number>
type Metric='total_events'|'new_entries'
const UNKNOWN='UNKNOWN'
const count=(n:unknown)=>{const v=Number(n);return Number.isFinite(v)&&v>=0?Math.floor(v):0}
const shift=(month:string,n:number)=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7)}
const monthLabel=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en',{month:'short',year:'2-digit',timeZone:'UTC'})
const span=(from:string,to:string)=>(Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5,7))-Number(from.slice(5,7))+1
const colors=['#76a7ff','#55c99b','#f4b568','#ed646d','#a98dff','#42cad6','#e88dcc','#a4aebd']
const initial=(key:string,name:string,known:boolean):ActorTotal=>({key,name,known,total_events:0,new_entries:0,customers_created:0,orders_created:0,expenses_created:0,subscriptions_created:0,products_created:0})
export function staffAggregate(rows:StaffMonth[],from:string,to:string){
 const actors=new Map<string,ActorTotal>(),byMonth=new Map<string,Map<string,ActorTotal>>()
 const selected=rows.filter(x=>x.month_key>=from&&x.month_key<=to)
 for(const row of selected){
  const key=row.actor_id||UNKNOWN
  const name=row.actor_id?(row.display_name||'Unknown account'):'Unknown actor'
  const known=Boolean(row.actor_id)
  const actor=actors.get(key)??initial(key,name,known)
  const month=byMonth.get(row.month_key)??new Map<string,ActorTotal>()
  const line=month.get(key)??initial(key,name,known)
  for(const field of fields){const n=count(row[field]);actor[field]+=n;line[field]+=n}
  actors.set(key,actor);month.set(key,line);byMonth.set(row.month_key,month)
 }
 const totals=[...actors.values()]
 const real=totals.filter(x=>x.known)
 const rank=(metric:Metric)=>[...real].filter(x=>x[metric]>0).sort((a,b)=>b[metric]-a[metric]||a.name.localeCompare(b.name))[0]
 return {totals,byMonth,leaderEvents:rank('total_events'),leaderEntries:rank('new_entries'),totalEvents:totals.reduce((s,x)=>s+x.total_events,0),totalEntries:totals.reduce((s,x)=>s+x.new_entries,0),knownCount:real.length,recordedMonths:byMonth.size,unknown:actors.get(UNKNOWN)}
}
export default function StaffPerformanceView({businessDate}:{businessDate?:string}){
 const today=/^\d{4}-\d{2}-\d{2}$/.test(businessDate??'')?businessDate!:dayInColombo(new Date())
 const current=today.slice(0,7),earliest=shift(current,-59)
 const [from,setFrom]=useState(shift(current,-11)),[to,setTo]=useState(current)
 const [rows,setRows]=useState<StaffMonth[]>([]),[loadedStart,setLoadedStart]=useState(''),[loadedCurrent,setLoadedCurrent]=useState('')
 const [busy,setBusy]=useState(true),[error,setError]=useState(''),[version,refresh]=useState(0)
 const [actor,setActor]=useState('ALL'),[metric,setMetric]=useState<Metric>('total_events')
 const valid=Boolean(from&&to&&from<=to&&from>=earliest&&to<=current)
 const months=valid?span(from,current):12
 useEffect(()=>{
  if(!valid)return
  let active=true;setBusy(true);setError('')
  void(async()=>{try{
   // This aggregate RPC itself is CEO-only. Never fetch raw staff activity or customer details.
   const {data,error}=await supabase.rpc('crm_staff_performance',{p_months:months})
   if(error)throw new Error(error.message)
   if(!Array.isArray(data))throw new Error('Staff performance returned an unexpected response.')
   if(active){setRows(data as StaffMonth[]);setLoadedStart(from);setLoadedCurrent(current)}
  }catch(e){if(active){setError(e instanceof Error?e.message:'Could not load staff performance.');setRows([]);setLoadedStart('')}}
  finally{if(active)setBusy(false)}})()
  return()=>{active=false}
 },[from,current,months,valid,version])
 const report=useMemo(()=>staffAggregate(rows,from,to),[rows,from,to])
 const people=useMemo(()=>[...report.totals].sort((a,b)=>b[metric]-a[metric]||a.name.localeCompare(b.name)),[report,metric])
 const availableActor=actor==='ALL'||people.some(x=>x.key===actor)?actor:'ALL'
 const chartActors=availableActor==='ALL'?people.filter(x=>x.known).slice(0,8):people.filter(x=>x.key===availableActor)
 const actorNames=new Map<string,number>()
 const legends=chartActors.map((x,i)=>{const duplicate=actorNames.get(x.name)??0;actorNames.set(x.name,duplicate+1);return {key:x.key,label:duplicate?x.name+' ('+(duplicate+1)+')':x.name,name:'series'+i,color:colors[i%colors.length]}})
 const series=useMemo(()=>{
  if(!valid)return []
  const result:Record<string,string|number|null>[]=[]
  for(let month=from;month<=to;month=shift(month,1)){
   const entry:Record<string,string|number|null>={month:monthLabel(month)+(month===current?' MTD':'')}
   for(const s of legends)entry[s.name]=report.byMonth.get(month)?.get(s.key)?.[metric]??null
   result.push(entry)
  }
  return result
 },[report,from,to,current,valid,metric,availableActor])
 const ready=valid&&!busy&&!error&&loadedStart===from&&loadedCurrent===current
 const ranked=availableActor==='ALL'?people:people.filter(x=>x.key===availableActor)
 const setRange=(n:number)=>{setFrom(shift(current,-n+1));setTo(current)}
 return <section className="content-section staff-performance"><div className="page-heading"><div><p className="eyebrow">SUPER ADMIN · RECORDED WORKSPACE ACTIVITY</p><h1>Staff performance</h1><p className="muted">Recorded actions and actual primary business entries by actor and month. This is not a productivity or hours-worked score.</p></div><button className="secondary-btn" onClick={()=>refresh(x=>x+1)} disabled={busy}><RefreshCw size={15}/> Refresh</button></div>
 <div className="panel staff-filters"><div className="staff-perf-presets">{[3,6,12,24,60].map(n=><button key={n} className={'secondary-btn '+(from===shift(current,-n+1)&&to===current?'staff-selected':'')} onClick={()=>setRange(n)} aria-pressed={from===shift(current,-n+1)&&to===current}>{n===60?'Up to 5 years':n+' months'}</button>)}</div><div className="staff-dates"><label><CalendarDays size={15}/> From<input type="month" value={from} min={earliest} max={to||current} onChange={e=>setFrom(e.target.value)}/></label><label>Through<input type="month" value={to} min={from||earliest} max={current} onChange={e=>setTo(e.target.value)}/></label></div><p className="muted">Sri Lanka calendar · current month through today · historical data exists only from available audit logging.</p></div>
 {!valid&&<p className="error-text" role="alert">Choose an ordered month range within the last 60 months.</p>}{busy&&valid&&<div className="empty-state" role="status">Loading restricted aggregate report…</div>}{error&&<p className="error-text" role="alert">{error}</p>}
 {ready&&<>
 <div className="staff-metric-grid"><div className="panel"><Activity size={19}/><small>Recorded actions</small><strong>{report.totalEvents.toLocaleString()}</strong><span>Includes all recorded audit operations</span></div><div className="panel"><Users size={19}/><small>Primary new business entries</small><strong>{report.totalEntries.toLocaleString()}</strong><span>Created customers, orders, expenses, subscriptions, products</span></div><div className="panel"><Trophy size={19}/><small>Most recorded activity</small><strong>{report.leaderEvents?.name??'No known actor'}</strong><span>{report.leaderEvents?report.leaderEvents.total_events.toLocaleString()+' recorded events':'No positive attributable count'}</span></div><div className="panel"><Trophy size={19}/><small>Most new business entries</small><strong>{report.leaderEntries?.name??'No known actor'}</strong><span>{report.leaderEntries?report.leaderEntries.new_entries.toLocaleString()+' new entries':'No positive attributable count'}</span></div></div>
 <div className="panel staff-trend"><div className="panel-heading"><div><h2>Monthly recorded activity by admin</h2><p className="muted">Choose an employee or view the eight highest recorded counts. Unknown identities are selectable separately.</p></div></div><div className="staff-chart-controls"><label>Actor<select value={availableActor} onChange={e=>setActor(e.target.value)}><option value="ALL">Top recorded actors (up to eight)</option>{people.map(x=><option key={x.key} value={x.key}>{x.name}</option>)}</select></label><label>Metric<select value={metric} onChange={e=>setMetric(e.target.value as Metric)}><option value="total_events">Recorded actions</option><option value="new_entries">New business entries</option></select></label></div>
 {series.some(x=>legends.some(s=>x[s.name]!==null))?<div className="staff-chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={series}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month" tick={{fontSize:11,fill:'#b5bed1'}} minTickGap={20}/><YAxis width={44} tick={{fontSize:11,fill:'#b5bed1'}} allowDecimals={false}/><Tooltip contentStyle={{background:'#19191f',border:'1px solid #383840',borderRadius:9,fontSize:12}}/><Legend iconType="circle" wrapperStyle={{fontSize:12}}/>{legends.map(s=><Line key={s.key} name={s.label} dataKey={s.name} stroke={s.color} strokeWidth={2} dot={{r:3}} connectNulls={false}/>)}</LineChart></ResponsiveContainer></div>:<div className="empty-state">No recorded aggregates for this selection.</div>}
 <p className="muted staff-note">Gaps indicate no available monthly aggregate for that actor. They do not establish inactivity. Current month is month-to-date; no growth score is inferred.</p></div>
 <div className="panel staff-perf-table"><div className="panel-heading"><div><h2>Employee entry breakdown</h2><p className="muted">Actual recorded counts · {report.knownCount} attributable accounts · {report.recordedMonths} of {span(from,to)} months have recorded events</p></div></div><div role="region" aria-label="Employee performance counts" tabIndex={0}><table><thead><tr><th>Recorded actor</th><th>Actions</th><th>New entries</th><th>Customers</th><th>Orders</th><th>Expenses</th><th>Subscriptions</th><th>Products</th></tr></thead><tbody>{ranked.map(x=><tr key={x.key}><td><b>{x.name}</b>{!x.known&&<small> · excluded from rankings</small>}</td>{fields.map(field=><td key={field}>{x[field].toLocaleString()}</td>)}</tr>)}</tbody></table>{!ranked.length&&<div className="empty-state">No recorded staff counts in the selected months.</div>}</div></div>
 <div className="bottom-note"><ShieldCheck size={17}/><span>CEO-only aggregate data. Counts measure recorded events, not hours worked, performance quality, sales value or causal growth. Primary new entries count inserts of customers, orders, expenses, subscriptions and products, not duplicate RPC operations or secondary payment/order-item records. Older raw audit details may be retained only within the configured recent-history limit; aggregate history is retained separately from raw logs. Unknown actors never receive leaderboard credit.</span></div>
 </>}
 </section>
}
