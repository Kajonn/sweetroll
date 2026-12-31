#!/bin/sh
set -eu

# A new volume belongs to root. Its folder is given to the user of the server,
# which then runs without the rights of root.
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$SWEETROLL_MEDIA_DIR"
  chown node:node "$SWEETROLL_MEDIA_DIR"
  # shellcheck disable=SC2016
  exec su -s /bin/sh node -c 'exec "$@"' sh "$@"
fi
exec "$@"
