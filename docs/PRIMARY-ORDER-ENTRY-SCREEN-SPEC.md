# Primary Demand — Order Entry Screen Specification

Date: 2026-12-27
Branch: `feature/ims-reminder-voice-alert`
Status: Approved UI direction/specification; implementation and production schema remain separate gated work. No production schema, stock mutation, or deployment is authorized by this document.

## 1. Page identity and Depot header

- The page is a single **Primary Demand / DB Order System** workflow, separate from Supply Chain Demand.
- Display the full authorized Depot name prominently at the top of the SKU entry step.
- Resolve Depot from the authorized Distributor/order context. Do not trust a client-supplied Depot ID without server-side scope validation.
- Keep the Depot name visible while scrolling where practical.
- Snapshot the validated Depot identity/name on the submitted order.
- Users must not submit against a Depot outside their permitted scope.

## 2. Step 1 — Party and organization selection

Use a clean, minimal first screen. Avoid crowded cards, decorative boxes, and unnecessary panels.

Show organization selectors in this order:
1. National
2. Zone
3. Division
4. Region
5. Area
6. The selected Area's DB/Distributor list

- Each selection filters the next level.
- Respect the signed-in user's authorized scope; do not expose or allow selection outside that scope.
- After selecting the relevant Party/Distributor, show the financial balance as a simple straight text line, not inside a card or boxed panel.
- Put a small label above/beside the amount identifying the balance type (for example, **Available Balance**).
- Keep the amount visually clear and compact.
- Provide a **NEXT** button to continue.

## 3. Step 2 — Bank Information / payment evidence

After NEXT, show a separate Bank Information screen.

Fields and behavior:
1. Company Selective Account — choose from company-configured receiving accounts only.
2. Account Number — auto-populate from the selected company account and make it read-only.
3. Paying Bank — bank from which the Party sent the money.
4. Paying Branch.
5. Payment Date.
6. Deposit Amount.
7. Bank Slip Attachment — provide an attachment control for the deposit slip/evidence.
8. SUBMIT.

- Store the submitted payment evidence and its details as a payment record.
- Do not trust the submitted amount or attachment as proof that funds have cleared.
- The exact balance-posting transition remains unresolved and must be confirmed before implementation: either (A) show the amount in Advance Balance immediately as provisional while Finance blocks DO approval until verification, or (B) keep it Pending Payment and add it to Advance Balance only after Finance verifies and approves it.
- Pending, unverified, failed, or reversed payments must not be treated as verified spendable funds.
- Finance must be able to block DO approval when the bank evidence or amount does not reconcile.
- Do not invent company bank accounts, account numbers, bank names, or branches; they must come from approved configuration/reference data.

## 4. Step 3 — SKU Order Entry

After the Bank Information step is submitted, show the SKU order-entry screen.

- Present eligible SKUs hierarchically: **Category → Sub Category → SKU**.
- Keep each SKU on a clear, compact row; avoid busy cards and unnecessary borders.
- Show SKU name and SKU Code.
- Provide inline DO Quantity input on each SKU row.
- Keep the list vertically scrollable. Avoid horizontal scrolling for the primary workflow.
- Show the full authorized Depot name at the top, preferably sticky.
- Display balance and order summary information compactly, without clutter.
- The entire eligible SKU list should be available on the same page; do not require a separate SKU picker or one-at-a-time modal.

## 5. Party-specific approved undelivered indicator — approved design

For each SKU, display only the selected Party/Distributor's previously approved but not-yet-delivered quantity beside the SKU name.

Approved visual treatment: **Design 3 — alert icon followed by red quantity text**.

Example:
`Energy Drink 500ml  [alert-circle]  200 CTN`

Rules:
- Use a small alert-circle icon and red text for the quantity.
- The value must be derived only from the selected Party/Distributor's approved DO lines and their remaining undelivered quantity for that SKU.
- It is an informational indicator only. It is not a new stock balance, financial balance, or additional order quantity.
- Do not add this amount to the new DO quantity or the current order total.
- Do not reserve stock again for this previous approved order; its existing reservation/lifecycle remains authoritative.
- After partial delivery, show only the remaining undelivered quantity. Once fully delivered, show no pending indicator (or zero only if a later UI decision explicitly requires zero display).
- Keep it visually distinct from Depot Stock, Unapproved Demand, Approved Undelivered stock availability columns. This label means **Party-specific previous approved DO undelivered quantity**, not a Depot-wide total.
- If the underlying approved DO data cannot be reliably loaded for the selected Party and SKU, do not fabricate or estimate the indicator.

## 6. SKU stock information

