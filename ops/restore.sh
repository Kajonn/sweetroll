#!/bin/sh
# Puts a backup into an empty database and an empty folder:
#
#   DATABASE_URL=postgres://… SWEETROLL_MEDIA_DIR=/app/data/media ops/restore.sh /backups/2027-01-31T18:00Z
#
# It stops when there is something in either of them, so it cannot write over
# what is in use. Afterwards run the database initializer: it gives the server's
# role its rights again.
set -eu

folder="${1:?Name the folder of the backup.}"
: "${DATABASE_URL:?}" "${SWEETROLL_MEDIA_DIR:?}"
(cd "$folder" && sha256sum -c SHA256SUMS)

tables=$(psql "$DATABASE_URL" -XAtc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
if [ "$tables" != "0" ]; then
  echo "The database is not empty: it has $tables tables." >&2
  exit 1
fi
mkdir -p "$SWEETROLL_MEDIA_DIR"
if [ -n "$(ls -A "$SWEETROLL_MEDIA_DIR")" ]; then
  echo "$SWEETROLL_MEDIA_DIR is not empty." >&2
  exit 1
fi

pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$DATABASE_URL" "$folder/database.dump"
tar -C "$SWEETROLL_MEDIA_DIR" -xzf "$folder/pictures.tar.gz"
echo "Restored: $folder"
