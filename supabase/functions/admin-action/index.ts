import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { action, payload } = await req.json();

    // 1. Authenticate the user
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: {
          headers: { Authorization: req.headers.get("Authorization")! },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2. Server-side admin check (NOT UI-only gating)
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, is_admin")
      .eq("id", user.id)
      .single();

    const isAdmin = profile?.role === "admin" || profile?.is_admin === true;
    if (!isAdmin) {
      return new Response(
        JSON.stringify({ error: "Forbidden: Admin access required" }),
        {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 3. Service role client for admin operations (bypasses RLS)
    const adminSupabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // 4. Route admin actions
    let result: any = null;

    switch (action) {
      // ── GET DASHBOARD STATS ──
      case "get_dashboard": {
        const { count: userCount } = await adminSupabase
          .from("profiles")
          .select("*", { count: "exact", head: true });

        const today = new Date().toISOString().split("T")[0];

        const { count: todayGenerations } = await adminSupabase
          .from("ai_generations")
          .select("*", { count: "exact", head: true })
          .gte("created_at", `${today}T00:00:00`)
          .lt("created_at", `${today}T23:59:59`);

        const { data: providerStats } = await adminSupabase
          .from("ai_generations")
          .select("provider, status")
          .gte("created_at", `${today}T00:00:00`);

        // Aggregate provider stats
        const providers: Record<
          string,
          { requests: number; failures: number; flashcards: number }
        > = {};
        (providerStats || []).forEach((row: any) => {
          if (!providers[row.provider]) {
            providers[row.provider] = {
              requests: 0,
              failures: 0,
              flashcards: 0,
            };
          }
          providers[row.provider].requests++;
          if (row.status === "failed") providers[row.provider].failures++;
        });

        // Calculate total credits distributed (sum of all credits given)
        const { data: creditTransactions } = await adminSupabase
          .from("credit_transactions")
          .select("amount")
          .eq("type", "grant");

        let totalCreditsGranted = 0;
        (creditTransactions || []).forEach((tx: any) => {
          if (tx.amount > 0) totalCreditsGranted += tx.amount;
        });

        result = {
          totalUsers: userCount || 0,
          todayGenerations: todayGenerations || 0,
          providerStats: providers,
          totalCreditsGranted: totalCreditsGranted,
          totalCreditsInSystem: await adminSupabase
            .from("profiles")
            .select("credits")
            .then((res) => (res.data || []).reduce((sum, p) => sum + (p.credits || 0), 0))
        };
        break;
      }

      // ── GET ALL USERS ──
      case "get_users": {
        const { data: users } = await adminSupabase
          .from("profiles")
          .select("id, email, display_name, username, role, is_admin, credits, total_credits_spent, created_at")
          .order("created_at", { ascending: false });

        // Get total credits granted per user
        const { data: creditTransactions } = await adminSupabase
          .from("credit_transactions")
          .select("user_id, amount, type")
          .eq("type", "grant");

        const creditsGrantedMap: Record<string, number> = {};
        (creditTransactions || []).forEach((tx: any) => {
          if (tx.amount > 0) {
            creditsGrantedMap[tx.user_id] = (creditsGrantedMap[tx.user_id] || 0) + tx.amount;
          }
        });

        const enrichedUsers = (users || []).map((u: any) => ({
          ...u,
          credits: u.credits || 0,
          total_credits_spent: u.total_credits_spent || 0,
          total_credits_granted: creditsGrantedMap[u.id] || 0,
        }));

        result = { users: enrichedUsers };
        break;
      }

      // ── SET USER CREDITS ──
      case "set_credits": {
        const { userId, credits } = payload;
        if (!userId || credits === undefined) {
          throw new Error("Missing userId or credits");
        }

        // Use grant_credits function (additive, not reset)
        const { error: grantError } = await adminSupabase.rpc("grant_credits", {
          target_user_id: userId,
          amount: credits,
          description: `Admin credit grant: ${credits} credits`,
          admin_user_id: user.id,
        });

        if (grantError) throw grantError;

        result = { success: true };
        break;
      }

      // ── SET USER ROLE ──
      case "set_role": {
        const { userId: targetUserId, role } = payload;
        if (!targetUserId || !role) {
          throw new Error("Missing userId or role");
        }
        if (!["admin", "user"].includes(role)) {
          throw new Error("Invalid role. Must be 'admin' or 'user'");
        }

        await adminSupabase
          .from("profiles")
          .update({ role, is_admin: role === "admin" })
          .eq("id", targetUserId);

        result = { success: true };
        break;
      }

      // ── GET AI USAGE ──
      case "get_ai_usage": {
        const { days = 7 } = payload || {};
        const since = new Date();
        since.setDate(since.getDate() - days);

        const { data: usage } = await adminSupabase
          .from("ai_generations")
          .select("*")
          .gte("created_at", since.toISOString())
          .order("created_at", { ascending: false });

        result = { usage: usage || [] };
        break;
      }

      // ── GET NOTIFICATION HISTORY ──
      case "get_notification_history": {
        const { data: history } = await adminSupabase
          .from("notification_history")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50);

        result = { history: history || [] };
        break;
      }

      default:
        throw new Error(`Unknown admin action: ${action}`);
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    return new Response(
      JSON.stringify({ error: error.message || String(error) }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
