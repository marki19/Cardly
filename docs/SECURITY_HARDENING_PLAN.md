# Cardly — Security Hardening Plan

> **Prepared:** 2026-10-17  
> **Scope:** Full codebase audit — mobile client, Supabase Edge Functions, database layer  
> **Status:** 🟢 All code changes from this plan are applied (2026-10-17). Operator steps
> (key rotation, edge-function secrets, migrations, deploy, runtime tests) are still pending —
> see [Execution Log](#execution-log--2026-10-17).

---

## Table of Contents

1. [Audit Findings Summary](#audit-findings-summary)
2. [Vulnerability Details](#vulnerability-details)
3. [Patch Plan](#patch-plan)
   - [Task 1 — Rotate and Remove All Committed Secrets](#task-1--rotate-and-remove-all-committed-secrets)
   - [Task 2 — Fix HTTP Status Codes in All Edge Functions](#task-2--fix-http-status-codes-in-all-edge-functions)
   - [Task 3 — Restrict CORS to Known Origins](#task-3--restrict-cors-to-known-origins)
   - [Task 4 — Add Input Validation and Size Limits](#task-4--add-input-validation-and-size-limits)
   - [Task 5 — Lock Down Credit Functions to service_role Only](#task-5--lock-down-credit-functions-to-service_role-only)
   - [Task 6 — Fix Open INSERT Policies](#task-6--fix-open-insert-policies)
   - [Task 7 — Add profiles INSERT Policy](#task-7--add-profiles-insert-policy)
   - [Task 8 — Migrate Guest Token to Encrypted Storage](#task-8--migrate-guest-token-to-encrypted-storage)
   - [Task 9 — Gitignore Keystore and Audit Git History](#task-9--gitignore-keystore-and-audit-git-history)
   - [Task 10 — Sanitize Error Messages](#task-10--sanitize-error-messages)
   - [Task 11 — Validate BYOK API Key Server-Side](#task-11--validate-byok-api-key-server-side)
   - [Task 12 — Final Verification Pass](#task-12--final-verification-pass)
4. [New Migration Files](#new-migration-files)
5. [Completion Checklist](#completion-checklist)

---

## Audit Findings Summary

| # | Severity | File(s) | Issue |
|---|----------|---------|-------|
| 1 | 🔴 Critical | `ai-api.env`, `src/lib/supabase.ts` | Live API keys committed to repo; hardcoded fallback credentials |
| 2 | 🔴 Critical | `ai-api.env` | Account email addresses committed in comments |
| 3 | 🟠 High | All edge functions | All errors return HTTP 200 — breaks monitoring and WAF |
| 4 | 🟠 High | All edge functions | `Access-Control-Allow-Origin: *` on all functions |
| 5 | 🟠 High | `generate-flashcards`, `ocr-extract` | No input size or format validation on user-supplied data |
| 6 | 🟠 High | `credit_system_overhaul.sql` | `grant_credits` / `adjust_credits` callable by any `authenticated` user |
| 7 | 🟠 High | `credit_system_overhaul.sql`, `backend_architecture.sql` | `WITH CHECK (true)` INSERT policies on `credit_transactions` and `ai_generations` |
| 8 | 🟠 High | `src/screens/LoginScreen.tsx` | Guest `refresh_token` stored in plaintext `AsyncStorage` |
| 9 | 🟡 Medium | `supabase/functions/ocr-extract` | No size cap on base64 image payload |
| 10 | 🟡 Medium | `supabase/functions/extract-text`, `generate-flashcards` | Potential storage path traversal via user-supplied `storagePath` |
| 11 | 🟡 Medium | `supabase/functions/send-notification` | `audience` parameter not validated as UUID |
| 12 | 🟡 Medium | `rls_security.sql` | No INSERT policy on `profiles` table |
| 13 | 🟡 Medium | All edge functions | Raw internal error messages leaked to clients |
| 14 | 🟡 Medium | `backend_architecture.sql` | `ai_generations` INSERT open to any authenticated user (duplicate of #7) |
| 15 | 🔵 Low | `package.json` | Semver ranges (`^`) instead of pinned versions |
| 16 | 🔵 Low | `android/app/debug.keystore` | Debug keystore present in repo directory (not gitignored explicitly) |
| 17 | 🔵 Low | `app.json` | EAS project ID in config (by design, low risk) |
| 18 | 🔵 Low | `src/screens/ProfileScreen.tsx` | Hardcoded fake stats (`cardsMastered: 142`, `reviewSessions: 28`) |
| 19 | 🔵 Low | `generate-flashcards` | No per-user rate limiting beyond credit check |
| 20 | 🔵 Low | `src/screens/LoginScreen.tsx` | BYOK `userApiKey` forwarded to AI providers without server-side format validation |

---

## Vulnerability Details

### 🔴 #1 — Live API Keys Committed to Repo

**Files:** `ai-api.env`, `src/lib/supabase.ts`

`ai-api.env` contains live, real API keys for OpenRouter (3), Groq (3), Gemini (2), NVIDIA NIM (3), Mistral (3), and Cohere (3) in plaintext. `src/lib/supabase.ts` has the Supabase URL and anon key hardcoded as `||` fallback values, meaning they are baked into the compiled app bundle regardless of whether `.env` is present.

**Attack vector:** Anyone with repo access (or if the repo is ever made public) can drain all AI provider credits and call Supabase APIs as the app's anon identity.

**Root cause:** Developer convenience — fallback values added to prevent the app from crashing during dev without a `.env` file.

---

### 🔴 #2 — Email Addresses Committed

**File:** `ai-api.env`

Three personal email addresses are commented into the file. Commented-out lines are still committed to git history.

**Attack vector:** Social engineering, targeted phishing, credential stuffing.

---

### 🟠 #3 — All Edge Functions Return HTTP 200 for Errors

**Files:** All four `supabase/functions/*/index.ts`

Every function's catch block returns `status: 200` with `{ error: "..." }`. The comment in the code says this is intentional so "the Supabase JS client doesn't swallow the error message" — this is a misconception. The Supabase JS client correctly reads error bodies from 4xx/5xx responses.

**Impact:** HTTP-layer defenses (WAF rules, rate limiters, SIEM alerting, Supabase's own anomaly detection) are blind to failures because every response looks successful. A sustained brute-force or abuse campaign generates no alerts.

---

### 🟠 #4 — CORS Wildcard on All Edge Functions

**Files:** All four `supabase/functions/*/index.ts`

```ts
"Access-Control-Allow-Origin": "*"
```

**Impact:** Any origin can call these functions from a browser context. If an attacker tricks a victim into visiting a malicious page while logged in, the page can use the victim's JWT (forwarded by the browser) to call admin endpoints.

---

### 🟠 #5 & #9 — No Input Validation or Size Limits

**Files:** `generate-flashcards/index.ts`, `ocr-extract/index.ts`

- `editedText` is accepted from the client with no length cap. A 10 MB text payload will be forwarded verbatim to every AI provider in the fallback chain.
- `chunkIndex` is not validated — a negative or non-integer value produces unexpected `substring()` behavior.
- `base64Image` in OCR is accepted with no size check — a 100 MB image will be forwarded to vision providers.
- `mimeType` in OCR is not validated against an allowlist.
- `storagePath` and `fileName` are not validated — arbitrary paths or file extensions could be passed.

---

### 🟠 #6 — `grant_credits` Bypass via Caller-Supplied `admin_user_id`

**File:** `supabase/migrations/20261004120000_credit_system_overhaul.sql`

```sql
SELECT is_admin INTO is_admin FROM public.profiles WHERE id = admin_user_id;
```

The function checks whether `admin_user_id` is an admin — but `admin_user_id` is a **parameter the caller provides**. The function is `SECURITY DEFINER` and granted `EXECUTE` to the `authenticated` role, meaning any logged-in user can call it directly via `supabase.rpc('grant_credits', { target_user_id: their_own_id, amount: 9999, ..., admin_user_id: any_admin_uuid })`.

An attacker only needs to discover any admin's UUID (e.g., via the `profiles` SELECT policy which allows self-lookup, or via app behavior) to pass the admin check and grant themselves unlimited credits.

---

### 🟠 #7 & #14 — Open INSERT Policies on Audit Tables

**Files:** `credit_system_overhaul.sql`, `backend_architecture.sql`

```sql
CREATE POLICY "Service role inserts credit_transactions"
  ON public.credit_transactions FOR INSERT
  WITH CHECK (true);  -- ← any authenticated user
```

`WITH CHECK (true)` on an INSERT policy means **any authenticated user can insert any row**. The policy name says "Service role" but it applies to all roles. Any user can fabricate credit grant entries or fake AI generation logs, corrupting the audit trail.

---

### 🟠 #8 — Guest Refresh Token in Plaintext AsyncStorage

**File:** `src/screens/LoginScreen.tsx`

```ts
await AsyncStorage.setItem('cardly_guest_refresh_token', data.session.refresh_token);
```

`AsyncStorage` on Android is stored in an unencrypted SQLite database in the app's data directory. On a rooted device or via `adb backup` (on older Android versions), the refresh token can be extracted and used to permanently impersonate the guest user.

---

### 🟡 #10 — Storage Path Traversal Risk

**Files:** `generate-flashcards/index.ts`, `extract-text/index.ts`

`storagePath` is taken directly from the client request and passed to `supabase.storage.from("documents").download(storagePath)`. If the storage bucket's RLS is based on path prefixes (e.g., `storage.foldername(name) = auth.uid()`), a user could attempt paths like `../../other-user-id/secret.pdf` to access other users' documents.

---

### 🟡 #11 — `audience` Not Validated as UUID

**File:** `send-notification/index.ts`

When `audience` is not `"all"` or `"active"`, it is used directly in a `.eq("user_id", audience)` query. There is no check that it is a valid UUID. A malformed value silently returns zero tokens (no crash), but proper validation makes the API surface explicit and safe.

---

### 🟡 #12 — No INSERT Policy on `profiles`

**File:** `supabase/migrations/20261004120002_rls_security.sql`

The RLS migration creates SELECT and UPDATE policies for `profiles` but no INSERT policy. The anonymous sign-in flow in `LoginScreen.tsx` calls `supabase.from('profiles').upsert(...)` from the client. Without an explicit INSERT policy, this relies on an implicit denial (RLS enabled, no INSERT policy = deny) — but the intent is to allow users to create their own profile. The missing policy means the upsert either silently fails or requires a trigger workaround.

---

### 🟡 #13 — Raw Internal Error Messages Leaked to Clients

**Files:** All edge functions

```ts
return new Response(JSON.stringify({ error: error.message || String(error) }), ...);
```

`error.message` can contain: Postgres column names, table names, constraint names, internal function names, provider API error details (including which provider, which model, and sometimes the API key prefix), and stack trace fragments. This gives attackers a roadmap of the backend architecture.

---

### 🔵 #16 — Debug Keystore in Repo Directory

**File:** `android/app/debug.keystore`

The `android/` directory is generated (not manually created) and is in `.gitignore`, but the debug keystore sits inside it. The file is not tracked by git (because of `.gitignore`), but there is no explicit `*.keystore` glob to prevent it from being accidentally staged.

---

## Patch Plan

### Background & Constraints

- All database changes follow the project convention: new timestamped SQL files in `supabase/migrations/`. Never edit existing migration files.
- Edge functions are Deno-based — no `package.json`, imports via `npm:` and `jsr:` specifiers.
- AI provider API keys live only in edge function secrets (`supabase secrets set`), never in files.
- `expo-secure-store` is available in SDK 57 (already installed).
- The Supabase JS client correctly handles 4xx/5xx responses — returning `200` for errors was never necessary.
- `service_role` bypasses RLS entirely in Supabase. A policy `WITH CHECK (false)` blocks `authenticated`/`anon` while leaving `service_role` unrestricted.

---

### Task 1 — Rotate and Remove All Committed Secrets

**Priority:** 🔴 DO THIS FIRST, before any other task  
**Files:** `ai-api.env`, `src/lib/supabase.ts`, `.gitignore`

#### Step 1 — Rotate all exposed keys

Log into each provider and regenerate every key that was in `ai-api.env`:

| Provider | Console URL |
|----------|-------------|
| OpenRouter | https://openrouter.ai/keys |
| Groq | https://console.groq.com/keys |
| Google Gemini | https://aistudio.google.com/apikey |
| NVIDIA NIM | https://build.nvidia.com |
| Mistral | https://console.mistral.ai/api-keys |
| Cohere | https://dashboard.cohere.com/api-keys |

The old keys must be **deleted**, not just regenerated. A revoked key is safe; an un-revoked key is still live.

#### Step 2 — Set new keys as Supabase Edge Function secrets

```bash
supabase secrets set \
  GROQ_API_KEY1=<new> \
  GROQ_API_KEY2=<new> \
  GROQ_API_KEY3=<new> \
  GEMINI_API_KEY1=<new> \
  GEMINI_API_KEY3=<new> \
  NVIDIA_API_KEY1=<new> \
  NVIDIA_API_KEY2=<new> \
  NVIDIA_API_KEY3=<new> \
  MISTRAL_API_KEY1=<new> \
  MISTRAL_API_KEY2=<new> \
  MISTRAL_API_KEY3=<new> \
  COHERE_API_KEY1=<new> \
  COHERE_API_KEY2=<new> \
  COHERE_API_KEY3=<new> \
  OPENROUTER_API_KEY1=<new> \
  OPENROUTER_API_KEY2=<new> \
  OPENROUTER_API_KEY3=<new>
```

Verify: `supabase secrets list` — all keys should appear with masked values.

#### Step 3 — Scrub `ai-api.env`

Replace all real values with placeholder comments. Remove the email addresses entirely.

```env
# AI Provider Keys — values are set as Supabase Edge Function secrets.
# To update: supabase secrets set KEY_NAME=value
# Do NOT paste real keys here.

OPENROUTER_API_KEY1=  # set via supabase secrets set
OPENROUTER_API_KEY2=  # set via supabase secrets set
OPENROUTER_API_KEY3=  # set via supabase secrets set

GROQ_API_KEY1=        # set via supabase secrets set
GROQ_API_KEY2=        # set via supabase secrets set
GROQ_API_KEY3=        # set via supabase secrets set

GEMINI_API_KEY1=      # set via supabase secrets set
GEMINI_API_KEY3=      # set via supabase secrets set

NVIDIA_API_KEY1=      # set via supabase secrets set
NVIDIA_API_KEY2=      # set via supabase secrets set
NVIDIA_API_KEY3=      # set via supabase secrets set

MISTRAL_API_KEY1=     # set via supabase secrets set
MISTRAL_API_KEY2=     # set via supabase secrets set
MISTRAL_API_KEY3=     # set via supabase secrets set

COHERE_API_KEY1=      # set via supabase secrets set
COHERE_API_KEY2=      # set via supabase secrets set
COHERE_API_KEY3=      # set via supabase secrets set
```

#### Step 4 — Remove hardcoded fallbacks from `src/lib/supabase.ts`

```ts
// BEFORE (vulnerable):
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://xxx.supabase.co';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'eyJ...';

// AFTER (secure):
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase environment variables.\n' +
    'Create a .env file with EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.'
  );
}
```

#### Step 5 — Audit and purge git history

```bash
# Check if the file was ever committed with real values
git log --all --full-history -- ai-api.env

# If commits exist with real values, purge using git filter-repo:
# pip install git-filter-repo
git filter-repo --path ai-api.env --invert-paths

# Or use BFG Repo Cleaner:
# java -jar bfg.jar --delete-files ai-api.env
```

After purging, force-push all branches and invalidate all existing clones.

#### Verification

- [ ] App launches with `.env` present — no crash
- [ ] App fails fast with a clear error message when `.env` is missing
- [ ] `git log --all -p -- ai-api.env` shows no key values in history
- [ ] `supabase secrets list` shows all 17 AI keys
- [ ] All old keys are revoked in their respective provider dashboards

---

### Task 2 — Fix HTTP Status Codes in All Edge Functions

**Priority:** 🟠 High  
**Files:** All four `supabase/functions/*/index.ts`

Add a shared `errorResponse` helper to each function. Define a whitelist of user-safe error messages. Map everything else to appropriate HTTP codes.

```ts
// Add this helper inside each edge function (above Deno.serve)

const USER_SAFE_PREFIXES = [
  'Insufficient credits',
  'Missing storagePath',
  'Missing fileName',
  'Missing base64Image',
  'Missing title',
  'Missing body',
  'Unsupported file type',
  'No readable text',
  'end of the document',
  'AI returned invalid JSON',
  'Invalid audience',
  'Invalid notification',
  'Invalid file name',
  'Invalid chunkIndex',
  'Invalid storage path',
  'Invalid API key format',
  'Image exceeds',
  'Unsupported image type',
  'Missing userId',
  'Invalid role',
  'Missing userId or credits',
];

function isSafeForClient(msg: string): boolean {
  return USER_SAFE_PREFIXES.some((p) => msg.startsWith(p));
}

function errorResponse(
  corsHeaders: Record<string, string>,
  error: unknown,
  context?: string
): Response {
  const msg = error instanceof Error ? error.message : String(error);

  // Full detail goes to Supabase function logs only — never to the client
  console.error(`[${context ?? 'error'}]`, msg);

  if (msg === 'Unauthorized') {
    return new Response(
      JSON.stringify({ error: 'Authentication required.' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  if (msg.startsWith('Forbidden')) {
    return new Response(
      JSON.stringify({ error: 'You do not have permission to perform this action.' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  if (msg.includes('AI Fallback Exhausted') || msg.includes('OCR extraction failed')) {
    return new Response(
      JSON.stringify({ error: 'AI service is temporarily unavailable. Please try again.' }),
      { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  if (isSafeForClient(msg)) {
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // Default — internal error, never leak details
  return new Response(
    JSON.stringify({ error: 'An unexpected error occurred. Please try again.' }),
    { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}
```

Replace every `catch` block that returns `status: 200` with `return errorResponse(corsHeaders, error, 'function-name')`.

> **Important:** The `status: 'queued'` response in `generate-flashcards` must remain `200` — it is a successful response, not an error.

> **Important:** The `admin-action` function already returns `401` and `403` for auth failures correctly. Only its final catch block needs updating from `200` to `errorResponse(...)`.

#### Verification

```bash
# No auth → 401
curl -X POST https://<project>.supabase.co/functions/v1/generate-flashcards \
  -H "Content-Type: application/json" -d '{}' -s -o /dev/null -w "%{http_code}"
# Expected: 401

# Bad input → 400
curl -X POST https://<project>.supabase.co/functions/v1/generate-flashcards \
  -H "Authorization: Bearer <valid_token>" \
  -H "Content-Type: application/json" -d '{"storagePath":"x","fileName":"x.exe"}' \
  -s -o /dev/null -w "%{http_code}"
# Expected: 400
```

---

### Task 3 — Restrict CORS to Known Origins

**Priority:** 🟠 High  
**Files:** All four `supabase/functions/*/index.ts`

Replace the static `corsHeaders` constant with a function that checks the request origin against an allowlist.

```ts
// Replace the top-level corsHeaders constant with:

const ALLOWED_ORIGINS = [
  'https://your-landing-page.vercel.app',  // ← replace with real domain
  'http://localhost:3000',
  'http://localhost:8081',
];

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  // Reflect origin only if it is in the allowlist
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin)
    ? origin
    : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',  // required when not using wildcard
  };
}
```

At the start of each `Deno.serve` handler, replace:

```ts
// BEFORE:
const corsHeaders = { "Access-Control-Allow-Origin": "*", ... };
if (req.method === "OPTIONS") {
  return new Response("ok", { headers: corsHeaders });
}

// AFTER:
const corsHeaders = getCorsHeaders(req);
if (req.method === "OPTIONS") {
  return new Response("ok", { headers: corsHeaders });
}
```

> **Note:** The Expo mobile app never sends an `Origin` header (it is not a browser). Its requests receive the first allowed origin — this is harmless.

#### Verification

```bash
# Evil origin — should NOT be reflected
curl -X OPTIONS https://<project>.supabase.co/functions/v1/admin-action \
  -H "Origin: https://evil.com" -I
# Expected: Access-Control-Allow-Origin: https://your-landing-page.vercel.app

# Legitimate origin — should be reflected
curl -X OPTIONS https://<project>.supabase.co/functions/v1/admin-action \
  -H "Origin: https://your-landing-page.vercel.app" -I
# Expected: Access-Control-Allow-Origin: https://your-landing-page.vercel.app
```

---

### Task 4 — Add Input Validation and Size Limits

**Priority:** 🟠 High  
**Files:** `generate-flashcards/index.ts`, `ocr-extract/index.ts`, `send-notification/index.ts`, `extract-text/index.ts`

Add all validation checks immediately after parsing the request body and after authenticating the user (so path traversal checks can use `user.id`).

#### `generate-flashcards/index.ts`

```ts
// Add after user is authenticated and user.id is available:

const MAX_EDITED_TEXT = 100_000;     // ~70K tokens worst case
const MAX_CHUNK_INDEX = 999;
const SAFE_FILENAME = /^[\w\-. ]+\.(pdf|docx)$/i;

if (editedText && typeof editedText === 'string' && editedText.length > MAX_EDITED_TEXT) {
  throw new Error(`Edited text exceeds the maximum allowed size.`);
}
if (typeof chunkIndex !== 'number' || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > MAX_CHUNK_INDEX) {
  throw new Error('Invalid chunkIndex. Must be a non-negative integer.');
}
if (!SAFE_FILENAME.test(fileName)) {
  throw new Error('Invalid file name. Only .pdf and .docx files are supported.');
}
// Storage path must belong to the authenticated user
if (!storagePath.startsWith(user.id + '/')) {
  throw new Error('Invalid storage path.');
}
if (userApiKey !== undefined) {
  if (typeof userApiKey !== 'string' || userApiKey.length < 10 || userApiKey.length > 512) {
    throw new Error('Invalid API key format.');
  }
  // Prevent header injection — only printable ASCII
  if (!/^[\x20-\x7E]+$/.test(userApiKey)) {
    throw new Error('Invalid API key format.');
  }
}
```

#### `ocr-extract/index.ts`

```ts
// Add after parsing the request body:

const MAX_BASE64_SIZE = 20 * 1024 * 1024; // ~15 MB binary
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

if (base64Image.length > MAX_BASE64_SIZE) {
  throw new Error('Image exceeds the maximum allowed size of 15 MB.');
}
if (mimeType && !ALLOWED_MIME_TYPES.includes(mimeType)) {
  throw new Error('Unsupported image type.');
}
```

#### `send-notification/index.ts`

```ts
// Add after parsing { title, body, audience }:

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_AUDIENCES = ['all', 'active'];

if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 200) {
  throw new Error('Invalid notification title. Must be 1–200 characters.');
}
if (!body || typeof body !== 'string' || body.trim().length === 0 || body.length > 500) {
  throw new Error('Invalid notification body. Must be 1–500 characters.');
}
if (!VALID_AUDIENCES.includes(audience) && !UUID_REGEX.test(audience)) {
  throw new Error('Invalid audience. Must be "all", "active", or a valid user UUID.');
}
```

#### `extract-text/index.ts`

```ts
// Add after user is authenticated:

const SAFE_FILENAME = /^[\w\-. ]+\.(pdf|docx)$/i;

if (!SAFE_FILENAME.test(fileName)) {
  throw new Error('Invalid file name.');
}
if (!storagePath.startsWith(user.id + '/')) {
  throw new Error('Invalid storage path.');
}
```

#### Verification

- Send `editedText` of 200,000 chars → `400 Invalid`
- Send `chunkIndex: -1` → `400 Invalid`
- Send `storagePath: "other-user-id/secret.pdf"` → `400 Invalid storage path`
- Send `fileName: "../../etc/passwd"` → `400 Invalid file name`
- Send base64 image of 25 MB → `400 Image exceeds`
- Send `mimeType: "application/x-executable"` → `400 Unsupported image type`
- Send `audience: "UNION SELECT * FROM profiles"` → `400 Invalid audience`

---

### Task 5 — Lock Down Credit Functions to service_role Only

**Priority:** 🟠 High  
**New file:** `supabase/migrations/20261018000000_lockdown_credit_functions.sql`

```sql
-- =============================================
-- Lock grant_credits and adjust_credits to service_role only.
--
-- These functions are called exclusively from the admin-action edge function,
-- which uses the service_role client and already enforces its own admin check.
-- Removing 'authenticated' access eliminates the bypass vector where any
-- authenticated user could call grant_credits(their_own_id, 9999, ..., any_admin_uuid).
-- =============================================

-- Remove authenticated access
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

-- Harden the function body as defence-in-depth: reject calls from non-service contexts
-- even if a future migration accidentally re-grants the permission.
CREATE OR REPLACE FUNCTION public.grant_credits(
  target_user_id UUID,
  amount INTEGER,
  description TEXT,
  admin_user_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Defence-in-depth: this function must only run in a service_role context
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'grant_credits: permission denied.';
  END IF;

  UPDATE public.profiles
  SET credits = credits + amount
  WHERE id = target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  INSERT INTO public.credit_transactions (user_id, amount, type, description, created_by)
  VALUES (target_user_id, amount, 'grant', description, admin_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_credits(
  target_user_id UUID,
  new_total INTEGER,
  description TEXT,
  admin_user_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_credits INTEGER;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'adjust_credits: permission denied.';
  END IF;

  SELECT credits INTO old_credits FROM public.profiles WHERE id = target_user_id;
  IF old_credits IS NULL THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  UPDATE public.profiles SET credits = new_total WHERE id = target_user_id;

  INSERT INTO public.credit_transactions (user_id, amount, type, description, created_by)
  VALUES (target_user_id, new_total - old_credits, 'admin_adjustment', description, admin_user_id);
END;
$$;
```

#### Verification

```ts
// Run from mobile app or Supabase SQL Editor as an authenticated non-admin user:
const { error } = await supabase.rpc('grant_credits', {
  target_user_id: '<your_user_id>',
  amount: 9999,
  description: 'test',
});
// Expected: error.message contains "permission denied"
```

---

### Task 6 — Fix Open INSERT Policies

**Priority:** 🟠 High  
**New file:** `supabase/migrations/20261018000001_fix_open_insert_policies.sql`

> **How this works:** Supabase's `service_role` key bypasses RLS entirely. Setting `WITH CHECK (false)` means authenticated/anon users cannot insert, but `service_role` (used by all edge functions) is unaffected.

```sql
-- =============================================
-- Fix open INSERT policies on audit/log tables.
--
-- The original WITH CHECK (true) allowed any authenticated user to insert
-- arbitrary rows, enabling fabrication of credit grants and usage stats.
-- service_role bypasses RLS entirely, so edge functions are unaffected.
-- =============================================

-- credit_transactions: deny direct inserts from authenticated/anon
DROP POLICY IF EXISTS "Service role inserts credit_transactions" ON public.credit_transactions;
CREATE POLICY "Service role inserts credit_transactions"
  ON public.credit_transactions FOR INSERT
  WITH CHECK (false);

-- ai_generations: deny direct inserts from authenticated/anon
DROP POLICY IF EXISTS "Service role inserts ai_generations" ON public.ai_generations;
CREATE POLICY "Service role inserts ai_generations"
  ON public.ai_generations FOR INSERT
  WITH CHECK (false);

-- guest_sessions: deny direct inserts from authenticated/anon
DROP POLICY IF EXISTS "Service role inserts guest_sessions" ON public.guest_sessions;
CREATE POLICY "Service role inserts guest_sessions"
  ON public.guest_sessions FOR INSERT
  WITH CHECK (false);
```

#### Verification

```ts
// Attempt from mobile app client (authenticated user):
const { error } = await supabase.from('ai_generations').insert({
  user_id: '<your_user_id>',
  provider: 'fake',
  model: 'fake',
  flashcard_count: 999,
  status: 'success',
});
// Expected: error — RLS violation

const { error: e2 } = await supabase.from('credit_transactions').insert({
  user_id: '<your_user_id>',
  amount: 9999,
  type: 'grant',
  description: 'forged',
});
// Expected: error — RLS violation
```

---

### Task 7 — Add profiles INSERT Policy

**Priority:** 🟡 Medium  
**New file:** `supabase/migrations/20261018000002_profiles_insert_policy.sql`

```sql
-- =============================================
-- Add INSERT policy for profiles table.
--
-- RLS was enabled on profiles with only SELECT and UPDATE policies.
-- No INSERT policy meant the anonymous sign-in upsert in LoginScreen.tsx
-- was relying on implicit denial, causing silent failures for new users.
-- Users may only create a profile row for their own auth.uid().
-- =============================================

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);
```

Also update the error handling in `LoginScreen.tsx` around the profile upsert to handle failures gracefully:

```ts
// In handleGuestLogin(), update the upsert call:
const { error: profileError } = await supabase.from('profiles').upsert(
  { id: data.user.id },
  { onConflict: 'id', ignoreDuplicates: true }
);
if (profileError) {
  // Non-fatal: log but don't block login. Profile may already exist.
  console.warn('Profile upsert warning:', profileError.message);
}
```

#### Verification

- New anonymous sign-in → profile row created → login succeeds
- Attempt `supabase.from('profiles').insert({ id: '<other_user_id>' })` → RLS violation

---

### Task 8 — Migrate Guest Token to Encrypted Storage

**Priority:** 🟠 High  
**File:** `src/screens/LoginScreen.tsx`

Replace `AsyncStorage` with `expo-secure-store` for the two guest session keys. Include a one-time migration to move existing users from the old plaintext storage.

```ts
// Add import at top of LoginScreen.tsx:
import * as SecureStore from 'expo-secure-store';

// Replace handleGuestLogin with the following:
const handleGuestLogin = async () => {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) { onLogin(); return; }

    // Read from SecureStore, with one-time migration from AsyncStorage
    let savedGuestId = await SecureStore.getItemAsync('cardly_guest_user_id');
    if (!savedGuestId) {
      const legacyId = await AsyncStorage.getItem('cardly_guest_user_id');
      if (legacyId) {
        await SecureStore.setItemAsync('cardly_guest_user_id', legacyId);
        await AsyncStorage.removeItem('cardly_guest_user_id');
        savedGuestId = legacyId;
      }
    }

    if (savedGuestId) {
      let savedRefreshToken = await SecureStore.getItemAsync('cardly_guest_refresh_token');
      if (!savedRefreshToken) {
        // One-time migration
        const legacyToken = await AsyncStorage.getItem('cardly_guest_refresh_token');
        if (legacyToken) {
          await SecureStore.setItemAsync('cardly_guest_refresh_token', legacyToken);
          await AsyncStorage.removeItem('cardly_guest_refresh_token');
          savedRefreshToken = legacyToken;
        }
      }
      if (savedRefreshToken) {
        const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession({
          refresh_token: savedRefreshToken,
        });
        if (!refreshError && refreshData.session) { onLogin(); return; }
      }
    }

    // No recoverable session — create new anonymous user
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;

    if (data.user && data.session) {
      const { error: profileError } = await supabase.from('profiles').upsert(
        { id: data.user.id },
        { onConflict: 'id', ignoreDuplicates: true }
      );
      if (profileError) console.warn('Profile upsert warning:', profileError.message);

      // Store in encrypted SecureStore, NOT AsyncStorage
      await SecureStore.setItemAsync('cardly_guest_user_id', data.user.id);
      if (data.session.refresh_token) {
        await SecureStore.setItemAsync('cardly_guest_refresh_token', data.session.refresh_token);
      }
    }
    onLogin();
  } catch (error: any) {
    console.error('Guest login error:', error);
    Alert.alert('Guest Login Error', error?.message || 'Failed to start guest session.');
  }
};
```

#### Verification

1. Sign in as guest → kill app → relaunch → same guest session restored ✓
2. `adb shell run-as com.geyyb.cardly cat databases/RKStorage` → no token visible ✓
3. `SecureStore.getItemAsync('cardly_guest_refresh_token')` returns the token inside the app ✓

---

### Task 9 — Gitignore Keystore and Audit Git History

**Priority:** 🔵 Low  
**Files:** `.gitignore`

#### Step 1 — Check if the keystore is tracked

```bash
git ls-files android/app/debug.keystore
# If this returns a path, the file is tracked and must be untracked:
git rm --cached android/app/debug.keystore
```

The `android/` directory is already in `.gitignore`, so the file should not be tracked. This is a verification step.

#### Step 2 — Add explicit glob to `.gitignore`

```gitignore
# Signing keystores — never commit these
*.keystore
```

> `.jks` is already in `.gitignore`. `*.keystore` is the missing explicit rule.

#### Verification

```bash
git ls-files "*.keystore" "*.jks"
# Expected: no output (nothing tracked)

echo "test" > test.keystore
git status
# Expected: test.keystore is NOT listed (gitignored)
rm test.keystore
```

---

### Task 10 — Sanitize Error Messages

**Priority:** 🟡 Medium  
**Files:** All four `supabase/functions/*/index.ts`

This task is implemented as part of Task 2 via the `errorResponse` helper and `isSafeForClient` whitelist. The specific additional change needed is in `generate-flashcards` for the BYOK error path:

```ts
// BEFORE — leaks provider error messages (may include partial key info):
errors.push(`[BYOK Failed]: ${e.message}`);

// AFTER — internal log only, no details in the errors array that reaches the client:
console.error('[BYOK Failed]:', e.message);
errors.push('[BYOK] Provider unavailable');
```

Similarly, the full provider error chain in `AI Fallback Exhausted` must never reach the client:

```ts
// BEFORE:
throw new Error(`AI Fallback Exhausted:\n` + errors.join('\n'));

// AFTER:
// Log full chain internally
console.error('AI Fallback Exhausted:\n', errors.join('\n'));
// Throw a clean user-facing message
throw new Error('AI Fallback Exhausted');
// The errorResponse helper maps this to: "AI service is temporarily unavailable."
```

---

### Task 11 — Validate BYOK API Key Server-Side

**Priority:** 🔵 Low  
**File:** `supabase/functions/generate-flashcards/index.ts`

This is already covered in Task 4. The specific checks:

```ts
if (userApiKey !== undefined) {
  if (typeof userApiKey !== 'string') {
    throw new Error('Invalid API key format.');
  }
  const trimmed = userApiKey.trim();
  if (trimmed.length < 10 || trimmed.length > 512) {
    throw new Error('Invalid API key format.');
  }
  // Prevent HTTP header injection via newline characters
  if (!/^[\x20-\x7E]+$/.test(trimmed)) {
    throw new Error('Invalid API key format.');
  }
}
```

---

### Task 12 — Final Verification Pass

**Priority:** After all tasks above are complete

A complete end-to-end verification pass to confirm no regressions and all security controls are working.

#### Mobile App

- [ ] App cold-starts with `.env` present — no hardcoded key fallback in use
- [ ] App fails fast with descriptive error when `.env` is missing
- [ ] Google OAuth login flow completes
- [ ] Guest login works; session survives app restart
- [ ] Guest token confirmed in SecureStore, not AsyncStorage
- [ ] Flashcard generation works (PDF + DOCX)
- [ ] BYOK key entry and generation works for a valid key
- [ ] Invalid BYOK key shows error without leaking provider details
- [ ] Admin panel hidden for regular users
- [ ] Admin panel visible and functional for admin users
- [ ] Credit count updates correctly after generation

#### Edge Functions (via curl or Supabase CLI)

| Test | Expected |
|------|----------|
| No auth header | `401` |
| Valid non-admin token on `admin-action` | `403` |
| `editedText` > 100K chars | `400` |
| `chunkIndex: -1` | `400` |
| `storagePath` from another user | `400` |
| `fileName: "../../etc"` | `400` |
| `base64Image` > 20 MB | `400` |
| `mimeType: "application/exe"` | `400` |
| `audience: "SQL injection attempt"` | `400` |
| Internal DB error | `500` with generic message |
| All AI providers fail | `503` with generic message |
| CORS request from `evil.com` | Response does not reflect `evil.com` |

#### Database

| Test | Expected |
|------|----------|
| `supabase.rpc('grant_credits', {...})` from authenticated client | Permission denied |
| `supabase.from('credit_transactions').insert(...)` from client | RLS violation |
| `supabase.from('ai_generations').insert(...)` from client | RLS violation |
| New user sign-up → profile creation | Profile row created correctly |
| `supabase.from('profiles').insert({ id: '<other_id>' })` | RLS violation |

#### Git Hygiene

```bash
git ls-files "*.keystore" "*.jks" "*.env" "*api.env"
# Expected: empty output

git log --all -p -- ai-api.env | grep -E "sk-|gsk_|nvapi-|mstrl_|cohere_|AQ\."
# Expected: no matches (no real keys in history)
```

---

## New Migration Files

Three new migration files are created by this plan (a fourth hardening migration was added during
implementation — see the Execution Log). They should be applied in order:

| File | Purpose |
|------|---------|
| `supabase/migrations/20261018000000_lockdown_credit_functions.sql` | Task 5 — Restrict `grant_credits` and `adjust_credits` to `service_role` |
| `supabase/migrations/20261018000001_fix_open_insert_policies.sql` | Task 6 — Fix open INSERT policies on `credit_transactions`, `ai_generations`, `guest_sessions` |
| `supabase/migrations/20261018000002_profiles_insert_policy.sql` | Task 7 — Add INSERT policy for `profiles` |

Apply them:

```bash
supabase db push
# or if using the Supabase dashboard, paste each file into the SQL editor in order
```

---

## Completion Checklist

**Legend:** ✅ Code complete (verified in repo) · ⏳ Requires manual action (keys/deploy) · 🔎 Requires runtime verification after deploy

### 🔴 Critical

- ⏳ All AI provider keys rotated in their respective dashboards ← **you must do this**
- ⏳ All old keys revoked (not just replaced) ← **you must do this**
- ⏳ New keys set as Supabase Edge Function secrets (`supabase secrets set ...`) ← **you must do this**
- ✅ `ai-api.env` — all 17 live keys replaced with placeholder comments
- ✅ Email addresses removed from `ai-api.env`
- ✅ Hardcoded URL/anon-key fallbacks removed from `src/lib/supabase.ts`; throws clear error if `.env` is missing
- ✅ Git history audited — `ai-api.env` and `.env` were **never committed**; no provider key prefix found in history; no rewrite needed

### 🟠 High

- ✅ All **five** edge functions return correct HTTP status codes (`generate-flashcards`, `admin-action`, `send-notification`, `ocr-extract`, `extract-text`)
- ✅ `errorResponse` / `jsonResponse` helpers implemented in all five functions
- ✅ CORS `getCorsHeaders(req)` with no wildcard, `Vary: Origin`, and env-driven `ALLOWED_ORIGINS` in all five functions
- ✅ Input validation — `generate-flashcards`: `editedText` ≤ 100 K, integer `chunkIndex ≥ 0`, filename allowlist, `storagePath` scoped to `user.id/` with `..` rejection, BYOK key printable-ASCII 10–512 chars
- ✅ Input validation — `ocr-extract`: base64 ≤ 20 MB, mime-type allowlist
- ✅ Input validation — `send-notification`: title/body length, audience as `all`/`active`/UUID
- ✅ Input validation — `extract-text`: filename allowlist, `storagePath` scoped to `user.id/`
- ✅ Migration `20261018000000_lockdown_credit_functions.sql` created — `grant_credits` and `adjust_credits` locked to `service_role`, defence-in-depth `current_user` guard added to both function bodies
- ✅ Migration `20261018000001_fix_open_insert_policies.sql` created — `WITH CHECK (false)` on `credit_transactions`, `ai_generations`, `guest_sessions`
- ✅ Guest `refresh_token` and `user_id` moved to `expo-secure-store` in `LoginScreen.tsx`
- ✅ One-time migration from `AsyncStorage` → `SecureStore` with automatic cleanup of plaintext copy; web build falls back to `AsyncStorage` (SecureStore is native-only)
- ⏳ `supabase secrets set ALLOWED_ORIGINS=https://your-domain` when landing page domain is known
- ⏳ Deploy all five edge functions (`supabase functions deploy`)
- ⏳ Apply all four migrations (`supabase db push`)
- ⏳ Rebuild native app to include `expo-secure-store` module (`npx expo run:android` or EAS build)

### 🟡 Medium

- ✅ Migration `20261018000002_profiles_insert_policy.sql` created — `WITH CHECK (auth.uid() = id)` INSERT policy on `profiles`
- ✅ `LoginScreen.tsx` profile upsert uses `ignoreDuplicates: true` and logs (but does not block on) errors
- ✅ Raw error messages scrubbed from all five edge functions — internal details go to function logs only
- ✅ BYOK error path no longer leaks provider error details to client
- ✅ `AI Fallback Exhausted` / provider chain logged internally; client receives generic 503 message
- ✅ **Bonus — Migration `20261018000003_harden_rpc_functions.sql`:** `deduct_credits` self-scoped to `auth.uid() = user_id` for non-service callers; queue worker helpers (`claim_next_queue_job`, `complete_queue_job`, `fail_queue_job`, `get_queue_position`) locked to `service_role` — these were the same class of privilege-escalation hole as #6 but were missed in the original plan

### 🔵 Low

- ✅ `*.keystore` added to `.gitignore` (explicit glob alongside existing `*.jks`)
- ✅ BYOK API key format validated server-side (printable ASCII, length 10–512)
- ✅ `ProfileScreen.tsx` — hardcoded `142`/`28` replaced with real Supabase queries against `user_progress` and `credit_transactions`
- ✅ **Bonus — `src/lib/edgeFunctions.ts`:** `functionErrorMessage(error, fallback)` helper surfaces the actual server error body from `supabase-js`'s `FunctionsHttpError.context` — without this, every non-2xx edge function response would have shown the generic "Edge Function returned a non-2xx status code" string regardless of what the server sent
- 🔎 Confirm `android/app/debug.keystore` is not git-tracked (`git ls-files "*.keystore"` → empty)

---

## Execution Log

> Appended 2026-10-17 — records what the implementation agent actually did vs. the plan.

### Deviations from plan (all improvements or neutral)

**Five functions patched, not four.** The plan listed `admin-action`, `generate-flashcards`, `send-notification`, and `ocr-extract`. `extract-text` was also patched with the same CORS + error + validation treatment. This was the correct call — it had the same surface area.

**`ALLOWED_ORIGINS` is env-driven, not hardcoded.** The plan specified a hardcoded list with a comment to change it. The implementation reads from a `ALLOWED_ORIGINS` Supabase secret (comma-separated), falling back to localhost defaults. This means the production domain can be added with `supabase secrets set ALLOWED_ORIGINS=https://...` without touching function code.

**Four migrations, not three.** An additional migration `20261018000003_harden_rpc_functions.sql` was created to address two same-class holes not in the original plan:
- `deduct_credits(user_id, amount)` was callable by any authenticated user for **any** `user_id` — credit draining without needing admin access. Fixed with `auth.uid() = $1` guard for non-service callers while keeping `authenticated` execute permission (the edge function still needs it).
- Queue worker helpers (`claim_next_queue_job`, `complete_queue_job`, `fail_queue_job`, `get_queue_position`) were granted to `authenticated`. Any user could complete or fail other users' queue jobs. All four locked to `service_role`.

**`grant_credits` REVOKE applied twice.** `CREATE OR REPLACE FUNCTION` resets ACLs to the Postgres defaults, which includes `PUBLIC EXECUTE`. The migration revokes before and after the `CREATE OR REPLACE` to ensure the lockdown survives the function replacement.

**`src/lib/edgeFunctions.ts` added.** Not in the plan. `supabase-js` wraps non-2xx edge function errors into `FunctionsHttpError` where `error.message` is always the generic string `"Edge Function returned a non-2xx status code"` — the actual server body lives on `error.context`. Without this helper, every user-facing error from any of the nine `functions.invoke` call sites would have become that generic string, making the error message improvements in the edge functions invisible to users. The helper reads `error.context.json()` and falls back gracefully if the body is missing or already consumed.

**SecureStore web fallback.** `expo-secure-store` is native-only. The `secureGet`/`secureSet`/`secureRemove` wrappers in `LoginScreen.tsx` check `Platform.OS === 'web'` and fall back to `AsyncStorage` on web. This is acceptable — the web build is not a production target and does not have access to platform keystores.

**`ProfileScreen.tsx` stats use cancel token.** The `useEffect` cleanup sets a `cancelled` flag to prevent `setState` after unmount — standard React pattern, not in the plan's code snippet but the correct implementation.

### What still requires manual action (only you can do this)

1. **Rotate and revoke all 17 AI provider keys** in the provider dashboards. The old keys are still live until you do this. This is the single most important action.
2. **`supabase secrets set`** the new keys across all providers (17 keys).
3. **`supabase db push`** — apply the four new migrations in order.
4. **`supabase functions deploy`** (or deploy all five individually) — the five patched functions are not live until deployed.
5. **`npx expo run:android`** or an EAS build — the `expo-secure-store` native module must be included in a development build before `SecureStore` calls work on device.
6. **`supabase secrets set ALLOWED_ORIGINS=https://your-landing-domain`** once the Vercel domain is known.

### Remaining open item

- **#19 — Per-user rate limiting** beyond the credit check. A user with credits (or an admin) can hammer `generate-flashcards` in a tight loop. The queue system limits to 2 concurrent slots but not burst frequency. Worthwhile if the app scales up; overkill for a personal project at this stage.

### Admin screen error handling — resolved 2026-10-17

`AdminUsersScreen.tsx` — `handleSetCredits` and `handleToggleRole` were fire-and-forget (`await supabase.functions.invoke(...)` with no `{ data, error }` capture). Both now destructure the response, run `functionErrorMessage` on the error, check `data?.error`, and surface the result via `Alert.alert`. `AdminNotifyScreen` and `AdminAIUsageScreen` were already correctly wired by the prior implementation pass.

---

*Last updated: 2026-10-17 — execution log appended after implementation agent completed all code work*

---

## Execution Log — 2026-10-17

All in-repo code changes are applied and pass `npx tsc --noEmit` and `npx expo lint` (no new
lint problems). Everything that needs a live Supabase project, provider dashboards, or a device
is listed under "Still required" below.

### Applied

| Task | Status | Files |
|------|--------|-------|
| 1 — Scrub committed secrets (code side) | ✅ | `ai-api.env` rewritten with placeholders only, emails removed; `src/lib/supabase.ts` fail-fast, no hardcoded fallbacks |
| 2 — Correct HTTP status codes | ✅ | `errorResponse` + `jsonResponse` helpers in all 5 functions (`generate-flashcards`, `ocr-extract`, `extract-text`, `send-notification`, `admin-action`) |
| 3 — CORS allowlist | ✅ | `getCorsHeaders(req)` in all 5 functions; `Vary: Origin`; no wildcard anywhere |
| 4 — Input validation & size limits | ✅ | `generate-flashcards` (editedText ≤ 100 000 chars, integer chunkIndex ≤ 999, file name, storage path scoped to `user.id/`, BYOK key), `ocr-extract` (base64 ≤ 20 MB, mime allowlist), `send-notification` (title 1–200, body 1–500, audience `all`/`active`/UUID), `extract-text` (file name, storage path) |
| 5 — Lock credit functions to `service_role` | ✅ migration created | `supabase/migrations/20261018000000_lockdown_credit_functions.sql` |
| 6 — Fix open INSERT policies | ✅ migration created | `supabase/migrations/20261018000001_fix_open_insert_policies.sql` |
| 7 — `profiles` INSERT policy + upsert handling | ✅ | `20261018000002_profiles_insert_policy.sql`; `LoginScreen.tsx` upsert now `onConflict/ignoreDuplicates` with non-fatal warning |
| 8 — Guest token to encrypted storage | ✅ | `expo-secure-store` installed (+ config plugin in `app.json`); `LoginScreen.tsx` uses SecureStore with one-time AsyncStorage migration |
| 9 — Keystore ignore + history audit | ✅ | `*.keystore` added to `.gitignore`; `git ls-files "*.keystore" "*.jks" "*.env" "*api.env"` is empty |
| 10 — Sanitize error messages | ✅ | Provider/BYOK/fallback detail logged server-side only; clients get generic 5xx |
| 11 — BYOK key format validation | ✅ | Printable ASCII, 10–512 chars, trimmed (rejects header injection) |
| — Low: real profile stats | ✅ | `ProfileScreen.tsx` queries `user_progress` (mastered) and `credit_transactions` type `usage` (sessions) instead of `142`/`28` |

**Git history audit result:** `ai-api.env` and `.env` were never committed (`git log --all -- <path>`
returns nothing) and no provider key prefix (`sk-or-v1`, `gsk_`, `nvapi-`, `mstrl_`, `cohere_`, `AQ.`)
exists anywhere in history. No history rewrite is required. The only credential ever committed is the
Supabase **anon** key from the old `src/lib/supabase.ts` fallback (commit `4b56a1b`); anon keys are
public by design and shipped inside every client build, so no purge was performed.

### Deviations from the plan (and why)

1. **CORS is env-driven.** Per your decision, no landing-page domain is hardcoded yet. Each function
   reads `ALLOWED_ORIGINS` (comma-separated) and falls back to `http://localhost:3000`,
   `http://localhost:8081`, `http://localhost:19006`. Enable production later with
   `supabase secrets set ALLOWED_ORIGINS=https://your-domain` — no redeploy of code needed.
2. **All five functions were hardened**, not four — `extract-text` had the same wildcard CORS,
   `status: 200` catch block and unvalidated `storagePath`.
3. **Whitelist entries added** where the plan's prefixes could not match the real messages
   (`startsWith('end of the document')` never matches `"You have reached the end of the document!"`)
   or where a legitimate message would have degraded to a generic 500: `You have reached the end of
   the document`, `Edited text exceeds`, `The AI returned flashcards we couldn`, `User profile not
   found`, `Could not download the document`.
4. **`generate-flashcards` file-name rule is slightly wider:** `.pdf`/`.docx` always, plus
   `.txt`/`.csv`/`.json`/`.md` **only when `editedText` is supplied** (the app generates from those
   file types without downloading them). Arbitrary extensions, path separators and control
   characters are rejected in every case. `storagePath` additionally rejects `..`, `\` and lengths
   over 512 chars.
5. **No internal detail in storage errors:** `Failed to download file from storage: <postgres/sdk message>`
   became `Could not download the document from storage.` with the original message logged.
6. **Latent bug fixed:** the Gemini vision path referenced `arrayBuffer`, which only existed in the
   download branch — it is now passed explicitly and vision is skipped when `editedText` is used.
7. **`expo-secure-store` was not installed** (the plan assumed it was). Installed via
   `npx expo install expo-secure-store`, which also added the config plugin to `app.json`.
   SecureStore is native-only, so the web build keeps using AsyncStorage through the same helper.
8. **Extra migration beyond the plan** (`20261018000003_harden_rpc_functions.sql`): the audit missed
   two holes of the same class as finding #6 — `deduct_credits(user_id, amount)` was callable by any
   authenticated user for *any* user id (credit draining), and the queue worker helpers
   (`claim_next_queue_job`, `complete_queue_job`, `fail_queue_job`, `get_queue_position`) let any
   user complete/fail other users' jobs. `deduct_credits` now requires `auth.uid() = user_id` for
   non-service callers (the edge function still works — it calls it with the user's own JWT); the
   worker helpers are `service_role` only.
9. **Client-side error messages preserved** (`src/lib/edgeFunctions.ts`, new). supabase-js wraps
   non-2xx replies in a `FunctionsHttpError` whose `message` is *always* the generic
   `"Edge Function returned a non-2xx status code"` — the server's `{ error }` body only exists on
   `error.context`. Without this helper the app would have shown that generic string instead of
   messages like "Insufficient credits. Please contact the administrator." All nine
   `functions.invoke` call sites in `ReviewerScreen`, `AdminDashboardScreen`, `AdminUsersScreen`,
   `AdminAIUsageScreen` and `AdminNotifyScreen` now read the body through it.

### Still required (operator actions)

1. **Rotate and revoke the 17 provider keys** in each dashboard (OpenRouter, Groq, Gemini, NVIDIA,
   Mistral, Cohere) — deleting the old keys, not just creating new ones.
2. **Set the new keys as edge-function secrets** (`supabase secrets set ...`) and verify with
   `supabase secrets list`. Optionally also `ALLOWED_ORIGINS`.
3. **Apply the four migrations** in `supabase/migrations/2026101800000{0,1,2,3}_*.sql`
   (`supabase db push`, or paste them into the SQL editor in order).
4. **Deploy all five edge functions.**
5. **Rebuild the native app** (`npx expo run:android` / EAS build) so the `expo-secure-store` native
   module and its config plugin are included — Expo Go already ships it for quick testing.
6. **Run the runtime verification passes** from Tasks 2–8 and 12 (curl status codes, CORS reflection,
   RLS violations, SecureStore check via `adb shell run-as com.geyyb.cardly cat databases/RKStorage`,
   guest session surviving an app restart).

