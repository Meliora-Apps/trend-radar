#!/bin/sh
# Puts Trend Radar's site and server stack live on netcup-1 in /srv/trend-radar.
#
#   deploy/netcup/deploy.sh                          # build here, copy, put live
#   TAG=<tag> SKIP_BUILD=1 deploy/netcup/deploy.sh   # an image already there (rolling back)
#
# The backend's functions go separately, before the site: deploy/netcup/convex.sh deploy -y
# The stack's one secret (INSTANCE_SECRET) stays in /srv/trend-radar/.env, made there the first time. Google's keys and the
# rest are the backend's own settings (convex.sh env list).
set -eu
DIR=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$DIR/../.." && pwd)
SSH=${SERVERS:-$HOME/Documents/servers}/tools/ssh.sh
TAG=${TAG:-$(date -u +%Y%m%d-%H%M%S)}
REMOTE=/srv/trend-radar
B=$(mktemp -d); trap 'rm -rf "$B"' EXIT INT TERM
if [ -z "${SKIP_BUILD:-}" ]; then
  cd "$ROOT"
  echo "== build"
  VITE_CONVEX_URL=https://trend-radar.meliorapps.uk npm run build > "$B/log" 2>&1 || { tail -40 "$B/log"; exit 1; }
  mkdir "$B/img"; cp -R dist "$B/img/dist"; cp "$DIR/Dockerfile" "$DIR/Caddyfile" "$B/img/"
  COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata --exclude .DS_Store -C "$B/img" -czf - . \
    | "$SSH" "set -e; d=\$(mktemp -d); trap 'rm -rf \$d' EXIT; tar --no-same-owner -C \$d -xzf -; chmod -R a+rX \$d; docker build -q -t trend-radar-web:$TAG \$d >/dev/null; echo made trend-radar-web:$TAG"
fi
echo "== stack files"
COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -C "$DIR" -cf - compose.yaml backup.mjs \
  | "$SSH" "set -e; umask 077; mkdir -p $REMOTE; rm -rf $REMOTE/.next; mkdir $REMOTE/.next; tar --no-same-owner -C $REMOTE/.next -xf -; chown -R root:root $REMOTE/.next; chmod 644 $REMOTE/.next/*
    S=\$(sed -n 's/^INSTANCE_SECRET=//p' $REMOTE/.env 2>/dev/null || true); [ -n \"\$S\" ] || S=\$(openssl rand -hex 32)
    printf 'TAG=%s\nINSTANCE_SECRET=%s\n' '$TAG' \"\$S\" > $REMOTE/.next/.env"
echo "== put live"
# backup.mjs is mounted as a file: a container sees a new one only once it starts again.
"$SSH" "rollout $REMOTE && cd $REMOTE && docker compose restart backup >/dev/null 2>&1 && docker compose ps -a --format 'table {{.Service}}\t{{.Status}}'"
"$SSH" 'proxy-site trend-radar.caddy' < "$DIR/trend-radar.caddy"
echo "== deployed trend-radar-web:$TAG"
