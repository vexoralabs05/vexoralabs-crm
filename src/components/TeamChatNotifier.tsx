import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import './team-chat.css'
export type ChatUnreadRow={thread_user_id:string|null;unread_count:number}
export type ChatUnreadDetail={userId:string;rows:ChatUnreadRow[]}
export const CHAT_UNREAD_EVENT='vexora:chat-unread'
const REFRESH='vexora:chat-refresh'
const chat=supabase as unknown as {rpc(name:'crm_chat_unread',args?:Record<string,never>):PromiseLike<{data:ChatUnreadRow[]|null;error:{message:string}|null}>}
export function requestChatUnread(userId:string){window.dispatchEvent(new CustomEvent(REFRESH,{detail:{userId}}))}
export default function TeamChatNotifier({userId,onOpen}:{userId:string;onOpen:()=>void}){
 const [state,setState]=useState<{userId:string;count:number;error:boolean}>({userId,count:0,error:false})
 useEffect(()=>{
  let alive=true,inFlight=false,again=false
  const load=async()=>{
   if(!alive||document.hidden)return
   if(inFlight){again=true;return}
   inFlight=true
   try{
    const {data,error}=await chat.rpc('crm_chat_unread')
    if(error)throw error
    if(alive){
     const rows=data??[]
     setState({userId,count:rows.reduce((total,r)=>total+Math.max(0,Number(r.unread_count)||0),0),error:false})
     window.dispatchEvent(new CustomEvent<ChatUnreadDetail>(CHAT_UNREAD_EVENT,{detail:{userId,rows}}))
    }
   }catch{if(alive)setState(prev=>({userId,count:prev.userId===userId?prev.count:0,error:true}))}
   finally{inFlight=false;if(again){again=false;void load()}}
  }
  const wake=()=>{if(!document.hidden)void load()}
  const refresh=(e:Event)=>{if((e as CustomEvent<{userId:string}>).detail?.userId===userId)wake()}
  wake()
  const timer=window.setInterval(wake,15000)
  window.addEventListener('focus',wake);window.addEventListener(REFRESH,refresh);document.addEventListener('visibilitychange',wake)
  return()=>{alive=false;window.clearInterval(timer);window.removeEventListener('focus',wake);window.removeEventListener(REFRESH,refresh);document.removeEventListener('visibilitychange',wake)}
 },[userId])
 const count=state.userId===userId?state.count:0
 const label=state.userId===userId&&state.error?'Team chat. Unread count unavailable.':count?'Open team chat, '+count+' unread messages':'Open team chat'
 return <button type="button" className="team-chat-notifier" onClick={onOpen} title={label} aria-label={label}>
  <img src="/vex.jpg" alt="" aria-hidden="true"/>{count>0&&<span className="team-chat-notifier-count" aria-hidden="true">{count>99?'99+':count}</span>}
 </button>
}
