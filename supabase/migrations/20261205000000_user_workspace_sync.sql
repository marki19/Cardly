-- Cross-device workspace sync for folders and file metadata
CREATE TABLE IF NOT EXISTS public.user_workspace (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  folders JSONB NOT NULL DEFAULT '[]'::jsonb,
  files_by_folder JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_workspace ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own workspace" ON public.user_workspace;
CREATE POLICY "Users manage own workspace"
  ON public.user_workspace
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
