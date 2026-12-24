import {useEffect,useRef,useState} from 'react'
import {X,ArrowUpRight} from 'lucide-react'
import {supabase} from '../lib/supabase'
import {allPages,linkedPages} from '../lib/paging'
import type {Tables} from '../types/database'
type Customer=Pick<Tables<'customers'>,'id'|'name'|'customer_code'|'created_at'|'phone'|'email'>
type BasicCustomer=Pick<Customer,'id'|'name'|'customer_code'|'created_at'>
type Order=Pick<Tables<'orders'>,'id'|'order_number'|'order_date'|'status'|'total_amount'>
type Line=Pick<Tables<'order_items'>,'id'|'order_id'|'item_name'|'quantity'>
type VPN=Pick<Tables<'subscriptions'>,'id'|'provider_order_id'|'plan_name'|'start_date'|'expiry_date'|'status'|'data_allowance'>
type Props={customerId:string;canSeeContact:boolean;canSeeOrders:boolean;canSeeVpn:boolean;onClose:()=>void;onOpenOrder:(order:string)=>void;onOpenVpn:(provider:string)=>void}
const money=(value:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2}).format(value)
export default function CustomerRecordDialog({customerId,canSeeContact,canSeeOrders,canSeeVpn,onClose,onOpenOrder,onOpenVpn}:Props){
 const [customer,setCustomer]=useState<Customer|null>(null),[orders,setOrders]=useState<Order[]>([]),[lines,setLines]=useState<Line[]>([]),[vpn,setVpn]=useState<VPN[]>([]),[errors,setErrors]=useState<string[]>([]),[busy,setBusy]=useState(true),[page,setPage]=useState(1),[vpnPage,setVpnPage]=useState(1)
 const closeRef=useRef<HTMLButtonElement>(null)
 useEffect(()=>{let alive=true;setCustomer(null);setOrders([]);setLines([]);setVpn([]);setErrors([]);setBusy(true);setPage(1);setVpnPage(1)
  const fail=(message:string)=>{if(alive)setErrors(current=>[...current,message])}
  const load=async()=>{
   const result=canSeeContact?await supabase.from('customers').select('id,name,customer_code,created_at,phone,email').eq('id',customerId).maybeSingle():await supabase.from('customers').select('id,name,customer_code,created_at').eq('id',customerId).maybeSingle()
   if(!alive)return
   if(result.error||!result.data){fail('Customer record is unavailable under your current access.');setBusy(false);return}
   const basic=result.data as BasicCustomer&Partial<Pick<Customer,'phone'|'email'>>
   setCustomer({...basic,phone:canSeeContact?basic.phone??null:null,email:canSeeContact?basic.email??null:null})
   await Promise.all([
    canSeeOrders?(async()=>{try{const found=await allPages<Order>((a,b)=>supabase.from('orders').select('id,order_number,order_date,status,total_amount').eq('customer_id',customerId).order('order_date',{ascending:false}).order('id').range(a,b));const details=await linkedPages<Line>(found.map(o=>o.id),(ids,a,b)=>supabase.from('order_items').select('id,order_id,item_name,quantity').in('order_id',ids).order('id').range(a,b));if(alive){setOrders(found);setLines(details)}}catch{fail('Linked sales could not be loaded.')}})():Promise.resolve(),
    canSeeVpn?(async()=>{try{const found=await allPages<VPN>((a,b)=>supabase.from('subscriptions').select('id,provider_order_id,plan_name,start_date,expiry_date,status,data_allowance').eq('customer_id',customerId).order('start_date',{ascending:false}).order('id').range(a,b));if(alive)setVpn(found)}catch{fail('Linked VPN subscriptions could not be loaded.')}})():Promise.resolve()
   ])
   if(alive)setBusy(false)
  };void load().catch(()=>{if(alive){setBusy(false);fail('Customer record could not be loaded.')}})
  return()=>{alive=false}
 },[customerId,canSeeContact,canSeeOrders,canSeeVpn])
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;closeRef.current?.focus();return()=>{if(previous?.isConnected)previous.focus()}},[])
 return <div className="modal-backdrop" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose()}if(e.key==='Tab'){const focusable=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]'));if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}}}><section className="modal-card customer-record-dialog" role="dialog" aria-modal="true" aria-label="Customer record" style={{width:'min(760px,96vw)',maxHeight:'90dvh',overflowY:'auto'}}>
  <div className="modal-heading"><div><p className="eyebrow">LINKED CUSTOMER RECORD</p><h2>{customer?.name??'Customer details'}</h2></div><button ref={closeRef} type="button" className="icon-btn" aria-label="Close customer details" onClick={onClose}><X size={20}/></button></div>
  {busy&&<p role="status">Loading permitted records…</p>}{errors.map(e=><p key={e} className="error-text" role="alert">{e}</p>)}
  {customer&&<><div className="panel"><b>{customer.customer_code}</b><p className="muted">Added {new Date(customer.created_at).toLocaleDateString('en-GB',{timeZone:'Asia/Colombo'})} (Colombo)</p>{canSeeContact&&<><p>Phone: {customer.phone??'Not recorded'}</p><p>Email: {customer.email??'Not recorded'}</p></>}</div>
  {canSeeOrders&&<section style={{marginTop:16}}><h3>Related sales · all dates</h3>{!busy&&!errors.includes('Linked sales could not be loaded.')&&!orders.length&&<p className="muted">No permitted sales linked to this customer.</p>}{orders.slice((page-1)*20,page*20).map(o=><div key={o.id} className="panel" style={{marginBottom:8}}><b>{o.order_number} · {o.status}</b><p className="muted">{o.order_date} · {money(Number(o.total_amount))}</p><p>{lines.filter(l=>l.order_id===o.id).map(l=>l.item_name+' × '+l.quantity).join(', ')||'No visible order items'}</p><button className="secondary-btn compact" onClick={()=>onOpenOrder(o.order_number)}>Open sale <ArrowUpRight size={13}/></button></div>)}{orders.length>20&&<div className="directory-pagination"><button className="secondary-btn" disabled={page===1} onClick={()=>setPage(x=>x-1)}>Previous</button><span>{page}/{Math.ceil(orders.length/20)}</span><button className="secondary-btn" disabled={page*20>=orders.length} onClick={()=>setPage(x=>x+1)}>Next</button></div>}</section>}
  {canSeeVpn&&<section style={{marginTop:16}}><h3>Related VPN · all retained subscriptions</h3>{!busy&&!errors.includes('Linked VPN subscriptions could not be loaded.')&&!vpn.length&&<p className="muted">No permitted VPN subscriptions linked to this customer.</p>}{vpn.slice((vpnPage-1)*20,vpnPage*20).map(v=><div key={v.id} className="panel" style={{marginBottom:8}}><b>{v.provider_order_id} · {v.status}</b><p>{v.plan_name} · {v.data_allowance??'No allowance recorded'}</p><p className="muted">Start {v.start_date} · expiry {v.expiry_date}</p><button className="secondary-btn compact" onClick={()=>onOpenVpn(v.provider_order_id)}>Open VPN record <ArrowUpRight size={13}/></button></div>)}{vpn.length>20&&<div className="directory-pagination"><button className="secondary-btn" disabled={vpnPage===1} onClick={()=>setVpnPage(x=>x-1)}>Previous</button><span>{vpnPage}/{Math.ceil(vpn.length/20)}</span><button className="secondary-btn" disabled={vpnPage*20>=vpn.length} onClick={()=>setVpnPage(x=>x+1)}>Next</button></div>}</section>}
  <p className="muted">Only records permitted for your role are shown. Usage links and raw provider details are excluded.</p></>}
 </section></div>
}
