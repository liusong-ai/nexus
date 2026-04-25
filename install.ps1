# Nexus Windows installer
# Usage: irm https://gitlab.arnas.fun/lsproject/applications/nexus/-/raw/main/install.ps1 | iex

$ErrorActionPreference = "Stop"

$repo    = "https://gitlab.arnas.fun/lsproject/applications/nexus"
$apiBase = "https://gitlab.arnas.fun/api/v4/projects/lsproject%2Fapplications%2Fnexus"
$binary  = "nexus-windows-x64.exe"
$dest    = "$env:LOCALAPPDATA\Programs\nexus"
$bin     = "$dest\nexus.exe"

# Resolve latest tag
Write-Host "Fetching latest release..."
$tag = (Invoke-RestMethod "$apiBase/releases?per_page=1")[0].tag_name
if (-not $tag) { throw "Could not determine latest release tag." }
Write-Host "Latest release: $tag"

$url = "$apiBase/packages/generic/nexus/$tag/$binary"

# Download
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Write-Host "Downloading $binary..."
Invoke-WebRequest -Uri $url -OutFile $bin

Write-Host ""
Write-Host "Nexus installed to: $bin"
Write-Host ""

# PATH hint
$userPath = [Environment]::GetEnvironmentVariable("PATH", "User")
if ($userPath -notlike "*$dest*") {
    [Environment]::SetEnvironmentVariable("PATH", "$userPath;$dest", "User")
    Write-Host "Added $dest to your PATH (restart terminal to take effect)."
} else {
    Write-Host "$dest is already in PATH."
}

Write-Host ""
Write-Host "Run 'nexus init' to configure your local model runtime."
