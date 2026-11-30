#!/bin/sh
# A bind-mounted ./data may be owned by root: fix ownership, then drop to the node user.
set -e
if [ "$(id -u)" = "0" ]; then
  chown -R node:node /app/data 2>/dev/null || true
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
