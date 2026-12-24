import {useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {Plus,X} from 'lucide-react'
import {supabase} from '../lib/supabase'
import type {Tables} from '../types/database'
type Product=Tables<'products'>
type Price=Tables<'product_prices'>
type Tier={id:string|null;label:string;amount:string;data_allowance:string;validity_days:string;retire:boolean}
const emptyTier=():Tier=>({id:null,label:'',amount:'',data_allowance:'',validity_days:'',retire:false})
export default function ProductCatalogModal({product,existingPrices,onClose,onSaved}:{product:Product|null;existingPrices:Price[];onClose:()=>void;onSaved:()=>void}){
 const [name,setName]=useState(product?.name??''),[description,setDescription]=useState(product?.description??''),[sku,setSku]=useState(product?.sku??''),[division,setDivision]=useState(product?.division??'OTHER'),[cost,setCost]=useState(product?.unit_cost==null?'':String(product.unit_cost))
 const [tiers,setTiers]=useState<Tier[]>(existingPrices.map(p=>({id:p.id,label:p.label,amount:String(p.amount),data_allowance:p.data_allowance??'',validity_days:p.validity_days==null?'':String(p.validity_days),retire:false})))
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const lock=useRef(false)
 const edit=(index:number,change:Partial<Tier>)=>setTiers(current=>current.map((t,i)=>i===index?{...t,...change}:t))
 const save=async(event:FormEvent)=>{event.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setError('')
  try{
   const payload=tiers.map(t=>{
    if(!t.retire&&(!t.label.trim()||!t.amount.trim()||!Number.isFinite(Number(t.amount))||Number(t.amount)<0||t.validity_days&&(!Number.isInteger(Number(t.validity_days))||Number(t.validity_days)<=0)))throw Error('Check each tier label, amount and validity.')
    return {id:t.id,label:t.label.trim(),amount:Number(t.amount),data_allowance:t.data_allowance.trim()||null,validity_days:t.validity_days?Number(t.validity_days):null,retire:t.retire}
   })
   const rpc=supabase as unknown as {rpc(name:'crm_save_catalog_product',args:Record<string,unknown>):PromiseLike<{error:{message:string}|null}>}
   const {error}=await rpc.rpc('crm_save_catalog_product',{p_product_id:product?.id??null,p_expected_updated_at:product?.updated_at??null,p_name:name.trim(),p_sku:sku.trim().toUpperCase(),p_division:division,p_description:description.trim()||null,p_unit_cost:cost.trim()?Number(cost):null,p_tiers:payload})
   if(error)throw Error(error.message);window.dispatchEvent(new Event('vexora:clear-dirty'));onSaved()
  }catch(e){setError(e instanceof Error?e.message:'Catalog could not be saved.')}finally{lock.current=false;setBusy(false)}
 }
 const close=()=>{if(!busy){window.dispatchEvent(new Event('vexora:clear-dirty'));onClose()}}
 return <div className="modal-backdrop"><form className="modal-card catalog-editor" style={{width:'min(760px,96vw)',maxHeight:'90vh',overflowY:'auto'}} onSubmit={save}><div className="modal-heading"><div><p className="eyebrow">CATALOGUE</p><h2>{product?'Edit product and prices':'Add new product'}</h2></div><button type="button" className="icon-btn" aria-label="Close" disabled={busy} onClick={close}><X size={18}/></button></div>
 <fieldset disabled={busy} style={{padding:0,border:0,minWidth:0}}><label>Product name<input value={name} onChange={e=>setName(e.target.value)} required/></label><label>Description<input value={description} onChange={e=>setDescription(e.target.value)}/></label><div className="form-row"><label>SKU<input value={sku} onChange={e=>setSku(e.target.value)} required disabled={product?.sku==='VPN-SG'}/></label><label>Division<select value={division} onChange={e=>setDivision(e.target.value)} disabled={product?.sku==='VPN-SG'}>{['VPN','DIGITAL','CLOTHING','OTHER'].map(v=><option key={v}>{v}</option>)}</select></label></div><label>Unit cost (LKR)<input type="number" min="0" step="0.01" value={cost} onChange={e=>setCost(e.target.value)}/></label>
 <h3>Active price tiers</h3><p className="muted">Unchanged tiers are retained. Only a changed tier receives a new price version; historical sales keep their original price.</p>
 {tiers.map((tier,i)=><div key={tier.id??i} className="panel" style={{marginTop:12,padding:12}}><label>Tier {i+1} · {tier.retire?'Retire this tier':'Keep / update'}<input value={tier.label} onChange={e=>edit(i,{label:e.target.value})} required={!tier.retire} disabled={tier.retire}/></label><div className="form-row"><label>Amount (LKR)<input type="number" min="0" step=".01" value={tier.amount} onChange={e=>edit(i,{amount:e.target.value})} required={!tier.retire} disabled={tier.retire}/></label><label>Data allowance<input value={tier.data_allowance} onChange={e=>edit(i,{data_allowance:e.target.value})} placeholder="100 GB / Unlimited" disabled={tier.retire}/></label></div><label>Validity in days (blank for lifetime)<input min="1" step="1" type="number" value={tier.validity_days} onChange={e=>edit(i,{validity_days:e.target.value})} disabled={tier.retire}/></label><button type="button" className="secondary-btn compact" onClick={()=>tier.id?edit(i,{retire:!tier.retire}):setTiers(rows=>rows.filter((_,j)=>i!==j))}>{tier.id?tier.retire?'Keep tier':'Retire tier':'Remove new tier'}</button></div>)}
 <button type="button" className="secondary-btn" onClick={()=>setTiers(t=>[...t,emptyTier()])} style={{marginTop:12}}><Plus size={16}/> Add price tier</button></fieldset>{error&&<p className="error-text" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-btn" disabled={busy} onClick={close}>Cancel</button><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Save product and tiers'}</button></div></form></div>
}
