#!/usr/bin/env bash
# Runs the freshly extracted Study quiz release (folder of this file = <APP_DIR>/current) and checks it is alive.
# Called from GitHub Actions over SSH: every environment variable (DB_PASSWORD, AUTH_*, MAX_*...) is already loaded by
# the workflow into this session from GitHub Secrets / Variables. Docker compose reads them from the environment.
# Manual run (without the workflow): set variables first, e.g. DB_PASSWORD=... bash <APP_DIR>/current/deploy-runtime.sh,
# or put KEY=value lines in <APP_DIR>/.env (optional; environment variables take precedence over the file).
# Exits non-zero if the backend does not come up -> the workflow rolls back to the previous release.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
ENV_FILE="$APP_DIR/.env"
PROJECT=study-quiz

ENV_ARGS=()
if [ -f "$ENV_FILE" ]; then ENV_ARGS=(--env-file "$ENV_FILE"); fi
if [ -z "${DB_PASSWORD:-}" ] && ! grep -q '^DB_PASSWORD=' "$ENV_FILE" 2>/dev/null; then
  echo "Missing DB_PASSWORD: set the DB_PASSWORD secret on GitHub (workflow deploy) or in $ENV_FILE." >&2
  exit 1
fi

# Use docker without sudo if the user is in the docker group, otherwise try passwordless sudo.
# sudo keeps the environment for docker compose with --preserve-env.
DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then DOCKER=(sudo -n --preserve-env docker); fi
compose() { "${DOCKER[@]}" compose -p "$PROJECT" "${ENV_ARGS[@]}" -f "$HERE/docker-compose.yml" "$@"; }

# Network shared with user-service (sign-in); created if missing
# The Docker network shared by postgres and every service: SHARED_NETWORK if set, otherwise the network the running
# "postgres" container is on, otherwise "toolbox" (new VPS). Exported for docker compose (docker-compose.yml uses it).
if [ -z "${SHARED_NETWORK:-}" ]; then
  SHARED_NETWORK=$("${DOCKER[@]}" inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' postgres 2>/dev/null \
    | tr ' ' '\n' | grep -v -E '^(bridge|host|none)?$' | grep -v '_default$' | head -n1 || true)
fi
export SHARED_NETWORK="${SHARED_NETWORK:-toolbox}"
"${DOCKER[@]}" network inspect "$SHARED_NETWORK" >/dev/null 2>&1 || "${DOCKER[@]}" network create "$SHARED_NETWORK" >/dev/null
echo "Shared Docker network: $SHARED_NETWORK"

# The shared PostgreSQL (postgres folder, see postgres/README.md) must be running on the shared Docker network
if [ "${DB_HOST:-postgres}" = "postgres" ] \
   && [ "$("${DOCKER[@]}" inspect -f '{{.State.Running}}' postgres 2>/dev/null || true)" != "true" ]; then
  echo "The shared PostgreSQL container \"postgres\" is not running: set it up first (postgres/README.md)." >&2
  exit 1
fi

echo "== Pull image =="
compose pull --quiet

echo "== Recreate the backend with the new release =="
# --remove-orphans: also removes containers from earlier releases (study-quiz-web on port 8082, study-quiz-db).
# The old study-quiz-db data volume (study-quiz_pgdata) is kept: see the postgres README to move its data.
compose up -d --force-recreate --remove-orphans study-quiz

echo "== Health check =="
ok=""
for i in $(seq 1 60); do
  api=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8010/api/config || true)
  if [ "$api" = "200" ]; then ok=1; break; fi
  sleep 2
done

if [ -z "$ok" ]; then
  echo "Not up after 120 seconds (api=$api). Backend logs:" >&2
  compose logs --tail=80 study-quiz >&2 || true
  exit 1
fi

echo "Backend running on 127.0.0.1:8010 ($(cat "$HERE/VERSION" 2>/dev/null || echo '?'))."
