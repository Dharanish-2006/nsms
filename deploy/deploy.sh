#!/usr/bin/env bash
# The `nsms` alias does not exist in non-interactive shells, so the full compose command is spelled out.
set -euo pipefail

main() {
  cd "$HOME/nsms"
  nsms() {
    docker compose --env-file "$HOME/nsms/deploy/prod.env" -f "$HOME/nsms/deploy/docker-compose.prod.yml" --profile bridge "$@"
  }

  echo "==> Pulling latest code"
  git pull --ff-only

  echo "==> Building new images (the running site keeps serving)"
  nsms build

  echo "==> Swapping in the new containers"
  nsms up -d

  echo "==> Waiting for the site to be healthy"
  healthy=""
  for _ in $(seq 1 45); do
    if nsms ps --format '{{.Service}} {{.Status}}' | grep -q "^web .*(healthy)" &&
      nsms ps --format '{{.Service}} {{.Status}}' | grep -q "^frontend .*(healthy)"; then
      healthy=1
      break
    fi
    sleep 2
  done

  nsms ps
  if [ -z "$healthy" ]; then
    echo "!! The new version did not become healthy. Recent web log:"
    nsms logs --tail=40 web
    exit 1
  fi

  echo "==> Recent bridge log"
  nsms logs --tail=15 bridge
  echo "==> Deployed $(git rev-parse --short HEAD)"
}

main "$@"
exit
