#!/bin/bash
# Removes the Afterglow Mac companion's schedule. Your photographs are never touched.
#
#   ./uninstall.sh            stop and remove the scheduled job
#   ./uninstall.sh --purge    also remove the app, its memory of what was exported, the
#                             saved server address and token, and the logs
#
# STATUS: not yet run on a Mac.
set -euo pipefail

LABEL="app.afterglow.sync"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SUPPORT="$HOME/Library/Application Support/Afterglow"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/afterglow"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
if [[ -f "$PLIST" ]]; then
  /bin/rm -f "$PLIST"
fi
echo "The scheduled job is removed."

if [[ "${1:-}" == "--purge" ]]; then
  for target in "$HOME/Applications/AfterglowExport.app" "$SUPPORT" "$CONFIG_DIR" "$HOME/Library/Logs/Afterglow"; do
    # Only ever remove these four known locations, and only when they are really there.
    if [[ -n "$target" && -e "$target" ]]; then
      /bin/rm -rf -- "$target"
      echo "Removed $target"
    fi
  done
  echo "To withdraw the Photos permission too: System Settings → Privacy & Security → Photos."
  echo "Remember to revoke the ingest token in Afterglow → Settings."
else
  echo "Left in place (use --purge to remove): the app, its export memory, your saved token, the logs."
fi
echo "Your export folder (copies of photographs you chose) was not touched; delete it yourself if you wish."
