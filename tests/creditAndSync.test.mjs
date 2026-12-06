import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { formatDollars, estimateGenerationCostCents } from '../src/utils/credits.ts';
import { isTypedAnswerCorrect, sanitizeFlashcards } from '../src/utils/flashcardSanitize.ts';

const root = path.resolve(import.meta.dirname, '..');

test('DB-driven $50/day app_config migration and 40 MB PDF server parse guard', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261206000003_50_dollar_config_and_pdf_cap.sql'),
    'utf8'
  );
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.app_config/i);
  assert.match(sql, /'daily_allowance_cents',\s*5000/i);
  assert.match(sql, /FROM public\.app_config/i);
  assert.match(sql, /FOR UPDATE/i);

  const r2 = fs.readFileSync(
    path.join(root, 'supabase/functions/_shared/r2.ts'),
    'utf8'
  );
  assert.match(r2, /DEFAULT_MAX_SERVER_PARSE_BYTES\s*=\s*40\s*\*\s*1024\s*\*\s*1024/);
  assert.match(r2, /content-length/);
});

test('tiered $10 logged-in / $1 guest daily allowance resets at 00:00 UTC and drops generation cooldown', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261206000007_remove_cooldown_10_user_1_guest.sql'),
    'utf8'
  );
  assert.match(sql, /DROP TABLE IF EXISTS public\.generation_rate_limits/i);
  assert.match(sql, /'daily_allowance_cents',\s*1000/i);
  assert.match(sql, /'guest_daily_allowance_cents',\s*100/i);
  assert.match(sql, /AT TIME ZONE 'UTC'/i);
  assert.match(sql, /is_anonymous/i);
});

test('P0 shared_r2_assets trigger, guest $1 insert trigger, 15m presign, and auto_cleanup_queue lockdown', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261206000008_security_and_cleanup_fixes.sql'),
    'utf8'
  );
  assert.match(sql, /CREATE TRIGGER validate_shared_r2_grant/i);
  assert.match(sql, /CREATE TRIGGER set_initial_profile_allowance/i);
  assert.match(sql, /DROP FUNCTION IF EXISTS public\.refund_credit\(UUID\)/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.auto_cleanup_queue\(\)/i);

  const r2Fn = fs.readFileSync(
    path.join(root, 'supabase/functions/r2-storage/index.ts'),
    'utf8'
  );
  assert.match(r2Fn, /expiresInSeconds:\s*15\s*\*\s*60/);
});

test('typed answer grading allows case/space/hyphen differences but rejects misspellings', () => {
  const card = {
    correct_answer: 'Non-repudiation',
    accepted_answers: ['Nonrepudiation', 'MitM'],
  };
  assert.equal(isTypedAnswerCorrect('non repudiation', card), true);
  assert.equal(isTypedAnswerCorrect('NONREPUDIATION', card), true);
  assert.equal(isTypedAnswerCorrect('  m i t m  ', card), true);
  assert.equal(isTypedAnswerCorrect('nonrepudiaton', card), false); // misspelled!
  assert.equal(isTypedAnswerCorrect('', card), false);

  const sanitized = sanitizeFlashcards([
    {
      type: 'fill_blank',
      question: 'Digital signatures prove ______.',
      correct_answer: 'Non-repudiation',
      accepted_answers: ['Nonrepudiation'],
    },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].type, 'fill_blank');
});

test('dollar formatting and per-token file cost estimator calculate expected cents', () => {
  assert.equal(formatDollars(10000), '$100.00');
  assert.equal(formatDollars(25), '$0.25');
  assert.equal(estimateGenerationCostCents(400), 25); // minimum $0.25
  assert.equal(estimateGenerationCostCents(8000), 100); // 2000 tokens * 0.05 = 100 cents ($1.00)
  assert.equal(estimateGenerationCostCents(8000, true), 150); // +$0.50 Vision PDF
});

test('generate-flashcards reserves credits before server AI, skips for BYOK, and refunds on failure', () => {
  const fn = fs.readFileSync(
    path.join(root, 'supabase/functions/generate-flashcards/index.ts'),
    'utf8'
  );
  assert.match(fn, /if \(!isAdmin && !usingByok\)/);
  assert.match(fn, /(supabase|adminService)\.rpc\('deduct_credits'/);
  assert.match(fn, /if \(creditsReserved\)\s*\{\s*await refundCredit\(user\.id,\s*costCents\)/);
  assert.match(fn, /BYOK_INVALID_KEY/);
  assert.match(fn, /BYOK_INSUFFICIENT_CREDITS/);
  assert.match(fn, /BYOK_BAD_REQUEST/);
  assert.match(fn, /canFallbackToDaily:\s*true/);
});

test('user_workspace migration enables RLS and scopes access to auth.uid()', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261205000000_user_workspace_sync.sql'),
    'utf8'
  );
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /USING \(auth\.uid\(\) = user_id\)/i);
  assert.match(sql, /WITH CHECK \(auth\.uid\(\) = user_id\)/i);
});

test('logger suppresses console output when __DEV__ is false', async () => {
  globalThis.__DEV__ = false;
  const origError = console.error;
  let called = false;
  console.error = () => {
    called = true;
  };
  try {
    const { logger } = await import('../src/utils/logger.ts');
    logger.error('secret-r2-xml');
    assert.equal(called, false);
  } finally {
    console.error = origError;
  }
});

test('isNewerVersion compares semver tags accurately', () => {
  const fnMatch = fs
    .readFileSync(path.join(root, 'src/utils/updateChecker.ts'), 'utf8')
    .match(/export function isNewerVersion[\s\S]*?return false;\n\}/);
  assert.ok(fnMatch, 'isNewerVersion must exist');
  const fnSrc = fnMatch[0]
    .replace('export function isNewerVersion(latestTag: string, currentVersion: string): boolean', 'function isNewerVersion(latestTag, currentVersion)')
    .replace('const parse = (v: string) =>', 'const parse = (v) =>');
  const isNewerVersion = new Function(fnSrc + '\nreturn isNewerVersion;')();
  assert.equal(isNewerVersion('v1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('v1.2.0', '1.1.9'), true);
  assert.equal(isNewerVersion('v1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('v0.9.9', '1.0.0'), false);
});
