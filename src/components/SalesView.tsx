import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CheckCircle2, Edit3, Plus, Search, ShoppingBag, Trash2, Wallet, X, Package, ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Tables } from '../types/database'
import './SalesView.css'
import {allPages,linkedPages} from '../lib/paging'
import {downloadXlsx} from '../lib/export-xlsx'
import {matchesRecord,orderBalance,unpaidStatus,exportScope} from '../lib/record-discovery'
import {useBusinessPeriod,BusinessPeriodPicker} from './BusinessPeriod'
import VpnSaleForm from './VpnSaleForm'
import SaleRecordDialog from './SaleRecordDialog'
import SaleCorrectionDialog from './SaleCorrectionDialog'
import type {CorrectionKind} from '../lib/sale-correction'
import {recordCap,validateRecord} from '../lib/sale-record'
import type {RecordKind} from '../lib/sale-record'
import {saleRevealScope,prioritizeSavedSale} from '../lib/sale-refresh'

type Customer=Pick<Tables<'customers'>,'id'|'name'|'phone'|'email'|'customer_code'>;type Product=Pick<Tables<'products'>,'id'|'name'|'sku'|'division'|'is_active'>;type Price=Tables<'product_prices'>;type Order=Pick<Tables<'orders'>,'id'|'customer_id'|'order_number'|'order_date'|'total_amount'|'status'|'discount_amount'|'due_date'>&{notes?:string|null;updated_at?:string};type Item=Pick<Tables<'order_items'>,'id'|'order_id'|'product_id'|'price_id'|'item_name'|'quantity'|'unit_price'>;type Payment=Tables<'payments'>;type Refund=Tables<'refunds'>
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(n)
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})
const code=()=> 'VX-'+crypto.randomUUID().slice(0,8).toUpperCase()
const bounds=(v:string)=>{const [y,m]=v.split('-').map(Number);return{from:new Date(Date.UTC(y,m-1,1)).toISOString().slice(0,10),to:new Date(Date.UTC(y,m,1)).toISOString().slice(0,10)}}

