-- Execute este SQL uma única vez no Supabase (SQL Editor -> New query -> Run)
CREATE TABLE IF NOT EXISTS public.editor_videos (
  id TEXT PRIMARY KEY,
  channel_name TEXT NOT NULL,
  channel_language TEXT DEFAULT '',
  title TEXT NOT NULL,
  script TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'editing',
  priority TEXT DEFAULT 'normal',
  deadline TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  editor_comment TEXT DEFAULT '',
  audio_url TEXT DEFAULT '',
  materials_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.editor_videos ENABLE ROW LEVEL SECURITY;

-- Somente usuários autenticados (seu editor logado) podem ver e atualizar status/comentários
DROP POLICY IF EXISTS "editor_read" ON public.editor_videos;
CREATE POLICY "editor_read" ON public.editor_videos
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "editor_update" ON public.editor_videos;
CREATE POLICY "editor_update" ON public.editor_videos
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
