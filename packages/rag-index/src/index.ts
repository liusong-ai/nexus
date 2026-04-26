import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";

// ── Types ────────────────────────────────────────────────────────────────────

export type RagChunk = {
  id: number;
  file: string;   // relative path from workspace root
  startLine: number;
  endLine: number;
  text: string;
};

export type RagIndex = {
  root: string;
  builtAt: number;
  chunks: RagChunk[];
  /** Parallel array to chunks — undefined until embeddings are built. */
  vectors?: Float32Array[];
  /** BM25 inverted index: term → Map<chunkId, tf> */
  bm25: Map<string, Map<number, number>>;
  avgTermCount: number;
  embeddingModel?: string;
  embeddingDims?: number;
};

export type EmbedFn = (texts: string[]) => Promise<Float32Array[]>;

export type RagConfig = {
  /** LM Studio / OpenAI-compatible base URL, e.g. http://localhost:1234/v1 */
  baseUrl: string;
  /** Embedding model ID loaded in LM Studio */
  modelId: string;
  /** Optional api key (LM Studio typically accepts any value) */
  apiKey?: string | undefined;
};

// ── Constants ─────────────────────────────────────────────────────────────────

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", ".next", "build", ".turbo",
  "__pycache__", ".cache", ".nyc_output", "coverage", ".venv",
  "venv", ".tox", "target", ".gradle", "vendor", ".yarn",
]);

// Unix/macOS top-level system directories that must never be indexed
const UNIX_SYSTEM_ROOTS = new Set([
  "/", "/System", "/Library", "/usr", "/bin", "/sbin", "/lib", "/lib64",
  "/etc", "/private", "/var", "/tmp", "/dev", "/proc", "/sys", "/run",
  "/Applications", "/Volumes", "/opt", "/srv", "/media", "/mnt",
  "/boot", "/snap", "/home", "/root",
]);

// Windows: regex matching drive roots (C:\) and system directories
const WIN_SYSTEM_RE = /^[A-Za-z]:[/\\]?(Windows|Program Files|Program Files \(x86\)|ProgramData|Users[/\\]Public|System Volume Information|Recovery|PerfLogs)($|[/\\])/i;

function isSystemRoot(resolved: string): boolean {
  if (process.platform === "win32") {
    // Block bare drive roots: "C:", "C:\", "C:/"
    if (/^[A-Za-z]:[/\\]?$/.test(resolved)) return true;
    if (WIN_SYSTEM_RE.test(resolved)) return true;
  } else {
    if (UNIX_SYSTEM_ROOTS.has(resolved)) return true;
  }
  return false;
}

// A directory must contain at least one of these to be considered a project
const PROJECT_MARKERS = [
  ".git", "package.json", "pyproject.toml", "Cargo.toml",
  "go.mod", "pom.xml", "build.gradle", "CMakeLists.txt",
  "Makefile", "composer.json", ".nexus.json", "nexus.md",
];

const MAX_DEPTH = 8;

const CODE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rs", ".go", ".java", ".kt", ".swift",
  ".c", ".cpp", ".h", ".hpp", ".cs", ".rb", ".php",
  ".vue", ".svelte", ".astro",
  ".json", ".yaml", ".yml", ".toml",
  ".md", ".mdx",
  ".html", ".css", ".scss", ".less",
  ".sh", ".zsh", ".bash", ".fish",
  ".sql", ".graphql", ".proto",
]);

const MAX_FILE_BYTES = 150_000;
const MAX_FILES      = 3_000;
const CHUNK_LINES    = 60;
const CHUNK_OVERLAP  = 10;
const BM25_K1        = 1.5;
const BM25_B         = 0.75;
const CACHE_VERSION  = 3;

// ── Tokenizer ────────────────────────────────────────────────────────────────

function tokenize(text: string): string[] {
  const result = new Set<string>();
  // Split on whitespace + common punctuation
  const raw = text.split(/[\s\W]+/).filter((w) => w.length >= 2 && w.length <= 50);
  for (const word of raw) {
    const lower = word.toLowerCase();
    result.add(lower);
    // camelCase split: HTTPSRequest → https, request
    const camel = lower.replace(/([a-z])([A-Z])/g, "$1 $2").split(" ");
    if (camel.length > 1) camel.filter((p) => p.length >= 2).forEach((p) => result.add(p));
    // snake_case split
    const snake = lower.split("_");
    if (snake.length > 1) snake.filter((p) => p.length >= 2).forEach((p) => result.add(p));
  }
  return [...result];
}

