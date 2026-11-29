#!/usr/bin/env bash
# Runs the freshly extracted gateway release (folder of this file = <APP_DIR>/current) and checks it is alive.
# Called from GitHub Actions over SSH: environment variables (AUTH_ISSUER, *_PORT, RATE_LIMIT_*...) are already loaded by
# the workflow from GitHub Secrets / Variables; without any, the docker-compose.yml defaults apply.
# Manual run: bash <APP_DIR>/current/deploy-runtime.sh (set variables first, or put them in <APP_DIR>/.env).
# Exits non-zero if the gateway does not come up -> the workflow rolls back to the previous release.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
ENV_FILE="$APP_DIR/.env"
PROJECT=gateway

ENV_ARGS=()
if [ -f "$ENV_FILE" ]; then ENV_ARGS=(--env-file "$ENV_FILE"); fi

# Use docker without sudo if the user is in the docker group, otherwise try passwordless sudo (keeping the environment)
DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then DOCKER=(sudo -n --preserve-env docker); fi
compose() { "${DOCKER[@]}" compose -p "$PROJECT" "${ENV_ARGS[@]}" -f "$HERE/docker-compose.yml" "$@"; }

echo "== Keo image, tao lai gateway voi ban moi =="
compose pull --quiet
compose up -d --force-recreate --remove-orphans gateway

echo "== Kiem tra =="
MGMT="${MANAGEMENT_PORT:-8001}"
ok=""
for i in $(seq 1 45); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$MGMT/actuator/health" || true)
  if [ "$code" = "200" ]; then ok=1; break; fi
  sleep 2
done

if [ -z "$ok" ]; then
  echo "Gateway khong len sau 90 giay (health=$code). Log:" >&2
  compose logs --tail=80 gateway >&2 || true
  exit 1
fi

echo "Gateway da chay o 127.0.0.1:${PORT:-8000} ($(cat "$HERE/VERSION" 2>/dev/null || echo '?'))."
