import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ── CORS ────────────────────────────────────────────────────────────────────
// Only the origins below are ever reflected back to the caller. The Expo mobile
// app sends no Origin header (it is not a browser), so it is unaffected.
// Add the production landing page origin with:
//   supabase secrets set ALLOWED_ORIGINS=https://your-domain.example
const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:8081",
  "http://localhost:19006",
];

const CONFIGURED_ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const CORS_ALLOWED_ORIGINS =
  CONFIGURED_ALLOWED_ORIGINS.length > 0
    ? CONFIGURED_ALLOWED_ORIGINS
    : DEFAULT_ALLOWED_ORIGINS;

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  // Reflect the origin only when it is explicitly allowed
  const allowedOrigin = CORS_ALLOWED_ORIGINS.includes(origin)
    ? origin
    : CORS_ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

// ── Error handling ──────────────────────────────────────────────────────────
// Only messages listed here reach the client verbatim. Everything else is
// logged server-side and mapped to a generic response so internal detail
// (table/column names, provider errors, key prefixes) never leaks.
const USER_SAFE_PREFIXES = [
  "Missing userId",
  "Invalid role",
  "Invalid admin action",
];

function isSafeForClient(msg: string): boolean {
  return USER_SAFE_PREFIXES.some((p) => msg.startsWith(p));
}

function jsonResponse(
  corsHeaders: Record<string, string>,
  body: unknown,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(
  corsHeaders: Record<string, string>,
  error: unknown,
  context?: string
): Response {
  const msg = error instanceof Error ? error.message : String(error);

  // Full detail goes to Supabase function logs only — never to the client
  console.error(`[${context ?? "error"}]`, msg);

  if (msg === "Unauthorized") {
    return jsonResponse(corsHeaders, { error: "Authentication required." }, 401);
  }
  if (msg.startsWith("Forbidden")) {
    return jsonResponse(
      corsHeaders,
      { error: "You do not have permission to perform this action." },
      403
    );
  }
  if (msg.includes("AI Fallback Exhausted") || msg.includes("OCR extraction failed")) {
    return jsonResponse(
      corsHeaders,
      { error: "AI service is temporarily unavailable. Please try again." },
      503
    );
  }
  if (isSafeForClient(msg)) {
    return jsonResponse(corsHeaders, { error: msg }, 400);
  }

  // Default — internal error, never leak details
  return jsonResponse(
    corsHeaders,
    { error: "An unexpected error occurred. Please try again." },
    500
  );
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { action, payload } = await req.json();

    // 1. Authenticate the user
    const authHeader = req.headers.get("Authorization");
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: {
          headers: { Authorization: authHeader ?? "" },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return jsonResponse(corsHeaders, { error: "Unauthorized" }, 401);
    }

    // 2. Server-side admin check (NOT UI-only gating)
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, is_admin")
      .eq("id", user.id)
      .single();

    const isAdmin = profile?.role === "admin" || profile?.is_admin === true;
    if (!isAdmin) {
      return jsonResponse(
        corsHeaders,
        { error: "Forbidden: Admin access required" },
        403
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
        throw new Error(`Invalid admin action.`);
    }

    return jsonResponse(corsHeaders, result);
  } catch (error: any) {
    return errorResponse(corsHeaders, error, 'admin-action');
  }
});
