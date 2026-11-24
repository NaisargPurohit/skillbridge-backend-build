import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFaqData } from '../src/services/chatbotService.js';
import { generateDeterministicEmbedding } from '../src/services/retrieval/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const buildFaqEmbeddings = () => {
  const faqs = getFaqData();
  const vectorEntries = [];

  for (const item of faqs) {
    const textToEmbed = `${item.question} ${(item.keywords || []).join(' ')} ${item.answer}`;
    const vector = generateDeterministicEmbedding(textToEmbed, 64);
    vectorEntries.push({
      id: item.id,
      question: item.question,
      answer: item.answer,
      keywords: item.keywords || [],
      vector,
    });
  }

  const outPath = path.resolve(ROOT, 'src/knowledge/faq.vectors.json');
  const payload = {
    _metadata: {
      model: 'fake-hash-64',
      date: new Date().toISOString().slice(0, 10),
      description: 'Deterministic fake hash vectors for tests only',
    },
    vectors: vectorEntries,
  };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf-8');
  console.log(`[Embeddings] Successfully generated vectors for ${vectorEntries.length} FAQ entries at ${outPath}`);
  return payload;
};

if (process.argv[1] && process.argv[1].endsWith('buildEmbeddings.mjs')) {
  buildFaqEmbeddings();
}
