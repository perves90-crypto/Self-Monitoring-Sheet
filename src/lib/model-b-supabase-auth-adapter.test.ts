import { describe, expect, it, vi } from "vitest";
import { createSupabaseAuthRecoveryAdapter } from "./model-b-supabase-auth-adapter";

const request = { requestId: "req-test-002", reservedLoginId: "900002" };
const matchingUser = {
  id: "auth-user-002",
  email: "900002@distributor.self-monitoring-system.app",
  user_metadata: {
    provisioning_request_id: request.requestId,
    reserved_login_id: request.reservedLoginId,
  },
};

describe("Supabase Auth recovery adapter", () => {
  it("requires exact email and both correlation metadata values", async () => {
    const listUsers = vi.fn().mockResolvedValue({
      data: {
        users: [
          matchingUser,
          { ...matchingUser, id: "wrong-request", user_metadata: { ...matchingUser.user_metadata, provisioning_request_id: "other" } },
          { ...matchingUser, id: "wrong-login", user_metadata: { ...matchingUser.user_metadata, reserved_login_id: "900003" } },
          { ...matchingUser, id: "wrong-email", email: "900002@other.example" },
        ],
      },
      error: null,
    });
    const auth = createSupabaseAuthRecoveryAdapter({
      authAdmin: {
        listUsers,
        getUserById: vi.fn(),
      },
      emailDomain: "distributor.self-monitoring-system.app",
      pageSize: 10,
    });

    await expect(auth.findIdentityByExactCorrelation(request)).resolves.toEqual([
      {
        id: matchingUser.id,
        requestId: request.requestId,
        reservedLoginId: request.reservedLoginId,
      },
    ]);
  });

  it("paginates until a short page proves the scan is complete", async () => {
    const listUsers = vi.fn()
      .mockResolvedValueOnce({ data: { users: Array.from({ length: 2 }, (_, i) => ({ ...matchingUser, id: "page1-" + i, user_metadata: { ...matchingUser.user_metadata, provisioning_request_id: "other-request-" + i } })) }, error: null })
      .mockResolvedValueOnce({ data: { users: [matchingUser] }, error: null });
    const auth = createSupabaseAuthRecoveryAdapter({
      authAdmin: { listUsers, getUserById: vi.fn() },
      emailDomain: "distributor.self-monitoring-system.app",
      pageSize: 2,
    });

    await expect(auth.findIdentityByExactCorrelation(request)).resolves.toHaveLength(1);
    expect(listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 2 });
  });

  it("does not claim absence when the scan ceiling is reached", async () => {
    const listUsers = vi.fn().mockResolvedValue({
      data: { users: [matchingUser, { ...matchingUser, id: "other" }] },
      error: null,
    });
    const auth = createSupabaseAuthRecoveryAdapter({
      authAdmin: { listUsers, getUserById: vi.fn() },
      emailDomain: "distributor.self-monitoring-system.app",
      pageSize: 2,
      maxPages: 1,
    });

    await expect(auth.findIdentityByExactCorrelation(request)).rejects.toThrow("scan ceiling");
  });

  it("propagates Auth list errors as unresolved provider failures", async () => {
    const auth = createSupabaseAuthRecoveryAdapter({
      authAdmin: {
        listUsers: vi.fn().mockResolvedValue({ data: null, error: { message: "provider unavailable" } }),
        getUserById: vi.fn(),
      },
      emailDomain: "distributor.self-monitoring-system.app",
    });

    await expect(auth.findIdentityByExactCorrelation(request)).rejects.toThrow("provider unavailable");
  });

  it("reads an identity back by immutable Auth ID", async () => {
    const getUserById = vi.fn().mockResolvedValue({ data: { user: matchingUser }, error: null });
    const auth = createSupabaseAuthRecoveryAdapter({
      authAdmin: {
        listUsers: vi.fn(),
        getUserById,
      },
      emailDomain: "distributor.self-monitoring-system.app",
    });

    await expect(auth.getIdentityById(matchingUser.id)).resolves.toEqual({
      id: matchingUser.id,
      requestId: request.requestId,
      reservedLoginId: request.reservedLoginId,
    });
    expect(getUserById).toHaveBeenCalledWith(matchingUser.id);
  });
});
