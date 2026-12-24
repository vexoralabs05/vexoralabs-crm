import {useEffect,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {ShieldCheck} from 'lucide-react'
import {supabase} from '../lib/supabase'
import './owner-mfa.css'

type Factor={id:string;friendly_name?:string;factor_type:string;status:string}
type Enrollment={id:string;qr:string;secret:string}
const validCode=(code:string)=>/^\d{6}$/.test(code)
export async function getMfaChallenge():Promise<Factor[]>{
 // Query live factors rather than trusting the cached session's user metadata.
 const {data:factors,error:factorError}=await supabase.auth.mfa.listFactors()
 if(factorError)throw new Error('Could not verify account security. Sign in again or retry.')
 const {data:aal,error}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
 if(error||!aal.currentLevel)throw new Error('Could not verify account security. Sign in again or retry.')
 if(aal.currentLevel==='aal2')return []
 const verified=factors.all.filter(f=>f.status==='verified')
 if(aal.nextLevel==='aal2'&&!verified.length)throw new Error('Account security changed. Please sign in again.')
 return verified
}
function CodeField({code,onChange,disabled}:{code:string;onChange:(v:string)=>void;disabled:boolean}){
 return <label>Six-digit authenticator code<input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>onChange(e.target.value.replace(/\D/g,'').slice(0,6))} disabled={disabled} required placeholder="000000"/></label>
}
export function MfaChallenge({factors,onVerified,onSignOut}:{factors:Factor[];onVerified:()=>void;onSignOut:()=>Promise<void>}){
 const totp=factors.filter(f=>f.factor_type==='totp')
 const [selected,setSelected]=useState(totp[0]?.id??''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const selectedId=totp.some(f=>f.id===selected)?selected:totp[0]?.id??''
 const verify=async(e:FormEvent)=>{
  e.preventDefault();if(busy||!selectedId||!validCode(code))return
  setBusy(true);setError('')
  try{
   const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:selectedId,code})
   if(error)throw error
   if(alive.current){setCode('');onVerified()}
  }catch{if(alive.current){setCode('');setError('Verification failed. Check your authenticator code and device time, then try again.')}}
  finally{if(alive.current)setBusy(false)}
 }
 return <main className="auth-shell"><div className="auth-glow"/><form className="login-card" onSubmit={verify}>
  <img className="brand-logo" src="/vex.jpg" alt="VEXORA LABS"/><p className="eyebrow">VEXORA LABS · ACCOUNT SECURITY</p><h1>Verify your sign-in.</h1><p className="muted">Open your authenticator app and enter the current code. Your workspace remains locked until verification succeeds.</p>
  {totp.length>1&&<label>Authenticator<select value={selectedId} disabled={busy} onChange={e=>{setSelected(e.target.value);setCode('')}}>{totp.map((f,i)=><option key={f.id} value={f.id}>{f.friendly_name||'Authenticator '+(i+1)}</option>)}</select></label>}
  {totp.length>0?<><CodeField code={code} onChange={setCode} disabled={busy}/><button className="primary-btn full" disabled={busy||!validCode(code)}>{busy?'Verifying…':'Verify and continue'}</button></>:<p className="error-text" role="alert">No supported authenticator was found. Sign out and contact your account administrator through a verified channel.</p>}
  {error&&<p className="error-text" role="alert">{error}</p>}
  <button type="button" className="secondary-btn full" disabled={busy} onClick={()=>void onSignOut()}>Sign out</button>
  <p className="auth-foot"><ShieldCheck size={14}/> Never share your authenticator codes</p>
 </form></main>
}
function qrSource(raw:string){
 if(/^data:image\/svg\+xml(?:;utf8|;charset=utf-8|;base64)?,/i.test(raw))return raw
 if(raw.trimStart().startsWith('<svg'))return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(raw)
 return ''
}
export default function OwnerMfa(){
 const [factors,setFactors]=useState<Factor[]|null>(null),[enrollment,setEnrollment]=useState<Enrollment|null>(null),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[showSecret,setShowSecret]=useState(false)
 const alive=useRef(true)
 const load=async()=>{
  try{
   const {data,error}=await supabase.auth.mfa.listFactors()
   if(error)throw error
   if(alive.current)setFactors(data.all)
  }catch{if(alive.current)setError('Could not check authenticator status. Retry before changing security settings.')}
 }
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false}},[])
 const verified=factors?.filter(f=>f.status==='verified')??[]
 const pending=factors?.filter(f=>f.factor_type==='totp'&&f.status==='unverified')??[]
 const start=async()=>{
  if(busy||!factors||enrollment)return
  setBusy(true);setError('');setNotice('');setShowSecret(false);setCode('')
  try{
   const {data,error}=await supabase.auth.mfa.enroll({factorType:'totp',friendlyName:'Vexora authenticator '+new Date().toISOString()})
   if(error||!data)throw error??new Error()
   if(alive.current){setEnrollment({id:data.id,qr:qrSource(data.totp.qr_code),secret:data.totp.secret});await load()}
  }catch{if(alive.current)setError('Could not start authenticator setup. Check that MFA is available and try again.')}
  finally{if(alive.current)setBusy(false)}
 }
 const finish=async(e:FormEvent)=>{
  e.preventDefault();if(busy||!enrollment||!validCode(code))return
  setBusy(true);setError('')
  try{
   const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:enrollment.id,code})
   if(error)throw error
   if(alive.current){setEnrollment(null);setCode('');setShowSecret(false);setNotice('Authenticator verified. Future sign-ins require a verification code.');await load()}
  }catch{if(alive.current){setCode('');setError('Invalid or expired code. Check your device time and try a fresh six-digit code.')}}
  finally{if(alive.current)setBusy(false)}
 }
 const discard=async(id:string)=>{
  if(busy)return
  setBusy(true);setError('')
  // Only an unfinished setup can be discarded. Recheck live status so this never removes a verified factor.
  try{
   const {data,error}=await supabase.auth.mfa.listFactors()
   if(error)throw error
   if(!data.all.some(f=>f.id===id&&f.status==='unverified'&&f.factor_type==='totp'))throw new Error()
   const result=await supabase.auth.mfa.unenroll({factorId:id});if(result.error)throw result.error
   if(alive.current){if(enrollment?.id===id){setEnrollment(null);setCode('');setShowSecret(false)}await load()}
  }catch{if(alive.current)setError('Could not discard the unfinished setup. Verified authenticators cannot be removed here.')}
  finally{if(alive.current)setBusy(false)}
 }
 return <div className="panel settings-panel owner-mfa-panel"><div className="panel-heading"><div><h2><ShieldCheck size={17}/> Two-step verification</h2><p className="muted">Protect your own Super Admin account with an authenticator app.</p></div>{factors&&<span className={'status-pill '+(verified.length?'status-active':'status-muted')}>{verified.length?'ENABLED':'NOT ENABLED'}</span>}</div>
  {!factors?<button className="secondary-btn" type="button" onClick={()=>void load()}>Check authenticator status</button>:<>
   <p className="muted">{verified.length?'A verified authenticator is required on future sign-ins. Add a backup authenticator before replacing your phone.':'Your account is not yet protected by a second factor. Set up an authenticator app, then verify a code before enforcement begins.'}</p>
   <p className="muted small-text">Keep access to a backup authenticator. Do not share or send the QR code, setup key or verification code. If you lose all authenticators, contact the account owner through a verified channel for recovery.</p>
   {verified.map((f,i)=><div key={f.id} className="settings-readonly"><ShieldCheck size={15}/> {f.friendly_name||'Authenticator '+(i+1)} · Verified</div>)}
   {pending.filter(f=>f.id!==enrollment?.id).map(f=><div className="settings-readonly" key={f.id}>Unfinished authenticator setup <button type="button" className="secondary-btn compact" disabled={busy} onClick={()=>void discard(f.id)}>Discard</button></div>)}
   {enrollment?<form className="owner-mfa-enroll" onSubmit={finish}>
    <ol><li>Open your authenticator app and add a new account.</li><li>Scan the setup QR code, or enter the setup key manually.</li><li>Enter the generated six-digit code below to activate protection.</li></ol>
    {enrollment.qr&&<img className="owner-mfa-qr" src={enrollment.qr} alt="Scan this private authenticator setup QR code"/>}
    <button className="secondary-btn" type="button" onClick={()=>setShowSecret(v=>!v)}>{showSecret?'Hide setup key':'Show manual setup key'}</button>
    {showSecret&&<code className="owner-mfa-secret">{enrollment.secret}</code>}
    <CodeField code={code} onChange={setCode} disabled={busy}/>
    <button className="primary-btn" disabled={busy||!validCode(code)}>{busy?'Verifying…':'Verify and enable'}</button>
    <button className="secondary-btn" type="button" disabled={busy} onClick={()=>void discard(enrollment.id)}>Cancel unfinished setup</button>
   </form>:<button className="primary-btn" type="button" disabled={busy} onClick={()=>void start()}>{busy?'Preparing…':verified.length?'Add backup authenticator':'Set up authenticator'}</button>}
  </>}
  {notice&&<p className="success-text" role="status">{notice}</p>}{error&&<p className="error-text" role="alert">{error}</p>}
 </div>
}
