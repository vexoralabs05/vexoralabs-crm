import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.90.0";
import { aggregateCpu, assess, deriveMetrics, emptyMetrics, hasMetrics, parseMetrics, type CpuSnapshot, type Metrics } from "./metrics.ts";

const corsHeaders={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Cache-Control":"no-store",
};
function json(body:unknown,status=200){
  return new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8"}});
}
const CACHE_MS=60_000,MAX_STALE_MS=300_000,MAX_CPU_INTERVAL_MS=180_000,MAX_RESPONSE_BYTES=2_000_000;
type Sample={at:number,metrics:Metrics,cpu:CpuSnapshot|null};
let lastSuccess:Sample|null=null;
let lastAttempt=0,lastFailed=true;
let inFlight:Promise<void>|null=null;

function projectEndpoint(){
  const raw=Deno.env.get("SUPABASE_URL");
  if(!raw)return null;
  try{
    const u=new URL(raw);
    // Never follow unknown hosts or send a secret to a request-provided URL.
    if(u.protocol!=="https:"||u.username||u.password||u.port||
      !/^[a-z0-9]+\.supabase\.co$/.test(u.hostname))return null;
    return {origin:u.origin,projectRef:u.hostname.split(".")[0]};
  }catch{return null;}
}
function timedFetch(input:RequestInfo|URL,init?:RequestInit){
  const timeout=AbortSignal.timeout(6000);
  const signal=init?.signal?AbortSignal.any([timeout,init.signal]):timeout;
  return fetch(input,{...init,signal,redirect:"error"});
}
async function boundedText(response:Response):Promise<string>{
  const length=Number(response.headers.get("content-length"));
  if(Number.isFinite(length)&&length>MAX_RESPONSE_BYTES)throw Error("Metrics response too large");
  if(!response.body)throw Error("Metrics response empty");
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let bytes=0,text="";
  try{
    while(true){
      const item=await reader.read();
      if(item.done)break;
      bytes+=item.value.length;
      if(bytes>MAX_RESPONSE_BYTES)throw Error("Metrics response too large");
      text+=decoder.decode(item.value,{stream:true});
    }
    text+=decoder.decode();
    return text;
  }finally{
    await reader.cancel().catch(()=>undefined);
    reader.releaseLock();
  }
}
async function refresh(origin:string,projectRef:string){
  lastAttempt=Date.now();
  try{
    const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if(!secret)throw Error("Metrics configuration missing");
    // The service key is used ONLY for Basic authentication to this exact project endpoint.
    const response=await fetch(origin+"/customer/v1/privileged/metrics",{
      method:"GET",headers:{Authorization:"Basic "+btoa("service_role:"+secret),Accept:"text/plain"},
      signal:AbortSignal.timeout(8000),redirect:"error",
    });
    if(!response.ok){await response.body?.cancel().catch(()=>undefined);throw Error("Metrics endpoint unavailable");}
    const raw=await boundedText(response);
    const at=Date.now();
    const previous=lastSuccess&&at-lastSuccess.at>=45_000&&at-lastSuccess.at<=MAX_CPU_INTERVAL_MS
      ?lastSuccess.cpu:null;
    const {metrics,cpu}=deriveMetrics(parseMetrics(raw,projectRef),previous);
    if(!hasMetrics(metrics))throw Error("Expected metrics missing");
    lastSuccess={at,metrics,cpu};
    lastFailed=false;
  }catch{
    // Never log upstream payload, labels, URLs or exceptions containing credentials.
    lastFailed=true;
  }
}
async function observe(origin:string,projectRef:string){
  if(inFlight){await inFlight;return;}
  if(Date.now()-lastAttempt<CACHE_MS)return;
  // Deduplicate concurrent refreshes and throttle failures as well as successes.
  inFlight=refresh(origin,projectRef);
  try{await inFlight;}finally{inFlight=null;}
}

Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  const token=req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if(!token)return json({error:"Authentication required"},401);
  const endpoint=projectEndpoint(),anonKey=Deno.env.get("SUPABASE_ANON_KEY");
  if(!endpoint||!anonKey)return json({error:"System health is not configured"},503);
  try{
    // Use only anon/publishable key and caller JWT for authentication/authorization.
    const client=createClient(endpoint.origin,anonKey,{
      global:{headers:{Authorization:"Bearer "+token},fetch:timedFetch},
      auth:{autoRefreshToken:false,persistSession:false},
    });
    const authResult=await client.auth.getUser(token);
    if(authResult.error||!authResult.data.user)return json({error:"Invalid session or authentication unavailable"},401);
    const probeStart=performance.now();
    const owner=await client.rpc("current_user_is_super_admin");
    const apiLatencyMs=Math.round(performance.now()-probeStart);
    if(owner.error)return json({error:"Workspace authorization could not be verified"},503);
    if(owner.data!==true)return json({error:"System health is restricted to Super Admins"},403);
    await observe(endpoint.origin,endpoint.projectRef);
    const checkedAt=new Date().toISOString();
    const recent=lastSuccess&&Date.now()-lastSuccess.at<=MAX_STALE_MS?lastSuccess:null;
    const metricsAvailable=!!recent&&!lastFailed;
    const stale=!!recent&&lastFailed;
    const metrics=recent?.metrics??emptyMetrics();
    return json({
      ...assess(metrics,metricsAvailable,stale,apiLatencyMs),
      observedAt:recent?new Date(recent.at).toISOString():null,checkedAt,metricsAvailable,stale,
      ...metrics,
      cpuSample:metricsAvailable&&recent?aggregateCpu(recent.cpu,new Date(recent.at).toISOString()):null,
      // Observed authenticated PostgREST→DB authorization probe, not general service latency.
      apiLatencyMs,apiReachable:true,databaseReachable:true,
    });
  }catch{
    return json({error:"System health could not be checked"},503);
  }
});
