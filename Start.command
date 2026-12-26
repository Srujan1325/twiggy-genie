#!/bin/zsh
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)' 2>/dev/null; then
  echo "Install Node.js 24 or newer before running Twiggy."
  exit 1
fi
echo "Keep this Terminal open. Press Control-C to stop Twiggy Genie."
(sleep 2; open "http://127.0.0.1:${PORT:-3000}") &
node server.js
