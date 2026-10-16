# Supabase Migration Guidelines

When writing or modifying Supabase SQL migrations, you must adhere to the following invariants:

## 1. Absolute Idempotency
Every `CREATE POLICY` statement **must** be immediately preceded by its corresponding `DROP POLICY IF EXISTS` statement to ensure the migration is safe to rerun without throwing `SQLSTATE 42710`.
- **Wrong:** `CREATE POLICY "View own profile" ON profiles...`
- **Right:** 
  `DROP POLICY IF EXISTS "View own profile" ON profiles;`
  `CREATE POLICY "View own profile" ON profiles...`

## 2. Service Role Policies
- Do **NOT** create policies for the service role (e.g., `Service role full access`) unless explicitly required by a webhook/edge function pattern that drops privileges.
- Supabase's `service_role` automatically bypasses RLS.
- If you absolutely must create a policy for a specific role, ensure it includes the `TO <role>` clause (e.g., `TO service_role`). Using `USING (true)` without a `TO` clause applies the policy to `PUBLIC`, creating a severe security vulnerability.

## 3. Schema Verification
Before referencing columns in a policy (e.g., `auth.uid() = sender_id`), verify that the column actually exists on the target table. Do not assume columns exist based on their presence in related tables (e.g., confusing `messages` columns with `conversations` columns).
