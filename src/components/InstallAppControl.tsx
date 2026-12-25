import {useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {CheckCircle2,Download,Smartphone} from 'lucide-react'
import {installPlatform} from '../lib/install-controller'
import {getInstallState,getServerInstallState,subscribeInstallState,installController} from '../lib/install-browser'
import './install-app.css'
export default function InstallAppControl({placement='sidebar'}:{placement?:'sidebar'|'login'}){
 const state=useSyncExternalStore(subscribeInstallState,getInstallState,getServerInstallState)
 const [showHelp,setShowHelp]=useState(false)
 const status=useRef<HTMLParagraphElement>(null)
 const installButton=useRef<HTMLButtonElement>(null)
 const clicked=useRef(false)
 const platform=typeof navigator==='undefined'?'other':installPlatform(navigator.userAgent,navigator.maxTouchPoints??0)
 const message=state.mode==='requested'?'Install request accepted. Check the device home screen or app list.':state.mode==='dismissed'?'Installation dismissed. You can use the browser menu whenever you want to install.':state.mode==='failed'?'The browser could not open the install prompt. Follow the manual steps instead.':''
 useEffect(()=>{if(clicked.current&&state.mode!=='prompting'){if(state.mode==='ready')installButton.current?.focus({preventScroll:true});else status.current?.focus({preventScroll:true});clicked.current=false}},[state.mode])
 const installed=state.mode==='installed'
 return <div className={'crm-install-control crm-install-'+placement}>
  {installed?<p ref={status} tabIndex={-1} className="crm-install-installed" role="status"><CheckCircle2 size={16} aria-hidden="true"/><span>{state.standalone?'CRM app · installed mode':'CRM app installed on this device'}</span></p>:<>
   {state.mode==='ready'||state.mode==='prompting'?<button ref={installButton} className="crm-install-button secondary-btn compact" type="button" disabled={state.mode==='prompting'} onClick={()=>{clicked.current=true;void installController?.request()}}><Download size={16} aria-hidden="true"/><span>{state.mode==='prompting'?'Waiting for browser…':'Install Vexora CRM'}</span></button>:<button className="crm-install-button secondary-btn compact" type="button" aria-expanded={showHelp} onClick={()=>setShowHelp(v=>!v)}><Smartphone size={16} aria-hidden="true"/><span>{showHelp?'Hide install instructions':'Install on phone / device'}</span></button>}
   {state.mode==='ready'&&<button type="button" className="crm-install-help-link" aria-expanded={showHelp} onClick={()=>setShowHelp(v=>!v)}>{showHelp?'Hide browser instructions':'Install instructions'}</button>}
   <p ref={status} tabIndex={-1} className={'crm-install-message '+(!message?'crm-install-message-empty':'')} role="status">{message}</p>
   {showHelp&&<div className="crm-install-help">
    {platform==='ios'?<><b>iPhone or iPad</b><ol><li>Open the CRM website in Safari.</li><li>Open the Share menu (or Page menu then Share).</li><li>Choose Add to Home Screen, enable Open as Web App if offered, then tap Add.</li></ol></>:platform==='android'?<><b>Android</b><ol><li>Open the CRM website in Chrome.</li><li>Open the browser's ⋮ menu and look for Install app or Add to Home screen.</li><li>Follow the browser's confirmation. If the option is missing, keep using CRM in your browser.</li></ol></>:<><b>Install from your browser</b><p>Chrome or Edge: use the browser's app install option in the address bar or menu, if available. On iPhone/iPad use Safari → Share → Add to Home Screen. On Android use Chrome → menu → Install app / Add to Home screen.</p></>}
    <p className="crm-install-note">An internet connection and normal secure sign-in are required. Installing does not download private CRM records or bypass permissions.</p>
   </div>}
  </>}
 </div>
}
