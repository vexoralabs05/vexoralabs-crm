import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Check, CheckCheck, MessageCircle, RefreshCw, Search, Send, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { requestChatUnread, CHAT_UNREAD_EVENT, CHAT_ROSTER_EVENT, CHAT_CONNECTION_EVENT, CHAT_MESSAGE_EVENT, chatNotificationEnabled, toggleChatNotifications } from './TeamChatNotifier'
import type { ChatUnreadDetail, ChatUnreadRow, ChatRosterDetail, ChatStaff, ChatConnectionDetail, ChatMessageDetail } from './TeamChatNotifier'
import './team-chat.css'

type Staff = ChatStaff
type Message = {id:number;sender_id:string;sender_name:string;recipient_id:string|null;body:string;created_at:string}
type Thread = string|null|undefined
type ReadStatus={message_id:number;read_count:number;recipient_count:number}
type AvatarRow={user_id:string;avatar_path:string}
const safePhoto=(p:unknown):p is string=>typeof p==='string'&&/^\/profile-photo-\d{2}\.jpg$/.test(p)
// Narrow RPC bridge keeps the call contracts explicit while generated database types are updated.
type Rpc = {rpc(name:'crm_chat_roster',args?:Record<string,never>):PromiseLike<{data:Staff[]|null;error:{message:string}|null}>;rpc(name:'crm_chat_history',args:{p_thread_user_id:string|null;p_before_id:number|null;p_limit:number}):PromiseLike<{data:Message[]|null;error:{message:string}|null}>;rpc(name:'crm_chat_send',args:{p_recipient_id:string|null;p_body:string}):PromiseLike<{data:number|null;error:{message:string}|null}>;rpc(name:'crm_chat_mark_visible',args:{p_message_ids:number[]}):PromiseLike<{data:unknown;error:{message:string}|null}>;rpc(name:'crm_chat_read_status',args:{p_message_ids:number[]}):PromiseLike<{data:ReadStatus[]|null;error:{message:string}|null}>;rpc(name:'crm_chat_avatars',args?:Record<string,never>):PromiseLike<{data:AvatarRow[]|null;error:{message:string}|null}>}
const chat = supabase as unknown as Rpc
const PAGE=40, POLL=3000, MAX_BODY=4000
const dayFormat=new Intl.DateTimeFormat('en-LK',{timeZone:'Asia/Colombo',dateStyle:'medium'})
const timeFormat=new Intl.DateTimeFormat('en-LK',{timeZone:'Asia/Colombo',hour:'numeric',minute:'2-digit'})
const day=(s:string)=>dayFormat.format(new Date(s))
const time=(s:string)=>timeFormat.format(new Date(s))
const presence=(s:Staff)=>s.online?'Online':s.last_seen?'Last seen '+day(s.last_seen)+' · '+time(s.last_seen):'Offline · last seen unavailable'
const initial=(name:string)=>name.trim().slice(0,2).toUpperCase()||'ST'
const recent=(rows:Message[])=>rows.filter(m=>Date.parse(m.created_at)>=Date.now()-7*86400000)
const mergeMessages=(existing:Message[], next:Message[])=>recent([...new Map([...existing,...next].map(m=>[m.id,m])).values()]).sort((a,b)=>a.id-b.id)
const errorText=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e!==null&&'message' in e?String(e.message):'Unable to load chat. Try again.'