// ── File Collection ───────────────────────────────────────────────────────────

async function isProjectDir(dir: string): Promise<boolean> {
  for (const marker of PROJECT_MARKERS) {
    try {
      await fs.access(path.join(dir, marker));
      return true;
    } catch { /* not found */ }
  }
  return false;
}

async function collectFiles(root: string): Promise<string[]> {
  const resolved = path.resolve(root);

  // Block system-level roots
  if (isSystemRoot(resolved)) return [];

  // Block home directory itself
  const home = process.env["HOME"] ?? process.env["USERPROFILE"];
  if (home && resolved === path.resolve(home)) return [];

  // Require at least one project marker in the root
  if (!(await isProjectDir(resolved))) return [];

  const files: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (files.length >= MAX_FILES || depth > MAX_DEPTH) return;
    let entries: import("node:fs").Dirent[];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); }
    catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(abs, depth + 1);
      } else if (e.isFile() && CODE_EXTENSIONS.has(path.extname(e.name))) {
        files.push(abs);
      }
    }
  }
  await walk(resolved, 0);
  return files;
}

// ── Chunker ───────────────────────────────────────────────────────────────────

function chunkFile(rel: string, content: string, startId: number): RagChunk[] {
  const lines = content.split("\n");
  const chunks: RagChunk[] = [];
  let id = startId;
  let i = 0;
  while (i < lines.length) {
    const end = Math.min(i + CHUNK_LINES, lines.length);
    const text = lines.slice(i, end).join("\n").trim();
    if (text.length >= 20) {
      chunks.push({ id: id++, file: rel, startLine: i + 1, endLine: end, text });
    }
    i += CHUNK_LINES - CHUNK_OVERLAP;
  }
  return chunks;
}

// ── BM25 Index ────────────────────────────────────────────────────────────────

function buildBm25(chunks: RagChunk[]): { bm25: Map<string, Map<number, number>>; avgTermCount: number } {
  const bm25 = new Map<string, Map<number, number>>();
  let totalTerms = 0;
  for (const chunk of chunks) {
    const tokens = tokenize(chunk.text);
    totalTerms += tokens.length;
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const [term, count] of tf) {
      let postings = bm25.get(term);
      if (!postings) { postings = new Map(); bm25.set(term, postings); }
      postings.set(chunk.id, count);
    }
  }
  return { bm25, avgTermCount: chunks.length > 0 ? totalTerms / chunks.length : 1 };
}

// ── Index Builder ─────────────────────────────────────────────────────────────

export async function buildRagIndex(root: string): Promise<RagIndex> {
  const files = await collectFiles(root);
  const chunks: RagChunk[] = [];

  for (const absPath of files) {
    const rel = path.relative(root, absPath);
    try {
      const stat = await fs.stat(absPath);
      if (stat.size > MAX_FILE_BYTES) continue;
      const content = await fs.readFile(absPath, "utf8");
      chunks.push(...chunkFile(rel, content, chunks.length));
    } catch { /* skip unreadable files */ }
  }

  const { bm25, avgTermCount } = buildBm25(chunks);
  return { root, builtAt: Date.now(), chunks, bm25, avgTermCount };
}

// ── Disk Cache ────────────────────────────────────────────────────────────────

type CacheMeta = {
  version: number;
  builtAt: number;
  chunkCount: number;
  /** rel-path → mtime ms; enables incremental cache invalidation */
  fileMtimes: Record<string, number>;
  embeddingModel?: string | undefined;
  embeddingDims?: number | undefined;
};

function cacheDir(root: string): string {
  // Simple hash: sum of char codes of root path
  let h = 0;
  for (let i = 0; i < root.length; i++) h = (h * 31 + root.charCodeAt(i)) >>> 0;
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "/tmp";
  return path.join(home, ".local", "share", "nexus-v1", "index", h.toString(16));
}

