-- READ-ONLY CATALOG PREFLIGHT — Primary Finance Approval
-- SELECT-only inventory. Safe for review; do not treat output as proof of business
-- authority or readiness. Run only in an explicitly authorized disposable/non-prod
-- environment first. No DDL, DML, DCL, RPC invocation, or data-row reads.
--
-- IMPORTANT:
-- 1) This checks the catalog of the database to which the operator is connected.
-- 2) It does not connect to Supabase, verify project identity, or compare migration
--    history with Git. Verify target project and migration history separately.
-- 3) Candidate/source/reconciliation table names are intentionally NOT guessed.
--    Discover actual deployed names in result set 6 before drafting any FK/RPC.
-- 4) Run with a read-only database role. Do not paste credentials into this file.

-- 1. Environment identity and PostgreSQL version (operator must independently
--    confirm the Supabase project/ref and environment before running).
select current_database() as database_name,
       current_user as database_role,
       current_setting('server_version') as postgres_version,
       current_schema() as current_schema,
       current_setting('transaction_read_only') as transaction_read_only;

-- 2. Exact proposed Finance review/event and permission-registry relation presence.
with expected(schema_name, relation_name, purpose) as (
  values
    ('public','primary_finance_approval_reviews','proposed finance review records'),
    ('public','primary_finance_approval_events','proposed append-only finance review events'),
    ('public','primary_permission_definitions','proposed Primary permission catalogue'),
    ('public','primary_permission_grants','proposed Primary permission grants'),
    ('public','primary_permission_grant_events','proposed Primary permission grant audit')
)
select e.schema_name, e.relation_name, e.purpose,
       c.relkind,
       case when c.oid is null then 'MISSING'
            when c.relkind in ('r','p') then 'TABLE'
            when c.relkind='v' then 'VIEW'
            when c.relkind='m' then 'MATERIALIZED VIEW'
            when c.relkind='f' then 'FOREIGN TABLE'
            else 'OTHER' end as observed_kind
from expected e
left join pg_namespace n on n.nspname=e.schema_name
left join pg_class c on c.relnamespace=n.oid and c.relname=e.relation_name
order by e.schema_name, e.relation_name;

-- 3. Columns for the proposed review/audit/permission objects, if present.
select table_schema, table_name, ordinal_position, column_name,
       data_type, udt_schema, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema='public'
  and table_name in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by table_name, ordinal_position;

-- 4. Constraints and their definitions for those objects.
select n.nspname as schema_name, t.relname as table_name,
       con.conname as constraint_name,
       case con.contype when 'p' then 'PRIMARY KEY'
                        when 'f' then 'FOREIGN KEY'
                        when 'u' then 'UNIQUE'
                        when 'c' then 'CHECK'
                        when 'x' then 'EXCLUSION'
                        else con.contype::text end as constraint_type,
       pg_get_constraintdef(con.oid, true) as definition,
       con.convalidated as is_validated
from pg_constraint con
join pg_class t on t.oid=con.conrelid
join pg_namespace n on n.oid=t.relnamespace
where n.nspname='public'
  and t.relname in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by t.relname, con.conname;

-- 5. Indexes and triggers on the proposed objects.
select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname='public'
  and tablename in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by tablename, indexname;

select n.nspname as schema_name, c.relname as table_name,
       tr.tgname as trigger_name, pg_get_triggerdef(tr.oid, true) as definition,
       tr.tgenabled as enabled_state
from pg_trigger tr
join pg_class c on c.oid=tr.tgrelid
join pg_namespace n on n.oid=c.relnamespace
where not tr.tgisinternal
  and n.nspname='public'
  and c.relname in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by c.relname, tr.tgname;

-- 6. Discover actual candidate/source/reconciliation and Finance ledger objects.
--    These are discovery candidates only, not asserted canonical sources.
select n.nspname as schema_name, c.relname as relation_name,
       case c.relkind when 'r' then 'TABLE' when 'p' then 'PARTITIONED TABLE'
                      when 'v' then 'VIEW' when 'm' then 'MATERIALIZED VIEW'
                      when 'f' then 'FOREIGN TABLE' else c.relkind::text end as kind
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname not in ('pg_catalog','information_schema')
  and n.nspname not like 'pg_toast%'
  and (
    c.relname ilike '%finance%' or c.relname ilike '%balance%'
    or c.relname ilike '%payment%' or c.relname ilike '%opening%'
    or c.relname ilike '%reconcil%' or c.relname ilike '%import%'
    or c.relname ilike '%primary%'
  )
order by n.nspname, c.relname;

-- 7. Discover membership, tenant, user and Distributor relation candidates.
--    Inspect exact columns/keys separately; names alone do not establish authority.
select n.nspname as schema_name, c.relname as relation_name,
       c.relkind as relation_kind
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname not in ('pg_catalog','information_schema')
  and (
    c.relname ilike '%concern%' or c.relname ilike '%compan%'
    or c.relname ilike '%membership%' or c.relname ilike '%scope%'
    or c.relname ilike '%distributor%' or c.relname ilike '%location%'
    or c.relname ilike '%user_profile%'
  )
order by n.nspname, c.relname;

-- 8. RLS state and policies for the proposed objects.
select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public'
  and c.relname in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by c.relname;

select schemaname, tablename, policyname, permissive,
       roles, cmd, qual, with_check
from pg_policies
where schemaname='public'
  and tablename in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by tablename, policyname;

-- 9. Routine inventory for likely approval/import/permission entry points.
--    Definitions may contain sensitive implementation details; restrict output.
select n.nspname as schema_name, p.proname as routine_name,
       pg_get_function_identity_arguments(p.oid) as identity_arguments,
       pg_get_function_result(p.oid) as result_type,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       pg_get_userbyid(p.proowner) as owner_name
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname not in ('pg_catalog','information_schema')
  and (
    p.proname ilike '%finance%' or p.proname ilike '%approval%'
    or p.proname ilike '%permission%' or p.proname ilike '%import%'
    or p.proname ilike '%balance%'
  )
order by n.nspname, p.proname, identity_arguments;

-- 10. Privilege inventory for proposed objects (when present).
select table_schema, table_name, grantee, privilege_type, is_grantable
from information_schema.role_table_grants
where table_schema='public'
  and table_name in (
    'primary_finance_approval_reviews',
    'primary_finance_approval_events',
    'primary_permission_definitions',
    'primary_permission_grants',
    'primary_permission_grant_events'
  )
order by table_name, grantee, privilege_type;

-- END: SELECT-only catalog inventory. No readiness decision is made by this script.
