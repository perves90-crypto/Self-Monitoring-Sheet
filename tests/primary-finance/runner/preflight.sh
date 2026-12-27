#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'BLOCKED: %s\n' "$1" >&2
  exit 2
}

[[ "${PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE:-}" == "1" ]] || fail "Explicit disposable-test opt-in is required."
db_url="${PRIMARY_FINANCE_TEST_DATABASE_URL:-}"
[[ -n "$db_url" ]] || fail "PRIMARY_FINANCE_TEST_DATABASE_URL is required."
command -v python3 >/dev/null 2>&1 || fail "Python 3 is required for strict URL parsing."

# Parse strictly; never echo the URL, username, password or query string.
if ! db_name="$(python3 - "$db_url" <<'PY'
import sys
from urllib.parse import urlsplit, unquote

raw = sys.argv[1]
try:
    parsed = urlsplit(raw)
    if parsed.scheme not in ("postgres", "postgresql"):
        raise ValueError()
    if parsed.hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError()
    if parsed.query or parsed.fragment:
        raise ValueError()
    if parsed.port is not None and not (1 <= parsed.port <= 65535):
        raise ValueError()
    name = unquote(parsed.path.removeprefix("/"))
    if not name or "/" in name or not name.startswith("primary_finance_test_"):
        raise ValueError()
    if any(c not in "abcdefghijklmnopqrstuvwxyz0123456789_" for c in name):
        raise ValueError()
    print(name)
except Exception:
    sys.exit(1)
PY
)"; then
  fail "Only a PostgreSQL URL to loopback with a primary_finance_test_* database and no query/fragment is allowed."
fi

command -v docker >/dev/null 2>&1 || fail "Docker CLI is not installed."
docker info >/dev/null 2>&1 || fail "Docker daemon is unavailable."

printf 'PASS: explicit disposable-test opt-in present.\n'
printf 'PASS: PostgreSQL endpoint is loopback-only.\n'
printf 'PASS: database name follows primary_finance_test_* convention (%s).\n' "$db_name"
printf 'PASS: Docker daemon is available.\n'
printf 'NOTE: no database connection, container, SQL, fixture or data changes were performed.\n'
