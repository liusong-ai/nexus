"""NodeBuilder — converts CodeSymbol objects into TextNode objects for embedding."""

from __future__ import annotations

import hashlib
from pathlib import Path

from nexus.core.storage.base import TextNode
from nexus.rag.code.symbols import CodeSymbol, SymbolKind


def _node_id(file_path: str, qualified_name: str, start_line: int) -> str:
    key = f"{file_path}::{qualified_name}::{start_line}"
    return hashlib.sha1(key.encode()).hexdigest()


def _build_header(sym: CodeSymbol) -> str:
    """Contextual header prepended to the source for better retrieval."""
    parts = [f"# [{sym.language}] {sym.kind.value}: {sym.qualified_name}"]
    parts.append(f"# File: {sym.file_path}  Lines: {sym.start_line}-{sym.end_line}")
    if sym.docstring:
        first_doc = sym.docstring.splitlines()[0][:120]
        parts.append(f"# Doc: {first_doc}")
    return "\n".join(parts)


def symbol_to_node(sym: CodeSymbol, max_tokens: int = 1024) -> TextNode:
    """Convert a single CodeSymbol → TextNode ready for embedding."""
    header = _build_header(sym)
    body = sym.source

    # Rough token estimate: 1 token ≈ 4 chars
    max_chars = max_tokens * 4
    if len(body) > max_chars:
        body = body[:max_chars] + "\n# ... (truncated)"

    text = f"{header}\n\n{body}"

    return TextNode(
        id=_node_id(sym.file_path, sym.qualified_name, sym.start_line),
        text=text,
        metadata={
            "file_path": sym.file_path,
            "name": sym.name,
            "qualified_name": sym.qualified_name,
            "kind": sym.kind.value,
            "language": sym.language,
            "start_line": sym.start_line,
            "end_line": sym.end_line,
            "signature": sym.signature,
            "is_entry_point": sym.is_entry_point,
        },
    )


def file_summary_node(file_path: str, symbols: list[CodeSymbol]) -> TextNode:
    """One summary node per file listing all extracted symbols."""
    lines = [f"# File summary: {file_path}", ""]
    for sym in symbols:
        lines.append(f"  {sym.kind.value:12s}  {sym.qualified_name}  (L{sym.start_line}-{sym.end_line})")
        if sym.docstring:
            lines.append(f"               {sym.docstring.splitlines()[0][:80]}")

    text = "\n".join(lines)
    fid = hashlib.sha1(f"summary::{file_path}".encode()).hexdigest()
    return TextNode(
        id=fid,
        text=text,
        metadata={
            "file_path": file_path,
            "kind": "file_summary",
            "symbol_count": len(symbols),
        },
    )


def build_nodes(
    symbols: list[CodeSymbol],
    file_path: str,
    *,
    include_file_summary: bool = True,
    max_tokens: int = 1024,
) -> list[TextNode]:
    """Convert all symbols from one file into TextNodes."""
    nodes = [symbol_to_node(s, max_tokens=max_tokens) for s in symbols]
    if include_file_summary and symbols:
        nodes.append(file_summary_node(file_path, symbols))
    return nodes
