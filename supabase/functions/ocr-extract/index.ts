import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'npm:@supabase/supabase-js@2'
import { OpenAI } from 'npm:openai'

// ── CORS ────────────────────────────────────────────────────────────────────
// Only the origins below are ever reflected back to the caller. The Expo mobile
// app sends no Origin header (it is not a browser), so it is unaffected.
// Add the production landing page origin with:
//   supabase secrets set ALLOWED_ORIGINS=https://your-domain.example
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:8081',
  'http://localhost:19006',
]

const CONFIGURED_ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

const CORS_ALLOWED_ORIGINS =
  CONFIGURED_ALLOWED_ORIGINS.length > 0 ? CONFIGURED_ALLOWED_ORIGINS : DEFAULT_ALLOWED_ORIGINS

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  // Reflect the origin only when it is explicitly allowed
  const allowedOrigin = CORS_ALLOWED_ORIGINS.includes(origin) ? origin : CORS_ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  }
}

// ── Error handling ──────────────────────────────────────────────────────────
// Only messages listed here reach the client verbatim. Everything else is
// logged server-side and mapped to a generic response so internal detail
// (table/column names, provider errors, key prefixes) never leaks.
const USER_SAFE_PREFIXES = [
  'Missing base64Image',
  'Unsupported image type',
  'Image exceeds',
]

function isSafeForClient(msg: string): boolean {
  return USER_SAFE_PREFIXES.some((p) => msg.startsWith(p))
}

function jsonResponse(
  corsHeaders: Record<string, string>,
  body: unknown,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function errorResponse(
  corsHeaders: Record<string, string>,
  error: unknown,
  context?: string
): Response {
  const msg = error instanceof Error ? error.message : String(error)

  // Full detail goes to Supabase function logs only — never to the client
  console.error(`[${context ?? 'error'}]`, msg)

  if (msg === 'Unauthorized') {
    return jsonResponse(corsHeaders, { error: 'Authentication required.' }, 401)
  }
  if (msg.startsWith('Forbidden')) {
    return jsonResponse(
      corsHeaders,
      { error: 'You do not have permission to perform this action.' },
      403
    )
  }
  if (msg.includes('AI Fallback Exhausted') || msg.includes('OCR extraction failed')) {
    return jsonResponse(
      corsHeaders,
      { error: 'AI service is temporarily unavailable. Please try again.' },
      503
    )
  }
  if (isSafeForClient(msg)) {
    return jsonResponse(corsHeaders, { error: msg }, 400)
  }

  // Default — internal error, never leak details
  return jsonResponse(
    corsHeaders,
    { error: 'An unexpected error occurred. Please try again.' },
    500
  )
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { base64Image, mimeType } = await req.json();

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) throw new Error('Unauthorized');

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) throw new Error('Unauthorized');

    // ── Input validation (runs after auth) ──
    const MAX_BASE64_SIZE = 20 * 1024 * 1024; // ~15 MB binary
    const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

    if (!base64Image || typeof base64Image !== 'string') {
      throw new Error('Missing base64Image.');
    }
    if (base64Image.length > MAX_BASE64_SIZE) {
      throw new Error('Image exceeds the maximum allowed size of 15 MB.');
    }
    if (mimeType && !ALLOWED_MIME_TYPES.includes(mimeType)) {
      throw new Error('Unsupported image type.');
    }

    const prompt = "Extract all readable text from this image exactly as it appears. Do not add any conversational filler, only return the extracted text.";
    const imageUrl = `data:${mimeType || 'image/jpeg'};base64,${base64Image}`;

    const visionProviders = [
      // 1. Google Gemini (Fast & Accurate OCR)
      {
        name: "Gemini 1",
        apiKey: Deno.env.get("GEMINI_API_KEY1") || Deno.env.get("GEMINI_API_KEY"),
        baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
        modelName: "gemini-flash-lite-latest",
      },
      {
        name: "Gemini 3",
        apiKey: Deno.env.get("GEMINI_API_KEY3"),
        baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
        modelName: "gemini-flash-lite-latest",
      },

      // 2. Mistral AI (Pixtral 12B Vision)
      {
        name: "Mistral Pixtral 1",
        apiKey: Deno.env.get("MISTRAL_API_KEY1"),
        baseURL: "https://api.mistral.ai/v1",
        modelName: "pixtral-12b-2409",
      },
      {
        name: "Mistral Pixtral 2",
        apiKey: Deno.env.get("MISTRAL_API_KEY2"),
        baseURL: "https://api.mistral.ai/v1",
        modelName: "pixtral-12b-2409",
      },

      // 3. OpenRouter Multimodal Vision
      {
        name: "OpenRouter Vision",
        apiKey: Deno.env.get("OPENROUTER_API_KEY1"),
        baseURL: "https://openrouter.ai/api/v1",
        modelName: "nvidia/nemotron-3.5-super-vl:free",
      },
    ];

    let extractedText = null;
    const errors: string[] = [];

    for (const provider of visionProviders) {
      if (!provider.apiKey || provider.apiKey.trim() === "") continue;

      try {
        const openai = new OpenAI({
          apiKey: provider.apiKey,
          baseURL: provider.baseURL,
        });

        const chatCompletion = await openai.chat.completions.create({
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: {
                    url: imageUrl,
                  },
                },
              ],
            }
          ],
          model: provider.modelName,
        });

        extractedText = chatCompletion.choices[0]?.message?.content;
        if (extractedText && extractedText.trim().length > 0) {
          break;
        }
      } catch (err: any) {
        errors.push(`[${provider.name} Failed]: ${err.message}`);
      }
    }

    if (!extractedText) {
      // Full provider chain stays in the logs only
      console.error('OCR extraction failed across all providers:\n', errors.join('\n'));
      throw new Error(`OCR extraction failed across all providers.`);
    }

    return jsonResponse(corsHeaders, { text: extractedText });

  } catch (error: any) {
    return errorResponse(corsHeaders, error, 'ocr-extract');
  }
})
