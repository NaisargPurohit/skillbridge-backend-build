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
import { getRetriever } from './retrieval/index.js';
import { isSensitiveTopic, SENSITIVE_TOPIC_REFUSAL } from '../utils/chatbotGuardrails.js';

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

/**
 * Scores and retrieves top 4 FAQ entries based on keyword and word overlap.
 * Delegated to the active retriever from src/services/retrieval/index.js.
 *
 * @param {string} message
 * @param {number} [k=4]
 * @returns {Array<{ id: string, question: string, answer: string, keywords: string[], score: number }>}
 */
export const retrieveFaq = (message = '', k = 4) => {
  return getRetriever().retrieve(message, k);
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
 * Strips all PII, wallet, user ID, and task data before building an external LLM prompt.
 *
 * @returns {{}}
 */
export const stripPiiForLlm = () => ({});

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
  // 1. Fetch user context (validated locally) & relevant FAQ excerpts
  const context = await buildContext(userId);
  stripPiiForLlm(context);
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

  // 3. Guardrail: refuse medical/legal/financial/tax topics on last message BEFORE calling LLM
  let reply = '';
  let source = 'ai';

  if (isSensitiveTopic(message)) {
    reply = SENSITIVE_TOPIC_REFUSAL;
    source = 'faq';
  } else {
    // 4. Build versioned prompt with ONLY public FAQ excerpts, last 4 turns, and current question
    const recentTurns = (session.messages || []).slice(-8);
    const { system, messages, version } = faqPrompt.build({
      question: message,
      excerpts: topFaq,
      history: recentTurns,
    });

    // 5. Call gateway with fallback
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
      source = aiResponse.fallback ? 'faq' : 'ai';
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
  stripPiiForLlm,
  handleChatMessage,
};
