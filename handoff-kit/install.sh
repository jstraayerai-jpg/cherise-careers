#!/usr/bin/env bash
# Installs the /handoff skill for Claude Code on this computer (macOS or Linux).
#
#   ./install.sh                 skill + global instructions + hooks (auto mode)
#   ./install.sh --mode remind   hooks only remind you; they never start a model turn
#   ./install.sh --no-hooks      skill + instructions only
#   ./install.sh --uninstall     remove everything this script added (packages are kept)
#
# Safe to run again: it replaces its own files and backs up anything else it edits.
set -euo pipefail

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
SKILL_DST="$CLAUDE_DIR/skills/handoff"
RUNTIME="$CLAUDE_DIR/handoff-runtime"
BIN_DIR="$HOME/.local/bin"
MODE=""; HOOKS=1; UNINSTALL=0; BROWSER=1
while [ $# -gt 0 ]; do
  case "$1" in
    --mode) MODE="$2"; shift ;;
    --no-hooks) HOOKS=0 ;;
    --no-browser) BROWSER=0 ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1"; exit 2 ;;
  esac
  shift
done

say() { printf '  %s\n' "$*"; }

NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  echo "Node.js 18 or newer is required (brew install node, or https://nodejs.org)."; exit 1
fi
if [ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  echo "Node.js 18 or newer is required (found $("$NODE" -v))."; exit 1
fi

if [ "$UNINSTALL" = 1 ]; then
  echo "Removing the handoff kit"
  if [ -f "$SKILL_DST/scripts/handoff.mjs" ]; then
    "$NODE" "$SKILL_DST/scripts/handoff.mjs" install-global --remove --claude-dir "$CLAUDE_DIR" | sed 's/^/  /'
  fi
  rm -rf "$SKILL_DST"; say "removed $SKILL_DST"
  rm -f "$BIN_DIR/handoff"; say "removed $BIN_DIR/handoff"
  say "kept: $RUNTIME (delete it to free ~10 MB), your handoff packages and $CLAUDE_DIR/handoff.json"
  exit 0
fi

echo "Installing the handoff kit"

# 1. The skill (self-contained: SKILL.md, reference/, scripts/)
if [ -d "$SKILL_DST" ] && [ ! -f "$SKILL_DST/.handoff-kit" ]; then
  mv "$SKILL_DST" "$SKILL_DST.bak-$(date +%Y%m%d%H%M%S)"
  say "an existing skill named 'handoff' was moved aside (.bak-*)"
fi
if [ -d "$SKILL_DST" ] && ! diff -rq -x .handoff-kit "$KIT/skill/handoff" "$SKILL_DST" >/dev/null 2>&1; then
  rm -rf "$CLAUDE_DIR/handoff-backups/previous"; mkdir -p "$CLAUDE_DIR/handoff-backups"
  cp -R "$SKILL_DST" "$CLAUDE_DIR/handoff-backups/previous"
  say "the previous version of the skill is kept in $CLAUDE_DIR/handoff-backups/previous"
fi
rm -rf "$SKILL_DST"
mkdir -p "$SKILL_DST"
cp -R "$KIT/skill/handoff/." "$SKILL_DST/"
date -u +%Y-%m-%dT%H:%M:%SZ > "$SKILL_DST/.handoff-kit"
say "skill: $SKILL_DST"

# 2. Global instructions, hooks and settings (JSON/Markdown edits done by Node, with backups)
ARGS=(install-global --claude-dir "$CLAUDE_DIR" --node "$NODE")
[ -n "$MODE" ] && ARGS+=(--mode "$MODE")   # an update keeps the mode already chosen
[ "$HOOKS" = 0 ] && ARGS+=(--no-hooks)
"$NODE" "$SKILL_DST/scripts/handoff.mjs" "${ARGS[@]}" | sed 's/^/  /'

# 3. A `handoff` terminal command (handoff copy, handoff copy --image, handoff where, ...)
mkdir -p "$BIN_DIR"
cat > "$BIN_DIR/handoff" <<EOF
#!/bin/sh
exec "$NODE" "$SKILL_DST/scripts/handoff.mjs" "\$@"
EOF
chmod +x "$BIN_DIR/handoff"
case ":$PATH:" in
  *":$BIN_DIR:"*) say "terminal command: handoff" ;;
  *) say "terminal command: $BIN_DIR/handoff (add $BIN_DIR to your PATH to type just 'handoff')" ;;
esac

# 4. Playwright for screenshots (the npm package is ~10 MB; on a Mac, Google Chrome is used if present)
if "$NODE" -e "require.resolve('playwright')" >/dev/null 2>&1 || [ -d "$RUNTIME/node_modules/playwright" ]; then
  say "Playwright: found"
else
  say "Playwright: installing into $RUNTIME ..."
  mkdir -p "$RUNTIME"
  (cd "$RUNTIME" && [ -f package.json ] || echo '{"private":true}' > package.json)
  npm install --prefix "$RUNTIME" --no-audit --no-fund --silent playwright >/dev/null
  say "Playwright: installed"
fi
if [ "$BROWSER" = 1 ]; then
  if [ "$(uname)" = "Darwin" ] && [ -d "/Applications/Google Chrome.app" ]; then
    say "browser: Google Chrome (no download needed)"
  elif ls "$HOME/Library/Caches/ms-playwright" "$HOME/.cache/ms-playwright" >/dev/null 2>&1; then
    say "browser: Playwright Chromium already present"
  else
    say "browser: downloading Playwright Chromium (~150 MB, once) ..."
    (cd "$RUNTIME" && npx --yes playwright install chromium >/dev/null 2>&1) && say "browser: installed" || say "browser: download failed — install Google Chrome or rerun later"
  fi
fi

# 5. Where things go: packages with each project, one ZIP per handoff in iCloud Drive
say "handoff packages: in each project, under .handoff/out/"
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
if [ "$(uname)" = "Darwin" ] && [ -d "$ICLOUD" ]; then
  mkdir -p "$ICLOUD/AI Handoffs"
  say "iPhone copies: $ICLOUD/AI Handoffs (Files → iCloud Drive → AI Handoffs)"
  if [ -d "$ICLOUD/Handoffs" ]; then say "note: packages from the earlier version are still in iCloud Drive/Handoffs (left as they are)"; fi
else
  say "iPhone copies: off — no iCloud Drive folder found on this computer"
fi

echo
echo "Done. In any Claude Code project, type /handoff (or just finish meaningful work)."
echo "Hooks mode: $([ "$HOOKS" = 1 ] && echo "${MODE:-unchanged (auto on a first install)}" || echo off). Change with: ./install.sh --mode remind|auto, or --no-hooks."
