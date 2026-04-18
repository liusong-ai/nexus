"""Ollama backend — native Ollama API at http://localhost:11434.

Ollama's embedding endpoint is single-item only, so embed_batch_size is
effectively always 1. We call the /v1/embeddings OpenAI-compat route when
available, falling back to /api/embeddings for older versions.
"""

from __future__ import annotations

import asyncio
import json
from typing import TYPE_CHECKING, AsyncIterator

import httpx

from nexus.core.backends.base import BackendBase

if TYPE_CHECKING:
    from nexus.core.config import BackendConfig


class OllamaBackend(BackendBase):
    def __init__(self, config: "BackendConfig") -> None:
        super().__init__(config)
        self._base_url = config.base_url.rstrip("/")
        self._llm_model = config.llm_model
        self._embed_model = config.embed_model
        self._timeout = config.request_timeout
        self._max_retries = config.max_retries

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(base_url=self._base_url, timeout=self._timeout)

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """Embed texts one at a time (Ollama limitation)."""
        results = []
        for text in texts:
            vec = await self._embed_one(text)
            results.append(vec)
        return results

    async def _embed_one(self, text: str) -> list[float]:
        payload = {"model": self._embed_model, "prompt": text}
        for attempt in range(self._max_retries):
            try:
                async with self._client() as client:
                    resp = await client.post("/api/embeddings", json=payload)
                    resp.raise_for_status()
                    return resp.json()["embedding"]
            except httpx.HTTPError:
                if attempt == self._max_retries - 1:
                    raise
                await asyncio.sleep(2 ** attempt)
        raise RuntimeError("unreachable")

    async def complete(self, prompt: str, **kwargs) -> str:
        payload = {
            "model": self._llm_model,
            "prompt": prompt,
            "stream": False,
            **{k: v for k, v in kwargs.items() if k not in ("stream",)},
        }
        for attempt in range(self._max_retries):
            try:
                async with self._client() as client:
                    resp = await client.post("/api/generate", json=payload)
                    resp.raise_for_status()
                    return resp.json()["response"]
            except httpx.HTTPError:
                if attempt == self._max_retries - 1:
                    raise
                await asyncio.sleep(2 ** attempt)
        raise RuntimeError("unreachable")

    async def stream_complete(self, prompt: str, **kwargs) -> AsyncIterator[str]:
        payload = {
            "model": self._llm_model,
            "prompt": prompt,
            "stream": True,
            **{k: v for k, v in kwargs.items() if k not in ("stream",)},
        }
        async with self._client() as client:
            async with client.stream("POST", "/api/generate", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                        if token := chunk.get("response"):
                            yield token
                        if chunk.get("done"):
                            return
                    except json.JSONDecodeError:
                        continue

    async def health_check(self) -> bool:
        try:
            async with httpx.AsyncClient(
                base_url=self._base_url, timeout=5
            ) as client:
                resp = await client.get("/api/tags")
                return resp.status_code == 200
        except Exception:
            return False
