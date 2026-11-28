#!/bin/bash
# Installs the Afterglow Mac companion for the current user:
#   · AfterglowExport.app        → ~/Applications
#   · afterglow-sync.mjs + job   → ~/Library/Application Support/Afterglow
#   · your server address + token → ~/.config/afterglow/config.json (private to you)
#   · a LaunchAgent that exports and syncs at login and every hour
#
# STATUS: not yet run on a Mac. Written against Apple's documentation; read it before you run it.
#
#   ./install.sh [--album "Afterglow"] [--export-dir "~/Pictures/Afterglow Export"] [--interval 3600]
#
# Nothing here needs sudo, and nothing is installed outside your home folder.
set -euo pipefail
cd "$(dirname "$0")"
HERE="$(pwd)"

ALBUM="Afterglow"
EXPORT_DIR="$HOME/Pictures/Afterglow Export"
INTERVAL=3600
while [[ $# -gt 0 ]]; do
  case "$1" in
    --album) ALBUM="$2"; shift 2 ;;
    --export-dir) EXPORT_DIR="${2/#\~/$HOME}"; shift 2 ;;
    --interval) INTERVAL="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 64 ;;
  esac
done

[[ "$(uname -s)" == "Darwin" ]] || { echo "This installs a macOS helper; run it on your Mac." >&2; exit 1; }

NODE="$(command -v node || true)"
if [[ -z "$NODE" ]] || ! "$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
  echo "Node 20 or newer is needed (https://nodejs.org, or: brew install node)." >&2
  exit 1
fi

LABEL="app.afterglow.sync"
APP_DEST="$HOME/Applications/AfterglowExport.app"
SUPPORT="$HOME/Library/Application Support/Afterglow"
LOG_DIR="$HOME/Library/Logs/Afterglow"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}/afterglow/config.json"

# 1. The exporter app.
[[ -d build/AfterglowExport.app ]] || ./build.sh
mkdir -p "$HOME/Applications" "$SUPPORT" "$LOG_DIR" "$EXPORT_DIR" "$HOME/Library/LaunchAgents"
rm -rf "$APP_DEST"
ditto build/AfterglowExport.app "$APP_DEST"

# 2. The sync script and the job.
install -m 644 "$HERE/../afterglow-sync.mjs" "$SUPPORT/afterglow-sync.mjs"
install -m 755 "$HERE/run-sync.sh" "$SUPPORT/run-sync.sh"
{
  printf 'AFTERGLOW_ALBUM=%q\n' "$ALBUM"
  printf 'AFTERGLOW_EXPORT_DIR=%q\n' "$EXPORT_DIR"
  printf 'AFTERGLOW_NODE=%q\n' "$NODE"
  printf 'AFTERGLOW_APP=%q\n' "$APP_DEST"
} > "$SUPPORT/settings.env"

# 3. Where to send photographs. The token is typed here, never passed on a command line
#    that other programs could read, and stored in a file only you can read.
if [[ -f "$CONFIG" ]]; then
  echo "Using the saved server address and token in $CONFIG."
else
  echo
  echo "Open Afterglow → Settings → Connect your photographs, create an ingest token, and paste it here."
  read -r -p "Afterglow address (https://…): " URL
  read -r -s -p "Ingest token (agl_ingest_…, not shown as you type): " TOKEN; echo
  AFTERGLOW_URL="$URL" AFTERGLOW_TOKEN="$TOKEN" "$NODE" "$SUPPORT/afterglow-sync.mjs" --save-config --dir "$EXPORT_DIR"
  unset TOKEN
fi

# 4. Ask for Photos access once, by hand. A job started in the background can be refused
#    without ever showing the prompt, so this first launch has to happen with you watching.
echo
echo "macOS will now ask whether AfterglowExport may access your Photos. Choose “Allow Full Access”."
echo "(It reads only the “$ALBUM” album and never changes your library.)"
ACCESS_LOG="$LOG_DIR/first-run.log"
: > "$ACCESS_LOG"
open -W -n "$APP_DEST" --stdout "$ACCESS_LOG" --stderr "$ACCESS_LOG" --args --request-access || true
cat "$ACCESS_LOG" || true
if ! grep -q "Photos access is granted" "$ACCESS_LOG" 2>/dev/null; then
  echo
  echo "Photos access was not confirmed. Open System Settings → Privacy & Security → Photos,"
  echo "give AfterglowExport Full Access, then run this installer again."
  exit 2
fi

# 5. The schedule. The plist is written here, on this Mac: launchd on recent macOS refuses
#    downloaded (quarantined) property lists.
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>/bin/bash</string>
		<string>$SUPPORT/run-sync.sh</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>StartInterval</key>
	<integer>$INTERVAL</integer>
	<key>ProcessType</key>
	<string>Background</string>
	<key>LimitLoadToSessionType</key>
	<string>Aqua</string>
	<key>AssociatedBundleIdentifiers</key>
	<array>
		<string>app.afterglow.photos-exporter</string>
	</array>
	<key>StandardOutPath</key>
	<string>$LOG_DIR/sync.log</string>
	<key>StandardErrorPath</key>
	<string>$LOG_DIR/sync.log</string>
</dict>
</plist>
PLIST
xattr -d com.apple.quarantine "$PLIST" 2>/dev/null || true

DOMAIN="gui/$(id -u)"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST"
launchctl kickstart -k "$DOMAIN/$LABEL" || true

echo
echo "Installed. Afterglow will look at the “$ALBUM” album at login and every $((INTERVAL / 60)) minutes."
echo "  Photographs are copied to:  $EXPORT_DIR"
echo "  Log:                        $LOG_DIR/sync.log"
echo "  Run it now:                 launchctl kickstart -k $DOMAIN/$LABEL"
echo "  Remove it:                  ./uninstall.sh"
