#!/bin/bash
# Mac launcher: double-click to host online. All the work is in scripts/start-online.mjs.
# Finder may start this without Homebrew on the PATH.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd -- "$(dirname -- "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js 22.12 or newer from https://nodejs.org/ and try again."
elif node scripts/start-online.mjs --open || [ $? -eq 130 ]; then
  exit 0
fi
read -r -p "Hosting stopped. Press Return to close this window. "
