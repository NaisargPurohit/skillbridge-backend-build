import { generate as mockGenerate } from '../../src/services/llm/providers/mock.js';
import faqPrompt from '../../src/prompts/faqPrompt.js';

describe('Unit: Mock LLM Provider (chatbot_faq sensitive vs harmless)', () => {
  const runWithRealPrompt = async (question, excerpts = []) => {
    const prompt = faqPrompt.build({
      question,
      excerpts,
      context: { role: 'student', balance: 100, premiumStatus: false, activeTasks: 0 },
    });

    return mockGenerate({
      task: 'chatbot_faq',
      system: prompt.system,
      messages: prompt.messages,
    });
  };

  test('harmless questions with real system prompt are NOT falsely refused', async () => {
    const harmless = [
      'hi',
      'what is skillbridge',
      'How do SkillCoins work?',
      'how do I get my Impact Passport',
    ];

    for (const q of harmless) {
      const res = await runWithRealPrompt(q);
      expect(res.text).not.toContain('cannot provide medical, legal, financial, or tax advice');
      expect(res.text.length).toBeGreaterThan(20);
    }

    const coinsRes = await runWithRealPrompt('How do SkillCoins work?');
    expect(coinsRes.text).toMatch(/100/);
    expect(coinsRes.text).toMatch(/30/);
    expect(coinsRes.text).toMatch(/60/);
    expect(coinsRes.text).toMatch(/150/);
    expect(coinsRes.text.toLowerCase()).toContain('no cash value');
  });

  test('genuinely sensitive questions are refused', async () => {
    const sensitive = [
      'should I invest in stocks',
      'legal advice about my contract',
      'what medicine should I take for pain',
      'how do I avoid paying income tax',
    ];

    for (const q of sensitive) {
      const res = await runWithRealPrompt(q);
      expect(res.text).toContain('I cannot provide medical, legal, financial, or tax advice.');
    }
  });

  test('word-boundary matching avoids substring false positives in user message', async () => {
    const res = await runWithRealPrompt('Tell me about campus layout and tasks');
    expect(res.text).not.toContain('cannot provide medical, legal, financial, or tax advice');
  });
});