export async function saveIndexCache(index: RagIndex): Promise<void> {
  if (!index.vectors || index.vectors.length === 0) return;
  const dir = cacheDir(index.root);
  await fs.mkdir(dir, { recursive: true });

  // Snapshot mtime for every file referenced by a chunk
  const uniqueFiles = [...new Set(index.chunks.map((c) => c.file))];
  const fileMtimes: Record<string, number> = {};
  await Promise.all(uniqueFiles.map(async (rel) => {
    try {
      const st = await fs.stat(path.join(index.root, rel));
      fileMtimes[rel] = st.mtimeMs;
    } catch { /* file deleted since indexing — skip */ }
  }));

  const meta: CacheMeta = {
    version: CACHE_VERSION,
    builtAt: index.builtAt,
    chunkCount: index.chunks.length,
    fileMtimes,
    ...(index.embeddingModel !== undefined ? { embeddingModel: index.embeddingModel } : {}),
    ...(index.embeddingDims !== undefined ? { embeddingDims: index.embeddingDims } : {}),
  };

  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta), "utf8");
  await fs.writeFile(
    path.join(dir, "chunks.json"),
    JSON.stringify(index.chunks.map(({ id, file, startLine, endLine, text }) => ({ id, file, startLine, endLine, text }))),
    "utf8",
  );

  // Pack all vectors into one binary buffer
  const firstVec = index.vectors[0];
  const dims = index.embeddingDims ?? firstVec?.length ?? 0;
  const buf = Buffer.alloc(index.vectors.length * dims * 4);
  index.vectors.forEach((v, i) => {
    for (let d = 0; d < dims; d++) {
      buf.writeFloatLE(v[d] ?? 0, (i * dims + d) * 4);
    }
  });
  await fs.writeFile(path.join(dir, "vectors.bin"), buf);
}

function loadVectorsFromBuf(
  buf: Buffer,
  chunkOrigIds: number[],
  dims: number,
): Float32Array[] {
  return chunkOrigIds.map((origIdx) => {
    const v = new Float32Array(dims);
    for (let d = 0; d < dims; d++) v[d] = buf.readFloatLE((origIdx * dims + d) * 4);
    return v;
  });
}

export async function loadIndexCache(root: string): Promise<RagIndex | null> {
  const dir = cacheDir(root);
  try {
    const meta: CacheMeta = JSON.parse(await fs.readFile(path.join(dir, "meta.json"), "utf8"));
    if (meta.version !== CACHE_VERSION) return null;
    if (!meta.fileMtimes) return null;

    const currentFiles = await collectFiles(root);
    const currentRelSet = new Set(currentFiles.map((f) => path.relative(root, f)));

    // Determine which files have changed, been added, or deleted
    const affectedFiles = new Set<string>();
    for (const f of currentFiles) {
      const rel = path.relative(root, f);
      try {
        const st = await fs.stat(f);
        if (!(rel in meta.fileMtimes) || st.mtimeMs > (meta.fileMtimes[rel] ?? 0)) {
          affectedFiles.add(rel);
        }
      } catch { affectedFiles.add(rel); }
    }
    for (const rel of Object.keys(meta.fileMtimes)) {
      if (!currentRelSet.has(rel)) affectedFiles.add(rel);
    }

    const allChunks: RagChunk[] = JSON.parse(await fs.readFile(path.join(dir, "chunks.json"), "utf8"));
    const dims = meta.embeddingDims ?? 0;

    // ── Full cache hit ────────────────────────────────────────────────────────
    if (affectedFiles.size === 0) {
      const { bm25, avgTermCount } = buildBm25(allChunks);
      let vectors: Float32Array[] | undefined;
      if (dims > 0 && meta.chunkCount > 0) {
        const buf = await fs.readFile(path.join(dir, "vectors.bin"));
        vectors = loadVectorsFromBuf(buf, allChunks.map((_, i) => i), dims);
      }
      return {
        root, builtAt: meta.builtAt, chunks: allChunks, bm25, avgTermCount,
        ...(vectors !== undefined ? { vectors } : {}),
        ...(meta.embeddingModel !== undefined ? { embeddingModel: meta.embeddingModel } : {}),
        ...(meta.embeddingDims !== undefined ? { embeddingDims: meta.embeddingDims } : {}),
      };
    }

    // ── Incremental rebuild ───────────────────────────────────────────────────
    // Keep chunks from unaffected files; their original chunk.id === position in allChunks.
    const keptChunks = allChunks.filter((c) => !affectedFiles.has(c.file));

    let keptVectors: Float32Array[] | undefined;
    if (dims > 0 && keptChunks.length > 0) {
      try {
        const buf = await fs.readFile(path.join(dir, "vectors.bin"));
        keptVectors = loadVectorsFromBuf(buf, keptChunks.map((c) => c.id), dims);
      } catch { keptVectors = undefined; }
    }

    // Re-chunk files that changed or were added
    const newChunks: RagChunk[] = [];
    let nextId = keptChunks.length;
    for (const rel of affectedFiles) {
      if (!currentRelSet.has(rel)) continue; // deleted — drop its chunks
      const abs = path.join(root, rel);
      try {
        const stat = await fs.stat(abs);
        if (stat.size > MAX_FILE_BYTES) continue;
        const content = await fs.readFile(abs, "utf8");
        const fc = chunkFile(rel, content, nextId);
        newChunks.push(...fc);
        nextId += fc.length;
      } catch { /* skip unreadable */ }
    }

    // Reassign kept chunk IDs to match their new array positions
    const finalChunks: RagChunk[] = [
      ...keptChunks.map((c, i) => ({ ...c, id: i })),
      ...newChunks,
    ];

    const { bm25, avgTermCount } = buildBm25(finalChunks);

    return {
      root,
      builtAt: Date.now(),
      chunks: finalChunks,
      bm25,
      avgTermCount,
      // keptVectors covers finalChunks[0..keptChunks.length-1]; new chunks need embedding
      ...(keptVectors !== undefined ? { vectors: keptVectors } : {}),
      ...(meta.embeddingModel !== undefined ? { embeddingModel: meta.embeddingModel } : {}),
      ...(meta.embeddingDims !== undefined ? { embeddingDims: meta.embeddingDims } : {}),
    };
  } catch {
    return null;
  }
}

