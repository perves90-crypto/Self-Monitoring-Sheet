#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'BLOCKED: %s\n' "$1" >&2
  exit 2
}

[[ "${PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE:-}" == "1" ]] || fail "Set PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 to explicitly opt into a disposable test environment."

db_url="${PRIMARY_FINANCE_TEST_DATABASE_URL:-}"
[[ -n "$db_url" ]] || fail "PRIMARY_FINANCE_TEST_DATABASE_URL is required."

# Reject credentials and endpoint values that look like Supabase or production.
lower_url="$(printf '%s' "$db_url" | tr '[:upper:]' '[:lower:]')"
case "$lower_url" in
  *supabase*|*pooler.supabase*|*production*|*prod-db*|*staging*) fail "Database URL contains a forbidden environment marker." ;;
esac

# Accept only explicit loopback host forms. No DNS names, remote IPs or Unix sockets.
if [[ "$db_url" =~ @\[::1\](:[0-9]+)?/([^?]+) ]] || [[ "$db_url" =~ @127\.0\.0\.1(:[0-9]+)?/([^?]+) ]] || [[ "$db_url" =~ @localhost(:[0-9]+)?/([^?]+) ]]; then
  db_name="${BASH_REMATCH[2]}"
else
  fail "Only localhost, 127.0.0.1 or [::1] database hosts are allowed."
fi

[[ "$db_name" =~ ^primary_finance_test_[a-z0-9_]+$ ]] || fail "Database name must start with primary_finance_test_ and contain only lowercase letters, digits and underscores."

command -v docker >/dev/null 2>&1 || fail "Docker CLI is not installed."
docker info >/dev/null 2>&1 || fail "Docker daemon is unavailable."

# Never print the connection string, username or password.
printf 'PASS: explicit disposable-test opt-in present.\n'
printf 'PASS: database endpoint is loopback-only.\n'
printf 'PASS: database name follows primary_finance_test_* convention.\n'
printf 'PASS: Docker daemon is available.\n'
printf 'NOTE: no database connection, container, SQL, fixture or data changes were performed.\n'
