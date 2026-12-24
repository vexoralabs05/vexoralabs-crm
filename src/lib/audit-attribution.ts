import { supabase } from './supabase'

export type AuditLog = { id:string; actor_id:string|null; action:string; module:string; record_id:string|null; created_at:string }
export type AuditProfile = { id:string; display_name:string; role:string; is_active:boolean }
export async function requireAuditCEO() {
 const {data,error}=await supabase.rpc('current_user_is_super_admin')
 if(error||data!==true)throw new Error('Employee audit history is restricted to the Super Admin.')
}
export async function auditProfiles():Promise<AuditProfile[]> {
  const {data,error}=await supabase.from('profiles').select('id,display_name,role,is_active').order('display_name')
  if(error) throw new Error(error.message)
  return data??[]
}
export async function auditLogs():Promise<AuditLog[]> {
  const {data,error}=await supabase.from('activity_logs').select('id,actor_id,action,module,record_id,created_at').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50)
  if(error)throw new Error(error.message)
  return data??[]
}
export function actorLabel(id:string|null|undefined,profiles:AuditProfile[]) {
  if(!id) return 'Unknown'
  const found=profiles.find(p=>p.id===id)
  return found?.display_name||'Unknown account'
}
export type CustomerAttribution = {createdBy:string;lastEditedBy:string;lastEditedAt:string|null}
export async function customerAttributions(customerIDs:string[]):Promise<Record<string,CustomerAttribution>> {
  const result:Record<string,CustomerAttribution>={}
  for(let i=0;i<customerIDs.length;i+=500){
    const {data,error}=await supabase.rpc('crm_customer_attribution',{p_customer_ids:customerIDs.slice(i,i+500)})
    if(error)throw new Error(error.message)
    for(const row of data??[]) result[row.customer_id]={createdBy:row.created_by_name,lastEditedBy:row.last_edited_by_name,lastEditedAt:row.last_edited_at}
  }
  return result
}
