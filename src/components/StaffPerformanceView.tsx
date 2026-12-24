import { useEffect,useMemo,useState } from 'react'
import { Activity,CalendarDays,RefreshCw,ShieldCheck,Trophy,Users } from 'lucide-react'
import { CartesianGrid,Legend,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts'
import { supabase } from '../lib/supabase'
import {BusinessPeriodPicker,useBusinessPeriod} from './BusinessPeriod'
import './staff-performance.css'
import {dailyCoverage,dailyBucketTracked,validStaffPeriod,periodSpan,shiftDay,resolveStaffPeriod,type StaffMode,type StaffRange} from './staffPerformancePeriods'
type StaffMonth={month_key:string;actor_id:string|null;display_name:string;total_events:number;new_entries:number;customers_created:number;orders_created:number;expenses_created:number;subscriptions_created:number;products_created:number}
const fields=['total_events','new_entries','customers_created','orders_created','expenses_created','subscriptions_created','products_created'] as const
type Field=typeof fields[number]
type ActorTotal={key:string;name:string;known:boolean}&Record<Field,number>
type Metric='total_events'|'new_entries'
const UNKNOWN='UNKNOWN'
const count=(n:unknown)=>{const v=Number(n);return Number.isFinite(v)&&v>=0?Math.floor(v):0}
const shift=(month:string,n:number)=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7)}
const monthLabel=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en',{month:'short',year:'2-digit',timeZone:'UTC'})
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
type DailyResult={coverage_started_at:string;first_tracked_day:string;business_today:string;rows:(Omit<StaffMonth,'month_key'>&{day_key:string})[]}
const modes:StaffMode[]=['Today','Daily','Monthly','Custom']
const dayLabel=(day:string)=>new Date(day+'T00:00:00Z').toLocaleDateString('en',{day:'numeric',month:'short',timeZone:'UTC'})
export default function StaffPerformanceView(_props:{businessDate?:string}){
 const scope=useBusinessPeriod(),today=scope.today,current=scope.currentMonth,earliest=shift(current,-59)
 const [mode,setMode]=useState<StaffMode>('Daily')
 const [monthlyRange,setMonthlyRange]=useState<StaffRange|null>(null)
 const [customRange,setCustomRange]=useState<StaffRange|null>(null)
 const monthly=mode==='Monthly'
 const {from,to}=resolveStaffPeriod(scope,mode,monthlyRange,customRange)
 const chooseMode=(next:StaffMode)=>{
  if(next==='Custom'&&!customRange)setCustomRange({from:scope.start,to:scope.through})
  setMode(next);setActor('ALL')
 }
 const [rows,setRows]=useState<StaffMonth[]>([]),[loadedKey,setLoadedKey]=useState('')
 const [coverage,setCoverage]=useState<DailyResult|null>(null)
 const [busy,setBusy]=useState(true),[error,setError]=useState(''),[version,refresh]=useState(0)
 const [actor,setActor]=useState('ALL'),[metric,setMetric]=useState<Metric>('total_events')
 const valid=validStaffPeriod(from,to,today,monthly)
 const requestKey=mode+'|'+from+'|'+to+'|'+today+'|'+version
 useEffect(()=>{
  if(!valid){setBusy(false);return}
  let active=true;setBusy(true);setError('')
  void(async()=>{try{
   if(monthly){
    const {data,error}=await supabase.rpc('crm_staff_performance',{p_months:periodSpan(from,current,true)})
    if(error)throw error
    if(!Array.isArray(data))throw new Error('Unexpected monthly response.')
    if(active){setRows(data as StaffMonth[]);setCoverage(null);setLoadedKey(requestKey)}
   }else{
    const {data,error}=await supabase.rpc('crm_staff_performance_daily',{p_from:from,p_to:to})
    if(error)throw error
    const result=data as unknown as DailyResult
    if(!result||!Array.isArray(result.rows)||typeof result.coverage_started_at!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(result.first_tracked_day??'')||!/^\d{4}-\d{2}-\d{2}$/.test(result.business_today??''))throw new Error('Unexpected daily response.')
    if(active){setRows(result.rows.map(({day_key,...row})=>({...row,month_key:day_key})));setCoverage(result);setLoadedKey(requestKey)}
   }
  }catch{if(active){setError('Could not load the protected staff performance report. Refresh to retry.');setRows([]);setCoverage(null);setLoadedKey('')}}
  finally{if(active)setBusy(false)}})()
  return()=>{active=false}
 },[requestKey,valid])
 const report=useMemo(()=>staffAggregate(rows,from,to),[rows,from,to])
 const people=useMemo(()=>[...report.totals].sort((a,b)=>b[metric]-a[metric]||a.name.localeCompare(b.name)),[report,metric])
 const availableActor=actor==='ALL'||people.some(x=>x.key===actor)?actor:'ALL'
 const chartActors=availableActor==='ALL'?people.filter(x=>x.known).slice(0,8):people.filter(x=>x.key===availableActor)
 const actorNames=new Map<string,number>()
 const legends=chartActors.map((x,i)=>{const duplicate=actorNames.get(x.name)??0;actorNames.set(x.name,duplicate+1);return {key:x.key,label:duplicate?x.name+' ('+(duplicate+1)+')':x.name,name:'series'+i,color:colors[i%colors.length]}})
 const ready=valid&&!busy&&!error&&loadedKey===requestKey
 const status=!monthly&&coverage?dailyCoverage(from,to,coverage.first_tracked_day,coverage.business_today):null
 const hasCoverage=monthly?report.recordedMonths>0:Boolean(status?.available)
 const series=useMemo(()=>{
  if(!valid||!ready)return []
  const result:Record<string,string|number|null>[]=[]
  for(let key=from;key<=to;key=monthly?shift(key,1):shiftDay(key,1)){
   const tracked=monthly?report.byMonth.has(key):Boolean(coverage&&dailyBucketTracked(key,coverage.first_tracked_day,coverage.business_today))
   const partial=!monthly&&coverage&&(key===coverage.first_tracked_day||key===coverage.business_today)
   const entry:Record<string,string|number|null>={period:monthly?monthLabel(key)+(key===current?' MTD':''):dayLabel(key)+(partial?' *':'')}
   for(const s of legends)entry[s.name]=report.byMonth.get(key)?.get(s.key)?.[metric]??(!monthly&&tracked?0:null)
   result.push(entry)
  }
  return result
 },[report,from,to,current,monthly,valid,ready,metric,availableActor,coverage])
 const ranked=availableActor==='ALL'?people:people.filter(x=>x.key===availableActor)
 const setRange=(n:number)=>setMonthlyRange({from:[earliest,shift(scope.month,-n+1)].sort()[1],to:scope.month})
 const coverageLabel=coverage?new Date(coverage.coverage_started_at).toLocaleString('en-GB',{timeZone:'Asia/Colombo',dateStyle:'medium',timeStyle:'short'}):''
 const measure=(value:number)=>hasCoverage?value.toLocaleString():'—'
 return <section className="content-section staff-performance"><div className="page-heading"><div><p className="eyebrow">SUPER ADMIN · RECORDED WORKSPACE ACTIVITY</p><h1>Staff performance</h1><p className="muted">Recorded actions and primary business entries by actor. These counts do not measure productivity, quality or hours worked.</p></div><button className="secondary-btn" onClick={()=>refresh(x=>x+1)} disabled={busy}><RefreshCw size={15}/> Refresh</button></div>
 <div className="panel staff-filters"><div className="staff-perf-presets" role="group" aria-label="Reporting period">{modes.map(m=><button key={m} type="button" className={'secondary-btn '+(mode===m?'staff-selected':'')} onClick={()=>chooseMode(m)} aria-pressed={mode===m}>{m}</button>)}</div>
 {mode==='Today'&&<p className="muted"><CalendarDays size={15}/> {dayLabel(today)} · Sri Lanka time · through now</p>}
 {mode==='Daily'&&<BusinessPeriodPicker label="Month by day"/>}
 {monthly&&<><div className="staff-perf-presets"><button className={'secondary-btn '+(!monthlyRange?'staff-selected':'')} type="button" aria-pressed={!monthlyRange} onClick={()=>setMonthlyRange(null)}>Shared month</button><button className={'secondary-btn '+(monthlyRange?'staff-selected':'')} type="button" aria-pressed={Boolean(monthlyRange)} onClick={()=>setMonthlyRange({from,to})}>Custom months</button>{[3,6,12,60].map(n=><button key={n} type="button" className="secondary-btn compact" onClick={()=>setRange(n)}>{n===60?'Up to 5 years':n+' months'}</button>)}</div>{!monthlyRange?<BusinessPeriodPicker label="Reporting month"/>:<div className="staff-dates"><label>From<input type="month" value={from} min={earliest} max={to||current} onChange={e=>setMonthlyRange({from:e.target.value,to})}/></label><label>Through<input type="month" value={to} min={from||earliest} max={current} onChange={e=>setMonthlyRange({from,to:e.target.value})}/></label></div>}{monthlyRange&&<p className="muted small-text">Pinned custom month range · independent of the shared reporting month. Select Shared month to resume.</p>}</>}
 {mode==='Custom'&&<><div className="staff-dates"><label><CalendarDays size={15}/> From<input type="date" value={from} max={to||today} onChange={e=>setCustomRange({from:e.target.value,to})}/></label><label>Through<input type="date" value={to} min={from} max={today} onChange={e=>setCustomRange({from,to:e.target.value})}/></label></div><p className="muted small-text">Custom dates are independent of the shared reporting month.</p></>}
 <p className="muted">Sri Lanka calendar · {monthly?'Monthly historical totals are preserved independently; current month is month-to-date.':'Daily records are captured prospectively. Older daily history cannot be reconstructed from retained audit logs.'}</p></div>
 {!valid&&<p className="error-text" role="alert">{monthly?'Choose an ordered month range within the last 60 months.':'Choose an ordered date range through today, no more than 366 days.'}</p>}{busy&&valid&&<div className="empty-state" role="status">Loading restricted aggregate report…</div>}{error&&valid&&<p className="error-text" role="alert">{error}</p>}
 {ready&&<>
 {!monthly&&coverage&&<div className="panel staff-note" role="status"><b>Daily coverage began {coverageLabel} (Colombo time).</b><p className="muted">{!status?.available?'No daily history is available for these dates. Select a tracked date or use Monthly for preserved historical totals.':status.partial?'Counts cover the tracked portion only. The first captured day and today are partial; dates before coverage are unavailable.':'All selected calendar days are within the daily tracking period.'}</p></div>}
 {monthly&&!hasCoverage&&<div className="panel" role="status">No preserved monthly aggregates are available in this selection. This does not establish inactivity.</div>}
 <div className="staff-metric-grid"><div className="panel"><Activity size={19}/><small>Recorded actions</small><strong>{measure(report.totalEvents)}</strong><span>{hasCoverage?'All recorded audit operations':'Unavailable for selected period'}</span></div><div className="panel"><Users size={19}/><small>Primary new business entries</small><strong>{measure(report.totalEntries)}</strong><span>Created customers, orders, expenses, subscriptions, products</span></div><div className="panel"><Trophy size={19}/><small>Most recorded activity</small><strong>{hasCoverage?(report.leaderEvents?.name??'No known actor'):'—'}</strong><span>{report.leaderEvents?report.leaderEvents.total_events.toLocaleString()+' recorded events':'No positive attributable count'}</span></div><div className="panel"><Trophy size={19}/><small>Most new business entries</small><strong>{hasCoverage?(report.leaderEntries?.name??'No known actor'):'—'}</strong><span>{report.leaderEntries?report.leaderEntries.new_entries.toLocaleString()+' new entries':'No positive attributable count'}</span></div></div>
 <div className="panel staff-trend"><div className="panel-heading"><div><h2>{monthly?'Monthly':'Daily'} recorded activity by admin</h2><p className="muted">Choose an actor or view the eight highest recorded counts. Unknown identities are excluded from rankings.</p></div></div><div className="staff-chart-controls"><label>Actor<select value={availableActor} onChange={e=>setActor(e.target.value)}><option value="ALL">Top recorded actors (up to eight)</option>{people.map(x=><option key={x.key} value={x.key}>{x.name}</option>)}</select></label><label>Metric<select value={metric} onChange={e=>setMetric(e.target.value as Metric)}><option value="total_events">Recorded actions</option><option value="new_entries">New business entries</option></select></label></div>
 {hasCoverage&&series.some(x=>legends.some(s=>x[s.name]!==null))?<div className="staff-chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={series}><CartesianGrid stroke="#303039" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="period" tick={{fontSize:11,fill:'#b5bed1'}} minTickGap={20}/><YAxis width={44} tick={{fontSize:11,fill:'#b5bed1'}} allowDecimals={false}/><Tooltip contentStyle={{background:'#19191f',border:'1px solid #383840',borderRadius:9,fontSize:12}}/><Legend iconType="circle" wrapperStyle={{fontSize:12}}/>{legends.map(s=><Line key={s.key} name={s.label} dataKey={s.name} stroke={s.color} strokeWidth={2} dot={{r:3}} connectNulls={false}/>)}</LineChart></ResponsiveContainer></div>:<div className="empty-state">{hasCoverage?'No attributable recorded events for this selection.':'No aggregate history available for this selection.'}</div>}
 <p className="muted staff-note">{monthly?'Gaps indicate no available monthly aggregate; they do not establish inactivity.':'* Partial day. Dates before daily coverage are gaps, not zeros. Within coverage, zero means no recorded events for that actor, not proof of inactivity.'}</p></div>
 <div className="panel staff-perf-table"><div className="panel-heading"><div><h2>Employee entry breakdown</h2><p className="muted">Recorded counts · {report.knownCount} attributable accounts · {monthly?report.recordedMonths+' of '+periodSpan(from,to,true)+' months have recorded events':status?.trackedDays+' of '+periodSpan(from,to,false)+' selected days tracked'}</p></div></div><div role="region" aria-label="Employee performance counts" tabIndex={0}><table><thead><tr><th>Recorded actor</th><th>Actions</th><th>New entries</th><th>Customers</th><th>Orders</th><th>Expenses</th><th>Subscriptions</th><th>Products</th></tr></thead><tbody>{hasCoverage&&ranked.map(x=><tr key={x.key}><td><b>{x.name}</b>{!x.known&&<small> · excluded from rankings</small>}</td>{fields.map(field=><td key={field}>{x[field].toLocaleString()}</td>)}</tr>)}</tbody></table>{(!hasCoverage||!ranked.length)&&<div className="empty-state">{hasCoverage?'No recorded staff counts in the selected tracked period.':'No staff counts available for this period.'}</div>}</div></div>
 <div className="bottom-note"><ShieldCheck size={17}/><span>CEO-only aggregate data. Counts measure recorded events, not hours worked, performance quality, sales value or causal growth. Primary entries count inserts of customers, orders, expenses, subscriptions and products, not duplicate RPC operations or secondary payment/order-item records. Recent raw audit details remain limited to 50; aggregate history is retained separately. Unknown actors do not receive leaderboard credit.</span></div>
 </>}
 </section>
}
