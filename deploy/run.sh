#!/bin/sh
# Launcher used by the mini's LaunchAgents. Installed (copied) to the INTERNAL
# drive by scripts/install-service.sh so it still exists when the external
# drive is unplugged. Usage: run.sh serve | run.sh backup
APP_HOME="/Volumes/Mac Mini External SSD/Coding Projects/RTS App"
REPO="$APP_HOME/repo"
NODE="$HOME/.local/bin/node"
LOG_DIR="$HOME/Library/Logs/rts-app"
LOG="$LOG_DIR/service.log"
mkdir -p "$LOG_DIR"
say() { echo "$(date '+%Y-%m-%dT%H:%M:%S') $*" >> "$LOG"; }

export DATA_DIR="$APP_HOME/data"
export BACKUP_DIR="$HOME/Library/Application Support/rts-app/backups"
export PORT=3010

case "$1" in
  serve)
    if [ ! -f "$REPO/server.js" ]; then
      say "NOT RUNNING: external drive is not mounted ($REPO missing). Waiting for it."
      while [ ! -f "$REPO/server.js" ]; do sleep 10; done
      say "external drive is back; starting server"
    fi
    cd "$REPO" || { say "cannot enter $REPO (macOS privacy block on removable volumes?)"; sleep 30; exit 1; }
    say "starting server on :$PORT"
    exec "$NODE" server.js >/dev/null 2>>"$LOG"
    ;;
  backup)
    if [ ! -f "$REPO/scripts/backup.js" ]; then
      say "BACKUP SKIPPED: external drive is not mounted"
      exit 0
    fi
    cd "$REPO" && "$NODE" scripts/backup.js >>"$LOG" 2>&1
    ;;
  *) echo "usage: run.sh serve|backup"; exit 2 ;;
esac
