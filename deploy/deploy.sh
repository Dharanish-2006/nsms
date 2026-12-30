#!/usr/bin/env bash
# The `nsms` alias does not exist in non-interactive shells, so the full compose command is spelled out.
set -euo pipefail

main() {
  cd "$HOME/nsms"
  nsms() {
    docker compose --env-file "$HOME/nsms/deploy/prod.env" -f "$HOME/nsms/deploy/docker-compose.prod.yml" --profile bridge "$@"
  }
  site_healthy() {
    local ps
    ps=$(nsms ps --format '{{.Service}} {{.Status}}')
    grep -q "^web .*(healthy)" <<<"$ps" && grep -q "^frontend .*(healthy)" <<<"$ps"
  }
  wait_healthy() {
    for _ in $(seq 1 45); do
      site_healthy && return 0
      sleep 2
    done
    return 1
  }

  echo "==> Pulling latest code"
  git pull --ff-only

  images=$(nsms config --images | sort -u)
  for img in $images; do
    docker image inspect "$img:latest" >/dev/null 2>&1 && docker tag "$img:latest" "$img:previous" || true
  done

  echo "==> Building new images (the running site keeps serving)"
  nsms build

  echo "==> Swapping in the new containers"
  nsms up -d
  nsms exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true

  echo "==> Waiting for the site to be healthy"
  if ! wait_healthy; then
    echo "!! The new version did not become healthy. Recent web log:"
    nsms logs --tail=40 web || true
    echo "==> Rolling back to the previous images"
    for img in $images; do
      docker image inspect "$img:previous" >/dev/null 2>&1 && docker tag "$img:previous" "$img:latest" || true
    done
    nsms up -d --no-build
    if wait_healthy; then
      echo "!! Rolled back: the site is running the previous version again. Fix the problem and push again."
    else
      echo "!! Rollback did not become healthy either. Check the server now."
    fi
    nsms ps
    exit 1
  fi

  nsms ps
  echo "==> Recent bridge log"
  nsms logs --tail=15 bridge
  echo "==> Deployed $(git rev-parse --short HEAD)"
}

main "$@"
exit
