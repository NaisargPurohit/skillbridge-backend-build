import { ECONOMY } from './economy.js';

/**
 * Premium feature registry.
 * Keys used by downstream prompts to gate premium functionality.
 */
export const PREMIUM_FEATURE_KEYS = Object.freeze({
  EXPLAINABLE_MATCH: 'explainable_match',
  PROFILE_VIEWS: 'profile_views',
  PROPOSAL_HELPER: 'proposal_helper',
  ANALYTICS: 'analytics',
  ROADMAP: 'roadmap',
  RESUME: 'resume',
  SAVED_SEARCHES: 'saved_searches',
  TEAM_TASKS: 'team_tasks',
  STREAK_FREEZE: 'streak_freeze',
  EARLY_ACCESS: 'early_access',
});

export const PREMIUM_FEATURES = Object.freeze([
  {
    key: PREMIUM_FEATURE_KEYS.EXPLAINABLE_MATCH,
    name: 'Explainable Match',
    description: 'AI and breakdown for task matches',
  },
  {
    key: PREMIUM_FEATURE_KEYS.PROFILE_VIEWS,
    name: 'Profile Views',
    description: 'See who viewed your student profile',
  },
  {
    key: PREMIUM_FEATURE_KEYS.PROPOSAL_HELPER,
    name: 'Proposal Helper',
    description: 'AI assistant for drafting task proposals',
  },
  {
    key: PREMIUM_FEATURE_KEYS.ANALYTICS,
    name: 'Analytics',
    description: 'In-depth performance and activity analytics',
  },
  {
    key: PREMIUM_FEATURE_KEYS.ROADMAP,
    name: 'Roadmap',
    description: 'Personalised skill and learning roadmap',
  },
  {
    key: PREMIUM_FEATURE_KEYS.RESUME,
    name: 'Resume Generator',
    description: 'Export verified skill and experience resume',
  },
  {
    key: PREMIUM_FEATURE_KEYS.SAVED_SEARCHES,
    name: 'Saved Searches',
    description: 'Save search filters and get alerts',
  },
  {
    key: PREMIUM_FEATURE_KEYS.TEAM_TASKS,
    name: 'Team Tasks',
    description: 'Collaborate with peers on team tasks',
  },
  {
    key: PREMIUM_FEATURE_KEYS.STREAK_FREEZE,
    name: 'Streak Freeze',
    description: 'Protect your active streak during missed days',
  },
  {
    key: PREMIUM_FEATURE_KEYS.EARLY_ACCESS,
    name: 'Early Access',
    description: '6-hour early access window to newly published tasks',
  },
]);

export const PREMIUM_PLANS = Object.freeze([
  {
    plan: '7d',
    days: 7,
    coins: ECONOMY.PREMIUM_PASS_7_DAYS_COST,
    description: '7-day premium access',
  },
  {
    plan: '30d',
    days: 30,
    coins: ECONOMY.PREMIUM_PASS_30_DAYS_COST,
    description: '30-day premium access',
  },
]);

export default {
  PREMIUM_FEATURE_KEYS,
  PREMIUM_FEATURES,
  PREMIUM_PLANS,
};
