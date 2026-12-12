#!/bin/sh
# One-time (re)install of the mini's LaunchAgents. Safe to run again.
set -e
cd "$(dirname "$0")/.."
SUPPORT="$HOME/Library/Application Support/rts-app"
AGENTS="$HOME/Library/LaunchAgents"
mkdir -p "$SUPPORT/backups" "$AGENTS"
cp deploy/run.sh "$SUPPORT/run.sh"
for name in com.benprovan.rts-app com.benprovan.rts-app.backup; do
  cp "deploy/$name.plist" "$AGENTS/$name.plist"
  launchctl bootout "gui/$(id -u)/$name" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$AGENTS/$name.plist"
done
echo "installed. Service log: ~/Library/Logs/rts-app/service.log"
