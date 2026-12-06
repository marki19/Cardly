-- Allow 'shared_folder' attachments in messages and track cross-user R2 share grants
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_attachment_type_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_attachment_type_check
  CHECK (attachment_type IN ('none', 'reviewer_file', 'shared_folder'));

CREATE TABLE IF NOT EXISTS public.shared_r2_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (recipient_id, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_shared_r2_assets_recipient_path
  ON public.shared_r2_assets (recipient_id, storage_path);

ALTER TABLE public.shared_r2_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Senders insert shared_r2_assets" ON public.shared_r2_assets;
CREATE POLICY "Senders insert shared_r2_assets"
  ON public.shared_r2_assets FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "Participants view shared_r2_assets" ON public.shared_r2_assets;
CREATE POLICY "Participants view shared_r2_assets"
  ON public.shared_r2_assets FOR SELECT
  TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = recipient_id);
