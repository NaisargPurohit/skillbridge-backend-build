import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { AppError } from '../utils/errors.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Organisation } from '../models/Organisation.js';
import { RETENTION } from '../config/retention.js';
import { ChatSession } from '../models/ChatSession.js';
import { getBalance } from './ledgerService.js';
import { isPremium } from './premiumService.js';
import { generate } from './llm/llmClient.js';
import faqPrompt from '../prompts/faqPrompt.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const faqPath = path.resolve(__dirname, '../knowledge/faq.json');

let cachedFaq = null;
export const getFaqData = () => {
  if (!cachedFaq) {
    const raw = fs.readFileSync(faqPath, 'utf-8');
    cachedFaq = JSON.parse(raw);
  }
  return cachedFaq;
};

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'to', 'for',
  'of', 'and', 'or', 'with', 'by', 'how', 'what', 'when', 'where', 'who', 'which',
  'can', 'do', 'does', 'did', 'i', 'my', 'me', 'you', 'your', 'we', 'our', 'about',
  'it', 'its', 'from', 'this', 'that', 'there',
]);

const tokenize = (text = '') => {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
};

/**
 * Scores and retrieves top 4 FAQ entries based on keyword and word overlap.
 *
 * @param {string} message
 * @returns {Array<{ id: string, question: string, answer: string, keywords: string[], score: number }>}
 */
export const retrieveFaq = (message = '') => {
  const faqs = getFaqData();
  const queryTokens = tokenize(message);
  const msgLower = message.toLowerCase();

  const scored = faqs.map((entry) => {
    let score = 0;

    // Keyword matching
    if (Array.isArray(entry.keywords)) {
      for (const kw of entry.keywords) {
        const kwLower = kw.toLowerCase().trim();
        if (kwLower.includes(' ')) {
          if (msgLower.includes(kwLower)) {
            score += 5;
          }
        } else if (queryTokens.includes(kwLower)) {
          score += 5;
        }
      }
    }

    // Question word overlap
    const questionTokens = tokenize(entry.question);
    for (const token of questionTokens) {
      if (queryTokens.includes(token)) {
        score += 3;
      }
    }

    // Answer word overlap
    const answerTokens = tokenize(entry.answer);
    for (const token of queryTokens) {
      if (answerTokens.includes(token)) {
        score += 1;
      }
    }

    return {
      ...entry,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 4);
};

/**
 * Fetches verified user context on the server.
 * Never trust user role, balance, or tasks from client.
 *
 * @param {string} userId
 * @returns {Promise<{ role: string, balance: number, premiumStatus: boolean, activeTasks: number }>}
 */
export const buildContext = async (userId) => {
  if (!userId) {
    return {
      role: 'guest',
      balance: 0,
      premiumStatus: false,
      activeTasks: 0,
    };
  }

  const user = await User.findById(userId).lean();
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const balance = await getBalance(userId);
  const premium = await isPremium(userId);

  let activeTasks = 0;
  if (user.role === 'student') {
    activeTasks = await Project.countDocuments({
      assignedTo: user._id,
      status: { $in: ['Assigned', 'Submitted', 'Revision'] },
    });
  } else if (user.role === 'requester') {
    const org = await Organisation.findOne({ ownerId: user._id }).lean();
    if (org) {
      activeTasks = await Project.countDocuments({
        orgId: org._id,
        status: { $in: ['Published', 'Assigned', 'Submitted', 'Revision'] },
      });
    }
  }

  return {
    role: user.role,
    balance: balance || 0,
    premiumStatus: Boolean(premium),
    activeTasks,
  };
};

/**
 * Processes a chat interaction: grounds with FAQ and user context, calls LLM gateway,
 * manages ChatSession (max 20 messages, 90d TTL), and falls back to FAQ verbatim when AI unavailable.
 *
 * @param {string} userId
 * @param {Object} input
 * @param {string} [input.sessionId]
 * @param {string} input.message
 * @returns {Promise<{ reply: string, source: 'ai'|'faq', sessionId: string, suggestions: string[] }>}
 */
export const handleChatMessage = async (
  userId,
  { sessionId = null, message = '', providerOverride = null }
) => {
  // 1. Fetch user context & relevant FAQ excerpts
  const context = await buildContext(userId);
  const topFaq = retrieveFaq(message);

  // 2. Resolve or initialize chat session
  let session = null;
  if (sessionId) {
    session = await ChatSession.findById(sessionId);
    if (!session || session.userId.toString() !== userId.toString()) {
      throw new AppError(404, 'NOT_FOUND', 'Chat session not found');
    }
  } else {
    session = new ChatSession({
      userId,
      messages: [],
    });
  }

  // 3. Build versioned prompt
  const { system, messages, version } = faqPrompt.build({
    question: message,
    excerpts: topFaq,
    context,
  });

  // 4. Call gateway with fallback
  let reply = '';
  let source = 'ai';

  try {
    const aiResponse = await generate({
      task: 'chatbot_faq',
      system,
      messages,
      userId: userId.toString(),
      promptVersion: version,
      providerOverride,
    });
    reply = aiResponse.text;
    source = 'ai';
  } catch (err) {
    const isAiDownOrQuota =
      err.code === 'AI_UNAVAILABLE' ||
      err.code === 'AI_QUOTA' ||
      err.statusCode === 503 ||
      err.statusCode === 429;

    if (isAiDownOrQuota) {
      source = 'faq';
      if (topFaq.length > 0 && topFaq[0].score > 0) {
        reply = topFaq[0].answer;
      } else {
        reply =
          "I'm sorry, I couldn't find an answer to your question in our FAQ knowledge base. Please contact a campus moderator for assistance.";
      }
    } else {
      throw err;
    }
  }

  // 5. Suggestions (up to 3 questions)
  let suggestions = [];
  if (source === 'faq' && topFaq.length > 0 && topFaq[0].score > 0) {
    suggestions = topFaq.slice(1, 4).map((f) => f.question);
  } else {
    suggestions = topFaq.slice(0, 3).map((f) => f.question);
  }

  if (suggestions.length < 3) {
    const allFaqs = getFaqData();
    for (const f of allFaqs) {
      if (!suggestions.includes(f.question) && f.question !== topFaq[0]?.question) {
        suggestions.push(f.question);
        if (suggestions.length === 3) break;
      }
    }
  }

  // 6. Update session messages keeping last 20 and update 90d TTL
  session.messages.push({
    role: 'user',
    content: message,
    createdAt: new Date(),
  });
  session.messages.push({
    role: 'assistant',
    content: reply,
    createdAt: new Date(),
  });

  if (session.messages.length > 20) {
    session.messages = session.messages.slice(-20);
  }

  session.expiresAt = new Date(Date.now() + RETENTION.CHAT_SESSIONS_SECONDS * 1000);
  await session.save();

  return {
    reply,
    source,
    sessionId: session._id.toString(),
    suggestions: suggestions.slice(0, 3),
  };
};

export default {
  retrieveFaq,
  buildContext,
  handleChatMessage,
};
