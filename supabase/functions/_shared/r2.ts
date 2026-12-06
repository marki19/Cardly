import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ACCOUNT_ID = "1cc986d0ed4f2ef393cdee5efe2860b7";
const DEFAULT_BUCKET = "cardly";

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(data: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return toHex(digest);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key instanceof Uint8Array ? key : new Uint8Array(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
}

async function getSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(new TextEncoder().encode("AWS4" + secretAccessKey), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

function encodeR2Key(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export function getR2Config() {
  const accountId = (Deno.env.get("R2_ACCOUNT_ID") || DEFAULT_ACCOUNT_ID).trim();
  const bucket = (Deno.env.get("R2_BUCKET_NAME") || DEFAULT_BUCKET).trim();
  const accessKeyId = (Deno.env.get("R2_ACCESS_KEY_ID") ?? "").trim();
  const secretAccessKey = (Deno.env.get("R2_SECRET_ACCESS_KEY") ?? "").trim();

  if (!accessKeyId || !secretAccessKey) {
    throw new Error("R2 storage credentials are not configured.");
  }
  return { accountId, bucket, accessKeyId, secretAccessKey };
}

/**
 * Generates an AWS Signature V4 presigned URL for Cloudflare R2.
 */
export async function createR2PresignedUrl(params: {
  method: "GET" | "PUT" | "HEAD";
  key: string;
  expiresInSeconds: number;
}): Promise<string> {
  const { accountId, bucket, accessKeyId, secretAccessKey } = getR2Config();
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = "auto";
  const service = "s3";

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const canonicalUri = `/${bucket}/${encodeR2Key(params.key)}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const queryEntries: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(params.expiresInSeconds)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  queryEntries.sort(([a], [b]) => a.localeCompare(b));

  const canonicalQueryString = queryEntries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const canonicalHeaders = `host:${host}\n`;
  const signedHeaders = "host";
  const payloadHash = "UNSIGNED-PAYLOAD";

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = await getSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

/**
 * Checks whether an object exists in R2 via a presigned HEAD request.
 */
export async function existsInR2(key: string): Promise<boolean> {
  const headUrl = await createR2PresignedUrl({
    method: "HEAD",
    key,
    expiresInSeconds: 60,
  });
  const res = await fetch(headUrl, { method: "HEAD" });
  return res.ok;
}

/**
 * Downloads document bytes from Cloudflare R2, falling back to legacy Supabase Storage
 * if the file was uploaded before the R2 migration.
 */
export const DEFAULT_MAX_SERVER_PARSE_BYTES = 40 * 1024 * 1024; // 40 MB (safe inside 256 MB Edge RAM)

export async function downloadFromR2OrSupabase(
  supabase: SupabaseClient,
  storagePath: string,
  maxBytes = DEFAULT_MAX_SERVER_PARSE_BYTES
): Promise<ArrayBuffer> {
  const getUrl = await createR2PresignedUrl({
    method: "GET",
    key: storagePath,
    expiresInSeconds: 120,
  });

  const r2Res = await fetch(getUrl);
  if (r2Res.ok) {
    const contentLength = Number(r2Res.headers.get("content-length") ?? "0");
    if (contentLength > maxBytes) {
      await r2Res.body?.cancel();
      const sizeMb = (contentLength / (1024 * 1024)).toFixed(1);
      const limitMb = Math.round(maxBytes / (1024 * 1024));
      throw new Error(
        `Document too large for server-side parsing (${sizeMb} MB, max ${limitMb} MB). Use extracted text mode or split the PDF.`
      );
    }
    const buf = await r2Res.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      const sizeMb = (buf.byteLength / (1024 * 1024)).toFixed(1);
      const limitMb = Math.round(maxBytes / (1024 * 1024));
      throw new Error(
        `Document too large for server-side parsing (${sizeMb} MB, max ${limitMb} MB). Use extracted text mode or split the PDF.`
      );
    }
    return buf;
  }

  if (r2Res.status !== 404) {
    throw new Error(`R2 download failed with status ${r2Res.status}`);
  }

  // Fallback for legacy files stored in Supabase Storage prior to R2 migration
  const { data: fileData, error: downloadError } = await supabase.storage
    .from("documents")
    .download(storagePath);

  if (downloadError || !fileData) {
    throw new Error("Could not download the document from storage.");
  }

  return await fileData.arrayBuffer();
}
