import './workspace-preloader.css'

/** Render only while the real authentication check or section import is pending. */
export default function WorkspacePreloader({mode,label}:{mode:'boot'|'section';label:string}){
 return <div className={'workspace-preloader workspace-preloader-'+mode+(mode==='section'?' panel':'')} role="status" aria-live="polite" aria-atomic="true">
  <div className="workspace-preloader-emblem" aria-hidden="true">
   <span className="workspace-preloader-ring"/>
   <img src="/vex-logo.webp" width={mode==='boot'?64:42} height={mode==='boot'?64:42} alt="" decoding="async"/>
  </div>
  {mode==='boot'&&<strong>VEXORA LABS</strong>}
  <span className="workspace-preloader-label">{label}</span>
 </div>
}
