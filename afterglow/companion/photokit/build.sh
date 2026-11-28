#!/bin/bash
# Builds AfterglowExport.app from Sources/main.swift.
#
# STATUS: not yet run on a Mac. Written against Apple's documentation.
#
#   ./build.sh                      # build and ad-hoc sign
#   ./build.sh --no-change-token    # if the persistent-change-token code does not compile on your SDK
#
# Signing — this decides whether macOS remembers your Photos permission:
#   Ad-hoc signing (the default here) gives the app a new identity on every build, so
#   macOS asks for Photos access again after each rebuild. That is fine if you build once.
#   For a stable identity, create a free "Apple Development" certificate (Xcode → Settings →
#   Accounts → add your Apple Account → Manage Certificates → + → Apple Development), then:
#       security find-identity -v -p codesigning          # copy the "Apple Development: …" name
#       AFTERGLOW_SIGN_IDENTITY="Apple Development: you@example.com (TEAMID)" ./build.sh
#   A self-signed code-signing certificate from Keychain Access works the same way.
set -euo pipefail
cd "$(dirname "$0")"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This builds a macOS app; run it on your Mac." >&2
  exit 1
fi
if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc was not found. Install Apple's command line tools first:  xcode-select --install" >&2
  exit 1
fi

FLAGS=()
for arg in "$@"; do
  case "$arg" in
    --no-change-token) FLAGS+=(-D NO_CHANGE_TOKEN) ;;
    *) echo "Unknown option: $arg" >&2; exit 64 ;;
  esac
done

APP="build/AfterglowExport.app"
IDENTITY="${AFTERGLOW_SIGN_IDENTITY:--}"   # "-" means ad hoc

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp Info.plist "$APP/Contents/Info.plist"

# Swift 5 language mode keeps the simple semaphore-based code free of Swift 6 concurrency errors.
swiftc -O -swift-version 5 \
  -target "$(uname -m)-apple-macos12.0" \
  -framework Photos -framework Foundation \
  ${FLAGS[@]+"${FLAGS[@]}"} \
  Sources/main.swift \
  -o "$APP/Contents/MacOS/afterglow-export"

codesign --force --sign "$IDENTITY" --identifier app.afterglow.photos-exporter "$APP"
codesign --verify --verbose=2 "$APP"

echo
echo "Built $APP"
if [[ "$IDENTITY" == "-" ]]; then
  echo "Signed ad hoc: macOS will ask for Photos access again if you rebuild. See the note at the top of this script."
else
  echo "Signed as: $IDENTITY"
fi
echo "Next: ./install.sh"
