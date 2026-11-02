/**
 * SkillBridge Economy Configuration
 * Source of truth for all coin rewards, costs, limits, and windows.
 * All amounts are integers. Coins have no cash value and cannot be transferred.
 */

export const ECONOMY = Object.freeze({
  // Earning rewards
  SIGNUP_BONUS: 100,
  PROFILE_COMPLETE: 10,
  FIRST_ACCEPTED_TASK: 15,
  ACCEPTED_TASK: 20,
  FEEDBACK_HIGH_RATING: 5, // For 4 or 5 star reviews
  STREAK_7_DAYS: 10,
  STREAK_30_DAYS: 50,

  // Limits
  DAILY_EARNING_CAP: 40, // Signup bonus and one-time awards are exempt

  // Spend and hold costs
  PREMIUM_PASS_7_DAYS_COST: 60,
  PREMIUM_PASS_30_DAYS_COST: 150,
  PAID_WORK_STAKE: 30,
  APPLICATION_BOOST_COST: 10, // One per week

  // Time windows (in hours)
  EARLY_ACCESS_HOURS: 6,
});

export default ECONOMY;
