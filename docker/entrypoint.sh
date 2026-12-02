#!/bin/sh
set -e

PUID="${PUID:-99}"
PGID="${PGID:-100}"
UMASK="${UMASK:-022}"
TAKEOVER="${TAKEOVER:-false}"

umask "$UMASK"

if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data /app/storage /app/config 2>/dev/null || true

  if [ "$TAKEOVER" = "true" ]; then
    chown -R "$PUID:$PGID" /app/data /app/storage /app/config 2>/dev/null || true
  else
    chown "$PUID:$PGID" /app/data /app/storage /app/config 2>/dev/null || true
    chown "$PUID:$PGID" /app/data/*.sqlite* /app/data/*.sqlite3 /app/config/*.txt /app/config/*.conf 2>/dev/null || true
  fi

  exec setpriv --reuid "$PUID" --regid "$PGID" --clear-groups \
    env HOME=/app/data "$@"
fi

exec "$@"
