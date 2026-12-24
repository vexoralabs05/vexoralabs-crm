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
type Payment={id:string;amount:number;payment_date:string;status:string;order_id?:string}
type Refund={id:string;amount:number;refund_date:string;status:string;order_id?:string}
type Expense={id:string;amount:number;expense_date:string;payment_status:string;division:string;category:string;transfer_fee?:number|null;product_id?:string|null}
type CostPayment={id:string;amount:number;occurred_on:string;expense_transfer_fee?:number|null}
type Customer={id:string;created_at:string}
type Line={id:string;order_id:string;product_id:string|null;item_name:string;division:string;quantity:number;unit_cost?:number|null;line_total:number;price_id?:string|null;sku_snapshot?:string|null;unit_price?:number}
type Subscription={id:string;status:string;expiry_date:string}
type CatalogProduct={id:string;name:string;sku:string;division:string;is_active:boolean}
type VpnPriceMeta={id:string;product_id:string;label:string;data_allowance:string|null}
type VpnSubscriptionMeta={order_item_id:string|null;plan_name:string;notes:string|null;data_allowance:string|null}
export type ProductSalesData={orders:Order[];payments:Payment[];refunds:Refund[];items:Line[];catalogProducts?:CatalogProduct[];vpnPrices?:VpnPriceMeta[];vpnSubscriptions?:VpnSubscriptionMeta[];expenses?:Expense[];costsVisible?:boolean}
export const emptyProductSales:ProductSalesData={orders:[],payments:[],refunds:[],items:[],catalogProducts:[]}
export type AnalyticsData=ProductSalesData&{expenses:Expense[];costPayments:CostPayment[];customers:Customer[];subscriptions:Subscription[]}
export const emptyAnalytics:AnalyticsData={...emptyProductSales,expenses:[],costPayments:[],customers:[],subscriptions:[]}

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
// Keep booked sales and payment-date attribution separate. A payment this month may belong
// to a sale from an earlier month, so fetch only its linked order and stored item snapshots.
export async function loadProductSales(period:Period,includeCosts=false):Promise<ProductSalesData>{
  const {start,end}=period
  const [periodOrders,payments,refunds,catalogProducts,expenses]=await Promise.all([
    paged<Order>((a,b)=>supabase.from('orders').select('id,order_date,total_amount,status,customer_id').gte('order_date',start).lt('order_date',end).order('id').range(a,b)),
    paged<Payment>((a,b)=>supabase.from('payments').select('id,amount,payment_date,status,order_id').gte('payment_date',start).lt('payment_date',end).order('id').range(a,b)),
    paged<Refund>((a,b)=>supabase.from('refunds').select('id,amount,refund_date,status,order_id').gte('refund_date',start).lt('refund_date',end).order('id').range(a,b)),
    paged<CatalogProduct>((a,b)=>supabase.from('products').select('id,name,sku,division,is_active').order('id').range(a,b)),
    paged<Expense>((a,b)=>supabase.from('expenses').select('id,amount,expense_date,payment_status,division,category,transfer_fee,product_id').gte('expense_date',start).lt('expense_date',end).order('id').range(a,b))
  ])
  const activityIds=new Set([...payments.filter(p=>p.status==='RECEIVED').map(p=>p.order_id),...refunds.filter(r=>r.status==='COMPLETED').map(r=>r.order_id)].filter((id):id is string=>Boolean(id)))
  const orders=[...periodOrders]
  const present=new Set(orders.map(o=>o.id))
  const missing=[...activityIds].filter(id=>!present.has(id))
  for(let i=0;i<missing.length;i+=100){
    const chunk=missing.slice(i,i+100)
    orders.push(...await paged<Order>((a,b)=>supabase.from('orders').select('id,order_date,total_amount,status,customer_id').in('id',chunk).order('id').range(a,b)))
  }
  const itemIds=[...new Set(orders.filter(o=>validOrder(o)||activityIds.has(o.id)).map(o=>o.id))]
  const items:Line[]=[]
  for(let i=0;i<itemIds.length;i+=100){
    const chunk=itemIds.slice(i,i+100)
    items.push(...await paged<Line>((a,b)=>supabase.from('order_items').select('id,order_id,product_id,item_name,division,quantity,line_total,price_id,sku_snapshot,unit_price').in('order_id',chunk).order('id').range(a,b)))
  }
  let costsVisible=false
  if(includeCosts){
    const check=await supabase.rpc('current_user_is_super_admin')
    if(check.error)throw new Error(check.error.message)
    costsVisible=check.data===true
    if(costsVisible){
      const costs=new Map<string,number|null>()
      for(let i=0;i<items.length;i+=100){
        const {data,error}=await supabase.rpc('crm_order_item_costs',{p_item_ids:items.slice(i,i+100).map(x=>x.id)})
        if(error)throw new Error(error.message)
        for(const row of data??[])costs.set(row.id,row.unit_cost)
      }
      if(items.some(item=>!costs.has(item.id)))throw new Error('Order history changed while loading costs. Refresh to retry.')
      for(const item of items)item.unit_cost=costs.get(item.id)??null
    }
  }
  const vpnProducts=new Set(catalogProducts.filter(p=>p.division==='VPN'||p.sku==='VPN-SG').map(p=>p.id))
  const vpnOrderIds=new Set(periodOrders.filter(validOrder).map(o=>o.id))
  const vpnItems=items.filter(x=>vpnOrderIds.has(x.order_id)&&(x.division==='VPN'||x.sku_snapshot==='VPN-SG'||Boolean(x.product_id&&vpnProducts.has(x.product_id))))
  const priceIds=[...new Set(vpnItems.map(x=>x.price_id).filter((id):id is string=>Boolean(id)))]
  const vpnPrices:VpnPriceMeta[]=[],vpnSubscriptions:VpnSubscriptionMeta[]=[]
  await Promise.all([
    (async()=>{for(let i=0;i<priceIds.length;i+=100)vpnPrices.push(...await paged<VpnPriceMeta>((a,b)=>supabase.from('product_prices').select('id,product_id,label,data_allowance').in('id',priceIds.slice(i,i+100)).order('id').range(a,b)))})(),
    (async()=>{const ids=vpnItems.map(x=>x.id);for(let i=0;i<ids.length;i+=100)vpnSubscriptions.push(...await paged<VpnSubscriptionMeta>((a,b)=>supabase.from('subscriptions').select('order_item_id,plan_name,notes,data_allowance').in('order_item_id',ids.slice(i,i+100)).order('id').range(a,b)))})()
  ])
  return {orders,payments,refunds,items,catalogProducts,vpnPrices,vpnSubscriptions,expenses,costsVisible}
}
export async function loadAnalytics(period:Period, includeSubscriptions=true):Promise<AnalyticsData>{
  const {start,end}=period
  const [productData,costPayments,customers,subscriptions]=await Promise.all([
    loadProductSales(period,true),
    paged<CostPayment>((a,b)=>supabase.from('financial_transactions').select('id,amount,occurred_on,expense_transfer_fee').eq('event_type','EXPENSE_PAID').eq('source_table','expenses').like('event_key','EXPENSE_PAID:%').gte('occurred_on',start).lt('occurred_on',end).order('id').range(a,b)),
    paged<Customer>((a,b)=>supabase.from('customers').select('id,created_at').lt('created_at',localMidnightUtc(end)).order('id').range(a,b)),
    includeSubscriptions?paged<Subscription>((a,b)=>supabase.from('subscriptions').select('id,status,expiry_date').order('id').range(a,b)):Promise.resolve([])
  ])
  return {...productData,expenses:productData.expenses??[],costPayments,customers,subscriptions}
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
export function hasFinancialRecords(data:AnalyticsData,period:Period){
  return data.orders.some(x=>validOrder(x)&&within(x.order_date,period))||data.expenses.some(x=>validExpense(x)&&within(x.expense_date,period))||
    data.payments.some(x=>x.status==='RECEIVED'&&within(x.payment_date,period))||
    data.refunds.some(x=>x.status==='COMPLETED'&&within(x.refund_date,period))||data.costPayments.some(x=>within(x.occurred_on,period))
}
export function monthlySeries(data:AnalyticsData,period:Period) {
  const months=[]
  const cursor=new Date(period.start.slice(0,7)+'-01T00:00:00Z')
  while(cursor.toISOString().slice(0,10)<period.end) {
    const from=cursor.toISOString().slice(0,10)
    cursor.setUTCMonth(cursor.getUTCMonth()+1)
    const to=cursor.toISOString().slice(0,10)
    const partial={start:from<period.start?period.start:from,end:to>period.end?period.end:to}
    const s=summarize(data,partial)
    const recorded=hasFinancialRecords(data,partial)
    months.push({recorded,month:from.slice(0,7),label:new Date(from+'T00:00:00Z').toLocaleDateString('en',{month:'short',year:'2-digit',timeZone:'UTC'}),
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

// Product attribution uses immutable sales snapshots, never today's catalogue prices.
type ProductIdentity={key:string;name:string;division:string;active?:boolean}
export type ProductSalesRow=ProductIdentity&{directExpenses:number;directFees:number;provisionalProfit:number;booked:number;units:number;orders:number;received:number;refunds:number;netCash:number;allocatedOrders:number;variants:{key:string;name:string;unitPrice:number|null;units:number;gross:number}[]}
const cents=(value:number)=>Math.round(Number(value||0)*100)
const fromCents=(value:number)=>value/100
function allocate(totalCents:number,weights:number[]):number[]|null{
  if(weights.length===1)return [totalCents]
  if(!weights.length||weights.some(n=>!Number.isSafeInteger(n)||n<0))return null
  const sum=weights.reduce((a,b)=>a+BigInt(b),0n)
  if(sum===0n)return totalCents===0?weights.map(()=>0):null
  const sign=totalCents<0?-1:1,amount=BigInt(Math.abs(totalCents))
  const entries=weights.map((w,i)=>{const weighted=amount*BigInt(w);return {i,cents:Number(weighted/sum),remainder:weighted%sum}})
  const outstanding=Math.abs(totalCents)-entries.reduce((s,x)=>s+x.cents,0)
  const sorted=[...entries].sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1)
  for(let i=0;i<outstanding;i++)sorted[i%sorted.length].cents++
  return entries.map(x=>x.cents*sign)
}
export function productSalesSummary(data:ProductSalesData,period:Period){
  type Working=ProductIdentity&{directExpenses:number;directFees:number;booked:number;units:number;orders:number;received:number;refunds:number;allocatedOrders:number;variants:Map<string,{key:string;name:string;unitPrice:number|null;units:number;gross:number}>}
  const rows=new Map<string,Working>()
  const catalog=data.catalogProducts??[]
  const byId=new Map(catalog.map(p=>[p.id,p]))
  const bySku=new Map<string,CatalogProduct|null>()
  for(const p of catalog){if(p.sku)bySku.set(p.sku,bySku.has(p.sku)?null:p)}
  const identity=(x:Line):ProductIdentity=>{
    const match=x.product_id?byId.get(x.product_id):x.sku_snapshot?bySku.get(x.sku_snapshot):undefined
    const snapshot=(x.item_name||'Unnamed product').split(' · ')[0].trim()||'Unnamed product'
    const key=match?.id||x.product_id||(x.sku_snapshot?'sku:'+x.sku_snapshot:'legacy:'+(x.division||'OTHER')+':'+snapshot.toLowerCase())
    return {key,name:match?.name||snapshot,division:match?.division||x.division||'OTHER',active:match?.is_active}
  }
  const row=(id:ProductIdentity)=>{
    const existing=rows.get(id.key)
    if(existing)return existing
    const next={...id,directExpenses:0,directFees:0,booked:0,units:0,orders:0,received:0,refunds:0,allocatedOrders:0,variants:new Map<string,{key:string;name:string;unitPrice:number|null;units:number;gross:number}>()}
    rows.set(id.key,next);return next
  }
  for(const p of catalog)row({key:p.id,name:p.name,division:p.division,active:p.is_active})
  const orderMap=new Map(data.orders.map(o=>[o.id,o]))
  const lineGroups=new Map<string,Map<string,{id:ProductIdentity;items:Line[];weight:number}>>()
  for(const x of data.items){
    const id=identity(x);const group=lineGroups.get(x.order_id)??new Map<string,{id:ProductIdentity;items:Line[];weight:number}>()
    const current=group.get(id.key)??{id,items:[],weight:0};current.items.push(x);current.weight+=cents(x.line_total)
    group.set(id.key,current);lineGroups.set(x.order_id,group)
  }
  let unallocatedBooked=0,unallocatedCash=0,unallocatedRefunds=0,allocatedOrderCount=0,totalBooked=0,totalCash=0,totalRefunds=0
  for(const o of data.orders){
    if(!validOrder(o)||!within(o.order_date,period))continue
    const amount=cents(o.total_amount);totalBooked+=amount
    const groups=[...(lineGroups.get(o.id)?.values()??[])].sort((a,b)=>a.id.key.localeCompare(b.id.key))
    const split=allocate(amount,groups.map(g=>g.weight))
    if(!split)unallocatedBooked+=amount
    else if(groups.length>1)allocatedOrderCount++
    groups.forEach((g,i)=>{
      const value=row(g.id);value.booked+=split?.[i]??0;value.orders++;if(split&&groups.length>1)value.allocatedOrders++
      for(const item of g.items){
        const units=Number(item.quantity||0);value.units+=units
        const price=item.unit_price===undefined||item.unit_price===null?null:Number(item.unit_price)
        const name=item.item_name||value.name
        const key=(item.price_id||'historic')+'|'+name+'|'+String(price)
        const variant=value.variants.get(key)??{key,name,unitPrice:price,units:0,gross:0}
        variant.units+=units;variant.gross+=cents(item.line_total);value.variants.set(key,variant)
      }
    })
  }
  // An order-level payment/refund has no item-level allocation. Only a single product
  // can receive exact cash attribution. Otherwise keep its real value unallocated.
  const uniqueProduct=(id?:string)=>{
    if(!id||!orderMap.has(id))return undefined
    const groups=lineGroups.get(id)
    return groups?.size===1?[...groups.values()][0].id:undefined
  }
  for(const p of data.payments){if(p.status!=='RECEIVED'||!within(p.payment_date,period))continue
    const amount=cents(p.amount);totalCash+=amount;const id=uniqueProduct(p.order_id)
    if(id)row(id).received+=amount;else unallocatedCash+=amount
  }
  for(const r of data.refunds){if(r.status!=='COMPLETED'||!within(r.refund_date,period))continue
    const amount=cents(r.amount);totalRefunds+=amount;const id=uniqueProduct(r.order_id)
    if(id)row(id).refunds+=amount;else unallocatedRefunds+=amount
  }
  let sharedExpenseTotal=0,sharedExpenseFees=0,totalDirectExpenses=0
  for(const expense of data.expenses??[]){
    if(!within(expense.expense_date,period)||!validExpense(expense))continue
    const fee=cents(transferFee(expense.transfer_fee)),amount=cents(expense.amount)+fee
    if(!expense.product_id){sharedExpenseTotal+=amount;sharedExpenseFees+=fee;continue}
    const product=byId.get(expense.product_id)
    const linked=row({key:expense.product_id,name:product?.name??'Linked product (catalogue unavailable)',division:product?.division??expense.division,active:product?.is_active})
    linked.directExpenses+=amount;linked.directFees+=fee;totalDirectExpenses+=amount
  }
  const results:ProductSalesRow[]=[...rows.values()].map(x=>({...x,booked:fromCents(x.booked),received:fromCents(x.received),refunds:fromCents(x.refunds),netCash:fromCents(x.received-x.refunds),directExpenses:fromCents(x.directExpenses),directFees:fromCents(x.directFees),provisionalProfit:fromCents(x.booked-x.directExpenses-x.refunds),variants:[...x.variants.values()].map(v=>({...v,gross:fromCents(v.gross)})).sort((a,b)=>b.gross-a.gross)})).sort((a,b)=>b.booked-a.booked||b.units-a.units||a.name.localeCompare(b.name))
  return {rows:results,sharedExpenseTotal:fromCents(sharedExpenseTotal),sharedExpenseFees:fromCents(sharedExpenseFees),totalDirectExpenses:fromCents(totalDirectExpenses),leaderBySales:results.find(x=>x.orders>0&&x.booked>0),leaderByUnits:[...results].filter(x=>x.units>0).sort((a,b)=>b.units-a.units||b.booked-a.booked)[0],unallocatedBooked:fromCents(unallocatedBooked),unallocatedCash:fromCents(unallocatedCash),unallocatedRefunds:fromCents(unallocatedRefunds),allocatedOrderCount,totalBooked:fromCents(totalBooked),totalCash:fromCents(totalCash),totalRefunds:fromCents(totalRefunds)}
}
