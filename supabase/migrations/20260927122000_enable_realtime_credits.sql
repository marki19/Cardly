DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'admin_credits'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_credits;
  END IF;
  
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'daily_credit_usage'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_credit_usage;
  END IF;
END $$;
