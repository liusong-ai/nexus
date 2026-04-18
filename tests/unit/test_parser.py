"""Unit tests for TreeSitterParser and NodeBuilder."""

from pathlib import Path
import pytest

FIXTURES = Path(__file__).parent / "code_fixtures"


def test_can_parse_python():
    from nexus.rag.code.parser import TreeSitterParser
    p = TreeSitterParser()
    assert p.can_parse(Path("foo.py"))
    assert not p.can_parse(Path("foo.md"))


def test_parse_python_symbols():
    from nexus.rag.code.parser import TreeSitterParser
    from nexus.rag.code.symbols import SymbolKind

    try:
        import tree_sitter_python  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python not installed")

    parser = TreeSitterParser(min_lines=2)
    symbols = parser.parse(FIXTURES / "sample.py")

    names = {s.name for s in symbols}
    kinds = {s.kind for s in symbols}

    assert "MyService" in names
    assert "greet" in names
    assert "standalone_function" in names
    assert "main" in names
    assert SymbolKind.cls in kinds
    assert SymbolKind.function in kinds
    assert SymbolKind.method in kinds


def test_parse_python_qualified_names():
    from nexus.rag.code.parser import TreeSitterParser

    try:
        import tree_sitter_python  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python not installed")

    parser = TreeSitterParser(min_lines=2)
    symbols = parser.parse(FIXTURES / "sample.py")
    qnames = {s.qualified_name for s in symbols}
    assert "MyService.greet" in qnames
    assert "MyService.fetch_data" in qnames


def test_parse_python_docstrings():
    from nexus.rag.code.parser import TreeSitterParser

    try:
        import tree_sitter_python  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python not installed")

    parser = TreeSitterParser(min_lines=1)
    symbols = parser.parse(FIXTURES / "sample.py")
    greet = next(s for s in symbols if s.name == "greet")
    assert greet.docstring is not None
    assert "greeting" in greet.docstring.lower()


def test_parse_python_entry_point():
    from nexus.rag.code.parser import TreeSitterParser

    try:
        import tree_sitter_python  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python not installed")

    parser = TreeSitterParser(min_lines=2)
    symbols = parser.parse(FIXTURES / "sample.py")
    main_sym = next((s for s in symbols if s.name == "main"), None)
    assert main_sym is not None
    assert main_sym.is_entry_point


def test_min_lines_filter():
    from nexus.rag.code.parser import TreeSitterParser

    try:
        import tree_sitter_python  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python not installed")

    # Very high min_lines should filter everything small
    parser = TreeSitterParser(min_lines=50)
    symbols = parser.parse(FIXTURES / "sample.py")
    assert all(s.line_count >= 50 for s in symbols)


def test_build_nodes():
    from nexus.rag.code.parser import TreeSitterParser
    from nexus.rag.code.nodes import build_nodes

    try:
        import tree_sitter_python  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python not installed")

    parser = TreeSitterParser(min_lines=2)
    symbols = parser.parse(FIXTURES / "sample.py")
    nodes = build_nodes(symbols, str(FIXTURES / "sample.py"), include_file_summary=True)

    assert len(nodes) > len(symbols)  # includes summary node
    # All nodes have IDs and text
    for node in nodes:
        assert node.id
        assert node.text
        assert node.metadata.get("file_path")
