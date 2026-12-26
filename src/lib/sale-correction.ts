export type CorrectionKind='delete'|'amount'
export type CorrectionDraft={kind:CorrectionKind;orderNumber:string;confirmation:string;reason:string;total:string;received:string;correctReceipt:boolean;priorReceived:number;receiptCount:number}
export function validateSaleCorrection(d:CorrectionDraft):string|undefined{
 if(d.confirmation!==d.orderNumber)return 'Type the exact order number to confirm.'
 if(!d.reason.trim()||d.reason.trim().length>500)return 'Enter a reason (1–500 characters) for the correction.'
 if(d.kind==='delete')return
 const valid=(value:string)=>/^(?:\d+)(?:\.\d{1,2})?$/.test(value.trim())&&Number.isFinite(Number(value))&&Number(value)<=9999999999.99
 if(!valid(d.total))return 'Enter a valid corrected sale total with at most two decimals.'
 if(d.correctReceipt&&d.receiptCount!==1)return 'Only a single existing received payment can be corrected here.'
 if(d.correctReceipt&&!valid(d.received))return 'Enter the actual amount received with at most two decimals.'
 const received=d.correctReceipt?Number(d.received):d.priorReceived
 if(received>Number(d.total))return 'The actual amount received cannot exceed the corrected sale total. If the recorded receipt was wrong, explicitly correct it below.'
}
