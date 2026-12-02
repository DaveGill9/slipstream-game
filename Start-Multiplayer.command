#!/bin/bash
# Finder launches .command files in Terminal, sometimes without Homebrew's PATH.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd -- "$(dirname -- "$0")" || exit 1

fail() {
  printf '\n%s\n' "$1"
  read -r -p "Press Return to close this window. "
  exit 1
}

command -v node >/dev/null 2>&1 || fail "Install Node.js 22.12 or newer from https://nodejs.org/ and try again."
if [ -z "$CLOUDFLARED_PATH" ]; then
  command -v cloudflared >/dev/null 2>&1 || fail "Install the tunnel client with: brew install cloudflared"
fi

if [ -f package.json ] && [ -d src ]; then
  if [ ! -d node_modules ]; then
    npm ci || fail "Dependency installation failed. Check the messages above."
  fi
  if [ ! -f dist/index.html ] || [ ! -f server-dist/server.mjs ]; then
    npm run build || fail "Build failed. Check the messages above."
  fi
fi

printf '\nStarting Slipstream internet hosting. Keep this window open and your MacBook lid open.\n'
# Prevent idle sleep only while hosting; normal sleep settings return on exit.
mkdir -p .tools || fail "Could not create the hosting log folder."
set -o pipefail
caffeinate -i node scripts/start-online.mjs --open 2>&1 | tee .tools/hosting.log
result=$?
if [ "$result" -ne 0 ] && [ "$result" -ne 130 ]; then
  fail "Hosting stopped. Check the messages above, then double-click this launcher to try again."
fi
