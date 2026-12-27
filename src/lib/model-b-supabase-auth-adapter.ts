import type {
  AuthAdminRecoveryAdapter,
  AuthIdentitySnapshot,
} from "./model-b-auth-recovery";

type SupabaseAuthUser = {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
};

type SupabaseAuthAdminApi = {
  listUsers(options: { page: number; perPage: number }): Promise<{
    data: { users: SupabaseAuthUser[] } | null;
    error: { message: string } | null;
  }>;
  getUserById(userId: string): Promise<{
    data: { user: SupabaseAuthUser | null } | null;
    error: { message: string } | null;
  }>;
};

export type SupabaseRecoveryAdapterOptions = {
  authAdmin: SupabaseAuthAdminApi;
  emailDomain: string;
  pageSize?: number;
  maxPages?: number;
};

/**
 * Supabase Auth Admin read-only adapter.
 *
 * It scans a bounded, complete user-list window and accepts only an exact
 * email + metadata correlation. If the scan reaches its configured ceiling,
 * it fails closed rather than treating a partial scan as "no identity".
 */
export function createSupabaseAuthRecoveryAdapter(
  options: SupabaseRecoveryAdapterOptions,
): AuthAdminRecoveryAdapter {
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 100;
  const domain = options.emailDomain.trim().toLowerCase();

  if (!domain || domain.includes("@")) {
    throw new Error("A valid Auth email domain is required.");
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
    throw new Error("pageSize must be an integer from 1 to 1000.");
  }
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new Error("maxPages must be a positive integer.");
  }

  const toSnapshot = (user: SupabaseAuthUser): AuthIdentitySnapshot => ({
    id: user.id,
    requestId: typeof user.user_metadata?.provisioning_request_id === "string"
      ? user.user_metadata.provisioning_request_id
      : null,
    reservedLoginId: typeof user.user_metadata?.reserved_login_id === "string"
      ? user.user_metadata.reserved_login_id
      : null,
  });

  return {
    async findIdentityByExactCorrelation({ requestId, reservedLoginId }) {
      const expectedEmail = reservedLoginId + "@" + domain;
      const matches: AuthIdentitySnapshot[] = [];

      for (let page = 1; page <= maxPages; page += 1) {
        const { data, error } = await options.authAdmin.listUsers({
          page,
          perPage: pageSize,
        });
        if (error) throw new Error("Auth user listing failed: " + error.message);
        if (!data) throw new Error("Auth user listing returned no data.");

        const users = data.users ?? [];
        for (const user of users) {
          const snapshot = toSnapshot(user);
          if (
            user.email?.trim().toLowerCase() === expectedEmail.toLowerCase() &&
            snapshot.requestId === requestId &&
            snapshot.reservedLoginId === reservedLoginId
          ) {
            matches.push(snapshot);
          }
        }

        if (users.length < pageSize) return matches;
      }

      throw new Error("Auth user listing reached the scan ceiling; absence is not proven.");
    },

    async getIdentityById(userId) {
      const { data, error } = await options.authAdmin.getUserById(userId);
      if (error) throw new Error("Auth identity read-back failed: " + error.message);
      if (!data?.user) return null;
      return toSnapshot(data.user);
    },
  };
}
