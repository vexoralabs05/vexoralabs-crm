// Whitelisted metrics and labels from the official Supabase Grafana integration:
// https://github.com/supabase/supabase-grafana/blob/main/metrics.md
// https://github.com/supabase/supabase-grafana/blob/main/dashboard.json
export type Capacity={usedBytes:number|null,totalBytes:number|null,percent:number|null};
export type Connections={used:number|null,max:number|null,percent:number|null};
export type Warning={severity:"warning"|"critical"|"info",message:string};
export type Metrics={
  cpuPercent:number|null;memory:Capacity;disk:Capacity;databaseBytes:number|null;connections:Connections;
};
type Series={name:string;labels:Record<string,string>;value:number};
export type CpuSnapshot=Map<string,number>;
const names=new Set([
  "node_cpu_seconds_total","node_memory_MemTotal_bytes","node_memory_MemAvailable_bytes",
  "node_filesystem_size_bytes","node_filesystem_avail_bytes",
  "pg_stat_database_num_backends","max_connections_connection_count","pg_database_size_bytes",
]);
const modes=new Set(["idle","user","nice","system","iowait","irq","softirq","steal"]);
export const emptyMetrics=():Metrics=>({
  cpuPercent:null,memory:{usedBytes:null,totalBytes:null,percent:null},
  disk:{usedBytes:null,totalBytes:null,percent:null},databaseBytes:null,
  connections:{used:null,max:null,percent:null},
});
function labelsFrom(text:string):Record<string,string>|null{
  if(!text.trim())return {};
  const labels:Record<string,string>=Object.create(null);
  let rest=text;
  while(rest.length){
    const m=rest.match(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\["\\n])*)"\s*(,\s*|$)/);
    if(!m||Object.prototype.hasOwnProperty.call(labels,m[1]))return null;
    labels[m[1]]=m[2].replace(/\\(["\\n])/g,(_x,c)=>c==="n"?"\n":c);
    rest=rest.slice(m[0].length);
  }
  return labels;
}
export function parseMetrics(text:string,projectRef:string):Series[]{
  const rows:Series[]=[];
  for(const line of text.split(/\r?\n/)){
    const m=line.match(/^([A-Za-z_:][A-Za-z0-9_:]*)(?:\{(.*)\})?\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?:\s+\d+)?\s*$/);
    if(!m||!names.has(m[1]))continue;
    const labels=labelsFrom(m[2]??"");
    const value=Number(m[3]);
    if(!labels||!Number.isFinite(value)||value<0)continue;
    // Primary project only; endpoint may include primary and replica/service labels.
    if(labels.supabase_project_ref&&labels.supabase_project_ref!==projectRef)continue;
    if(labels.supabase_identifier&&labels.supabase_identifier!==projectRef)continue;
    const service=labels.service_type;
    if(m[1].startsWith("node_")&&service&&service!=="db")continue;
    if((m[1].startsWith("pg_")||m[1]==="max_connections_connection_count")&&service&&service!=="postgresql"&&service!=="db")continue;
    rows.push({name:m[1],labels,value});
  }
  return rows;
}
const one=(rows:Series[],name:string,predicate:(s:Series)=>boolean=()=>true):Series|null=>{
  const selected=rows.filter(s=>s.name===name&&predicate(s));
  return selected.length===1?selected[0]:null;
};
const value=(rows:Series[],name:string,predicate?:(s:Series)=>boolean)=>one(rows,name,predicate)?.value??null;
function capacity(total:number|null,available:number|null):Capacity{
  if(total===null||total<=0||available===null||available<0||available>total)return {
    usedBytes:null,totalBytes:total!==null&&total>0?total:null,percent:null,
  };
  const used=total-available;
  return {usedBytes:used,totalBytes:total,percent:Math.round(1000*used/total)/10};
}
function sameLabels(a:Record<string,string>,b:Record<string,string>,ignore:string[]=[]):boolean{
  return Object.keys(a).filter(k=>!ignore.includes(k)).sort().map(k=>[k,a[k]]).join("\u0001")===
    Object.keys(b).filter(k=>!ignore.includes(k)).sort().map(k=>[k,b[k]]).join("\u0001");
}
function pairedCapacity(total:Series|null,available:Series|null):Capacity{
  if(!total)return capacity(null,null);
  return capacity(total.value,available&&sameLabels(total.labels,available.labels)?available.value:null);
}
function diskCapacity(rows:Series[]):Capacity{
  const data=(r:Series)=>r.labels.mountpoint==="/data"&&r.labels.fstype!=="rootfs"&&r.labels.device!=="rootfs";
  return pairedCapacity(one(rows,"node_filesystem_size_bytes",data),one(rows,"node_filesystem_avail_bytes",data));
}
export function cpuSnapshot(rows:Series[]):CpuSnapshot|null{
  const result:CpuSnapshot=new Map();
  const coreLabels=new Map<string,Record<string,string>>();
  let hostLabels:Record<string,string>|null=null;
  for(const r of rows.filter(s=>s.name==="node_cpu_seconds_total")){
    const {cpu,mode}=r.labels;
    if(cpu==null||!modes.has(mode))continue;
    if(hostLabels&&!sameLabels(hostLabels,r.labels,["cpu","mode"]))return null;
    hostLabels=r.labels;
    // A duplicate CPU/mode or two instances in the same payload is ambiguous; do not merge.
    const known=coreLabels.get(cpu);
    if(known&&!sameLabels(known,r.labels,["mode"]))return null;
    coreLabels.set(cpu,r.labels);
    const key=JSON.stringify([cpu,mode,Object.keys(r.labels).filter(k=>k!=="mode").sort().map(k=>[k,r.labels[k]])]);
    if(result.has(key))return null;
    result.set(key,r.value);
  }
  // Ensure idle exists on every observed core. Require more than an idle-only series.
  if(!result.size||[...coreLabels.keys()].some(c=>![...result.keys()].some(k=>{const [cpu,mode]=JSON.parse(k);return cpu===c&&mode==="idle";})))return null;
  const observedModes=[...coreLabels.keys()].map(c=>[...result.keys()].filter(k=>JSON.parse(k)[0]===c).map(k=>JSON.parse(k)[1]).sort().join(","));
  if(!observedModes.length||observedModes[0]==="idle"||observedModes.some(m=>m!==observedModes[0]))return null;
  return result;
}
export function aggregateCpu(snapshot:CpuSnapshot|null,observedAt:string):{
  totalSeconds:number;idleSeconds:number;observedAt:string;coreCount:number;
}|null {
  if(!snapshot||!snapshot.size)return null;
  let total=0,idle=0;
  const seen=new Set<string>();
  for(const [key,v] of snapshot){
    const [core,mode]=JSON.parse(key);
    seen.add(core);total+=v;
    if(mode==="idle")idle+=v;
  }
  return Number.isFinite(total)&&Number.isFinite(idle)&&total>=idle&&seen.size>0
    ?{totalSeconds:total,idleSeconds:idle,observedAt,coreCount:seen.size}:null;
}
export function cpuBetween(previous:CpuSnapshot|null,current:CpuSnapshot|null):number|null{
  if(!previous||!current||previous.size!==current.size)return null;
  let total=0,idle=0;
  for(const [key,v]of current){
    const prior=previous.get(key);
    if(prior===undefined||v<prior)return null; // restart/reset or changed instance
    const delta=v-prior;
    total+=delta;
    if(JSON.parse(key)[1]==="idle")idle+=delta;
  }
  if(total<=0||idle>total)return null;
  return Math.round(1000*(total-idle)/total)/10;
}
export function deriveMetrics(rows:Series[],previous:CpuSnapshot|null):{metrics:Metrics;cpu:CpuSnapshot|null}{
  const cpu=cpuSnapshot(rows);
  const memory=pairedCapacity(one(rows,"node_memory_MemTotal_bytes"),one(rows,"node_memory_MemAvailable_bytes"));
  const disk=diskCapacity(rows);
  // Official aggregate Postgres active backends and max_connections metrics.
  // Never accidentally sum active connections across multiple servers or pooler metrics.
  const used=one(rows,"pg_stat_database_num_backends");
  const max=one(rows,"max_connections_connection_count");
  const count=used?.value??null;
  const maximum=max&&max.value>0?max.value:null;
  const connectionPercent=count!==null&&maximum!==null&&count<=maximum&&used&&max&&sameLabels(used.labels,max.labels)
    ?Math.round(1000*count/maximum)/10:null;
  return {cpu,metrics:{
    cpuPercent:cpuBetween(previous,cpu),memory,disk,
    databaseBytes:value(rows,"pg_database_size_bytes",s=>s.labels.datname==="postgres"),
    connections:{used:count,max:maximum,percent:connectionPercent},
  }};
}
export function hasMetrics(m:Metrics):boolean{
  return [m.cpuPercent,m.memory.totalBytes,m.disk.totalBytes,m.connections.used,m.connections.max,m.databaseBytes].some(v=>v!==null);
}
export function assess(m:Metrics,available:boolean,stale:boolean,apiLatencyMs:number|null):{
  status:"healthy"|"warning"|"critical"|"unavailable";warnings:Warning[];
}{
  const warnings:Warning[]=[];
  if(!available){
    warnings.push({severity:"warning",message:stale?"Live metrics are unavailable; showing the last observed sample.":"Live resource metrics are unavailable. Try again later."});
    return {status:"unavailable",warnings};
  }
  const resources:[string,number|null][]=[
    ["CPU activity",m.cpuPercent],["Memory pressure",m.memory.percent],["Data-disk usage",m.disk.percent],["Postgres connections",m.connections.percent],
  ];
  for(const [label,percent] of resources){
    if(percent===null){
      warnings.push({severity:"info",message:label==="CPU activity"?"CPU requires two valid consecutive samples from one server.":"No comparable "+label.toLowerCase()+" metric was returned."});
      continue;
    }
    if(percent>=95)warnings.push({severity:"critical",message:label+" is at "+percent+"%; investigate capacity and current load."});
    else if(percent>=80)warnings.push({severity:"warning",message:label+" is at "+percent+"%; monitor headroom and sustained load."});
  }
  if(apiLatencyMs!==null&&apiLatencyMs>=1500)warnings.push({severity:"warning",message:"The authenticated database API probe was slower than 1.5 seconds; repeat the check before drawing conclusions."});
  const status=warnings.some(w=>w.severity==="critical")?"critical":warnings.some(w=>w.severity==="warning")||resources.some(([,v])=>v===null)?"warning":"healthy";
  return {status,warnings};
}
