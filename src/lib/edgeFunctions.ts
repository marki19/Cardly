/**
 * Edge functions answer failures with a JSON body ({ error: "..." }) and a
 * non-2xx status. supabase-js throws a FunctionsHttpError whose `message` is
 * always the generic string "Edge Function returned a non-2xx status code" —
 * the real message only lives in the parsed response on `error.context`.
 *
 * Use this helper to surface the server's user-facing message, falling back to
 * a caller-supplied string when the body is missing or unreadable.
 */
export async function functionErrorMessage(
  error: unknown,
  fallback: string
): Promise<string> {
  const context = (error as { context?: Response } | null)?.context;
  if (context && typeof context.json === 'function') {
    try {
      const body = await context.json();
      if (body && typeof body.error === 'string' && body.error) {
        return body.error;
      }
    } catch {
      // Body was already consumed or is not JSON — fall through.
    }
  }

  const message = error instanceof Error ? error.message : '';
  const GENERIC_HTTP_ERROR = 'Edge Function returned a non-2xx status code';
  return message && message !== GENERIC_HTTP_ERROR ? message : fallback;
}
