#!/usr/bin/env bash
# Deploys Penguin Surf as a Dockge stack to the Docker host and builds/starts the container.
# Usage: bash deploy/deploy.sh [user@host]
set -euo pipefail
TARGET="${1:-soma@192.168.178.118}"
STACK=/opt/stacks/penguin-surf
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# /opt/stacks belongs to root: create the folder once via a container and hand it to the SSH user
# $(id -u) is evaluated on the remote side (single quotes)
ssh "$TARGET" 'test -w /opt/stacks/penguin-surf || docker run --rm -v /opt/stacks:/s alpine sh -c "mkdir -p /s/penguin-surf && chown $(id -u):$(id -g) /s/penguin-surf"'

# Copy the source code (without node_modules/build artifacts)
tar -C "$ROOT" --exclude=node_modules --exclude=dist --exclude=certs --exclude=android --exclude=.claude -czf - . \
  | ssh "$TARGET" "rm -rf $STACK/app && mkdir -p $STACK/app && tar -xzf - -C $STACK/app"
scp -q "$ROOT/deploy/compose.yaml" "$TARGET:$STACK/compose.yaml"

ssh "$TARGET" "cd $STACK && docker compose up -d --build && docker compose ps"
