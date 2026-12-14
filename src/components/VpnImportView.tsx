import { useMemo, useState } from 'react'
import { ClipboardPaste, FileCheck2, ShieldCheck } from 'lucide-react'

type Parsed={orderId:string;customer:string;packageName:string;connectionType:string;data:string;expiry:string;usageUrl:string}
function parse(raw:string):Parsed{
 const order=raw.match(/^Order:\s*([^—\r\n]+)\s*[—-]\s*(.+)$/im)
 const pkg=raw.match(/^Package:\s*(.+)$/im)
 const data=raw.match(/^Data:\s*(.+)$/im)
 const expires=raw.match(/^Expires:\s*(.+)$/im)
 const usage=raw.match(/^Usage link:\s*(https?:\/\/\S+)/im)
 const packageLine=pkg?.[1]?.trim()??''
 const connection=packageLine.match(/\(([^)]+)\)\s*$/)
 return {orderId:order?.[1]?.trim()??'',customer:order?.[2]?.trim()??'',packageName:packageLine.replace(/\s*\([^)]+\)\s*$/,'').trim(),connectionType:connection?.[1]?.trim()??'',data:data?.[1]?.trim()??'',expiry:expires?.[1]?.trim()??'',usageUrl:usage?.[1]?.trim()??''}
}
export default function VpnImportView(){
 const [raw,setRaw]=useState('')
 const parsed=useMemo(()=>parse(raw),[raw])
 const required=[parsed.orderId,parsed.customer,parsed.packageName,parsed.data,parsed.expiry,parsed.usageUrl]
 const complete=required.every(Boolean)&&/^https:\/\//i.test(parsed.usageUrl)
 const example='Order: U4BUPV — Dilmith\nPackage: DIALOG ZOOM 298/724 (ROUTER)\nData: 100 GB\nExpires: 13 Jan 2027\nUsage link: https://sg8.n-x-p.store:2087/sub/example'
 return <section className="content-section"><div className="page-heading"><div><p className="eyebrow">VPN OPERATIONS</p><h1>VPN subscription import</h1><p className="muted">Paste the provider order text and review extracted fields before importing.</p></div><span className="pill">PARSER PREVIEW</span></div>
 <div className="vpn-grid"><div className="panel"><div className="panel-heading"><div><h2><ClipboardPaste size={16}/> Paste order details</h2><p className="muted">Supported template: Order, Package, Data, Expires, Usage link.</p></div></div><textarea className="paste-area" value={raw} onChange={e=>setRaw(e.target.value)} placeholder={example}/><div className="form-actions"><button className="secondary-btn" onClick={()=>setRaw(example)}>Load sample</button><button className="secondary-btn" onClick={()=>setRaw('')}>Clear</button></div></div>
 <div className="panel"><div className="panel-heading"><div><h2><FileCheck2 size={16}/> Extracted information</h2><p className="muted">Check each field before saving.</p></div><span className={`status-pill ${complete?'status-active':'status-muted'}`}>{complete?'Complete':'Incomplete'}</span></div><div className="parsed-list">{[['Order ID',parsed.orderId],['Customer',parsed.customer],['Package',parsed.packageName],['Connection',parsed.connectionType||'Not detected'],['Data',parsed.data],['Expiry',parsed.expiry],['Usage URL',parsed.usageUrl]].map(([label,value])=><div key={label}><small>{label}</small><b>{value||'Not detected'}</b></div>)}</div><div className="bottom-note"><ShieldCheck size={16}/><span>Parser preview only. The next import workflow will match the data allowance to the configured price list, detect duplicate order IDs and ask you to confirm payment status before writing any records.</span></div></div></div>
 </section>
}
