-- Phase 30F: enforce active company/concern membership in notification recipient RPCs.
-- Safe to deploy only after review: no data backfill or table mutation beyond normal RPC calls.
-- Preserves recipient ownership, workflow status, manager hierarchy and audit behavior.

CREATE OR REPLACE FUNCTION public.notification_mark_read(p_recipient_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  recipient_row public.ai_notification_recipients%rowtype;
  target_company_id uuid;
  target_concern_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT r.*
    INTO recipient_row
  FROM public.ai_notification_recipients r
  WHERE r.id = p_recipient_id
    AND r.user_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification recipient not found';
  END IF;

  SELECT n.company_id, n.concern_id
    INTO target_company_id, target_concern_id
  FROM public.ai_notifications n
  WHERE n.id = recipient_row.notification_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_concern_memberships m
    WHERE m.user_id = auth.uid()
      AND m.company_id = target_company_id
      AND m.concern_id = target_concern_id
      AND m.is_active
  ) THEN
    RAISE EXCEPTION 'Active tenant membership required';
  END IF;

  IF recipient_row.status = 'unread' THEN
    UPDATE public.ai_notification_recipients
    SET status = 'read_comment_pending',
        read_at = now(),
        updated_at = now()
    WHERE id = p_recipient_id;

    RETURN jsonb_build_object('status', 'read_comment_pending', 'read_at', now());
  END IF;

  RETURN jsonb_build_object('status', recipient_row.status, 'read_at', recipient_row.read_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.notification_submit_comment(
  p_recipient_id uuid,
  p_action_type text,
  p_comment text,
  p_next_followup_at timestamp with time zone DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  recipient_row public.ai_notification_recipients%rowtype;
  target_company_id uuid;
  target_concern_id uuid;
  inserted_comment_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_comment IS NULL OR length(trim(p_comment)) = 0 THEN
    RAISE EXCEPTION 'Comment is required';
  END IF;
  IF p_action_type IS NULL OR length(trim(p_action_type)) = 0 THEN
    RAISE EXCEPTION 'Action type is required';
  END IF;

  SELECT r.*
    INTO recipient_row
  FROM public.ai_notification_recipients r
  WHERE r.id = p_recipient_id
    AND r.user_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification recipient not found';
  END IF;

  SELECT n.company_id, n.concern_id
    INTO target_company_id, target_concern_id
  FROM public.ai_notifications n
  WHERE n.id = recipient_row.notification_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_concern_memberships m
    WHERE m.user_id = auth.uid()
      AND m.company_id = target_company_id
      AND m.concern_id = target_concern_id
      AND m.is_active
  ) THEN
    RAISE EXCEPTION 'Active tenant membership required';
  END IF;

  IF recipient_row.status IN ('resolved', 'verified_closed') THEN
    RAISE EXCEPTION 'Closed notification cannot receive a new action comment';
  END IF;

  INSERT INTO public.ai_notification_comments(
    notification_id, recipient_id, user_id, action_type, comment, next_followup_at
  )
  VALUES (
    recipient_row.notification_id, p_recipient_id, auth.uid(),
    trim(p_action_type), trim(p_comment), p_next_followup_at
  )
  RETURNING id INTO inserted_comment_id;

  UPDATE public.ai_notification_recipients
  SET status = 'acknowledged',
      read_at = coalesce(read_at, now()),
      acknowledged_at = now(),
      updated_at = now()
  WHERE id = p_recipient_id;

  RETURN jsonb_build_object('comment_id', inserted_comment_id, 'status', 'acknowledged');
END;
$function$;

CREATE OR REPLACE FUNCTION public.notification_send_followup(
  p_recipient_id uuid,
  p_comment text,
  p_due_at timestamp with time zone DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  caller_id uuid := auth.uid();
  source_row public.ai_notification_recipients%rowtype;
  target_company_id uuid;
  target_concern_id uuid;
  manager_role text;
  manager_scope_count integer := 0;
  target_count integer := 0;
  effective_due_at timestamptz := coalesce(p_due_at, now() + interval '10 minutes');
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF length(trim(coalesce(p_comment, ''))) < 3 THEN
    RAISE EXCEPTION 'Follow-up instruction is required';
  END IF;

  SELECT r.*
    INTO source_row
  FROM public.ai_notification_recipients r
  WHERE r.id = p_recipient_id
    AND r.user_id = caller_id;

  IF FOUND THEN
    SELECT n.company_id, n.concern_id
      INTO target_company_id, target_concern_id
    FROM public.ai_notifications n
    WHERE n.id = source_row.notification_id;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification recipient not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_concern_memberships m
    WHERE m.user_id = caller_id
      AND m.company_id = target_company_id
      AND m.concern_id = target_concern_id
      AND m.is_active
  ) THEN
    RAISE EXCEPTION 'Active tenant membership required';
  END IF;

  manager_role := source_row.recipient_role;
  IF manager_role NOT IN ('asm', 'rsm', 'division_manager', 'zone_manager', 'mis', 'national_admin', 'admin') THEN
    RAISE EXCEPTION 'Only authorized line managers can send follow-up';
  END IF;

  SELECT count(*) INTO manager_scope_count
  FROM public.user_scope_assignments
  WHERE user_id = caller_id AND is_active AND role = manager_role;

  IF manager_scope_count = 0 THEN
    RAISE EXCEPTION 'Active management scope not found';
  END IF;

  INSERT INTO public.ai_notification_comments(
    notification_id, recipient_id, user_id, action_type, comment, next_followup_at
  )
  VALUES (
    source_row.notification_id, p_recipient_id, caller_id,
    'followup_requested', trim(p_comment), effective_due_at
  );

  WITH manager_scopes AS (
    SELECT org_unit_id, role
    FROM public.user_scope_assignments
    WHERE user_id = caller_id AND is_active AND role = manager_role
  ),
  targets AS (
    SELECT DISTINCT r.id
    FROM public.ai_notification_recipients r
    JOIN public.user_concern_memberships membership
      ON membership.user_id = r.user_id
     AND membership.company_id = target_company_id
     AND membership.concern_id = target_concern_id
     AND membership.is_active
    JOIN public.user_scope_assignments subordinate
      ON subordinate.user_id = r.user_id
     AND subordinate.is_active
     AND subordinate.role = r.recipient_role
    JOIN manager_scopes ms
      ON (
        (ms.org_unit_id IS NULL AND manager_role IN ('mis', 'national_admin', 'admin'))
        OR public.org_unit_is_descendant(subordinate.org_unit_id, ms.org_unit_id)
      )
    WHERE r.notification_id = source_row.notification_id
      AND r.user_id <> caller_id
      AND CASE subordinate.role
        WHEN 'so' THEN 1
        WHEN 'asm' THEN 2
        WHEN 'rsm' THEN 3
        WHEN 'division_manager' THEN 4
        WHEN 'zone_manager' THEN 5
        WHEN 'mis' THEN 6
        WHEN 'national_admin' THEN 7
        WHEN 'admin' THEN 8
        ELSE 99
      END < CASE manager_role
        WHEN 'asm' THEN 2
        WHEN 'rsm' THEN 3
        WHEN 'division_manager' THEN 4
        WHEN 'zone_manager' THEN 5
        WHEN 'mis' THEN 6
        WHEN 'national_admin' THEN 7
        WHEN 'admin' THEN 8
        ELSE 0
      END
  ),
  updated AS (
    UPDATE public.ai_notification_recipients r
    SET status = 'unread',
        read_at = NULL,
        acknowledged_at = NULL,
        followup_required = true,
        followup_requested_at = now(),
        followup_due_at = effective_due_at,
        followup_parent_recipient_id = p_recipient_id,
        sound_enabled = true,
        next_reminder_at = now() + interval '10 minutes',
        updated_at = now()
    WHERE r.id IN (SELECT id FROM targets)
    RETURNING r.id, r.user_id
  ),
  logged AS (
    INSERT INTO public.ai_notification_events(
      notification_id, recipient_id, actor_user_id, event_type, event_data
    )
    SELECT source_row.notification_id, u.id, caller_id, 'followup_requested',
      jsonb_build_object(
        'from_recipient_id', p_recipient_id,
        'target_user_id', u.user_id,
        'instruction', trim(p_comment),
        'due_at', effective_due_at,
        'sound_enabled', true
      )
    FROM updated u
    RETURNING id
  )
  SELECT count(*) INTO target_count FROM updated;

  INSERT INTO public.ai_notification_events(
    notification_id, recipient_id, actor_user_id, event_type, event_data
  )
  VALUES (
    source_row.notification_id, p_recipient_id, caller_id, 'followup_dispatched',
    jsonb_build_object('target_count', target_count, 'due_at', effective_due_at)
  );

  RETURN target_count;
END;
$function$;
