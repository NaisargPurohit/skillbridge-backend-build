/**
 * Google Gemini Provider Adapter
 * Uses official Gemini v1beta REST API with native Node 20 fetch.
 */
export const generate = async ({
  system = '',
  messages = [],
  maxTokens = 1000,
  json = false,
  apiKey,
  model = 'gemini-1.5-flash',
  signal,
} = {}) => {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content || '' }],
  }));

  const payload = {
    contents,
    generationConfig: {
      maxOutputTokens: maxTokens,
      responseMimeType: json ? 'application/json' : undefined,
    },
  };

  if (system) {
    payload.systemInstruction = {
      parts: [{ text: system }],
    };
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const error = new Error(`Gemini API error (${response.status}): ${errorText}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const promptTokens = data.usageMetadata?.promptTokenCount || 0;
  const completionTokens = data.usageMetadata?.candidatesTokenCount || 0;

  return {
    text,
    usage: {
      promptTokens,
      completionTokens,
    },
    provider: 'gemini',
    model,
  };
};

export default {
  generate,
};
