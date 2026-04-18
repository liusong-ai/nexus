"""Abstract vector store interface and shared data types."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field


@dataclass
class TextNode:
    """Minimal document node stored in the vector index."""

    id: str
    text: str
    embedding: list[float] | None = None
    metadata: dict = field(default_factory=dict)


@dataclass
class NodeWithScore:
    node: TextNode
    score: float


class VectorStoreBase(ABC):
    @abstractmethod
    def add(self, nodes: list[TextNode]) -> None:
        """Persist *nodes* (with pre-computed embeddings) to the store."""
        ...

    @abstractmethod
    def query(self, embedding: list[float], top_k: int) -> list[NodeWithScore]:
        """Return up to *top_k* nearest nodes for *embedding*."""
        ...

    @abstractmethod
    def delete(self, node_ids: list[str]) -> None:
        """Remove nodes by ID."""
        ...

    @abstractmethod
    def count(self) -> int:
        """Return total number of stored nodes."""
        ...
