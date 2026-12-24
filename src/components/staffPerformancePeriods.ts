export type StaffMode='Today'|'Daily'|'Monthly'|'Custom'
export const shiftMonth=(month:string,n:number)=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7)}
export const shiftDay=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
export const monthEnd=(month:string)=>shiftDay(shiftMonth(month,1)+'-01',-1)
export const periodSpan=(from:string,to:string,monthly:boolean)=>monthly?(Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5,7))-Number(from.slice(5,7))+1:Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1
const dayValid=(x:string)=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&shiftDay(x,0)===x
const monthValid=(x:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x)
export function validStaffPeriod(from:string,to:string,today:string,monthly:boolean){
 if(monthly)return monthValid(from)&&monthValid(to)&&from<=to&&to<=today.slice(0,7)&&from>=shiftMonth(today.slice(0,7),-59)
 return dayValid(from)&&dayValid(to)&&from<=to&&to<=today&&periodSpan(from,to,false)<=366
}
export function dailyCoverage(from:string,to:string,first:string,today:string){
 if(!dayValid(first)||!dayValid(today)||!validStaffPeriod(from,to,today,false))return {available:false,firstCovered:null,trackedDays:0,partial:false}
 if(to<first)return {available:false,firstCovered:null,trackedDays:0,partial:false}
 const firstCovered=from>first?from:first
 return {available:true,firstCovered,trackedDays:periodSpan(firstCovered,to,false),partial:from<=first||to===today}
}
export function dailyBucketTracked(day:string,first:string,today:string){
 return dayValid(day)&&dayValid(first)&&dayValid(today)&&day>=first&&day<=today
}

export type StaffRange={from:string;to:string}
type SharedStaffScope={today:string;month:string;start:string;through:string}
/** Shared scope stays live for Daily and default Monthly; explicit ranges remain pinned. */
export function resolveStaffPeriod(scope:SharedStaffScope,mode:StaffMode,monthlyRange:StaffRange|null,customRange:StaffRange|null):StaffRange{
 switch(mode){
  case 'Today':return {from:scope.today,to:scope.today}
  case 'Daily':return {from:scope.start,to:scope.through}
  case 'Monthly':return monthlyRange??{from:scope.month,to:scope.month}
  case 'Custom':return customRange??{from:scope.start,to:scope.through}
 }
}
