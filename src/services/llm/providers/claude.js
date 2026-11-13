/**
 * Anthropic Claude Provider Adapter
 * Uses official Anthropic Messages v1 REST API with native Node 20 fetch.
 */
export const generate = async ({
  system = '',
  messages = [],
  maxTokens = 1000,
  apiKey,
  model = 'claude-3-5-haiku-20241022',
  signal,
} = {}) => {
  const endpoint = 'https://api.anthropic.com/v1/messages';

  const formattedMessages = messages.map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: m.content || '',
  }));

  const payload = {
    model,
    messages: formattedMessages,
    max_tokens: maxTokens,
  };

  if (system) {
    payload.system = system;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const error = new Error(`Claude API error (${response.status}): ${errorText}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const text = data.content?.[0]?.text || '';
  const promptTokens = data.usage?.input_tokens || 0;
  const completionTokens = data.usage?.output_tokens || 0;

  return {
    text,
    usage: {
      promptTokens,
      completionTokens,
    },
    provider: 'claude',
    model,
  };
};

export default {
  generate,
};
