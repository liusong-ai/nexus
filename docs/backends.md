# Backend Configuration

Nexus supports any LLM backend that exposes an OpenAI-compatible API. Switching backends is a one-line change in `config/nexus.yaml`.

---

## Configuration Schema

```yaml
backend:
  type: lmstudio              # lmstudio | mlx | ollama | openai_compat
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"       # required by some backends, any string for local
  llm_model: "model-name"    # model identifier as the backend knows it
  embed_model: "embed-model" # embedding model identifier
  embed_dim: 768             # embedding vector dimension (must match model)
  request_timeout: 120       # seconds, for large documents
  embed_batch_size: 32       # how many texts to embed per API call
  max_retries: 3             # retry failed API calls
```

---

## LM Studio

**Best for**: General use, GUI model management, Windows/Mac/Linux.

### Setup

1. Open LM Studio → Local Server tab
2. Load your LLM and embedding models
3. Start server (default port 1234)

### Configuration

```yaml
backend:
  type: lmstudio
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"
  llm_model: "qwen2.5-coder-7b-instruct"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 32
```

### Recommended Models

| Purpose | Model | Size | Notes |
|---------|-------|------|-------|
| Embedding | `nomic-embed-text-v1.5` | 274MB | Best accuracy/size ratio |
| Embedding | `bge-m3` | 1.2GB | Multilingual, higher accuracy |
| Code LLM | `qwen2.5-coder-7b-instruct` | 4.7GB | Best code model at 7B |
| Code LLM | `qwen2.5-coder-14b-instruct` | 9.3GB | Better, needs 16GB RAM |
| General LLM | `mistral-nemo-instruct-2407` | 7.7GB | Good general reasoning |

### Notes

- LM Studio can only load one model at a time in the free version; use separate ports for LLM and embedding or use the same model for both tasks
- LM Studio exposes the loaded model's name as-is — check the model identifier in the server logs

---

## oMLX / mlx-lm

**Best for**: Apple Silicon Macs (M1/M2/M3/M4). Fastest local inference available on Mac.

### Setup

```bash
pip install mlx-lm
```

Start the LLM server:
```bash
mlx_lm.server \
  --model mlx-community/Qwen2.5-Coder-7B-Instruct-4bit \
  --port 8080
```

For embeddings, mlx-lm does not yet support embedding models natively. Options:
1. Use LM Studio on port 1234 for embeddings only (set `embed_base_url` separately)
2. Use a local `sentence-transformers` model directly (no server needed)

### Configuration (mlx-lm LLM + LM Studio embedding)

```yaml
backend:
  type: mlx
  base_url: "http://localhost:8080/v1"   # mlx-lm server
  api_key: "mlx"
  llm_model: "mlx-community/Qwen2.5-Coder-7B-Instruct-4bit"
  embed_base_url: "http://localhost:1234/v1"  # LM Studio for embeddings
  embed_api_key: "lm-studio"
  embed_model: "nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 32
```

### Configuration (mlx-lm LLM + local sentence-transformers)

```yaml
backend:
  type: mlx
  base_url: "http://localhost:8080/v1"
  api_key: "mlx"
  llm_model: "mlx-community/Qwen2.5-Coder-7B-Instruct-4bit"
  embed_provider: local                     # uses sentence-transformers directly
  embed_model: "nomic-ai/nomic-embed-text-v1.5"
  embed_dim: 768
  embed_batch_size: 64                      # local models support larger batches
```

### Recommended Models

| Purpose | Model | Notes |
|---------|-------|-------|
| Code LLM | `mlx-community/Qwen2.5-Coder-7B-Instruct-4bit` | 4-bit, ~4GB |
| Code LLM | `mlx-community/Qwen2.5-Coder-14B-Instruct-4bit` | ~8GB, better |
| General | `mlx-community/Mistral-Nemo-Instruct-2407-4bit` | ~4GB |

### Notes

- mlx-lm models are Apple Silicon only (no CUDA support)
- 4-bit quantized models are the default; they run faster and use less memory with minimal quality loss
- mlx-lm server supports streaming natively

---

## Ollama

**Best for**: Simple setup, cross-platform, good model library.

### Setup

```bash
# Install Ollama from https://ollama.com
ollama pull nomic-embed-text
ollama pull qwen2.5-coder:7b
# Ollama auto-starts at http://localhost:11434
```

### Configuration

```yaml
backend:
  type: ollama
  base_url: "http://localhost:11434"
  api_key: ""                            # Ollama doesn't require a key
  llm_model: "qwen2.5-coder:7b"
  embed_model: "nomic-embed-text"
  embed_dim: 768
  embed_batch_size: 1                    # Ollama embedding API is single-item
```

### Notes

- Ollama's embedding endpoint does not support batching; `embed_batch_size` is always 1
- This makes Ollama significantly slower for large index builds compared to LM Studio
- For large projects, prefer LM Studio or mlx-lm which support batch sizes of 32+
- Ollama's OpenAI-compatible endpoint is at `/v1` (e.g., `http://localhost:11434/v1`)

---

## Generic OpenAI-Compatible

For any other backend that speaks the OpenAI API format:

```yaml
backend:
  type: openai_compat
  base_url: "http://localhost:XXXX/v1"
  api_key: "your-key-or-any-string"
  llm_model: "your-model-id"
  embed_model: "your-embed-model-id"
  embed_dim: 1536                        # adjust to match your model
  embed_batch_size: 16
```

---

## Embedding Model Reference

| Model | Dim | Context | Size | Notes |
|-------|-----|---------|------|-------|
| `nomic-embed-text-v1.5` | 768 | 8192 | 274MB | Default recommendation |
| `bge-m3` | 1024 | 8192 | 1.2GB | Multilingual, higher accuracy |
| `bge-large-en-v1.5` | 1024 | 512 | 1.3GB | English-only, high accuracy |
| `mxbai-embed-large-v1` | 1024 | 512 | 670MB | Strong general purpose |
| `text-embedding-3-small` | 1536 | 8192 | cloud | OpenAI (if using cloud fallback) |

**Important**: `embed_dim` in config must exactly match the model's output dimension. Mismatches cause silent errors.

---

## Switching Backends

To switch from Ollama to LM Studio:

```yaml
# Before
backend:
  type: ollama
  base_url: "http://localhost:11434"
  ...

# After
backend:
  type: lmstudio
  base_url: "http://localhost:1234/v1"
  api_key: "lm-studio"
  ...
```

Then rebuild the index (required when changing embedding models):
```bash
nexus index --root /path/to/project --rebuild
```

> **Note**: If you change embedding models, you must rebuild because vector dimensions may differ. Nexus will warn you if the stored index dimension doesn't match the configured model.
