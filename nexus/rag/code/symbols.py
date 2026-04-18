"""CodeSymbol dataclass — the unit of code extracted by SymbolExtractor."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class SymbolKind(str, Enum):
    function = "function"
    method = "method"
    cls = "class"
    interface = "interface"
    struct = "struct"
    constant = "constant"
    type_alias = "type_alias"
    module = "module"


@dataclass
class CodeSymbol:
    name: str
    qualified_name: str       # e.g. "ClassName.method_name"
    kind: SymbolKind
    language: str
    file_path: str
    start_line: int
    end_line: int
    source: str               # full source text of the symbol
    signature: str            # first non-empty line (for summaries)
    docstring: str | None = None
    decorators: list[str] = field(default_factory=list)
    is_entry_point: bool = False

    @property
    def line_count(self) -> int:
        return self.end_line - self.start_line + 1
