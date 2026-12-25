import {useEffect,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {X} from 'lucide-react'
import {paymentMethods,validateRecord} from '../lib/sale-record'
import type {RecordKind} from '../lib/sale-record'
type Props={kind:RecordKind;orderNumber:string;customerName?:string;cap:number;today:string;earliestReceipt?:string;busy:boolean;onCancel:()=>void;onSave:(amount:number,date:string,method:string,reason:string)=>Promise<string|void>}
const money=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2}).format(n)
export default function SaleRecordDialog({kind,orderNumber,customerName,cap,today,earliestReceipt,busy,onCancel,onSave}:Props){
 const [amount,setAmount]=useState(''),[date,setDate]=useState(today),[method,setMethod]=useState('BANK TRANSFER'),[reason,setReason]=useState(''),[review,setReview]=useState(false),[error,setError]=useState('')
 const dialog=useRef<HTMLDialogElement>(null),amountRef=useRef<HTMLInputElement>(null),confirmRef=useRef<HTMLButtonElement>(null),lock=useRef(false)
 const isPayment=kind==='payment',label=isPayment?'payment':'refund'
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;const element=dialog.current;if(!element)return;element.showModal();amountRef.current?.focus();return()=>{element.close();if(previous?.isConnected)previous.focus()}},[])
 useEffect(()=>{if(review)confirmRef.current?.focus();else amountRef.current?.focus()},[review])
 const submit=async(e:FormEvent)=>{e.preventDefault();if(busy||lock.current)return;const invalid=validateRecord(kind,amount,date,method,cap,today,earliestReceipt);if(invalid){setError(invalid);setReview(false);return}setError('');if(!review){setReview(true);return}lock.current=true;try{const message=await onSave(Number(amount),date,method,reason);if(message){setError(message);setReview(false)}}catch{setError('Could not confirm the saved record. Refresh sales before retrying.');setReview(false)}finally{lock.current=false}}
 const cancel=()=>{if(!busy&&!lock.current)onCancel()}
 return <dialog ref={dialog} className="sale-record-dialog" aria-labelledby="sale-record-title" aria-describedby="sale-record-disclaimer" onCancel={e=>{e.preventDefault();cancel()}} onKeyDown={e=>{if(e.key==='Tab'){const focusable=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')).filter(el=>!el.closest('[hidden]'));if(!focusable.length){e.preventDefault();return}const first=focusable[0],last=focusable[focusable.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}}}>
  <form onSubmit={submit} noValidate>
   <div className="sale-record-heading"><div><p className="eyebrow">ORDER · {orderNumber}</p><h2 id="sale-record-title">Record {label}</h2>{customerName&&<p className="muted">{customerName}</p>}</div><button type="button" className="icon-btn" aria-label="Close record dialog" disabled={busy} onClick={cancel}><X size={20}/></button></div>
   <p className="sale-record-disclaimer" id="sale-record-disclaimer">{isPayment?'Record money already received from the customer. No customer is charged.':'Record money already returned to the customer. No money is sent or transferred.'}</p>
   <div className="sale-record-cap"><span>{isPayment?'Outstanding amount':'Maximum refundable'}</span><strong>{money(cap)}</strong></div>
   {review?<div className="sale-record-review"><h3>Confirm record details</h3><dl><div><dt>Amount</dt><dd>{money(Number(amount))}</dd></div><div><dt>{isPayment?'Receipt date':'Refund date'}</dt><dd>{date} (Colombo)</dd></div>{isPayment?<div><dt>Method</dt><dd>{method}</dd></div>:<div><dt>Reason</dt><dd>{reason.trim()||'Not provided'}</dd></div>}</dl><p className="muted">Confirm only if this {label} has already taken place.</p></div>:<fieldset disabled={busy} className="sale-record-fields"><label>Amount (LKR)<input ref={amountRef} required type="number" inputMode="decimal" min="0.01" max={cap} step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"/></label><label>{isPayment?'Actual receipt date':'Actual refund date'}<input required type="date" min={!isPayment?earliestReceipt:undefined} max={today} value={date} onChange={e=>setDate(e.target.value)}/></label>{isPayment?<label>Payment method<select value={method} onChange={e=>setMethod(e.target.value)}>{paymentMethods.map(m=><option key={m} value={m}>{m}</option>)}</select></label>:<label>Reason (optional)<textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3}/></label>}</fieldset>}
   {error&&<p className="error-text" role="alert">{error}</p>}
   <div className="sale-record-actions"><button type="button" className="secondary-btn" disabled={busy} onClick={review?()=>setReview(false):cancel}>{review?'Back to edit':'Cancel'}</button><button ref={confirmRef} type="submit" className="primary-btn" disabled={busy||cap<=0}>{busy?'Saving…':review?'Confirm '+label:'Review '+label}</button></div>
  </form>
 </dialog>
}
