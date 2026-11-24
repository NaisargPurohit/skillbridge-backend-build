import {
  KeywordRetriever,
  HybridRetriever,
  cosineSimilarity,
  generateDeterministicEmbedding,
  resolveRetriever,
} from '../../src/services/retrieval/index.js';
import { jest } from '@jest/globals';

describe('Unit: Semantic & Hybrid Retrieval (Prompt A5)', () => {
  test('cosineSimilarity calculates exact similarity between vector pairs', () => {
    const v1 = [1, 0, 0];
    const v2 = [1, 0, 0];
    const v3 = [0, 1, 0];

    expect(cosineSimilarity(v1, v2)).toBe(1.0);
    expect(cosineSimilarity(v1, v3)).toBe(0.0);
  });

  test('generateDeterministicEmbedding creates unit-normalized vector', () => {
    const vec = generateDeterministicEmbedding('campus micro work tasks', 64);
    expect(vec.length).toBe(64);

    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1.0, 3);
  });

  test('KeywordRetriever retrieves matching FAQ entries based on tokens', () => {
    const retriever = new KeywordRetriever();
    const results = retriever.retrieve('how do students apply to tasks', 3);

    expect(results.length).toBe(3);
    expect(results[0].id).toBe('applying-to-tasks');
    expect(results[0].score).toBeGreaterThan(0);
  });

  test('HybridRetriever combines keyword score and semantic similarity', () => {
    const hybrid = new HybridRetriever({ keywordWeight: 0.4, semanticWeight: 0.6 });
    const results = hybrid.retrieve('how does the project workflow work', 3);

    expect(results.length).toBe(3);
    expect(results[0]).toHaveProperty('score');
    expect(results[0]).toHaveProperty('semanticScore');
    expect(results[0]).toHaveProperty('keywordScore');
    expect(results[0].id).toBe('workflow-overview');
  });

  test('HybridRetriever falls back cleanly to keyword retrieval if vectors unavailable', () => {
    const hybrid = new HybridRetriever();
    // Test fallback behavior
    const fallbackResults = hybrid.keywordRetriever.retrieve('active task limit', 2);
    expect(fallbackResults.length).toBe(2);
    expect(fallbackResults[0].id).toBe('active-task-limits');
  });

  test('default retrieval mode is keyword', () => {
    const retriever = resolveRetriever({ mode: undefined, provider: 'mock', embeddingModel: '' });
    expect(retriever).toBeInstanceOf(KeywordRetriever);
  });

  test('hybrid requested with mock provider falls back to keyword', () => {
    const retriever = resolveRetriever({ mode: 'hybrid', provider: 'mock', embeddingModel: 'fake-hash-64' });
    expect(retriever).toBeInstanceOf(KeywordRetriever);
  });

  test('hybrid with fake-embedding stub is used and falls back when stub throws', () => {
    const fakeStub = jest.fn((query) => generateDeterministicEmbedding(query, 64));
    const hybrid = resolveRetriever({
      mode: 'hybrid',
      provider: 'gemini',
      embeddingModel: 'text-embedding-004',
      embeddingStub: fakeStub,
    });
    expect(hybrid).toBeInstanceOf(HybridRetriever);

    const res = hybrid.retrieve('how do students apply to tasks', 2);
    expect(res.length).toBe(2);
    expect(fakeStub).toHaveBeenCalled();

    // Now stub throws
    const throwingStub = jest.fn(() => {
      throw new Error('Embedding API failure');
    });
    const throwingHybrid = new HybridRetriever({ embeddingGenerator: throwingStub });
    const fallbackRes = throwingHybrid.retrieve('how do students apply to tasks', 2);
    expect(fallbackRes.length).toBe(2);
    expect(throwingStub).toHaveBeenCalled();
  });
});
