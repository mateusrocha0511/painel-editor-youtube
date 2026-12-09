-- Execute este SQL no Supabase (SQL Editor -> New query -> Run)
-- Cria a tabela organizer_state (acessível APENAS pelo Admin mateusmdk925@gmail.com)
CREATE TABLE IF NOT EXISTS public.organizer_state (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.organizer_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_only_state" ON public.organizer_state;
CREATE POLICY "admin_only_state" ON public.organizer_state
  FOR ALL TO authenticated
  USING ((auth.jwt() ->> 'email') = 'mateusmdk925@gmail.com')
  WITH CHECK ((auth.jwt() ->> 'email') = 'mateusmdk925@gmail.com');
