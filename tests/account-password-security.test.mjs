import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
const source=readFileSync(new URL('../supabase/functions/manage-admin/index.ts',import.meta.url),'utf8').replace(/^import .*$/gm,'')
const program=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
const owner='aaaaaaaa-0000-4000-8000-000000000001',staff='aaaaaaaa-0000-4000-8000-000000000002',otherOwner='aaaaaaaa-0000-4000-8000-000000000003'
// Isolated synthetic fixture strings, never accounts or actual credentials.
const requestValues={current_password:'FixtureOld!123',new_password:'FixtureNew!456',confirm_password:'FixtureNew!456'}
function harness(opts={}){
 const config={actor:owner,role:'CEO',active:true,owner:true,proof:true,proofMatches:true,cleanup:true,finalAuthorized:true,revoked:true,...opts}
 const calls=[];let handler,authCount=0
 const userClient={auth:{getUser:async()=>({data:{user:{id:config.actor,email:'fixture@example.invalid'}},error:null})},
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{id:config.actor,role:config.role,is_active:config.active},error:null})})})}),
  rpc:async(name,{p_target}={})=>{
   if(name==='current_user_is_super_admin')return {data:config.owner,error:null}
   if(name==='crm_authorize_password_change'){
    calls.push('authorize');authCount++
    const allowed=(p_target===null||(config.owner&&p_target===staff&&config.actor!==staff))&&(authCount<2||config.finalAuthorized)
    return allowed?{data:'2026-12-25T12:00:00Z',error:null}:{data:null,error:{code:'42501'}}
   }
   throw Error('Unexpected user RPC')
  }}
 const admin={auth:{admin:{updateUserById:async(id,attrs)=>{calls.push(['update',id,Object.keys(attrs)]);return {data:{user:{id}},error:null}}}},
  rpc:async(name,args)=>{assert.equal(name,'crm_complete_password_change');assert.deepEqual(Object.keys(args).sort(),['p_actor','p_staff_reset','p_started_at','p_target']);calls.push('audit');return {data:config.revoked,error:null}}}
 const verifier={auth:{signInWithPassword:async()=>{calls.push('reauth');return config.proof?{data:{user:{id:config.proofMatches?config.actor:otherOwner},session:{}},error:null}:{data:{user:null,session:null},error:{}}},signOut:async({scope})=>{assert.equal(scope,'local');calls.push('local-signout');return {error:config.cleanup?null:{}}}}}
 vm.runInNewContext(program,{Deno:{env:{get:key=>key==='SUPABASE_SERVICE_ROLE_KEY'?'service-fixture':'other-fixture'},serve:fn=>{handler=fn}},createClient:(_url,key,options)=>key==='service-fixture'?admin:options.global?userClient:verifier,Request,Response,TextEncoder,crypto:globalThis.crypto,console:{warn(){} }})
 const invoke=async(body)=>{const response=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer fixture-token','Content-Type':'application/json'},body:JSON.stringify({...requestValues,...body})}));return {status:response.status,data:await response.json()}}
 return {calls,invoke}
}
test('self password change derives actor, reauthenticates, signs out proof session, rechecks, updates and audits',async()=>{
 const h=harness({actor:staff,role:'ADMIN',owner:false});const r=await h.invoke({action:'change_own_password'})
 assert.equal(r.status,200);assert.equal(r.data.success,true)
 assert.deepEqual(h.calls,['authorize','reauth','local-signout','authorize',['update',staff,['password']],'audit'])
 assert.ok(!JSON.stringify(r.data).includes(requestValues.new_password))
})
test('own password action rejects a caller-supplied target',async()=>{const h=harness();assert.equal((await h.invoke({action:'change_own_password',user_id:staff})).status,400);assert.equal(h.calls.length,0)})
test('wrong current password cannot mutate; wrong proof identity signs out then denies',async()=>{
 for(const state of [{proof:false},{proofMatches:false},{cleanup:false},{finalAuthorized:false}]){
  const h=harness(state);assert.equal((await h.invoke({action:'reset_staff_password',user_id:staff})).status,403);assert.ok(!h.calls.some(x=>Array.isArray(x)&&x[0]==='update'))
 }
})
test('staff cannot reset other accounts; CEO cannot reset a protected owner',async()=>{
 const h=harness({actor:staff,role:'ADMIN',owner:false});assert.equal((await h.invoke({action:'reset_staff_password',user_id:owner})).status,403);assert.equal(h.calls.length,0)
 const ceo=harness();assert.equal((await ceo.invoke({action:'reset_staff_password',user_id:otherOwner})).status,403);assert.deepEqual(ceo.calls,['authorize'])
})
test('valid CEO reset targets ordinary employee and completion warning is truthful',async()=>{
 const h=harness({revoked:false});const r=await h.invoke({action:'reset_staff_password',user_id:staff});assert.equal(r.status,200);assert.equal(r.data.success,true);assert.equal(r.data.sessions_revoked,false);assert.ok(r.data.warning)
 assert.deepEqual(h.calls,['authorize','reauth','local-signout','authorize',['update',staff,['password']],'audit'])
})
test('reused requester password and mismatching confirmation are rejected before reauth',async()=>{
 const h=harness();assert.equal((await h.invoke({action:'reset_staff_password',user_id:staff,new_password:requestValues.current_password,confirm_password:requestValues.current_password})).status,400)
 assert.equal((await h.invoke({action:'change_own_password',confirm_password:'DifferentFixture!123'})).status,400);assert.equal(h.calls.length,0)
})
