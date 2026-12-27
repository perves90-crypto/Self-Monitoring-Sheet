import { readFileSync } from 'node:fs';

const migrationDraft = readFileSync(
  new URL('../../supabase/drafts/primary-demand-order-invoice-foundation-v3.sql', import.meta.url),
  'utf8',
);

describe('Primary Order / Invoice V3 SQL draft security contract', () => {
  it('remains explicitly non-executable and outside the migrations directory', () => {
    expect(migrationDraft).toMatch(/NON-EXECUTABLE REVIEW DRAFT V3/i);
    expect(migrationDraft).toMatch(/NOT EXECUTED/i);
    expect(migrationDraft).toMatch(/Keep in supabase\/drafts/i);
  });

  it('creates only the standalone Primary document tables', () => {
    for (const table of [
      'primary_orders',
      'primary_order_idempotency',
      'primary_order_lines',
      'primary_order_events',
      'primary_invoices',
      'primary_invoice_lines',
      'primary_invoice_events',
    ]) {
      expect(migrationDraft).toMatch(new RegExp(`create table public\\.${table}\\b`, 'i'));
    }
    expect(migrationDraft).not.toMatch(/alter table public\\.supply_chain_demand/i);
  });

  it('keeps order workflow submitted-only and does not invent an approval chain', () => {
    expect(migrationDraft).toMatch(/workflow_status text not null default 'submitted'[\\s\\S]*?check \\(workflow_status = 'submitted'\\)/i);
    expect(migrationDraft).toMatch(/Do not add approval-chain transitions until the user approves/i);
  });

  it('enforces server-authoritative DP pricing and conditional VAT rules', () => {
    expect(migrationDraft).toMatch(/SKU Master DP Rate only/i);
    expect(migrationDraft).toMatch(/Never TP Rate/i);
    expect(migrationDraft).toMatch(/VAT zero if no applicable authorized rule/i);
    expect(migrationDraft).toMatch(/vat_rate_basis_points is not null/i);
  });

  it('binds invoice lines to the exact source order line and location', () => {
    expect(migrationDraft).toMatch(/primary_invoice_lines_order_line_fk/i);
    expect(migrationDraft).toMatch(/source_order_line_id, order_id, company_id, concern_id, distributor_id, distributor_location_id, sku_id/i);
    expect(migrationDraft).toMatch(/primary_invoice_lines_invoice_fk/i);
  });

  it('protects immutable snapshots, append-only events and idempotency records', () => {
    for (const trigger of [
      'trg_primary_order_events_immutable',
      'trg_primary_invoice_events_immutable',
      'trg_primary_order_snapshot_guard',
      'trg_primary_invoice_snapshot_guard',
      'trg_primary_order_lines_immutable',
      'trg_primary_invoice_lines_immutable',
      'trg_primary_invoice_status_freeze',
      'trg_primary_order_idempotency_guard',
    ]) {
      expect(migrationDraft).toMatch(new RegExp(`create trigger ${trigger}\\b`, 'i'));
    }
    expect(migrationDraft).toMatch(/Only processing to completed idempotency transition is allowed/i);
  });

  it('enables RLS and revokes direct client access without adding client policies', () => {
    for (const table of [
      'primary_orders',
      'primary_order_idempotency',
      'primary_order_lines',
      'primary_order_events',
      'primary_invoices',
      'primary_invoice_lines',
      'primary_invoice_events',
    ]) {
      expect(migrationDraft).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
    }
    expect(migrationDraft).toMatch(/from public, anon, authenticated/i);
    expect(migrationDraft).not.toMatch(/create policy[\\s\\S]*?on public\\.primary_/i);
  });

  it('does not define privileged RPCs or grant a new workflow permission', () => {
    expect(migrationDraft).not.toMatch(/create\\s+(or replace\\s+)?function public\\.primary_(?!document_event_immutable|order_snapshot_guard|invoice_snapshot_guard|document_line_immutable|invoice_status_freeze|order_idempotency_guard)/i);
    expect(migrationDraft).toMatch(/Do not add an approval chain or permission grants without user approval/i);
  });
});
