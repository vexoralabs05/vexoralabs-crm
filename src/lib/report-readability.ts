type JournalSearchRow={occurred_on:string,event_type:string,description:string|null,source_table:string}
export const financeEventTypes=['SALE','PAYMENT_RECEIVED','EXPENSE_ACCRUED','EXPENSE_PAID','REFUND'] as const
export function journalEventOptions(rows:{event_type:string}[]){
 return [...new Set<string>(['CASH_PAID',...financeEventTypes,...rows.map(r=>r.event_type)])].sort()
}
// Explicitly constrain drill-through to the finance period already selected.
// Search and event selection never change financial totals or the shared month.
export function filterJournal<T extends JournalSearchRow>(rows:T[],from:string,through:string,event:string,query:string):T[]{
 const q=query.trim().toLowerCase()
 return rows.filter(r=>r.occurred_on>=from&&r.occurred_on<=through&&(event==='ALL'||(event==='CASH_PAID'?(r.event_type==='EXPENSE_PAID'||r.event_type==='REFUND'):r.event_type===event))&&(!q||[r.description??'',r.source_table,r.event_type,r.occurred_on].join(' ').toLowerCase().includes(q)))
}
export function reportMoney(value:number,recorded:boolean,format:(n:number)=>string){
 return recorded?format(value):'—'
}
