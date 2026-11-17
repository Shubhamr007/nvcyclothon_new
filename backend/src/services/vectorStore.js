/**
 * High-Performance Shared & Versioned Vector Database for NV Cyclothon.
 * Supports Ollama dense embeddings with local fallback and PostgreSQL persistence
 * so all horizontal Node instances share embeddings without cold-start delay.
 */

const {
  isApprovedChunk,
  KNOWLEDGE_CHUNKS,
  KNOWLEDGE_BASE_VERSION,
  getKnowledgeFingerprint,
} = require("./ragKnowledge");
const {
  loadCachedEmbeddings,
  saveCachedEmbeddings,
} = require("../db/ragRepository");
const { adminEvents } = require("./adminEvents");

function cosineSimilarity(vecA, vecB) {
  if (
    !Array.isArray(vecA) ||
    !Array.isArray(vecB) ||
    vecA.length !== vecB.length
  ) {
    return 0;
  }
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

function generateLocalFallbackEmbedding(text, dimensions = 384) {
  const vector = new Array(dimensions).fill(0);
  const words = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);

  if (words.length === 0) return vector;

  for (let w = 0; w < words.length; w++) {
    const word = words[w];
    let hash = 0;
    for (let c = 0; c < word.length; c++) {
      hash = (hash << 5) - hash + word.charCodeAt(c);
      hash |= 0;
    }
    const idx = Math.abs(hash) % dimensions;
    vector[idx] += 1;

    for (let i = 0; i < word.length - 1; i++) {
      const bgHash = (word.charCodeAt(i) << 8) + word.charCodeAt(i + 1);
      const bgIdx = Math.abs(bgHash) % dimensions;
      vector[bgIdx] += 0.5;
    }
  }

  let sumSq = 0;
  for (let i = 0; i < dimensions; i++) sumSq += vector[i] * vector[i];
  const norm = Math.sqrt(sumSq) || 1;
  for (let i = 0; i < dimensions; i++) vector[i] /= norm;

  return vector;
}

