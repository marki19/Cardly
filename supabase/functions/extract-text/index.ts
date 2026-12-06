import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import mammoth from "npm:mammoth";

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
  "Missing storagePath",
  "Missing fileName",
  "Unsupported file type",
  "Invalid file name",
  "Invalid storage path",
  "Could not download the document",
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
    const { storagePath, fileName } = await req.json();

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Unauthorized");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Unauthorized");

    if (!storagePath || !fileName) {
      throw new Error("Missing storagePath or fileName in request.");
    }

    // ── Input validation (runs after auth so paths can be scoped to the user) ──
    const SAFE_FILENAME = /^[^/\\\u0000-\u001F]+\.(pdf|docx)$/i;

    if (typeof fileName !== "string" || !SAFE_FILENAME.test(fileName)) {
      throw new Error("Invalid file name. Only .pdf and .docx files are supported.");
    }
    // Storage path must belong to the authenticated user
    const storagePathIsSafe =
      typeof storagePath === "string" &&
      storagePath.length <= 512 &&
      storagePath.startsWith(user.id + "/") &&
      !storagePath.includes("..") &&
      !storagePath.includes("\\");
    if (!storagePathIsSafe) {
      throw new Error("Invalid storage path.");
    }

    const { data: fileData, error: downloadError } = await supabase.storage
      .from("documents")
      .download(storagePath);

    if (downloadError || !fileData) {
      console.error("[extract-text] storage download failed:", downloadError?.message);
      throw new Error("Could not download the document from storage.");
    }

    const arrayBuffer = await fileData.arrayBuffer();
    const buffer = new Uint8Array(arrayBuffer);

    let extractedText = "";

    if (fileName.endsWith(".docx")) {
      const result = await mammoth.convertToHtml({ buffer: buffer });
      extractedText = result.value;
    } else if (fileName.endsWith(".pdf")) {
      const pdfParseModule = await import("npm:pdf-extraction");
      const pdfParse = typeof pdfParseModule === 'function' ? pdfParseModule : (pdfParseModule.default || pdfParseModule);

      const { Buffer } = await import("node:buffer");
      const nodeBuffer = Buffer.from(arrayBuffer);

      const pdfData = await (pdfParse as any)(nodeBuffer);
      extractedText = pdfData.text;
    } else {
      throw new Error("Unsupported file type. Please upload a .pdf or .docx");
    }

    return jsonResponse(corsHeaders, { text: extractedText });

  } catch (error: any) {
    return errorResponse(corsHeaders, error, 'extract-text');
  }
});
