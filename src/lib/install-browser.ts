import {createInstallController,initialInstallSnapshot} from './install-controller'
const standaloneMedia=typeof window==='undefined'?null:window.matchMedia('(display-mode: standalone)')
const readStandalone=()=>Boolean(standaloneMedia?.matches||(typeof navigator!=='undefined'&&(navigator as Navigator&{standalone?:boolean}).standalone))
export const installController=typeof window==='undefined'?null:createInstallController(window,readStandalone)
standaloneMedia?.addEventListener?.('change',()=>installController?.standaloneChanged())
export const getInstallState=()=>installController?.getSnapshot()??initialInstallSnapshot
export const subscribeInstallState=(fn:()=>void)=>installController?.subscribe(fn)??(()=>{})
export const getServerInstallState=()=>initialInstallSnapshot
