"""Unit tests for backend classes — mock HTTP, no real server needed."""

from __future__ import annotations

import json
import pytest
import httpx
from unittest.mock import AsyncMock, MagicMock, patch

from nexus.core.config import BackendConfig
from nexus.core.backends.lmstudio import LMStudioBackend
from nexus.core.backends.ollama import OllamaBackend
from nexus.core.backends.openai_compat import OpenAICompatBackend
from nexus.core.backends import create_backend
from nexus.core.config import NexusConfig


def _lmstudio_config() -> BackendConfig:
    cfg = BackendConfig()
    cfg.type = "lmstudio"
    cfg.base_url = "http://localhost:1234/v1"
    cfg.api_key = "lm-studio"
    cfg.llm_model = "test-llm"
    cfg.embed_model = "test-embed"
    cfg.embed_dim = 4
    cfg.embed_batch_size = 2
    cfg.max_retries = 1
    cfg.request_timeout = 10
    return cfg


@pytest.mark.asyncio
async def test_lmstudio_embed():
    backend = LMStudioBackend(_lmstudio_config())
    fake_response = {
        "data": [
            {"index": 0, "embedding": [0.1, 0.2, 0.3, 0.4]},
            {"index": 1, "embedding": [0.5, 0.6, 0.7, 0.8]},
        ]
    }
    mock_resp = MagicMock()
    mock_resp.raise_for_status = MagicMock()
    mock_resp.json = MagicMock(return_value=fake_response)

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp):
        results = await backend.embed(["hello", "world"])

    assert len(results) == 2
    assert results[0] == [0.1, 0.2, 0.3, 0.4]


@pytest.mark.asyncio
async def test_lmstudio_complete():
    backend = LMStudioBackend(_lmstudio_config())
    fake_response = {
        "choices": [{"message": {"content": "Hello!"}}]
    }
    mock_resp = MagicMock()
    mock_resp.raise_for_status = MagicMock()
    mock_resp.json = MagicMock(return_value=fake_response)

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp):
        result = await backend.complete("Say hello")

    assert result == "Hello!"


@pytest.mark.asyncio
async def test_embed_in_batches():
    backend = LMStudioBackend(_lmstudio_config())

    call_count = 0

    async def fake_embed(texts):
        nonlocal call_count
        call_count += 1
        return [[float(i)] * 4 for i in range(len(texts))]

    backend.embed = fake_embed  # type: ignore[method-assign]
    results = await backend.embed_in_batches(["a", "b", "c", "d", "e"])
    assert len(results) == 5
    assert call_count == 3  # batch_size=2 → 3 calls for 5 items


def test_create_backend_lmstudio():
    cfg = NexusConfig()
    cfg.backend.type = "lmstudio"
    backend = create_backend(cfg)
    assert isinstance(backend, LMStudioBackend)


def test_create_backend_unknown():
    cfg = NexusConfig()
    cfg.backend.type = "unknown"  # type: ignore[assignment]
    with pytest.raises(ValueError, match="Unknown backend"):
        create_backend(cfg)
