export type SearchValue=string|number|null|undefined
// Literal matching only: no user text is interpolated into PostgREST filters.
export function matchesRecord(query:string,fields:SearchValue[]):boolean{
 const q=query.trim().toLocaleLowerCase();if(!q)return true
 const words=q.split(/\s+/);const searchable=fields.map(v=>String(v??'').toLocaleLowerCase()).join(' ')
 if(words.every(word=>searchable.includes(word)))return true
 // Normalize just phone-like searches; do not interpret alphabetic IDs as digits.
 const dial=q.replace(/[\s()+.-]/g,'')
 if(/^\d{4,}$/.test(dial))return fields.some(value=>{const text=String(value??'').trim();return /^[+\d\s().-]+$/.test(text)&&text.replace(/[^0-9]/g,'').includes(dial)})
 return false
}
export function orderBalance(total:number,received:number,status:string){return ['CANCELLED','REFUNDED','DRAFT'].includes(status)?0:Math.max(0,Math.round((total-received)*100)/100)}
export const unpaidStatus=(status:string)=>['CONFIRMED','PARTIALLY_PAID','PENDING'].includes(status)
export const exportScope=(period:string,count:number,basis:string)=>`${count} matching ${count===1?'record':'records'} · ${period} · ${basis}`
