#!/usr/bin/env bash
# Runs the freshly extracted answer-sheet release (folder of this file = <APP_DIR>/current) and checks it is alive.
# Called from GitHub Actions over SSH (environment variables loaded by the workflow from GitHub Variables).
# Manual run: bash <APP_DIR>/current/deploy-runtime.sh (optional settings in <APP_DIR>/.env).
# Exits non-zero if the backend does not come up -> the workflow rolls back to the previous release.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
ENV_FILE="$APP_DIR/.env"
PROJECT=answer-sheet

ENV_ARGS=()
if [ -f "$ENV_FILE" ]; then ENV_ARGS=(--env-file "$ENV_FILE"); fi

DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then DOCKER=(sudo -n --preserve-env docker); fi
compose() { "${DOCKER[@]}" compose -p "$PROJECT" "${ENV_ARGS[@]}" -f "$HERE/docker-compose.yml" "$@"; }

# A container started earlier by hand (backend/docker-compose.yml, image built on the VPS) has the same name and port:
# remove it so this release can start (it keeps no data).
if "${DOCKER[@]}" inspect answer-sheet >/dev/null 2>&1 \
   && [ "$("${DOCKER[@]}" inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' answer-sheet 2>/dev/null)" != "$HERE/docker-compose.yml" ]; then
  echo "== Removing the answer-sheet container started by hand =="
  "${DOCKER[@]}" rm -f answer-sheet >/dev/null
fi

echo "== Pull image =="
compose pull --quiet

echo "== Recreate the backend with the new release =="
compose up -d --force-recreate --remove-orphans answer-sheet

echo "== Health check =="
ok=""
for i in $(seq 1 60); do
  api=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8020/api/health || true)
  if [ "$api" = "200" ]; then ok=1; break; fi
  sleep 2
done

if [ -z "$ok" ]; then
  echo "Not up after 120 seconds (api=$api). Backend logs:" >&2
  compose logs --tail=80 answer-sheet >&2 || true
  exit 1
fi

echo "Backend running on 127.0.0.1:8020 ($(cat "$HERE/VERSION" 2>/dev/null || echo '?'))."
