"""NexusRuntime — singleton that owns all long-lived service objects.

Both the MCP server and the REST API import this module and call
``get_runtime()`` to obtain the shared instance.  All heavy objects
(backends, stores, indexes) are created lazily on first access so that
importing the module never triggers network calls.
"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import TYPE_CHECKING

from nexus.core.config import NexusConfig
from nexus.core.backends import create_backend
from nexus.core.backends.base import BackendBase
from nexus.core.storage.factory import create_store
from nexus.core.storage.base import VectorStoreBase
from nexus.rag.bm25 import BM25Index
from nexus.rag.indexer import Indexer
from nexus.rag.retriever import HybridRetriever
from nexus.rag.reranker import Reranker

log = logging.getLogger(__name__)

_runtime: "NexusRuntime | None" = None


def get_runtime(config: NexusConfig | None = None) -> "NexusRuntime":
    global _runtime
    if _runtime is None:
        cfg = config or NexusConfig.default()
        _runtime = NexusRuntime(cfg)
    return _runtime


def reset_runtime() -> None:
    """Used in tests to clear the singleton."""
    global _runtime
    _runtime = None


class NexusRuntime:
    def __init__(self, config: NexusConfig) -> None:
        self.config = config
        self._backend: BackendBase | None = None
        self._projects: dict[str, _ProjectContext] = {}

    # ── Backend ──────────────────────────────────────────────────────────────

    @property
    def backend(self) -> BackendBase:
        if self._backend is None:
            self._backend = create_backend(self.config)
            log.info("Backend initialised: %s", self.config.backend.type)
        return self._backend

    # ── Per-project context ──────────────────────────────────────────────────

    def project(self, name: str = "default") -> "_ProjectContext":
        if name not in self._projects:
            self._projects[name] = _ProjectContext(name, self.config, self.backend)
        return self._projects[name]

    async def prewarm(self, project: str = "default") -> None:
        ctx = self.project(project)
        await ctx.ensure_ready()


class _ProjectContext:
    """Holds the store, BM25, indexer, retriever for one project namespace."""

    def __init__(self, name: str, config: NexusConfig, backend: BackendBase) -> None:
        self.name = name
        self._config = config
        self._backend = backend
        self._ready = False

        store_path = config.storage_path(name)
        store_path.mkdir(parents=True, exist_ok=True)

        self.store: VectorStoreBase = create_store(config, name)
        self.bm25: BM25Index = BM25Index(store_path)
        self.indexer: Indexer = Indexer(config, backend, self.store, self.bm25, name)
        self.retriever: HybridRetriever = HybridRetriever(
            config, backend, self.store, self.bm25
        )
        self.reranker: Reranker = Reranker(config)

    async def ensure_ready(self) -> None:
        if not self._ready:
            ok = await self._backend.health_check()
            if not ok:
                log.warning("Backend health check failed for project %s", self.name)
            self._ready = True

    async def search(
        self, query: str, top_k: int | None = None
    ) -> list[dict]:
        result = await self.retriever.retrieve(query, top_k=top_k)
        nodes = result.nodes

        if self._config.query.use_reranker:
            nodes = await self.reranker.rerank(query, nodes, top_k=top_k)

        return [_node_to_dict(nws) for nws in nodes]


def _node_to_dict(nws) -> dict:
    n = nws.node
    return {
        "id": n.id,
        "score": round(nws.score, 6),
        "text": n.text,
        **n.metadata,
    }
