import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './team-chat.css'
export type ChatUnreadRow={thread_user_id:string|null;unread_count:number}
export type ChatStaff={user_id:string;display_name:string;unread_count:number;last_seen:string|null;online:boolean}
export type ChatUnreadDetail={userId:string;rows:ChatUnreadRow[]}
export type ChatRosterDetail={userId:string;rows:ChatStaff[]|null;error:string|null}
export const CHAT_UNREAD_EVENT='vexora:chat-unread'
export const CHAT_ROSTER_EVENT='vexora:chat-roster'
export const CHAT_CONNECTION_EVENT='vexora:chat-connection'
export const CHAT_MESSAGE_EVENT='vexora:chat-message'
export type ChatConnectionDetail={userId:string;connected:boolean}
export type ChatMessageDetail={userId:string;threadUserId:string|null}
const notifyKey=(userId:string)=>'vexora:chat-notifications:'+userId
export function chatNotificationEnabled(userId:string){try{return typeof Notification!=='undefined'&&Notification.permission==='granted'&&localStorage.getItem(notifyKey(userId))==='1'}catch{return false}}
export async function toggleChatNotifications(userId:string){
 if(typeof Notification==='undefined')return 'Browser notifications are unavailable. Your in-app unread badge still works.'
 try{
  if(chatNotificationEnabled(userId)){localStorage.removeItem(notifyKey(userId));return 'Desktop notifications turned off.'}
  const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission
  if(permission!=='granted')return 'Notifications are blocked. Allow them in browser settings to enable system alerts.'
  localStorage.setItem(notifyKey(userId),'1');return 'Desktop notifications enabled. Sound follows your browser and system notification settings.'
 }catch{return 'Desktop notifications could not be enabled in this browser.'}
}
const REFRESH='vexora:chat-refresh'
const chat=supabase as unknown as {
 rpc(name:'crm_chat_unread',args?:Record<string,never>):PromiseLike<{data:ChatUnreadRow[]|null;error:{message:string}|null}>
 rpc(name:'crm_chat_roster',args?:Record<string,never>):PromiseLike<{data:ChatStaff[]|null;error:{message:string}|null}>
 rpc(name:'crm_chat_heartbeat',args?:Record<string,never>):PromiseLike<{data:unknown;error:{message:string}|null}>
}
export function requestChatUnread(userId:string){window.dispatchEvent(new CustomEvent(REFRESH,{detail:{userId}}))}
type ChatToast={id:string;senderId:string;name:string;body:string;threadUserId:string|null;broadcast:boolean}
export default function TeamChatNotifier({userId,onOpen}:{userId:string;onOpen:(threadUserId?:string|null)=>void}){
 const [toast,setToast]=useState<ChatToast|null>(null)
 useEffect(()=>{if(!toast)return;const timer=window.setTimeout(()=>setToast(current=>current?.id===toast.id?null:current),7000);return()=>window.clearTimeout(timer)},[toast?.id])
 const [state,setState]=useState<{userId:string;count:number;error:boolean;online:string[]|null}>({userId,count:0,error:false,online:null})
 useEffect(()=>{
  let alive=true,inFlight=false,again=false,rosterAt=0,heartbeatAt=0,unreadAt=0,connected=false
  const startedAt=Date.now(), seen=new Set<string>()
  const publishConnection=()=>{if(alive)window.dispatchEvent(new CustomEvent<ChatConnectionDetail>(CHAT_CONNECTION_EVENT,{detail:{userId,connected}}))}
  let cachedRoster:ChatRosterDetail|null=null
  const publishRoster=()=>{if(alive&&cachedRoster)window.dispatchEvent(new CustomEvent<ChatRosterDetail>(CHAT_ROSTER_EVENT,{detail:cachedRoster}))}
  const load=async(force=false)=>{
   if(!alive||document.hidden)return
   if(inFlight){again=again||force;return}
   const now=Date.now()
   if(!force&&connected&&now-unreadAt<30000&&now-rosterAt<30000&&now-heartbeatAt<60000)return
   inFlight=true
   try{
    if(now-heartbeatAt>=60000){
      heartbeatAt=now
      void Promise.resolve(chat.rpc('crm_chat_heartbeat')).catch(()=>{/* Retry heartbeat on next interval. */})
    }
    if(!alive||document.hidden)return
    const needRoster=now-rosterAt>=30000
    unreadAt=now
    const unreadPromise=chat.rpc('crm_chat_unread')
    const rosterPromise=needRoster?chat.rpc('crm_chat_roster'):null
    try{
      const {data,error}=await unreadPromise
      if(error)throw error
      if(alive){
       const rows=data??[]
       setState(prev=>({userId,count:rows.reduce((total,r)=>total+Math.max(0,Number(r.unread_count)||0),0),error:false,online:prev.userId===userId?prev.online:null}))
       window.dispatchEvent(new CustomEvent<ChatUnreadDetail>(CHAT_UNREAD_EVENT,{detail:{userId,rows}}))
      }
    }catch{if(alive)setState(prev=>({userId,count:prev.userId===userId?prev.count:0,error:true,online:prev.userId===userId?prev.online:null}))}
    if(rosterPromise){rosterAt=now
      try{
       const {data,error}=await rosterPromise
       if(error)throw error
       if(alive){const rows=data??[];cachedRoster={userId,rows,error:null};setToast(current=>{if(!current)return current;const sender=rows.find(r=>r.user_id===current.senderId);return sender?{...current,name:sender.display_name}:current});setState(prev=>({...prev,userId,online:rows.filter(r=>r.online).map(r=>r.display_name)}));publishRoster()}
      }catch{if(alive){cachedRoster={userId,rows:null,error:'Unable to load the staff directory. Refresh to retry.'};setState(prev=>({...prev,online:null}));publishRoster()}}
    }
   }finally{inFlight=false;if(again){again=false;void load(true)}}
  }
  const nativeAlert=(id:string)=>{
   if(!chatNotificationEnabled(userId))return
   // Only a fresh INSERT event can trigger a native alert; no replay from unread totals.
   try{
    const key='vexora:chat-alerted:'+userId
    const previous=JSON.parse(localStorage.getItem(key)||'[]') as string[]
    if(Array.isArray(previous)&&previous.includes(id))return
    localStorage.setItem(key,JSON.stringify([...(Array.isArray(previous)?previous:[]),id].slice(-100)))
    new Notification('Vexora Labs · New team message',{body:'Open CRM Team Chat to view it.',tag:'vexora-chat-'+userId+'-'+id,silent:false,icon:'/vex-logo.webp'})
   }catch{/* Native alerts may be unsupported; keep the in-app badge. */}
  }
  const channel=supabase.channel('crm-chat-inserts:'+userId).on('postgres_changes',{event:'INSERT',schema:'public',table:'crm_chat_messages'},payload=>{
   if(!alive)return
   const row=payload.new as Record<string,unknown>
   const sender=row.sender_id,recipient=row.recipient_id
   if(typeof sender!=='string'||(recipient!==null&&typeof recipient!=='string'))return
   if(sender!==userId&&recipient!==null&&recipient!==userId)return
   const id=String(row.id??'')
   if(!id||seen.has(id))return
   seen.add(id);if(seen.size>500){const first=seen.values().next().value;if(first!==undefined)seen.delete(first)}
   const threadUserId=recipient===null?null:sender===userId?recipient:sender
   window.dispatchEvent(new CustomEvent<ChatMessageDetail>(CHAT_MESSAGE_EVENT,{detail:{userId,threadUserId}}))
   if(sender!==userId&&typeof row.created_at==='string'&&Date.parse(row.created_at)>=startedAt){
     // RLS and the recipient check above protect the body; previews remain only in the active CRM UI.
     if(!document.hidden){
       const member=cachedRoster?.rows?.find(r=>r.user_id===sender)
       const body=typeof row.body==='string'?row.body.replace(/\s+/g,' ').trim():'New message'
       const preview=body.length>140?body.slice(0,137)+'…':body
       setToast({id,senderId:sender,name:member?.display_name??'Team member',body:preview,threadUserId:recipient===null?null:sender,broadcast:recipient===null})
       if(!member)rosterAt=0
     }
     nativeAlert(id)
   }
   if(!document.hidden)void load(true)
  }).subscribe(status=>{
   if(!alive)return
   connected=status==='SUBSCRIBED'
   publishConnection()
   if(!document.hidden)void load(true)
  })
  const wake=()=>{if(!document.hidden)void load(true)}
  const refresh=(e:Event)=>{if((e as CustomEvent<{userId:string}>).detail?.userId===userId){publishRoster();publishConnection();wake()}}
  wake()
  const timer=window.setInterval(()=>{if(!document.hidden)void load()},3000)
  window.addEventListener('focus',wake);window.addEventListener(REFRESH,refresh);document.addEventListener('visibilitychange',wake)
  return()=>{alive=false;window.clearInterval(timer);window.removeEventListener('focus',wake);window.removeEventListener(REFRESH,refresh);document.removeEventListener('visibilitychange',wake);void supabase.removeChannel(channel)}
 },[userId])
 const count=state.userId===userId?state.count:0
 const online=state.userId===userId?state.online:null
 const label=(state.userId===userId&&state.error?'Open team chat. Unread count unavailable.':count?'Open team chat, '+count+' unread messages':'Open team chat')+(online===null?'':online.length?', '+online.length+' team members online: '+online.join(', '):', no other team members online')
 return <><button type="button" className="team-chat-notifier" onClick={()=>onOpen()} title={label} aria-label={label}>
  <img src="/vex-logo.webp" width="49" height="49" decoding="async" alt="" aria-hidden="true"/>{online!==null&&<span className={'team-chat-notifier-presence'+(online.length>0?' online':'')} aria-hidden="true"/>}{count>0&&<span className="team-chat-notifier-count" aria-hidden="true">{count>99?'99+':count}</span>}
 </button>{toast&&<aside className="team-chat-toast" role="status" aria-live="polite"><button type="button" className="team-chat-toast-open" onClick={()=>{onOpen(toast.threadUserId);setToast(null)}} aria-label={'Open '+toast.name+' message'}><img src="/vex-logo.webp" width="36" height="36" decoding="async" alt=""/><span><small>{toast.broadcast?'Team broadcast':'New private message'}</small><b>{toast.name}</b><span className="team-chat-toast-preview">{toast.body}</span></span></button><button type="button" className="team-chat-toast-close" aria-label="Dismiss notification" onClick={()=>setToast(null)}><X size={16}/></button></aside>}</>
}
