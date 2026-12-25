// Installation is controlled entirely by the browser. No service worker, offline store,
// cache, auth changes, telemetry or persistent installation flags.
export type InstallMode='help'|'ready'|'prompting'|'requested'|'installed'|'dismissed'|'failed'
export type InstallSnapshot={mode:InstallMode;standalone:boolean}
type BrowserInstallEvent=Event&{prompt:()=>Promise<unknown>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>}
export const initialInstallSnapshot:InstallSnapshot={mode:'help',standalone:false}
export function createInstallController(target:EventTarget,readStandalone:()=>boolean){
 let snapshot:InstallSnapshot={mode:readStandalone()?'installed':'help',standalone:readStandalone()}
 let pending:BrowserInstallEvent|null=null
 let installedEvent=false,busy=false
 const listeners=new Set<()=>void>()
 const publish=(mode:InstallMode,standalone=snapshot.standalone)=>{
  if(snapshot.mode===mode&&snapshot.standalone===standalone)return
  snapshot={mode,standalone}
  for(const cb of listeners)cb()
 }
 const standaloneChanged=()=>{
  const standalone=readStandalone()
  if(standalone){pending=null;publish('installed',true)}
  else if(installedEvent)publish('installed',false)
  else if(snapshot.standalone)publish(pending?'ready':'help',false)
 }
 const capture=(event:Event)=>{
  const e=event as Partial<BrowserInstallEvent>
  if(snapshot.standalone||installedEvent||typeof e.prompt!=='function'||!e.userChoice)return
  event.preventDefault()
  pending=event as BrowserInstallEvent
  if(!busy)publish('ready')
 }
 const installed=()=>{
  installedEvent=true;pending=null
  publish('installed',readStandalone())
 }
 target.addEventListener('beforeinstallprompt',capture)
 target.addEventListener('appinstalled',installed)
 target.addEventListener('pageshow',standaloneChanged)
 target.addEventListener('focus',standaloneChanged)
 const request=async()=>{
  if(!pending||busy||snapshot.standalone||installedEvent)return false
  const handle=pending
  pending=null // One-shot event. Never reuse after rejection or dismissal.
  busy=true
  publish('prompting')
  try{
   await handle.prompt()
   const choice=await handle.userChoice
   if(!installedEvent&&!readStandalone())publish(pending?'ready':choice.outcome==='accepted'?'requested':'dismissed')
   else publish('installed',readStandalone())
   return choice.outcome==='accepted'
  }catch{
   if(!installedEvent&&!readStandalone())publish(pending?'ready':'failed')
   else publish('installed',readStandalone())
   return false
  }finally{busy=false}
 }
 return {
  getSnapshot:()=>snapshot,
  subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn)}},
  request,
  standaloneChanged,
  dispose:()=>{pending=null;listeners.clear();target.removeEventListener('beforeinstallprompt',capture);target.removeEventListener('appinstalled',installed);target.removeEventListener('pageshow',standaloneChanged);target.removeEventListener('focus',standaloneChanged)}
 }
}
export type InstallPlatform='ios'|'android'|'other'
export function installPlatform(userAgent:string,touchPoints:number):InstallPlatform{
 if(/iPhone|iPad|iPod/i.test(userAgent)||(/Macintosh/i.test(userAgent)&&touchPoints>1))return 'ios'
 return /Android/i.test(userAgent)?'android':'other'
}
