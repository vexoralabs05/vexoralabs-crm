// Asia/Colombo calendar: business dates are ISO date-only values, never browser local dates.
export const BUSINESS_TZ='Asia/Colombo'
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:BUSINESS_TZ,year:'numeric',month:'2-digit',day:'2-digit'})
export function colomboDay(now:Date=new Date()){
 const p=fmt.formatToParts(now)
 const get=(type:string)=>p.find(x=>x.type===type)?.value
 return `${get('year')}-${get('month')}-${get('day')}`
}
export function shiftBusinessMonth(month:string,offset:number){
 const [year,m]=month.split('-').map(Number)
 return new Date(Date.UTC(year,m-1+offset,1)).toISOString().slice(0,7)
}
export function nextBusinessDay(day:string){
 const date=new Date(day+'T00:00:00Z')
 date.setUTCDate(date.getUTCDate()+1)
 return date.toISOString().slice(0,10)
}
export function lastBusinessDay(month:string){
 const next=new Date(shiftBusinessMonth(month,1)+'-01T00:00:00Z')
 next.setUTCDate(0)
 return next.toISOString().slice(0,10)
}
export function validBusinessMonth(month:string){
 return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)&&month>='2000-01'
}
// null follows the moving business calendar. A historical month is pinned until
// the user explicitly selects current or another month.
export function selectBusinessMonth(value:string,today:string):string|null|undefined{
 if(value==='')return null
 if(!validBusinessMonth(value)||value>today.slice(0,7))return undefined
 return value===today.slice(0,7)?null:value
}
export function businessPeriod(today:string,pinnedMonth:string|null){
 const currentMonth=today.slice(0,7)
 const month=pinnedMonth&&validBusinessMonth(pinnedMonth)&&pinnedMonth<=currentMonth?pinnedMonth:currentMonth
 const followsCurrent=pinnedMonth===null||month!==pinnedMonth
 const start=month+'-01',nextMonth=shiftBusinessMonth(month,1)+'-01'
 const lastDay=lastBusinessDay(month),through=lastDay<today?lastDay:today
 return {today,currentMonth,month,followsCurrent,start,through,endExclusive:nextBusinessDay(through),nextMonth,lastDay}
}
export type BusinessPeriod=ReturnType<typeof businessPeriod>
// Colombo currently observes UTC+05:30 year round. Recompute after every clock tick,
// focus or visibility event; cap timer so clock corrections recover promptly.
export function millisecondsToBusinessMidnight(now:Date){
 return Math.max(1,Date.parse(nextBusinessDay(colomboDay(now))+'T00:00:00+05:30')-now.getTime()+25)
}
