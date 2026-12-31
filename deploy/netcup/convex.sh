#!/bin/sh
# The Convex CLI against Trend Radar's backend on netcup-1: deploy/netcup/convex.sh deploy -y | logs | data <table> | env …
# It goes through an SSH tunnel of its own; the admin key is made on the server for this run and never saved.
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
SSH=${SERVERS:-$HOME/Documents/servers}/tools/ssh.sh
PORT=${PORT:-$((20000 + $$ % 20000))}
SSH_EXTRA="-N -L $PORT:127.0.0.1:13240 -o ExitOnForwardFailure=yes" "$SSH" >/dev/null 2>&1 & T=$!
# The tunnel is several processes deep (trend-radar, ssh.sh, ssh): end them all.
end() { for c in $(pgrep -P "$1"); do end "$c"; done; kill "$1" 2>/dev/null || true; }
trap 'end $T' EXIT INT TERM
KEY=$("$SSH" 'cd /srv/trend-radar && docker compose exec -T backend ./generate_admin_key.sh' 2>/dev/null | tail -1)
i=0; until curl -fsS -m 2 "http://127.0.0.1:$PORT/version" >/dev/null 2>&1; do i=$((i+1)); [ $i -lt 40 ] || { echo "no tunnel to netcup-1" >&2; exit 1; }; sleep 0.5; done
cd "$DIR/../.."
# Empty, not unset: the CLI would take the cloud deployment .env.local names.
CONVEX_DEPLOYMENT= CONVEX_DEPLOY_KEY= CONVEX_SELF_HOSTED_URL="http://127.0.0.1:$PORT" CONVEX_SELF_HOSTED_ADMIN_KEY="$KEY" npx convex "$@"
