-- CI validation refresh: re-run all IMS migrations and RLS tests on the current feature branch.
-- RLS scope regression tests for the IMS device foundation.
INSERT INTO public.org_units(id,parent_id,unit_type,code,name) VALUES
('10000000-0000-0000-0000-000000000001',NULL,'division','DIV-1','Division 1'), -- Division
('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','region','REG-1','Region 1'), -- Region
('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','asm_area','AREA-1','Area 1'), -- Area 1
('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','db_point','DB-1','DB Point 1'), -- DB 1
('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','so','SO-1','SO 1'), -- SO 1
('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','asm_area','AREA-2','Area 2'), -- Area 2
('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','db_point','DB-2','DB Point 2'), -- DB 2
('50000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002','so','SO-2','SO 2'); -- SO 2

-- Division Manager approval actor must exist in the minimal auth.users fixture.
INSERT INTO auth.users(id)
VALUES ('00000000-0000-0000-0000-000000000007'),('00000000-0000-0000-0000-000000000008');

INSERT INTO public.user_scope_assignments(user_id,role,org_unit_id) VALUES
('00000000-0000-0000-0000-000000000001','so','50000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000002','asm','30000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000003','rsm','20000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000004','so','50000000-0000-0000-0000-000000000002'),
('00000000-0000-0000-0000-000000000005','head_of_sales',NULL),
('00000000-0000-0000-0000-000000000006','admin',NULL),
('00000000-0000-0000-0000-000000000008','region_manager','20000000-0000-0000-0000-000000000001');

INSERT INTO public.ims_device_registry(owner_user_id,installation_id,org_unit_id,role_snapshot,employee_code_snapshot,employee_name_snapshot,device_designation,status)
VALUES
('00000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','so','SO1','SO One','primary','pending_asm_review'),
('00000000-0000-0000-0000-000000000004','a0000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000002','so','SO2','SO Two','primary','pending_asm_review'),
('00000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001','asm','ASM1','ASM One','secondary','pending_asm_review'),
('00000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','rsm','RSM1','RSM One','secondary','pending_asm_review');

INSERT INTO public.ims_reminder_policies(region_unit_id,reminder_interval_minutes,is_enabled) VALUES ('20000000-0000-0000-0000-000000000001',10,true);
 
-- Global Override temporarily supersedes the regional policy; disabling it restores the latest region setting.
SET ROLE service_role;
SELECT * FROM public.ims_upsert_global_reminder_policy(
  '00000000-0000-0000-0000-000000000006'::uuid,'admin'::text,15::smallint,true,false
);
DO $policy$
DECLARE v_source text; v_interval smallint; v_enabled boolean; v_version bigint;
BEGIN
  SELECT source,reminder_interval_minutes,is_enabled,policy_version INTO v_source,v_interval,v_enabled,v_version
  FROM public.ims_get_effective_reminder_policy('20000000-0000-0000-0000-000000000001');
  IF v_source<>'regional' OR v_interval<>10 OR NOT v_enabled OR v_version<>1 THEN
    RAISE EXCEPTION 'Regional policy must take precedence while Global Override is disabled.';
  END IF;
END $policy$;
SELECT * FROM public.ims_upsert_global_reminder_policy(
  '00000000-0000-0000-0000-000000000006'::uuid,'admin'::text,20::smallint,false,true
);
DO $policy$
DECLARE v_source text; v_interval smallint; v_enabled boolean; v_version bigint;
BEGIN
  SELECT source,reminder_interval_minutes,is_enabled,policy_version INTO v_source,v_interval,v_enabled,v_version
  FROM public.ims_get_effective_reminder_policy('20000000-0000-0000-0000-000000000001');
  IF v_source<>'global_override' OR v_interval<>20 OR v_enabled OR v_version<>3 THEN
    RAISE EXCEPTION 'Global Override must supersede regional settings.';
  END IF;
END $policy$;
SELECT * FROM public.ims_upsert_global_reminder_policy(
  '00000000-0000-0000-0000-000000000006'::uuid,'admin'::text,20::smallint,true,false
);
DO $policy$
DECLARE v_source text; v_interval smallint; v_enabled boolean; v_version bigint;
BEGIN
  SELECT source,reminder_interval_minutes,is_enabled,policy_version INTO v_source,v_interval,v_enabled,v_version
  FROM public.ims_get_effective_reminder_policy('20000000-0000-0000-0000-000000000001');
  IF v_source<>'regional' OR v_interval<>10 OR NOT v_enabled OR v_version<>1 THEN
    RAISE EXCEPTION 'Disabling Global Override must restore the saved regional policy.';
  END IF;
