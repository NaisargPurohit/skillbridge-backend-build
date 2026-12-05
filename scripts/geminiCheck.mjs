import dotenv from 'dotenv';

dotenv.config();

const apiKey = (process.env.GEMINI_API_KEY || '').trim();
const model = (process.env.GEMINI_MODEL || '').trim();

if (!apiKey || !model) {
  console.error('Error: GEMINI_API_KEY and GEMINI_MODEL must be set in the environment.');
  process.exit(1);
}

const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
  model
)}:generateContent`;

const payload = {
  systemInstruction: {
    parts: [
      {
        text: 'You are the SkillBridge help assistant. SkillCoins are virtual points with no cash value. Answer in under 120 words.',
      },
    ],
  },
  contents: [
    {
      role: 'user',
      parts: [{ text: 'What are SkillCoins?' }],
    },
  ],
  generationConfig: {
    maxOutputTokens: 200,
  },
};

const response = await fetch(endpoint, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey,
  },
  body: JSON.stringify(payload),
});

console.log(`HTTP Status: ${response.status}`);

const rawText = await response.text();
let preview = rawText;
try {
  const parsed = JSON.parse(rawText);
  const candidateText = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (candidateText) {
    preview = candidateText;
  }
} catch {
  // Keep rawText preview if response is not JSON
}

console.log(`Preview (first 200 chars): ${String(preview).slice(0, 200)}`);
if (!response.ok) {
  process.exit(1);
}
