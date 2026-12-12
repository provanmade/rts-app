#!/bin/sh
# Mini only: pull main, install packages if they changed, restart, check health.
cd "$(dirname "$0")/.." || exit 1
export PATH="$HOME/.local/bin:$PATH"
PORT=3010
fail() { echo "DEPLOY FAILED: $*"; exit 1; }

branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" = "main" ] || fail "this checkout is on '$branch'. The mini only runs main."
before=$(git rev-parse HEAD)
git pull --ff-only origin main || fail "git pull did not work (see message above)"
after=$(git rev-parse HEAD)

if [ -f package-lock.json ] && { [ ! -d node_modules ] || ! git diff --quiet "$before" "$after" -- package-lock.json; }; then
  echo "packages changed; installing"
  npm ci || fail "npm ci failed"
fi
if ! cmp -s deploy/run.sh "$HOME/Library/Application Support/rts-app/run.sh"; then
  cp deploy/run.sh "$HOME/Library/Application Support/rts-app/run.sh" && echo "updated launcher"
fi

launchctl kickstart -k "gui/$(id -u)/com.benprovan.rts-app" || fail "could not restart the service (run scripts/install-service.sh once)"
i=0
while [ $i -lt 15 ]; do
  sleep 1
  if curl -fsS "http://localhost:$PORT/health" 2>/dev/null | grep -q '"ok":true'; then
    echo "DEPLOY OK: $(git log -1 --format='%h %s') is live on :$PORT"
    exit 0
  fi
  i=$((i + 1))
done
fail "server did not become healthy in 15s. Check ~/Library/Logs/rts-app/service.log"
