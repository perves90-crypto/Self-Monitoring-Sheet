# Primary Order Lifecycle & Approval Engine

Date: 2026-12-26  
Status: design + pure domain validation only. Approval chain, role grants and cancellation permissions remain unapproved. No UI, migration, RPC or production workflow was enabled.

## Scope
This lifecycle belongs only to the new standalone Primary Demand / DB Order System. It must not reuse Supply Chain Demand tables, events, RPCs, roles or routing. Existing Supply Chain, Daily Sales, IMS, stock and Market Return remain untouched.

## Lifecycle states
The current Primary SQL review draft names these states: submitted, pending_review, returned, approved, rejected, cancelled and invoiced. The domain evaluator uses the same states. Submitted is the initial recorded submission; the server-side configured workflow routes it into pending_review. No stage or approver is presumed.

## Configurable approval engine
Approval stages are supplied as explicit configuration. Each stage has a stable stage ID and an allow-list of operational roles. The evaluator:
- rejects if no stages are configured;
- permits approve/return/reject only when the order is pending review and the actor role is allowed at the current stage;
- advances to the next configured stage on approval;
- marks the order approved only after the final configured stage;
- returns an order to returned without advancing the current stage;
- permits resubmission only from returned, preserving the stage index;
- permits cancellation only when a separate server-derived cancellation permission is explicitly true and the order is not terminal.

This is a generic engine, not an approval-chain recommendation. No SO→ASM→RSM→Admin/Finance route, or any other route, has been assumed or approved.

## Server authority and audit
The TypeScript evaluator is not an authorization boundary. Before a transition, the database RPC must derive auth.uid(), resolve active tenant membership and operational scope, load authoritative workflow configuration, lock and re-read the order, validate role and scope, validate required reason, update the order and append an immutable event in one transaction, and reject stale concurrent transitions. Actor, role, stage, status and permission flags supplied by the client are never trusted.

## Invoice boundary
Only an approved Primary order may create its Primary invoice. Invoice creation snapshots approved quantities and DP Rate values. Primary Sales is recognized only when the invoice itself is approved, exactly once.

## Financial reservation coupling
Order submission and credit reservation must be atomic. Release/consume rules depend on the approved workflow and expiry policy. Reservation expiry, return/reject/cancel handling and whether resubmission retains or refreshes a reservation remain open decisions.

## Required tests
- missing/empty workflow config fails closed;
- only configured role can act at current stage;
- out-of-order approval is rejected;
- return/reject only at authorized stage;
- resubmission preserves configured stage;
- terminal orders cannot be edited or cancelled;
- concurrent approval cannot advance the same stage twice;
- tenant, Distributor and DB Point scope spoofing is rejected;
- every transition has immutable audit event;
- invoice creation from non-approved order is rejected;
- invoice approval posts Sales once;
- order and credit reservation commit or roll back together.

## Decisions still required
Exact ordered approval stages; roles at each stage; whether Distributor orders follow the same route; return/reject reasons; cancellation authority and cutoff; workflow configuration owner and tenant scope; reservation handling on return, rejection, cancellation and resubmission. No new Finance/Accounts role is introduced. Existing Admin/Finance permissions require verification.

No migration, deployment, production data change, or existing Supply Chain change is included.
