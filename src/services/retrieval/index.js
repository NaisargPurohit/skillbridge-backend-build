import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFaqData } from '../chatbotService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../../..');

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'to', 'for',
  'of', 'and', 'or', 'with', 'by', 'how', 'what', 'when', 'where', 'who', 'which',
  'can', 'do', 'does', 'did', 'i', 'my', 'me', 'you', 'your', 'we', 'our', 'about',
  'it', 'its', 'from', 'this', 'that', 'there',
]);

export const tokenize = (text = '') => {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
};

// Cosine similarity between two float vectors
export const cosineSimilarity = (vecA = [], vecB = []) => {
  if (!vecA.length || !vecB.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Number((dot / (Math.sqrt(normA) * Math.sqrt(normB))).toFixed(4));
};

// Deterministic mock embedding generator for CI/offline
export const generateDeterministicEmbedding = (text = '', dims = 64) => {
  const vec = new Array(dims).fill(0);
  const clean = text.toLowerCase().trim();
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    vec[i % dims] += code;
  }
  // L2 normalize
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
};

let cachedVectors = null;
let cachedMetadata = null;

export const getFaqVectors = () => {
  if (!cachedVectors) {
    const filePath = path.resolve(ROOT, 'src/knowledge/faq.vectors.json');
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (Array.isArray(parsed)) {
        cachedVectors = parsed;
        cachedMetadata = null;
      } else {
        cachedVectors = parsed.vectors || [];
        cachedMetadata = parsed._metadata || null;
      }
    } else {
      cachedVectors = [];
      cachedMetadata = null;
    }
  }
  return cachedVectors;
};

export const getFaqVectorsMetadata = () => {
  if (!cachedVectors) {
    getFaqVectors();
  }
  return cachedMetadata;
};

export class KeywordRetriever {
  constructor(faqData = null) {
    this.faqData = faqData || getFaqData();
  }

  retrieve(message = '', k = 4) {
    const faqs = this.faqData;
    const queryTokens = tokenize(message);
    const msgLower = message.toLowerCase();

    const scored = faqs.map((entry) => {
      let score = 0;

      // Keyword matching
      if (Array.isArray(entry.keywords)) {
        for (const kw of entry.keywords) {
          const kwLower = kw.toLowerCase().trim();
          if (kwLower.includes(' ')) {
            if (msgLower.includes(kwLower)) {
              score += 5;
            }
          } else if (queryTokens.includes(kwLower)) {
            score += 5;
          }
        }
      }

      // Question word overlap
      const questionTokens = tokenize(entry.question);
      for (const token of questionTokens) {
        if (queryTokens.includes(token)) {
          score += 3;
        }
      }

      // Answer word overlap
      const answerTokens = tokenize(entry.answer);
      for (const token of queryTokens) {
        if (answerTokens.includes(token)) {
          score += 1;
        }
      }

      return {
        ...entry,
        score,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k);
  }
}

export class HybridRetriever {
  constructor({ keywordWeight = 0.4, semanticWeight = 0.6, embeddingGenerator = null } = {}) {
    this.keywordWeight = keywordWeight;
    this.semanticWeight = semanticWeight;
    this.embeddingGenerator = embeddingGenerator;
    this.keywordRetriever = new KeywordRetriever();
  }

  retrieve(query = '', k = 4) {
    try {
      const vectors = getFaqVectors();
      if (!vectors || vectors.length === 0) {
        return this.keywordRetriever.retrieve(query, k);
      }

      const queryVec = this.embeddingGenerator
        ? this.embeddingGenerator(query)
        : generateDeterministicEmbedding(query, 64);

      const keywordResults = this.keywordRetriever.retrieve(query, vectors.length);
      const keywordScoreMap = new Map(keywordResults.map((r) => [r.id, r.score]));

      // Find max keyword score for min-max normalization
      let maxKeywordScore = 1;
      for (const score of keywordScoreMap.values()) {
        if (score > maxKeywordScore) maxKeywordScore = score;
      }

      const scored = vectors.map((item) => {
        const semSim = cosineSimilarity(queryVec, item.vector);
        const rawKw = keywordScoreMap.get(item.id) || 0;
        const normKw = rawKw / maxKeywordScore;

        const hybridScore = Number(
          (this.semanticWeight * semSim + this.keywordWeight * normKw).toFixed(4)
        );

        return {
          id: item.id,
          question: item.question,
          answer: item.answer,
          keywords: item.keywords || [],
          score: hybridScore,
          semanticScore: semSim,
          keywordScore: rawKw,
        };
      });

      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, k);
    } catch {
      // Fallback directly to keyword retriever without error
      return this.keywordRetriever.retrieve(query, k);
    }
  }
}

let warnedOnce = false;
let activeRetrieverInstance = null;

export const resetRetrieverState = () => {
  warnedOnce = false;
  activeRetrieverInstance = null;
};

export const resolveRetriever = ({
  mode = process.env.RETRIEVAL_MODE || 'keyword',
  embeddingModel = process.env.EMBEDDING_MODEL || '',
  provider = process.env.LLM_PROVIDER || 'mock',
  embeddingStub = null,
} = {}) => {
  if (mode === 'hybrid') {
    const isMock = !provider || provider === 'mock' || provider === 'test';
    if (isMock || !embeddingModel) {
      if (!warnedOnce) {
        console.warn(
          '[Retrieval] Hybrid retrieval requested but EMBEDDING_MODEL is empty or LLM_PROVIDER is mock. Falling back to keyword retriever.'
        );
        warnedOnce = true;
      }
      return new KeywordRetriever();
    }
    return new HybridRetriever({ embeddingGenerator: embeddingStub });
  }
  return new KeywordRetriever();
};

export const getRetriever = () => {
  if (!activeRetrieverInstance) {
    activeRetrieverInstance = resolveRetriever();
  }
  return activeRetrieverInstance;
};

export const setRetriever = (retriever) => {
  activeRetrieverInstance = retriever;
};

export default {
  KeywordRetriever,
  HybridRetriever,
  cosineSimilarity,
  generateDeterministicEmbedding,
  resolveRetriever,
  getRetriever,
  setRetriever,
  resetRetrieverState,
};
