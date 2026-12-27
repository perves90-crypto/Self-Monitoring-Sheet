import { describe, expect, it, vi } from "vitest";
import {
  reconcileAuthIdentity,
  type AuthAdminRecoveryAdapter,
  type AuthIdentitySnapshot,
} from "./model-b-auth-recovery";

const request = { requestId: "req-test-001", reservedLoginId: "900001" };
const identity: AuthIdentitySnapshot = {
  id: "auth-user-001",
  requestId: request.requestId,
  reservedLoginId: request.reservedLoginId,
};

function adapter(
  overrides: Partial<AuthAdminRecoveryAdapter> = {},
): AuthAdminRecoveryAdapter {
  return {
    findIdentityByExactCorrelation: vi.fn().mockResolvedValue([identity]),
    getIdentityById: vi.fn().mockResolvedValue(identity),
    ...overrides,
  };
}

describe("Model B Auth identity recovery contract", () => {
  it("recovers and read-back verifies one exact identity", async () => {
    const auth = adapter();
    await expect(reconcileAuthIdentity(auth, request)).resolves.toEqual({
      status: "recovered",
      authUserId: identity.id,
    });
    expect(auth.getIdentityById).toHaveBeenCalledWith(identity.id);
  });

  it("keeps an empty search unresolved instead of authorizing a blind retry", async () => {
    const auth = adapter({
      findIdentityByExactCorrelation: vi.fn().mockResolvedValue([]),
    });
    await expect(reconcileAuthIdentity(auth, request)).resolves.toEqual({
      status: "outcome_unknown",
      reason: "no_exact_match",
    });
    expect(auth.getIdentityById).not.toHaveBeenCalled();
  });

  it("sends multiple candidates to manual review", async () => {
    const auth = adapter({
      findIdentityByExactCorrelation: vi.fn().mockResolvedValue([identity, { ...identity, id: "auth-user-002" }]),
    });
    await expect(reconcileAuthIdentity(auth, request)).resolves.toEqual({
      status: "manual_review",
      reason: "multiple_matches",
    });
  });

  it("keeps provider search failures in the unknown state", async () => {
    const auth = adapter({
      findIdentityByExactCorrelation: vi.fn().mockRejectedValue(new Error("timeout")),
    });
    await expect(reconcileAuthIdentity(auth, request)).resolves.toEqual({
      status: "outcome_unknown",
      reason: "provider_read_failed",
    });
  });

  it("does not bind an identity whose read-back correlation differs", async () => {
    const auth = adapter({
      getIdentityById: vi.fn().mockResolvedValue({ ...identity, requestId: "another-request" }),
    });
    await expect(reconcileAuthIdentity(auth, request)).resolves.toEqual({
      status: "manual_review",
      reason: "identity_missing_or_mismatch",
    });
  });

  it("keeps a read-back failure unresolved", async () => {
    const auth = adapter({
      getIdentityById: vi.fn().mockRejectedValue(new Error("read failed")),
    });
    await expect(reconcileAuthIdentity(auth, request)).resolves.toEqual({
      status: "outcome_unknown",
      reason: "identity_read_failed",
    });
  });
});
