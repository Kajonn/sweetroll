#!/bin/sh
# Removes all but the newest backups in a folder:
#
#   ops/prune-backups.sh /backups 144
#
# Only folders whose names are times, such as 2027-01-31T18:00Z, are touched.
set -eu

root="${1:?Name the folder with the backups.}"
keep="${2:?How many are kept?}"
[ "$keep" -ge 1 ]
cd "$root"
for name in *; do
  case "$name" in
    [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]Z) echo "$name" ;;
  esac
done | sort -r | tail -n "+$((keep + 1))" | while read -r name; do
  echo "Removing $root/$name"
  rm -r "./$name"
done
