import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const SEED_USERS = [
  { email: "admin@prayag.com", password: "admin123", fullName: "Prayag Admin" },
  { email: "content@prayag.com", password: "content123", fullName: "Content Executive" },
  { email: "image@prayag.com", password: "image123", fullName: "Image Executive" },
];

const COMPANY_ACCESS = [
  { email: "admin@prayag.com", companyCode: "PRY", role: "admin", canSwitch: true },
  { email: "admin@prayag.com", companyCode: "PRC", role: "admin", canSwitch: true },
  { email: "content@prayag.com", companyCode: "PRY", role: "content_executive", canSwitch: false },
  { email: "image@prayag.com", companyCode: "PRY", role: "image_executive", canSwitch: false },
];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const adminHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      apikey: SERVICE_ROLE_KEY,
    };

    const results: string[] = [];

    // 1. Create auth users via Admin API
    for (const user of SEED_USERS) {
      // Check if user already exists
      const checkRes = await fetch(
        `${SUPABASE_URL}/auth/v1/admin/users?email=${encodeURIComponent(user.email)}`,
        { headers: adminHeaders }
      );
      const checkData = await checkRes.json();

      let userId: string;

      if (checkData && checkData.length > 0 && checkData[0].id) {
        userId = checkData[0].id;
        results.push(`User ${user.email} already exists (id: ${userId})`);
      } else {
        const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({
            email: user.email,
            password: user.password,
            email_confirm: true,
            user_metadata: { full_name: user.fullName },
          }),
        });
        const created = await createRes.json();

        if (!createRes.ok) {
          results.push(`ERROR creating ${user.email}: ${JSON.stringify(created)}`);
          continue;
        }
        userId = created.id;
        results.push(`Created auth user ${user.email} (id: ${userId})`);
      }

      // 2. Upsert app_users profile
      const upsertRes = await fetch(`${SUPABASE_URL}/rest/v1/app_users`, {
        method: "POST",
        headers: {
          ...adminHeaders,
          Prefer: "return=representation,upsert=columns",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          auth_id: userId,
          email: user.email,
          full_name: user.fullName,
        }),
      });
      const upsertData = await upsertRes.json();
      const appUserId = upsertData[0]?.id;
      results.push(`Upserted app_user for ${user.email} (app_user_id: ${appUserId})`);

      // 3. Assign company access
      const userAccess = COMPANY_ACCESS.filter((a) => a.email === user.email);
      for (const access of userAccess) {
        // Fetch company id by code
        const companyRes = await fetch(
          `${SUPABASE_URL}/rest/v1/companies?code=eq.${access.companyCode}&select=id`,
          { headers: adminHeaders }
        );
        const companyData = await companyRes.json();
        const companyId = companyData[0]?.id;
        if (!companyId) {
          results.push(`ERROR: company ${access.companyCode} not found`);
          continue;
        }

        // Check if access already exists
        const existingRes = await fetch(
          `${SUPABASE_URL}/rest/v1/user_company_access?user_id=eq.${appUserId}&company_id=eq.${companyId}&select=id`,
          { headers: adminHeaders }
        );
        const existingData = await existingRes.json();

        if (existingData && existingData.length > 0) {
          results.push(`Access already exists: ${user.email} -> ${access.companyCode} (${access.role})`);
          continue;
        }

        const accessRes = await fetch(`${SUPABASE_URL}/rest/v1/user_company_access`, {
          method: "POST",
          headers: {
            ...adminHeaders,
            Prefer: "return=representation",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            user_id: appUserId,
            company_id: companyId,
            role: access.role,
            can_switch_company: access.canSwitch,
          }),
        });
        if (accessRes.ok) {
          results.push(`Assigned ${user.email} -> ${access.companyCode} as ${access.role}`);
        } else {
          const errData = await accessRes.json();
          results.push(`ERROR assigning access: ${JSON.stringify(errData)}`);
        }
      }
    }

    return new Response(JSON.stringify({ success: true, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
