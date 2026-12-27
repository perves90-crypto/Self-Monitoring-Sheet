# Primary Demand — Execution Decision Register

Date: 2026-12-27

## Approved SO scope — Option A

One SO may have exactly one active SO org-unit assignment. The live hierarchy represents this as an `so` org unit whose trusted parent is its `db_point`; the server resolves that parent from `org_units`. SO order entry, Distributor-facing Primary Demand actions and reports must be constrained to that parent DB Point. A missing, inactive, duplicate or multiple active SO assignment, or a parent that is not a DB Point, fails closed. The server derives the authenticated user and assignment; client-supplied DB Point identifiers are not authority. Live read-only preflight found 418 active SO users, each with one active SO assignment whose parent unit type is `db_point`.

This is an application/domain contract. A database constraint or assignment cleanup must not be applied until live assignment data is audited and the affected users are reconciled.

## Deferred Outlet geolocation restriction

A later feature may use the shop/outlet's authorized geolocation to restrict shop-level order entry outside the permitted location. This is explicitly deferred:
- No GPS collection, geofence check, or order blocking in this work.
- Do not apply this restriction to Distributor Primary DO entry by assumption.
- Future design must define canonical Outlet identity, coordinates/geofence, allowed radius, GPS accuracy and freshness, spoofing protection, permission-denied/offline behavior, override authority and audit.

## Preserved business rules

- Factory production records Batch Number, Production Date, Expiry Date and produced Cartons.
- Factory production does not itself increase Depot stock.
- Only physically received and accepted Depot quantity increases Depot stock.
- Batch identity and dates are preserved through Depot, DO allocation, Distributor stock and Outlet delivery.
- SO Option A does not override other role scopes or tenant boundaries.
- Existing Supply Chain demand/approval/order-processing/invoice/delivery/collection workflows remain out of scope for the standalone Primary Demand module.
- No automatic FEFO/FIFO selection until the owner approves a batch-picking rule.

## Work gates

This register does not authorize live data cleanup, schema migration, production writes, Edge Function deployment, app release, or geolocation enforcement. Those require verified source contracts, RLS/security review, test evidence, and explicit execution approval at the production boundary.
