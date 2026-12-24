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

CREATE FUNCTION public.notification_mark_read(p_recipient_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $fn$
DECLARE recipient_row public.ai_notification_recipients%rowtype; target_company_id uuid; target_concern_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT r,n.company_id,n.concern_id INTO recipient_row,target_company_id,target_concern_id
  FROM public.ai_notification_recipients r JOIN public.ai_notifications n ON n.id=r.notification_id
  WHERE r.id=p_recipient_id AND r.user_id=auth.uid() FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Notification recipient not found'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_concern_memberships m WHERE m.user_id=auth.uid()
    AND m.company_id=target_company_id AND m.concern_id=target_concern_id AND m.is_active) THEN
    RAISE EXCEPTION 'Active tenant membership required';
  END IF;
  IF recipient_row.status='unread' THEN
    UPDATE public.ai_notification_recipients SET status='read_comment_pending',read_at=now(),updated_at=now()
    WHERE id=p_recipient_id;
    RETURN jsonb_build_object('status','read_comment_pending');
  END IF;
  RETURN jsonb_build_object('status',recipient_row.status);
END
$fn$;

CREATE FUNCTION public.notification_submit_comment(p_recipient_id uuid,p_action_type text,p_comment text,p_next_followup_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $fn$
DECLARE recipient_row public.ai_notification_recipients%rowtype; target_company_id uuid; target_concern_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_comment IS NULL OR length(trim(p_comment))=0 THEN RAISE EXCEPTION 'Comment is required'; END IF;
  IF p_action_type IS NULL OR length(trim(p_action_type))=0 THEN RAISE EXCEPTION 'Action type is required'; END IF;
  SELECT r,n.company_id,n.concern_id INTO recipient_row,target_company_id,target_concern_id
  FROM public.ai_notification_recipients r JOIN public.ai_notifications n ON n.id=r.notification_id
  WHERE r.id=p_recipient_id AND r.user_id=auth.uid() FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Notification recipient not found'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_concern_memberships m WHERE m.user_id=auth.uid()
    AND m.company_id=target_company_id AND m.concern_id=target_concern_id AND m.is_active) THEN
    RAISE EXCEPTION 'Active tenant membership required';
  END IF;
  IF recipient_row.status IN ('resolved','verified_closed') THEN RAISE EXCEPTION 'Notification is closed'; END IF;
  INSERT INTO public.ai_notification_comments(notification_id,recipient_id,user_id,action_type,comment,next_followup_at)
  VALUES(recipient_row.notification_id,p_recipient_id,auth.uid(),trim(p_action_type),trim(p_comment),p_next_followup_at);
  UPDATE public.ai_notification_recipients SET status='acknowledged',read_at=coalesce(read_at,now()),
    acknowledged_at=now(),updated_at=now() WHERE id=p_recipient_id;
  RETURN jsonb_build_object('status','acknowledged');
END
$fn$;

CREATE FUNCTION public.notification_send_followup(p_recipient_id uuid,p_comment text,p_due_at timestamptz DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $fn$
DECLARE caller_id uuid:=auth.uid(); source_row public.ai_notification_recipients%rowtype;
  target_company_id uuid; target_concern_id uuid; manager_role text; manager_scope_count integer:=0;
  target_count integer:=0; effective_due_at timestamptz:=coalesce(p_due_at,now()+interval '10 minutes');
BEGIN
  IF caller_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF length(trim(coalesce(p_comment,'')))<3 THEN RAISE EXCEPTION 'Follow-up instruction is required'; END IF;
  SELECT r,n.company_id,n.concern_id INTO source_row,target_company_id,target_concern_id
  FROM public.ai_notification_recipients r JOIN public.ai_notifications n ON n.id=r.notification_id
  WHERE r.id=p_recipient_id AND r.user_id=caller_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Notification recipient not found'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_concern_memberships m WHERE m.user_id=caller_id
    AND m.company_id=target_company_id AND m.concern_id=target_concern_id AND m.is_active) THEN
    RAISE EXCEPTION 'Active tenant membership required';
  END IF;
  manager_role:=source_row.recipient_role;
  IF manager_role NOT IN ('asm','rsm','division_manager','zone_manager','mis','national_admin','admin') THEN
    RAISE EXCEPTION 'Only authorized line managers can send follow-up';
  END IF;
  SELECT count(*) INTO manager_scope_count FROM public.user_scope_assignments
    WHERE user_id=caller_id AND is_active AND role=manager_role;
  IF manager_scope_count=0 THEN RAISE EXCEPTION 'Active management scope not found'; END IF;
  WITH manager_scopes AS (
    SELECT org_unit_id,role FROM public.user_scope_assignments
    WHERE user_id=caller_id AND is_active AND role=manager_role
  ), targets AS (
    SELECT DISTINCT r.id FROM public.ai_notification_recipients r
    JOIN public.user_concern_memberships membership ON membership.user_id=r.user_id
      AND membership.company_id=target_company_id AND membership.concern_id=target_concern_id AND membership.is_active
    JOIN public.user_scope_assignments subordinate ON subordinate.user_id=r.user_id
      AND subordinate.is_active AND subordinate.role=r.recipient_role
    JOIN manager_scopes ms ON ((ms.org_unit_id IS NULL AND manager_role IN ('mis','national_admin','admin'))
      OR public.org_unit_is_descendant(subordinate.org_unit_id,ms.org_unit_id))
    WHERE r.notification_id=source_row.notification_id AND r.user_id<>caller_id
      AND CASE subordinate.role WHEN 'so' THEN 1 WHEN 'asm' THEN 2 WHEN 'rsm' THEN 3
        WHEN 'division_manager' THEN 4 WHEN 'zone_manager' THEN 5 WHEN 'mis' THEN 6
        WHEN 'national_admin' THEN 7 WHEN 'admin' THEN 8 ELSE 99 END
      < CASE manager_role WHEN 'asm' THEN 2 WHEN 'rsm' THEN 3 WHEN 'division_manager' THEN 4
        WHEN 'zone_manager' THEN 5 WHEN 'mis' THEN 6 WHEN 'national_admin' THEN 7
        WHEN 'admin' THEN 8 ELSE 0 END
  ), updated AS (
    UPDATE public.ai_notification_recipients r SET status='unread',read_at=NULL,acknowledged_at=NULL,
      followup_required=true,followup_requested_at=now(),followup_due_at=effective_due_at,
      followup_parent_recipient_id=p_recipient_id,sound_enabled=true,
      next_reminder_at=now()+interval '10 minutes',updated_at=now()
    WHERE r.id IN(SELECT id FROM targets) RETURNING r.id
  )
  SELECT count(*) INTO target_count FROM updated;
  RETURN target_count;
END
$fn$;

GRANT USAGE ON SCHEMA public,auth TO p30f_client;
GRANT EXECUTE ON FUNCTION auth.uid() TO p30f_client;
GRANT EXECUTE ON FUNCTION public.notification_mark_read(uuid) TO p30f_client;
GRANT EXECUTE ON FUNCTION public.notification_submit_comment(uuid,text,text,timestamptz) TO p30f_client;
GRANT EXECUTE ON FUNCTION public.notification_send_followup(uuid,text,timestamptz) TO p30f_client;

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
