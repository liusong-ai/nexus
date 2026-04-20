"""Persistent memory manager backed by ChromaDB on disk.

Memories are embedded and stored in ~/.nexus/memory/ so they survive restarts.
Retrieval is semantic (vector similarity), not keyword matching.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from nexus.core.config import NexusConfig

MEMORY_TYPES = ("fact", "decision", "session", "code", "note")


@dataclass
class MemoryEntry:
    id: str
    content: str
    type: str
    project: str
    tags: list[str]
    created_at: str
    metadata: dict = field(default_factory=dict)


class MemoryManager:
    """Add, retrieve, and delete memories backed by ChromaDB."""

    COLLECTION = "nexus_memory"

    def __init__(self, config: "NexusConfig") -> None:
        self._config = config
        self._store_path = Path(config.storage.path).expanduser() / "memory"
        self._store_path.mkdir(parents=True, exist_ok=True)
        self._collection = None
        self._backend = None

    # ── Lazy init ─────────────────────────────────────────────────────────────

    def _get_collection(self):
        if self._collection is None:
            import chromadb
            client = chromadb.PersistentClient(path=str(self._store_path))
            self._collection = client.get_or_create_collection(
                self.COLLECTION,
                metadata={"hnsw:space": "cosine"},
            )
        return self._collection

    def _get_backend(self):
        if self._backend is None:
            from nexus.runtime import get_runtime
            self._backend = get_runtime(self._config).backend
        return self._backend

    # ── Public API ────────────────────────────────────────────────────────────

    async def add(
        self,
        content: str,
        type: str = "fact",
        project: str = "",
        tags: list[str] | None = None,
    ) -> MemoryEntry:
        entry = MemoryEntry(
            id=str(uuid.uuid4()),
            content=content,
            type=type if type in MEMORY_TYPES else "fact",
            project=project,
            tags=tags or [],
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        embeddings = await self._get_backend().embed([content])
        col = self._get_collection()
        col.add(
            ids=[entry.id],
            embeddings=embeddings,
            documents=[content],
            metadatas=[{
                "type": entry.type,
                "project": entry.project,
                "tags": ",".join(entry.tags),
                "created_at": entry.created_at,
            }],
        )
        return entry

    async def recall(
        self,
        query: str,
        project: str = "",
        type: str = "",
        limit: int = 5,
    ) -> list[MemoryEntry]:
        col = self._get_collection()
        if col.count() == 0:
            return []

        embeddings = await self._get_backend().embed([query])
        where: dict = {}
        if project:
            where["project"] = project
        if type:
            where["type"] = type

        kwargs: dict = dict(
            query_embeddings=embeddings,
            n_results=min(limit, col.count()),
            include=["documents", "metadatas", "distances"],
        )
        if where:
            kwargs["where"] = where

        results = col.query(**kwargs)
        entries = []
        for i, doc_id in enumerate(results["ids"][0]):
            meta = results["metadatas"][0][i]
            entries.append(MemoryEntry(
                id=doc_id,
                content=results["documents"][0][i],
                type=meta.get("type", "fact"),
                project=meta.get("project", ""),
                tags=[t for t in meta.get("tags", "").split(",") if t],
                created_at=meta.get("created_at", ""),
            ))
        return entries

    def list(
        self,
        project: str = "",
        type: str = "",
        limit: int = 100,
    ) -> list[MemoryEntry]:
        col = self._get_collection()
        if col.count() == 0:
            return []

        where: dict = {}
        if project:
            where["project"] = project
        if type:
            where["type"] = type

        kwargs: dict = dict(
            limit=min(limit, col.count()),
            include=["documents", "metadatas"],
        )
        if where:
            kwargs["where"] = where

        results = col.get(**kwargs)
        entries = []
        for i, doc_id in enumerate(results["ids"]):
            meta = results["metadatas"][i]
            entries.append(MemoryEntry(
                id=doc_id,
                content=results["documents"][i],
                type=meta.get("type", "fact"),
                project=meta.get("project", ""),
                tags=[t for t in meta.get("tags", "").split(",") if t],
                created_at=meta.get("created_at", ""),
            ))
        # sort newest first
        entries.sort(key=lambda e: e.created_at, reverse=True)
        return entries

    def delete(self, memory_id: str) -> bool:
        col = self._get_collection()
        try:
            col.delete(ids=[memory_id])
            return True
        except Exception:
            return False

    def count(self) -> int:
        return self._get_collection().count()


# ── Singleton ─────────────────────────────────────────────────────────────────

_manager: MemoryManager | None = None


def get_memory_manager(config: "NexusConfig | None" = None) -> MemoryManager:
    global _manager
    if _manager is None:
        if config is None:
            from nexus.core.config import NexusConfig
            config = NexusConfig.default()
        _manager = MemoryManager(config)
    return _manager
