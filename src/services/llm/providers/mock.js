/**
 * Deterministic Mock LLM Provider
 * Used in tests and when no provider API key is set.
 */
export const generate = async ({
  task = 'general',
  system = '',
  messages = [],
  json = false,
  model = 'mock-model',
} = {}) => {
  const lastMsg = messages && messages.length ? messages[messages.length - 1].content : '';

  let text;
  if (json) {
    text = JSON.stringify({
      task,
      status: 'mock_completed',
      summary: `Deterministic mock AI response for ${task}`,
      points: ['Point 1', 'Point 2'],
    });
  } else {
    text = `Mock AI response for task [${task}]: deterministic output.`;
  }

  const promptTokens = Math.max(5, Math.round(((system || '').length + (lastMsg || '').length) / 4));
  const completionTokens = Math.max(5, Math.round(text.length / 4));

  return {
    text,
    usage: {
      promptTokens,
      completionTokens,
    },
    provider: 'mock',
    model,
  };
};

export default {
  generate,
};
