import {createContext,useContext,useEffect,useMemo,useState} from 'react'
import type {ReactNode} from 'react'
import {businessPeriod,colomboDay,millisecondsToBusinessMidnight,selectBusinessMonth,shiftBusinessMonth} from '../lib/business-period'
import type {BusinessPeriod} from '../lib/business-period'
type PeriodContext=BusinessPeriod&{selectMonth:(month:string)=>void}
const Context=createContext<PeriodContext|null>(null)
export function useColomboClock(){
 const [today,setToday]=useState(colomboDay)
 useEffect(()=>{
  let timer:number
  const update=()=>{
   window.clearTimeout(timer)
   const now=new Date()
   setToday(colomboDay(now))
   timer=window.setTimeout(update,Math.min(60_000,millisecondsToBusinessMidnight(now)))
  }
  update()
  window.addEventListener('focus',update)
  document.addEventListener('visibilitychange',update)
  return()=>{window.clearTimeout(timer);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)}
 },[])
 return today
}
export function useSharedPeriod(today:string){
 const [pinned,setPinned]=useState<string|null>(null)
 const scope=useMemo(()=>businessPeriod(today,pinned),[today,pinned])
 return useMemo(()=>({...scope,selectMonth:(month:string)=>{const next=selectBusinessMonth(month,today);if(next!==undefined)setPinned(next)}}),[scope,today])
}
export function BusinessPeriodProvider({value,children}:{value:PeriodContext;children:ReactNode}){
 return <Context.Provider value={value}>{children}</Context.Provider>
}
export function useBusinessPeriod(){
 const value=useContext(Context)
 if(!value)throw Error('Business period provider required')
 return value
}
export function BusinessPeriodPicker({disabled=false,label='Reporting month',onSelect}:{disabled?:boolean;label?:string;onSelect?:(month:string)=>void}){
 const p=useBusinessPeriod(),pick=onSelect??p.selectMonth
 const previous=shiftBusinessMonth(p.currentMonth,-1)
 return <div className="business-period-picker" aria-label={label}>
  <label>{label}<input aria-label={label} type="month" min="2000-01" max={p.currentMonth} value={p.month} disabled={disabled} onChange={e=>{if(e.target.value)pick(e.target.value)}}/></label>
  <div className="business-period-buttons"><button type="button" className="secondary-btn compact" disabled={disabled} aria-pressed={p.followsCurrent} onClick={()=>pick('')}>Current month · auto</button><button type="button" className="secondary-btn compact" disabled={disabled} aria-pressed={!p.followsCurrent&&p.month===previous} onClick={()=>pick(previous)}>Previous month</button></div>
  <small className="muted" role="status">{p.followsCurrent?'Follows Sri Lanka month automatically':'Pinned historical month'} · {p.start} to {p.through} (Colombo)</small>
 </div>
}
