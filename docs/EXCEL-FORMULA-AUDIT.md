# Excel Formula Audit — Self Monitoring Sheet

Audit source: `Self Monitorning Sheet.xlsx` (original workbook) and `SKU List.xlsx`.
Audit date: 2026-12-18.

## Workbook structure observed
- Start Here
- Control
- SO Master
- ASM Master
- SKU Master
- Monthly Targets
- Daily Entry
- SO Dashboard
- ASM Dashboard
- RSM Dashboard
- Self Monitorning Sheet

## Confirmed calculation logic in the workbook
1. Monthly target grain: one row per SO + SKU + reporting month.
2. Till-now sales: sum Daily Entry cartons for matching SO ID and SKU Code, from Control Month Start through Control Report Date, inclusive.
3. Achievement: Till Now Cartons / Target Cartons; zero when target is zero.
4. Balance: max(Target Cartons - Till Now Cartons, 0).
5. RDT: round up Balance / Remaining Working Days; blank when no remaining working days.
6. SO dashboard totals aggregate monthly target rows by SO; SKU rows aggregate by SO + SKU.
7. ASM dashboard aggregates monthly targets by ASM; RSM dashboard aggregates totals and SKU performance.

## Risks and gaps to resolve before production calculations
- Fixed validation/data ranges cap SO Master at rows 4:203, ASM Master at 4:53, SKU Master at 4:103, Monthly Targets at 4:1003, and Daily Entry at 4:10003. The application must use dynamic database queries and pagination instead.
- Control currently relies on manually entered Total Working Days and Elapsed Working Days. Production must calculate these from explicit Working Day / Off Day calendar records. A zero-sales day remains a working day unless explicitly marked Off Day.
- Existing workbook month start/end uses calendar month (Control B4/B5). The approved app cycle is previous month 25th through selected month end; the monthly display can still show 1st through month end.
- Formula cells contain Excel compatibility markers such as `_xlfn.IFERROR` and `_xlfn.SUMIFS`. Reimplement the underlying logic in tested TypeScript/SQL rather than copying formula strings.
- The standalone `Self Monitorning Sheet` sheet contains only one active formula (remaining working days); it is a visual template, not the authoritative calculation source.
- Master sheets have no populated business master data in the original workbook; SKU identity should be sourced from the separately supplied SKU list and verified before loading.
- Daily Entry currently validates SO and SKU independently but does not enforce that an SO is active, has a valid DB Point, or that the sales date belongs to an allowed reporting cycle. Application/database validation must enforce these rules.

## Application calculation contract (baseline)
- All sales quantities are cartons as in the source workbook.
- Sales aggregation key: SO ID + SKU Code + Sales Date; production must prevent duplicate submissions for the same SO/SKU/date or define an explicit correction workflow.
- Report period boundaries are inclusive.
- Achievement = cumulative sales / target, safely returning 0 for zero target.
- Balance = max(target - cumulative sales, 0).
- RDT = ceiling(balance / remaining working days), and is blank/zero-display when remaining working days is zero according to UI convention.
- Working-day counts derive only from explicitly selected calendar status. No inference from sales activity.
- Keep source hierarchy snapshots for all submitted sales and make them searchable by DB Point and higher levels.

## Not yet certified
This is a structural/formula audit, not a complete numerical reconciliation. The workbook has no populated SO/ASM/SKU master data or daily sales sample rows to independently verify calculated totals. Before production, create controlled test fixtures and compare app outputs against manually calculated expected results for zero target, zero remaining days, off days, date boundaries, SO reassignment, and multiple SKU aggregation.
