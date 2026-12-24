import { ChevronDown } from 'lucide-react'
import { validOrder,within,addDays } from './analyticsMetrics'
import type { Period,ProductSalesData } from './analyticsMetrics'
import './vpn-sales-breakdown.css'
const packages=['100 GB','150 GB','200 GB','250 GB','300 GB','400 GB','500 GB','Unlimited','Other / unknown'] as const
type Package=typeof packages[number]
type Ip='lk'|'sg'|'unknown'
const lkMarker=(text:string)=>/\[LK IP Included\]|\[(?:LK|SL)\]|\b(?:LK|SL|Sri[\s-]*Lank(?:a|an))[\s_-]*(?:IP|IPv4)\b/i.test(text)
const sgMarker=(text:string)=>/\b(?:SG|Singapore)[\s_-]*(?:IP|IPv4)\b/i.test(text)
function allowance(text:string,bare=false):Package|undefined{
 if(/\bunlimited\b/i.test(text))return 'Unlimited'
 const gb=text.match(/\b(\d+(?:\.\d+)?)\s*(?:GB|GIGABYTES?|G)\b/i)?.[1]??(bare&&/^\s*\d+\s*$/.test(text)?text.trim():undefined)
 if(!gb)return undefined
 const label=Number(gb)+' GB';return (packages as readonly string[]).includes(label)?label as Package:'Other / unknown'
}
const clean=(s:string)=>s.trim().replace(/\s+/g,' ')
const provider=(name:string)=>{const networks=[['Airtel',/\bairtel\b/i],['Dialog',/\bdialog\b/i],['SLT',/\bslt\b/i],['Mobitel',/\bmobitel\b/i],['Hutch',/\bhutch\b/i]] as const;const hits=networks.filter(([,re])=>re.test(name));return hits.length===1?hits[0][0]:hits.length>1?'Multiple networks':'Other / unclassified'}
const displayAllowance=(s:string,bare=false)=>/\bunlimited\b/i.test(s)?'Unlimited':((s.match(/\b(\d+(?:\.\d+)?)\s*(?:GB|GIGABYTES?|G)\b/i)?.[1]??(bare&&/^\s*\d+(?:\.\d+)?\s*$/.test(s)?s.trim():undefined))||'')
type Variant={provider:string;name:string;allowance:string;lk:number;sg:number;unknown:number;total:number;source:'Provider package'|'Sale item fallback'}
export function vpnSalesSummary(data:ProductSalesData,period:Period){
 const byProduct=new Map((data.catalogProducts??[]).map(p=>[p.id,p]))
 const byPrice=new Map((data.vpnPrices??[]).map(x=>[x.id,x]))
 const bySubscription=new Map<string,NonNullable<ProductSalesData['vpnSubscriptions']>>()
 for(const s of data.vpnSubscriptions??[]){if(!s.order_item_id)continue;const rows=bySubscription.get(s.order_item_id)??[];rows.push(s);bySubscription.set(s.order_item_id,rows)}
 const orders=new Set(data.orders.filter(o=>validOrder(o)&&within(o.order_date,period)).map(o=>o.id))
 const rows=packages.map(name=>({name,lk:0,sg:0,unknown:0,total:0}))
 const seen=new Set<string>()
 const variants=new Map<string,Variant>()
 for(const item of data.items){
  const product=item.product_id?byProduct.get(item.product_id):undefined
  if(!orders.has(item.order_id)||seen.has(item.id)||!(item.division==='VPN'||product?.division==='VPN'||product?.sku==='VPN-SG'||item.sku_snapshot==='VPN-SG'))continue
  seen.add(item.id);const qty=Number(item.quantity);if(!Number.isFinite(qty)||qty<=0)continue
  const price=item.price_id?byPrice.get(item.price_id):undefined,linked=bySubscription.get(item.id)??[]
  const history=linked.map(s=>[s.plan_name,s.notes??''].join(' ')).join(' ')
  const itemName=item.item_name||''
  // Persisted item marker wins. Legacy LK plans/notes take precedence over the old VPN-SG fallback.
  const ip:Ip=lkMarker(itemName)||lkMarker(history)?'lk':sgMarker(itemName)||sgMarker(history)||product?.sku==='VPN-SG'||item.sku_snapshot==='VPN-SG'?'sg':'unknown'
  const plan=allowance(itemName)??linked.map(s=>allowance(s.data_allowance??'',true)).find(Boolean)??allowance(price?.data_allowance??'',true)??allowance(price?.label??'')??'Other / unknown'
  const row=rows.find(x=>x.name===plan)!
  row[ip]+=qty;row.total+=qty
  const plans=[...new Map(linked.map(s=>clean(s.plan_name??'')).filter(Boolean).map(n=>[n.toLowerCase(),n])).values()].sort()
  const name=plans.length?plans.join(' / '):itemName.trim()||product?.name||'Unnamed VPN package'
  const network=provider(name)
  const rawAllowance=linked.map(s=>displayAllowance(s.data_allowance??'',true)).find(Boolean)||displayAllowance(price?.data_allowance??'',true)||displayAllowance(itemName)
  const exact=plan!=='Other / unknown'?plan:rawAllowance==='Unlimited'?'Unlimited':rawAllowance?Number(rawAllowance)+' GB':'Unknown'
  const source:Variant['source']=plans.length?'Provider package':'Sale item fallback'
  const key=JSON.stringify([network,name.toLowerCase(),exact,source])
  const variant=variants.get(key)??{provider:network,name,allowance:exact,lk:0,sg:0,unknown:0,total:0,source}
  variant[ip]+=qty;variant.total+=qty;variants.set(key,variant)
 }
 const totals=rows.reduce((acc,x)=>({lk:acc.lk+x.lk,sg:acc.sg+x.sg,unknown:acc.unknown+x.unknown,total:acc.total+x.total}),{lk:0,sg:0,unknown:0,total:0})
 const known=rows.filter(x=>x.name!=='Other / unknown'),sold=known.filter(x=>x.total>0)
 const best=sold.length?sold.filter(x=>x.total===Math.max(...sold.map(y=>y.total))).map(x=>x.name):[]
 const least=sold.length?sold.filter(x=>x.total===Math.min(...sold.map(y=>y.total))).map(x=>x.name):[]
 return{rows,totals,best,least,unsold:known.filter(x=>x.total===0).map(x=>x.name),variants:[...variants.values()].sort((a,b)=>a.provider.localeCompare(b.provider)||b.total-a.total||a.name.localeCompare(b.name)||a.allowance.localeCompare(b.allowance,undefined,{numeric:true}))}
}
export default function VpnSalesBreakdown({data,period,ready=true,error=''}:{data:ProductSalesData;period:Period;ready?:boolean;error?:string}){
 const s=vpnSalesSummary(data,period)
 return <section className="panel vpn-sales-analysis" aria-label="VPN sales analysis"><div className="panel-heading"><div><p className="eyebrow">VPN PERFORMANCE</p><h2>VPN sales analysis</h2><p className="muted">{period.start} to {addDays(period.end,-1)} · units sold by order date · Sri Lanka time</p></div></div>
 {error?<p className="error-text" role="alert">{error}</p>:!ready?<p role="status">Loading VPN sales…</p>:<>
 <div className="vpn-analysis-cards"><div><small>Total VPN units</small><strong>{s.totals.total}</strong></div><div><small>Sri Lankan IP</small><strong>{s.totals.lk}</strong></div><div><small>Standard Singapore IP</small><strong>{s.totals.sg}</strong></div><div><small>Unclassified IP</small><strong>{s.totals.unknown}</strong></div></div>
 <div className="vpn-analysis-highlights"><div><b>Best-selling allowance</b><span>{s.best.length?s.best.join(', ')+' · '+s.rows.find(x=>x.name===s.best[0])?.total+' units':'No known package sales'}</span></div><div><b>Least-selling among sold allowances</b><span>{s.least.length?s.least.join(', ')+' · '+s.rows.find(x=>x.name===s.least[0])?.total+' units':'No known package sales'}</span></div><div><b>Zero-sales allowances</b><span>{s.unsold.length?s.unsold.join(', '):'All listed allowances sold'}</span></div></div>
 <details className="vpn-disclosure"><summary><span><b>Package details</b><small>{s.variants.length} recorded variants · all allowances and provider networks</small></span><ChevronDown size={19} aria-hidden="true"/></summary><div className="vpn-disclosure-content">
 <div className="vpn-analysis-table" role="region" aria-label="VPN package sales by IP type" tabIndex={0}><table><thead><tr><th>Data allowance</th><th>Sri Lankan IP</th><th>Singapore IP</th><th>Unclassified</th><th>Total units</th></tr></thead><tbody>{s.rows.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.lk}</td><td>{x.sg}</td><td>{x.unknown}</td><td><b>{x.total}</b></td></tr>)}</tbody></table></div>
 <div className="vpn-analysis-ranking"><h3>Sales by network & package</h3><p className="muted">Every recorded package and data allowance, grouped by network.</p>{s.variants.length?<div className="vpn-variant-list" role="region" aria-label="All VPN provider package sales" tabIndex={0}>{[...new Set(s.variants.map(x=>x.provider))].map(network=><section className="vpn-variant-group" key={network}><div className="vpn-network-label"><b>{network}</b><span>{s.variants.filter(x=>x.provider===network).reduce((sum,x)=>sum+x.total,0)} units</span></div>{s.variants.filter(x=>x.provider===network).map(x=><article className="vpn-variant-row" key={JSON.stringify([x.name,x.allowance,x.source])}><div><b>{x.name}</b><small>{x.allowance} · {x.source==='Sale item fallback'?'Provider package not recorded':'Provider package'}</small></div><div className="vpn-variant-counts"><span>LK {x.lk} · SG {x.sg}{x.unknown>0?' · Other '+x.unknown:''}</span><strong>{x.total} units</strong></div></article>)}</section>)}</div>:<p className="muted">No recorded VPN orders for this month.</p>}</div>
 <p className="muted vpn-analysis-note">Counts use valid booked VPN order quantities, including older sales even if subscriptions are retired. Explicit Sri Lankan IP markers and available linked legacy plan details identify LK orders, otherwise standard VPN-SG product snapshots identify Singapore IP. Unclear IP/allowances are shown separately rather than guessed. Provider variants use linked subscription plan names; if unavailable, the recorded sale item is labeled as a fallback.</p></div></details></>}
 </section>
}
