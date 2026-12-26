#!/usr/bin/env bash
set -euo pipefail

[[ "${PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE:-}" == "1" ]] || {
  echo "BLOCKED: set PRIMARY_FINANCE_TEST_ALLOW_DISPOSABLE=1 to create an ephemeral PostgreSQL container." >&2
  exit 2
}
command -v docker >/dev/null 2>&1 || { echo "BLOCKED: Docker CLI is unavailable." >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "BLOCKED: Docker daemon is unavailable." >&2; exit 2; }

container="primary-finance-disposable-${GITHUB_RUN_ID:-local}-${BASHPID}-${RANDOM}"
cleanup() {
  docker rm --force "$container" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

# No published ports, no host networking, no persistent volume, no external database URL.
docker run --detach \
  --name "$container" \
  --network none \
  --tmpfs /var/lib/postgresql/data:rw,size=256m \
  --env POSTGRES_HOST_AUTH_METHOD=trust \
  postgres:16 >/dev/null

ready=0
for attempt in $(seq 1 30); do
  if docker exec "$container" pg_isready --username postgres --dbname postgres >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
[[ "$ready" == "1" ]] || { echo "FAIL: disposable PostgreSQL did not become ready." >&2; exit 1; }

version="$(docker exec "$container" psql --username postgres --dbname postgres --tuples-only --no-align --command "SHOW server_version_num;")"
[[ "$version" =~ ^16[0-9]{4}$ ]] || { echo "FAIL: expected PostgreSQL 16; received major version ${version:0:2}." >&2; exit 1; }

network_mode="$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$container")"
[[ "$network_mode" == "none" ]] || { echo "FAIL: PostgreSQL container is not network-isolated." >&2; exit 1; }
port_bindings="$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$container")"
[[ "$port_bindings" == "null" || "$port_bindings" == "{}" ]] || { echo "FAIL: PostgreSQL container has published port bindings." >&2; exit 1; }

echo "PASS: ephemeral PostgreSQL 16 started."
echo "PASS: container network mode is none."
echo "PASS: no host ports are published."
echo "PASS: database storage is temporary tmpfs."
echo "NOTE: schema fixtures and Finance tests are not yet installed or executed."
