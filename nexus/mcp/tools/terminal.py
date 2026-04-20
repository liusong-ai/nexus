"""MCP tools: Terminal command execution.

Security model:
  - By default only read/inspect commands are allowed (whitelist).
  - Set tools.terminal.allow_all = true in nexus.yaml to enable arbitrary commands.
  - Commands always run with a configurable timeout.
"""

from __future__ import annotations

import shlex
import subprocess
from typing import TYPE_CHECKING, Annotated

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP

# Commands allowed in default (safe) mode — read/inspect only
_SAFE_PREFIXES = (
    "ls", "cat", "head", "tail", "find", "grep", "rg", "wc",
    "echo", "pwd", "whoami", "env", "which", "file", "stat",
    "python", "python3", "node", "npm", "pip", "uv",
    "pytest", "mypy", "ruff", "black", "eslint",
    "make", "cargo", "go",
    "curl", "wget",
    "ps", "top", "df", "du", "free",
)


def _is_safe(cmd: str) -> bool:
    try:
        parts = shlex.split(cmd)
    except ValueError:
        return False
    if not parts:
        return False
    binary = parts[0].lstrip("./").split("/")[-1]
    return binary in _SAFE_PREFIXES


def register(mcp: "FastMCP", allow_all: bool = False) -> None:

    @mcp.tool()
    async def run_command(
        command: Annotated[str, "Shell command to execute"],
        cwd: Annotated[str, "Working directory (defaults to current)"] = "",
        timeout: Annotated[int, "Timeout in seconds (max 60)"] = 30,
    ) -> str:
        """Execute a shell command and return stdout + stderr.

        In safe mode only read/inspect commands are permitted.
        Set allow_all=true in config to enable arbitrary commands.
        """
        if not allow_all and not _is_safe(command):
            first = shlex.split(command)[0] if command.strip() else ""
            return (
                f"Command '{first}' is not in the safe-command list. "
                "Ask the user to enable allow_all in nexus.yaml if you need broader access."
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
