#!/usr/bin/env bash
# RL-4: Package the Nexus VS Code extension and run a smoke-test checklist.
# Usage: ./scripts/package-extension.sh [--install]
#   --install  also install the .vsix into the running VS Code instance
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT_DIR="$SCRIPT_DIR/../vscode-extension"
DIST_DIR="$SCRIPT_DIR/../dist"

mkdir -p "$DIST_DIR"

echo "=== Nexus Extension Packager ==="
echo ""

# ── 1. Preflight ──────────────────────────────────────────────────────────────
echo "[1/4] Preflight checks"

if ! command -v node &>/dev/null; then
  echo "  ERROR: node not found. Install Node.js >= 18." >&2; exit 1
fi
if ! command -v npx &>/dev/null; then
  echo "  ERROR: npx not found. Install Node.js >= 18." >&2; exit 1
fi

EXT_VERSION=$(node -e "console.log(require('$EXT_DIR/package.json').version)")
EXT_NAME=$(node -e "console.log(require('$EXT_DIR/package.json').name)")
echo "  Extension : $EXT_NAME v$EXT_VERSION"
echo "  Node      : $(node --version)"

# ── 2. Build / package ───────────────────────────────────────────────────────
echo ""
echo "[2/4] Packaging VSIX"

VSIX_FILE="$DIST_DIR/${EXT_NAME}-${EXT_VERSION}.vsix"

REPO_URL=$(node -e "console.log(require('$EXT_DIR/package.json').repository?.url||'')" 2>/dev/null || true)
BASE_CONTENT_URL=""
if [[ "$REPO_URL" =~ (https?://[^/]+/[^/]+/[^/]+) ]]; then
  REPO_BASE="${BASH_REMATCH[1]%.git}"
  BASE_CONTENT_URL="--baseContentUrl ${REPO_BASE}/-/raw/main/vscode-extension"
fi

cd "$EXT_DIR"
# shellcheck disable=SC2086
npx @vscode/vsce package --out "$VSIX_FILE" --no-yarn $BASE_CONTENT_URL 2>&1 | sed 's/^/  /'

if [[ ! -f "$VSIX_FILE" ]]; then
  echo "  ERROR: VSIX not produced at $VSIX_FILE" >&2; exit 1
fi

VSIX_SIZE=$(du -sh "$VSIX_FILE" | cut -f1)
echo "  Output : $VSIX_FILE ($VSIX_SIZE)"

# ── 3. Install (optional) ─────────────────────────────────────────────────────
if [[ "${1:-}" == "--install" ]]; then
  echo ""
  echo "[3/4] Installing VSIX"
  if command -v code &>/dev/null; then
    code --install-extension "$VSIX_FILE" --force 2>&1 | sed 's/^/  /'
    echo "  Installed. Reload VS Code window to activate."
  else
    echo "  WARNING: 'code' CLI not found — install manually:"
    echo "    code --install-extension $VSIX_FILE"
  fi
else
  echo ""
  echo "[3/4] Install step skipped (pass --install to auto-install)"
fi

# ── 4. Smoke-test checklist ───────────────────────────────────────────────────
echo ""
echo "[4/4] Smoke-test checklist"
echo "  After installing the extension, verify the following manually:"
echo ""
echo "  BASIC"
echo "  [ ] Nexus icon appears in VS Code activity bar"
echo "  [ ] Clicking icon opens the Nexus webview panel"
echo "  [ ] Webview loads without JS errors (DevTools console)"
echo ""
echo "  TOPBAR / WORKSPACE"
echo "  [ ] Workspace badge shows project name + file count"
echo "  [ ] Settings modal opens and closes cleanly"
echo ""
echo "  COMPOSER"
echo "  [ ] Typing a message and pressing Enter sends it"
echo "  [ ] Mode switcher (Chat / Agent / Plan) changes mode"
echo "  [ ] Stop button appears during streaming and cancels cleanly"
echo ""
echo "  AGENT"
echo "  [ ] Agent mode: streaming response renders incrementally"
echo "  [ ] Activity strip shows 'Thinking…' during inference"
echo "  [ ] Activity strip hides after response completes"
echo "  [ ] file_change events appear in changeset panel"
echo "  [ ] 'Revert all' reverts changeset files to task-start SHA"
echo ""
echo "  SECURITY"
echo "  [ ] Tool approval card appears for write_file / run_command"
echo "  [ ] Allow/Deny buttons resolve correctly"
echo ""
echo "  CONTEXT MENU"
echo "  [ ] Right-click selection → 'Nexus: Ask About Selection' works"
echo "  [ ] Right-click selection → 'Nexus: Explain Selection' works"
echo ""
echo "=== Done ==="
echo "VSIX: $VSIX_FILE"
