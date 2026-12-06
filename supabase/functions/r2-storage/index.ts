import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createR2PresignedUrl, existsInR2 } from "../_shared/r2.ts";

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
  const allowedOrigin = CORS_ALLOWED_ORIGINS.includes(origin)
    ? origin
    : CORS_ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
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

const MAX_UPLOAD_BYTES = 300 * 1024 * 1024; // 300 MB
const UPLOAD_RATE_LIMIT_MAX = 10;
const UPLOAD_RATE_LIMIT_WINDOW_SECONDS = 60;

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse(corsHeaders, { error: "Missing Authorization header" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return jsonResponse(corsHeaders, { error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const { action, storagePath, fileSize } = body ?? {};

    if (action !== "upload" && action !== "download") {
      return jsonResponse(corsHeaders, { error: "Invalid action." }, 400);
    }

    const isValidPathFormat =
      typeof storagePath === "string" &&
      storagePath.length > 0 &&
      storagePath.length <= 512 &&
      !storagePath.includes("..") &&
      !storagePath.includes("\\");

    if (!isValidPathFormat) {
      return jsonResponse(corsHeaders, { error: "Invalid storage path." }, 400);
    }

    const isOwnerPath = storagePath.startsWith(user.id + "/");
    let hasSharedAccess = false;

    if (action === "download" && !isOwnerPath) {
      const adminClient = createClient(supabaseUrl, supabaseServiceKey);
      const { data: shareGrant } = await adminClient
        .from("shared_r2_assets")
        .select("id")
        .eq("recipient_id", user.id)
        .eq("storage_path", storagePath)
        .maybeSingle();
      hasSharedAccess = Boolean(shareGrant);
    }

    if (!isOwnerPath && !hasSharedAccess) {
      return jsonResponse(corsHeaders, { error: "Invalid storage path." }, 400);
    }

    if (action === "upload") {
      if (typeof fileSize !== "number" || !Number.isFinite(fileSize) || fileSize <= 0) {
        return jsonResponse(
          corsHeaders,
          { error: "Invalid file size. Please provide fileSize in bytes." },
          400
        );
      }

      if (fileSize > MAX_UPLOAD_BYTES) {
        const sizeMb = (fileSize / (1024 * 1024)).toFixed(1);
        return jsonResponse(
          corsHeaders,
          { error: `File too large (${sizeMb} MB). Maximum upload size is 300 MB.` },
          413
        );
      }

      const adminClient = createClient(supabaseUrl, supabaseServiceKey);
      const { data: allowed, error: rateError } = await adminClient.rpc(
        "check_and_record_upload",
        {
          p_user_id: user.id,
          p_limit: UPLOAD_RATE_LIMIT_MAX,
          p_window_seconds: UPLOAD_RATE_LIMIT_WINDOW_SECONDS,
        }
      );

      if (rateError) {
        console.error("[r2-storage] rate-limit check failed:", rateError.message);
        return jsonResponse(corsHeaders, { error: "Unable to verify upload rate limit." }, 500);
      }

      if (!allowed) {
        return jsonResponse(
          corsHeaders,
          {
            error: `Upload rate limit exceeded: maximum ${UPLOAD_RATE_LIMIT_MAX} files per minute. Please wait a minute and try again.`,
          },
          429
        );
      }

      const signedUrl = await createR2PresignedUrl({
        method: "PUT",
        key: storagePath,
        expiresInSeconds: 300,
      });
      return jsonResponse(corsHeaders, { signedUrl, provider: "r2" });
    }

    // action === "download"
    if (await existsInR2(storagePath)) {
      const signedUrl = await createR2PresignedUrl({
        method: "GET",
        key: storagePath,
        expiresInSeconds: 15 * 60,
      });
      return jsonResponse(corsHeaders, { signedUrl, provider: "r2" });
    }

    // Fallback to legacy Supabase Storage for pre-migration files
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const { data, error } = await adminClient.storage
      .from("documents")
      .createSignedUrl(storagePath, 60 * 60 * 24);

    if (error || !data?.signedUrl) {
      return jsonResponse(corsHeaders, { error: "Could not locate document in storage." }, 404);
    }

    return jsonResponse(corsHeaders, { signedUrl: data.signedUrl, provider: "supabase" });
  } catch (error: any) {
    console.error("[r2-storage] failure:", error?.message ?? error);
    return jsonResponse(corsHeaders, { error: "Storage signing failed." }, 500);
  }
});
