ALTER TABLE public.generation_queue
ADD COLUMN IF NOT EXISTS retry_count integer DEFAULT 0;
