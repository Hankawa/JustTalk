#!/bin/bash
# Daily copy of what the server keeps (installed by scripts/deploy.mjs as the user timer justtalk-backup; no root).
#   ~/justtalk-web/backups/<date>/   on this disk, with env (secrets), readable by this user only
#   $BACKUP_COPY/<date>/             a second disk if BACKUP_COPY is set in env; databases only, never env or the push key
# SQLite files are copied with VACUUM INTO, which gives a complete file even while the service writes. 30 of each are kept.
# Restore: systemctl --user stop justtalk-web; cp backups/<date>/*.db data/; systemctl --user start justtalk-web
set -euo pipefail
cd ~/justtalk-web
umask 077
stamp=$(date +%Y%m%d-%H%M%S)
dir=backups/$stamp
mkdir -p "$dir"
shopt -s nullglob
for f in data/*.db; do
  rm -f "$dir/$(basename "$f")"
  node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { readOnly: true });
    db.exec("VACUUM INTO " + JSON.stringify(process.argv[2]).replace(/"/g, "\x27"));
    db.close();' "$f" "$dir/$(basename "$f")"
done
for f in data/*; do
  case "$f" in *.db | *.db-wal | *.db-shm | *.db-journal) ;; *) [ -f "$f" ] && cp -p "$f" "$dir/" ;; esac
done
[ -f env ] && cp -p env "$dir/env"
# kept accounts (keep.ts): only ciphertext. Hard links, so an unchanged copy takes no room; a new version is a new file (written, then renamed)
[ -d data/keep ] && cp -al data/keep "$dir/keep"
ls -1d backups/*/ | sort | head -n -30 | xargs -r rm -rf --
copy=$(sed -n 's/^BACKUP_COPY=//p' env 2>/dev/null | tail -1)
if [ -n "$copy" ] && [ -d "$(dirname "$copy")" ]; then
  mkdir -p "$copy/$stamp"
  # the second disk may be NTFS, which keeps no owners and lets everybody read: plain copies, and no secrets (env, the push key).
  # keep/ is a folder (only ciphertext): -r, as hard links cannot cross disks (12-21..12-29 plain cp stopped at it, so these copies were empty)
  for f in "$dir"/*; do case "$(basename "$f")" in env | vapid.json) ;; *) cp -r "$f" "$copy/$stamp/" ;; esac; done
  ls -1d "$copy"/*/ | sort | head -n -30 | xargs -r rm -rf --
fi
echo "backup $stamp: $(ls "$dir" | wc -l) files, $(du -sh "$dir" | cut -f1)"
