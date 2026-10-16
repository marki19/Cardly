import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'npm:@supabase/supabase-js@2'
import { OpenAI } from 'npm:openai'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { base64Image, mimeType } = await req.json();

    if (!base64Image) {
      throw new Error("Missing base64Image.");
    }

    const authHeader = req.headers.get('Authorization')!;
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) throw new Error("Unauthorized");

    const prompt = "Extract all readable text from this image exactly as it appears. Do not add any conversational filler, only return the extracted text.";
    const imageUrl = `data:${mimeType || 'image/jpeg'};base64,${base64Image}`;

    const visionProviders = [
      // 1. Google Gemini (Fast & Accurate OCR)
      {
        name: "Gemini 1",
        apiKey: Deno.env.get("GEMINI_API_KEY1") || Deno.env.get("GEMINI_API_KEY"),
        baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
        modelName: "gemini-1.5-flash",
      },
      {
        name: "Gemini 3",
        apiKey: Deno.env.get("GEMINI_API_KEY3"),
        baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
        modelName: "gemini-1.5-flash",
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

      // 3. Groq Vision (Llama 3.2 11B Vision)
      {
        name: "Groq Vision 1",
        apiKey: Deno.env.get("GROQ_API_KEY1") || Deno.env.get("GROQ_API_KEY"),
        baseURL: "https://api.groq.com/openai/v1",
        modelName: "llama-3.2-11b-vision-preview",
      },
      {
        name: "Groq Vision 2",
        apiKey: Deno.env.get("GROQ_API_KEY2"),
        baseURL: "https://api.groq.com/openai/v1",
        modelName: "llama-3.2-11b-vision-preview",
      },

      // 4. OpenRouter Multimodal Vision
      {
        name: "OpenRouter Vision",
        apiKey: Deno.env.get("OPENROUTER_API_KEY1"),
        baseURL: "https://openrouter.ai/api/v1",
        modelName: "google/gemini-2.0-flash-exp:free",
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
      throw new Error(`OCR extraction failed across all providers:\n${errors.join('\n')}`);
    }

    return new Response(JSON.stringify({ text: extractedText }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message || String(error) }), {
      status: 200, 
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
})
