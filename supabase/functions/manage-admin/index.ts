import { SALARY_PREFIX, businessToday, nextMonth, readPlan, salaryAmount, salaryFee, salaryNumber, versionAt } from "./staff-payroll.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.90.0";

const corsHeaders={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Cache-Control":"no-store",
};
const MODULES=["dashboard","sales_orders","customers","canva_customers","products","vpn_subscriptions","finance","expenses","analytics","activity_logs"] as const;
const ACTIONS=["view","create","update","delete"] as const;
type PermissionMap=Record<string,Record<string,boolean>>;
type AdminProfile={id:string;display_name:string;role:string;is_active:boolean;created_at:string};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BODY=20_000;
function sanitizePermissions(input:unknown):PermissionMap{
  const source=input&&typeof input==="object"?input as Record<string,unknown>:{};
  const result:PermissionMap={};
  for(const module of MODULES){
    const raw=source[module]&&typeof source[module]==="object"?source[module] as Record<string,unknown>:{};
    result[module]={};
    for(const action of ACTIONS)result[module][action]=raw[action]===true;
    if(module==="sales_orders"){result[module].update=false;result[module].delete=false;}
    if(["dashboard","analytics","activity_logs"].includes(module))for(const action of ["create","update","delete"])result[module][action]=false;
    if(module==="activity_logs")result[module].view=false;
    if(result[module].create||result[module].update||result[module].delete)result[module].view=true;
  }
  return result;
}
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8"}});}
function validName(v:string){return v.trim().length>=1&&v.trim().length<=100;}
function validEmail(v:string){return v.length<=254&&EMAIL.test(v);}
function inputSalary(amount:unknown,fee:unknown){
  try{return {amount:salaryAmount(amount),fee:salaryFee(fee??25)};}
  catch{return null;}
}
function errorStatus(code?:string){return code==="42501"?403:["22023","23514","23505"].includes(code??"")?409:500;}
function safeLog(ref:string,stage:string){console.warn("manage-admin failed",ref,stage);}
async function batched<T>(items:T[],size:number,fn:(part:T[])=>Promise<void>){
  for(let i=0;i<items.length;i+=size)await fn(items.slice(i,i+size));
}

Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  const ref=crypto.randomUUID();
  const fail=(stage:string,code?:string)=>{safeLog(ref,stage);return json({error:"Employee operation could not be completed. Refresh and verify before retrying.",reference:ref},errorStatus(code));};
  const token=req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if(!token)return json({error:"Authentication required"},401);
  try{
    const supabaseUrl=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anonKey=Deno.env.get("SUPABASE_ANON_KEY");
    if(!supabaseUrl||!serviceKey||!anonKey)return fail("configuration");
    const userClient=createClient(supabaseUrl,anonKey,{global:{headers:{Authorization:"Bearer "+token}},auth:{autoRefreshToken:false,persistSession:false}});
    const admin=createClient(supabaseUrl,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
    // Auth verification + actual caller-scoped RLS means revoked sessions cannot
    // use even the staff permission endpoint. Service-role reads begin only afterward.
    const {data:authData,error:authError}=await userClient.auth.getUser(token);
    const actor=authData.user;
    if(authError||!actor)return json({error:"Invalid or expired session"},401);
    const {data:profile,error:profileError}=await userClient.from("profiles").select("id,role,is_active").eq("id",actor.id).maybeSingle();
    if(profileError||!profile?.is_active)return json({error:"Workspace access is disabled or session expired"},403);
    const ownerCheck=profile.role==="CEO"?await userClient.rpc("current_user_is_super_admin"):null;
    if(ownerCheck?.error)return json({error:"Supervisor authorization could not be verified"},403);
    const isCEO=profile.role==="CEO"&&ownerCheck?.data===true;
    if(!isCEO&&profile.role!=="ADMIN")return json({error:"Not authorized"},403);
    const declaredLength=Number(req.headers.get("content-length")??0);
    if(declaredLength>MAX_BODY)return json({error:"Request too large"},413);
    const bodyText=await req.text();
    if(new TextEncoder().encode(bodyText).length>MAX_BODY)return json({error:"Request too large"},413);
    let body:Record<string,unknown>;
    try{const parsed=JSON.parse(bodyText);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw Error();body=parsed;}
    catch{return json({error:"Invalid request"},400);}
    const action=typeof body.action==="string"?body.action:"";

    if(action==="my_permissions"){
      if(isCEO)return json({isCEO:true,permissions:{}});
      const {data,error}=await admin.from("admin_permissions").select("permissions").eq("user_id",actor.id).maybeSingle();
      if(error)return fail("permissions");
      return json({isCEO:false,permissions:sanitizePermissions(data?.permissions)});
    }
    if(action==="change_own_password"||action==="reset_staff_password"){
      const staffReset=action==="reset_staff_password";
      if(staffReset&&!isCEO)return json({error:"Only a Super Admin can reset employee passwords"},403);
      // Own changes never accept a caller supplied target. Ordinary staff
      // reset is separately authorized in DB, excluding either protected owner.
      if(!staffReset&&Object.prototype.hasOwnProperty.call(body,"user_id"))return json({error:"Invalid account request"},400);
      const supplied=body.user_id,target=staffReset?(typeof supplied==="string"&&UUID.test(supplied)?supplied:null):actor.id;
      const current=body.current_password,password=body.new_password,confirm=body.confirm_password;
      if(!target||typeof current!=="string"||current.length<1||current.length>512||
        typeof password!=="string"||typeof confirm!=="string"||password!==confirm||
        password===current||password.length<12||new TextEncoder().encode(password).length>72||
        !/[a-z]/.test(password)||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[^A-Za-z0-9]/.test(password))
        return json({error:"Enter your current password and a different matching new password: 12+ characters, at most 72 UTF-8 bytes, upper/lowercase, number and symbol."},400);
      if(!actor.email)return json({error:"Password verification requires the account's actual login email."},403);
      const authorization=await userClient.rpc("crm_authorize_password_change",{p_target:staffReset?target:null});
      if(authorization.error||!authorization.data)return json({error:"Password change is not authorized for this account."},403);
      // An isolated Auth client verifies the existing password against the
      // authenticated actor's actual email. No token from the reauth client
      // is returned or used to replace the original caller's MFA/session.
      const verifier=createClient(supabaseUrl,anonKey,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
      const proof=await verifier.auth.signInWithPassword({email:actor.email,password:current});
      if(proof.error||!proof.data.user||!proof.data.session)return json({error:"Current password could not be verified. Try again or sign in anew."},403);
      const proofMatches=proof.data.user.id===actor.id;
      const cleanup=await verifier.auth.signOut({scope:"local"});
      if(cleanup.error||!proofMatches)return json({error:"Password verification could not be completed. Sign in anew."},403);
      // Reauthorize after the fresh proof; the original JWT must still be
      // active, including AAL2 for enrolled protected owners.
      const finalAuthorization=await userClient.rpc("crm_authorize_password_change",{p_target:staffReset?target:null});
      if(finalAuthorization.error||typeof finalAuthorization.data!=="string")return json({error:"Password change authorization expired. Sign in anew."},403);
      // Supabase Auth performs the password hashing and revokes the user's
      // sessions during admin password update (no direct auth table writes).
      const changed=await admin.auth.admin.updateUserById(target,{password});
      if(changed.error||changed.data.user?.id!==target)return json({error:"Password change could not be confirmed. Check with the account owner before retrying.",reference:ref},409);
      // A failure after Auth commits must not be reported as a failed password
      // change (which could lead to a second reset). Return a safe warning.
      try{
        const verified=await admin.rpc("crm_complete_password_change",{p_actor:actor.id,p_target:target,p_staff_reset:staffReset,p_started_at:finalAuthorization.data});
        if(verified.error||verified.data!==true){safeLog(ref,"password-completion-verification");return json({success:true,sessions_revoked:false,warning:"Password updated, but prior-session revocation or audit could not be independently confirmed. Contact the account owner before retrying.",reference:ref});}
        return json({success:true,sessions_revoked:true});
      }catch{safeLog(ref,"password-completion-indeterminate");return json({success:true,sessions_revoked:false,warning:"Password updated, but prior-session revocation or audit could not be independently confirmed. Contact the account owner before retrying.",reference:ref});}
    }

    if(!isCEO)return json({error:"Only a Super Admin can manage employee accounts"},403);

    const currentMonth=businessToday().slice(0,7);
    function userId(){const id=String(body.user_id??"");return UUID.test(id)?id:null;}

    if(action==="sync_payroll"){
      const {data,error}=await userClient.rpc("crm_sync_payroll");
      if(error)return fail("payroll",error.code);
      if(Number(data?.blocked_plans??0)>0)return json({success:false,created:Number(data?.created??0),error:"One or more salary plans require Super Admin reconciliation. No conflicting payroll records were overwritten."},409);
      return json({success:true,created:Number(data?.created??0)});
    }
    if(action==="set_salary"){
      const id=userId(),salary=inputSalary(body.amount,body.fee);
      if(!id||!salary)return json({error:"Enter a valid employee, positive salary (up to two decimal places) or no salary, and a fee of 0 or 25 LKR."},400);
      const {data,error}=await userClient.rpc("crm_set_salary_plan",{p_employee_id:id,p_amount:salary.amount,p_fee:salary.fee});
      if(error)return fail("salary-plan",error.code);
      return json({success:true,effective_month:data});
    }
    if(action==="set_active"){
      const id=userId();
      if(!id||typeof body.is_active!=="boolean")return json({error:"Invalid employee or active status"},400);
      const {error}=await userClient.rpc("crm_set_employee_active",{p_employee_id:id,p_is_active:body.is_active});
      if(error)return fail("employee-status",error.code);
      return json({success:true});
    }
    if(action==="update_permissions"){
      const id=userId();if(!id)return json({error:"Invalid employee"},400);
      const {error}=await userClient.rpc("crm_set_employee_permissions",{p_employee_id:id,p_permissions:sanitizePermissions(body.permissions)});
      if(error)return fail("employee-permissions",error.code);
      return json({success:true});
    }
    if(action==="list_super_admins"){
      const {data,error}=await userClient.rpc("crm_super_admin_roster");
      if(error)return fail("owner-roster",error.code);
      const owners=[];
      for(const p of data??[]){
        const {data:auth,error:lookup}=await admin.auth.admin.getUserById(p.user_id);
        if(lookup)return fail("owner-identity");
        owners.push({id:p.user_id,name:p.display_name,email:auth.user?.email??"",role:p.role});
      }
      return json({owners});
    }

    if(action==="create_admin"){
      const email=String(body.email??"").trim().toLowerCase(),displayName=String(body.display_name??"").trim(),password=String(body.password??"");
      const salary=inputSalary(body.monthly_salary,body.salary_fee);
      if(!validEmail(email)||!validName(displayName)||!salary)return json({error:"Enter a valid email, employee name and salary option."},400);
      if(password.length<12||password.length>128||!/[a-z]/.test(password)||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[^A-Za-z0-9]/.test(password))
        return json({error:"Password must be 12–128 characters and include uppercase, lowercase, number and symbol"},400);
      const {data:created,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:displayName}});
      if(createError||!created.user)return json({error:"Employee Auth account could not be created. Check whether the email is already registered.",reference:ref},409);
      const id=created.user.id;
      // Profile, permissions, optional plan and audit commit atomically in the caller-scoped RPC.
      // If a transport error is ambiguous, verify profile existence before compensating Auth.
      let setupError:{code?:string}|null=null;
      try{const result=await userClient.rpc("crm_setup_employee",{p_employee_id:id,p_display_name:displayName,p_permissions:sanitizePermissions(body.permissions),p_amount:salary.amount,p_fee:salary.fee});setupError=result.error;}
      catch{setupError={};}
      if(setupError){
        const {data:profileAfter,error:lookup}=await admin.from("profiles").select("id,role").eq("id",id).maybeSingle();
        if(lookup)return fail("employee-setup-indeterminate");
        if(profileAfter?.role==="ADMIN")return json({success:true,message:"Administrator account created",user_id:id});
        if(profileAfter)return fail("employee-setup-unexpected-profile");
        const deletion=await admin.auth.admin.deleteUser(id);
        if(deletion.error)return fail("employee-auth-compensation");
        return fail("employee-setup",setupError.code);
      }
      return json({success:true,message:"Administrator account created",user_id:id});
    }

    if(action==="update_employee"){
      const id=userId(),displayName=String(body.display_name??"").trim(),email=String(body.email??"").trim().toLowerCase();
      if(!id||!validName(displayName)||!validEmail(email))return json({error:"Enter a valid employee name and email."},400);
      const {data:target,error:targetError}=await admin.from("profiles").select("id,role,display_name").eq("id",id).maybeSingle();
      if(targetError||target?.role!=="ADMIN")return json({error:"Employee account not found."},404);
      const {data:authUser,error:authLookup}=await admin.auth.admin.getUserById(id);
      if(authLookup||!authUser.user?.email)return fail("employee-identity");
      const oldEmail=authUser.user.email;
      const emailChanged=email!==oldEmail.toLowerCase();
      if(emailChanged){
        const changed=await admin.auth.admin.updateUserById(id,{email,email_confirm:true});
        if(changed.error)return json({error:"Employee email could not be changed. Check whether it is already registered.",reference:ref},409);
      }
      let updateError:{code?:string}|null=null;
      try{const result=await userClient.rpc("crm_set_employee_name",{p_employee_id:id,p_display_name:displayName,p_email_changed:emailChanged});updateError=result.error;}
      catch{updateError={};}
      if(updateError){
        // A DB failure and an ambiguous transport failure differ. Only revert
        // the external Auth update when failure is confirmed and the target
        // still has the original name/email; do not overwrite concurrent edits.
        const after=await admin.from("profiles").select("role,display_name").eq("id",id).maybeSingle();
        if(after.error)return fail("employee-update-indeterminate");
        if(after.data?.role==="ADMIN"&&target.display_name!==displayName&&after.data.display_name===displayName)return json({success:true});
        if(emailChanged&&after.data?.role==="ADMIN"&&after.data.display_name===target.display_name&&
          (target.display_name!==displayName||["42501","22023","23514"].includes(updateError.code??""))){
          const current=await admin.auth.admin.getUserById(id);
          if(current.error||current.data.user?.email?.toLowerCase()!==email)return fail("employee-update-indeterminate");
          const reverted=await admin.auth.admin.updateUserById(id,{email:oldEmail,email_confirm:true});
          if(reverted.error)return fail("employee-email-compensation");
        }
        return fail("employee-update",updateError.code);
      }
      return json({success:true});
    }

    if(action==="list"){
      const profiles:AdminProfile[]=[];
      for(let start=0;;start+=200){
        const {data,error}=await admin.from("profiles").select("id,display_name,role,is_active,created_at").eq("role","ADMIN").order("created_at",{ascending:false}).order("id").range(start,start+199);
        if(error)return fail("employee-list",error.code);
        profiles.push(...(data??[]));if(!data||data.length<200)break;
      }
      const ids=profiles.map(p=>p.id);
      const emails=new Map<string,string>(),permissions=new Map<string,unknown>(),plans=new Map<string,ReturnType<typeof readPlan>>();
      const expenses=new Map<string,{expense_number:string;payment_status:string;amount:number;transfer_fee:number}>();
      // Avoid broad auth.admin.listUsers() and its fixed 1,000-user page.
      let listError=false;
      await batched(ids,10,async part=>{
        const identities=await Promise.all(part.map(id=>admin.auth.admin.getUserById(id)));
        identities.forEach((x,i)=>{if(x.error){listError=true;return;}emails.set(part[i],x.data.user?.email??"");});
      });
      if(listError)return fail("employee-identities");
      await batched(ids,100,async part=>{
        const [perm,salaryRows,salaryExpenses]=await Promise.all([
          admin.from("admin_permissions").select("user_id,permissions").in("user_id",part),
          admin.from("business_settings").select("setting_key,setting_value").in("setting_key",part.map(id=>SALARY_PREFIX+id)),
          admin.from("expenses").select("expense_number,payment_status,amount,transfer_fee").in("expense_number",part.map(id=>salaryNumber(id,currentMonth))),
        ]);
        if(perm.error||salaryRows.error||salaryExpenses.error){listError=true;return;}
        for(const row of perm.data??[])permissions.set(row.user_id,row.permissions);
        for(const row of salaryRows.data??[])plans.set(row.setting_key.slice(SALARY_PREFIX.length),readPlan(row.setting_value));
        for(const row of salaryExpenses.data??[])expenses.set(row.expense_number,row);
      });
      if(listError)return fail("employee-metadata");
      return json({admins:profiles.map(p=>({
        ...p,email:emails.get(p.id)??"",permissions:sanitizePermissions(permissions.get(p.id)),
        salary_current:versionAt(plans.get(p.id)??[],currentMonth),
        salary_next:versionAt(plans.get(p.id)??[],nextMonth(currentMonth)),
        salary_expense:expenses.get(salaryNumber(p.id,currentMonth))??null,
      }))});
    }
    return json({error:"Unknown action"},400);
  }catch{return fail("unexpected");}
});
