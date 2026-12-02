#!/usr/bin/env bash
# Runs the freshly extracted mail-service release (folder of this file = <APP_DIR>/current) and checks it is alive.
# Called from GitHub Actions over SSH: every environment variable (BREVO_API_KEY, MAIL_CLIENTS...) is already loaded by
# the workflow into this session from GitHub Secrets / Variables. Manual run: set them first, or use <APP_DIR>/.env.
# Exits non-zero if the service does not come up -> the workflow rolls back to the previous release.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
ENV_FILE="$APP_DIR/.env"
PROJECT=mail-service

ENV_ARGS=()
if [ -f "$ENV_FILE" ]; then ENV_ARGS=(--env-file "$ENV_FILE"); fi
if [ -z "${MAIL_CLIENTS:-}" ] && ! grep -q '^MAIL_CLIENTS=' "$ENV_FILE" 2>/dev/null; then
  echo "Missing MAIL_CLIENTS: set the MAIL_CLIENTS secret on GitHub (workflow deploy) or in $ENV_FILE." >&2
  exit 1
fi

DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then DOCKER=(sudo -n --preserve-env docker); fi
compose() { "${DOCKER[@]}" compose -p "$PROJECT" "${ENV_ARGS[@]}" -f "$HERE/docker-compose.yml" "$@"; }

# Network shared with the services that send e-mail; created if missing
# The Docker network shared by postgres and every service: SHARED_NETWORK if set, otherwise the network the running
# "postgres" container is on, otherwise "toolbox" (new VPS). Exported for docker compose (docker-compose.yml uses it).
if [ -z "${SHARED_NETWORK:-}" ]; then
  SHARED_NETWORK=$("${DOCKER[@]}" inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' postgres 2>/dev/null \
    | tr ' ' '\n' | grep -v -E '^(bridge|host|none)?$' | grep -v '_default$' | head -n1 || true)
fi
export SHARED_NETWORK="${SHARED_NETWORK:-toolbox}"
"${DOCKER[@]}" network inspect "$SHARED_NETWORK" >/dev/null 2>&1 || "${DOCKER[@]}" network create "$SHARED_NETWORK" >/dev/null
echo "Shared Docker network: $SHARED_NETWORK"

echo "== Pull image =="
compose pull --quiet

echo "== Recreate the service with the new release =="
compose up -d --force-recreate --remove-orphans mail-service

echo "== Health check =="
ok=""
for i in $(seq 1 60); do
  body=$(curl -s http://127.0.0.1:8040/api/health || true)
  case "$body" in *'"status":"ok"'*) ok=1; break ;; esac
  sleep 2
done

if [ -z "$ok" ]; then
  echo "Not up after 120 seconds. Logs:" >&2
  compose logs --tail=80 mail-service >&2 || true
  exit 1
fi

echo "mail-service running on 127.0.0.1:8040, $body ($(cat "$HERE/VERSION" 2>/dev/null || echo '?'))."
