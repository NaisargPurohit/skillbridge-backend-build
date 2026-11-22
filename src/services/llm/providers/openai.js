/**
 * OpenAI Provider Adapter
 * Uses official OpenAI v1 REST API with native Node 20 fetch.
 */
export const generate = async ({
  system = '',
  messages = [],
  maxTokens = 1000,
  json = false,
  apiKey,
  model = 'gpt-4o-mini',
  signal,
} = {}) => {
  const endpoint = 'https://api.openai.com/v1/chat/completions';

  const fullMessages = [];
  if (system) {
    fullMessages.push({ role: 'system', content: system });
  }
  for (const m of messages) {
    fullMessages.push({ role: m.role || 'user', content: m.content || '' });
  }

  const payload = {
    model,
    messages: fullMessages,
    max_tokens: maxTokens,
  };

  if (json) {
    payload.response_format = { type: 'json_object' };
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const error = new Error(`OpenAI API error (${response.status}): ${errorText}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const text = data.choices?.[0]?.message?.content || '';
  const promptTokens = data.usage?.prompt_tokens || 0;
  const completionTokens = data.usage?.completion_tokens || 0;

  return {
    text,
    usage: {
      promptTokens,
      completionTokens,
    },
    provider: 'openai',
    model,
  };
};

export default {
  generate,
};
