"""Create the configured vector store instance."""

from __future__ import annotations

from pathlib import Path

from nexus.core.config import NexusConfig
from nexus.core.storage.base import VectorStoreBase


def create_store(config: NexusConfig, project: str = "default") -> VectorStoreBase:
    path = config.storage_path(project)
    path.mkdir(parents=True, exist_ok=True)

    if config.storage.type == "chroma":
        from nexus.core.storage.chroma import ChromaStore
        return ChromaStore(path)
    elif config.storage.type == "simple":
        from nexus.core.storage.simple import SimpleStore
        return SimpleStore(path)
    else:
        raise ValueError(
            f"Unknown storage type: {config.storage.type!r}. Valid: chroma | simple"
        )
