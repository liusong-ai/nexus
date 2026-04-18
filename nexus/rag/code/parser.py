"""TreeSitterParser — parse source files into CodeSymbol lists.

Grammar packages are loaded lazily so the import cost is only paid when a
language is actually needed.  Unknown extensions are silently skipped.
"""

from __future__ import annotations

import importlib
from pathlib import Path
from typing import Callable

from nexus.rag.code.symbols import CodeSymbol, SymbolKind

# Maps file extension → (tree_sitter_module_name, language_attr)
_GRAMMAR_MAP: dict[str, tuple[str, str]] = {
    ".py":   ("tree_sitter_python",     "language"),
    ".ts":   ("tree_sitter_typescript", "language_typescript"),
    ".tsx":  ("tree_sitter_typescript", "language_tsx"),
    ".js":   ("tree_sitter_javascript", "language"),
    ".jsx":  ("tree_sitter_javascript", "language"),
    ".go":   ("tree_sitter_go",         "language"),
    ".rs":   ("tree_sitter_rust",       "language"),
    ".java": ("tree_sitter_java",       "language"),
    ".c":    ("tree_sitter_c",          "language"),
    ".cpp":  ("tree_sitter_cpp",        "language"),
    ".cs":   ("tree_sitter_c_sharp",    "language"),
    ".rb":   ("tree_sitter_ruby",       "language"),
    ".sh":   ("tree_sitter_bash",       "language"),
    ".bash": ("tree_sitter_bash",       "language"),
}

# Cache loaded Language objects to avoid repeated importlib calls
_lang_cache: dict[str, object] = {}


def _get_language(ext: str) -> object | None:
    if ext in _lang_cache:
        return _lang_cache[ext]
    entry = _GRAMMAR_MAP.get(ext)
    if entry is None:
        return None
    module_name, attr = entry
    try:
        mod = importlib.import_module(module_name)
        lang = getattr(mod, attr)
        # tree-sitter >=0.22 exposes Language objects directly; older versions
        # expose a callable that returns a capsule — normalise both.
        if callable(lang) and not hasattr(lang, "name"):
            from tree_sitter import Language as TSLanguage
            lang = TSLanguage(lang())
        _lang_cache[ext] = lang
        return lang
    except (ImportError, AttributeError):
        return None


class TreeSitterParser:
    """Parse a source file and return all extracted CodeSymbol objects."""

    def __init__(self, min_lines: int = 3, max_tokens: int = 1024) -> None:
        self._min_lines = min_lines
        self._max_tokens = max_tokens

    def can_parse(self, path: Path) -> bool:
        return _get_language(path.suffix.lower()) is not None

    def parse(self, path: Path) -> list[CodeSymbol]:
        ext = path.suffix.lower()
        lang = _get_language(ext)
        if lang is None:
            return []

        try:
            source_bytes = path.read_bytes()
            source_text = source_bytes.decode("utf-8", errors="replace")
        except OSError:
            return []

        try:
            from tree_sitter import Parser
            parser = Parser(lang)  # type: ignore[arg-type]
            tree = parser.parse(source_bytes)
        except Exception:
            return []

        extractor = _get_extractor(ext)
        symbols = extractor(tree.root_node, source_text, str(path), ext.lstrip("."))

        return [s for s in symbols if s.line_count >= self._min_lines]


# ── Per-language extractors ──────────────────────────────────────────────────

def _src(node, text: str) -> str:
    return text[node.start_byte:node.end_byte]


def _line(node) -> tuple[int, int]:
    return node.start_point[0] + 1, node.end_point[0] + 1


def _first_line(source: str) -> str:
    for line in source.splitlines():
        stripped = line.strip()
        if stripped:
            return stripped
    return source[:80]


def _child_text(node, kind: str, text: str) -> str | None:
    for child in node.children:
        if child.type == kind:
            return _src(child, text)
    return None


# ── Python ───────────────────────────────────────────────────────────────────

def _extract_python(root, text: str, file_path: str, lang: str) -> list[CodeSymbol]:
    symbols: list[CodeSymbol] = []

    def walk(node, class_name: str | None = None) -> None:
        if node.type in ("function_definition", "async_function_definition"):
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            qualified = f"{class_name}.{name}" if class_name else name
            kind = SymbolKind.method if class_name else SymbolKind.function
            decorators = [
                _src(c, text)
                for c in node.children
                if c.type == "decorator"
            ]
            source = _src(node, text)
            start, end = _line(node)
            docstring = _extract_python_docstring(node, text)
            is_entry = name in ("main", "__main__")
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=qualified,
                kind=kind,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
                docstring=docstring,
                decorators=decorators,
                is_entry_point=is_entry,
            ))
            # walk into nested functions / methods
            for child in node.children:
                walk(child, class_name)

        elif node.type == "class_definition":
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            source = _src(node, text)
            start, end = _line(node)
            docstring = _extract_python_docstring(node, text)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=name,
                kind=SymbolKind.cls,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
                docstring=docstring,
            ))
            for child in node.children:
                walk(child, name)

        else:
            for child in node.children:
                walk(child, class_name)

    walk(root)
    return symbols


def _extract_python_docstring(node, text: str) -> str | None:
    """Return the first string literal in the function/class body."""
    body = node.child_by_field_name("body")
    if body is None:
        return None
    for child in body.children:
        if child.type == "expression_statement":
            for grandchild in child.children:
                if grandchild.type in ("string", "concatenated_string"):
                    raw = _src(grandchild, text)
                    return raw.strip("'\" \n")
    return None


# ── TypeScript / JavaScript ──────────────────────────────────────────────────

