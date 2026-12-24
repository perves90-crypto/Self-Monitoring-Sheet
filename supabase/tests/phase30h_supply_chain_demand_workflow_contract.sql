-- Phase 30H: Supply Chain demand workflow authorization contract.
-- Synthetic PostgreSQL-only fixture; never connects to Supabase or production.
\set ON_ERROR_STOP on

CREATE ROLE p30h_authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE SCHEMA p30h;

CREATE TABLE p30h.org_units(id uuid PRIMARY KEY,parent_id uuid);
CREATE TABLE p30h.locations(id uuid PRIMARY KEY,location_type text NOT NULL,org_unit_id uuid);
CREATE TABLE p30h.role_assignments(
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL, role_key text NOT NULL, org_unit_id uuid, location_id uuid,
 is_active boolean NOT NULL DEFAULT true, is_primary boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE p30h.demands(
 id uuid PRIMARY KEY, distributor_location_id uuid NOT NULL, depot_location_id uuid,
 assigned_role text NOT NULL, assigned_user_id uuid NOT NULL,
 workflow_status text NOT NULL, current_stage_rank smallint NOT NULL,
 finance_verified_by uuid, finance_verified_at timestamptz
);
CREATE TABLE p30h.events(
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,demand_id uuid NOT NULL,
 action text NOT NULL,actor_user_id uuid NOT NULL,actor_role text NOT NULL,
 from_status text,to_status text NOT NULL,from_assignee uuid,to_assignee uuid,
 reason text NOT NULL
);

INSERT INTO p30h.org_units VALUES
 ('a0000000-0000-4000-8000-000000000001',NULL),
 ('a0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001'),
 ('b0000000-0000-4000-8000-000000000001',NULL);
INSERT INTO p30h.locations VALUES
 ('d0000000-0000-4000-8000-000000000001','distributor','a0000000-0000-4000-8000-000000000002'),
 ('e0000000-0000-4000-8000-000000000001','depot','a0000000-0000-4000-8000-000000000002'),
 ('f0000000-0000-4000-8000-000000000001','depot','b0000000-0000-4000-8000-000000000001');

INSERT INTO p30h.role_assignments(user_id,role_key,org_unit_id,location_id) VALUES
 ('10000000-0000-4000-8000-000000000001','asm','a0000000-0000-4000-8000-000000000001',NULL),
 ('10000000-0000-4000-8000-000000000002','rsm',NULL,NULL),
 ('10000000-0000-4000-8000-000000000003','admin_department',NULL,NULL),
 ('10000000-0000-4000-8000-000000000004','finance',NULL,NULL),
 ('10000000-0000-4000-8000-000000000005','distribution_manager',NULL,NULL),
 ('10000000-0000-4000-8000-000000000006','depot',NULL,'e0000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000007','depot',NULL,'f0000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000008','rsm','b0000000-0000-4000-8000-000000000001',NULL);

CREATE FUNCTION p30h.is_descendant(target_id uuid, ancestor_id uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 WITH RECURSIVE tree(id,parent_id) AS (
  SELECT id,parent_id FROM p30h.org_units WHERE id=target_id
  UNION ALL SELECT o.id,o.parent_id FROM p30h.org_units o JOIN tree t ON t.parent_id=o.id
 ) SELECT EXISTS(SELECT 1 FROM tree WHERE id=ancestor_id)
$$;

CREATE FUNCTION p30h.actor_role() RETURNS text LANGUAGE sql STABLE AS $$
 SELECT role_key FROM p30h.role_assignments
 WHERE user_id=auth.uid() AND is_active AND is_primary
 ORDER BY created_at DESC LIMIT 1
$$;
CREATE FUNCTION p30h.has_role(target_user uuid,target_role text) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM p30h.role_assignments
 WHERE user_id=target_user AND role_key=target_role AND is_active)
$$;
CREATE FUNCTION p30h.write_event(demand uuid,action_name text,actor text,
 old_status text,new_status text,old_user uuid,new_user uuid,reason_text text)
RETURNS void LANGUAGE sql AS $$
 INSERT INTO p30h.events(demand_id,action,actor_user_id,actor_role,from_status,to_status,
 from_assignee,to_assignee,reason)
 VALUES(demand,action_name,auth.uid(),actor,old_status,new_status,old_user,new_user,reason_text)
$$;

CREATE FUNCTION p30h.forward(demand_id uuid,next_user uuid,reason_text text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE d p30h.demands%rowtype; actor text; next_role text; next_status text;
BEGIN
 SELECT * INTO d FROM p30h.demands WHERE id=demand_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Demand not found'; END IF;
 actor:=p30h.actor_role();
 IF d.assigned_user_id<>auth.uid() OR d.assigned_role<>actor THEN RAISE EXCEPTION 'This demand is not assigned to you'; END IF;
 IF d.workflow_status IN ('delivery_pending','cancelled') THEN RAISE EXCEPTION 'This demand is already closed for approval'; END IF;
 IF nullif(btrim(coalesce(reason_text,'')),'') IS NULL THEN RAISE EXCEPTION 'Forward note is required'; END IF;
 next_role:=CASE d.current_stage_rank WHEN 1 THEN 'rsm' WHEN 2 THEN 'admin_department'
 WHEN 3 THEN 'order_management' WHEN 4 THEN 'finance' WHEN 5 THEN 'distribution_manager'
 WHEN 6 THEN 'depot' ELSE NULL END;
 next_status:=CASE d.current_stage_rank WHEN 1 THEN 'pending_rsm' WHEN 2 THEN 'pending_admin'
 WHEN 3 THEN 'pending_order_management' WHEN 4 THEN 'pending_finance'
 WHEN 5 THEN 'pending_distribution_manager' WHEN 6 THEN 'delivery_pending' ELSE NULL END;
 IF next_role IS NULL THEN RAISE EXCEPTION 'No further approval stage is available'; END IF;
 IF NOT p30h.has_role(next_user,next_role) THEN RAISE EXCEPTION 'Selected recipient does not have the required next-stage role'; END IF;
 IF next_role<>'depot' AND NOT EXISTS(
  SELECT 1 FROM p30h.role_assignments a
  WHERE a.user_id=next_user AND a.role_key=next_role AND a.is_active AND a.is_primary
   AND (a.org_unit_id IS NULL OR (SELECT l.org_unit_id FROM p30h.locations l WHERE l.id=d.distributor_location_id) IS NOT NULL
    AND p30h.is_descendant((SELECT l.org_unit_id FROM p30h.locations l WHERE l.id=d.distributor_location_id),a.org_unit_id))
 ) THEN RAISE EXCEPTION 'Selected next-stage user is outside this Distributor scope'; END IF;
 IF next_role='depot' AND d.depot_location_id IS NULL THEN RAISE EXCEPTION 'Demand must have an assigned Depot before final approval'; END IF;
 IF next_role='depot' AND NOT EXISTS(SELECT 1 FROM p30h.role_assignments a
  WHERE a.user_id=next_user AND a.role_key='depot' AND a.is_active AND a.location_id=d.depot_location_id)
 THEN RAISE EXCEPTION 'Selected Depot user is not assigned to this demand Depot'; END IF;
 UPDATE p30h.demands SET assigned_role=next_role,assigned_user_id=next_user,
 workflow_status=next_status,current_stage_rank=current_stage_rank+1 WHERE id=demand_id;
 PERFORM p30h.write_event(demand_id,'forwarded',actor,d.workflow_status,next_status,
 auth.uid(),next_user,reason_text);
END $$;

CREATE FUNCTION p30h.rollback(demand_id uuid,recipient uuid,reason_text text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE d p30h.demands%rowtype; actor text; recipient_role text; recipient_rank integer;
 next_status text;
BEGIN
 IF nullif(btrim(coalesce(reason_text,'')),'') IS NULL THEN RAISE EXCEPTION 'Rollback reason is required'; END IF;
 SELECT * INTO d FROM p30h.demands WHERE id=demand_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Demand not found'; END IF;
 actor:=p30h.actor_role();
 IF d.assigned_user_id<>auth.uid() OR d.assigned_role<>actor THEN RAISE EXCEPTION 'This demand is not assigned to you'; END IF;
 IF d.workflow_status IN ('delivery_pending','cancelled') THEN RAISE EXCEPTION 'Rollback is closed after final approval handoff'; END IF;
 SELECT role_key INTO recipient_role FROM p30h.role_assignments
 WHERE user_id=recipient AND is_active AND is_primary ORDER BY created_at DESC LIMIT 1;
 recipient_rank:=CASE recipient_role WHEN 'asm' THEN 1 WHEN 'rsm' THEN 2
 WHEN 'admin_department' THEN 3 WHEN 'order_management' THEN 4
 WHEN 'finance' THEN 5 WHEN 'distribution_manager' THEN 6 ELSE 0 END;
 IF recipient_rank<1 OR recipient_rank>=d.current_stage_rank THEN
  RAISE EXCEPTION 'Rollback recipient must be an earlier approval role, not below ASM and never Distributor/DB';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM p30h.role_assignments a
  WHERE a.user_id=recipient AND a.role_key=recipient_role AND a.is_active AND a.is_primary
  AND (a.org_unit_id IS NULL OR (SELECT l.org_unit_id FROM p30h.locations l WHERE l.id=d.distributor_location_id) IS NOT NULL
   AND p30h.is_descendant((SELECT l.org_unit_id FROM p30h.locations l WHERE l.id=d.distributor_location_id),a.org_unit_id)))
 THEN RAISE EXCEPTION 'Rollback recipient is outside this Distributor scope'; END IF;
 next_status:=CASE recipient_rank WHEN 1 THEN 'pending_asm' WHEN 2 THEN 'pending_rsm'
 WHEN 3 THEN 'pending_admin' WHEN 4 THEN 'pending_order_management'
 WHEN 5 THEN 'pending_finance' ELSE 'pending_distribution_manager' END;
 UPDATE p30h.demands SET assigned_role=recipient_role,assigned_user_id=recipient,
 workflow_status=next_status,current_stage_rank=recipient_rank,
 finance_verified_by=NULL,finance_verified_at=NULL WHERE id=demand_id;
 PERFORM p30h.write_event(demand_id,'rolled_back',actor,d.workflow_status,next_status,
 auth.uid(),recipient,reason_text);
END $$;

INSERT INTO p30h.demands VALUES
 ('90000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000001',
  'e0000000-0000-4000-8000-000000000001','asm','10000000-0000-4000-8000-000000000001','pending_asm',1,NULL,NULL),
 ('90000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000001',
  'f0000000-0000-4000-8000-000000000001','distribution_manager','10000000-0000-4000-8000-000000000005','pending_distribution_manager',6,NULL,NULL),
 ('90000000-0000-4000-8000-000000000003','d0000000-0000-4000-8000-000000000001',
  'e0000000-0000-4000-8000-000000000001','rsm','10000000-0000-4000-8000-000000000002','pending_rsm',2,NULL,NULL);

-- Valid forward: ASM -> in-scope RSM, correct stage, and immutable audit event.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
SELECT p30h.forward('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Reviewed');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM p30h.demands WHERE id='90000000-0000-4000-8000-000000000001'
  AND assigned_role='rsm' AND workflow_status='pending_rsm' AND current_stage_rank=2
  AND assigned_user_id='10000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'Valid forward transition failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM p30h.events WHERE action='forwarded' AND reason='Reviewed') THEN RAISE EXCEPTION 'Forward audit event missing'; END IF;
END $$;

-- Wrong actor, blank reason, wrong role, out-of-scope manager and wrong Depot must be rejected.
DO $$
DECLARE failed boolean;
BEGIN
 failed:=false;
 BEGIN PERFORM p30h.forward('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','x');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Non-assignee forwarded a demand'; END IF;
 failed:=false;
 BEGIN PERFORM p30h.forward('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000008','x');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Out-of-scope RSM accepted'; END IF;
 failed:=false;
 BEGIN PERFORM p30h.forward('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',' ');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Blank forward note accepted'; END IF;
END $$;

-- Depot handoff requires exact assigned Depot; valid target reaches delivery_pending.
-- User 007 is assigned to the demand's Depot (e...); user 006 is assigned elsewhere (f...).
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000005';
DO $$ DECLARE failed boolean; BEGIN
 failed:=false;
 BEGIN PERFORM p30h.forward('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000006','dispatch');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Wrong Depot assignee accepted'; END IF;
 PERFORM p30h.forward('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000007','dispatch');
 IF NOT EXISTS(SELECT 1 FROM p30h.demands WHERE id='90000000-0000-4000-8000-000000000002'
  AND workflow_status='delivery_pending' AND current_stage_rank=7 AND assigned_role='depot') THEN
  RAISE EXCEPTION 'Valid Depot handoff failed';
 END IF;
 failed:=false;
 BEGIN PERFORM p30h.rollback('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','return');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Rollback after delivery handoff accepted'; END IF;
END $$;

-- Rollback only to an earlier, in-scope approval role; finance verification is cleared.
SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
UPDATE p30h.demands SET finance_verified_by='10000000-0000-4000-8000-000000000004',
 finance_verified_at=now() WHERE id='90000000-0000-4000-8000-000000000003';
SELECT p30h.rollback('90000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Correct documents');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM p30h.demands WHERE id='90000000-0000-4000-8000-000000000003'
  AND assigned_role='asm' AND workflow_status='pending_asm' AND current_stage_rank=1
  AND finance_verified_by IS NULL AND finance_verified_at IS NULL) THEN RAISE EXCEPTION 'Rollback transition/reset failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM p30h.events WHERE action='rolled_back' AND reason='Correct documents') THEN RAISE EXCEPTION 'Rollback audit event missing'; END IF;
END $$;
DO $$ DECLARE failed boolean; BEGIN
 failed:=false;
 BEGIN PERFORM p30h.rollback('90000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000008','bad scope');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Out-of-scope rollback recipient accepted'; END IF;
 failed:=false;
 BEGIN PERFORM p30h.rollback('90000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000006','bad role');
 EXCEPTION WHEN OTHERS THEN failed:=true; END;
 IF NOT failed THEN RAISE EXCEPTION 'Depot/DB rollback recipient accepted'; END IF;
END $$;

\echo 'PASS: Phase 30H Supply Chain demand workflow authorization contract'
