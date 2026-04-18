"""Indexer — orchestrates the full index-build pipeline.

Steps:
  1. Discover files via configurable include/exclude rules
  2. Route each file: code parser (code files) or doc splitter
  3. Embed nodes in batches via the backend
  4. Write nodes to vector store and BM25 index
  5. Write file hash manifest for incremental tracking
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterator

from nexus.core.backends.base import BackendBase
from nexus.core.config import NexusConfig
from nexus.core.storage.base import TextNode, VectorStoreBase
from nexus.rag.code.nodes import build_nodes
from nexus.rag.code.parser import TreeSitterParser
from nexus.rag.bm25 import BM25Index

log = logging.getLogger(__name__)


@dataclass
class IndexStats:
    files_scanned: int = 0
    files_indexed: int = 0
    files_skipped: int = 0
    nodes_added: int = 0
    nodes_removed: int = 0
    errors: list[str] = field(default_factory=list)


class Indexer:
    def __init__(
        self,
        config: NexusConfig,
        backend: BackendBase,
        vector_store: VectorStoreBase,
        bm25_index: "BM25Index",
        project: str = "default",
    ) -> None:
        self._cfg = config
        self._backend = backend
        self._store = vector_store
        self._bm25 = bm25_index
        self._project = project
        self._parser = TreeSitterParser(
            min_lines=config.index.min_symbol_lines,
            max_tokens=config.index.max_symbol_tokens,
        )
        self._manifest_path = config.storage_path(project) / "manifest.json"
        self._manifest: dict[str, str] = self._load_manifest()

    # ── Public API ───────────────────────────────────────────────────────────

    async def build(self, root: Path, *, rebuild: bool = False) -> IndexStats:
        """Index an entire directory tree."""
        if rebuild:
            self._manifest.clear()
            log.info("Rebuild requested — clearing manifest")

        stats = IndexStats()
        files = list(self._discover(root))
        stats.files_scanned = len(files)
        log.info("Discovered %d files under %s", len(files), root)

        for file_path in files:
            await self._index_file(file_path, stats)

        self._save_manifest()
        log.info(
            "Index complete: %d indexed, %d skipped, %d nodes added",
            stats.files_indexed,
            stats.files_skipped,
            stats.nodes_added,
        )
        return stats

    async def update_file(self, file_path: Path) -> IndexStats:
        """Incrementally update a single changed file."""
        stats = IndexStats()
        stats.files_scanned = 1
        await self._index_file(file_path, stats)
        self._save_manifest()
        return stats

    async def remove_file(self, file_path: Path) -> IndexStats:
        """Remove all nodes belonging to a deleted file."""
        stats = IndexStats()
        path_str = str(file_path)
        node_ids = self._bm25.ids_for_file(path_str)
        if node_ids:
            self._store.delete(node_ids)
            self._bm25.delete(node_ids)
            stats.nodes_removed = len(node_ids)
        self._manifest.pop(path_str, None)
        self._save_manifest()
        return stats

    # ── Internal ─────────────────────────────────────────────────────────────

    def _discover(self, root: Path) -> Iterator[Path]:
        cfg = self._cfg.index
        skip_dirs = set(cfg.skip_dirs)
        skip_patterns = cfg.skip_patterns
        include_exts = set(cfg.include_extensions)

        for path in root.rglob("*"):
            if not path.is_file():
                continue
            # skip hidden / excluded directories
            if any(part.startswith(".") or part in skip_dirs for part in path.parts):
                continue
            # skip by pattern
            if any(path.match(pat) for pat in skip_patterns):
                continue
            if path.suffix.lower() in include_exts:
                yield path

    async def _index_file(self, file_path: Path, stats: IndexStats) -> None:
        path_str = str(file_path)
        file_hash = _file_hash(file_path)

        if self._manifest.get(path_str) == file_hash:
            stats.files_skipped += 1
            return

        # Remove stale nodes for this file before re-indexing
        old_ids = self._bm25.ids_for_file(path_str)
        if old_ids:
            self._store.delete(old_ids)
            self._bm25.delete(old_ids)
            stats.nodes_removed += len(old_ids)

        try:
            nodes = self._parse_file(file_path)
        except Exception as exc:
            stats.errors.append(f"{path_str}: {exc}")
            log.warning("Failed to parse %s: %s", path_str, exc)
            return

        if not nodes:
            stats.files_skipped += 1
            return

        # Embed in batches
        texts = [n.text for n in nodes]
        try:
            embeddings = await self._backend.embed_in_batches(texts)
        except Exception as exc:
            stats.errors.append(f"{path_str}: embed failed: {exc}")
            log.warning("Embed failed for %s: %s", path_str, exc)
            return

        for node, emb in zip(nodes, embeddings):
            node.embedding = emb

        self._store.add(nodes)
        self._bm25.add(nodes)
        self._manifest[path_str] = file_hash
        stats.files_indexed += 1
        stats.nodes_added += len(nodes)
        log.debug("Indexed %s → %d nodes", file_path.name, len(nodes))

    def _parse_file(self, file_path: Path) -> list[TextNode]:
        ext = file_path.suffix.lower()
        cfg = self._cfg.index

        if self._parser.can_parse(file_path):
            symbols = self._parser.parse(file_path)
            return build_nodes(
                symbols,
                str(file_path),
                include_file_summary=cfg.include_file_summary,
                max_tokens=cfg.max_symbol_tokens,
            )
        else:
            # Document files: simple sentence splitting
            return _split_doc(file_path, cfg.doc_chunk_size, cfg.doc_chunk_overlap)

    # ── Manifest ─────────────────────────────────────────────────────────────

    def _load_manifest(self) -> dict[str, str]:
        if self._manifest_path.exists():
            try:
                with open(self._manifest_path) as f:
                    return json.load(f)
            except (json.JSONDecodeError, OSError):
                return {}
        return {}

    def _save_manifest(self) -> None:
        self._manifest_path.parent.mkdir(parents=True, exist_ok=True)
        with open(self._manifest_path, "w") as f:
            json.dump(self._manifest, f, indent=2)


# ── Helpers ──────────────────────────────────────────────────────────────────

def _file_hash(path: Path) -> str:
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def _split_doc(file_path: Path, chunk_size: int, overlap: int) -> list[TextNode]:
    """Naive sentence-window chunker for non-code files."""
    try:
        text = file_path.read_text(errors="replace")
    except OSError:
        return []

    words = text.split()
    nodes = []
    step = max(1, chunk_size - overlap)
    for i in range(0, len(words), step):
        chunk = " ".join(words[i : i + chunk_size])
        if not chunk.strip():
            continue
        chunk_id = hashlib.sha1(
            f"{file_path}::{i}".encode()
        ).hexdigest()
        nodes.append(TextNode(
            id=chunk_id,
            text=chunk,
            metadata={
                "file_path": str(file_path),
                "kind": "doc_chunk",
                "chunk_index": i // step,
            },
        ))
    return nodes
