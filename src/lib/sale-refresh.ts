type SaleScope='month'|'all'|'unpaid'
export function saleRevealScope(scope:SaleScope,reportMonth:string,savedDate:string):SaleScope {
 return scope==='unpaid'||(scope==='month'&&savedDate.slice(0,7)!==reportMonth)?'all':scope
}
export function prioritizeSavedSale<T extends {order_number:string}>(rows:T[],orderNumber:string):T[]{
 if(!orderNumber)return rows
 const index=rows.findIndex(row=>row.order_number===orderNumber)
 return index>0?[rows[index],...rows.slice(0,index),...rows.slice(index+1)]:rows
}