The SKU row / adjacent compact stock detail must distinguish:
1. Depot Stock
2. Unapproved Demand — quantities reserved by submitted orders that have not yet been approved
3. Approved Undelivered — approved quantities not yet dispatched/delivered at the Depot reservation level
4. Available Stock
5. DO Quantity — inline user input

Do not confuse the Party-specific indicator in section 5 with the Depot-wide Approved Undelivered stock column. They have different scopes and must not be added together.

### Stock calculation guardrail

- On successful DO submission, reserve the requested SKU quantity immediately and show it as Unapproved Demand.
- Approval moves that same reservation from Unapproved Demand to Approved Undelivered; it must not reserve/deduct the same quantity a second time.
- Rejection or permitted cancellation releases the reservation back to availability.
- Dispatch/delivery reduces physical Depot Stock and reduces the corresponding Approved Undelivered quantity by the same dispatched quantity.
- A partial dispatch leaves the undispatched remainder in Approved Undelivered.
- Exact Available Stock arithmetic must be finalized only after the authoritative Depot stock source, reservation source, and meaning of the existing stock ledger are verified. Do not subtract the same reservation twice.
- Do not mutate or repurpose existing Supply Chain Demand or stock processes as a shortcut.
- No Primary reservations may be enabled until all shared Depot stock writers coordinate through the same concurrency/locking protocol.

## 7. DO quantity validation

- Blank or zero DO quantity means no line is requested.
- Reject negative, malformed, non-finite, or unsupported precision quantities.
- A requested quantity may not exceed the server-calculated Available Stock for that SKU and Depot.
- Validate quantity in the UI for immediate feedback and again on the server/database.
- On submit, perform stock check and reservation atomically with appropriate row locks or an equivalent concurrency-safe mechanism.
- Concurrent orders must not reserve the same available stock.
- Use an idempotency key so retries cannot create duplicate reservations.
- Return a clear SKU-specific error if stock changed before submission; preserve other entered quantities where safe.

## 8. Balance and pricing rules

- Show balance as simple text, not a boxed balance card.
- Show small explanatory labels for Available Balance, Current DO Amount, and Remaining Balance where those values are displayed.
- Recalculate Current DO Amount and Remaining Balance whenever SKU quantities change.
- Never disable all SKU quantity inputs solely because remaining balance is below the minimum eligible SKU order value.
- Users must be able to change or clear SKU quantities and enter quantities for other SKUs while editing a draft.
- Show a live warning when the draft exceeds Available Balance, but do not prevent editing.
- On Submit, the server independently calculates total using authoritative DP Rate and applicable tax rules, validates the available balance, and rejects any over-limit submission, including by ৳0.01.
- Client-supplied balance, DP Rate, VAT, stock, or minimum quantity is never trusted.
- Primary base price is SKU Master DP Rate; never use TP Rate.
- Conditional VAT applies only when an authorized applicable tax rule requires it; otherwise VAT is zero. Do not assume DP Rate is VAT-inclusive or VAT-exclusive.

## 9. Data ownership and implementation boundary

- This is a new, standalone Primary Demand workflow.
- Reuse Distributor/DB, Depot, organization hierarchy, company bank-account configuration, and SKU master only after server-side scope and tenant validation.
- Do not reuse, rename, redirect to, or mutate existing Supply Chain Demand tables, approval RPCs, role assignments, or navigation.
- Do not treat the existing stock movement ledger as a reservation ledger without verifying its authoritative source and semantics.
- No Primary financial posting until the authoritative balance/payment source and Finance verification policy are reconciled.
- No migration, RPC deployment, stock mutation, production data change, or release is authorized by this UI specification.

## 10. Acceptance checks

- First screen shows National → Zone → Division → Region → Area → selected Area's DB list in that order.
- Balance is a simple straight text line with a small identifying label; no balance card/box.
- NEXT opens Bank Information.
- Selecting a configured company receiving account auto-fills its account number.
- Bank Information captures paying bank, branch, date, amount, and bank-slip attachment.
- Payment submission creates evidence only until the approved Finance posting policy is implemented.
- After Bank Information submission, the SKU screen displays Category/Sub Category/SKU rows.
- Party-specific previous approved undelivered quantity appears beside the SKU name using the approved alert-circle + red-text design.
- Party-specific indicator is not added to new DO quantity, order total, or Depot stock calculations.
- Stock columns distinguish Depot Stock, Unapproved Demand, Depot-level Approved Undelivered, and Available Stock.
- SKU quantities remain editable even when draft amount exceeds Available Balance; server rejects over-limit submit.
- Existing Supply Chain and other Demand workflows remain unchanged.
