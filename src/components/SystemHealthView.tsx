import { useEffect,useRef,useState } from 'react'
import { Activity,AlertTriangle,Database,Gauge,HardDrive,MemoryStick,RefreshCw,ShieldCheck,Server,Wifi } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './system-health.css'
type Resource={usedBytes:number|null;totalBytes:number|null;percent:number|null}
type CpuSample={totalSeconds:number;idleSeconds:number;observedAt:string;coreCount:number}
type ConnectionMetric={used:number|null;max:number|null;percent:number|null}
type Sample={status:'healthy'|'warning'|'critical'|'unavailable';observedAt:string|null;checkedAt:string;metricsAvailable:boolean;stale:boolean;cpuPercent:number|null;cpuSample:CpuSample|null;memory:Resource;disk:Resource;databaseBytes:number|null;connections:ConnectionMetric;apiLatencyMs:number|null;apiReachable?:boolean|null;databaseReachable?:boolean|null;warnings:{severity:'warning'|'critical'|'info';message:string}[]}
const num=(x:unknown):number|null=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null
const pct=(x:unknown):number|null=>{const n=num(x);return n!==null&&n<=100?n:null}
const timestamp=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null
const dict=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{}
const booleanState=(x:unknown)=>typeof x==='boolean'?x:null
export function parseHealthSample(value:unknown):Sample {
 const x=dict(value)
 if(!['healthy','warning','critical','unavailable'].includes(String(x.status))||!timestamp(x.checkedAt))throw new Error('Invalid health response')
 const resource=(v:unknown):Resource=>{const item=dict(v);return {usedBytes:num(item.usedBytes),totalBytes:num(item.totalBytes),percent:pct(item.percent)}}
 const conn=dict(x.connections)
 const cpu=dict(x.cpuSample),total=num(cpu.totalSeconds),idle=num(cpu.idleSeconds),cpuAt=timestamp(cpu.observedAt),coreCount=num(cpu.coreCount)
 const cpuSample=total!==null&&idle!==null&&idle<=total&&cpuAt&&coreCount!==null&&Number.isInteger(coreCount)&&coreCount>0?{totalSeconds:total,idleSeconds:idle,observedAt:cpuAt,coreCount}:null
 return {status:x.status as Sample['status'],observedAt:timestamp(x.observedAt),checkedAt:timestamp(x.checkedAt)!,metricsAvailable:x.metricsAvailable===true,stale:x.stale===true,cpuPercent:pct(x.cpuPercent),cpuSample,memory:resource(x.memory),disk:resource(x.disk),databaseBytes:num(x.databaseBytes),connections:{used:num(conn.used),max:num(conn.max),percent:pct(conn.percent)},apiLatencyMs:num(x.apiLatencyMs),apiReachable:booleanState(x.apiReachable),databaseReachable:booleanState(x.databaseReachable),warnings:Array.isArray(x.warnings)?x.warnings.flatMap(v=>{const y=dict(v);return ['warning','critical','info'].includes(String(y.severity))&&typeof y.message==='string'?[{severity:y.severity as 'warning'|'critical'|'info',message:y.message.slice(0,400)}]:[]}):[]}
}
export const resourceLevel=(n:number|null):'unavailable'|'healthy'|'warning'|'critical'=>n===null?'unavailable':n>=95?'critical':n>=80?'warning':'healthy'
const label=(level:string)=>({healthy:'Normal',warning:'Warning',critical:'Critical',unavailable:'Unavailable',partial:'Partial coverage'}[level]??level)
const bytes=(n:number|null)=>{if(n===null)return '—';if(n===0)return '0 B';const unit=Math.max(0,Math.min(4,Math.floor(Math.log(n)/Math.log(1024))));return (n/Math.pow(1024,unit)).toLocaleString('en',{maximumFractionDigits:2})+' '+['B','KiB','MiB','GiB','TiB'][unit]}
const stamp=(date:string|null)=>date?new Date(date).toLocaleString('en-GB',{timeZone:'Asia/Colombo',dateStyle:'medium',timeStyle:'short'}):'Not available'
const count=(n:number|null)=>n===null?'—':n.toLocaleString('en',{maximumFractionDigits:0})
function MetricCard({title,value,detail,icon:Icon,stale}:{title:string;value:number|null;detail:string;icon:typeof Gauge;stale:boolean}){
 const level=stale?'unavailable':resourceLevel(value)
 return <article className="panel system-metric"><div className="system-metric-title"><Icon size={19}/><h3>{title}</h3><span className={'system-badge system-'+level}>{stale?'Stale / unavailable':label(level)}</span></div><strong>{value===null?'—':value.toFixed(1)+'%'}</strong><div className="system-meter" role={value===null?'presentation':'meter'} aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value??undefined}><i className={'system-'+level} style={{width:(value??0)+'%'}}/></div><small>{value===null?'No verified usage percentage. ':stale?'Last available reading. ':''}{detail}</small></article>
}
export default function SystemHealthView(){
 const [sample,setSample]=useState<Sample|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[now,setNow]=useState(Date.now())
 const refresh=useRef<()=>void>(()=>{})
 useEffect(()=>{
  let active=true,inFlight=false,lastRequested=0
  let previousCPU:CpuSample|null=null
  const load=async()=>{
   if(!active||inFlight||document.visibilityState!=='visible')return
   inFlight=true;lastRequested=Date.now();setBusy(true);setError('')
   try{
    const {data,error}=await supabase.functions.invoke('crm-system-health',{method:'POST',body:{}})
    if(error)throw new Error('Health endpoint could not be reached or access was denied.')
    const result=parseHealthSample(data)
    const currentCPU=result.cpuSample
    if(result.cpuPercent===null&&currentCPU&&previousCPU&&!result.stale){const elapsed=(Date.parse(currentCPU.observedAt)-Date.parse(previousCPU.observedAt))/1000,deltaTotal=currentCPU.totalSeconds-previousCPU.totalSeconds,deltaIdle=currentCPU.idleSeconds-previousCPU.idleSeconds;if(elapsed>=45&&elapsed<=180&&currentCPU.coreCount===previousCPU.coreCount&&deltaTotal>=elapsed*currentCPU.coreCount*0.5&&deltaTotal<=elapsed*currentCPU.coreCount*1.5&&deltaIdle>=0&&deltaIdle<=deltaTotal){result.cpuPercent=Math.round((1-deltaIdle/deltaTotal)*1000)/10;const lvl=resourceLevel(result.cpuPercent);result.warnings=result.warnings.filter(w=>w.message!=='CPU requires two valid consecutive samples from one server.');if(lvl==='critical'||lvl==='warning'){result.warnings.push({severity:lvl,message:'CPU utilization from consecutive verified samples: '+result.cpuPercent.toFixed(1)+'%.'});if(lvl==='critical'||result.status==='healthy')result.status=lvl}else if(result.status==='warning'&&result.metricsAvailable&&[result.memory.percent,result.disk.percent,result.connections.percent].every(v=>v!==null)&&!result.warnings.some(w=>w.severity==='warning'||w.severity==='critical'))result.status='healthy'}}
    if(currentCPU&&(!previousCPU||Date.parse(currentCPU.observedAt)>Date.parse(previousCPU.observedAt)))previousCPU=currentCPU
    if(active){setSample(result);setNow(Date.now())}
   }catch{if(active)setError('Unable to obtain a verified health sample. Check your access and try again.')}
   finally{inFlight=false;if(active)setBusy(false)}
  }
  refresh.current=()=>void load()
  const visible=()=>{if(document.visibilityState==='visible'){setNow(Date.now());if(Date.now()-lastRequested>=60_000)void load()}}
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible'){setNow(Date.now());void load()}},60_000)
  document.addEventListener('visibilitychange',visible)
  if(document.visibilityState==='visible')void load()
  return()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);refresh.current=()=>{}}
 },[])
 const stale=Boolean(error||sample?.stale||(sample?.observedAt&&now-Date.parse(sample.observedAt)>120_000))
 const metrics=sample?.metricsAvailable===true
 const unknownResource:Resource={usedBytes:null,totalBytes:null,percent:null}
 const memory=sample?.memory??unknownResource,disk=sample?.disk??unknownResource,connections=sample?.connections??{used:null,max:null,percent:null}
 const probeStale=Boolean(error||!sample||now-Date.parse(sample.checkedAt)>120_000)
 const reachable=(value:boolean|null|undefined)=>probeStale||value===null||value===undefined?'Not verified':value?'Reachable':'Unreachable'
 const warningRows=sample?.warnings??[]
 const measurements=[['CPU',sample?.cpuPercent??null],['Memory',memory.percent],['Disk',disk.percent],['Connections',connections.percent]] as const
 const missing=measurements.filter(([,value])=>value===null).map(([name])=>name)
 const measured=measurements.map(([,value])=>value).filter((value):value is number=>value!==null)
 const thresholdCritical=measured.some(value=>value>=95),thresholdWarning=measured.some(value=>value>=80)
 const probeFailed=!probeStale&&(sample?.apiReachable===false||sample?.databaseReachable===false)
 const realCritical=thresholdCritical||warningRows.some(w=>w.severity==='critical')
 const realWarning=thresholdWarning||probeFailed||warningRows.some(w=>w.severity==='warning')
 const level=error||!sample||stale||sample.status==='unavailable'||!metrics||!measured.length?'unavailable':realCritical?'critical':realWarning?'warning':missing.length?'partial':'healthy'
 const heading=level==='partial'?'Available measurements are normal':level==='healthy'?'Normal at last check':level==='warning'?(probeFailed?'Service warning':'Resource warning'):level==='critical'?'Critical resource warning':'Health unavailable'
 return <section className="content-section system-health"><div className="page-heading"><div><p className="eyebrow">SUPER ADMIN · PROJECT MONITORING</p><h1>System health</h1><p className="muted">Verified Supabase resource usage and early-warning signals.</p></div><button className="secondary-btn" disabled={busy} onClick={()=>refresh.current()}><RefreshCw size={15}/> Refresh</button></div>
 <div className={'panel system-health-summary system-frame-'+level}><div className="system-health-heading"><ShieldCheck size={25}/><div><p className="eyebrow">CURRENT OBSERVATION</p><h2 aria-live="polite">{busy&&!sample?'Checking…':heading}</h2><p className="muted">{error||stale?'No fresh verified sample. Previous measurements are not current.':!metrics?'Resource metrics are unavailable. No healthy resource estimate is assumed.':level==='partial'?'Waiting for verified '+missing.join(', ')+' measurements. Other available resources are below warning thresholds; this is not a full health confirmation.':'Status reflects the latest available measurements, not a prediction of uptime.'}</p></div><span className={'system-badge system-'+level}>{busy?'Checking':label(level)}</span></div>
 <div className="system-observation"><span>Observed: <b>{stamp(sample?.observedAt??null)}</b></span><span>Last checked: <b>{stamp(sample?.checkedAt??null)}</b></span><span>Colombo time · refreshes every 60 seconds while visible</span></div></div>
 <div className="system-service-grid"><article className="panel system-service"><Server size={20}/><small>Health service</small><b>{busy&&!sample?'Checking':error?'Not verified':sample?'Responded':'Not verified'}</b><span>Authenticated monitoring endpoint</span></article><article className="panel system-service"><Wifi size={20}/><small>API reachability</small><b>{reachable(sample?.apiReachable)}</b><span>{!probeStale&&sample?.apiLatencyMs!==null&&sample?.apiLatencyMs!==undefined?Math.round(sample.apiLatencyMs)+' ms observed response':'No verified latency'}</span></article><article className="panel system-service"><Database size={20}/><small>Database reachability</small><b>{reachable(sample?.databaseReachable)}</b><span>Only reports a confirmed probe</span></article><article className="panel system-service"><Database size={20}/><small>Database size</small><b>{bytes(sample?.databaseBytes??null)}</b><span>{stale?'Last available value. ':''}Database size is not free disk space.</span></article></div>
 <div className="system-resource-grid"><MetricCard title="CPU utilization" value={sample?.cpuPercent??null} detail="CPU utilization requires two verified measurement samples; unavailable until a valid interval is measured." icon={Gauge} stale={stale}/><MetricCard title="Memory usage" value={memory.percent} detail={bytes(memory.usedBytes)+' used / '+bytes(memory.totalBytes)+' total'} icon={MemoryStick} stale={stale}/><MetricCard title="Disk usage" value={disk.percent} detail={bytes(disk.usedBytes)+' used / '+bytes(disk.totalBytes)+' total'} icon={HardDrive} stale={stale}/><MetricCard title="Database connections" value={connections.percent} detail={count(connections.used)+' open / '+count(connections.max)+' max'} icon={Activity} stale={stale}/></div>
 <div className="panel system-alerts"><div className="panel-heading"><div><h2><AlertTriangle size={19}/> Resource alerts</h2><p className="muted">80% warning · 95% critical · only verified usage values</p></div></div>{probeFailed&&!stale&&<div className="system-alert system-warning"><b>Service check</b><span>One or more verified connectivity probes failed.</span></div>}{stale?<div className="system-alert system-unavailable">Alert state unavailable until a fresh sample is returned.</div>:warningRows.length?warningRows.map((w,i)=><div className={'system-alert system-'+w.severity} key={i}><b>{w.severity==='info'?'Information':label(w.severity)}</b><span>{w.message}</span></div>):metrics?<p className="muted">No warnings returned for the available observations.</p>:<p className="muted">No verified resource observations to evaluate.</p>}<p className="muted system-note">Warnings indicate measured pressure, not a guaranteed crash prediction. Unavailable measurements are not zero. For persistent warnings or more history, review <a href="https://supabase.com/dashboard/project/wytjckywezidzlzemgys/reports" target="_blank" rel="noreferrer">Supabase observability reports</a>.</p></div>
 </section>
}
