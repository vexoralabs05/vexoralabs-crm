import { EXPENSE_TRANSFER_FEE } from '../lib/overview-finance.ts'
export type FinanceJournalEntry={event_type:string;source_table:string;amount:number;expense_transfer_fee?:number|null;occurred_on:string}
const cents=(n:number)=>Math.round(Number(n)*100)
export const expenseFee=(x:FinanceJournalEntry)=>x.source_table==='expenses'&&['EXPENSE_ACCRUED','EXPENSE_PAID'].includes(x.event_type)?x.expense_transfer_fee??EXPENSE_TRANSFER_FEE:0
export const journalValue=(x:FinanceJournalEntry)=>(cents(x.amount)+cents(expenseFee(x)))/100
const dollars=(n:number)=>n/100
export function financeSummary(rows:FinanceJournalEntry[]){
 const raw=(type:string)=>rows.filter(x=>x.event_type===type).reduce((n,x)=>n+cents(x.amount),0)
 const fees=(type:string)=>rows.filter(x=>x.event_type===type).reduce((n,x)=>n+cents(expenseFee(x)),0)
 const booked=raw('SALE'),received=raw('PAYMENT_RECEIVED'),refund=raw('REFUND'),accruedBase=raw('EXPENSE_ACCRUED'),accruedFee=fees('EXPENSE_ACCRUED'),paidBase=raw('EXPENSE_PAID'),paidFee=fees('EXPENSE_PAID')
 const cost=accruedBase+accruedFee,paidCost=paidBase+paidFee
 return {revenue:dollars(booked),cashIn:dollars(received),refunds:dollars(refund),expenses:dollars(cost),expenseBase:dollars(accruedBase),expenseFees:dollars(accruedFee),paidBase:dollars(paidBase),paidFees:dollars(paidFee),cashOut:dollars(paidCost+refund),profit:dollars(booked-refund-cost),netCash:dollars(received-refund-paidCost)}
}
export type FinanceSlice={name:string;amount:number;color:string}
export function financeComposition(inflow:number,baseCost:number,fees:number,refunds:number,remainderName:string){
 const net=cents(inflow)-cents(baseCost)-cents(fees)-cents(refunds)
 const source:FinanceSlice[]=[{name:'Base expenses',amount:baseCost,color:'#f0ae60'},{name:'Transfer fees',amount:fees,color:'#8b8df4'},{name:'Refunds',amount:refunds,color:'#eb737d'}]
 if(net>0)source.push({name:remainderName,amount:dollars(net),color:'#48bd95'})
 const slices=source.filter(x=>x.amount>0)
 const denominator=slices.reduce((sum,x)=>sum+cents(x.amount),0)/100
 return {slices,denominator,net:dollars(net),loss:net<0}
}
