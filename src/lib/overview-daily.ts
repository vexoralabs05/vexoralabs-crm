// Daily dashboard values use the existing finance formulas and business dates.
import {periodSummary} from './overview-finance.ts'
import type {OrderTotal,ExpenseTotal,RefundTotal,FinanceEvent} from './overview-finance.ts'

export type DailyOverviewRow={date:string;label:string;Sales:number;Expenses:number;Received:number;Paid:number;Profit:number;NetCash:number;orders:number}
export function dailyOverviewRows(orders:OrderTotal[],expenses:ExpenseTotal[],refunds:RefundTotal[],events:FinanceEvent[],start:string,through:string){
 const rows:DailyOverviewRow[]=[]
 const cursor=new Date(start+'T00:00:00Z'),end=new Date(through+'T00:00:00Z')
 if(!Number.isFinite(cursor.getTime())||!Number.isFinite(end.getTime()))return rows
 // The selected business period is one month. Avoid unbounded loops on bad input.
 for(let i=0;i<31&&cursor<=end;i++,cursor.setUTCDate(cursor.getUTCDate()+1)){
  const date=cursor.toISOString().slice(0,10)
  const s=periodSummary(orders,expenses,refunds,events,date,date)
  rows.push({date,label:cursor.toLocaleDateString('en-GB',{month:'short',day:'numeric',timeZone:'UTC'}),Sales:s.booked,Expenses:s.accrued,Received:s.cashIn,Paid:s.cashOut,Profit:s.profit,NetCash:s.cashNet,orders:s.count})
 }
 return rows
}
export function miniTrendPoints(values:number[],width=100,height=24){
 if(values.length<2||values.some(v=>!Number.isFinite(v)))return ''
 const min=Math.min(...values),range=Math.max(...values)-min
 return values.map((v,i)=>[(i/(values.length-1)*width).toFixed(2),(range?height-2-(v-min)/range*(height-4):height/2).toFixed(2)].join(',')).join(' ')
}
