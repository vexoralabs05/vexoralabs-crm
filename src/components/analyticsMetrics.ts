import { supabase } from '../lib/supabase'
export const TZ = 'Asia/Colombo'
export const EXPENSE_TRANSFER_FEE = 25 // Default for older expense/journal entries; zero is a valid explicit fee.
const transferFee=(value:number|null|undefined)=>value!==null&&value!==undefined&&Number(value)===0?0:EXPENSE_TRANSFER_FEE
export const money = (n:number) => new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2}).format(n)
export const dayInColombo = (date:Date) => {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
  const part=(type:string)=>parts.find(p=>p.type===type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
export const addDays = (day:string,n:number) => { const d=new Date(day+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10) }
const localMidnightUtc=(day:string)=>new Date(Date.parse(day+'T00:00:00Z')-330*60_000).toISOString()
export type Period={start:string;end:string} // end exclusive
export const validOrder=(row:{status:string})=>!['DRAFT','CANCELLED','VOIDED'].includes(row.status)
export const within=(date:string,period:Period)=>date>=period.start&&date<period.end
export const validExpense=(row:{payment_status:string})=>row.payment_status!=='VOIDED'
type Order={id:string;order_date:string;total_amount:number;status:string;customer_id:string|null}
type Payment={id:string;amount:number;payment_date:string;status:string}
type Refund={id:string;amount:number;refund_date:string;status:string}
type Expense={id:string;amount:number;expense_date:string;payment_status:string;division:string;category:string;transfer_fee?:number|null}
type CostPayment={id:string;amount:number;occurred_on:string;expense_transfer_fee?:number|null}
type Customer={id:string;created_at:string}
type Line={id:string;order_id:string;product_id:string|null;item_name:string;division:string;quantity:number;unit_cost:number|null;line_total:number}
type Subscription={id:string;status:string;expiry_date:string}
export type AnalyticsData={orders:Order[];payments:Payment[];refunds:Refund[];expenses:Expense[];costPayments:CostPayment[];customers:Customer[];items:Line[];subscriptions:Subscription[]}
export const emptyAnalytics:AnalyticsData={orders:[],payments:[],refunds:[],expenses:[],costPayments:[],customers:[],items:[],subscriptions:[]}

type QueryPage<T>={data:T[]|null;error:{message:string}|null}
async function paged<T>(query:(from:number,to:number)=>PromiseLike<QueryPage<T>>):Promise<T[]> {
  const rows:T[]=[]
  const limit=500
  for(let start=0;;start+=limit){
    const {data,error}=await query(start,start+limit-1)
    if(error)throw new Error(error.message)
    rows.push(...(data??[]))
    if(!data||data.length<limit)break
  }
  return rows
}
export async function loadAnalytics(period:Period, includeSubscriptions=true):Promise<AnalyticsData>{
  const {start,end}=period
  const [orders,payments,refunds,expenses,costPayments,customers,subscriptions]=await Promise.all([
    paged<Order>((a,b)=>supabase.from('orders').select('id,order_date,total_amount,status,customer_id').gte('order_date',start).lt('order_date',end).order('id').range(a,b)),
    paged<Payment>((a,b)=>supabase.from('payments').select('id,amount,payment_date,status').gte('payment_date',start).lt('payment_date',end).order('id').range(a,b)),
    paged<Refund>((a,b)=>supabase.from('refunds').select('id,amount,refund_date,status').gte('refund_date',start).lt('refund_date',end).order('id').range(a,b)),
    paged<Expense>((a,b)=>supabase.from('expenses').select('id,amount,expense_date,payment_status,division,category,transfer_fee').gte('expense_date',start).lt('expense_date',end).order('id').range(a,b)),
    paged<CostPayment>((a,b)=>supabase.from('financial_transactions').select('id,amount,occurred_on,expense_transfer_fee').eq('event_type','EXPENSE_PAID').eq('source_table','expenses').like('event_key','EXPENSE_PAID:%').gte('occurred_on',start).lt('occurred_on',end).order('id').range(a,b)),
    paged<Customer>((a,b)=>supabase.from('customers').select('id,created_at').lt('created_at',localMidnightUtc(end)).order('id').range(a,b)),
    includeSubscriptions?paged<Subscription>((a,b)=>supabase.from('subscriptions').select('id,status,expiry_date').order('id').range(a,b)):Promise.resolve([])
  ])
  const items:Line[]=[]
  const ids=orders.filter(validOrder).map(o=>o.id)
  for(let i=0;i<ids.length;i+=100){
    const chunk=ids.slice(i,i+100)
    items.push(...await paged<Line>((a,b)=>supabase.from('order_items').select('id,order_id,product_id,item_name,division,quantity,unit_cost,line_total').in('order_id',chunk).order('id').range(a,b)))
  }
  return {orders,payments,refunds,expenses,costPayments,customers,items,subscriptions}
}
const total=<T,>(rows:T[],value:(row:T)=>number)=>rows.reduce((sum,row)=>sum+Number(value(row)||0),0)
export function summarize(data:AnalyticsData,period:Period) {
  const orders=data.orders.filter(o=>validOrder(o)&&within(o.order_date,period))
  const ids=new Set(orders.map(o=>o.id))
  const items=data.items.filter(item=>ids.has(item.order_id))
  const expenses=data.expenses.filter(e=>within(e.expense_date,period)&&validExpense(e))
  const sales=total(orders,o=>o.total_amount)
  const cash=total(data.payments.filter(p=>within(p.payment_date,period)&&p.status==='RECEIVED'),p=>p.amount)
  const refunds=total(data.refunds.filter(r=>within(r.refund_date,period)&&r.status==='COMPLETED'),r=>r.amount)
  const accruedBase=total(expenses,e=>e.amount)
  const accruedFees=total(expenses,e=>transferFee(e.transfer_fee))
  const accrued=accruedBase+accruedFees
  const paidRows=data.costPayments.filter(p=>within(p.occurred_on,period))
  const paidBase=total(paidRows,p=>p.amount)
  const paidFees=total(paidRows,p=>transferFee(p.expense_transfer_fee))
  const paid=paidBase+paidFees
  const unpaid=total(expenses.filter(e=>e.payment_status==='UNPAID'),e=>Number(e.amount)+transferFee(e.transfer_fee))
  const partiallyPaid=total(expenses.filter(e=>e.payment_status==='PARTIALLY_PAID'),e=>Number(e.amount)+transferFee(e.transfer_fee))
  const costed=items.filter(item=>item.unit_cost!==null&&item.unit_cost!==undefined)
  const margin=total(costed,item=>item.line_total-Number(item.unit_cost)*item.quantity)
  const customerDates=new Map(data.customers.map(c=>[c.id,dayInColombo(new Date(c.created_at))]))
  const returning=new Set(orders.map(o=>o.customer_id).filter(id=>id&&customerDates.has(id)&&(customerDates.get(id)??'')<period.start)).size
  return {orders:orders.length,items,sales,cash,refunds,accrued,accruedBase,accruedFees,paid,paidBase,paidFees,unpaid,partiallyPaid,
    netCash:cash-refunds-paid,recordedResult:sales-refunds-accrued,
    margin,costedLines:costed.length,uncostedLines:items.length-costed.length,
    customers:data.customers.filter(c=>within(dayInColombo(new Date(c.created_at)),period)).length,
    returning,averageOrder:orders.length?sales/orders.length:0,
    ipOrders:new Set(items.filter(x=>x.item_name.includes('[LK IP Included]')).map(x=>x.order_id)).size}
}
export function monthlySeries(data:AnalyticsData,period:Period) {
  const months=[]
  const cursor=new Date(period.start.slice(0,7)+'-01T00:00:00Z')
  while(cursor.toISOString().slice(0,10)<period.end) {
    const from=cursor.toISOString().slice(0,10)
    cursor.setUTCMonth(cursor.getUTCMonth()+1)
    const to=cursor.toISOString().slice(0,10)
    const s=summarize(data,{start:from<period.start?period.start:from,end:to>period.end?period.end:to})
    months.push({month:from.slice(0,7),label:new Date(from+'T00:00:00Z').toLocaleDateString('en',{month:'short',year:'2-digit',timeZone:'UTC'}),
      sales:s.sales,refunds:s.refunds,accrued:s.accrued,accruedBase:s.accruedBase,accruedFees:s.accruedFees,paid:s.paid,paidBase:s.paidBase,paidFees:s.paidFees,cash:s.cash,netCash:s.netCash,result:s.recordedResult,customers:s.customers})
  }
  return months
}
export function ranks(items:Line[],key:'division'|'product') {
  const map=new Map<string,{key:string;name:string;sales:number;qty:number;costed:number;lines:number;margin:number}>()
  for(const x of items){
    const id=key==='division'?x.division||'OTHER':x.product_id||x.item_name
    const value=map.get(id)??{key:id,name:key==='division'?id:x.item_name,sales:0,qty:0,costed:0,lines:0,margin:0}
    value.sales+=Number(x.line_total);value.qty+=Number(x.quantity);value.lines++
    if(x.unit_cost!==null&&x.unit_cost!==undefined){ value.costed++;value.margin+=Number(x.line_total)-Number(x.unit_cost)*Number(x.quantity) }
    map.set(id,value)
  }
  return [...map.values()].sort((a,b)=>b.sales-a.sales)
}
export function comparablePeriods(today=dayInColombo(new Date())) {
  const [year,month,day]=today.split('-').map(Number)
  const currentStart=today.slice(0,7)+'-01'
  const previousStart=new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,10)
  const comparableDay=Math.min(day,new Date(Date.UTC(year,month-1,0)).getUTCDate())
  return {today,current:{start:currentStart,end:addDays(today,1)},previous:{start:previousStart,end:addDays(previousStart,comparableDay)},comparableDay,
    currentTitle:new Date(currentStart+'T00:00:00Z').toLocaleDateString('en',{month:'long',year:'numeric',timeZone:'UTC'}),
    previousTitle:new Date(previousStart+'T00:00:00Z').toLocaleDateString('en',{month:'long',year:'numeric',timeZone:'UTC'})}
}
export function deltaLabel(current:number,previous:number) {
  if(previous===0)return current===0?'0%':current>0?'New':'No baseline'
  const pct=(current-previous)/Math.abs(previous)*100
  return `${pct>=0?'+':''}${pct.toFixed(1)}%`
}
