-- READ-ONLY preflight for Self Monitoring System.
-- Safe to run in Supabase SQL Editor. This script does not create, update or delete anything.
with expected(table_name, feature_area, required_stage) as (
  values
    ('org_units','Organization','Existing core'),
    ('user_profiles','Identity','Existing core'),
    ('user_scope_assignments','Identity & authorization','Existing core'),
    ('role_permissions','Authorization','Existing core'),
    ('team_directory','Employee directory','Existing core'),
    ('sku_items','Product master','Existing core'),
    ('daily_sales_entries','Sales management','Existing core'),
    ('monthly_targets','Sales management','Existing core'),
    ('supply_chain_locations','Supply Chain locations','Required before activation'),
    ('supply_chain_role_assignments','Supply Chain roles','Required before activation'),
    ('supply_chain_distributors','Distributor master','Required before activation'),
    ('supply_chain_demands','Demand workflow','Required before activation'),
    ('supply_chain_demand_lines','Demand workflow','Required before activation'),
    ('supply_chain_demand_events','Demand audit','Required before activation'),
    ('supply_chain_factories','Factory master','Required before activation'),
    ('supply_chain_batches','Batch traceability','Required before activation'),
    ('supply_chain_production_entries','Factory production','Required before activation'),
    ('supply_chain_inventory_movements','Inventory ledger','Required before activation'),
    ('supply_chain_stock_balances','Inventory balances','Required before activation'),
    ('supply_chain_transfers','Factory-to-depot transfer','Required before activation'),
    ('supply_chain_transfer_lines','Factory-to-depot transfer','Required before activation'),
    ('supply_chain_dispatches','Depot dispatch','Required before activation'),
    ('supply_chain_dispatch_lines','Depot dispatch','Required before activation'),
    ('supply_chain_receipts','Distributor receiving','Required before activation'),
    ('supply_chain_receipt_lines','Distributor receiving','Required before activation'),
    ('supply_chain_distributor_stock','Distributor stock','Required before activation'),
    ('supply_chain_demand_routes','Alternate depot routing','Required before activation'),
    ('import_batches','Master data import','Required before bulk import'),
    ('import_row_errors','Master data import','Required before bulk import'),
    ('company_settings','Institution setup','Required before onboarding')
)
select e.feature_area,e.table_name,e.required_stage,
       case when t.table_name is null then 'MISSING' else 'PRESENT' end as live_status
from expected e
left join information_schema.tables t
  on t.table_schema='public' and t.table_name=e.table_name
order by case when t.table_name is null then 0 else 1 end,e.feature_area,e.table_name;

-- Function dependency checks for the currently versioned SKU & Stock ledger.
select f.function_name,
       case when p.oid is null then 'MISSING' else 'PRESENT' end as live_status
from (values
  ('sku_stock_can_access_db_code'),
  ('sku_stock_can_edit'),
  ('sku_stock_save_transfer'),
  ('sku_stock_commit_transfer'),
  ('sku_stock_save_db_stock')
) as f(function_name)
left join pg_proc p
  on p.pronamespace='public'::regnamespace and p.proname=f.function_name
order by f.function_name;

-- Migration-history table may not exist in manually provisioned projects.
select to_regclass('supabase_migrations.schema_migrations') as migration_history_table;
