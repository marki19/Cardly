import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import mammoth from "npm:mammoth";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { storagePath, fileName } = await req.json();

    if (!storagePath || !fileName) {
      throw new Error("Missing storagePath or fileName in request.");
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: req.headers.get("Authorization")! } } }
    );

    const { data: fileData, error: downloadError } = await supabase.storage
      .from("documents")
      .download(storagePath);

    if (downloadError || !fileData) {
      throw new Error(`Failed to download file from storage: ${downloadError?.message}`);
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

    return new Response(JSON.stringify({ text: extractedText }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message || String(error) }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
