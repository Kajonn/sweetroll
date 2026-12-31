#!/bin/sh
# Copies the database and the pictures into a new folder:
#
#   DATABASE_URL=postgres://… SWEETROLL_MEDIA_DIR=/app/data/media ops/backup.sh /backups/2027-01-31T18:00Z
#
# Needs the pg_dump of the server's version. The database comes first: a picture
# is stored before the database names it, so the copy of the pictures has every
# one that the copy of the database names.
set -eu

folder="${1:?Name the new folder of this backup.}"
: "${DATABASE_URL:?}" "${SWEETROLL_MEDIA_DIR:?}"
if [ -e "$folder" ] || [ -e "$folder.part" ]; then
  echo "$folder is there already, or a backup of that name did not end." >&2
  exit 1
fi

# It gets its name when it is complete.
mkdir -p "$folder.part"
pg_dump --format=custom --no-owner --no-privileges --file="$folder.part/database.dump" "$DATABASE_URL"
tar -C "$SWEETROLL_MEDIA_DIR" -czf "$folder.part/pictures.tar.gz" .
(cd "$folder.part" && sha256sum database.dump pictures.tar.gz > SHA256SUMS)
mv "$folder.part" "$folder"
echo "Backup complete: $folder"
