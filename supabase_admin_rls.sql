-- Execute este SQL no Supabase (SQL Editor -> New query -> Run) para liberar criação/exclusão apenas para o Admin
DROP POLICY IF EXISTS "admin_insert" ON public.editor_videos;
CREATE POLICY "admin_insert" ON public.editor_videos
  FOR INSERT TO authenticated
  WITH CHECK ((auth.jwt() ->> 'email') = 'mateusmdk925@gmail.com');

DROP POLICY IF EXISTS "admin_delete" ON public.editor_videos;
CREATE POLICY "admin_delete" ON public.editor_videos
  FOR DELETE TO authenticated
  USING ((auth.jwt() ->> 'email') = 'mateusmdk925@gmail.com');