const embeddingBackoff = new Map();
async function getEmbedding(text, config, signal) {
  const embedModel = config?.ollamaEmbedModel || "nomic-embed-text:latest";
  const url = config?.ollamaUrl || "http://127.0.0.1:11434";

  if (
    config?.environment === "test" ||
    config?.nodeEnv === "test" ||
    process.env.NODE_ENV === "test"
  ) {
    return {
      vector: generateLocalFallbackEmbedding(text),
      engine: "lexical-hash",
      model: "hash-l2-384",
    };
  }

  const backoffKey = `${url}|${embedModel}`;
  if (
    config?.ollamaEnabled &&
    (embeddingBackoff.get(backoffKey) || 0) < Date.now()
  ) {
    try {
      const res = await fetch(`${url}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: embedModel, prompt: text }),
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(1500)])
          : AbortSignal.timeout(1500),
      });

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.embedding) && data.embedding.length > 0) {
          return {
            vector: data.embedding,
            engine: "ollama",
            model: embedModel,
          };
        }
      }
      embeddingBackoff.set(backoffKey, Date.now() + 30000);
    } catch {
      signal?.throwIfAborted();
      embeddingBackoff.set(backoffKey, Date.now() + 30000);
    }
  }

  return {
    vector: generateLocalFallbackEmbedding(text),
    engine: "lexical-hash",
    model: "hash-l2-384",
  };
}

class VectorDatabase {
  constructor() {
    this.indexedChunks = [];
    this.initialized = false;
    this.engineUsed = "pending";
    this.isShared = false;
    this.version = KNOWLEDGE_BASE_VERSION;
    this.fingerprint = getKnowledgeFingerprint();
    this.lastRefreshedAt = null;
    this.initializing = null;
    this.embeddingSignature = null;
  }

  async init(config, repository, { force = false } = {}) {
    const signature = JSON.stringify([
      config?.ollamaEmbedModel || "nomic-embed-text:latest",
      Boolean(config?.ollamaEnabled),
      config?.ollamaUrl,
    ]);
    if (this.initializing) await this.initializing;
    if (this.initialized && !force && signature === this.embeddingSignature)
      return;
    this.initializing = this.buildIndex(config, repository, force, signature);
    try {
      await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  async buildIndex(config, repository, force, signature) {
    this.fingerprint = require("crypto")
      .createHash("sha256")
      .update(getKnowledgeFingerprint() + signature)
      .digest("hex")
      .slice(0, 32);
    this.embeddingSignature = signature;

    // 1. Attempt loading precomputed embeddings from shared database storage
    if (repository && !force) {
      const cached = await loadCachedEmbeddings(
        repository,
        this.version,
        this.fingerprint,
      );
      if (cached && cached.length === KNOWLEDGE_CHUNKS.length) {
        this.indexedChunks = cached.map((row) => ({
          ...row,
          governance: KNOWLEDGE_CHUNKS.find((c) => c.id === row.id)?.governance,
        }));
        this.engineUsed = cached[0]?.engine || "cached-shared";
        this.isShared = true;
        this.initialized = true;
        this.lastRefreshedAt = new Date().toISOString();
        return;
      }
    }

    // 2. Generate embeddings if cache miss or force refreshed
    const indexedChunks = [];
    for (const chunk of KNOWLEDGE_CHUNKS) {
      const fullText = `${chunk.title}\nKeywords: ${chunk.keywords.join(", ")}\n${chunk.content}`;
      const { vector, engine, model } = await getEmbedding(fullText, config);
      this.engineUsed = engine;
      indexedChunks.push({
        ...chunk,
        vector,
        engine,
        model,
      });
    }

    this.indexedChunks = indexedChunks;
    // 3. Persist to shared database storage for all other instances
    if (repository) {
      await saveCachedEmbeddings(
        repository,
        this.indexedChunks,
        this.version,
        this.fingerprint,
      );
      this.isShared = true;
    }

    this.initialized = true;
    this.lastRefreshedAt = new Date().toISOString();
  }

  async refresh(config, repository) {
    embeddingBackoff.delete(
      `${config?.ollamaUrl || "http://127.0.0.1:11434"}|${config?.ollamaEmbedModel || "nomic-embed-text:latest"}`,
    );
    await this.init(config, repository, { force: true });
    adminEvents.publish({
      type: "rag",
      action: "refreshed",
      data: {
        version: this.version,
        fingerprint: this.fingerprint,
        chunks: this.indexedChunks.length,
        engine: this.engineUsed,
      },
    });
    return this.getStatus();
  }

  async search(
    queryText,
    config,
    {
      topK = 3,
      threshold = 0.2,
      repository,
      signal,
      includeDrafts = false,
    } = {},
  ) {
    await this.init(config, repository);
    signal?.throwIfAborted();
    const candidates = this.indexedChunks.filter(
      (chunk) => includeDrafts || isApprovedChunk(chunk),
    );
    if (!candidates.length) return [];
    const query = await getEmbedding(queryText, config, signal);
    const queryTokens = [
      ...new Set(queryText.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []),
    ].filter((w) => w.length > 2);
    const compatible = candidates.every(
      (chunk) =>
        chunk.engine === "ollama" &&
        query.engine === chunk.engine &&
        query.model === chunk.model &&
        query.vector.length === chunk.vector.length,
    );
    return candidates
      .map((chunk) => {
        const text =
          `${chunk.title} ${chunk.keywords.join(" ")} ${chunk.content}`.toLowerCase();
        const hits = queryTokens.filter((token) => text.includes(token)).length;
        const lexical = queryTokens.length ? hits / queryTokens.length : 0;
        const score = compatible
          ? Math.max(0, cosineSimilarity(query.vector, chunk.vector)) * 0.75 +
            lexical * 0.25
          : lexical;
        return {
          id: chunk.id,
          title: chunk.title,
          category: chunk.category,
          content: chunk.content,
          score: Math.round(score * 100) / 100,
          governance: chunk.governance,
          retrievalMethod: compatible ? "hybrid" : "lexical",
        };
      })
      .filter((item) => item.score >= threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(10, Math.max(1, topK)));
  }

  getStatus() {
    return {
      initialized: this.initialized,
      version: this.version,
      fingerprint: this.fingerprint,
      totalChunks: this.indexedChunks.length,
      approvedChunks: this.indexedChunks.filter((c) => isApprovedChunk(c))
        .length,
      needsReviewChunks: this.indexedChunks.filter((c) => !isApprovedChunk(c))
        .length,
      categories: [...new Set(this.indexedChunks.map((c) => c.category))],
      engine: this.engineUsed,
      retrievalFallback: this.indexedChunks.some((c) => c.engine !== "ollama")
        ? "lexical"
        : null,
      dimensions: this.indexedChunks[0]?.vector?.length || 384,
      sharedStorage: this.isShared,
      lastRefreshedAt: this.lastRefreshedAt,
    };
  }
}

const globalVectorDb = new VectorDatabase();

module.exports = {
  cosineSimilarity,
  generateLocalFallbackEmbedding,
  getEmbedding,
  VectorDatabase,
  globalVectorDb,
};
