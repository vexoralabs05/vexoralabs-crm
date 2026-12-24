import { SALARY_PREFIX, businessToday, duePayroll, nextMonth, readPlan, salaryAmount, salaryFee, salaryNumber, updatePlan, versionAt } from "./staff-payroll.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.90.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODULES = [
  "dashboard", "sales_orders", "customers", "canva_customers", "products",
  "vpn_subscriptions", "finance", "expenses", "analytics", "activity_logs",
] as const;
const ACTIONS = ["view", "create", "update", "delete"] as const;

type PermissionMap = Record<string, Record<string, boolean>>;

function sanitizePermissions(input: unknown): PermissionMap {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const result: PermissionMap = {};
  for (const moduleName of MODULES) {
    const raw = source[moduleName] && typeof source[moduleName] === "object"
      ? source[moduleName] as Record<string, unknown> : {};
    result[moduleName] = {};
    for (const action of ACTIONS) result[moduleName][action] = raw[action] === true;
    if (result[moduleName].create || result[moduleName].update || result[moduleName].delete) result[moduleName].view = true;
  }
  // Sale editing, cancellation and deletion remain CEO-only audited workflows.
  result.sales_orders.update = false;
  result.sales_orders.delete = false;
  result.activity_logs.view = false;
  for (const moduleName of ["dashboard", "analytics", "activity_logs"]) {
    result[moduleName].create = false;
    result[moduleName].update = false;
    result[moduleName].delete = false;
  }
  return result;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const actor = authData.user;
    if (authError || !actor?.email) return json({ error: "Invalid or expired session" }, 401);

    const { data: actorProfile, error: profileError } = await admin
      .from("profiles").select("id,role,is_active").eq("id", actor.id).maybeSingle();
    if (profileError || !actorProfile?.is_active) return json({ error: "Workspace access is disabled" }, 403);

    const userClient=createClient(supabaseUrl,Deno.env.get("SUPABASE_ANON_KEY")!,{
      global:{headers:{Authorization:"Bearer "+token}},auth:{autoRefreshToken:false,persistSession:false}
    });
    const ownerCheck=actorProfile.role==="CEO"?await userClient.rpc("current_user_is_super_admin"):null;
    if(ownerCheck?.error)return json({error:"Supervisor authorization could not be verified"},403);
    const isCEO=actorProfile.role==="CEO"&&ownerCheck?.data===true;
    if (!isCEO && actorProfile.role !== "ADMIN") return json({ error: "Not authorized" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");

    if (action === "my_permissions") {
      if (isCEO) return json({ isCEO: true, permissions: {} });
      const { data } = await admin.from("admin_permissions").select("permissions").eq("user_id", actor.id).maybeSingle();
      return json({ isCEO: false, permissions: sanitizePermissions(data?.permissions) });
    }

    if (!isCEO) return json({ error: "Only a CEO can manage administrator accounts" }, 403);

    // All employee and salary actions below are reached only by a verified, active CEO.
    const currentMonth=businessToday().slice(0,7);

    async function getSalary(userId:string){
      const {data,error}=await admin.from("business_settings").select("setting_value,updated_at").eq("setting_key",SALARY_PREFIX+userId).maybeSingle();
      if(error)throw error;return {plan:readPlan(data?.setting_value),updated:data?.updated_at??null};
    }
    async function saveSalary(userId:string,amount:number|null,fee:0|25,forcePause=false){
      const {data:target,error}=await admin.from("profiles").select("role,is_active").eq("id",userId).maybeSingle();
      if(error||target?.role!=="ADMIN")throw new Error("Employee account not found.");
      if(!target.is_active&&amount!==null&&!forcePause)throw new Error("Activate the employee before assigning salary.");
      const {data:existing,error:lookup}=await admin.from("expenses").select("id,payment_status").eq("expense_number",salaryNumber(userId,currentMonth)).maybeSingle();
      if(lookup)throw lookup;
      const effective=existing?nextMonth(currentMonth):currentMonth;
      const {plan,updated}=await getSalary(userId);
      const value={versions:updatePlan(plan,effective,amount,fee)};
      const row={setting_key:SALARY_PREFIX+userId,setting_value:value,updated_by:actor.id,updated_at:new Date().toISOString()};
      if(updated){
        const {data,error}=await admin.from("business_settings").update(row).eq("setting_key",row.setting_key).eq("updated_at",updated).select("setting_key").maybeSingle();
        if(error||!data)throw new Error("Salary changed in another session. Refresh and try again.");
      }else{
        const {error}=await admin.from("business_settings").insert(row);if(error)throw error;
      }
      await admin.from("activity_logs").insert({actor_id:actor.id,action:amount===null?"SALARY_PAUSED":"SALARY_ASSIGNED",module:"ADMIN MANAGEMENT",record_id:userId,details:{effective_month:effective}});
      return effective;
    }
    async function syncPayroll(){
      const {data:profiles,error}=await admin.from("profiles").select("id").eq("role","ADMIN").eq("is_active",true);
      if(error)throw error;
      const active=new Set((profiles??[]).map(x=>x.id));if(!active.size)return {created:0};
      let created=0;
      const candidates:ReturnType<typeof duePayroll>=[];
      for(let start=0;;start+=500){
        const {data:rows,error}=await admin.from("business_settings").select("setting_key,setting_value").like("setting_key",SALARY_PREFIX+"%").order("setting_key").range(start,start+499);
        if(error)throw error;
        for(const row of rows??[]){const id=row.setting_key.slice(SALARY_PREFIX.length);if(active.has(id))candidates.push(...duePayroll(id,readPlan(row.setting_value),currentMonth));}
        if(!rows||rows.length<500)break;
      }
      for(let i=0;i<candidates.length;i+=100){
        const batch=candidates.slice(i,i+100);
        const {data:existing,error}=await admin.from("expenses").select("expense_number").in("expense_number",batch.map(x=>x.number));if(error)throw error;
        const seen=new Set((existing??[]).map(x=>x.expense_number));
        for(const salary of batch){if(seen.has(salary.number))continue;
          // Use the real CEO JWT, not service-role impersonation. Existing RPC atomically writes expense and journal.
          const {error:postError}=await userClient.rpc("create_expense_with_fee",{p_expense_number:salary.number,p_category:"OPERATIONS",p_division:"OTHER",p_description:"Staff salary · "+salary.month,p_amount:salary.amount,p_expense_date:salary.month+"-01",p_vendor:"",p_is_paid:false,p_transfer_fee:salary.fee});
          if(postError){if(postError.code==="23505"){const {data:duplicate}=await admin.from("expenses").select("id").eq("expense_number",salary.number).maybeSingle();if(duplicate)continue;}throw postError;}
          created++;
        }
      }
      return {created};
    }
    if(action==="list_super_admins"){
      const {data:owners,error}=await admin.from("profiles").select("id,display_name,role,is_active").eq("role","CEO").eq("is_active",true).order("display_name");
      if(error)throw error;
      const roster=await Promise.all((owners??[]).map(async p=>{const {data,error}=await admin.auth.admin.getUserById(p.id);if(error)throw error;return {id:p.id,name:p.display_name,email:data.user?.email??"",role:p.role};}));
      return json({owners:roster});
    }
    if(action==="sync_payroll"){return json({success:true,...await syncPayroll()});}
    if(action==="set_salary"){
      const userId=String(body.user_id??"");
      const amount=salaryAmount(body.amount),fee=salaryFee(body.fee??25);
      const effective_month=await saveSalary(userId,amount,fee);
      return json({success:true,effective_month});
    }
    if(action==="update_employee"){
      const userId=String(body.user_id??"");
      const displayName=String(body.display_name??"").trim(),email=String(body.email??"").trim().toLowerCase();
      if(!displayName||displayName.length>100||!/^\S+@\S+\.\S+$/.test(email))return json({error:"Enter a valid employee name and non-CEO email."},400);
      const {data:target,error}=await admin.from("profiles").select("id,role,display_name").eq("id",userId).maybeSingle();
      if(error||target?.role!=="ADMIN")return json({error:"Employee account not found."},404);
      const authUser=await admin.auth.admin.getUserById(userId);if(authUser.error||!authUser.data.user)throw authUser.error??new Error("Employee account not found.");
      const oldEmail=authUser.data.user.email??"";
      if(email!==oldEmail.toLowerCase()){
        const changed=await admin.auth.admin.updateUserById(userId,{email,email_confirm:true});
        if(changed.error)throw changed.error;
      }
      if(displayName!==target.display_name){
        const changed=await admin.from("profiles").update({display_name:displayName,updated_at:new Date().toISOString()}).eq("id",userId).eq("role","ADMIN");
        if(changed.error)throw new Error("Employee name could not be saved. Email may have changed; refresh before retrying.");
      }
      await admin.from("activity_logs").insert({actor_id:actor.id,action:"EMPLOYEE_DETAILS_UPDATED",module:"ADMIN MANAGEMENT",record_id:userId,details:{name_changed:displayName!==target.display_name,email_changed:email!==oldEmail.toLowerCase()}});
      return json({success:true});
    }

    if (action === "list") {
      const [{ data: profiles, error: profilesError }, { data: authUsers, error: usersError }] = await Promise.all([
        admin.from("profiles").select("id,display_name,role,is_active,created_at").eq("role", "ADMIN").order("created_at", { ascending: false }),
        admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      ]);
      if (profilesError || usersError) throw profilesError ?? usersError;
      const { data: permissionRows, error: permissionError } = await admin
        .from("admin_permissions").select("user_id,permissions,updated_at");
      if (permissionError) throw permissionError;
      const emails = new Map((authUsers.users ?? []).map(user => [user.id, user.email ?? ""]));
      const permissions = new Map((permissionRows ?? []).map(row => [row.user_id, row.permissions]));
      const salaryRows=await admin.from("business_settings").select("setting_key,setting_value").like("setting_key",SALARY_PREFIX+"%");
      if(salaryRows.error)throw salaryRows.error;
      const plans=new Map((salaryRows.data??[]).map(r=>[r.setting_key.slice(SALARY_PREFIX.length),readPlan(r.setting_value)]));
      const salaryExpenses=await admin.from("expenses").select("expense_number,payment_status,amount,transfer_fee").like("expense_number","PAYROLL-%-"+currentMonth);
      if(salaryExpenses.error)throw salaryExpenses.error;
      const expenses=new Map((salaryExpenses.data??[]).map(r=>[r.expense_number,r]));
      return json({
        admins: (profiles ?? []).map(profile => ({
          ...profile,
          email: emails.get(profile.id) ?? "",
          permissions: sanitizePermissions(permissions.get(profile.id)),
          salary_current:versionAt(plans.get(profile.id)??[],currentMonth),
          salary_next:versionAt(plans.get(profile.id)??[],nextMonth(currentMonth)),
          salary_expense:expenses.get(salaryNumber(profile.id,currentMonth))??null,
        })),
      });
    }

    if (action === "create_admin") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const displayName = String(body.display_name ?? "").trim();
      const password = String(body.password ?? "");
      const monthlySalary=salaryAmount(body.monthly_salary),monthlyFee=salaryFee(body.salary_fee??25);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
      if (!displayName || displayName.length > 100) return json({ error: "Enter a name (maximum 100 characters)" }, 400);
      if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
        return json({ error: "Password must be at least 12 characters and include uppercase, lowercase, number and symbol" }, 400);
      }

      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      });
      if (createError || !created.user) return json({ error: createError?.message ?? "Administrator account could not be created" }, 400);

      try {
        const { error: profileUpsertError } = await admin.from("profiles").upsert({
          id: created.user.id, display_name: displayName, role: "ADMIN", is_active: true,
        });
        if (profileUpsertError) throw profileUpsertError;

        const cleanPermissions = sanitizePermissions(body.permissions);
        const { error: permissionUpsertError } = await admin.from("admin_permissions").upsert({
          user_id: created.user.id, permissions: cleanPermissions, updated_by: actor.id, updated_at: new Date().toISOString(),
        });
        if (permissionUpsertError) throw permissionUpsertError;

        if(monthlySalary!==null)await saveSalary(created.user.id,monthlySalary,monthlyFee);
        await admin.from("activity_logs").insert({
          actor_id: actor.id, action: "ADMIN_CREATED", module: "ADMIN MANAGEMENT",
          record_id: created.user.id, details: { email, display_name: displayName, permissions: cleanPermissions },
        });
      } catch (setupError) {
        await admin.auth.admin.deleteUser(created.user.id);
        throw setupError;
      }

      return json({ success: true, message: "Admin account created", user_id: created.user.id });
    }

    if (action === "update_permissions") {
      const userId = String(body.user_id ?? "");
      const { data: target, error: targetError } = await admin.from("profiles")
        .select("id,role").eq("id", userId).maybeSingle();
      if (targetError || !target || target.role !== "ADMIN") return json({ error: "Admin account not found" }, 404);
      const cleanPermissions = sanitizePermissions(body.permissions);
      const { error } = await admin.from("admin_permissions").upsert({
        user_id: userId, permissions: cleanPermissions, updated_by: actor.id, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      await admin.from("activity_logs").insert({
        actor_id: actor.id, action: "ADMIN_PERMISSIONS_UPDATED", module: "ADMIN MANAGEMENT",
        record_id: userId, details: { permissions: cleanPermissions },
      });
      return json({ success: true, message: "Permissions updated" });
    }

    if (action === "set_active") {
      const userId = String(body.user_id ?? "");
      if (typeof body.is_active !== "boolean") return json({ error: "is_active must be true or false" }, 400);
      const { data: target, error: targetError } = await admin.from("profiles")
        .select("id,role").eq("id", userId).maybeSingle();
      if (targetError || !target || target.role !== "ADMIN") return json({ error: "Admin account not found" }, 404);
      if(body.is_active===false){const {plan}=await getSalary(userId);if(plan.length&&versionAt(plan,nextMonth(currentMonth))?.amount!=null)await saveSalary(userId,null,0,true);}
      const { error } = await admin.from("profiles").update({ is_active: body.is_active, updated_at: new Date().toISOString() }).eq("id", userId);
      if (error) throw error;
      await admin.from("activity_logs").insert({
        actor_id: actor.id, action: body.is_active ? "ADMIN_ACTIVATED" : "ADMIN_DEACTIVATED",
        module: "ADMIN MANAGEMENT", record_id: userId, details: {},
      });
      return json({ success: true, message: body.is_active ? "Admin activated" : "Admin deactivated" });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("manage-admin error", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});
