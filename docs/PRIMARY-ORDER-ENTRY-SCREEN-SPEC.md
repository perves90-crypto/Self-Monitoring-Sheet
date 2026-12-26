# Primary Demand — Order Entry Screen Specification

Date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: UI/behavior specification only; no production schema, stock mutation, or deployment.

## 1. Page identity and Depot header

- The page is a single **Primary Demand — Order Entry** workspace.
- Display the full Depot name prominently at the top, before the SKU list.
- The Depot must be resolved from the authorized order context (for example, the Distributor/DB's assigned depot or an explicitly permitted depot selection). Do not trust a client-supplied depot ID without server-side scope validation.
- Keep the Depot name visible while scrolling (sticky header is preferred where practical).
- Persist the validated Depot identity/name on the submitted order as a snapshot, so the document continues to identify the Depot used at submission.
- Users must not be able to submit an order against a Depot outside their permitted scope.

## 2. One-page SKU presentation

- Do not require the user to open a SKU picker, select one SKU at a time, or use a separate SKU-selection modal.
- Show the complete eligible SKU catalogue for the authorized order context on one page.
- Organize rows by **Category → Sub Category → SKU → SKU Code**.
- Show SKU name and SKU Code together so the user can identify the exact item.
- Provide an inline DO Quantity input on each SKU row.
- Keep the list vertically scrollable. Avoid horizontal scrolling for the primary workflow; use compact columns and responsive layout.
- Category and Sub Category headings may visually group the rows, but the default view should expose all eligible SKU rows without requiring repeated expand/collapse actions.
- The order summary should show the total number of SKU lines and total order quantity/value, using server-authoritative prices.

## 3. Stock and quantity columns

Each SKU row should display, at minimum:

1. Depot Stock
2. Unapproved Demand — quantities reserved by submitted orders that have not yet been approved
3. Approved Undelivered — approved quantities not yet dispatched/delivered
4. Available Stock
5. DO Quantity — inline user input

The screen must clearly distinguish unapproved reservations from approved undelivered quantities. Do not combine them into an ambiguous single status.

### Stock calculation guardrail

The intended stock reservation lifecycle is:

- On successful DO submission, reserve the requested SKU quantity immediately and show it as Unapproved Demand.
- Approval moves that same reservation from Unapproved Demand to Approved Undelivered; it must not reserve/deduct the same quantity a second time.
- Rejection or permitted cancellation releases the reservation back to availability.
- Dispatch/delivery reduces physical Depot Stock and reduces the corresponding Approved Undelivered quantity by the same dispatched quantity.
- A partial dispatch leaves the undispatched remainder in Approved Undelivered.

The exact Available Stock arithmetic must be finalized only after the authoritative Depot stock source, reservation source, and meaning of the existing stock ledger are verified. Do not subtract the same reservation twice. Do not mutate or repurpose the existing Supply Chain demand workflow or stock processes as a shortcut.

## 4. DO quantity validation

- Blank or zero DO quantity means no line is requested.
- Reject negative, malformed, non-finite, or unsupported precision quantities.
- A requested quantity may not exceed the server-calculated Available Stock for that SKU and Depot.
- Validate quantity both in the UI for immediate feedback and again on the server/database.
- On submit, perform the stock check and reservation atomically with appropriate row locks or an equivalent concurrency-safe mechanism.
- Concurrent orders must not reserve the same available stock.
- Use an idempotency key so retries cannot create duplicate reservations.
- Return a clear SKU-specific error if stock changed before submission; preserve the user's other entered quantities where safe.

## 5. Pricing and document integrity

- Primary base price remains the SKU Master DP Rate, read by the server and snapshotted at submission according to the approved order policy.
- Never trust a client-supplied price.
- Conditional VAT is applied only when an authorized applicable tax rule requires it; otherwise VAT is zero. Do not assume DP Rate is VAT-inclusive or VAT-exclusive.
- Depot identity, SKU identity, SKU description, quantity, DP Rate snapshot and applicable tax snapshot must be retained on the order document.

## 6. Data ownership and implementation boundary

- This is a new, standalone Primary Demand screen.
- Reuse existing Distributor/DB, Depot, organization hierarchy and SKU master records only after server-side scope and tenant validation.
- Do not reuse, rename, redirect to, or mutate existing Supply Chain Demand tables, approval RPCs, role assignments or navigation.
- Do not treat the existing stock movement ledger as a reservation ledger without verifying its authoritative source and semantics.
- This specification does not authorize a production migration, RPC deployment, stock mutation, or release.


## 8. Global minimum-SKU-value balance gate

- Keep the Distributor's authoritative Available Balance visible in the page header, alongside the current DO total and remaining balance.
- Determine the minimum eligible SKU order value from the lowest valid minimum order quantity/pack multiple multiplied by that SKU's server-authoritative DP Rate (plus VAT only when an authorized applicable tax rule requires it).
- Recalculate the remaining balance as DO quantities change.
- While remaining Available Balance is sufficient to cover at least the minimum valid order value of one eligible SKU, quantity inputs may remain enabled, subject to each SKU's own stock and financial validation.
- As soon as remaining Available Balance falls below that minimum eligible SKU order value, disable **all** DO Quantity inputs across the entire page, not merely the SKU that caused the threshold to be crossed.
- Show a prominent, clear message such as **“BALANCE TOO LOW — NO FURTHER ORDERS ALLOWED”** and explain that the remaining balance cannot cover the minimum eligible SKU order.
- Re-enable all quantity inputs only when a fresh authoritative balance calculation shows sufficient balance again.
- The client may preview this state, but the server must independently validate the same threshold at submission. Never trust a client-supplied balance, DP Rate, VAT, or minimum quantity.
- If minimum order quantity/pack multiple is missing or ambiguous for an eligible SKU, do not invent a value; resolve the SKU's valid order-unit rule before enabling this global gate.

## 9. Acceptance checks for the screen

- The authorized Depot name is visible at the top and remains identifiable while scrolling.
- Every eligible SKU is available on the same page in Category/Sub Category order.
- SKU name and SKU Code are visible.
- Stock columns distinguish Depot Stock, Unapproved Demand, Approved Undelivered and Available Stock.
- DO Quantity is entered inline per SKU.
- The page can be vertically scrolled through the full SKU list.
- Over-available quantity is blocked in the UI and independently rejected by the server.
- Submit immediately reserves stock; approval transfers the reservation status without double deduction; rejection/cancellation releases it; dispatch reduces physical and approved-undelivered quantities consistently.
- Existing Supply Chain and other Demand workflows remain unchanged.
