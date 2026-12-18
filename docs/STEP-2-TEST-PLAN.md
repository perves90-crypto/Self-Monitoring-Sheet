# Step 2 Verification Plan

This schema is a development migration draft, not yet a production database deployment.

## Required tests before approval
- [ ] Apply migration to a fresh Supabase test project.
- [ ] Insert multiple Zones, Regions, ASM Areas and at least 5,000 SO records without changing schema.
- [ ] Verify parent-type validation rejects Region under Region, Area under Zone, SO under Region.
- [ ] Verify child selectors filter by selected parent and paginate/search.
- [ ] Verify SO user can read own descendants/scope only.
- [ ] Verify ASM sees only assigned Area descendants.
- [ ] Verify Region and Zone managers see only their assigned tree.
- [ ] Verify National Admin sees all active business records.
- [ ] Verify a transfer does not alter historical daily_sales_entries hierarchy snapshots.
- [ ] Verify zero-sales day stays Working Day unless calendar status explicitly equals off_day.
- [ ] Verify cycle date examples: Dec 2026 => Nov 25–Dec 31; Jan 2027 => Dec 25–Jan 31.
- [ ] Add write policies and approval workflow only after role tests.
- [ ] Reconcile formulas and report totals against the supplied Excel workbook.
