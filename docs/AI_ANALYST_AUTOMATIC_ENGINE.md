# Automatic AI Analyst Engine

## Delivery model
- Approved Sales/IMS report changes invoke the producer from a database trigger.
- A Supabase-managed PostgreSQL cron job seeds all active tenant readiness states and rechecks active DB Points every 15 minutes, even when no employees are logged in.
- No browser session, manually supplied employee, Gemini key, service-role key in the browser, or paid external scheduler is required.
- Notifications are dispatched through the existing server-only notification dispatch function.
- The engine is deterministic and explainable. It does not modify Order, IMS, Target, Stock, Supply, Delivery, or Approval records.

## Six analyst readiness
1. AI Sales Analyst — ready from approved Sales/IMS + monthly target records.
2. AI Field Force & Coaching Analyst — ready from SO assignments and approved report history. It says “no approved report recorded”; it does not claim zero sales or market absence.
3. DB Point Lifting & Stock Analyst — ready from central DB stock snapshots, SKU reorder levels and the append-only stock ledger.
4. SKU Movement & Sales Gap Analyst — ready from approved SKU-level IMS and monthly targets.
5. Demand, Stockout & Supply Gap Analyst — partial: compares active distributor demand with recorded DB Point stock and flags aged Depot handoffs. It does not claim depot shortage or delivery failure because depot inventory and dispatch/receipt confirmations are not yet connected.
6. Management/Performance Analyst — ready from approved IMS and reporting-cycle targets.

The readiness table records the state per Company/Concern from the first scheduler run, even when there are no valid approved reports yet. The Stock and Demand source schemas were installed from the reviewed central module migrations. The analyst readiness registry records full or partial capability; it never treats the mere presence of an unrelated table as proof of available stock or delivery data.

## Calculation rules
- Only approved, non-deleted, non-rolled-back reports are included.
- Target-to-date uses the reporting cycle's elapsed working days. A day is excluded only if explicitly marked in sales_work_calendar as weekly_off, holiday, or off_day; missing sales are never interpreted as an off day.
- SKU and DB Point warnings compare approved cumulative IMS to the elapsed-working-day share of monthly target, but require at least three distinct approved report dates in the current cycle to avoid overreacting to sparse initial data.
- Duplicate notification identity is stable per concern, DB Point, SKU/cycle or SO/last-report/threshold. Repeated runs update the same observation and do not create duplicate recipient assignments.
- SO inactivity warnings require at least three distinct approved report dates in the prior 30 days and count only explicitly working days. The message distinguishes missing approved reporting from zero sales.
- Stock balance and reorder alerts use central DB stock snapshots and the append-only ledger. Demand pressure compares requested cartons with the recorded distributor DB balance. Aged Depot handoff alerts use the existing demand workflow. Depot stock, dispatch, transit and receipt quantities are not fabricated.

## Testing and rollout
- Run the repository Vitest suite and TypeScript/Vite build.
- Validate migration against the current Production schema before applying it.
- After deployment, verify the cron job, trigger, readiness registry, RLS and dispatch function permissions.
- Run supabase/tests/ai_analyst_automatic_engine_contract.sql after migration. Use isolated synthetic tests (never insert fixtures into live sales/stock tables) for duplicate keys, tenant separation, target pace, off-day handling and 3/6/10-day inactivity.
- Production notifications are generated only from real approved records after the migration is installed. No demo records are inserted.
