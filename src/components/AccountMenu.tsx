import {useEffect,useRef,useState} from 'react'
import type {FormEvent,ReactNode} from 'react'
import {KeyRound,ShieldCheck,X} from 'lucide-react'
import {supabase} from '../lib/supabase'
import './account-security.css'

export function validNewPassword(value:string){
 return value.length>=12&&new TextEncoder().encode(value).length<=72&&/[a-z]/.test(value)&&/[A-Z]/.test(value)&&/[0-9]/.test(value)&&/[^A-Za-z0-9]/.test(value)
}
type PasswordOutcome={success:boolean;sessions_revoked?:boolean;warning?:string}
type Target={id:string;name:string;email:string}
export function PasswordChangeForm({target,onComplete,onCancel,onBusyChange}:{target?:Target;onComplete:(result:PasswordOutcome)=>void;onCancel?:()=>void;onBusyChange?:(busy:boolean)=>void}){
 const [current,setCurrent]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState('')
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const clear=()=>{setCurrent('');setPassword('');setConfirm('')}
 const submit=async(e:FormEvent)=>{
  e.preventDefault();if(busy)return
  setError('')
  if(!current||!validNewPassword(password)||password!==confirm||password===current){setError('Use your current password and a different matching new password meeting the requirements.');return}
  setBusy(true);onBusyChange?.(true)
  try{
   // No storage, logs, analytics, email or returned passwords: only an
   // authenticated HTTPS request to our own Edge function.
   const {data,error}=await supabase.functions.invoke('manage-admin',{body:{action:target?'reset_staff_password':'change_own_password',...(target?{user_id:target.id}:{}),current_password:current,new_password:password,confirm_password:confirm}})
   clear()
   if(error||data?.success!==true){setError('Password operation could not be confirmed. Check your current password and authorization; if the connection failed, verify the account before retrying.');return}
   onComplete(data as PasswordOutcome)
  }catch{clear();setError('Password operation could not be confirmed. Verify the account before retrying.')}
  finally{setBusy(false);onBusyChange?.(false)}
 }
 return <form className="account-password-form" onSubmit={submit} autoComplete="off"><h3><KeyRound size={17}/> {target?'Reset employee password':'Change your password'}</h3>
 {target?<p className="muted">Reset password for <b>{target.name}</b> ({target.email}). Use your own Super Admin password to authorize. The employee must sign in again; no password can be retrieved or emailed.</p>:<p className="muted">Confirm your current login password. After changing it, sign in again with the new password; previous sessions will be revoked.</p>}
 <label>{target?'Your Super Admin current password':'Current password'}<input type="password" autoComplete="current-password" value={current} required maxLength={512} disabled={busy} onChange={e=>setCurrent(e.target.value)}/></label>
 <label>{target?'New employee password':'New password'}<input type="password" autoComplete="new-password" value={password} required minLength={12} maxLength={72} disabled={busy} onChange={e=>setPassword(e.target.value)}/></label>
 <label>Confirm new password<input type="password" autoComplete="new-password" value={confirm} required minLength={12} maxLength={72} disabled={busy} onChange={e=>setConfirm(e.target.value)}/></label>
 <p className="muted small-text">At least 12 characters and no more than 72 UTF-8 bytes; uppercase, lowercase, number and symbol. Never reuse or share your own password.</p>
 {error&&<p role="alert" className="error-text">{error}</p>}
 <div className="account-security-actions">{onCancel&&<button type="button" className="secondary-btn" disabled={busy} onClick={()=>{clear();onCancel()}}>Cancel</button>}<button className="primary-btn" disabled={busy}>{busy?'Verifying and updating…':target?'Reset employee password':'Change password'}</button></div>
 </form>
}
export default function AccountMenu({email,displayName,role,children,onNameSaved,onPasswordChanged,onSignOut}:{email:string;displayName:string;role:string;children:ReactNode;onNameSaved:(name:string)=>void;onPasswordChanged:(warning?:string)=>void;onSignOut:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null)
 const [open,setOpen]=useState(false),[name,setName]=useState(displayName),[saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('')
 const [passwordOpen,setPasswordOpen]=useState(false),[passwordBusy,setPasswordBusy]=useState(false)
 useEffect(()=>{if(open){dialog.current?.showModal()}},[open])
 const close=()=>{dialog.current?.close();setOpen(false);setPasswordOpen(false);setNotice('');setError('');trigger.current?.focus()}
 const show=()=>{setName(displayName);setError('');setNotice('');setPasswordOpen(false);setOpen(true)}
 const save=async(e:FormEvent)=>{
  e.preventDefault();if(saving)return
  setNotice('');setError('');const normalized=name.trim()
  if(!normalized||normalized.length>100||/[\u0000-\u001f\u007f]/.test(normalized)){setError('Enter a valid display name.');return}
  setSaving(true)
  try{
   const {data,error}=await supabase.rpc('crm_set_own_display_name',{p_name:normalized})
   if(error||typeof data!=='string')throw Error()
   setName(data);onNameSaved(data);setNotice('Display name saved.')
  }catch{setError('Display name could not be saved. Refresh and retry.')}
  finally{setSaving(false)}
 }
 return <><button type="button" ref={trigger} aria-label="Open my account" aria-expanded={open} className="account-avatar-trigger" onClick={show}>{children}</button>
 {open&&<dialog ref={dialog} className="account-security-dialog" aria-labelledby="account-settings-title" onCancel={e=>{e.preventDefault();if(!saving&&!passwordBusy)close()}} onClose={()=>{setOpen(false);setPasswordOpen(false);trigger.current?.focus()}}><div className="account-dialog-head"><div><p className="eyebrow">MY ACCOUNT</p><h2 id="account-settings-title">Personal settings</h2><span className="pill"><ShieldCheck size={13}/> {role}</span></div><button type="button" className="icon-btn" aria-label="Close personal settings" disabled={saving||passwordBusy} onClick={close}><X size={20}/></button></div>
 <form className="account-name-form" onSubmit={save}><label>Display name<input value={name} onChange={e=>setName(e.target.value)} required maxLength={100} disabled={saving}/></label><label>Login email<input type="email" value={email} readOnly aria-readonly="true"/></label><p className="muted small-text">Your email is your actual sign-in identifier. It cannot be changed from this personal settings dialog.</p>{notice&&<p role="status" className="success-text">{notice}</p>}{error&&<p role="alert" className="error-text">{error}</p>}<button type="submit" className="primary-btn" disabled={saving||name.trim()===displayName}>{saving?'Saving…':'Save display name'}</button></form>
 {passwordOpen?<PasswordChangeForm onBusyChange={setPasswordBusy} onCancel={()=>setPasswordOpen(false)} onComplete={result=>{close();onPasswordChanged(result.warning)}}/>:<button className="secondary-btn" type="button" onClick={()=>setPasswordOpen(true)}><KeyRound size={16}/> Change password</button>}
 <button type="button" className="secondary-btn" disabled={saving||passwordBusy} onClick={()=>{close();onSignOut()}}>Sign out</button>
 </dialog>}</>
}
