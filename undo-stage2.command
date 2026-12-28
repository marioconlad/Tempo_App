#!/bin/bash
# Puts Tempo's code back to how it was before Stage 2 (19 Dec 2026), then rebuilds the app.
# Your tasks and notes are NOT touched (they live inside the app, not in this folder).
ROOT="$(cd "$(dirname "$0")" && pwd)"   # the folder this file is in
SRC="$ROOT/app-source"
BAK="$ROOT/backups/src_zip.backup-2026-12-19-stage2"
if [ ! -d "$BAK/src" ]; then echo "Backup not found at $BAK. Nothing changed."; exit 1; fi
echo "Restoring the code from before Stage 2..."
rm -rf "$SRC/src" && cp -R "$BAK/src" "$SRC/src" || { echo "Could not copy the backup. Nothing else changed."; exit 1; }
echo "Done. Now rebuilding the app (takes a few minutes)..."
bash "$ROOT/update-tempo.command"
