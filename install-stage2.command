#!/bin/bash
# Re-installs Tempo Stage 2 after "undo-stage2" (or on a fresh copy of the code), then rebuilds the app.
ROOT="$(cd "$(dirname "$0")" && pwd)"   # the folder this file is in
SRC="$ROOT/app-source"
D="$ROOT/updates"
for f in tempo-stage2d.tgz tempo-stage2e.tgz tempo-stage2f.tgz tempo-stage2g.tgz tempo-stage2h.tgz tempo-stage2i.tgz tempo-stage2j.tgz tempo-stage2k.tgz tempo-stage2l.tgz tempo-stage2m.tgz tempo-stage2n.tgz tempo-stage2o.tgz tempo-stage2p.tgz tempo-stage2q.tgz tempo-stage2r.tgz tempo-stage2s.tgz tempo-stage2t.tgz tempo-stage2u.tgz tempo-stage2v.tgz tempo-stage2w.tgz tempo-stage2x.tgz tempo-stage2y.tgz tempo-stage2z.tgz tempo-stage3a.tgz tempo-stage3b.tgz tempo-stage3c.tgz tempo-stage3d.tgz tempo-stage3e.tgz tempo-stage3f.tgz tempo-stage3g.tgz tempo-stage3h.tgz tempo-stage3i.tgz tempo-stage3j.tgz tempo-stage3k.tgz tempo-stage3l.tgz tempo-stage3m.tgz tempo-stage3n.tgz tempo-stage3o.tgz tempo-stage3p.tgz tempo-stage3q.tgz tempo-stage3r.tgz tempo-stage3s.tgz; do [ -f "$D/$f" ] || { echo "Can't find $D/$f. Nothing changed."; exit 1; }; done
for f in tempo-stage2d.tgz tempo-stage2e.tgz tempo-stage2f.tgz tempo-stage2g.tgz tempo-stage2h.tgz tempo-stage2i.tgz tempo-stage2j.tgz tempo-stage2k.tgz tempo-stage2l.tgz tempo-stage2m.tgz tempo-stage2n.tgz tempo-stage2o.tgz tempo-stage2p.tgz tempo-stage2q.tgz tempo-stage2r.tgz tempo-stage2s.tgz tempo-stage2t.tgz tempo-stage2u.tgz tempo-stage2v.tgz tempo-stage2w.tgz tempo-stage2x.tgz tempo-stage2y.tgz tempo-stage2z.tgz tempo-stage3a.tgz tempo-stage3b.tgz tempo-stage3c.tgz tempo-stage3d.tgz tempo-stage3e.tgz tempo-stage3f.tgz tempo-stage3g.tgz tempo-stage3h.tgz tempo-stage3i.tgz tempo-stage3j.tgz tempo-stage3k.tgz tempo-stage3l.tgz tempo-stage3m.tgz tempo-stage3n.tgz tempo-stage3o.tgz tempo-stage3p.tgz tempo-stage3q.tgz tempo-stage3r.tgz tempo-stage3s.tgz; do
  TMP="$(mktemp -d)"
  tar xzf "$D/$f" -C "$TMP" || { echo "$f looks broken. Stopping."; exit 1; }
  cp -R "$TMP/src/." "$SRC/src/" || { echo "Could not copy $f. Stopping."; exit 1; }
  [ -d "$TMP/electron" ] && cp -R "$TMP/electron/." "$SRC/electron/"
  rm -rf "$TMP"
done
echo "Stage 2 code is in place. Now building the app (takes a few minutes)..."
bash "$ROOT/update-tempo.command"