// ── Embedder ──────────────────────────────────────────────────────────────────

export function createEmbedFn(config: RagConfig): EmbedFn {
  const url = `${config.baseUrl.replace(/\/$/, "")}/embeddings`;
  return async (texts: string[]): Promise<Float32Array[]> => {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey ?? "lm-studio"}`,
      },
      body: JSON.stringify({ model: config.modelId, input: texts }),
    });
    if (!res.ok) throw new Error(`Embedding API ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { data: Array<{ embedding: number[] }> };
    return json.data.map((d) => new Float32Array(d.embedding));
  };
}

// ── Embed Index (background) ──────────────────────────────────────────────────

const EMBED_BATCH = 32;

export async function embedIndex(
  index: RagIndex,
  embed: EmbedFn,
  modelId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  // Start from existing vectors so incremental re-embedding only covers new chunks
  const existing = index.vectors ?? [];
  const startFrom = existing.length;
  const newVectors: Float32Array[] = [];
  const remaining = index.chunks.length - startFrom;
  let done = 0;

  for (let i = startFrom; i < index.chunks.length; i += EMBED_BATCH) {
    const batch = index.chunks.slice(i, Math.min(i + EMBED_BATCH, index.chunks.length));
    const texts = batch.map((c) => `File: ${c.file}\n${c.text}`);
    const vecs = await embed(texts);
    newVectors.push(...vecs);
    done += batch.length;
    onProgress?.(done, remaining);
  }

  index.vectors = [...existing, ...newVectors];
  index.embeddingModel = modelId;
  const firstDim = index.vectors[0]?.length;
  if (firstDim !== undefined) index.embeddingDims = firstDim;
}

// ── Retrieval ─────────────────────────────────────────────────────────────────

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i] ?? 0, bi = b[i] ?? 0;
    dot += ai * bi; na += ai * ai; nb += bi * bi;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-8);
}

function bm25Score(
  index: RagIndex,
  queryTokens: string[],
  topK: number,
): number[] {
  const N = index.chunks.length;
  const scores = new Float64Array(N);
  for (const term of queryTokens) {
    const postings = index.bm25.get(term);
    if (!postings) continue;
    const df = postings.size;
    const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);
    for (const [chunkId, tf] of postings) {
      const chunk = index.chunks[chunkId];
      if (!chunk) continue;
      const termCount = tokenize(chunk.text).length;
      const norm = 1 - BM25_B + BM25_B * (termCount / index.avgTermCount);
      scores[chunkId] = (scores[chunkId] ?? 0) + idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * norm));
    }
  }
  return [...scores]
    .map((s, i) => [i, s] as [number, number])
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK)
    .map(([id]) => id);
}

