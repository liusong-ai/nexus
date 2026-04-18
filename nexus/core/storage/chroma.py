"""ChromaStore — persistent ChromaDB-backed vector store.

Recommended for projects with more than ~1 000 nodes.
Requires: pip install 'nexus-ai[chroma]'
"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

from nexus.core.storage.base import NodeWithScore, TextNode, VectorStoreBase

if TYPE_CHECKING:
    import chromadb  # type: ignore[import-untyped]


class ChromaStore(VectorStoreBase):
    def __init__(self, path: Path, collection: str = "nexus") -> None:
        try:
            import chromadb as _chromadb  # type: ignore[import-untyped]
        except ImportError as exc:
            raise ImportError(
                "Install ChromaDB: pip install 'nexus-ai[chroma]'"
            ) from exc

        self._client: chromadb.PersistentClient = _chromadb.PersistentClient(
            path=str(Path(path) / "chroma")
        )
        self._col = self._client.get_or_create_collection(
            name=collection,
            metadata={"hnsw:space": "cosine"},
        )

    def add(self, nodes: list[TextNode]) -> None:
        if not nodes:
            return
        ids = [n.id for n in nodes]
        embeddings = [n.embedding for n in nodes if n.embedding is not None]
        documents = [n.text for n in nodes]
        metadatas = [n.metadata for n in nodes]

        if len(embeddings) != len(nodes):
            raise ValueError("All nodes must have embeddings before adding to ChromaStore.")

        self._col.upsert(
            ids=ids,
            embeddings=embeddings,
            documents=documents,
            metadatas=metadatas,
        )

    def query(self, embedding: list[float], top_k: int) -> list[NodeWithScore]:
        results = self._col.query(
            query_embeddings=[embedding],
            n_results=min(top_k, self._col.count()),
            include=["documents", "metadatas", "distances"],
        )
        nodes_with_scores = []
        for idx, doc_id in enumerate(results["ids"][0]):
            score = 1.0 - results["distances"][0][idx]  # cosine distance → similarity
            node = TextNode(
                id=doc_id,
                text=results["documents"][0][idx],
                metadata=results["metadatas"][0][idx] or {},
            )
            nodes_with_scores.append(NodeWithScore(node=node, score=score))
        return nodes_with_scores

    def delete(self, node_ids: list[str]) -> None:
        if node_ids:
            self._col.delete(ids=node_ids)

    def count(self) -> int:
        return self._col.count()
