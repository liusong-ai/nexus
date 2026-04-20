"""Shared implementation for OpenAI-compatible backends (LM Studio / mlx-lm / generic)."""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, AsyncIterator

import httpx

if TYPE_CHECKING:
    from nexus.core.config import BackendConfig


class OpenAIMixin:
    """Reusable async OpenAI-API client logic.

    Subclasses must call ``_init_clients(config)`` in their ``__init__``.
    """

    _llm_base_url: str
    _llm_api_key: str
    _embed_base_url: str
    _embed_api_key: str
    _llm_model: str
    _embed_model: str
    _timeout: int
    _max_retries: int

    def _init_clients(self, config: "BackendConfig") -> None:
        self._llm_base_url = config.base_url.rstrip("/")
        self._llm_api_key = config.api_key
        self._embed_base_url = (config.embed_base_url or config.base_url).rstrip("/")
        self._embed_api_key = config.embed_api_key or config.api_key
        self._llm_model = config.llm_model
        self._embed_model = config.embed_model
        self._timeout = config.request_timeout
        self._max_retries = config.max_retries

    def _llm_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._llm_base_url,
            headers={"Authorization": f"Bearer {self._llm_api_key}"},
            timeout=self._timeout,
        )

    def _embed_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._embed_base_url,
            headers={"Authorization": f"Bearer {self._embed_api_key}"},
            timeout=self._timeout,
        )

    async def _embed_batch(self, texts: list[str]) -> list[list[float]]:
        payload = {"model": self._embed_model, "input": texts}
        for attempt in range(self._max_retries):
            try:
                async with self._embed_client() as client:
                    resp = await client.post("/embeddings", json=payload)
                    resp.raise_for_status()
                    data = resp.json()
                    items = sorted(data["data"], key=lambda x: x["index"])
                    return [item["embedding"] for item in items]
            except httpx.HTTPError as exc:
                if attempt == self._max_retries - 1:
                    raise
                await asyncio.sleep(2 ** attempt)
                _ = exc
        raise RuntimeError("unreachable")

    async def _complete(self, prompt: str, **kwargs) -> str:
        payload = {
            "messages": [{"role": "user", "content": prompt}],
            "stream": False,
            "model": kwargs.pop("model", self._llm_model),
            **kwargs,
        }
        for attempt in range(self._max_retries):
            try:
                async with self._llm_client() as client:
                    resp = await client.post("/chat/completions", json=payload)
                    resp.raise_for_status()
                    return resp.json()["choices"][0]["message"]["content"]
            except httpx.HTTPError as exc:
                if attempt == self._max_retries - 1:
                    raise
                await asyncio.sleep(2 ** attempt)
                _ = exc
        raise RuntimeError("unreachable")

    async def _stream_complete(self, prompt: str, **kwargs) -> AsyncIterator[str]:
        payload = {
            "messages": [{"role": "user", "content": prompt}],
            "stream": True,
            "model": kwargs.pop("model", self._llm_model),
            **kwargs,
        }
        async with self._llm_client() as client:
            async with client.stream("POST", "/chat/completions", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    chunk = line[6:]
                    if chunk.strip() == "[DONE]":
                        return
                    import json
                    try:
                        delta = json.loads(chunk)["choices"][0]["delta"]
                        if content := delta.get("content"):
                            yield content
                    except (KeyError, json.JSONDecodeError):
                        continue

    async def _health_check(self, base_url: str, api_key: str) -> bool:
        try:
            async with httpx.AsyncClient(
                base_url=base_url,
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=5,
            ) as client:
                resp = await client.get("/models")
                return resp.status_code == 200
        except Exception:
            return False
