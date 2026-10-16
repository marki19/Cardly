-- =============================================
-- ROW LEVEL SECURITY (RLS) FOR ALL CORE TABLES
-- =============================================

-- 1. profiles table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own profile" ON public.profiles;
CREATE POLICY "Users view own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Service role full access profiles" ON public.profiles;

-- 2. documents table
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own documents" ON public.documents;
CREATE POLICY "Users view own documents"
  ON public.documents FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own documents" ON public.documents;
CREATE POLICY "Users insert own documents"
  ON public.documents FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own documents" ON public.documents;
CREATE POLICY "Users update own documents"
  ON public.documents FOR UPDATE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role full access documents" ON public.documents;

-- 3. folders table
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own folders" ON public.folders;
CREATE POLICY "Users view own folders"
  ON public.folders FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own folders" ON public.folders;
CREATE POLICY "Users insert own folders"
  ON public.folders FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role full access folders" ON public.folders;

-- 4. study_sets table
ALTER TABLE public.study_sets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own study_sets" ON public.study_sets;
CREATE POLICY "Users view own study_sets"
  ON public.study_sets FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own study_sets" ON public.study_sets;
CREATE POLICY "Users insert own study_sets"
  ON public.study_sets FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role full access study_sets" ON public.study_sets;

-- 5. flashcards table
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own flashcards" ON public.flashcards;
CREATE POLICY "Users view own flashcards"
  ON public.flashcards FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.study_sets WHERE id = study_set_id AND user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users insert own flashcards" ON public.flashcards;
CREATE POLICY "Users insert own flashcards"
  ON public.flashcards FOR INSERT
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.study_sets WHERE id = study_set_id AND user_id = auth.uid())
  );

-- 6. user_progress table
ALTER TABLE public.user_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own progress" ON public.user_progress;
CREATE POLICY "Users view own progress"
  ON public.user_progress FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role full access user_progress" ON public.user_progress;

-- 7. generation_queue table
ALTER TABLE public.generation_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own queue" ON public.generation_queue;
CREATE POLICY "Users view own queue"
  ON public.generation_queue FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own queue status" ON public.generation_queue;
CREATE POLICY "Users update own queue status"
  ON public.generation_queue FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admin manage queue" ON public.generation_queue;
CREATE POLICY "Admin manage queue"
  ON public.generation_queue FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE is_admin = true AND id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.profiles WHERE is_admin = true AND id = auth.uid())
  );

-- 8. friends table
ALTER TABLE public.friends ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own friends" ON public.friends;
DROP POLICY IF EXISTS "Users can view their own friends" ON public.friends;
CREATE POLICY "Users view own friends"
  ON public.friends FOR SELECT
  USING (auth.uid() = user_id1 OR auth.uid() = user_id2);

-- 9. friend_requests table
ALTER TABLE public.friend_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own requests" ON public.friend_requests;
DROP POLICY IF EXISTS "Users can view their requests" ON public.friend_requests;
DROP POLICY IF EXISTS "Users can create requests" ON public.friend_requests;
DROP POLICY IF EXISTS "Receivers can update requests" ON public.friend_requests;
CREATE POLICY "Users manage own requests"
  ON public.friend_requests FOR ALL
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = sender_id OR auth.uid() = receiver_id);

-- 10. conversations table
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own conversations" ON public.conversations;
DROP POLICY IF EXISTS "Users can view their conversations" ON public.conversations;
DROP POLICY IF EXISTS "Users can create conversations" ON public.conversations;
CREATE POLICY "Users view own conversations"
  ON public.conversations FOR SELECT
  USING (auth.uid() = user1_id OR auth.uid() = user2_id);

-- 11. messages table
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own messages" ON public.messages;
DROP POLICY IF EXISTS "Users can view messages in their conversations" ON public.messages;
DROP POLICY IF EXISTS "Users can insert messages to their conversations" ON public.messages;
CREATE POLICY "Users view own messages"
  ON public.messages FOR SELECT
  USING (
    auth.uid() = sender_id
    OR EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
      AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users insert own messages" ON public.messages;
CREATE POLICY "Users insert own messages"
  ON public.messages FOR INSERT
  WITH CHECK (auth.uid() = sender_id);

-- 12. admin_credits — kept for backward compatibility if still referenced
-- Drop if no longer needed: DROP TABLE IF EXISTS public.admin_credits CASCADE;

-- =============================================
-- Index additions for performance
-- =============================================

-- Profiles indexes (guest_id and role removed as columns don't exist in current schema)

-- Documents indexes
CREATE INDEX IF NOT EXISTS idx_documents_folder_id ON public.documents(folder_id);

-- Folders indexes
CREATE INDEX IF NOT EXISTS idx_folders_user_id ON public.folders(user_id);

-- Study sets indexes
CREATE INDEX IF NOT EXISTS idx_study_sets_user_id ON public.study_sets(user_id);
CREATE INDEX IF NOT EXISTS idx_study_sets_document_id ON public.study_sets(document_id);

-- Flashcards indexes
CREATE INDEX IF NOT EXISTS idx_flashcards_study_set_id ON public.flashcards(study_set_id);

-- User progress indexes
CREATE INDEX IF NOT EXISTS idx_user_progress_user_id ON public.user_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_user_progress_flashcard_id ON public.user_progress(flashcard_id);

-- Generation queue indexes
CREATE INDEX IF NOT EXISTS idx_generation_queue_user_id ON public.generation_queue(user_id);
CREATE INDEX IF NOT EXISTS idx_generation_queue_status ON public.generation_queue(status, created_at DESC);

-- Friends indexes
CREATE INDEX IF NOT EXISTS idx_friends_user_id1 ON public.friends(user_id1);
CREATE INDEX IF NOT EXISTS idx_friends_user_id2 ON public.friends(user_id2);

-- Friend requests indexes
CREATE INDEX IF NOT EXISTS idx_friend_requests_sender_id ON public.friend_requests(sender_id);
CREATE INDEX IF NOT EXISTS idx_friend_requests_receiver_id ON public.friend_requests(receiver_id);

-- Profiles