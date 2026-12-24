// Financial figures are expressed in LKR; calculate using integer cents.
export const EXPENSE_TRANSFER_FEE = 25
export type MoneyRow = { amount: number }
export type FinanceEvent = MoneyRow & { occurred_on: string; event_type: string; expense_transfer_fee?:number|null }
export type OrderTotal = { order_date:string; total_amount:number; status:string }
export type ExpenseTotal = MoneyRow & { expense_date:string; payment_status:string; transfer_fee?:number|null; category?:string }
export type RefundTotal = MoneyRow & { refund_date:string; status:string }
export type Baseline = { opening_date:string; opening_amount:number|null; bank_as_of:string; bank_balance:number|null; prior_result:number|null; previous_profit_month?:string; previous_profit_amount?:number|null }
const cents=(n:number)=>Math.round(Number(n)*100)
const sum=<T>(rows:T[],amount:(row:T)=>number)=>rows.reduce((total,row)=>total+cents(amount(row)),0)/100
const inside=(d:string,from:string,to:string)=>d>=from&&d<=to
export function periodSummary(orders:OrderTotal[],expenses:ExpenseTotal[],refunds:RefundTotal[],events:FinanceEvent[],from:string,to:string){
 const validOrders=orders.filter(x=>inside(x.order_date,from,to)&&!['DRAFT','CANCELLED','VOIDED'].includes(x.status))
 const costs=expenses.filter(x=>inside(x.expense_date,from,to)&&x.payment_status!=='VOIDED')
 const booked=sum(validOrders,x=>x.total_amount)
 const accruedBase=sum(costs,x=>x.amount)
 const accruedFees=sum(costs,x=>x.transfer_fee??EXPENSE_TRANSFER_FEE)
 const accrued=(cents(accruedBase)+cents(accruedFees))/100
 const completedRefunds=sum(refunds.filter(x=>x.status==='COMPLETED'&&inside(x.refund_date,from,to)),x=>x.amount)
 const pending=sum(costs.filter(x=>['UNPAID','PARTIALLY_PAID'].includes(x.payment_status)),x=>x.amount+(x.transfer_fee??EXPENSE_TRANSFER_FEE))
 const cash=events.filter(x=>inside(x.occurred_on,from,to))
 const cashIn=sum(cash.filter(x=>x.event_type==='PAYMENT_RECEIVED'),x=>x.amount)
 const paidFees=sum(cash.filter(x=>x.event_type==='EXPENSE_PAID'),x=>x.expense_transfer_fee??EXPENSE_TRANSFER_FEE)
 const cashOut=sum(cash.filter(x=>['EXPENSE_PAID','REFUND'].includes(x.event_type)),x=>x.amount+(x.event_type==='EXPENSE_PAID'?(x.expense_transfer_fee??EXPENSE_TRANSFER_FEE):0))
 return {booked,accrued,accruedBase,accruedFees,paidFees,refunds:completedRefunds,pending,cashIn,cashOut,profit:(cents(booked)-cents(completedRefunds)-cents(accrued))/100,cashNet:(cents(cashIn)-cents(cashOut))/100,count:validOrders.length}
}
export function projectedFunds(baseline:Baseline,events:FinanceEvent[],asOf:string):number|null{
 if(baseline.opening_amount===null||asOf<baseline.opening_date)return null
 const {cashNet}=periodSummary([],[],[],events,baseline.opening_date,asOf)
 return (cents(baseline.opening_amount)+cents(cashNet))/100
}
export function parseBaseline(raw:unknown,today:string):Baseline{
 const base:Baseline={opening_date:today.slice(0,7)+'-01',opening_amount:null,bank_as_of:today,bank_balance:null,prior_result:null,previous_profit_month:previousMonth(today.slice(0,7)),previous_profit_amount:null}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return base
 const x=raw as Record<string,unknown>
 const date=(value:unknown,fallback:string)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value<=today?value:fallback
 const amount=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<1e12?value:null
 return {opening_date:date(x.opening_date,base.opening_date),opening_amount:amount(x.opening_amount),bank_as_of:date(x.bank_as_of,today),bank_balance:amount(x.bank_balance),prior_result:amount(x.prior_result),previous_profit_month:typeof x.previous_profit_month==='string'&&/^\d{4}-\d{2}$/.test(x.previous_profit_month)?x.previous_profit_month:base.previous_profit_month,previous_profit_amount:amount(x.previous_profit_amount)}
}
export function monthEnd(month:string){const [year,n]=month.split('-').map(Number);return new Date(Date.UTC(year,n,0)).toISOString().slice(0,10)}
export function previousMonth(month:string){const [year,n]=month.split('-').map(Number);return new Date(Date.UTC(year,n-2,1)).toISOString().slice(0,7)}
export function inferredOpening(actual:number,events:FinanceEvent[],from:string,to:string){const {cashNet}=periodSummary([],[],[],events,from,to);return (cents(actual)-cents(cashNet))/100}

export function hasProfitRecords(orders:OrderTotal[],expenses:ExpenseTotal[],refunds:RefundTotal[],from:string,to:string){
 return orders.some(x=>inside(x.order_date,from,to)&&!['DRAFT','CANCELLED','VOIDED'].includes(x.status))||expenses.some(x=>inside(x.expense_date,from,to)&&x.payment_status!=='VOIDED')||refunds.some(x=>inside(x.refund_date,from,to)&&x.status==='COMPLETED')
}
export function expenseCategoryBreakdown(rows:ExpenseTotal[],from:string,to:string){
 const groups=new Map<string,number>()
 for(const x of rows)if(inside(x.expense_date,from,to)&&x.payment_status!=='VOIDED'){
  const key=x.category||'OTHER';groups.set(key,(groups.get(key)??0)+cents(x.amount)+cents(x.transfer_fee??EXPENSE_TRANSFER_FEE))
 }
 return [...groups.entries()].map(([category,total])=>({category,amount:total/100})).sort((a,b)=>b.amount-a.amount)
}
export function profitGrowth(now:number,prior:number|null){
 if(prior===null)return null
 return {difference:(cents(now)-cents(prior))/100,percent:prior>0?(now-prior)/prior*100:null}
}
