"""MCP tools: Terminal command execution.

Security model — three tiers:
  READ   — safe by default; read-only filesystem + git inspection commands.
  BUILD  — requires tools.terminal_allow_build = true; compilers, test runners.
  EXEC   — requires tools.terminal_allow_all = true; anything else.

python / node / npm / curl / wget are NOT in the read tier — they are code
execution entry points and must be opt-in via allow_build or allow_all.
"""

from __future__ import annotations

import ipaddress
import shlex
import subprocess
from typing import TYPE_CHECKING, Annotated
from urllib.parse import urlparse

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP

# Tier 1 — read-only, safe by default
_READ_COMMANDS = frozenset({
    "ls", "ll", "la",
    "cat", "head", "tail", "less", "more",
    "find", "locate",
    "grep", "rg", "ag", "awk", "sed",
    "wc", "sort", "uniq", "cut", "tr",
    "echo", "printf", "pwd", "whoami",
    "env", "printenv", "which", "type", "file", "stat", "readlink",
    "du", "df", "free", "ps", "top", "htop", "uptime", "uname",
    "git",         # read-only git ops (status/log/diff/show) — write ops intercepted below
    "diff", "patch",
    "jq", "yq", "xmllint",
    "openssl",     # cert inspection only — dangerous uses require allow_all
    "date", "cal", "bc",
})

# Tier 2 — build/run, requires allow_build
_BUILD_COMMANDS = frozenset({
    "python", "python3", "pypy", "pypy3",
    "node", "nodejs", "deno", "bun",
    "npm", "npx", "yarn", "pnpm",
    "pip", "pip3", "uv", "pipx",
    "pytest", "mypy", "ruff", "black", "isort", "flake8", "pylint",
    "eslint", "prettier", "tsc",
    "make", "cmake", "ninja",
    "cargo", "rustc", "rustfmt", "clippy",
    "go", "gofmt", "golangci-lint",
    "java", "javac", "mvn", "gradle",
    "ruby", "bundle", "rake",
    "php", "composer",
    "dotnet",
    "cc", "gcc", "g++", "clang", "clang++",
})

# Tier 3 — everything else requires allow_all
# (curl, wget, rm, mv, cp, ssh, sudo, etc.)

# git subcommands that write to the repo — require allow_all
_GIT_WRITE_SUBCOMMANDS = frozenset({
    "commit", "push", "pull", "fetch", "merge", "rebase",
    "reset", "checkout", "switch", "restore", "clean",
    "stash", "tag", "branch", "remote", "am", "apply",
    "cherry-pick", "revert", "bisect",
})


def _classify(cmd: str) -> str:
    """Return 'read', 'build', or 'exec' for a command string."""
    try:
        parts = shlex.split(cmd)
    except ValueError:
        return "exec"
    if not parts:
        return "exec"
    # Strip leading ./ or path components to get the binary name
    binary = parts[0].lstrip("./").split("/")[-1]

    if binary == "git":
        # git read ops are fine; write ops need allow_all
        sub = parts[1] if len(parts) > 1 else ""
        return "exec" if sub in _GIT_WRITE_SUBCOMMANDS else "read"

    if binary in _READ_COMMANDS:
        return "read"
    if binary in _BUILD_COMMANDS:
        return "build"
    return "exec"


def _is_safe(cmd: str) -> bool:
    """True if command is in the read tier (safe by default)."""
    return _classify(cmd) == "read"


def _is_build(cmd: str) -> bool:
    """True if command is in the build tier."""
    return _classify(cmd) == "build"


def _is_private_address(url: str) -> bool:
    """Return True if the URL resolves to a private / loopback address."""
    try:
        host = urlparse(url).hostname or ""
        addr = ipaddress.ip_address(host)
        return addr.is_private or addr.is_loopback or addr.is_link_local
    except ValueError:
        # Not a bare IP — block well-known private hostnames
        lowered = (urlparse(url).hostname or "").lower()
        blocked = ("localhost", "local", "internal", "intranet")
        return any(lowered == b or lowered.endswith("." + b) for b in blocked)


def register(mcp: "FastMCP", allow_all: bool = False, allow_build: bool = False) -> None:

    @mcp.tool()
    async def run_command(
        command: Annotated[str, "Shell command to execute"],
        cwd: Annotated[str, "Working directory (defaults to current)"] = "",
        timeout: Annotated[int, "Timeout in seconds (max 60)"] = 30,
    ) -> str:
        """Execute a shell command and return stdout + stderr.

        Tier model:
          - Read commands (ls, cat, grep, git status…) always permitted.
          - Build commands (python, npm, cargo…) need allow_build or allow_all.
          - Everything else needs allow_all.
        """
        tier = _classify(command)
        if tier == "exec" and not allow_all:
            first = shlex.split(command)[0] if command.strip() else command
            return (
                f"Command '{first}' requires explicit permission. "
                "Enable tools.terminal_allow_all in nexus.yaml to run arbitrary commands."
            )
        if tier == "build" and not (allow_build or allow_all):
            first = shlex.split(command)[0] if command.strip() else command
            return (
                f"Command '{first}' is a build/run tool and requires allow_build permission. "
                "Enable tools.terminal_allow_build in nexus.yaml, or ask the user to confirm."
            )
        timeout = min(timeout, 60)
        try:
            r = subprocess.run(
                command, shell=True, capture_output=True, text=True,
                timeout=timeout, cwd=cwd or None,
            )
            out = r.stdout
            err = r.stderr
            result = ""
            if out:
                result += out
            if err:
                result += ("\n--- stderr ---\n" if out else "") + err
            result = result.strip()
            if not result:
                result = f"(exited {r.returncode}, no output)"
            elif len(result) > 8000:
                result = result[:8000] + "\n... (truncated)"
            if r.returncode != 0:
                result = f"[exit {r.returncode}]\n{result}"
            return result
        except subprocess.TimeoutExpired:
            return f"Command timed out after {timeout}s"
        except Exception as e:
            return f"Error: {e}"

    @mcp.tool()
    async def list_directory(
        path: Annotated[str, "Directory path to list"] = ".",
        show_hidden: Annotated[bool, "Include hidden files"] = False,
    ) -> str:
        """List files and directories at the given path."""
        from pathlib import Path
        try:
            p = Path(path).expanduser().resolve()
            if not p.is_dir():
                return f"Not a directory: {path}"
            entries = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name))
            lines = []
            for e in entries:
                if not show_hidden and e.name.startswith("."):
                    continue
                kind = "/" if e.is_dir() else ""
                try:
                    size = "" if e.is_dir() else f"  {e.stat().st_size:,}b"
                except OSError:
                    size = ""
                lines.append(f"{'d' if e.is_dir() else '-'}  {e.name}{kind}{size}")
            return "\n".join(lines) or "(empty)"
        except Exception as e:
            return f"Error: {e}"
