#!/usr/bin/env bash
# Runs the freshly extracted user-service release (folder of this file = <APP_DIR>/current) and checks it is alive.
# Called from GitHub Actions over SSH with the environment already loaded from GitHub Secrets / Variables.
# Manual run: DB_PASSWORD=... bash <APP_DIR>/current/deploy-runtime.sh
# Exits non-zero if the service does not come up -> the workflow rolls back to the previous release.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT=user-service
KEYS=user-service-jwtkeys

if [ -z "${DB_PASSWORD:-}" ]; then
  echo "Missing DB_PASSWORD: set the DB_PASSWORD secret on GitHub (password of the \"users\" role)." >&2
  exit 1
fi

# Use docker without sudo if the user is in the docker group, otherwise try passwordless sudo (keeping the environment).
DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then DOCKER=(sudo -n --preserve-env docker); fi
compose() { "${DOCKER[@]}" compose -p "$PROJECT" -f "$HERE/docker-compose.yml" "$@"; }

# The Docker network shared by postgres and every service: SHARED_NETWORK if set, otherwise the network the running
# "postgres" container is on, otherwise "toolbox" (new VPS). Exported for docker compose (docker-compose.yml uses it).
if [ -z "${SHARED_NETWORK:-}" ]; then
  SHARED_NETWORK=$("${DOCKER[@]}" inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' postgres 2>/dev/null \
    | tr ' ' '\n' | grep -v -E '^(bridge|host|none)?$' | grep -v '_default$' | head -n1 || true)
fi
export SHARED_NETWORK="${SHARED_NETWORK:-toolbox}"
"${DOCKER[@]}" network inspect "$SHARED_NETWORK" >/dev/null 2>&1 || "${DOCKER[@]}" network create "$SHARED_NETWORK" >/dev/null
echo "Shared Docker network: $SHARED_NETWORK"

# The shared PostgreSQL must be running (default host "postgres"; skip the check when DB_HOST points elsewhere)
if [ "${DB_HOST:-postgres}" = "postgres" ] \
   && [ "$("${DOCKER[@]}" inspect -f '{{.State.Running}}' postgres 2>/dev/null || true)" != "true" ]; then
  echo "The shared PostgreSQL container \"postgres\" is not running: set it up first (postgres/README.md)." >&2
  exit 1
fi

# E-mails on (MAIL_API_KEY) = password changes need a code kept in the shared Redis: warn when it is missing
# (accounts still work; only changing one's password answers 503 until Redis runs)
REDIS_CONTAINER="${REDIS_HOST:-toolbox-redis}"
if [ -n "${MAIL_API_KEY:-}" ] \
   && [ "$("${DOCKER[@]}" inspect -f '{{.State.Running}}' "$REDIS_CONTAINER" 2>/dev/null || true)" != "true" ]; then
  echo "WARNING: the Redis container \"$REDIS_CONTAINER\" is not running: password changes will fail until it runs (redis/README.md)." >&2
fi
if [ -n "${MAIL_API_KEY:-}" ] && [ -z "${REDIS_PASSWORD:-}" ]; then
  echo "WARNING: REDIS_PASSWORD is empty while e-mails are on: set the REDIS_PASSWORD secret on GitHub." >&2
fi

# JWT signing key volume. First automated deploy: copy the key from the volume of the old manual setup
# (docker compose in the backend folder -> volume "backend_jwtkeys"), so issued tokens stay valid and nobody is signed out.
if ! "${DOCKER[@]}" volume inspect "$KEYS" >/dev/null 2>&1; then
  "${DOCKER[@]}" volume create "$KEYS" >/dev/null
  old=$("${DOCKER[@]}" volume ls -q | grep -E '_jwtkeys$' | grep -vx "$KEYS" | head -1 || true)
  if [ -n "$old" ]; then
    "${DOCKER[@]}" run --rm -v "$old":/from:ro -v "$KEYS":/to alpine:3.20 sh -c 'cp -a /from/. /to/'
    echo "Copied the JWT signing key from volume $old"
  fi
fi
# The app runs as nobody (65534): it must own the key folder (to create the key the first time and read it after)
"${DOCKER[@]}" run --rm -v "$KEYS":/data alpine:3.20 chown -R 65534:65534 /data

# A container named user-service started by the old manual setup (another compose project) would block the name
owner=$("${DOCKER[@]}" inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' user-service 2>/dev/null || true)
if [ -n "$owner" ] && [ "$owner" != "$PROJECT" ]; then
  echo "Removing the old user-service container (project $owner)"
  "${DOCKER[@]}" rm -f user-service >/dev/null
fi

echo "== Pull image, recreate user-service =="
compose pull --quiet
compose up -d --force-recreate --remove-orphans

echo "== Health check =="
ok=""
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8002/api/health || true)
  if [ "$code" = "200" ]; then ok=1; break; fi
  sleep 2
done
if [ -z "$ok" ]; then
  echo "Not up after 120 seconds (health=$code). Logs:" >&2
  compose logs --tail=80 user-service >&2 || true
  exit 1
fi

echo "user-service running on 127.0.0.1:8002 ($(cat "$HERE/VERSION" 2>/dev/null || echo '?'))."
