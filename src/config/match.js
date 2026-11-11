/**
 * Match Engine Configuration
 * Weights for scoreMatch components and baseline neutral defaults.
 * Weights must sum to 1.0.
 */

export const MATCH_CONFIG = Object.freeze({
  weights: Object.freeze({
    skill: 0.50,
    availability: 0.15,
    reliability: 0.15,
    interest: 0.10,
    activity: 0.10,
  }),
  neutralReliability: 60,
  minRatingsForReliability: 3,
  neutralInterest: 50,
  maxActivityDays: 30,
});

export default MATCH_CONFIG;

