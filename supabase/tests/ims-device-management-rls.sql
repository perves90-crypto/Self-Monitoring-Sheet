-- RLS scope regression tests for the IMS device foundation.
INSERT INTO auth.users(id) VALUES
('00000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000002'),
('00000000-0000-0000-0000-000000000003'),
('00000000-0000-0000-0000-000000000004'),
('00000000-0000-0000-0000-000000000005');

INSERT INTO public.org_units(id,parent_id) VALUES
('10000000-0000-0000-0000-000000000001',NULL), -- Division
('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'), -- Region
('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001'), -- Area 1
('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'), -- DB 1
('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001'), -- SO 1
('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001'), -- Area 2
('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002'), -- DB 2
('50000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002'); -- SO 2

INSERT INTO public.user_scope_assignments(user_id,role,org_unit_id) VALUES
('00000000-0000-0000-0000-000000000001','so','50000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000002','asm','30000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000003','rsm','20000000-0000-0000-0000-000000000001'),
('00000000-0000-0000-0000-000000000004','so','50000000-0000-0000-0000-000000000002'),
('00000000-0000-0000-0000-000000000005','head_of_sales',NULL);

INSERT INTO public.ims_device_registry(owner_user_id,installation_id,org_unit_id,role_snapshot,employee_code_snapshot,employee_name_snapshot,status)
VALUES
('00000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','so','SO1','SO One','approved_active'),
('00000000-0000-0000-0000-000000000004','a0000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000002','so','SO2','SO Two','approved_active'),
('00000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001','asm','ASM1','ASM One','approved_active'),
('00000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','rsm','RSM1','RSM One','approved_active');

INSERT INTO public.ims_device_role_permissions(user_id,capability_key,scope_unit_id,granted_by)
VALUES ('00000000-0000-0000-0000-000000000005','ims_device_read_all_so',NULL,'00000000-0000-0000-0000-000000000003');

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

-- Explicit Head of Sales capability sees SO devices only.
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000005';
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.ims_device_registry;
  IF n <> 2 THEN RAISE EXCEPTION 'Head of Sales capability expected 2 SO devices, got %', n; END IF;
END $$;
RESET ROLE;

-- Authenticated users have no direct INSERT privilege on the registry.
DO $$
BEGIN
  IF has_table_privilege('authenticated','public.ims_device_registry','INSERT') THEN
    RAISE EXCEPTION 'Authenticated role unexpectedly has direct INSERT privilege';
  END IF;
END $$;

SELECT 'IMS device RLS tests passed' AS result;
