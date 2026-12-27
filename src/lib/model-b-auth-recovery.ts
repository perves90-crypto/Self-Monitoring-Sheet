/**
 * Model B Auth recovery boundary.
 *
 * This module is deliberately recovery-only: it never creates, deletes, disables,
 * or adopts an Auth identity without exact request correlation and read-back.
 * It is not wired to the legacy distribution-setup Edge Function.
 */

export interface AuthIdentitySnapshot {
  id: string;
  requestId: string | null;
  reservedLoginId: string | null;
}

export interface AuthAdminRecoveryAdapter {
  findIdentityByExactCorrelation(input: {
    requestId: string;
    reservedLoginId: string;
  }): Promise<AuthIdentitySnapshot[]>;
  getIdentityById(userId: string): Promise<AuthIdentitySnapshot | null>;
}

export type AuthRecoveryResult =
  | { status: "recovered"; authUserId: string }
  | { status: "outcome_unknown"; reason: "no_exact_match" | "provider_read_failed" | "identity_read_failed" }
  | { status: "manual_review"; reason: "multiple_matches" | "correlation_mismatch" | "identity_missing_or_mismatch" };

/**
 * Reconcile an ambiguous Auth create outcome. This function must be called before
 * any future create attempt. It intentionally has no create method in its contract.
 */
export async function reconcileAuthIdentity(
  adapter: AuthAdminRecoveryAdapter,
  input: { requestId: string; reservedLoginId: string },
): Promise<AuthRecoveryResult> {
  let matches: AuthIdentitySnapshot[];
  try {
    matches = await adapter.findIdentityByExactCorrelation(input);
  } catch {
    return { status: "outcome_unknown", reason: "provider_read_failed" };
  }

  if (matches.length === 0) {
    return { status: "outcome_unknown", reason: "no_exact_match" };
  }
  if (matches.length > 1) {
    return { status: "manual_review", reason: "multiple_matches" };
  }

  const candidate = matches[0];
  if (
    !candidate.id ||
    candidate.requestId !== input.requestId ||
    candidate.reservedLoginId !== input.reservedLoginId
  ) {
    return { status: "manual_review", reason: "correlation_mismatch" };
  }

  let verified: AuthIdentitySnapshot | null;
  try {
    verified = await adapter.getIdentityById(candidate.id);
  } catch {
    return { status: "outcome_unknown", reason: "identity_read_failed" };
  }

  if (
    !verified ||
    verified.id !== candidate.id ||
    verified.requestId !== input.requestId ||
    verified.reservedLoginId !== input.reservedLoginId
  ) {
    return { status: "manual_review", reason: "identity_missing_or_mismatch" };
  }

  return { status: "recovered", authUserId: verified.id };
}
