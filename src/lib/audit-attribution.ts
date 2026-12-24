import { supabase } from './supabase'

export type AuditLog = { id:string; actor_id:string|null; action:string; module:string; record_id:string|null; created_at:string }
export type AuditProfile = { id:string; display_name:string; role:string; is_active:boolean }
type CustomerSource = { id:string; created_by:string|null; created_at:string; updated_at:string }
const ceoEmails = new Set(['shenolperera5@gmail.com','thenulvidusitha10@gmail.com'])
export async function requireAuditCEO() {
  const {data:{user},error}=await supabase.auth.getUser()
  if(error||!user||!ceoEmails.has((user.email||'').toLowerCase())) throw new Error('Employee audit history is restricted to the CEO.')
  const {data:profile,error:profileError}=await supabase.from('profiles').select('role,is_active').eq('id',user.id).maybeSingle()
  if(profileError||profile?.role!=='CEO'||!profile.is_active) throw new Error('Employee audit history is restricted to the CEO.')
}
export async function auditProfiles():Promise<AuditProfile[]> {
  const {data,error}=await supabase.from('profiles').select('id,display_name,role,is_active').order('display_name')
  if(error) throw new Error(error.message)
  return data??[]
}
export async function auditLogs(customerOnly=false):Promise<AuditLog[]> {
  const rows:AuditLog[]=[]
  for(let offset=0;;offset+=500){
    let query=supabase.from('activity_logs').select('id,actor_id,action,module,record_id,created_at').order('created_at',{ascending:false}).order('id',{ascending:false})
    if(customerOnly) query=query.eq('module','CUSTOMERS').in('action',['INSERT','UPDATE'])
    const {data,error}=await query.range(offset,offset+499)
    if(error) throw new Error(error.message)
    rows.push(...(data??[]))
    if(!data||data.length<500) return rows
  }
}
export function actorLabel(id:string|null|undefined,profiles:AuditProfile[]) {
  if(!id) return 'Unknown'
  const found=profiles.find(p=>p.id===id)
  return found?.display_name||'Unknown account'
}
export function attributeCustomers(customers:CustomerSource[],logs:AuditLog[],profiles:AuditProfile[]) {
  const creation=new Map<string,AuditLog>(), edits=new Map<string,AuditLog>()
  for(const log of logs){if(log.module!=='CUSTOMERS'||!log.record_id)continue;if(log.action==='INSERT'&&!creation.has(log.record_id))creation.set(log.record_id,log);if(log.action==='UPDATE'&&!edits.has(log.record_id))edits.set(log.record_id,log)}
  return Object.fromEntries(customers.map(c=>{
    const inserted=creation.get(c.id),edited=edits.get(c.id)
    const creator=inserted?inserted.actor_id:c.created_by
    const hasUnloggedEdit=new Date(c.updated_at).getTime()>new Date(c.created_at).getTime()
    return [c.id,{createdBy:actorLabel(creator,profiles),lastEditedBy:edited?actorLabel(edited.actor_id,profiles):hasUnloggedEdit?'Unknown':'Not edited',lastEditedAt:edited?.created_at??null}]
  }))
}
