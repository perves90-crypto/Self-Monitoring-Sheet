# Primary Finance Approval Eligibility Gate

Date: 2026-12-26  
Branch: `feature/ims-reminder-voice-alert`  
Status: pure domain gate implemented / server persistence and live permission mapping NOT implemented / import BLOCKED

## Purpose

The gate evaluates whether an explicit Finance-source review decision is eligible to be submitted to a future server-side approval transaction. It is not an authentication mechanism, a durable approval record, an import authorization token, or an import operation.

## Required evidence

The evaluator requires:
- a reconciled Finance source vs candidate comparison;
- an exception report with zero exceptions and matching source/candidate batch IDs;
- exact source and candidate batch IDs;
- SHA-256 hashes for both original source and candidate payload, each matching the hash bound to the review;
- a valid effective date, identical to the date bound to the review;
- trusted server attestations for source authority, canonical Company/Concern/Distributor mappings, approved accounting definitions, payment allocation and double-count reconciliation, and server dry-run success;
- an existing server-verified permission for this exact approval action;
- actor identity derived by the server from `auth.uid()`, an approval reference and a valid decision timestamp.

A browser-supplied role, actor ID, permission flag or attestation is not trustworthy. The TypeScript input contract describes values that a trusted server caller must supply after independently verifying them. It does not make those values trusted.

## Outcomes

- `blocked`: one or more checks failed; no audit intent is produced.
- `approved_pending_persistence`: every eligibility check passed and an approval audit-event intent is returned. A server transaction must still persist and verify the event.
- `rejected_pending_persistence`: every eligibility check passed and a rejection audit-event intent is returned. A server transaction must still persist and verify the event.

The audit intent binds action, actor, reference, timestamp, both batch IDs, both hashes and effective date. It is only a proposed event payload; it is not immutable until persisted by a secured server transaction.

## Hard boundaries

The evaluator always returns:
- `approvalPersisted: false`;
- `importAllowed: false`;
- `accountsMayActivate: false`;
- `writesPerformed: false`.

No new Finance/Accounts role is introduced. Existing Admin/Finance permission mapping remains unverified; until the exact existing permission source and tenant scope are verified, the server must supply `existingPermissionCanApprove: false` and all reviews remain blocked.

The comparison engine's result is not proof that payment lineage, source authority or live tenant mappings are correct. These are separate server attestations and remain blocked until evidenced.

## Next implementation boundary

A future database/RPC design must:
1. derive actor from `auth.uid()` and independently evaluate the existing permission;
2. lock the exact review/batch records;
3. recompute/verify both hashes, effective date, dry-run payload and exception report;
4. append an immutable approval/rejection event in the same transaction;
5. reject duplicate or stale decisions and changed payloads;
6. return a durable approval ID only after commit.

A separate atomic import RPC must revalidate the durable approval and all source data before importing. This gate does not grant that authority.

## Verification status

Six Vitest cases were authored for eligible approval, unauthorized/missing attestations, exceptions, changed hashes/batch/date, rejection and missing actor metadata. They have not been run in this task. No live database query, migration, RPC, financial import, account activation, production write or deployment was performed.
