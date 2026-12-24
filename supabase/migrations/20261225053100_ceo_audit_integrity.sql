-- Restrict employee activity history at the database boundary.
-- All non-trigger activity writers are already SECURITY DEFINER RPCs
-- with a fixed empty search_path. The trigger records auth.uid() itself.
alter policy activity_logs_admin_select on public.activity_logs
  to authenticated using (private.is_vexora_ceo());

alter function public.capture_vexora_activity() security definer;
alter function public.capture_vexora_activity() set search_path = '';
revoke execute on function public.capture_vexora_activity() from public, anon, authenticated;

-- Existing attached triggers continue to execute as their definer.
-- Prevent client-generated, backdated or otherwise fabricated audit events.
revoke insert, update, delete on public.activity_logs from public, anon, authenticated;