export default function SalesView({isSuperAdmin=false,initialOpen=false,canCreate=true,canImportVpn=false,canViewFinance=true,onSaved,initialSearch='',onCustomerRecord}:{isSuperAdmin?:boolean;initialOpen?:boolean;canCreate?:boolean;canImportVpn?:boolean;canViewFinance?:boolean;onSaved?:()=>void|Promise<void>;initialSearch?:string;onCustomerRecord?:(id:string)=>void}){
 const [orders,S]=useState<Order[]>([]),[items,SI]=useState<Item[]>([]),[customers,SC]=useState<Customer[]>([]),[products,SP]=useState<Product[]>([]),[prices,SR]=useState<Price[]>([]),[payments,SM]=useState<Payment[]>([]),[refunds,SF]=useState<Refund[]>([])
 const report=useBusinessPeriod()
 const [search,setSearch]=useState(initialSearch),[scope,setScope]=useState<'month'|'all'|'unpaid'>(initialSearch?'all':'month'),[page,setPage]=useState(1),[open,setOpen]=useState(initialOpen&&canCreate),[editing,setEditing]=useState<Order|null>(null)
 const [statusFilter,setStatusFilter]=useState('ALL'),[productSearch,setProductSearch]=useState(''),[periodFilter,setPeriodFilter]=useState('ALL')
 const month=report.month
 const [customerId,setCustomerId]=useState(''),[customerName,setCustomerName]=useState(''),[phone,setPhone]=useState(''),[email,setEmail]=useState('')
 const [productId,setProductId]=useState(''),[priceId,setPriceId]=useState(''),[qty,setQty]=useState('1'),[unitPrice,setUnitPrice]=useState(''),[lkIp,setLkIp]=useState(false)
 const [saleDate,setSaleDate]=useState(today()),[paymentDate,setPaymentDate]=useState(today()),[dueDate,setDueDate]=useState(''),[discount,setDiscount]=useState('0'),[received,setReceived]=useState(''),[paid,setPaid]=useState(true),[method,setMethod]=useState('BANK TRANSFER'),[reference,setReference]=useState(''),[notes,setNotes]=useState('')
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loadingRaw,setLoading]=useState(true),[loadedMonth,setLoadedMonth]=useState('')
 const [metadataOnly,setMetadataOnly]=useState(false),[linkedSale,setLinkedSale]=useState(false)
 const [record,setRecord]=useState<{kind:RecordKind;orderId:string}|null>(null)
 const [correction,setCorrection]=useState<{kind:CorrectionKind;order:Order;received:number;receiptCount:number;productLabel:string;customerName?:string}|null>(null)
 const [recentOrder,setRecentOrder]=useState('')
 const latestScope=useRef(scope);latestScope.current=scope
 const scopeKey=scope==='month'?month:scope+'|'+report.today
 const loading=loadingRaw||(!error&&loadedMonth!==scopeKey)
 const activeScope=useRef(scopeKey);activeScope.current=scopeKey
 const activeMonth=useRef(month);activeMonth.current=month
 const submitLock=useRef(false),editorRef=useRef<HTMLDivElement>(null),requestVersion=useRef(0)
 const draftOrderCode=useRef('')
 const load=async(targetMonth=month)=>{const currentRequest=++requestVersion.current;setLoading(true);setError('');const bnd=bounds(targetMonth);const key=scope==='month'?targetMonth:scope+'|'+report.today;S([]);try{const [o,p,r]=await Promise.all([
   allPages<Order>((a,b)=>{let q=isSuperAdmin?supabase.from('orders').select('id,customer_id,order_number,order_date,total_amount,status,discount_amount,due_date,notes,updated_at'):supabase.from('orders').select('id,customer_id,order_number,order_date,total_amount,status,discount_amount,due_date');if(scope==='month')q=q.gte('order_date',bnd.from).lt('order_date',bnd.to);if(scope==='unpaid')q=q.in('status',['CONFIRMED','PARTIALLY_PAID','PENDING']).lte('order_date',report.today);return q.order('order_date',{ascending:false}).order('id').range(a,b)}),
   allPages<Product>((a,b)=>supabase.from('products').select('id,name,sku,division,is_active').eq('is_active',true).order('name').order('id').range(a,b)),
   allPages<Price>((a,b)=>supabase.from('product_prices').select('*').eq('is_active',true).order('amount').order('id').range(a,b))])
  const ids=o.map(x=>x.id),customers=o.flatMap(x=>x.customer_id?[x.customer_id]:[])
  const [i,clients,m,f]=await Promise.all([
   linkedPages<Item>(ids,(keys,a,b)=>supabase.from('order_items').select('id,order_id,product_id,price_id,item_name,quantity,unit_price').in('order_id',keys).order('id').range(a,b)),
   linkedPages<Customer>(customers,(keys,a,b)=>supabase.from('customers').select('id,name,phone,email,customer_code').in('id',keys).order('id').range(a,b)),
   canViewFinance?linkedPages<Payment>(ids,(keys,a,b)=>supabase.from('payments').select('*').in('order_id',keys).eq('status','RECEIVED').order('id').range(a,b)):Promise.resolve([]),
   canViewFinance?linkedPages<Refund>(ids,(keys,a,b)=>supabase.from('refunds').select('*').in('order_id',keys).eq('status','COMPLETED').order('id').range(a,b)):Promise.resolve([])])
  if(currentRequest!==requestVersion.current||activeScope.current!==key)return
  setLoadedMonth(key);setLoading(false);S(o);SI(i);SC(clients);SP(p);SR(r);SM(m);SF(f)
 }catch(err){if(currentRequest===requestVersion.current){setLoading(false);setError(err instanceof Error?err.message:'Unable to load sales. Please retry.')}}
 }
 const latestLoad=useRef(load);latestLoad.current=load
 const revealSavedOrder=async(orderNumber:string,savedDate:string)=>{setRecentOrder(orderNumber);setPage(1);setStatusFilter('ALL');setSearch('');const current=latestScope.current;if(saleRevealScope(current,activeMonth.current,savedDate)!==current){setScope('all');setNotice('Sale saved. Showing all order dates so the saved sale is visible. Reporting month unchanged.');return}await latestLoad.current()}
 useEffect(()=>{setPage(1);void load();return()=>{requestVersion.current++}},[scopeKey,canViewFinance])
 const customersById=useMemo(()=>new Map(customers.map(x=>[x.id,x])),[customers])
 const productsById=useMemo(()=>new Map(products.map(x=>[x.id,x])),[products])
 const pricesById=useMemo(()=>new Map(prices.map(x=>[x.id,x])),[prices])
 const ordersById=useMemo(()=>new Map(orders.map(x=>[x.id,x])),[orders])
 const itemsByOrder=useMemo(()=>{const m=new Map<string,Item[]>();for(const x of items){const group=m.get(x.order_id);if(group)group.push(x);else m.set(x.order_id,[x])}return m},[items])
 const pricesByProduct=useMemo(()=>{const m=new Map<string,Price[]>();for(const x of prices){const group=m.get(x.product_id);if(group)group.push(x);else m.set(x.product_id,[x])}return m},[prices])
 const selectedPrice=pricesById.get(priceId),selected=selectedPrice?.product_id===productId?selectedPrice:undefined,product=productsById.get(productId)
 const productPrices=pricesByProduct.get(productId)||[]
 const isCanva=product?.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)
 const vpnImport=!editing&&product?.sku==='VPN-SG'
 const periodOf=(p:Price)=>isCanva?'LIFETIME':p.validity_days?String(p.validity_days):'NO_PERIOD'
 const periodLabel=(period:string)=>period==='LIFETIME'?'Lifetime':period==='NO_PERIOD'?'No fixed period':period+' days'
 const periodChoices=Array.from(new Set(productPrices.map(periodOf))).sort((a,b)=>(Number(a)||0)-(Number(b)||0))
 const displayedPlans=productPrices.filter(p=>periodFilter==='ALL'||periodOf(p)===periodFilter)
 const planName=(p:Price)=>isCanva?'Lifetime':p.label
 const price=Number(unitPrice||0)+(lkIp&&product?.division==='VPN'?150:0),subtotal=Math.round(price*Number(qty||0)*100)/100,total=Math.max(0,Math.round((subtotal-Number(discount||0))*100)/100)
 const [receivedEdited,setReceivedEdited]=useState(false)
 const receivedValue=editing?received:paid?(receivedEdited?received:String(total)):'0'
    const paidByOrder=useMemo(()=>{const m=new Map<string,number>();payments.forEach(p=>m.set(p.order_id,(m.get(p.order_id)||0)+Number(p.amount)));return m},[payments])
 const refundedByOrder=useMemo(()=>{const m=new Map<string,number>();refunds.forEach(r=>m.set(r.order_id,(m.get(r.order_id)||0)+Number(r.amount)));return m},[refunds])
 const earliestByOrder=useMemo(()=>{const m=new Map<string,string>();for(const p of payments){const earliest=m.get(p.order_id);if(!earliest||p.payment_date<earliest)m.set(p.order_id,p.payment_date)}return m},[payments])
 const visible=useMemo(()=>prioritizeSavedSale(orders.filter(o=>{if(statusFilter!=='ALL'&&o.status!==statusFilter)return false;if(scope==='unpaid'&&(!unpaidStatus(o.status)||(canViewFinance&&orderBalance(Number(o.total_amount),paidByOrder.get(o.id)||0,o.status)<=0)))return false;const c=customersById.get(o.customer_id||'');const its=itemsByOrder.get(o.id)||[];return matchesRecord(search,[o.order_number,o.id,o.customer_id,c?.name,c?.customer_code,c?.phone,c?.email,...its.map(x=>x.item_name)])}),recentOrder),[orders,statusFilter,scope,canViewFinance,paidByOrder,customersById,itemsByOrder,search,recentOrder])
 const pages=Math.max(1,Math.ceil(visible.length/50)),currentPage=Math.min(page,pages),pageRows=visible.slice((currentPage-1)*50,currentPage*50)
 useEffect(()=>setPage(1),[search,statusFilter,scopeKey])
 const reset=()=>{setMetadataOnly(false);setLinkedSale(false);setProductSearch('');setPeriodFilter('ALL');setPaid(true);draftOrderCode.current='';setEditing(null);setReceivedEdited(false);setCustomerId('');setCustomerName('');setPhone('');setEmail('');setProductId('');setPriceId('');setQty('1');setUnitPrice('');setLkIp(false);setSaleDate(today());setPaymentDate(today());setDueDate('');setDiscount('0');setReceived('');setMethod('BANK TRANSFER');setReference('');setNotes('');setError('')}
 const chooseProduct=(id:string)=>{if(busy)return;setError('');setPeriodFilter('ALL');setProductId(id);setPriceId('');setUnitPrice('');if(!editing){setReceivedEdited(false);setQty('1');setDiscount('0')}setLkIp(false)}
 const choosePrice=(id:string)=>{setPriceId(id);const p=productPrices.find(x=>x.id===id);setUnitPrice(p?String(p.amount):'');if(!editing)setReceivedEdited(false)}
 const edit=async(o:Order)=>{if(busy||!isSuperAdmin||submitLock.current)return;submitLock.current=true;setBusy(true);setError('');setNotice('');try{
  const lines=itemsByOrder.get(o.id)||[];const link=lines.length?await supabase.from('subscriptions').select('order_item_id').in('order_item_id',lines.map(i=>i.id)).limit(1):{data:[],error:null};if(link.error)throw Error(link.error.message)
  const linked=!!link.data?.length,i=lines[0],catalogActive=lines.length===1&&!!i?.product_id&&!!i?.price_id&&productsById.has(i.product_id)&&pricesById.get(i.price_id)?.product_id===i.product_id;
  setLinkedSale(linked);setMetadataOnly(linked||!catalogActive);setProductSearch('');setPeriodFilter('ALL');draftOrderCode.current='';setEditing(o);setCustomerId(o.customer_id||'');setProductId(i?.product_id||'');setPriceId(i?.price_id||'');setQty(String(i?.quantity||1));setUnitPrice(i?String(Number(i.unit_price)-(i.item_name.includes('[LK IP Included]')?150:0)):'');setLkIp(!!i?.item_name.includes('[LK IP Included]'));setSaleDate(o.order_date);setPaymentDate(today());setDueDate(o.due_date||'');setDiscount(String(o.discount_amount));setReceived('');setMethod('BANK TRANSFER');setReference('');setNotes(o.notes||'');setOpen(true)
 }catch(e){setError(e instanceof Error?e.message:'Unable to verify sale dependencies. Refresh and try again.')}finally{setBusy(false);submitLock.current=false}}
 const saveMetadata=async(e:FormEvent)=>{e.preventDefault();if(!editing||!isSuperAdmin||!metadataOnly||submitLock.current||busy)return;submitLock.current=true;setBusy(true);setError('');setNotice('');try{
  if(!saleDate)throw Error('Purchase date is required.')
  const {error}=await (supabase as any).rpc('crm_edit_order_metadata',{p_order_id:editing.id,p_order_date:saleDate,p_due_date:dueDate||null,p_notes:notes.trim()||null});if(error)throw Error(error.message)
  setOpen(false);reset();window.dispatchEvent(new Event('vexora:clear-dirty'));setNotice('Sale details updated. Subscription, items and payment history were preserved.');await revealSavedOrder(editing.order_number,saleDate);
  try{await onSaved?.()}catch{/* mutation succeeded */}
 }catch(e){setError(e instanceof Error?e.message:'Could not update sale details.')}finally{setBusy(false);submitLock.current=false}}

 const save=async(e:FormEvent)=>{e.preventDefault();if(submitLock.current||(!editing&&!canCreate)||(editing&&!isSuperAdmin))return;submitLock.current=true;setBusy(true);setError('');setNotice('');try{
  if(vpnImport)throw Error('Import this provider order using the VPN import form.')
  if(!product||!selected)throw Error('Select a product and package.')
  if(!editing&&!customerName.trim())throw Error('Customer name is required.')
  const existingCustomer=editing?customersById.get(customerId):null
  if(editing&&!customerId)throw Error('This sale has no linked customer record. It cannot be edited safely.')
  if(product.division==='DIGITAL'&&/CANVA/i.test(product.name+' '+product.sku)){const mail=editing?existingCustomer?.email||'':email.trim();if(!mail)throw Error('Canva sales require the customer email address.')}
  const itemName=product.name+' · '+(isCanva?'Lifetime':selected.label)+(lkIp&&product.division==='VPN'?' [LK IP Included]':'')
  const payload:Array<{product_id:string;price_id:string;item_name:string;sku_snapshot:string;division:string;quantity:number;unit_price:number;unit_cost?:number|null}>=[{product_id:product.id,price_id:selected.id,item_name:itemName,sku_snapshot:product.sku,division:product.division,quantity:Number(qty),unit_price:price}]
  if(editing){const original=itemsByOrder.get(editing.id)?.[0];if(!original)throw Error('Original sale item unavailable. Reload before editing.');const same=original.product_id===product.id;const rpc=supabase as unknown as {rpc(name:string,args:Record<string,string[]>):PromiseLike<{data:{id:string;unit_cost:number|null}[]|null;error:{message:string}|null}>};const {data,error}=await rpc.rpc(same?'crm_order_item_costs':'crm_catalog_costs',same?{p_item_ids:[original.id]}:{p_product_ids:[product.id]});if(error)throw Error(error.message);const snapshot=data?.find(r=>r.id===(same?original.id:product.id));if(!snapshot)throw Error('Cost snapshot unavailable. Reload before editing.');payload[0].unit_cost=snapshot.unit_cost}
  if(!saleDate||!Number.isInteger(Number(qty))||Number(qty)<=0||!Number.isFinite(price)||price<0||!Number.isFinite(Number(discount))||Number(discount)<0||Number(discount)>subtotal)throw Error('Check sale date, quantity, price and discount.')
  const paymentAmount=Number(receivedValue||0)
  if(!Number.isFinite(paymentAmount)||paymentAmount<0||paymentAmount>total)throw Error('Amount received must be between zero and the sale total.')
  if(paymentAmount>0&&(!paymentDate||paymentDate>today()))throw Error('Select a valid payment receipt date, no later than today.')
  if(editing){const {error}=await (supabase as any).rpc('edit_order_with_items',{p_order_id:editing.id,p_customer_id:customerId,p_order_date:saleDate,p_items:payload,p_discount_amount:Number(discount),p_due_date:dueDate||null,p_notes:notes.trim()||null,p_payment_amount:paymentAmount,p_payment_method:method,p_payment_reference:reference||null,p_payment_date:paymentDate});if(error)throw error
   setNotice('Sale updated. Existing customer and payment history were preserved.')
  }else{const {error}=await (supabase as any).rpc('crm_create_customer_sale',{p_order_number:(draftOrderCode.current||(draftOrderCode.current=code())),p_customer_name:customerName.trim(),p_phone:phone.trim()||null,p_email:email.trim()||null,p_items:payload,p_discount_amount:Number(discount),p_payment_amount:paymentAmount,p_payment_method:method,p_payment_reference:reference||null,p_order_date:saleDate,p_payment_date:paymentAmount>0?paymentDate:null});if(error)throw error;setNotice('Sale and a new customer record created successfully.')}
  const savedOrder=editing?.order_number||draftOrderCode.current;setOpen(false);reset();window.dispatchEvent(new Event('vexora:clear-dirty'));await revealSavedOrder(savedOrder,saleDate);try{await onSaved?.()}catch{setNotice('Sale saved. Refresh the Overview to see updated totals.')}
 }catch(e){setError(e instanceof Error?e.message:e&&typeof e==='object'&&'message' in e?String(e.message):'Unable to save sale.')}finally{setBusy(false);submitLock.current=false}}
 const correctionAvailable=(o:Order)=>isSuperAdmin&&canViewFinance&&!!o.updated_at&&['CONFIRMED','PARTIALLY_PAID','PAID'].includes(o.status)&&(refundedByOrder.get(o.id)||0)===0
 const openCorrection=(kind:CorrectionKind,o:Order)=>{if(busy||submitLock.current||loading||!correctionAvailable(o))return;const lines=itemsByOrder.get(o.id)||[];if(kind==='amount'&&lines.length!==1)return;setNotice('');setCorrection({kind,order:o,received:paidByOrder.get(o.id)||0,receiptCount:payments.filter(p=>p.order_id===o.id).length,productLabel:lines.map(i=>i.item_name+' × '+i.quantity).join('; '),customerName:customersById.get(o.customer_id||'')?.name})}
 const closeCorrection=()=>{if(!busy&&!submitLock.current)setCorrection(null)}
 const saveCorrection=async(confirmation:string,reason:string,newTotal:number|null,newReceipt:number|null):Promise<string|void>=>{
  if(!correction||!isSuperAdmin||!canViewFinance||busy||submitLock.current||loading)return 'Refresh sales before correcting records.'
  const {kind,order:o}=correction;if(!o.updated_at||confirmation!==o.order_number||!reason.trim())return 'Exact order number and correction reason are required.'
  submitLock.current=true;setBusy(true);setNotice('');try{
   const args={p_order_id:o.id,p_order_number:confirmation,p_expected_updated_at:o.updated_at,p_reason:reason.trim()}
   const result=kind==='delete'?await (supabase as any).rpc('crm_delete_erroneous_sale',args):await (supabase as any).rpc('crm_correct_sale_amount',{...args,p_new_total:newTotal,p_new_received:newReceipt})
   if(result.error){if(result.error.code)return result.error.message;setCorrection(null);await latestLoad.current();setError('Could not confirm the correction. Refresh sales before retrying.');return}
   setCorrection(null);if(editing?.id===o.id){setOpen(false);reset();window.dispatchEvent(new Event('vexora:clear-dirty'))}
   setNotice(kind==='delete'?o.order_number+' mistaken sale deleted. No funds were transferred.':o.order_number+' recorded amounts corrected. No funds were transferred.')
   if(kind==='delete')await latestLoad.current();else await revealSavedOrder(o.order_number,o.order_date)
   try{await onSaved?.()}catch{/* mutation succeeded */ }
  }catch{setCorrection(null);await latestLoad.current();setError('Could not confirm the correction. Refresh sales before retrying.')}finally{setBusy(false);submitLock.current=false}
 }
 const cancel=async(o:Order)=>{if(busy||!isSuperAdmin)return;if(!window.confirm('Cancel this unpaid order? No funds are transferred.'))return;setBusy(true);try{const {error}=await (supabase as any).rpc('cancel_order',{p_order_id:o.id,p_reason:null});if(error)throw Error(error.message);setNotice(o.order_number+' cancelled.');await load();await onSaved?.()}catch(e){setError(e instanceof Error?e.message:'Could not cancel sale')}finally{setBusy(false)}}
 const capFor=(kind:RecordKind,o:Order)=>recordCap(kind,Number(o.total_amount),paidByOrder.get(o.id)||0,refundedByOrder.get(o.id)||0,o.status)
 const recordOrder=record?ordersById.get(record.orderId):undefined
 const closeRecord=()=>{if(busy||submitLock.current)return;setRecord(null);window.dispatchEvent(new Event('vexora:clear-dirty'))}
 const openRecord=(kind:RecordKind,o:Order)=>{if(busy||open||loading||error||!isSuperAdmin||!canViewFinance||capFor(kind,o)<=0)return;setNotice('');setRecord({kind,orderId:o.id})}
 const saveRecord=async(amount:number,date:string,method:string,reason:string):Promise<string|void>=>{
  if(submitLock.current||busy||!record||!recordOrder||!isSuperAdmin||!canViewFinance||loading||error)return 'Sales records are unavailable. Refresh before recording another transaction.'
  const {kind}=record,o=recordOrder,currentCap=capFor(kind,o),invalid=validateRecord(kind,String(amount),date,method,currentCap,today(),earliestByOrder.get(o.id))
  if(invalid)return invalid
  submitLock.current=true;setBusy(true);setNotice('')
  try{
   const result=kind==='payment'?await supabase.rpc('record_order_payment',{p_order_id:o.id,p_amount:amount,p_payment_method:method,p_payment_date:date}):await supabase.rpc('create_refund',{p_order_id:o.id,p_amount:amount,p_reason:reason.trim()||undefined,p_refund_date:date})
   if(result.error){if(!result.error.code){setRecord(null);window.dispatchEvent(new Event('vexora:clear-dirty'));setError('Could not confirm whether the record was saved. Refresh sales before retrying.');return}return result.error.message}
   setRecord(null);window.dispatchEvent(new Event('vexora:clear-dirty'));setNotice(kind==='payment'?'Payment recorded.':'Refund recorded.')
   try{await load();await onSaved?.()}catch{setNotice((kind==='payment'?'Payment':'Refund')+' recorded. Refresh Overview to see updated totals.')}
  }catch{setRecord(null);window.dispatchEvent(new Event('vexora:clear-dirty'));setError('Could not confirm whether the record was saved. Refresh sales before retrying.')}
  finally{submitLock.current=false;setBusy(false)}
 }
 const filteredProducts=useMemo(()=>products.filter(p=>p.id===productId||[p.name,p.sku,p.division].join(' ').toLowerCase().includes(productSearch.trim().toLowerCase())),[products,productId,productSearch])
 const close=()=>{if(!busy){setOpen(false);reset();window.dispatchEvent(new Event('vexora:clear-dirty'))}}
 const start=()=>{if(busy||!canCreate)return;reset();setNotice('');setOpen(true)}
 useEffect(()=>{if(open)editorRef.current?.scrollIntoView({block:'nearest',behavior:'auto'})},[open,editing?.id])
 const currentPayment=Number(receivedValue||0),priorReceived=editing?(paidByOrder.get(editing.id)||0):0
 const projectedBalance=Math.max(0,Math.round((total-priorReceived-currentPayment)*100)/100)
 const dateLabel=scope==='all'?'All retained order dates':scope==='unpaid'?'Unpaid orders through '+report.today:new Date(month+'-01T00:00:00').toLocaleDateString('en',{month:'long',year:'numeric'})
 const exportSales=()=>downloadXlsx('vexora-sales-'+(scope==='month'?month:scope+'-'+report.today),'Sales',['Order','Order date','Customer code','Customer name','Product / plan','Order total (LKR)','Received (LKR)','Refunded (LKR)','Net received (LKR)','Outstanding (LKR)','Status'],visible.map(o=>{const c=customersById.get(o.customer_id||''),got=paidByOrder.get(o.id)||0,returned=refundedByOrder.get(o.id)||0;return[o.order_number,o.order_date,c?.customer_code,c?.name,(itemsByOrder.get(o.id)||[]).map(i=>i.item_name+' × '+i.quantity).join('; '),Number(o.total_amount),canViewFinance?got:null,canViewFinance?returned:null,canViewFinance?got-returned:null,canViewFinance?orderBalance(Number(o.total_amount),got,o.status):null,o.status]}))
 const statuses=useMemo(()=>Array.from(new Set(orders.map(o=>o.status))).sort(),[orders])
 const displayedStatuses=statusFilter==='ALL'||statuses.includes(statusFilter)?statuses:[...statuses,statusFilter]
 return <section className="content-section sales-workspace">
  <div className="page-heading sales-title"><div><p className="eyebrow">REVENUE OPERATIONS</p><h1>Sales &amp; Orders</h1></div>{canCreate&&<button className="primary-btn" disabled={busy||open} onClick={start}><Plus size={19}/> New sale</button>}</div>
  {notice&&<div className="sales-notice" role="status"><CheckCircle2 size={18}/><span>{notice}</span><button className="icon-btn" aria-label="Dismiss notification" onClick={()=>setNotice('')}><X size={16}/></button></div>}
  {error&&!open&&<p className="error-text" role="alert">{error}</p>}
  {open&&<div className="panel sales-editor sale-form" ref={editorRef}>
   <div className="sale-form-heading"><div><p className="eyebrow">{editing?'SUPER ADMIN · EDIT SALE':'RECORD A SALE'}</p><h2>{editing?'Edit '+editing.order_number:'New sale'}</h2><p className="muted">{editing?'Update the order while retaining its customer and payment history.':'Start by choosing an active catalog product.'}</p></div><button type="button" className="icon-btn" disabled={busy} aria-label="Close sale editor" onClick={close}><X size={20}/></button></div>
   {editing&&metadataOnly?<form className="sales-product-form" onSubmit={saveMetadata}>
    <fieldset className="sales-step" disabled={busy}><legend>Sale details</legend>
     <p className="muted">{linkedSale?'This sale has a linked VPN subscription. Edit the purchase date, due date or notes here. Manage service/plan details separately under VPN subscriptions.':'This sale uses multiple or retired catalogue items. Its original items are preserved; edit its record details here.'}</p>
     <div className="sale-product-details"><b>{customersById.get(customerId)?.name||'Customer record unavailable'}</b><span>{(itemsByOrder.get(editing.id)||[]).map(i=>i.item_name+' × '+i.quantity).join('; ')}</span><small>Original customer remains linked. Edit contact details in the customer record.</small></div>
     <div className="sales-input-grid"><label>Purchase date<input type="date" value={saleDate} onChange={e=>setSaleDate(e.target.value)} required/></label><label>Due date<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label><label className="sales-wide">Notes<textarea rows={3} value={notes} onChange={e=>setNotes(e.target.value)}/></label></div>
    </fieldset>
    {error&&<p className="error-text" role="alert">{error}</p>}
    <div className="sales-summary-actions"><button type="submit" className="primary-btn" disabled={busy}>{busy?'Saving…':'Save changes'}</button><button type="button" className="secondary-btn" disabled={busy} onClick={close}>Cancel</button></div>
   </form>:<>
   <fieldset className="sales-step sales-product-picker" disabled={busy}><legend><span>1</span> Choose a product</legend>
    <div className="sales-input-grid"><label className="sales-wide">Find products<div className="sales-search-input"><Search size={17}/><input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search product name, SKU or division…" aria-label="Filter product catalogue"/></div></label></div>
    <div className="sales-catalog-grid" role="group" aria-label="Active products">{filteredProducts.map(p=>{const canva=p.division==='DIGITAL'&&/CANVA/i.test(p.name+' '+p.sku),matches=(pricesByProduct.get(p.id)||[]),min=matches.length?Math.min(...matches.map(x=>Number(x.amount))):null;return <button type="button" key={p.id} className={'sales-catalog-card'+(productId===p.id?' chosen':'')} aria-pressed={productId===p.id} onClick={()=>{if(productId!==p.id)chooseProduct(p.id)}}><span className="sales-catalog-icon">{p.division==='VPN'?<ShieldCheck size={23}/>:<Package size={23}/>}</span><span className="sales-catalog-body"><strong>{p.name}</strong><small>{p.division} · {canva?'Lifetime':p.sku}</small><span>{min===null?'No active plan':(matches.length===1?money(min):'From '+money(min))}</span></span>{productId===p.id&&<CheckCircle2 size={20} className="sales-catalog-check"/>}</button>})}</div>
    {!filteredProducts.length&&<p className="muted">{loading?'Loading active products…':productSearch?'No matching products. Try another search.':'No active catalog products available.'}</p>}
   </fieldset>
   {!product&&<div className="sales-select-hint"><ShoppingBag size={20}/><p>Choose a product to see its plans.</p></div>}
   {product&&vpnImport&&<div className="sales-vpn-flow"><div className="sales-vpn-intro"><h3>2 · Import the VPN subscription</h3><p className="muted">Paste the VPN provider template. Data allowance selects the matching active price; one import creates both sale and subscription.</p></div>
    <details className="sales-vpn-plans" open><summary>Available {product.name} plans ({productPrices.length})</summary>
     <div className="sales-period-filter" role="group" aria-label="VPN plan periods">{['ALL',...periodChoices].map(period=><button type="button" className="secondary-btn" key={period} aria-pressed={periodFilter===period} onClick={()=>setPeriodFilter(period)} disabled={busy}>{period==='ALL'?'All periods':periodLabel(period)}</button>)}</div>
     <div className="sales-plan-grid">{displayedPlans.map(p=><div key={p.id} className="sales-plan-card sales-plan-readonly"><strong>{p.label}</strong><span>{money(Number(p.amount))}</span><small>{p.data_allowance||'No data allowance'}{p.validity_days?' · '+periodLabel(periodOf(p)):''}</small></div>)}</div>
     {!productPrices.length&&<p className="error-text">No active catalog plans configured for this product.</p>}
    </details>
    <VpnSaleForm key={product.id} canImport={canCreate&&(canImportVpn||isSuperAdmin)} salesMode prices={productPrices} onBusyChange={setBusy} onImported={async(orderNumber)=>{let orderDate='';try{const result=await supabase.from('orders').select('order_date').eq('order_number',orderNumber).maybeSingle();if(!result.error)orderDate=result.data?.order_date||''}catch{/* date unknown; reveal in all dates */}setOpen(false);reset();setNotice('VPN sale imported. Customer, order, subscription and ledger were saved together.');await revealSavedOrder(orderNumber,orderDate);try{await onSaved?.()}catch{/* saved successfully */}}}/>
   </div>}
   {product&&!vpnImport&&<form onSubmit={save} className="sales-editor-layout sales-product-form">
    <div className="sales-editor-content">
     <fieldset className="sales-step" disabled={busy}><legend><span>2</span> Select a plan</legend>
      {product.division==='VPN'&&!editing&&<p className="muted">Catalog sale only. Provider paste import supports Singapore VPN (VPN-SG).</p>}
      <div className="sales-period-filter" role="group" aria-label="Plan periods">{['ALL',...periodChoices].map(period=><button type="button" className="secondary-btn" key={period} aria-pressed={periodFilter===period} onClick={()=>{setPeriodFilter(period);if(selected&&period!=='ALL'&&periodOf(selected)!==period)choosePrice('')}}>{period==='ALL'?'All periods':periodLabel(period)}</button>)}</div>
      <div className="sales-plan-grid" role="group" aria-label="Matching active plans">{displayedPlans.map(p=><button type="button" key={p.id} className={'sales-plan-card'+(priceId===p.id?' chosen':'')} aria-pressed={priceId===p.id} onClick={()=>choosePrice(p.id)}><strong>{planName(p)}</strong><span>{money(Number(p.amount))}</span><small>{isCanva?'Lifetime access':(p.data_allowance||'')+(p.validity_days?' · '+periodLabel(periodOf(p)):'')}</small>{priceId===p.id&&<CheckCircle2 size={17}/>}</button>)}</div>
      {!productPrices.length&&<p className="error-text">No active prices are configured. Add a price in Products first.</p>}
      {selected&&<div className="sales-input-grid">
       {product.division==='VPN'&&<label className="sales-wide lk-ip-toggle"><input type="checkbox" checked={lkIp} onChange={e=>setLkIp(e.target.checked)}/> Sri Lankan IP add-on <b>+ LKR 150</b></label>}
       <label>Unit price (LKR)<input type="number" min="0" step="0.01" inputMode="decimal" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)} required/><small>Auto-filled from the selected catalog price.</small></label>
       <label>Quantity<input type="number" min="1" step="1" inputMode="numeric" value={qty} onChange={e=>setQty(e.target.value)} required/></label>
      </div>}
     </fieldset>
     {selected&&<><fieldset className="sales-step" disabled={busy}><legend><span>3</span> Customer &amp; order details</legend>
      {editing?(()=>{const c=customersById.get(customerId);return <div className="sale-product-details"><b>{c?.name||'Customer record unavailable'}</b><span>{c?.phone||'No phone'} · {c?.email||'No email'}</span><small>Original customer remains linked.</small></div>})():<div className="sales-input-grid"><label className="sales-wide">Customer name<input value={customerName} onChange={e=>setCustomerName(e.target.value)} required placeholder="Full name" autoComplete="off"/></label><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required={!!isCanva} placeholder={isCanva?'Required for Canva':'Optional'}/></label><label>Phone number<input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+94…"/></label><small className="muted sales-wide">{isCanva?'Lifetime Canva access · a separate customer record is created for this sale.':'A separate customer record is created for each new sale.'}</small></div>}
      <div className="sales-input-grid"><label>Purchase date<input type="date" value={saleDate} onChange={e=>setSaleDate(e.target.value)} required/><small>Defaults to today in Sri Lanka time.</small></label><label>Discount (LKR)<input type="number" min="0" step="0.01" inputMode="decimal" value={discount} onChange={e=>setDiscount(e.target.value)}/></label></div>
     </fieldset>
     <fieldset className="sales-step" disabled={busy}><legend><span>4</span> Payment</legend>
      {!editing&&<div className="sales-paid-state"><label><input type="checkbox" checked={paid} onChange={e=>{setPaid(e.target.checked);setReceivedEdited(false);setReceived(e.target.checked?String(total):'0')}}/> Paid / payment received</label><span className={'status-pill '+(paid?'status-active':'status-muted')}>{!paid?'UNPAID':currentPayment===total?'PAID':currentPayment>0?'PARTIAL':'UNPAID'}</span></div>}
      <div className="sales-input-grid">
       <label>{editing?'Additional payment (LKR)':'Amount received (LKR)'}<input type="number" min="0" max={Math.max(0,total)} step="0.01" inputMode="decimal" value={receivedValue} onChange={e=>{setReceivedEdited(true);setReceived(e.target.value)}} placeholder="0 if unpaid" disabled={!editing&&!paid}/><small>{editing?'Existing payments stay unchanged.':'Defaults to the order total. Change if a partial amount was received.'}</small></label>
       {currentPayment>0&&<label>Payment received date<input type="date" value={paymentDate} max={today()} onChange={e=>setPaymentDate(e.target.value)} required/></label>}
       <label>Payment method<select value={method} onChange={e=>setMethod(e.target.value)} disabled={!editing&&!paid}><option value="CASH">CASH</option><option value="BANK TRANSFER">BANK TRANSFER</option>{editing&&<><option>CARD</option><option>ONLINE</option><option>OTHER</option></>}</select></label>
      </div>
      <details className="sales-more"><summary>More options</summary><div className="sales-input-grid"><label className={editing?'':'sales-wide'}>Payment reference<input value={reference} onChange={e=>setReference(e.target.value)} placeholder="Optional"/></label>{editing&&<><label>Due date<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label><label className="sales-wide">Notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2}/></label></>}</div></details>
     </fieldset></>}
    </div>
    <aside className="sales-summary">
     <div className="sales-summary-head"><Wallet size={21}/><div><h3>Order summary</h3><p className="muted">Review before saving</p></div></div>
     <div className="sales-summary-product"><strong>{product.name}</strong><span>{selected?planName(selected):'Select a plan to see pricing'}{lkIp&&product.division==='VPN'?' · LK IP':''}</span></div>
     <dl><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Discount</dt><dd>{money(Number(discount||0))}</dd></div></dl>
     <div className="sales-summary-total"><span>Order total</span><strong>{money(total)}</strong></div>
     <dl>{editing&&<div><dt>Previously received</dt><dd>{money(priorReceived)}</dd></div>}<div><dt>{editing?'Additional payment':'Received now'}</dt><dd>{money(currentPayment)}</dd></div><div><dt>Estimated balance</dt><dd className={projectedBalance>0?'balance-due':''}>{money(projectedBalance)}</dd></div></dl>
     {editing&&<small className="muted">Balance is validated at save.</small>}
     {error&&<p className="error-text sales-submit-error" role="alert">{error}</p>}
     <div className="sales-summary-actions"><button type="submit" className="primary-btn" disabled={busy||!selected}>{busy?'Saving…':editing?'Save changes':'Create sale'}</button><button type="button" className="secondary-btn" disabled={busy} onClick={close}>Cancel</button></div>
    </aside>
   </form>}
   </>}
   {editing&&isSuperAdmin&&canViewFinance&&<div className="sales-step">
    <p className="muted">Fix mistaken records separately from normal edits. Refund only actual returned money. Correction does not save unsaved form edits.</p>
    {correctionAvailable(editing)?<div className="row-actions"><button type="button" className="secondary-btn compact" disabled={busy||(itemsByOrder.get(editing.id)||[]).length!==1} onClick={()=>openCorrection('amount',editing)}><Edit3 size={15}/> Correct amounts</button><button type="button" className="secondary-btn danger-btn" disabled={busy} onClick={()=>openCorrection('delete',editing)}><Trash2 size={15}/> Delete mistaken sale</button></div>:<p className="muted">This sale is closed, refunded or unavailable; correction is not safe.</p>}
   </div>}
  </div>}
  <div className="panel sales-list-filters">
   <div className="sales-history-heading"><div><h2>Order history</h2><p className="muted">{dateLabel}{recentOrder&&visible.some(o=>o.order_number===recentOrder)?' · recently saved first':''} · {loading?'Loading…':orders.length+' orders'} · by order date {scope==='month'?'· full calendar month (including future-dated entries)':scope==='unpaid'?'· through today only, excludes closed orders'+(!canViewFinance?' · status only; amounts unavailable':''):'· all dates including future entries'}</p></div><button className="secondary-btn" disabled={loading||busy||open} onClick={()=>{setRecentOrder('');setScope('month');report.selectMonth('');setStatusFilter('ALL');setSearch('')}}>Current month</button></div>
   <div className="report-actions" role="group" aria-label="Order date scope"><button type="button" className="secondary-btn" aria-pressed={scope==='month'} disabled={open||busy} onClick={()=>{setRecentOrder('');setScope('month');setStatusFilter('ALL')}}>Selected month</button><button type="button" className="secondary-btn" aria-pressed={scope==='unpaid'} disabled={open||busy} onClick={()=>{setRecentOrder('');setScope('unpaid');setStatusFilter('ALL')}}>Unpaid · all months</button><button type="button" className="secondary-btn" aria-pressed={scope==='all'} disabled={open||busy} onClick={()=>{setRecentOrder('');setScope('all');setStatusFilter('ALL')}}>All order dates</button></div><div className="sales-filter-grid"><BusinessPeriodPicker disabled={busy||open} onSelect={m=>{setRecentOrder('');setScope('month');report.selectMonth(m);setStatusFilter('ALL')}}/><label>Find an order<div className="sales-search-input"><Search size={17}/><input placeholder="Order ID, customer, phone, email or plan…" aria-label="Find order by ID, customer, phone, email or plan" value={search} onChange={e=>{setRecentOrder('');setSearch(e.target.value)}}/></div></label><label>Status<select value={statusFilter} onChange={e=>{setRecentOrder('');setStatusFilter(e.target.value)}}><option value="ALL">All statuses</option>{displayedStatuses.map(s=><option value={s} key={s}>{s.replaceAll('_',' ')}</option>)}</select></label></div>
   <div className="report-actions"><span className="small-text muted">{loading?'Loading records…':error?'Records unavailable':exportScope(dateLabel,visible.length,'Order date'+(!canViewFinance?' · receipt amounts excluded':''))}</span><button type="button" className="secondary-btn" disabled={loading||busy||open} onClick={()=>void load()}>Refresh records</button><button type="button" className="secondary-btn" disabled={loading||!!error||!visible.length||busy} onClick={exportSales}>Export Excel ({visible.length})</button></div>
  </div>
  <div className="table-card sales-table"><table><thead><tr><th>ORDER / DATE</th><th>CUSTOMER</th><th>PRODUCT / PLAN</th><th>TOTAL</th><th>RECEIVED</th><th>BALANCE</th><th>STATUS</th>{isSuperAdmin&&<th>ACTIONS</th>}</tr></thead><tbody>{(loading||error?[]:pageRows).map(o=>{const c=customersById.get(o.customer_id||''),lines=(itemsByOrder.get(o.id)||[]),got=paidByOrder.get(o.id)||0,refunded=refundedByOrder.get(o.id)||0,net=got-refunded,closed=['CANCELLED','REFUNDED','DRAFT','VOIDED'].includes(o.status),balance=closed?0:orderBalance(Number(o.total_amount),got,o.status);return <tr key={o.id}><td data-label="Order / Date"><b>{o.order_number}</b><small className="muted">{o.order_date}</small></td><td data-label="Customer">{c&&onCustomerRecord?<button className="secondary-btn compact record-link" type="button" onClick={()=>onCustomerRecord(c.id)}>{c.name}</button>:c?.name||'—'}<small className="muted">{c?.customer_code||''}{c?.phone||c?.email?' · '+(c.phone||c.email):''}</small></td><td data-label="Product / Plan"><div className="order-item-list">{lines.map(i=><span key={i.id}>{i.item_name} × {i.quantity}</span>)}</div></td><td data-label="Total"><b>{money(Number(o.total_amount))}</b></td><td data-label="Received">{canViewFinance?money(got):'Not available'}{refunded>0&&<small className="muted">Refunded {money(refunded)} · Net {money(net)}</small>}</td><td data-label="Balance"><b className={balance>0?'balance-due':''}>{canViewFinance?money(balance):'Not available'}</b></td><td data-label="Status"><span className={'status-pill '+(o.status==='PAID'?'status-active':o.status==='CANCELLED'?'status-muted':'status-pending')}>{o.status}</span></td>{isSuperAdmin&&<td data-label="Actions"><div className="row-actions">{canViewFinance&&!closed&&capFor('payment',o)>0&&<button className="secondary-btn compact" disabled={busy||open||loading} onClick={()=>openRecord('payment',o)}><Wallet size={13}/> Payment</button>}<button className="secondary-btn compact" disabled={busy||open||loading||closed||!canViewFinance||refunded>0} onClick={()=>void edit(o)}><Edit3 size={13}/> Edit</button>{canViewFinance&&correctionAvailable(o)&&<><button className="secondary-btn compact" disabled={busy||open||loading||lines.length!==1} onClick={()=>openCorrection('amount',o)}><Edit3 size={13}/> Correct amounts</button><button className="secondary-btn compact danger-btn" disabled={busy||open||loading} onClick={()=>openCorrection('delete',o)}><Trash2 size={13}/> Delete sale</button></>}{canViewFinance&&got>0&&<button className="secondary-btn compact danger-btn" disabled={busy||open||loading||closed||capFor('refund',o)<=0} onClick={()=>openRecord('refund',o)}><Trash2 size={13}/> Refund</button>}{canViewFinance&&got===0&&refunded===0&&!closed&&<button className="secondary-btn compact" disabled={busy||open||loading} onClick={()=>void cancel(o)}>Cancel</button>}</div></td>}</tr>})}</tbody></table>{!loading&&!error&&visible.length===0&&<div className="empty-state"><ShoppingBag size={22}/><p>{orders.length?'No matching sales. Change your filters.':'No sales recorded for '+dateLabel+'.'}</p>{canCreate&&!orders.length&&!open&&<button className="secondary-btn" onClick={start}><Plus size={15}/> New sale</button>}</div>}{loading&&<div className="empty-state" role="status">Loading sales…</div>}</div>{!loading&&!error&&visible.length>50&&<div className="directory-pagination" aria-label="Sales pages"><button className="secondary-btn compact" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {pages}</span><button className="secondary-btn compact" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
  {record&&recordOrder&&isSuperAdmin&&canViewFinance&&!loading&&!error&&<SaleRecordDialog key={record.kind+'-'+record.orderId} kind={record.kind} orderNumber={recordOrder.order_number} customerName={customersById.get(recordOrder.customer_id||'')?.name} cap={capFor(record.kind,recordOrder)} today={today()} earliestReceipt={earliestByOrder.get(recordOrder.id)} busy={busy} onCancel={closeRecord} onSave={saveRecord}/>}
  {correction&&isSuperAdmin&&canViewFinance&&<SaleCorrectionDialog key={correction.kind+'-'+correction.order.id} kind={correction.kind} orderNumber={correction.order.order_number} orderDate={correction.order.order_date} customerName={correction.customerName} productLabel={correction.productLabel} total={Number(correction.order.total_amount)} received={correction.received} receiptCount={correction.receiptCount} busy={busy} onCancel={closeCorrection} onSave={saveCorrection}/>}
  {!isSuperAdmin&&<p className="muted small-text">Sale editing and cancellation are restricted to Super Admin accounts.</p>}
 </section>
}
