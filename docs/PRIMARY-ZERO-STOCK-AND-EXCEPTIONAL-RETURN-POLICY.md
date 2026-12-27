# Primary Zero-Stock Permission and Exceptional DO Return — Approved Business Rules

Status: owner-approved requirements; implementation staged behind schema and security gates.

## 1. Region-wise zero-stock SKU permission

- Only Admin may grant, modify or revoke a zero-stock SKU permission.
- Each permission is scoped to exactly one Region + SKU pair.
- Each permission has inclusive Start Date and End Date.
- Admin sets a Maximum Order Quantity for that Region + SKU permission.
- The maximum is cumulative across all orders submitted within that permission window, not a per-order cap.
- Example: a 500 CTN cap means the combined eligible orders may consume at most 500 CTN.
- A permission does not create, reserve or increase physical Depot stock.
- Region must be resolved from the authenticated Distributor/DB Point and trusted organization hierarchy on the server.
- The database must atomically lock/check the permission and append usage when an order is submitted, preventing concurrent overspend.
- The permission's grant, edit, revoke, usage and cancellation-release history must be auditable.

## 2. Permission usage and cancellation

- A submitted zero-stock order consumes the permission quantity.
- Full cancellation before dispatch releases the full cancelled quantity back to that same Region + SKU permission.
- Partial cancellation before dispatch releases only the cancelled/reduced quantity.
- Cancellation requires a non-empty reason.
- Cancellation is immediately effective; no separate approval stage is required.
- Cancellation authority follows the current DO holder. The current holder may perform full or partial cancellation within their existing authorized access scope.
- A DO transfer changes the current holder and therefore transfers cancellation authority.
- A DO cannot be directly cancelled after dispatch.
- A dispatched DO's exceptional return is a separate Finance-controlled workflow; it is not a pre-dispatch cancellation and must not be treated as a cancellation release.
- Physical Depot stock is never changed by permission consumption or cancellation-release events.

## 3. Exceptional return of dispatched DO

- Normal return after dispatch is not allowed.
- An exception starts with an in-system Return Application Form from an authorized SO/ASM/RSM panel; a separate application-letter PDF is not required.
- The form identifies the DO, Distributor Code, Region, Depot, SKU, requested quantity, reason and supporting details.
- Finance Department alone may approve or reject the exceptional return. Finance decision comment/reason is mandatory and the action is audited.
- After Finance approval, exactly one of ASM or RSM may approve the Distributor Code / return request. Both approvals are not required. Their action is constrained to their existing Area/Region scope.
- After that approval, the Depot uploads the Distributor's challan and receiving evidence and physically receives/verifies the goods.
- Depot stock increases only after physical receipt and verification, and only by the actual accepted quantity.
- No return approval or uploaded document alone increases stock.
- Finance approval, ASM/RSM approval, Depot receiving and stock posting are separate auditable events.

## 4. Distributor Statement / Return Credit

- A return creates a separate Return Credit entry; it does not overwrite or delete the original invoice or payment history.
- The Return Credit is linked to the original invoice.
- The credit valuation uses the original invoice's SKU rate, not the current SKU rate.
- Only quantity physically received and accepted by the Depot is eligible for Return Credit.
- The Return Credit reconciles with invoices, payments and outstanding balance in the Distributor Statement.
- The stock ledger and Distributor financial ledger are separate; a financial credit does not itself create physical stock.

## 5. Implementation invariants

- Quantities are Cartons and support up to three decimal places, matching the existing Primary Order entry precision.
- Client-side/domain validation is advisory only. Server-side transaction logic is authoritative.
- Permission cap enforcement must be concurrency-safe and idempotent.
- Cancellation release and order cancellation must be atomic and auditable.
- Return credit posting and Depot stock posting must be atomic with their respective ledger events and idempotency protection.
- Never trust client-supplied role, Region, Distributor Code ownership, current DO holder, price or received quantity.
- Preserve the separate Primary module boundary. Do not alter Supply Chain Demand, Supply Chain stock reservation, Market Return, or existing IMS/Daily Sales workflows.

## 6. Not yet authorized / unresolved prerequisites

- No Primary-specific order, permission, return, invoice or Distributor ledger tables were found in the live public schema inventory at the time of this audit.
- Exact deployed Distributor/Company/Concern membership and authorization dependencies must be reconciled before schema work.
- Existing Primary order approval/invoice/dispatch authority remains separately gated; this document does not approve those workflows.
- The exact Distributor Statement posting schema and original invoice source must be verified before implementing Return Credit.
- No production migration, SQL write, Edge Function deployment, permission seed, merge or deployment is authorized by this document.
