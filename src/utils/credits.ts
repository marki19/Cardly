const DEFAULT_DAILY_ALLOWANCE_CENTS = 1000; // $10.00/day logged-in fallback
const DEFAULT_GUEST_DAILY_ALLOWANCE_CENTS = 100; // $1.00/day guest fallback
const MIN_GENERATION_CENTS = 25; // $0.25 minimum
const VISION_SURCHARGE_CENTS = 50; // +$0.50 for Vision PDF
const CENTS_PER_TOKEN = 0.05; // $0.50 per 1,000 tokens
const CHUNK_CHAR_LIMIT = 15000;

export function formatDollars(cents: number | null | undefined): string {
  const safe = typeof cents === 'number' && Number.isFinite(cents) ? Math.max(0, cents) : 0;
  return `$${(safe / 100).toFixed(2)}`;
}

export function estimateTokensFromChars(charCount: number): number {
  const bounded = Math.max(0, Math.min(charCount, CHUNK_CHAR_LIMIT));
  return Math.ceil(bounded / 4);
}

export function estimateGenerationCostCents(charCount: number, includeVision = false): number {
  const tokens = estimateTokensFromChars(charCount);
  const base = Math.max(MIN_GENERATION_CENTS, Math.ceil(tokens * CENTS_PER_TOKEN));
  return base + (includeVision ? VISION_SURCHARGE_CENTS : 0);
}

export async function fetchDailyAllowanceCents(supabaseClient: any, isGuest = false): Promise<number> {
  const key = isGuest ? 'guest_daily_allowance_cents' : 'daily_allowance_cents';
  const fallback = isGuest ? DEFAULT_GUEST_DAILY_ALLOWANCE_CENTS : DEFAULT_DAILY_ALLOWANCE_CENTS;
  try {
    const { data } = await supabaseClient
      .from('app_config')
      .select('value_int')
      .eq('key', key)
      .maybeSingle();
    if (typeof data?.value_int === 'number' && data.value_int > 0) {
      return data.value_int;
    }
  } catch {
    // Fallback when offline
  }
  return fallback;
}
