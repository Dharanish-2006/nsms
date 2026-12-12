#!/usr/bin/env bash
# Run on the server (by hand or by the GitHub Actions deploy job): pull the latest code,
# rebuild the site and the IoT bridge. The `nsms` alias does not exist in non-interactive
# shells, so the full docker compose command is spelled out here.
set -euo pipefail

cd "$HOME/nsms"
nsms() {
  docker compose --env-file "$HOME/nsms/deploy/prod.env" -f "$HOME/nsms/deploy/docker-compose.prod.yml" "$@"
}

echo "==> Pulling latest code"
git pull --ff-only

echo "==> Rebuilding site (web, worker, frontend)"
nsms up -d --build

echo "==> Rebuilding IoT bridge"
nsms --profile bridge up -d --build

echo "==> Waiting for the site to be healthy"
for i in $(seq 1 30); do
  if nsms ps --format '{{.Service}} {{.Status}}' | grep -q "^frontend .*(healthy)"; then
    break
  fi
  sleep 2
done

nsms ps
echo "==> Recent bridge log"
nsms logs --tail=15 bridge
echo "==> Deployed $(git rev-parse --short HEAD)"
