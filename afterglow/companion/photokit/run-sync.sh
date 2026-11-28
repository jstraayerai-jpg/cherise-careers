#!/bin/bash
# The scheduled job: export what is new in the album, then send the folder to Afterglow.
# Installed to ~/Library/Application Support/Afterglow/ and run by the LaunchAgent.
#
# STATUS: not yet run on a Mac (the sync half, afterglow-sync.mjs, is tested on Linux).
set -u

SUPPORT="$HOME/Library/Application Support/Afterglow"
LOG_DIR="$HOME/Library/Logs/Afterglow"
LOG="$LOG_DIR/sync.log"

# Written by install.sh: AFTERGLOW_ALBUM, AFTERGLOW_EXPORT_DIR, AFTERGLOW_NODE, AFTERGLOW_APP
if [[ -f "$SUPPORT/settings.env" ]]; then
  # shellcheck disable=SC1091
  source "$SUPPORT/settings.env"
fi
ALBUM="${AFTERGLOW_ALBUM:-Afterglow}"
EXPORT_DIR="${AFTERGLOW_EXPORT_DIR:-$HOME/Pictures/Afterglow Export}"
APP="${AFTERGLOW_APP:-$HOME/Applications/AfterglowExport.app}"
NODE="${AFTERGLOW_NODE:-$(command -v node || true)}"

mkdir -p "$LOG_DIR" "$EXPORT_DIR"
# Keep the log small: start again once it passes about 1 MB.
if [[ -f "$LOG" ]] && [[ "$(stat -f%z "$LOG" 2>/dev/null || echo 0)" -gt 1048576 ]]; then
  mv -f "$LOG" "$LOG.1"
fi

echo "── $(date '+%Y-%m-%d %H:%M:%S') ──"

# 1. Export. Photos permission belongs to the app bundle, so the program inside it is what runs.
#    If macOS refuses Photos access when started this way, set AFTERGLOW_EXPORT_VIA_OPEN=1 in
#    settings.env to launch the app through LaunchServices instead (same result, but the exit
#    code is not reported back).
EXPORTER="$APP/Contents/MacOS/afterglow-export"
code=0
if [[ ! -x "$EXPORTER" ]]; then
  echo "AfterglowExport is not installed at $APP. Run install.sh again."
  code=127
elif [[ "${AFTERGLOW_EXPORT_VIA_OPEN:-0}" == "1" ]]; then
  open -W -n -g "$APP" --stdout "$LOG" --stderr "$LOG" --args --album "$ALBUM" --out "$EXPORT_DIR" || code=$?
else
  "$EXPORTER" --album "$ALBUM" --out "$EXPORT_DIR" || code=$?
fi
case "$code" in
  0) ;;
  2) echo "Photos access is switched off for AfterglowExport (System Settings → Privacy & Security → Photos)." ;;
  3) echo "Photos access is set to Selected Photos; it needs Full Access to read an album." ;;
  4) echo "The album “$ALBUM” was not found in Photos on this Mac." ;;
  5) echo "Some photographs could not be exported this time; they will be tried again." ;;
  *) echo "The exporter stopped with code $code." ;;
esac

# 2. Send whatever is in the folder — including anything left from an earlier run that
#    could not reach the server. The script uploads each file once and never deletes.
if [[ -z "$NODE" || ! -x "$NODE" ]]; then
  echo "Node was not found (looked for: ${NODE:-node on PATH}). Install Node 20+ and run install.sh again."
  exit 1
fi
"$NODE" "$SUPPORT/afterglow-sync.mjs" --dir "$EXPORT_DIR" --quiet
sync_code=$?
case "$sync_code" in
  0) ;;
  2) echo "Afterglow could not be reached. Nothing is lost; the next run will catch up." ;;
  3) echo "Afterglow refused the token. Create a new ingest token in Settings and run install.sh again." ;;
  *) echo "The sync finished with code $sync_code." ;;
esac
exit "$sync_code"
