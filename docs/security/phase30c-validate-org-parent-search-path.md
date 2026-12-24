# Phase 30C — Exact Mutable Search Path Finding

**Production project:** `ezfgtfkdjcfhkblnmsxl`  
**Finding:** Supabase Security Advisor `function_search_path_mutable`

## Confirmed live finding

The current Security Advisor result reports exactly one affected function:

- `public.validate_org_parent()`
- Function kind: PL/pgSQL trigger function
- `SECURITY DEFINER`: false
- Function-level `proconfig`: NULL (no function-level search_path)
- Owner: `postgres`
- Active trigger: `public.org_units.trg_validate_org_parent`
- Trigger timing/events: BEFORE INSERT OR UPDATE OF parent_id, unit_type, FOR EACH ROW
- Trigger enabled state: `O` (enabled)

The function body validates root/parent unit types and prevents hierarchy cycles. Its relation references are explicitly schema-qualified as `public.org_units`; it does not rely on an unqualified application table reference.

This is separate from the 11 SECURITY DEFINER functions that are executable by anon.

## Proposed minimal remediation (not applied)

After a disposable PostgreSQL regression test, set a fixed function-level search path:

```sql
ALTER FUNCTION public.validate_org_parent()
  SET search_path = pg_catalog;
```

Rationale:
- The function is SECURITY INVOKER, not SECURITY DEFINER.
- Its application table references are already schema-qualified.
- The function uses built-in PostgreSQL types/operators and PL/pgSQL control flow.
- `pg_catalog` provides a fixed, trusted search path and avoids role-controlled schema resolution.
- This changes only the function configuration; it does not rewrite the body or alter the trigger definition.

Do not apply this to production until the isolated test proves the current hierarchy validation behavior is unchanged.

## Required isolated regression checks

1. Confirm the function remains SECURITY INVOKER.
2. Apply the proposed ALTER FUNCTION in a disposable PostgreSQL database.
3. Confirm `pg_proc.proconfig` contains `search_path=pg_catalog`.
4. Confirm `trg_validate_org_parent` remains enabled and attached to `public.org_units` with the same BEFORE INSERT / UPDATE OF parent_id, unit_type definition.
5. Insert a valid root Zone and valid child hierarchy rows; they must succeed.
6. Attempt a non-Zone root, an invalid parent/child type pair, a missing parent, self-parenting, and a hierarchy cycle; each must fail with the expected validation behavior.
7. Re-run the Security Advisor after any separately approved production change and confirm this specific finding is cleared.

## Explicit non-actions

No production function configuration, trigger, data, RLS, grants, migration, Auth setting, or deployment was changed. This is a documentation-only remediation proposal. Production execution requires a separate explicit approval after the isolated regression test and impact are presented.