export async function retrieveChunks(
  index: RagIndex,
  query: string,
  topK = 8,
  embed?: EmbedFn,
): Promise<RagChunk[]> {
  const queryTokens = tokenize(query);

  // If vectors are available: use embedding-based retrieval
  if (index.vectors && index.vectors.length === index.chunks.length && embed) {
    try {
      const [queryVec] = await embed([query]);
      if (!queryVec) throw new Error("no vector");
      const scored = index.vectors
        .map((v, i) => [i, cosine(queryVec, v)] as [number, number])
        .sort((a, b) => b[1] - a[1])
        .slice(0, topK);
      return scored.map(([i]) => index.chunks[i]!);
    } catch {
      // Fall through to BM25
    }
  }

  // BM25 fallback
  const ids = bm25Score(index, queryTokens, topK);
  return ids.map((id) => index.chunks[id]!);
}

// ── Format for Injection ──────────────────────────────────────────────────────

export function formatChunksForPrompt(chunks: RagChunk[], maxChars = 10_000): string {
  const parts: string[] = [];
  let used = 0;
  for (const c of chunks) {
    const block = `// ${c.file}:${c.startLine}-${c.endLine}\n${c.text}`;
    if (used + block.length > maxChars) break;
    parts.push(block);
    used += block.length;
  }
  return parts.join("\n\n---\n\n");
}

// ── File Watcher ──────────────────────────────────────────────────────────────

async function applyFileUpdate(index: RagIndex, rel: string, embed?: EmbedFn): Promise<void> {
  // Drop old chunks for this file; extract their vectors by original id (= position)
  const keepChunks = index.chunks.filter((c) => c.file !== rel);
  const keepVectors = index.vectors
    ? keepChunks.map((c) => index.vectors![c.id]).filter((v): v is Float32Array => v !== undefined)
    : undefined;

  // Re-chunk the file (skip if deleted / too large / unreadable)
  const newChunks: RagChunk[] = [];
  const abs = path.join(index.root, rel);
  try {
    const stat = await fs.stat(abs);
    if (stat.size <= MAX_FILE_BYTES) {
      const content = await fs.readFile(abs, "utf8");
      newChunks.push(...chunkFile(rel, content, keepChunks.length));
    }
  } catch { /* deleted or unreadable — just drop its chunks */ }

  // Reassign IDs to match new positions
  const finalChunks: RagChunk[] = [
    ...keepChunks.map((c, i) => ({ ...c, id: i })),
    ...newChunks,
  ];

  const { bm25, avgTermCount } = buildBm25(finalChunks);
  index.chunks = finalChunks;
  index.bm25 = bm25;
  index.avgTermCount = avgTermCount;
  index.builtAt = Date.now();
  if (keepVectors !== undefined) index.vectors = keepVectors;

  // Embed new chunks in the background (no progress callback — small batch)
  if (embed && newChunks.length > 0 && keepVectors !== undefined) {
    try {
      await embedIndex(index, embed, index.embeddingModel ?? "");
      await saveIndexCache(index);
    } catch { /* non-fatal — BM25 still works */ }
  }
}

/**
 * Watch the workspace for file changes and keep the RAG index up to date.
 * Returns a cleanup function that stops the watcher.
 */
export function watchWorkspace(
  index: RagIndex,
  embed?: EmbedFn,
  onUpdate?: () => void,
): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  let watcher: import("node:fs").FSWatcher | undefined;
  try {
    watcher = fsSync.watch(index.root, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const rel = filename.toString();
      if (!CODE_EXTENSIONS.has(path.extname(rel))) return;
      // Skip hidden files and ignored directories
      const parts = rel.split(path.sep);
      if (parts.some((p) => p.startsWith(".") || SKIP_DIRS.has(p))) return;

      // Debounce: wait 400ms after last change before processing
      const prev = timers.get(rel);
      if (prev) clearTimeout(prev);
      timers.set(rel, setTimeout(() => {
        timers.delete(rel);
        void applyFileUpdate(index, rel, embed).then(() => onUpdate?.());
      }, 400));
    });
  } catch { /* fs.watch unsupported or permission denied — silent */ }

  return () => {
    watcher?.close();
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
  };
}