_TS_FUNC_TYPES = {
    "function_declaration",
    "function_expression",
    "arrow_function",
    "method_definition",
    "generator_function_declaration",
}

_TS_CLASS_TYPES = {
    "class_declaration",
    "class",
    "abstract_class_declaration",
    "interface_declaration",
}


def _extract_ts(root, text: str, file_path: str, lang: str) -> list[CodeSymbol]:
    symbols: list[CodeSymbol] = []

    def walk(node, class_name: str | None = None) -> None:
        if node.type in _TS_FUNC_TYPES:
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            qualified = f"{class_name}.{name}" if class_name else name
            kind = SymbolKind.method if class_name else SymbolKind.function
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=qualified,
                kind=kind,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
            ))

        elif node.type in _TS_CLASS_TYPES:
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            kind = SymbolKind.interface if "interface" in node.type else SymbolKind.cls
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=name,
                kind=kind,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
            ))
            for child in node.children:
                walk(child, name)
            return

        for child in node.children:
            walk(child, class_name)

    walk(root)
    return symbols


# ── Go ───────────────────────────────────────────────────────────────────────

def _extract_go(root, text: str, file_path: str, lang: str) -> list[CodeSymbol]:
    symbols: list[CodeSymbol] = []

    def walk(node) -> None:
        if node.type == "function_declaration":
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=name,
                kind=SymbolKind.function,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
                is_entry_point=name == "main",
            ))

        elif node.type == "method_declaration":
            name_node = node.child_by_field_name("name")
            recv = node.child_by_field_name("receiver")
            recv_text = _src(recv, text).strip("()*[] \t") if recv else ""
            name = _src(name_node, text) if name_node else "<anon>"
            qualified = f"{recv_text}.{name}" if recv_text else name
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=qualified,
                kind=SymbolKind.method,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
            ))

        elif node.type == "type_declaration":
            for child in node.children:
                if child.type == "type_spec":
                    name_node = child.child_by_field_name("name")
                    type_node = child.child_by_field_name("type")
                    name = _src(name_node, text) if name_node else "<anon>"
                    kind = SymbolKind.struct if (
                        type_node and type_node.type == "struct_type"
                    ) else SymbolKind.type_alias
                    source = _src(child, text)
                    start, end = _line(child)
                    symbols.append(CodeSymbol(
                        name=name,
                        qualified_name=name,
                        kind=kind,
                        language=lang,
                        file_path=file_path,
                        start_line=start,
                        end_line=end,
                        source=source,
                        signature=_first_line(source),
                    ))

        for child in node.children:
            walk(child)

    walk(root)
    return symbols


# ── Rust ─────────────────────────────────────────────────────────────────────

def _extract_rust(root, text: str, file_path: str, lang: str) -> list[CodeSymbol]:
    symbols: list[CodeSymbol] = []

    def walk(node, impl_name: str | None = None) -> None:
        if node.type == "function_item":
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            qualified = f"{impl_name}::{name}" if impl_name else name
            kind = SymbolKind.method if impl_name else SymbolKind.function
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=qualified,
                kind=kind,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
                is_entry_point=name == "main",
            ))

        elif node.type in ("struct_item", "enum_item", "trait_item"):
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            kind_map = {
                "struct_item": SymbolKind.struct,
                "enum_item": SymbolKind.type_alias,
                "trait_item": SymbolKind.interface,
            }
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=name,
                kind=kind_map[node.type],
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
            ))

        elif node.type == "impl_item":
            type_node = node.child_by_field_name("type")
            impl = _src(type_node, text) if type_node else None
            for child in node.children:
                walk(child, impl)
            return

        for child in node.children:
            walk(child, impl_name)

    walk(root)
    return symbols


# ── Generic fallback (Java, C, C++, C#, Ruby) ────────────────────────────────

_GENERIC_FUNC_TYPES = {
    "method_declaration", "function_definition", "constructor_declaration",
    "local_function_statement", "function_declaration",
}

_GENERIC_CLASS_TYPES = {
    "class_declaration", "interface_declaration", "struct_declaration",
    "record_declaration", "enum_declaration",
}


def _extract_generic(root, text: str, file_path: str, lang: str) -> list[CodeSymbol]:
    symbols: list[CodeSymbol] = []

    def walk(node, class_name: str | None = None) -> None:
        if node.type in _GENERIC_CLASS_TYPES:
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            kind = SymbolKind.interface if "interface" in node.type else SymbolKind.cls
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=name,
                kind=kind,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
            ))
            for child in node.children:
                walk(child, name)
            return

        if node.type in _GENERIC_FUNC_TYPES:
            name_node = node.child_by_field_name("name")
            name = _src(name_node, text) if name_node else "<anon>"
            qualified = f"{class_name}.{name}" if class_name else name
            kind = SymbolKind.method if class_name else SymbolKind.function
            source = _src(node, text)
            start, end = _line(node)
            symbols.append(CodeSymbol(
                name=name,
                qualified_name=qualified,
                kind=kind,
                language=lang,
                file_path=file_path,
                start_line=start,
                end_line=end,
                source=source,
                signature=_first_line(source),
            ))

        for child in node.children:
            walk(child, class_name)

    walk(root)
    return symbols


# ── Extractor registry ───────────────────────────────────────────────────────

_EXTRACTORS: dict[str, Callable] = {
    ".py":   _extract_python,
    ".ts":   _extract_ts,
    ".tsx":  _extract_ts,
    ".js":   _extract_ts,
    ".jsx":  _extract_ts,
    ".go":   _extract_go,
    ".rs":   _extract_rust,
}


def _get_extractor(ext: str) -> Callable:
    return _EXTRACTORS.get(ext, _extract_generic)
