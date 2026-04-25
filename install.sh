#!/bin/sh
# Nexus installer — downloads the correct pre-built binary for the current platform.
# Usage:  curl -fsSL https://gitlab.arnas.fun/lsproject/applications/nexus/-/raw/main/install.sh | sh
set -e

REPO_URL="https://gitlab.arnas.fun/lsproject/applications/nexus"
VERSION="${NEXUS_VERSION:-latest}"
INSTALL_DIR="${NEXUS_INSTALL_DIR:-$HOME/.local/bin}"

# ── Platform detection ────────────────────────────────────────────
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)

case "${OS}-${ARCH}" in
  darwin-arm64)  BINARY="nexus-darwin-arm64" ;;
  darwin-x86_64) BINARY="nexus-darwin-x64"   ;;
  linux-x86_64)  BINARY="nexus-linux-x64"    ;;
  linux-aarch64) BINARY="nexus-linux-arm64"  ;;
  linux-arm64)   BINARY="nexus-linux-arm64"  ;;
  *)
    echo "Unsupported platform: ${OS}-${ARCH}"
    echo "Please download manually from: ${REPO_URL}/-/releases"
    exit 1
    ;;
esac

# ── Resolve version ───────────────────────────────────────────────
if [ "$VERSION" = "latest" ]; then
  VERSION=$(curl -fsSL "${REPO_URL}/-/releases/permalink/latest" \
    -o /dev/null -w "%{url_effective}" 2>/dev/null \
    | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | head -1)
  if [ -z "$VERSION" ]; then
    echo "Could not resolve latest version. Set NEXUS_VERSION=vX.Y.Z and retry."
    exit 1
  fi
fi

# ── Download ──────────────────────────────────────────────────────
PROJECT_ID="lsproject%2Fapplications%2Fnexus"  # URL-encoded GitLab path
DOWNLOAD_URL="${REPO_URL%-*}api/v4/projects/${PROJECT_ID}/packages/generic/nexus/${VERSION}/${BINARY}"
DOWNLOAD_URL="https://gitlab.arnas.fun/api/v4/projects/${PROJECT_ID}/packages/generic/nexus/${VERSION}/${BINARY}"

echo "Installing Nexus ${VERSION} (${BINARY})..."
mkdir -p "$INSTALL_DIR"
TMP=$(mktemp)
curl -fsSL "$DOWNLOAD_URL" -o "$TMP"
chmod +x "$TMP"
mv "$TMP" "${INSTALL_DIR}/nexus"

# ── PATH hint ─────────────────────────────────────────────────────
echo "nexus installed to: ${INSTALL_DIR}/nexus"
if ! echo ":${PATH}:" | grep -q ":${INSTALL_DIR}:"; then
  echo ""
  echo "Add to your shell profile:"
  echo "  export PATH=\"\$PATH:${INSTALL_DIR}\""
fi
echo ""
echo "Run 'nexus init' to configure your model runtime."
