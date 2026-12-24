-- Phase 30F: isolated notification RPC tenant-membership contract.
-- Synthetic PostgreSQL fixtures only; never connects to Supabase or production data.
\set ON_ERROR_STOP on

CREATE ROLE p30f_client NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.user_concern_memberships(
  user_id uuid NOT NULL, company_id uuid NOT NULL, concern_id uuid NOT NULL, is_active boolean NOT NULL,
  PRIMARY KEY(user_id,company_id,concern_id)
);
CREATE TABLE public.ai_notifications(
  id uuid PRIMARY KEY, company_id uuid NOT NULL, concern_id uuid NOT NULL
);
CREATE TABLE public.ai_notification_recipients(
  id uuid PRIMARY KEY, notification_id uuid NOT NULL REFERENCES public.ai_notifications(id),
  user_id uuid NOT NULL, recipient_role text NOT NULL, status text NOT NULL,
  read_at timestamptz, acknowledged_at timestamptz,
  followup_required boolean NOT NULL DEFAULT false, followup_requested_at timestamptz,
  followup_due_at timestamptz, followup_parent_recipient_id uuid,
  sound_enabled boolean NOT NULL DEFAULT false, next_reminder_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.ai_notification_comments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid NOT NULL,
  recipient_id uuid NOT NULL, user_id uuid NOT NULL, action_type text NOT NULL,
  comment text NOT NULL, next_followup_at timestamptz
);
CREATE TABLE public.ai_notification_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid NOT NULL,
  recipient_id uuid NOT NULL, actor_user_id uuid NOT NULL, event_type text NOT NULL,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE public.user_scope_assignments(
  user_id uuid NOT NULL, role text NOT NULL, org_unit_id uuid, is_active boolean NOT NULL
);
CREATE FUNCTION public.org_unit_is_descendant(uuid,uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT true $$;

\ir ../migrations/20261224150000_phase30f_notification_tenant_membership_guards.sql

GRANT USAGE ON SCHEMA public,auth TO p30f_client;
GRANT EXECUTE ON FUNCTION auth.uid() TO p30f_client;
GRANT EXECUTE ON FUNCTION public.notification_mark_read(uuid) TO p30f_client;
GRANT EXECUTE ON FUNCTION public.notification_submit_comment(uuid,text,text,timestamptz) TO p30f_client;
GRANT EXECUTE ON FUNCTION public.notification_send_followup(uuid,text,timestamptz) TO p30f_client;
-- The harness client verifies the comment side effect after invoking the SECURITY DEFINER RPC.
GRANT SELECT ON public.ai_notification_comments TO p30f_client;
GRANT SELECT ON public.ai_notification_recipients TO p30f_client;

INSERT INTO public.ai_notifications VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa','aaaa0000-0000-4000-8000-aaaaaaaaaaaa');
INSERT INTO public.user_concern_memberships VALUES
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa','aaaa0000-0000-4000-8000-aaaaaaaaaaaa',true),
 ('10000000-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa','aaaa0000-0000-4000-8000-aaaaaaaaaaaa',true),
 ('10000000-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa','aaaa0000-0000-4000-8000-aaaaaaaaaaaa',false),
 ('10000000-0000-4000-8000-000000000004','bbbbbbbb-0000-4000-8000-bbbbbbbbbbbb','bbbb0000-0000-4000-8000-bbbbbbbbbbbb',true);
INSERT INTO public.ai_notification_recipients(id,notification_id,user_id,recipient_role,status) VALUES
 ('20000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000001','asm','unread'),
 ('20000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000002','so','unread'),
 ('20000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000003','so','unread'),
 ('20000000-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','10000000-0000-4000-8000-000000000004','so','unread');
INSERT INTO public.user_scope_assignments VALUES
 ('10000000-0000-4000-8000-000000000001','asm','cccc0000-0000-4000-8000-cccccccccccc',true),
 ('10000000-0000-4000-8000-000000000002','so','dddd0000-0000-4000-8000-dddddddddddd',true),
 ('10000000-0000-4000-8000-000000000003','so','eeee0000-0000-4000-8000-eeeeeeeeeeee',true),
 ('10000000-0000-4000-8000-000000000004','so','ffffffff-0000-4000-8000-ffffffffffff',true);

SET ROLE p30f_client;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
DO $test$
BEGIN
  IF public.notification_mark_read('20000000-0000-4000-8000-000000000002')->>'status' <> 'read_comment_pending' THEN
    RAISE EXCEPTION 'Active member could not mark own notification read';
  END IF;
  PERFORM public.notification_submit_comment('20000000-0000-4000-8000-000000000002','completed','Work completed',NULL);
  IF NOT EXISTS(SELECT 1 FROM public.ai_notification_comments WHERE recipient_id='20000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'Active member comment was not saved';
  END IF;
  BEGIN
    PERFORM public.notification_mark_read('20000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Recipient ownership check failed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Recipient ownership check failed' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: recipient ownership enforced';
  END;
END
$test$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',false);
DO $test$
BEGIN
  BEGIN
    PERFORM public.notification_mark_read('20000000-0000-4000-8000-000000000003');
    RAISE EXCEPTION 'Inactive tenant member unexpectedly marked notification read';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Inactive tenant member unexpectedly marked notification read' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: inactive tenant membership denied read';
  END;
  BEGIN
    PERFORM public.notification_submit_comment('20000000-0000-4000-8000-000000000003','done','Blocked',NULL);
    RAISE EXCEPTION 'Inactive tenant member unexpectedly submitted comment';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Inactive tenant member unexpectedly submitted comment' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: inactive tenant membership denied comment';
  END;
END
$test$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
DO $test$
BEGIN
  BEGIN
    PERFORM public.notification_mark_read('20000000-0000-4000-8000-000000000004');
    RAISE EXCEPTION 'Wrong-tenant member unexpectedly marked notification read';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Wrong-tenant member unexpectedly marked notification read' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: wrong-tenant membership denied';
  END;
END
$test$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
DO $test$
DECLARE targets integer;
BEGIN
  targets:=public.notification_send_followup('20000000-0000-4000-8000-000000000001','Please complete this action',now()+interval '1 hour');
  IF targets<>1 THEN RAISE EXCEPTION 'Expected exactly one active same-tenant subordinate, got %',targets; END IF;
  IF (SELECT followup_required FROM public.ai_notification_recipients WHERE id='20000000-0000-4000-8000-000000000002') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Active subordinate did not receive follow-up';
  END IF;
  IF (SELECT followup_required FROM public.ai_notification_recipients WHERE id='20000000-0000-4000-8000-000000000003') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Inactive subordinate received follow-up';
  END IF;
  IF (SELECT followup_required FROM public.ai_notification_recipients WHERE id='20000000-0000-4000-8000-000000000004') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Cross-tenant subordinate received follow-up';
  END IF;
END
$test$;
RESET ROLE;

\echo 'PASS: Phase 30F notification recipient ownership, active tenant membership, and follow-up target isolation contract'