export default function TeamChatView({userId,openThread}:{userId:string;openThread?:{thread:string|null;version:number}|null}){
  const [notificationOn,setNotificationOn]=useState(()=>chatNotificationEnabled(userId))
  const [notificationNote,setNotificationNote]=useState('')
  const [notificationBusy,setNotificationBusy]=useState(false)
  const [roster,setRoster]=useState<Staff[]>([])
  const [avatars,setAvatars]=useState<Record<string,string>>({})
  const [readStatuses,setReadStatuses]=useState<Record<number,ReadStatus>>({})
  const readStatusRef=useRef<Record<number,ReadStatus>>({}),refreshReadRef=useRef<(()=>void)|null>(null)
  const [rosterReady,setRosterReady]=useState(false)
  const [unreads,setUnreads]=useState<ChatUnreadRow[]>([])
  const [unreadReady,setUnreadReady]=useState(false)
  const [rosterError,setRosterError]=useState('')
  const [search,setSearch]=useState('')
  const [thread,setThread]=useState<Thread>(undefined)
  const [savedFormer,setSavedFormer]=useState<string[]>([])
  const [history,setHistory]=useState<{thread:Thread;rows:Message[];more:boolean}>({thread:undefined,rows:[],more:false})
  const [busy,setBusy]=useState(false)
  const [olderBusy,setOlderBusy]=useState(false)
  const [messageError,setMessageError]=useState('')
  const [draft,setDraft]=useState('')
  const drafts=useRef(new Map<string|null,string>()),draftRef=useRef('')
  const [newMessages,setNewMessages]=useState(0)
  const [sending,setSending]=useState(false)
  const listRef=useRef<HTMLDivElement>(null)
  const layoutRef=useRef<HTMLDivElement>(null), threadTitleRef=useRef<HTMLElement>(null), searchRef=useRef<HTMLInputElement>(null)
  const previousContactRef=useRef<HTMLButtonElement|null>(null), restoreListFocus=useRef(false)
  const isMobile=()=>window.matchMedia?.('(max-width:760px)').matches??false
  const stickBottom=useRef(true), markedVisible=useRef(new Set<number>()), reading=useRef(false)
  const generation=useRef(0), requestMore=useRef(false), sendingRef=useRef(false)
  const selectedRef=useRef<Thread>(undefined)
  const historyRef=useRef(history)
  const loadLatestRef=useRef<(()=>Promise<void>)|null>(null)
  const pageRestore=useRef<{height:number;top:number}|null>(null)
  const unreadCount=(id:Thread)=>Number(unreads.find(row=>row.thread_user_id===id)?.unread_count??0)
  function avatar(id:string|null|undefined,name:string,small=false){return <span className={'team-chat-avatar'+(id===null?' team-chat-team':'')+(small?' team-chat-message-avatar':'')}>{id===null?<Users size={small?15:20}/>:id&&avatars[id]?<img src={avatars[id]} width={small?28:40} height={small?28:40} decoding="async" loading="lazy" alt=""/>:initial(name)}</span>}
  useEffect(()=>{let alive=true;void Promise.resolve(chat.rpc('crm_chat_avatars')).then(({data,error})=>{if(alive&&!error)setAvatars(Object.fromEntries((data??[]).filter(x=>safePhoto(x.avatar_path)).map(x=>[x.user_id,x.avatar_path])))}).catch(()=>{});return()=>{alive=false}},[userId])
  useEffect(()=>{
    const receive=(event:Event)=>{
      const detail=(event as CustomEvent<ChatUnreadDetail>).detail
      if(detail?.userId!==userId)return
      setUnreads(detail.rows);setUnreadReady(true)
      setSavedFormer(previous=>[...new Set([...previous,...detail.rows.filter(x=>x.thread_user_id!==null).map(x=>x.thread_user_id as string)])])
    }
    const receiveRoster=(event:Event)=>{
      const detail=(event as CustomEvent<ChatRosterDetail>).detail
      if(detail?.userId!==userId)return
      if(detail.rows){setRoster(detail.rows);setRosterReady(true);setRosterError('')}
      else {setRosterReady(false);setRosterError(detail.error??'Staff directory unavailable')}
    }
    const wake=()=>{if(!document.hidden)requestChatUnread(userId)}
    window.addEventListener(CHAT_UNREAD_EVENT,receive)
    window.addEventListener(CHAT_ROSTER_EVENT,receiveRoster)
    wake()
    return()=>{window.removeEventListener(CHAT_UNREAD_EVENT,receive);window.removeEventListener(CHAT_ROSTER_EVENT,receiveRoster)}
  },[userId])
  const pick=(id:Thread)=>{
    if(id===selectedRef.current)return
    if(selectedRef.current!==undefined){if(draftRef.current.trim())drafts.current.set(selectedRef.current,draftRef.current);else drafts.current.delete(selectedRef.current)}
    generation.current+=1;selectedRef.current=id;requestMore.current=false;setOlderBusy(false);setNewMessages(0)
    markedVisible.current=new Set();reading.current=false;stickBottom.current=true;pageRestore.current=null;readStatusRef.current={};setReadStatuses({})
    const empty={thread:id,rows:[],more:false};historyRef.current=empty;setHistory(empty)
    const restored=id===undefined?'':drafts.current.get(id)??'';draftRef.current=restored;setThread(id);setMessageError('');setDraft(restored);setBusy(id!==undefined)
  }
  useEffect(()=>{if(openThread)pick(openThread.thread)},[openThread?.version])
  // Use the actual visual viewport on mobile, where opening the keyboard may
  // not resize CSS vh/dvh. History remains independently scrollable.
  useEffect(()=>{
    const media=window.matchMedia('(max-width:760px)')
    const viewport=window.visualViewport
    let frame=0
    const measure=()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>{
        const layout=layoutRef.current
        if(!layout)return
        if(media.matches){
          const height=viewport?.height??window.innerHeight
          layout.style.setProperty('--chat-viewport-height',Math.floor(height)+'px')
          if(thread!==undefined&&stickBottom.current&&listRef.current)listRef.current.scrollTop=listRef.current.scrollHeight
          if(thread!==undefined&&document.activeElement instanceof HTMLTextAreaElement&&layout.contains(document.activeElement))document.activeElement.scrollIntoView({block:'nearest',behavior:'auto'})
        }else layout.style.removeProperty('--chat-viewport-height')
      })
    }
    measure();media.addEventListener('change',measure);window.addEventListener('resize',measure);viewport?.addEventListener('resize',measure)
    return()=>{cancelAnimationFrame(frame);media.removeEventListener('change',measure);window.removeEventListener('resize',measure);viewport?.removeEventListener('resize',measure)}
  },[thread])
  useEffect(()=>{
    if(!isMobile())return
    const frame=requestAnimationFrame(()=>{
      if(thread!==undefined){
        threadTitleRef.current?.focus({preventScroll:true})
        layoutRef.current?.scrollIntoView({block:'start',behavior:'auto'})
      }else if(restoreListFocus.current){
        restoreListFocus.current=false
        const target=previousContactRef.current?.isConnected?previousContactRef.current:searchRef.current
        target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest',behavior:'auto'})
      }
    })
    return()=>cancelAnimationFrame(frame)
  },[thread])
  const markVisible=useCallback(async()=>{
    const el=listRef.current, id=selectedRef.current
    if(id===undefined||!el||document.hidden||historyRef.current.thread!==id||reading.current)return
    const bounds=el.getBoundingClientRect()
    const viewportTop=window.visualViewport?.offsetTop??0,viewportBottom=viewportTop+(window.visualViewport?.height??window.innerHeight)
    if(bounds.height===0||bounds.bottom<=viewportTop||bounds.top>=viewportBottom)return
    const visibleIds:number[]=[]
    for(const msg of el.querySelectorAll<HTMLElement>('[data-incoming-id]')){
      const rect=msg.getBoundingClientRect()
      if(rect.top<Math.min(bounds.bottom,viewportBottom)&&rect.bottom>Math.max(bounds.top,viewportTop)){const value=Number(msg.dataset.incomingId);if(value>0){visibleIds.push(value)}}
    }
    const pending=visibleIds.filter(value=>!markedVisible.current.has(value)).slice(0,100)
    if(!pending.length)return
    const gen=generation.current;reading.current=true
    try{
      const {error}=await chat.rpc('crm_chat_mark_visible',{p_message_ids:pending})
      if(!error&&gen===generation.current){pending.forEach(value=>markedVisible.current.add(value));requestChatUnread(userId)}
    }catch{/* Keep unread; the next visible refresh retries. */}
    finally{if(gen===generation.current)reading.current=false}
  },[userId])
  useEffect(()=>{
    if(thread===undefined)return
    let alive=true,inFlight=false,queued=false,connected=false,lastChecked=0
    const gen=generation.current
    const load=async()=>{
      if(!alive||document.hidden||requestMore.current)return
      if(inFlight){queued=true;return}
      inFlight=true;lastChecked=Date.now()
      try{
        const {data,error}=await chat.rpc('crm_chat_history',{p_thread_user_id:thread,p_before_id:null,p_limit:PAGE})
        if(error)throw error
        if(!alive||gen!==generation.current)return
        const rows=data??[]
        const prev=historyRef.current
        if(prev.rows.length&&!stickBottom.current){const seenIds=new Set(prev.rows.map(m=>m.id));const added=rows.filter(m=>m.sender_id!==userId&&!seenIds.has(m.id)&&m.id>prev.rows[prev.rows.length-1].id).length;if(added)setNewMessages(n=>n+added)}
        const next={thread,rows:mergeMessages(prev.rows,rows),more:prev.rows.length>PAGE?prev.more:rows.length===PAGE}
        historyRef.current=next;setHistory(next);setMessageError('')
      }catch(e){if(alive&&gen===generation.current)setMessageError(errorText(e))}
      finally{inFlight=false;if(alive&&gen===generation.current){setBusy(false);if(queued){queued=false;void load()}}}
    }
    loadLatestRef.current=load
    const wake=()=>{if(!document.hidden){void load();void markVisible()}}
    wake()
    const connection=(e:Event)=>{const detail=(e as CustomEvent<ChatConnectionDetail>).detail;if(detail?.userId!==userId)return;connected=detail.connected;if(!connected)wake()}
    const message=(e:Event)=>{const detail=(e as CustomEvent<ChatMessageDetail>).detail;if(detail?.userId===userId&&detail.threadUserId===thread)wake()}
    window.addEventListener(CHAT_CONNECTION_EVENT,connection);window.addEventListener(CHAT_MESSAGE_EVENT,message)
    requestChatUnread(userId)
    const timer=window.setInterval(()=>{if(!document.hidden&&(!connected||Date.now()-lastChecked>=30000))wake()},POLL)
    window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake)
    return()=>{alive=false;loadLatestRef.current=null;window.clearInterval(timer);window.removeEventListener('focus',wake);window.removeEventListener(CHAT_CONNECTION_EVENT,connection);window.removeEventListener(CHAT_MESSAGE_EVENT,message);document.removeEventListener('visibilitychange',wake)}
  },[thread,markVisible,userId])
  useEffect(()=>{
    const el=listRef.current
    if(!el)return
    const previous=pageRestore.current
    if(previous){el.scrollTop=previous.top+el.scrollHeight-previous.height;pageRestore.current=null}
    else if(stickBottom.current)el.scrollTop=el.scrollHeight
    const frame=requestAnimationFrame(()=>void markVisible())
    return()=>cancelAnimationFrame(frame)
  },[history,markVisible])
  useEffect(()=>{
    if(thread===undefined)return
    let alive=true,inFlight=false,lastTeamReconcile=0
    const gen=generation.current
    const load=async()=>{
      if(!alive||inFlight||document.hidden||gen!==generation.current)return
      // Prefer current/recent visible sent messages. Confirmed direct receipts cannot revert.
      const rows=historyRef.current.rows.filter(m=>m.sender_id===userId)
      const el=listRef.current,bounds=el?.getBoundingClientRect()
      const inView=new Set<number>()
      if(el&&bounds)for(const msg of el.querySelectorAll<HTMLElement>('[data-own-id]')){
        const rect=msg.getBoundingClientRect()
        if(rect.top<Math.min(bounds.bottom,window.innerHeight)&&rect.bottom>Math.max(bounds.top,0))inView.add(Number(msg.dataset.ownId))
      }
      const candidates=[...rows.filter(m=>inView.has(m.id)),...rows.slice(-100).reverse()]
      const reconcileTeam=thread===null&&Date.now()-lastTeamReconcile>=60000
      const ids=[...new Set(candidates.map(m=>m.id))].filter(id=>{
        const r=readStatusRef.current[id]
        return thread===null?(reconcileTeam||!r||r.read_count<r.recipient_count):r?.read_count!==1
      }).slice(0,100)
      if(!ids.length)return
      inFlight=true
      try{
        const {data,error}=await chat.rpc('crm_chat_read_status',{p_message_ids:ids})
        if(!alive||gen!==generation.current||error)return
        const next={...readStatusRef.current}
        for(const r of data??[])next[r.message_id]=r
        readStatusRef.current=next;setReadStatuses(next);if(reconcileTeam)lastTeamReconcile=Date.now()
      }catch{/* Sent status remains visible; not confirmed as read. */}
      finally{inFlight=false}
    }
    const wake=()=>{void load()}
    refreshReadRef.current=wake;wake()
    const timer=window.setInterval(wake,3000)
    document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake)
    return()=>{alive=false;refreshReadRef.current=null;window.clearInterval(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake)}
  },[thread,userId])
  useEffect(()=>{refreshReadRef.current?.()},[history])
  const older=async()=>{
    if(thread===undefined||requestMore.current||!history.more||!history.rows.length)return
    const gen=generation.current;requestMore.current=true;setOlderBusy(true);setMessageError('')
    try{
      const {data,error}=await chat.rpc('crm_chat_history',{p_thread_user_id:thread,p_before_id:history.rows[0].id,p_limit:PAGE})
      if(error)throw error
      if(gen!==generation.current)return
      if(listRef.current)pageRestore.current={height:listRef.current.scrollHeight,top:listRef.current.scrollTop}
      const next={thread,rows:mergeMessages(historyRef.current.rows,data??[]),more:(data??[]).length===PAGE}
      historyRef.current=next;setHistory(next)
    }catch(e){if(gen===generation.current)setMessageError(errorText(e))}
    finally{if(gen===generation.current){requestMore.current=false;setOlderBusy(false)}}
  }
  const active=thread===null||roster.some(x=>x.user_id===thread)
  const send=async(e:FormEvent)=>{
    e.preventDefault();const text=draft.trim(), id=thread
    if(id===undefined||!text||text.length>MAX_BODY||!rosterReady||!active||sendingRef.current)return
    const gen=generation.current;sendingRef.current=true;setSending(true);setMessageError('')
    try{
      const {error}=await chat.rpc('crm_chat_send',{p_recipient_id:id,p_body:text})
      if(error)throw error
      drafts.current.delete(id);if(gen===generation.current){draftRef.current='';setDraft('');setNewMessages(0);stickBottom.current=true;window.dispatchEvent(new Event('vexora:clear-dirty'));await loadLatestRef.current?.()}
      requestChatUnread(userId)
    }catch(e){if(gen===generation.current)setMessageError(errorText(e))}
    finally{sendingRef.current=false;setSending(false)}
  }
  const current=roster.find(x=>x.user_id===thread)
  const visibleRows=history.thread===thread?history.rows:[]
  const formerName=visibleRows.find(x=>x.sender_id===thread)?.sender_name
  const name=thread===null?'Team broadcast':current?.display_name??formerName??'Former staff'
  const searchText=search.trim().toLowerCase()
  const activeRows=roster.filter(x=>x.display_name.toLowerCase().includes(searchText))
  const formerRows=savedFormer.filter(id=>!roster.some(x=>x.user_id===id)&&!searchText)
  function row(id:string|null,label:string,count:number,sub:string,online=false){
    return <button key={id??'team'} type="button" className={'team-chat-contact'+(thread===id?' selected':'')} onClick={e=>{previousContactRef.current=e.currentTarget;pick(id)}} aria-current={thread===id?'true':undefined}>
      {avatar(id,label)}
      <span className="team-chat-contact-name"><strong>{label}</strong><small className={online?'team-chat-online':undefined}>{online&&<i className="team-chat-online-dot"/>}{sub}</small></span>
      {count>0&&<span className="team-chat-count" aria-label={count+' unread'}>{count>99?'99+':count}</span>}
    </button>
  }
  return <section className={'content-section team-chat'+(thread!==undefined?' team-chat-thread-open':'')}>
    <div className="page-heading"><div><p className="eyebrow">PRIVATE WORKSPACE</p><h1>Team chat</h1><p className="muted">Direct messages and team broadcasts. Only active staff have access; messages expire after 7 days.</p></div><div className="team-chat-notification-setting"><button type="button" className="secondary-btn" disabled={notificationBusy} aria-pressed={notificationOn} onClick={async()=>{setNotificationBusy(true);try{setNotificationNote(await toggleChatNotifications(userId));setNotificationOn(chatNotificationEnabled(userId))}finally{setNotificationBusy(false)}}}>{notificationOn?'Turn off desktop alerts':'Enable desktop alerts & sound'}</button><small className="muted">Browser and system notification sound settings apply.</small>{notificationNote&&<small role="status">{notificationNote}</small>}</div></div>
    <div ref={layoutRef} className={'team-chat-layout panel'+(thread!==undefined?' thread-selected':'')}>
      <aside className="team-chat-roster" aria-label="Conversations">
        <div className="team-chat-search"><Search size={17}/><input ref={searchRef} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search staff by name" aria-label="Search staff by name"/></div>
        {rosterError&&<p className="error-text" role="alert">{rosterError}</p>}
        {(!searchText||'team broadcast'.includes(searchText))&&row(null,'Team broadcast',unreadCount(null),'Everyone on the active team')}
        <p className="team-chat-list-label">DIRECT MESSAGES</p>
        {!rosterReady&&!rosterError&&<p className="muted">Loading team…</p>}
        {activeRows.map(x=>row(x.user_id,x.display_name,unreadReady?unreadCount(x.user_id):Number(x.unread_count),presence(x),x.online))}
        {formerRows.map((id,i)=>row(id,'Former staff '+(i+1),unreadCount(id),'Read-only history'))}
        {rosterReady&&activeRows.length===0&&formerRows.length===0&&<p className="muted team-chat-empty-list">No matching team members.</p>}
      </aside>
      {thread===undefined?<div className="team-chat-placeholder"><MessageCircle size={42}/><h2>Start a conversation</h2><p className="muted">Select a staff member or broadcast to the team.</p></div>:
        <div className="team-chat-thread">
          <header ref={threadTitleRef} tabIndex={-1} aria-label={'Conversation with '+name} className="team-chat-header"><button type="button" className="icon-btn team-chat-back" onClick={()=>{restoreListFocus.current=true;pick(undefined)}} aria-label="Back to conversations"><ArrowLeft size={21}/></button>{avatar(thread,name)}<div><strong>{name}</strong><small>{thread===null?'Visible to all active staff':current?presence(current):'Read-only conversation'}</small></div><button type="button" className="icon-btn team-chat-refresh" title="Refresh messages" aria-label="Refresh messages" onClick={()=>void loadLatestRef.current?.()} disabled={busy}><RefreshCw size={17}/></button></header>
          <div className="team-chat-messages" ref={listRef} tabIndex={0} aria-busy={busy} role="log" aria-label={'Messages in '+name} aria-live="polite" aria-relevant="additions text" onScroll={()=>{if(listRef.current){const el=listRef.current;stickBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<65;if(stickBottom.current)setNewMessages(0)};void markVisible()}}>
            <p className="team-chat-expiry">History is retained for 7 days</p>
            {history.more&&<button type="button" className="secondary-btn team-chat-older" onClick={()=>void older()} disabled={olderBusy}>{olderBusy?'Loading…':'Load older messages'}</button>}
            {busy&&<p className="muted team-chat-empty-list">Loading messages…</p>}
            {!busy&&visibleRows.length===0&&<p className="muted team-chat-empty-list">No messages yet. Start the conversation.</p>}
            {visibleRows.map((m,i)=><div key={m.id} className="team-chat-message-item">
              {(i===0||day(visibleRows[i-1].created_at)!==day(m.created_at))&&<div className="team-chat-day">{day(m.created_at)}</div>}
              <div className={'team-chat-message-line'+(m.sender_id===userId?' mine':'')}>
              {m.sender_id!==userId&&avatar(m.sender_id,m.sender_name,true)}
              <article className={'team-chat-message'+(m.sender_id===userId?' mine':'')} data-incoming-id={m.sender_id===userId?undefined:m.id} data-own-id={m.sender_id===userId?m.id:undefined}>
                {m.sender_id!==userId&&<strong>{m.sender_name}</strong>}
                <p>{m.body}</p><small className="team-chat-message-meta"><time dateTime={m.created_at}>{time(m.created_at)}</time>{m.sender_id===userId&&(()=>{const r=readStatuses[m.id],read=Boolean(r&&r.recipient_count>0&&r.read_count>=r.recipient_count);const title=m.recipient_id===null?(r?`Read by ${r.read_count} of ${r.recipient_count} current active recipients`:'Sent · read status checking'):(read?'Read by recipient':r?'Sent · not marked read':'Sent · read status checking');return <span className={'team-chat-read-tick'+(read?' read':'')} title={title} aria-label={title}>{m.recipient_id===null&&r&&<span>{r.read_count}/{r.recipient_count}</span>}{read?<CheckCheck size={15} aria-hidden="true"/>:<Check size={15} aria-hidden="true"/>}</span>})()}</small>
              </article>{m.sender_id===userId&&avatar(m.sender_id,m.sender_name,true)}</div>
            </div>)}
          </div>
          {newMessages>0&&<button type="button" className="secondary-btn team-chat-jump" aria-label="Jump to latest messages" onClick={()=>{stickBottom.current=true;setNewMessages(0);if(listRef.current)listRef.current.scrollTop=listRef.current.scrollHeight;void markVisible()}}>{newMessages} new message{newMessages===1?'':'s'} · Jump to latest ↓</button>}{messageError&&<p role="alert" className="team-chat-error error-text">{messageError}</p>}
          {rosterReady&&active?<form className="team-chat-composer" onSubmit={send}>
            {thread===null&&<label className="team-chat-broadcast-note" htmlFor="team-chat-message">Broadcast: everyone on the active team will see this message.</label>}
            <div className="team-chat-input-row"><textarea id="team-chat-message" aria-label="Message" rows={2} maxLength={MAX_BODY} value={draft} onChange={e=>{draftRef.current=e.target.value;setDraft(e.target.value)}} placeholder="Type a message…" enterKeyHint="enter" disabled={sending} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!isMobile()){e.preventDefault();e.currentTarget.form?.requestSubmit()}}}/><button type="submit" className="primary-btn team-chat-send" disabled={sending||!draft.trim()} aria-label={thread===null?'Send broadcast':'Send message'}><Send size={19}/></button></div><small className="team-chat-char-count">{draft.length}/{MAX_BODY} <span className="team-chat-keyboard-hint"> · Shift+Enter for new line</span></small>
          </form>:<p className="muted team-chat-readonly">{rosterReady?'This account is no longer active. History is read-only.':'Checking team access…'}</p>}
        </div>}
    </div>
  </section>
}