END $policy$;
RESET ROLE;

SET ROLE service_role;
SELECT public.ims_store_device_secret((select id from public.ims_device_registry where installation_id='a0000000-0000-0000-0000-000000000001'),'00000000-0000-0000-0000-000000000001',repeat('a',64));
SELECT public.ims_store_device_secret((select id from public.ims_device_registry where installation_id='a0000000-0000-0000-0000-000000000002'),'00000000-0000-0000-0000-000000000004',repeat('d',64));
SELECT public.ims_store_device_secret((select id from public.ims_device_registry where installation_id='a0000000-0000-0000-0000-000000000003'),'00000000-0000-0000-0000-000000000002',repeat('b',64));
SELECT public.ims_store_device_secret((select id from public.ims_device_registry where installation_id='a0000000-0000-0000-0000-000000000004'),'00000000-0000-0000-0000-000000000003',repeat('c',64));
DO $test$
BEGIN
  BEGIN
    PERFORM public.ims_store_device_secret(
      (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001'),
      '00000000-0000-0000-0000-000000000001',repeat('e',64)
    );
    RAISE EXCEPTION 'A different installation replaced an existing device proof key.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'An existing device proof key cannot be replaced%' THEN RAISE; END IF;
  END;
END $test$;
RESET ROLE;
UPDATE public.ims_device_registry SET status='approved_active' WHERE installation_id IN (
  'a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002',
  'a0000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000004'
);
DO $test$
BEGIN
  IF has_table_privilege('authenticated','private.ims_device_secrets','SELECT') THEN
    RAISE EXCEPTION 'Authenticated users must not read Android device proof secrets';
  END IF;
END $test$;

-- Operational data access requires the exact approved native installation for SO/ASM/RSM.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
SET request.headers = '{}';
DO $test$
BEGIN
  IF private.ims_current_device_is_authorized() OR public.ims_current_device_access_status() THEN RAISE EXCEPTION 'SO without signed installation proof must be blocked'; END IF;
  IF public.can_access_org_unit('50000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'SO without device must not access org-scoped operational data'; END IF;
  IF public.sales_entry_can_act_for_so('50000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'SO without device must not act on sales entries'; END IF;
  IF public.has_role_panel_access('Daily Sales Report') THEN RAISE EXCEPTION 'SO without device must not open operational panels'; END IF;
  IF public.has_role_permission('Daily Sales Report','create') THEN RAISE EXCEPTION 'SO without device must not create sales entries'; END IF;
  IF NOT public.has_role_panel_access('IMS Device Registration') OR NOT public.has_role_panel_access('IMS Approval Monitor') THEN
    RAISE EXCEPTION 'Device registration and approval status must remain accessible before device approval';
  END IF;
  IF public.sku_stock_can_access_db_code('DB-1') THEN RAISE EXCEPTION 'SO without device must not access stock data'; END IF;
  IF public.supply_chain_has_active_concern_membership(auth.uid(),'60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'SO without device must not access Supply Chain operations';
  END IF;
END $test$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
SET request.headers = '{}';
DO $test$
DECLARE ts bigint := floor(extract(epoch from statement_timestamp())*1000)::bigint; sig text;
BEGIN
  sig:=encode(extensions.hmac(convert_to('a0000000-0000-0000-0000-000000000001:'||ts::text,'UTF8'),decode(repeat('a',64),'hex'),'sha256'),'hex');
  PERFORM set_config('request.headers',jsonb_build_object('x-client-info','test; ims-device-proof=a0000000-0000-0000-0000-000000000001.'||ts::text||'.'||sig)::text,false);
  IF NOT private.ims_current_device_is_authorized() OR NOT public.ims_current_device_access_status() THEN RAISE EXCEPTION 'Approved native SO installation should be authorized'; END IF;
  IF NOT public.can_access_org_unit('50000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'Approved SO cannot access own operational scope'; END IF;
  IF NOT public.sales_entry_can_act_for_so('50000000-0000-0000-0000-000000000001') THEN RAISE EXCEPTION 'Approved SO cannot act on own sales entry'; END IF;
  IF NOT public.has_role_panel_access('Daily Sales Report') OR NOT public.has_role_permission('Daily Sales Report','create') THEN RAISE EXCEPTION 'Approved SO operational access should be restored'; END IF;
  IF NOT public.sku_stock_can_access_db_code('DB-1') THEN RAISE EXCEPTION 'Approved SO should access assigned DB stock scope'; END IF;
  IF NOT public.supply_chain_has_active_concern_membership(auth.uid(),'60000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'Approved SO Supply Chain access should be restored';
  END IF;
END $test$;
RESET ROLE;

-- A different phone's approved installation must not authorize this session.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
SET request.headers = '{"x-ims-installation-id":"a0000000-0000-0000-0000-000000000002"}';
DO $test$
BEGIN
  IF private.ims_current_device_is_authorized() THEN RAISE EXCEPTION 'Another employee phone must not authorize this SO session'; END IF;
END $test$;
RESET ROLE;

-- ASM and RSM must also use their own approved installation and remain scope-limited.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
SET request.headers = '{}';
DO $test$
DECLARE ts bigint := floor(extract(epoch from statement_timestamp())*1000)::bigint; sig text;
BEGIN
  sig:=encode(extensions.hmac(convert_to('a0000000-0000-0000-0000-000000000003:'||ts::text,'UTF8'),decode(repeat('b',64),'hex'),'sha256'),'hex');
  PERFORM set_config('request.headers',jsonb_build_object('x-client-info','test; ims-device-proof=a0000000-0000-0000-0000-000000000003.'||ts::text||'.'||sig)::text,false);
  IF NOT private.ims_current_device_is_authorized() OR NOT public.can_access_org_unit('50000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'Approved ASM should access SO records in assigned Area';
  END IF;
  IF public.can_access_org_unit('50000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'ASM must not access another Area';
  END IF;
END $test$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
SET request.headers = '{}';
DO $test$
DECLARE ts bigint := floor(extract(epoch from statement_timestamp())*1000)::bigint; sig text;
BEGIN
  sig:=encode(extensions.hmac(convert_to('a0000000-0000-0000-0000-000000000004:'||ts::text,'UTF8'),decode(repeat('c',64),'hex'),'sha256'),'hex');
  PERFORM set_config('request.headers',jsonb_build_object('x-client-info','test; ims-device-proof=a0000000-0000-0000-0000-000000000004.'||ts::text||'.'||sig)::text,false);
  IF NOT private.ims_current_device_is_authorized() OR NOT public.can_access_org_unit('50000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Approved RSM should access records in assigned Region';
  END IF;
END $test$;
RESET ROLE;

-- RSM reminder-policy reads also require the current approved native phone.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
SET request.headers = '{}';
DO $test$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_reminder_policies;
  IF n <> 0 THEN RAISE EXCEPTION 'RSM without approved phone must not read reminder policy'; END IF;
END $test$;
RESET ROLE;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
SET request.headers = '{}';
DO $test$
DECLARE n integer; ts bigint := floor(extract(epoch from statement_timestamp())*1000)::bigint; sig text;
BEGIN
  sig:=encode(extensions.hmac(convert_to('a0000000-0000-0000-0000-000000000004:'||ts::text,'UTF8'),decode(repeat('c',64),'hex'),'sha256'),'hex');
  PERFORM set_config('request.headers',jsonb_build_object('x-client-info','test; ims-device-proof=a0000000-0000-0000-0000-000000000004.'||ts::text||'.'||sig)::text,false);
  IF NOT private.ims_current_device_is_authorized() THEN RAISE EXCEPTION 'RSM proof failed inside reminder-policy test'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_scope_assignments WHERE user_id=auth.uid() AND role='rsm' AND org_unit_id='20000000-0000-0000-0000-000000000001' AND is_active) THEN RAISE EXCEPTION 'RSM region assignment fixture missing'; END IF;
  SELECT count(*) INTO n FROM public.ims_reminder_policies;
  RAISE NOTICE 'RSM reminder policy visible row count: %',n;
  IF n <> 1 THEN RAISE EXCEPTION 'Approved RSM should read only the assigned Region reminder policy'; END IF;
END $test$;
RESET ROLE;

-- Admin accounts are not blocked by the sales-phone requirement.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000006';
SET request.headers = '{}';
DO $test$
BEGIN
  IF NOT private.ims_current_device_is_authorized() OR NOT public.can_access_org_unit('50000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'Admin access must not depend on an SO/ASM/RSM phone registration';
  END IF;
END $test$;
RESET ROLE;

-- ASM sees own device and SO devices in own Area, not another Area.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_device_registry;
  IF n <> 2 THEN RAISE EXCEPTION 'ASM scope expected 2 devices, got %', n; END IF;
END $$;
RESET ROLE;

-- RSM sees own device plus SO/ASM devices in assigned Region.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_device_registry;
  IF n <> 4 THEN RAISE EXCEPTION 'RSM scope expected 4 devices, got %', n; END IF;
END $$;
RESET ROLE;

-- Legacy region_manager role alias must receive the same RSM-scoped read access.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000008';
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_device_registry;
  IF n <> 3 THEN RAISE EXCEPTION 'region_manager alias expected 3 scoped SO/ASM devices, got %', n; END IF;
  SELECT count(*) INTO n FROM public.ims_reminder_policies;
  IF n <> 0 THEN RAISE EXCEPTION 'region_manager without an approved native device must not read reminder policies, got %', n; END IF;
END $$;
RESET ROLE;

-- SO sees only own device.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_device_registry;
  IF n <> 1 THEN RAISE EXCEPTION 'SO scope expected 1 device, got %', n; END IF;
END $$;
RESET ROLE;

-- Head of Sales role sees SO devices only and has no management capability.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000005';
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_device_registry;
  IF n <> 2 THEN RAISE EXCEPTION 'Head of Sales role expected 2 SO devices, got %', n; END IF;
END $$;
RESET ROLE;

-- Authenticated users have no direct INSERT privilege on the registry.
DO $$
BEGIN
  IF has_table_privilege('authenticated','public.ims_device_registry','INSERT') THEN
    RAISE EXCEPTION 'Authenticated role unexpectedly has direct INSERT privilege';
  END IF;
END $$;


-- Atomic lifecycle RPC tests run only as service_role; browser-authenticated roles cannot call them.
DO $test$
BEGIN
  IF has_function_privilege('authenticated','public.ims_apply_device_decision(uuid,uuid,text,text,text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must not execute privileged device decision RPC';
  END IF;
  IF NOT has_function_privilege('service_role','public.ims_apply_device_decision(uuid,uuid,text,text,text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role must execute privileged device decision RPC';
  END IF;
END $test$;

INSERT INTO public.ims_device_registry(
  owner_user_id,installation_id,org_unit_id,role_snapshot,employee_code_snapshot,employee_name_snapshot,device_designation,status
) VALUES (
  '00000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000011',
  '50000000-0000-0000-0000-000000000001',
  'so','SO1','SO One','primary','pending_asm_review'
);

DO $test$
DECLARE v_primary_count integer; v_old_designation text; v_new_designation text;
BEGIN
  SELECT count(*) INTO v_primary_count FROM public.ims_device_registry
    WHERE owner_user_id='00000000-0000-0000-0000-000000000001'
      AND status='approved_active' AND device_designation='primary';
  SELECT device_designation INTO v_old_designation FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001';
  SELECT device_designation INTO v_new_designation FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000011';
  IF v_primary_count <> 1 OR v_old_designation <> 'primary' OR v_new_designation <> 'primary' THEN
    RAISE EXCEPTION 'Pending device must not replace active Primary before final approval.';
  END IF;
END $test$;

SET ROLE service_role;
SELECT * FROM public.ims_apply_device_decision(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000011'),
  '00000000-0000-0000-0000-000000000002','asm',
  'asm_recommendation','recommended_reject',
  'ASM recommends rejection; RSM must still make the final decision.',
  'pending_asm_review','pending_rsm_decision'
);
RESET ROLE;

DO $test$
DECLARE v_status text; v_events integer; v_forwarded integer; v_audit integer; v_device uuid;
BEGIN
  SELECT id,status INTO v_device,v_status FROM public.ims_device_registry
    WHERE installation_id='a0000000-0000-0000-0000-000000000011';
  IF v_status <> 'pending_rsm_decision' THEN RAISE EXCEPTION 'ASM rejection recommendation must forward to RSM'; END IF;
  SELECT count(*) INTO v_events FROM public.ims_device_approval_events WHERE device_id=v_device;
  SELECT count(*) INTO v_forwarded FROM public.ims_device_approval_events WHERE device_id=v_device AND action='forwarded';
  SELECT count(*) INTO v_audit FROM public.ims_device_audit_events WHERE device_id=v_device AND action='asm_recommendation';
  IF v_events <> 2 OR v_forwarded <> 1 OR v_audit <> 1 THEN
    RAISE EXCEPTION 'ASM recommendation + forwarding + audit were not written atomically';
  END IF;
END $test$;

SET ROLE service_role;
SELECT * FROM public.ims_apply_device_decision(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000011'),
  '00000000-0000-0000-0000-000000000003','rsm',
  'rsm_decision','approved','RSM final approval.',
  'pending_rsm_decision','approved_active'
);
DO $test$
DECLARE v_primary_count integer; v_old_designation text; v_new_designation text;
BEGIN
  SELECT count(*) INTO v_primary_count FROM public.ims_device_registry
    WHERE owner_user_id='00000000-0000-0000-0000-000000000001'
      AND status='approved_active' AND device_designation='primary';
  SELECT device_designation INTO v_old_designation FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001';
  SELECT device_designation INTO v_new_designation FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000011';
  IF v_primary_count <> 1 OR v_old_designation <> 'secondary' OR v_new_designation <> 'primary' THEN
    RAISE EXCEPTION 'Approving a new Primary must atomically demote the old active Primary.';
  END IF;
END $test$;
INSERT INTO public.ims_device_alert_credentials(device_id,token_hash)
SELECT id,'ims-test-token-hash-001' FROM public.ims_device_registry
WHERE installation_id='a0000000-0000-0000-0000-000000000011';
SELECT * FROM public.ims_revoke_device(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000011'),
  '00000000-0000-0000-0000-000000000001','so','Test lost-device revocation.','approved_active'
);
SELECT * FROM public.ims_set_device_designation(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-000000000001','so','primary','Restore original Primary device.'
);
RESET ROLE;

DO $test$
DECLARE v_status text; v_revoked timestamptz;
BEGIN
  SELECT status INTO v_status FROM public.ims_device_registry
    WHERE installation_id='a0000000-0000-0000-0000-000000000011';
  SELECT revoked_at INTO v_revoked FROM public.ims_device_alert_credentials
    WHERE token_hash='ims-test-token-hash-001';
  IF v_status <> 'revoked' OR v_revoked IS NULL THEN
    RAISE EXCEPTION 'Device revocation and alert credential revocation must be atomic';
  END IF;
END $test$;


-- Telemetry and health transition audit are persisted atomically for the device owner.
DO $test$
BEGIN
  IF has_function_privilege('authenticated','public.ims_submit_device_telemetry(uuid,uuid,smallint,boolean,text,boolean,boolean,boolean,boolean,boolean,boolean,boolean,text,text,text,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must not execute privileged telemetry RPC';
  END IF;
END $test$;
SET ROLE service_role;
SELECT * FROM public.ims_submit_device_telemetry(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-000000000001',
  18::smallint,false,'wifi'::text,true,true,true,true,true,false,false,'Android 15'::text,'1.0.0'::text,'warning'::text,true
);
RESET ROLE;
DO $test$
DECLARE v_health text; v_sync timestamptz; v_telemetry integer; v_audit integer; v_reminder_service boolean;
BEGIN
  SELECT health_state,last_sync_at INTO v_health,v_sync FROM public.ims_device_registry
    WHERE installation_id='a0000000-0000-0000-0000-000000000001';
  SELECT reminder_service_available INTO v_reminder_service FROM public.ims_device_telemetry t
    JOIN public.ims_device_registry d ON d.id=t.device_id
    WHERE d.installation_id='a0000000-0000-0000-0000-000000000001' ORDER BY t.observed_at DESC LIMIT 1;
  SELECT count(*) INTO v_telemetry FROM public.ims_device_telemetry t
    JOIN public.ims_device_registry d ON d.id=t.device_id
    WHERE d.installation_id='a0000000-0000-0000-0000-000000000001' AND t.health_state='warning';
  SELECT count(*) INTO v_audit FROM public.ims_device_audit_events a
    JOIN public.ims_device_registry d ON d.id=a.device_id
    WHERE d.installation_id='a0000000-0000-0000-0000-000000000001' AND a.action='device_health_state_changed';
  IF v_health <> 'warning' OR v_sync IS NULL OR v_telemetry <> 1 OR v_audit <> 1 OR v_reminder_service IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Telemetry, last-sync update and health audit were not persisted atomically';
  END IF;
END $test$;


-- Regional reminder policy is updated only through the service-role RPC and audited.
DO $test$
BEGIN
  IF has_function_privilege('authenticated','public.ims_upsert_reminder_policy(uuid,uuid,text,smallint,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must not execute reminder policy RPC';
  END IF;
END $test$;
SET ROLE service_role;
SELECT * FROM public.ims_upsert_reminder_policy(
  '20000000-0000-0000-0000-000000000001'::uuid,
  '00000000-0000-0000-0000-000000000003'::uuid,
  'rsm'::text,15::smallint,true
);
RESET ROLE;
DO $test$
DECLARE v_interval smallint; v_enabled boolean; v_audit integer;
BEGIN
  SELECT reminder_interval_minutes,is_enabled INTO v_interval,v_enabled
    FROM public.ims_reminder_policies
    WHERE region_unit_id='20000000-0000-0000-0000-000000000001';
  SELECT count(*) INTO v_audit FROM public.ims_device_audit_events
    WHERE action='reminder_policy_updated'
      AND after_data->>'region_unit_id'='20000000-0000-0000-0000-000000000001';
  IF v_interval <> 15 OR v_enabled IS NOT TRUE OR v_audit <> 1 THEN
    RAISE EXCEPTION 'Regional reminder policy and audit record were not saved correctly';
  END IF;
END $test$;


SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
SET request.headers = '{}';
DO $test$
DECLARE v_count integer; v_policy_count integer;
  ts bigint := floor(extract(epoch from statement_timestamp())*1000)::bigint;
  sig text;
BEGIN
  sig:=encode(extensions.hmac(convert_to('a0000000-0000-0000-0000-000000000004:'||ts::text,'UTF8'),decode(repeat('c',64),'hex'),'sha256'),'hex');
  PERFORM set_config('request.headers',jsonb_build_object('x-client-info','test; ims-device-proof=a0000000-0000-0000-0000-000000000004.'||ts::text||'.'||sig)::text,false);
  SELECT count(*) INTO v_policy_count FROM public.ims_reminder_policies
    WHERE region_unit_id='20000000-0000-0000-0000-000000000001';
  IF v_policy_count <> 1 THEN RAISE EXCEPTION 'RSM must read reminder policy for assigned Region'; END IF;
  SELECT count(*) INTO v_count FROM public.ims_device_audit_events
    WHERE action='reminder_policy_updated'
      AND after_data->>'region_unit_id'='20000000-0000-0000-0000-000000000001';
  IF v_count <> 1 THEN RAISE EXCEPTION 'RSM must read reminder policy audit for assigned Region only'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
DO $test$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.ims_reminder_policies;
  IF v_count <> 0 THEN RAISE EXCEPTION 'SO must not read regional RSM reminder policy'; END IF;
END $test$;
RESET ROLE;


DO $test$
BEGIN
  IF has_function_privilege('authenticated','public.ims_record_alert_delivery(uuid,uuid,uuid,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must not execute alert delivery RPC';
  END IF;
END $test$;
INSERT INTO public.ims_reminder_jobs(device_id,owner_user_id,reporting_date,alert_type,scheduled_for,idempotency_key,payload)
SELECT id,owner_user_id,current_date,'so_ims_reminder',now(),'ims-test-alert-delivery-001','{"message":"Test alert"}'::jsonb
FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001';
SET ROLE service_role;
SELECT * FROM public.ims_record_alert_delivery(
  (SELECT id FROM public.ims_reminder_jobs WHERE idempotency_key='ims-test-alert-delivery-001'),
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-000000000001'::uuid,
  'local_tts'::text,'delivered'::text,'Spoken by local TTS.'::text
);
RESET ROLE;
DO $test$
DECLARE v_status text; v_events integer;
BEGIN
  SELECT status INTO v_status FROM public.ims_reminder_jobs WHERE idempotency_key='ims-test-alert-delivery-001';
  SELECT count(*) INTO v_events FROM public.ims_alert_delivery_events
    WHERE job_id=(SELECT id FROM public.ims_reminder_jobs WHERE idempotency_key='ims-test-alert-delivery-001')
      AND result='delivered';
  IF v_status <> 'delivered' OR v_events <> 1 THEN
    RAISE EXCEPTION 'Alert delivery receipt and job status were not committed atomically';
  END IF;
END $test$;


DO $test$
DECLARE v_message text; v_rejected boolean := false;
BEGIN
  BEGIN
    PERFORM * FROM public.ims_create_device_registration(
      '00000000-0000-0000-0000-000000000001'::uuid,
      '00000000-0000-0000-0000-000000000001'::uuid,
      'a0000000-0000-0000-0000-000000000021'::uuid,
      'web_browser'::text,
      '50000000-0000-0000-0000-000000000001'::uuid,
      'so'::text,'SO1'::text,'SO One'::text,'Browser'::text,'Web'::text,
      'Browser OS'::text,'Web'::text,'primary'::text,'pending_asm_review'::text,
      'asm_recommendation'::text,'so'::text,'Test web registration rejection.'::text
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    v_rejected := v_message LIKE 'SO, ASM and RSM accounts must register from the native Android app%';
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'SO web-browser registration was not rejected by the database RPC'; END IF;
END $test$;

SET ROLE service_role;
SELECT * FROM public.ims_create_device_registration(
  '00000000-0000-0000-0000-000000000001'::uuid,
  '00000000-0000-0000-0000-000000000001'::uuid,
  'a0000000-0000-0000-0000-000000000022'::uuid,
  'native_android'::text,
  '50000000-0000-0000-0000-000000000001'::uuid,
  'so'::text,'SO1'::text,'SO One'::text,'Samsung'::text,'Galaxy Test'::text,
  'Android 15'::text,'0.1.0'::text,'secondary'::text,'pending_asm_review'::text,
  'asm_recommendation'::text,'so'::text,'Native Android installation registration test.'::text
);
RESET ROLE;
DO $test$
DECLARE v_platform text; v_status text;
BEGIN
  SELECT installation_type,status INTO v_platform,v_status FROM public.ims_device_registry
    WHERE installation_id='a0000000-0000-0000-0000-000000000022';
  IF v_platform <> 'native_android' OR v_status <> 'pending_asm_review' THEN
    RAISE EXCEPTION 'Native Android registration did not persist the correct platform and approval state';
  END IF;
END $test$;

SELECT 'IMS device, native registration, telemetry, reminder policy, alert delivery and scoped audit tests passed' AS result;



-- Final decision coverage: RSM rejection for ASM and Division Manager decision for RSM.
INSERT INTO public.ims_device_registry(
  owner_user_id,installation_id,org_unit_id,role_snapshot,employee_code_snapshot,
  employee_name_snapshot,device_designation,status
) VALUES
(
  '00000000-0000-0000-0000-000000000002',
  'a0000000-0000-0000-0000-000000000031',
  '30000000-0000-0000-0000-000000000001',
  'asm','ASM1','ASM One','secondary','pending_rsm_decision'
),
(
  '00000000-0000-0000-0000-000000000003',
  'a0000000-0000-0000-0000-000000000032',
  '20000000-0000-0000-0000-000000000001',
  'rsm','RSM1','RSM One','secondary','pending_division_manager'
);

SET ROLE service_role;
SELECT * FROM public.ims_apply_device_decision(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000031'),
  '00000000-0000-0000-0000-000000000003','rsm',
  'rsm_decision','rejected','RSM final rejection of ASM device.',
  'pending_rsm_decision','rejected'
);
SELECT * FROM public.ims_apply_device_decision(
  (SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000032'),
  '00000000-0000-0000-0000-000000000007','division_manager',
  'division_manager_decision','approved','Division Manager final approval of RSM device.',
  'pending_division_manager','approved_active'
);
RESET ROLE;

DO $test$
DECLARE asm_status text; rsm_status text; asm_audit integer; rsm_audit integer;
BEGIN
  SELECT status INTO asm_status FROM public.ims_device_registry
    WHERE installation_id='a0000000-0000-0000-0000-000000000031';
  SELECT status INTO rsm_status FROM public.ims_device_registry
    WHERE installation_id='a0000000-0000-0000-0000-000000000032';
  SELECT count(*) INTO asm_audit FROM public.ims_device_audit_events
    WHERE device_id=(SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000031')
      AND action='rsm_decision';
  SELECT count(*) INTO rsm_audit FROM public.ims_device_audit_events
    WHERE device_id=(SELECT id FROM public.ims_device_registry WHERE installation_id='a0000000-0000-0000-0000-000000000032')
      AND action='division_manager_decision';
  IF asm_status <> 'rejected' OR asm_audit <> 1 THEN
    RAISE EXCEPTION 'RSM final rejection of ASM device was not committed with audit.';
  END IF;
  IF rsm_status <> 'approved_active' OR rsm_audit <> 1 THEN
    RAISE EXCEPTION 'Division Manager final approval of RSM device was not committed with audit.';
  END IF;
END $test$;

-- Silent-device detection uses the approved 30-minute default and Admin-configured scan cadence.
UPDATE public.ims_device_registry
SET last_seen_at=now()-interval '45 minutes',activated_at=now()-interval '2 hours'
WHERE installation_id='a0000000-0000-0000-0000-000000000001';
UPDATE public.ims_device_alert_escalation_settings
SET offline_after_minutes=30,health_check_interval_minutes=1,last_health_check_at=null
WHERE id=true;
SET ROLE service_role;
SELECT public.ims_detect_silent_devices();
RESET ROLE;
DO $test$
DECLARE v_alert integer; v_recipients integer;
BEGIN
  SELECT count(*) INTO v_alert FROM public.ims_device_alerts a
  JOIN public.ims_device_registry d ON d.id=a.device_id
  WHERE d.installation_id='a0000000-0000-0000-0000-000000000001'
    AND a.alert_type='device_offline' AND a.status<>'resolved';
  SELECT count(*) INTO v_recipients FROM public.ims_device_alert_escalation_events e
  JOIN public.ims_device_alerts a ON a.id=e.alert_id
  JOIN public.ims_device_registry d ON d.id=a.device_id
  WHERE d.installation_id='a0000000-0000-0000-0000-000000000001'
    AND a.alert_type='device_offline' AND e.escalation_level=0
    AND e.target_role IN ('so','asm');
  IF v_alert<>1 OR v_recipients<2 THEN
    RAISE EXCEPTION 'Silent SO device detection must create an offline alert and notify SO plus responsible ASM.';
  END IF;
END $test$;

-- Atomic rate-limit windows permit the configured count and reject the next request.
SET ROLE service_role;
DO $rate$
DECLARE v_allowed boolean;
BEGIN
  SELECT allowed INTO v_allowed FROM public.ims_consume_rate_limit('ims-test:rate-limit-bucket',2,60);
  IF NOT v_allowed THEN RAISE EXCEPTION 'First rate-limited request should be allowed.'; END IF;
  SELECT allowed INTO v_allowed FROM public.ims_consume_rate_limit('ims-test:rate-limit-bucket',2,60);
  IF NOT v_allowed THEN RAISE EXCEPTION 'Second rate-limited request should be allowed.'; END IF;
  SELECT allowed INTO v_allowed FROM public.ims_consume_rate_limit('ims-test:rate-limit-bucket',2,60);
  IF v_allowed THEN RAISE EXCEPTION 'Third rate-limited request should be rejected.'; END IF;
END $rate$;
RESET ROLE;

-- Alert acknowledgement and verified resolution update state and append audit atomically.
SET ROLE service_role;
DO $alert_actions$
DECLARE v_alert uuid; v_device uuid; v_owner uuid; v_status text;
BEGIN
  SELECT a.id,d.id,d.owner_user_id INTO v_alert,v_device,v_owner
  FROM public.ims_device_alerts a
  JOIN public.ims_device_registry d ON d.id=a.device_id
  WHERE d.installation_id='a0000000-0000-0000-0000-000000000001'
    AND a.alert_type='device_offline' AND a.status<>'resolved'
  ORDER BY a.opened_at DESC LIMIT 1;
  IF v_alert IS NULL THEN RAISE EXCEPTION 'Expected silent-device alert for atomic action test.'; END IF;
  SELECT status INTO v_status FROM public.ims_acknowledge_device_alert(v_alert,v_owner,'so','Automated acknowledgement test.');
  IF v_status<>'acknowledged' THEN RAISE EXCEPTION 'Alert acknowledgement did not update state.'; END IF;
  SELECT status INTO v_status FROM public.ims_start_device_alert_work(v_alert,v_owner,'so','Automated start-work test.');
  IF v_status<>'in_progress' THEN RAISE EXCEPTION 'Alert did not enter In Progress state.'; END IF;
  PERFORM * FROM public.ims_submit_device_telemetry(
    v_device,v_owner,90::smallint,false,'wifi',true,true,true,true,false,true,true,
    'Android 15','1.0.0','healthy',true
  );
  SELECT status INTO v_status FROM public.ims_resolve_device_alert(
    v_alert,v_owner,'so','Automated verified recovery test.',jsonb_build_object('test',true)
  );
  IF v_status<>'resolved' THEN RAISE EXCEPTION 'Verified alert resolution did not update state.'; END IF;
END $alert_actions$;
RESET ROLE;
DO $alert_audit$
DECLARE v_status text; v_ack integer; v_resolve integer;
BEGIN
  SELECT a.status INTO v_status FROM public.ims_device_alerts a
  JOIN public.ims_device_registry d ON d.id=a.device_id
  WHERE d.installation_id='a0000000-0000-0000-0000-000000000001'
    AND a.alert_type='device_offline' ORDER BY a.opened_at DESC LIMIT 1;
  SELECT count(*) INTO v_ack FROM public.ims_device_audit_events e
  JOIN public.ims_device_alerts a ON e.device_id=a.device_id
  JOIN public.ims_device_registry d ON d.id=a.device_id
  WHERE d.installation_id='a0000000-0000-0000-0000-000000000001'
    AND e.action='device_alert_acknowledged';
  SELECT count(*) INTO v_resolve FROM public.ims_device_audit_events e
  JOIN public.ims_device_alerts a ON e.device_id=a.device_id
  JOIN public.ims_device_registry d ON d.id=a.device_id
  WHERE d.installation_id='a0000000-0000-0000-0000-000000000001'
    AND e.action='device_alert_resolved';
  IF v_status<>'resolved' OR v_ack<1 OR v_resolve<1 THEN
    RAISE EXCEPTION 'Atomic alert actions must preserve acknowledgement and resolution audit records.';
  END IF;
END $alert_audit$;
