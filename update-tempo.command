#!/bin/bash
# ------------------------------------------------------------
#  Update Tempo
#  Double-click this file (or run: bash ~/Documents/Tempo/update-tempo.command)
#  It rebuilds Tempo from your code and puts the new app in Applications.
#  Your tasks and notes are NOT touched: they live inside the app's storage.
# ------------------------------------------------------------

ROOT="$(cd "$(dirname "$0")" && pwd)"   # the folder this file is in
SRC="$ROOT/app-source"
DMG="$SRC/release/Tempo-1.0.0-arm64.dmg"

say_step() { echo ""; echo "▶ $1"; }
fail() {
  echo ""
  echo "✖ Something went wrong: $1"
  echo "  Nothing was changed in your Applications folder."
  echo "  Copy the lines above and send them to Claude."
  echo ""
  read -n 1 -s -r -p "Press any key to close this window."
  exit 1
}

clear
echo "Tempo updater"
echo "============="
echo "This takes 1-3 minutes. You can leave this window open and do something else."

say_step "1/5  Checking your Mac has what it needs"
command -v node >/dev/null 2>&1 || fail "Node.js is not installed. Install it from https://nodejs.org (LTS version), then run this again."
[ -d "$SRC" ] || fail "I can't find the Tempo code folder at $SRC"
echo "   OK (Node $(node -v))"

cd "$SRC" || fail "Could not open the Tempo code folder."

say_step "2/5  Making sure the building blocks are installed"
if [ ! -d node_modules ]; then
  npm install >/tmp/tempo-npm.log 2>&1 || { tail -20 /tmp/tempo-npm.log; fail "Installing the building blocks failed."; }
fi
echo "   OK"

say_step "3/5  Closing Tempo if it is open"
osascript -e 'quit app "Tempo"' >/dev/null 2>&1
sleep 2
pkill -x Tempo >/dev/null 2>&1
echo "   OK"

say_step "4/5  Building the new version (the longest step)"
npm run package:mac >/tmp/tempo-build.log 2>&1 || { tail -30 /tmp/tempo-build.log; fail "The build failed. The full log is in /tmp/tempo-build.log"; }
[ -f "$DMG" ] || fail "The build finished but the installer file is missing."
echo "   OK"

say_step "5/5  Putting the new Tempo in Applications"
MNT=$(hdiutil attach "$DMG" -nobrowse | grep "/Volumes/" | tail -1 | awk -F'\t' '{print $NF}')
[ -d "$MNT/Tempo.app" ] || fail "Could not open the installer file."
rm -rf "/Applications/Tempo.app" && cp -R "$MNT/Tempo.app" /Applications/ || { hdiutil detach "$MNT" -quiet; fail "Could not copy Tempo into Applications."; }
hdiutil detach "$MNT" -quiet
echo "   OK"

echo ""
echo "✔ Done. Tempo is updated and opening now."
open -a "/Applications/Tempo.app"
echo ""
read -n 1 -s -r -p "Press any key to close this window."
