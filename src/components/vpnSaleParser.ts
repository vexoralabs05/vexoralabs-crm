import { providerExpiryDate } from './renewalDates'
export type ParsedVpnOrder = {orderId:string;customer:string;packageName:string;connectionType:string;data:string;expiry:string;usageUrl:string;lkIp:boolean}
export function parseVpnOrder(raw:string):ParsedVpnOrder{
 const order=raw.match(/^Order:[ \t]*(.+?)[ \t]+[—–-][ \t]+(.+)$/im)??raw.match(/^Order:[ \t]*([^—\r\n]+)[ \t]*—[ \t]*(.+)$/im)
 const bareOrder=raw.match(/^Order:[ \t]*([^\r\n]+)$/im)
 const namedCustomer=raw.match(/^(?:Customer(?: name)?|Name):[ \t]*(.+)$/im)
 const pkg=raw.match(/^Package:[ \t]*(.+)$/im)
 const data=raw.match(/^Data:[ \t]*(.+)$/im)
 const expires=raw.match(/^Expires:[ \t]*(.+)$/im)
 const usage=raw.match(/^Usage link:[ \t]*(https:\/\/\S+)/im)
 const packageLine=pkg?.[1]?.trim()??''
 const connection=packageLine.match(/\(([^)]+)\)\s*$/)
 return {orderId:order?.[1]?.trim()??bareOrder?.[1]?.trim()??'',customer:order?.[2]?.trim()??namedCustomer?.[1]?.trim()??'',packageName:packageLine.replace(/\s*\([^)]+\)\s*$/,'').trim(),connectionType:connection?.[1]?.trim()??'',data:data?.[1]?.trim()??'',expiry:expires?.[1]?.trim()??'',usageUrl:usage?.[1]?.trim()??'',lkIp:/\bsri\s+lanka(?:n)?\s+ip\b/i.test(packageLine)}
}
export const exampleVpnOrder='Order: SAMPLE-001 — Sample customer\nPackage: Example network (ROUTER)\nData: 100 GB\nExpires: 13 Jan 2027\nUsage link: https://example.invalid/sub/sample'
export const normalizeAllowance=(allowance:string|null|undefined)=>(allowance??'').trim().toLowerCase().replace(/\s*gb\s*$/i,'').replace(/\s+/g,'')
export const vpnExpiryDate=(parsed:ParsedVpnOrder)=>providerExpiryDate(parsed.expiry)
export function isVpnOrderComplete(parsed:ParsedVpnOrder,raw:string,expiryDate:string){
 return [parsed.orderId,parsed.customer,parsed.packageName,parsed.data,expiryDate,parsed.usageUrl].every(Boolean)
  && /^https:\/\//i.test(parsed.usageUrl)
  && parsed.usageUrl.length<=2048 && raw.length<=20000
}

export const LK_IP_SURCHARGE=150
export const hasSriLankanIp=(packageName:string,notes?:string|null)=>/\bsri\s+lanka(?:n)?\s+ip\b/i.test(packageName)||/\bsri\s+lanka(?:n)?\s+ip\b/i.test(notes??'')
