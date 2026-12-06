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
  "Missing title",
  "Missing body",
  "Invalid audience",
  "Invalid notification",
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

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { title, body, audience = "all" } = await req.json();

    // 1. Authenticate
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Unauthorized");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: {
          headers: { Authorization: authHeader },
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

    // 2. Server-side admin check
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

    // 3. Input validation (runs after auth + admin check)
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const VALID_AUDIENCES = ["all", "active"];

    if (!title || typeof title !== "string" || title.trim().length === 0 || title.length > 200) {
      throw new Error("Invalid notification title. Must be 1–200 characters.");
    }
    if (!body || typeof body !== "string" || body.trim().length === 0 || body.length > 500) {
      throw new Error("Invalid notification body. Must be 1–500 characters.");
    }
    if (typeof audience !== "string" || (!VALID_AUDIENCES.includes(audience) && !UUID_REGEX.test(audience))) {
      throw new Error('Invalid audience. Must be "all", "active", or a valid user UUID.');
    }

    // 4. Service role client for fetching all push tokens
    const adminSupabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // 5. Fetch push tokens based on audience
    let tokensQuery = adminSupabase.from("push_tokens").select("token, user_id");

    if (audience !== "all" && audience !== "active") {
      // Specific user ID (validated as a UUID above)
      tokensQuery = tokensQuery.eq("user_id", audience);
    }

    const { data: tokenRows, error: tokenError } = await tokensQuery;
    if (tokenError) {
      console.error("[send-notification] token lookup failed:", tokenError.message);
      throw new Error("Failed to load push tokens.");
    }

    const tokens = (tokenRows || []).map((r: any) => r.token).filter(Boolean);

    if (tokens.length === 0) {
      return jsonResponse(corsHeaders, { success: true, message: "No push tokens found", sent: 0 });
    }

    // 6. Send via Expo Push Service in batches of 100
    const messages = tokens.map((token: string) => ({
      to: token,
      sound: "default",
      title,
      body,
      data: { type: "admin_notification" },
    }));

    let totalSent = 0;
    const batchSize = 100;

    for (let i = 0; i < messages.length; i += batchSize) {
      const batch = messages.slice(i, i + batchSize);

      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "gzip, deflate",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(batch),
      });

      if (response.ok) {
        totalSent += batch.length;
      }
    }

    // 7. Log notification in history
    await adminSupabase.from("notification_history").insert({
      sent_by: user.id,
      title,
      body,
      audience,
      recipient_count: totalSent,
    });

    return jsonResponse(corsHeaders, { success: true, sent: totalSent });
  } catch (error: any) {
    return errorResponse(corsHeaders, error, 'send-notification');
  }
});
