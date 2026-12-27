# Primary Financial Balance Source Reconciliation Audit

Date: 2026-12-26
Branch: `feature/ims-reminder-voice-alert`
Status: REPOSITORY REVIEW COMPLETE / LIVE SOURCE UNVERIFIED / SUBMIT BLOCKED

## 1. Current finding

The reviewed repository artifacts do not establish a verified authoritative source for Primary spendable balances. The repository has a proposed Primary financial-account/payment-ledger draft and calculation helper, but these are not deployed account data or proof of a live accounting source.

The inspected contract explicitly distinguishes:
- Advance Balance;
- Unused Credit Balance;
- formal Credit Limit (NULL means no limit; zero means a hard zero limit);
- Used Credit;
- verified online payments not yet posted into Advance Balance.

Existing Supply Chain deposit records are not accepted as a Primary payment ledger. Stock ledgers, sales totals, frontend values, manual notes and inferred historical order volumes are not valid substitutes.

**Conclusion: no Distributor account may be activated and Primary Order Submit must remain disabled until Finance identifies and reconciles the authoritative sources.**

## 2. Approved spendable-capacity rules

All amounts are BDT represented as integer paisa.

### Formal Credit Limit exists (including zero)

`remaining_limit = max(credit_limit - used_credit, 0)`

`allowed_unused_credit = min(ledger_unused_credit, remaining_limit)`

`available = advance_balance + allowed_unused_credit`

Verified online payments already posted to Advance Balance are not added separately.

### No formal Credit Limit (NULL)

`available = advance_balance + unused_credit_balance + verified_unallocated_online_payments`

The online-payment component includes only independently verified, not-yet-posted-to-Advance and not-reserved/allocated payments. Any receipt already represented in Advance Balance is excluded. Pending, under-review, failed, reversed, reserved and allocated payments contribute zero.

A requested amount exceeding available funds by even ৳0.01 must be rejected server-side. Admin/Finance approval cannot bypass the hard cap. Account and payment rows must be locked and reservations written atomically to prevent concurrent overspend.

## 3. Catalog audit added

The accompanying SQL file `supabase/drafts/primary-financial-source-catalog-audit.sql` inventories, without reading business balances:
- candidate financial/account/payment/collection/deposit/ledger relations;
- actual column names and numeric precision;
- keys, checks and foreign keys;
- triggers and their enabled state;
- candidate server routine names/signatures and SECURITY DEFINER flag;
- RLS policies;
- table grants.

The pattern-based inventory is a discovery aid, not proof of completeness or authority. External bank integrations, service-role jobs, differently named tables and accounting exports require separate owner confirmation.

Run only after confirming the exact target environment, using a least-privilege read-only database role and a `BEGIN READ ONLY` transaction. Never use a service-role credential for this audit. Do not apply migrations or run any write RPC.

## 4. Required Finance source reconciliation

For each Company / Concern / Distributor, Finance must identify and sign off:

| Component | Required source evidence | Reconciliation control |
|---|---|---|
| Advance Balance | Authoritative posted customer advance ledger | Match opening amount to ledger closing; identify every receipt already included |
| Unused Credit Balance | Authoritative credit sub-ledger/register | Match to customer and formal Credit Limit; explain differences |
| Credit Limit | Approved credit-limit register with effective date | Preserve NULL (no limit) versus 0 (zero limit); match approval reference |
| Used Credit | Finance-defined outstanding/consumed credit report | Written accounting definition and tie-out to invoice/receivable basis |
| Online payments | Bank/provider statement plus unique payment reference and verification | Verify amount, payer, Distributor, status, posting and allocation; exclude already-posted receipts |
| Opening date | Approved cutover date and timezone | Reconcile in-flight orders, receipts and adjustments across cutover |

Each source extract must have an owner, source identifier, extraction timestamp, file hash, currency, effective date, row count, total, verifier and approval reference. Duplicate payment references, duplicate batches, unmatched Distributor IDs, tenant mismatches and arithmetic variances are exceptions—not auto-corrected rows.

## 5. Mandatory reconciliation outputs

Before any account can become active, produce:
1. Per-Distributor opening balance comparison (source vs proposed Primary account).
2. Credit Limit / Used Credit / remaining-limit comparison.
3. Advance Balance tie-out to posted receipt ledger.
4. Online payment register with unique reference, verified amount, posting state and allocation state.
5. Double-count report: payments included in Advance Balance versus separate unallocated payments.
6. Concern-level and batch-level totals, with exact variance.
7. Exception register for missing, duplicate, unverified, reversed, unmatched or stale items.
8. Independent Finance reviewer sign-off and immutable batch provenance.
9. Read-back calculation using the approved Primary capacity formula.

No partial activation of a failed batch. Accounts remain `setup_required` or `suspended` until approved reconciliation and server-side activation are complete.

## 6. Implementation/security findings

The repository's `src/domain/primaryCreditControl.ts` implements the approved arithmetic in integer paisa, but it is a client/domain helper—not a security boundary. The SQL financial foundation remains a non-executable draft. The reviewed SQL security notes state that:
- no live account/payment source has been reconciled;
- payment child-allocation totals require atomic server RPC enforcement;
- cached balance fields must reconcile to append-only ledger entries;
- account/payment row locking and deterministic lock ordering are required;
- no live financial RPC or production migration has been applied.

The statement reconciliation engine is not the spendable-capacity calculation. A statement closing receivable balance must not be substituted for the distinct credit-capacity fields without an approved accounting mapping.

## 7. Decisions still required from Finance owner

- Which system/report is authoritative for each of the five components?
- What exact accounting definition determines Used Credit?
- Are all verified online payments posted to Advance Balance, or may a verified payment remain separately available only for no-limit accounts?
- Is zero Credit Limit an intentional hard-zero cap (recommended interpretation of numeric zero) or should it be represented as NULL? Do not conflate the two.
- Which existing Admin/Finance permission holder verifies opening balances, payments and adjustments?
- What is the cutover date and treatment of in-flight receipts/orders?
- Who independently reviews and signs off the reconciliation?

Do not create a new Finance/Accounts role or infer permissions.

## 8. Explicit non-actions

No financial data was imported or read from a live database. No account was created or activated. No payment was verified, posted, reserved or allocated. No balance, credit limit, ledger or collection was changed. No SQL migration, RPC, production deployment or Supply Chain workflow change was performed.

## 9. Exit gate

Primary Financial Readiness remains **BLOCKED** until authoritative sources are named, the read-only catalog inventory is reviewed, source extracts are independently reconciled, double counting is ruled out, and an authorized Finance reviewer signs off. Only then may a separate implementation proposal be prepared for explicit approval.
