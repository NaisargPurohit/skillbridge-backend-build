import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFaqData } from '../chatbotService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../../..');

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
export const getFaqVectors = () => {
  if (!cachedVectors) {
    const filePath = path.resolve(ROOT, 'src/knowledge/faq.vectors.json');
    if (fs.existsSync(filePath)) {
      cachedVectors = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } else {
      cachedVectors = [];
    }
  }
  return cachedVectors;
};

export class KeywordRetriever {
  constructor(faqData = null) {
    this.faqData = faqData || getFaqData();
  }

  retrieve(query = '', k = 4) {
    const queryTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    const scored = this.faqData.map((entry) => {
      let score = 0;
      if (entry.keywords) {
        for (const kw of entry.keywords) {
          if (queryTokens.includes(kw.toLowerCase())) score += 5;
        }
      }
      for (const t of queryTokens) {
        if (entry.question.toLowerCase().includes(t)) score += 3;
        if (entry.answer.toLowerCase().includes(t)) score += 1;
      }
      return { ...entry, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k);
  }
}

export class HybridRetriever {
  constructor({ keywordWeight = 0.4, semanticWeight = 0.6 } = {}) {
    this.keywordWeight = keywordWeight;
    this.semanticWeight = semanticWeight;
    this.keywordRetriever = new KeywordRetriever();
  }

  retrieve(query = '', k = 4) {
    const vectors = getFaqVectors();
    if (!vectors || vectors.length === 0) {
      // Fallback directly to keyword retriever if vectors unavailable
      return this.keywordRetriever.retrieve(query, k);
    }

    const queryVec = generateDeterministicEmbedding(query, 64);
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
        score: hybridScore,
        semanticScore: semSim,
        keywordScore: rawKw,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k);
  }
}

export default {
  KeywordRetriever,
  HybridRetriever,
  cosineSimilarity,
  generateDeterministicEmbedding,
};
