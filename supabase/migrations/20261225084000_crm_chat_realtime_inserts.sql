-- Only the chat table is added; its existing participant SELECT RLS remains in force.
-- Realtime clients subscribe to INSERT only. Default replica identity keeps deleted message bodies out of delete payloads.
alter publication supabase_realtime add table public.crm_chat_messages;
