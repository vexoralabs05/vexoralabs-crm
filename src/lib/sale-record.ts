export type RecordKind='payment'|'refund'
export const paymentMethods=['CASH','BANK TRANSFER','OTHER'] as const
export function recordCap(kind:RecordKind,total:number,received:number,refunded:number,status:string):number {
 if(['CANCELLED','REFUNDED','DRAFT','VOIDED'].includes(status))return 0
 const raw=kind==='payment'?total-received:Math.min(total,received)-refunded
 return Number.isFinite(raw)?Math.max(0,Math.round(raw*100)/100):0
}
export function validateRecord(kind:RecordKind,amountText:string,date:string,method:string,cap:number,today:string,earliestReceipt?:string):string {
 const amount=Number(amountText)
 if(!amountText.trim()||!Number.isFinite(amount)||amount<=0||amount>cap||Math.abs(amount*100-Math.round(amount*100))>0.0001)return 'Enter a valid '+(kind==='payment'?'payment':'refundable')+' amount within the available limit (up to 2 decimals).'
 const parsed=new Date(date+'T00:00:00Z')
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date>today)return 'Select a valid '+(kind==='payment'?'receipt':'refund')+' date no later than today.'
 if(kind==='refund'&&(!earliestReceipt||date<earliestReceipt))return 'Refund date cannot precede the first recorded receipt.'
 if(kind==='payment'&&!paymentMethods.some(value=>value===method))return 'Choose a valid payment method.'
 return ''
}
