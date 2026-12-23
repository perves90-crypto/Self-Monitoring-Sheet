-- Harden AI notification audit trigger functions.
-- These functions are invoked by their attached triggers; application roles
-- must not be able to call them directly.
revoke all on function public.ai_notification_audit_recipient_change()
  from public, anon, authenticated;

revoke all on function public.ai_notification_audit_comment_insert()
  from public, anon, authenticated;

revoke all on function public.ai_notification_audit_create()
  from public, anon, authenticated;
