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
  } else if (task === 'proposal_helper') {
    if (lastMsg.includes('invent_skill_test')) {
      text = 'I am writing to apply. I am an expert in python and machine-learning-basics, and will deliver your components.';
    } else if (lastMsg.includes('fail_test')) {
      throw new Error('Simulated gateway failure');
    } else {
      text = 'I am writing to apply for this task. I bring practical experience from my profile and look forward to delivering the scope by the agreed deadline.';
    }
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
