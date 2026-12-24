import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import './team-chat.css'
export type ChatUnreadRow={thread_user_id:string|null;unread_count:number}
export type ChatStaff={user_id:string;display_name:string;unread_count:number;last_seen:string|null;online:boolean}
export type ChatUnreadDetail={userId:string;rows:ChatUnreadRow[]}
export type ChatRosterDetail={userId:string;rows:ChatStaff[]|null;error:string|null}
export const CHAT_UNREAD_EVENT='vexora:chat-unread'
export const CHAT_ROSTER_EVENT='vexora:chat-roster'
const REFRESH='vexora:chat-refresh'
const chat=supabase as unknown as {
 rpc(name:'crm_chat_unread',args?:Record<string,never>):PromiseLike<{data:ChatUnreadRow[]|null;error:{message:string}|null}>
 rpc(name:'crm_chat_roster',args?:Record<string,never>):PromiseLike<{data:ChatStaff[]|null;error:{message:string}|null}>
 rpc(name:'crm_chat_heartbeat',args?:Record<string,never>):PromiseLike<{data:unknown;error:{message:string}|null}>
}
export function requestChatUnread(userId:string){window.dispatchEvent(new CustomEvent(REFRESH,{detail:{userId}}))}
export default function TeamChatNotifier({userId,onOpen}:{userId:string;onOpen:()=>void}){
 const [state,setState]=useState<{userId:string;count:number;error:boolean;online:string[]|null}>({userId,count:0,error:false,online:null})
 useEffect(()=>{
  let alive=true,inFlight=false,again=false,rosterAt=0,heartbeatAt=0
  let cachedRoster:ChatRosterDetail|null=null
  const publishRoster=()=>{if(alive&&cachedRoster)window.dispatchEvent(new CustomEvent<ChatRosterDetail>(CHAT_ROSTER_EVENT,{detail:cachedRoster}))}
  const load=async()=>{
   if(!alive||document.hidden)return
   if(inFlight){again=true;return}
   inFlight=true
   try{
    const now=Date.now()
    if(now-heartbeatAt>=60000){
      heartbeatAt=now
      try{await chat.rpc('crm_chat_heartbeat')}catch{/* Presence will retry on the next interval. */}
    }
    if(!alive||document.hidden)return
    const needRoster=now-rosterAt>=30000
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
       if(alive){const rows=data??[];cachedRoster={userId,rows,error:null};setState(prev=>({...prev,userId,online:rows.filter(r=>r.online).map(r=>r.display_name)}));publishRoster()}
      }catch{if(alive){cachedRoster={userId,rows:null,error:'Unable to load the staff directory. Refresh to retry.'};setState(prev=>({...prev,online:null}));publishRoster()}}
    }
   }finally{inFlight=false;if(again){again=false;void load()}}
  }
  const wake=()=>{if(!document.hidden)void load()}
  const refresh=(e:Event)=>{if((e as CustomEvent<{userId:string}>).detail?.userId===userId){publishRoster();wake()}}
  wake()
  const timer=window.setInterval(wake,15000)
  window.addEventListener('focus',wake);window.addEventListener(REFRESH,refresh);document.addEventListener('visibilitychange',wake)
  return()=>{alive=false;window.clearInterval(timer);window.removeEventListener('focus',wake);window.removeEventListener(REFRESH,refresh);document.removeEventListener('visibilitychange',wake)}
 },[userId])
 const count=state.userId===userId?state.count:0
 const online=state.userId===userId?state.online:null
 const label=(state.userId===userId&&state.error?'Open team chat. Unread count unavailable.':count?'Open team chat, '+count+' unread messages':'Open team chat')+(online===null?'':online.length?', '+online.length+' team members online: '+online.join(', '):', no other team members online')
 return <button type="button" className="team-chat-notifier" onClick={onOpen} title={label} aria-label={label}>
  <img src="/vex.jpg" alt="" aria-hidden="true"/>{online!==null&&<span className={'team-chat-notifier-presence'+(online.length>0?' online':'')} aria-hidden="true"/>}{count>0&&<span className="team-chat-notifier-count" aria-hidden="true">{count>99?'99+':count}</span>}
 </button>
}
