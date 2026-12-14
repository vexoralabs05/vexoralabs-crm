import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.90.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const CEO_EMAILS = new Set(["shenolperera5@gmail.com", "thenulvidusitha10@gmail.com"]);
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

    const isCEO = actorProfile.role === "CEO" && CEO_EMAILS.has(actor.email.toLowerCase());
    if (!isCEO && actorProfile.role !== "ADMIN") return json({ error: "Not authorized" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");

    if (action === "my_permissions") {
      if (isCEO) return json({ isCEO: true, permissions: {} });
      const { data } = await admin.from("admin_permissions").select("permissions").eq("user_id", actor.id).maybeSingle();
      return json({ isCEO: false, permissions: sanitizePermissions(data?.permissions) });
    }

    if (!isCEO) return json({ error: "Only a CEO can manage administrator accounts" }, 403);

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
      return json({
        admins: (profiles ?? []).map(profile => ({
          ...profile,
          email: emails.get(profile.id) ?? "",
          permissions: sanitizePermissions(permissions.get(profile.id)),
        })),
      });
    }

    if (action === "create_admin") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const displayName = String(body.display_name ?? "").trim();
      const password = String(body.password ?? "");
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
      if (!displayName || displayName.length > 100) return json({ error: "Enter a name (maximum 100 characters)" }, 400);
      if (CEO_EMAILS.has(email)) return json({ error: "This email is reserved for a protected CEO account" }, 409);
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
