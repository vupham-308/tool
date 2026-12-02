#!/usr/bin/env bash
# Runs the freshly extracted file-transfer release (folder of this file = <APP_DIR>/current) and checks it is alive.
# Called from GitHub Actions over SSH: every environment variable (DB_PASSWORD, R2_*, limits...) is already loaded by the
# workflow into this session from GitHub Secrets / Variables. Docker compose reads them from the environment.
# Manual run (without the workflow): set variables first, e.g. DB_PASSWORD=... bash <APP_DIR>/current/deploy-runtime.sh,
# or put KEY=value lines in <APP_DIR>/.env (optional; environment variables take precedence over the file).
# Exits non-zero if the backend does not come up -> the workflow rolls back to the previous release.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
ENV_FILE="$APP_DIR/.env"
PROJECT=file-transfer

ENV_ARGS=()
if [ -f "$ENV_FILE" ]; then ENV_ARGS=(--env-file "$ENV_FILE"); fi
if [ -z "${DB_PASSWORD:-}" ] && ! grep -q '^DB_PASSWORD=' "$ENV_FILE" 2>/dev/null; then
  echo "Missing DB_PASSWORD: set the FILE_TRANSFER_DB_PASSWORD secret on GitHub (workflow deploy) or DB_PASSWORD in $ENV_FILE." >&2
  exit 1
fi

# Use docker without sudo if the user is in the docker group, otherwise try passwordless sudo.
DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then DOCKER=(sudo -n --preserve-env docker); fi
compose() { "${DOCKER[@]}" compose -p "$PROJECT" "${ENV_ARGS[@]}" -f "$HERE/docker-compose.yml" "$@"; }

# Network shared with user-service (sign-in) and the database; created if missing
# The Docker network shared by postgres and every service: SHARED_NETWORK if set, otherwise the network the running
# "postgres" container is on, otherwise "toolbox" (new VPS). Exported for docker compose (docker-compose.yml uses it).
if [ -z "${SHARED_NETWORK:-}" ]; then
  SHARED_NETWORK=$("${DOCKER[@]}" inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' postgres 2>/dev/null \
    | tr ' ' '\n' | grep -v -E '^(bridge|host|none)?$' | grep -v '_default$' | head -n1 || true)
fi
export SHARED_NETWORK="${SHARED_NETWORK:-toolbox}"
"${DOCKER[@]}" network inspect "$SHARED_NETWORK" >/dev/null 2>&1 || "${DOCKER[@]}" network create "$SHARED_NETWORK" >/dev/null
echo "Shared Docker network: $SHARED_NETWORK"

if [ "${DB_HOST:-postgres}" = "postgres" ] \
   && [ "$("${DOCKER[@]}" inspect -f '{{.State.Running}}' postgres 2>/dev/null || true)" != "true" ]; then
  echo "The shared PostgreSQL container \"postgres\" is not running: set it up first (postgres/README.md)." >&2
  exit 1
fi

# A container started earlier by hand (backend/docker-compose.yml, image built on the VPS) has the same name and port:
# remove it so this release can start (its data is in the shared PostgreSQL, nothing is lost).
if "${DOCKER[@]}" inspect file-transfer >/dev/null 2>&1 \
   && [ "$("${DOCKER[@]}" inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' file-transfer 2>/dev/null)" != "$HERE/docker-compose.yml" ]; then
  echo "== Removing the file-transfer container started by hand =="
  "${DOCKER[@]}" rm -f file-transfer >/dev/null
fi

echo "== Pull image =="
compose pull --quiet

echo "== Recreate the backend with the new release =="
compose up -d --force-recreate --remove-orphans file-transfer

echo "== Health check =="
ok=""
for i in $(seq 1 60); do
  api=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8030/api/config || true)
  if [ "$api" = "200" ]; then ok=1; break; fi
  sleep 2
done

if [ -z "$ok" ]; then
  echo "Not up after 120 seconds (api=$api). Backend logs:" >&2
  compose logs --tail=80 file-transfer >&2 || true
  exit 1
fi

echo "Backend running on 127.0.0.1:8030 ($(cat "$HERE/VERSION" 2>/dev/null || echo '?'))."
