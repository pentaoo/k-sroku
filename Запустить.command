#!/bin/zsh
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
if ! command -v node >/dev/null || ! node -e 'require("node:sqlite")' 2>/dev/null; then
  echo "Нужен Node.js 22.16+ с SQLite. Откроем автономную версию в браузере."
  open "https://pentaoo.github.io/k-sroku/"
  exit 0
fi
exec node server/main.js --open
