#!/usr/bin/env bash
# Builds dist/handoff-skill.zip for uploading at claude.ai (Customize → Skills → Upload),
# which makes /handoff available in every Claude Code cloud session on your account.
set -euo pipefail
KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$KIT/dist"
rm -f "$KIT/dist/handoff-skill.zip"
cd "$KIT/skill"
if command -v zip >/dev/null; then
  zip -qr -X "$KIT/dist/handoff-skill.zip" handoff -x '*/.DS_Store' '*/node_modules/*' '*/.handoff-kit'
else
  python3 - "$KIT/dist/handoff-skill.zip" <<'EOF'
import os, sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk('handoff'):
        dirs[:] = [d for d in dirs if d != 'node_modules']
        for f in files:
            if f not in ('.DS_Store', '.handoff-kit'):
                z.write(os.path.join(root, f))
EOF
fi
echo "$KIT/dist/handoff-skill.zip"
