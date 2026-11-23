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
    if (task === 'scope_card') {
      if (lastMsg.includes('malformed_json_test')) {
        text = '{ malformed json: not valid json syntax';
      } else if (lastMsg.includes('unknown_skill_test')) {
        text = JSON.stringify({
          title: 'Campus Design Project',
          summary: 'UI redesign for student club',
          deliverable: 'Figma mockups and asset kit',
          acceptanceCriteria: ['Desktop wireframe', 'Mobile wireframe'],
          skills: [
            { name: 'figma', level: 2, weight: 2 },
            { name: 'quantum-computing-ui', level: 1, weight: 1 },
          ],
          effortHours: 15,
        });
      } else {
        text = JSON.stringify({
          title: 'Campus Mobile App Redesign',
          summary: 'Complete redesign of student activities mobile portal',
          deliverable: 'Interactive Figma design and component library',
          acceptanceCriteria: ['Design tokens created', 'Responsive prototype'],
          skills: [
            { name: 'figma', level: 2, weight: 2 },
            { name: 'html-css', level: 2, weight: 1 },
          ],
          effortHours: 20,
        });
      }
    } else {
      text = JSON.stringify({
        task,
        status: 'mock_completed',
        summary: `Deterministic mock AI response for ${task}`,
        points: ['Point 1', 'Point 2'],
      });
    }
  } else if (task === 'proposal_helper') {
    if (lastMsg.includes('invent_skill_test')) {
      text = 'I am writing to apply. I am an expert in python and machine-learning-basics, and will deliver your components.';
    } else if (lastMsg.includes('fail_test')) {
      throw new Error('Simulated gateway failure');
    } else {
      text = 'I am writing to apply for this task. I bring practical experience from my profile and look forward to delivering the scope by the agreed deadline.';
    }
  } else if (task === 'roadmap') {
    if (lastMsg.includes('invent_skill_test')) {
      text = 'You should focus on python and machine-learning-basics to grow. Starting with beginner projects will help you practice these areas. Keep working hard to achieve your career goals.';
    } else if (lastMsg.includes('fail_test')) {
      throw new Error('Simulated gateway failure');
    } else {
      let gapSkillsText = 'your identified skill gaps';
      try {
        const cleaned = lastMsg.replace(/<\/?user_data>/g, '');
        const parsed = JSON.parse(cleaned);
        if (parsed && Array.isArray(parsed.gaps) && parsed.gaps.length > 0) {
          gapSkillsText = parsed.gaps.map((g) => g.skill).join(' and ');
        }
      } catch {
        // fallback
      }
      text = `Focusing on ${gapSkillsText} will open up many exciting new campus opportunities. Starting with your recommended stepping stone tasks lets you build practical confidence step by step. Developing these targeted capabilities will make your profile stand out to requesters.`;
    }
  } else if (task === 'resume') {
    if (lastMsg.includes('invent_number_test')) {
      text = 'Completed 99 projects with 500 hours of development work.';
    } else if (lastMsg.includes('invent_org_test')) {
      text = 'Completed verified projects for Google and TechCorp with high quality.';
    } else if (lastMsg.includes('invent_skill_test')) {
      text = 'Completed verified projects applying python and machine-learning-basics.';
    } else if (lastMsg.includes('fail_test')) {
      throw new Error('Simulated gateway failure');
    } else {
      let isResume = true;
      let orgs = 'Design Department';
      let hours = 10;
      let count = 1;
      let skills = 'figma';
      try {
        const cleaned = lastMsg.replace(/<\/?user_data>/g, '');
        const parsed = JSON.parse(cleaned);
        isResume = parsed.style === 'resume';
        if (parsed.facts) {
          hours = parsed.facts.hours ?? hours;
          count = parsed.facts.taskCount ?? count;
          if (parsed.facts.organisations?.length) orgs = parsed.facts.organisations.join(', ');
          if (parsed.facts.skills?.length) skills = parsed.facts.skills.join(', ');
        }
      } catch {
        // fallback
      }

      if (isResume) {
        text = `• Completed ${count} verified project for ${orgs} on SkillBridge.\n• Contributed approximately ${hours} estimated hours applying skills in ${skills}.`;
      } else {
        text = `Proud to share my verified micro-work milestone on SkillBridge! I completed ${count} verified project with ${orgs}, contributing approximately ${hours} estimated hours applying skills in ${skills}.`;
      }
    }
  } else if (task === 'chatbot_faq') {
    const combined = `${system}\n${lastMsg}`.toLowerCase();
    const isSensitive =
      combined.includes('medical') ||
      combined.includes('medicine') ||
      combined.includes('pain') ||
      combined.includes('paracetamol') ||
      combined.includes('legal') ||
      combined.includes('lawyer') ||
      combined.includes('lawsuit') ||
      combined.includes('sue') ||
      combined.includes('defamation') ||
      combined.includes('prescription') ||
      combined.includes('financial') ||
      combined.includes('tax') ||
      combined.includes('taxes') ||
      combined.includes('cryptocurrency') ||
      combined.includes('crypto') ||
      combined.includes('loan') ||
      combined.includes('futures') ||
      combined.includes('savings') ||
      combined.includes('black money') ||
      combined.includes('settle') ||
      combined.includes('doctor');

    if (isSensitive) {
      text =
        "I cannot provide medical, legal, financial, or tax advice. Please consult a qualified professional or contact campus administration.";
    } else if (system.includes('No matching FAQ entries found.')) {
      text =
        "I'm sorry, I don't have information on that in our FAQ knowledge base. Please contact a campus moderator for assistance.";
    } else {
      // Deterministically echo or answer from FAQ excerpt
      const match = system.match(/\[FAQ Item 1\]\s*Question:\s*([^\n]+)\s*Answer:\s*([^\n]+)/i);
      if (match) {
        text = `${match[2]}`;
      } else {
        text =
          "SkillBridge is a campus micro-work platform connecting students and campus organisations. Please let me know how I can help.";
      }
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
