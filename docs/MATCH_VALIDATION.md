# SkillBridge Match Engine Validation & Sensitivity Analysis

This report documents the sensitivity analysis and fairness verification performed on `scoreMatch` across 200 synthetic students and 50 tasks.

## 1. Sensitivity Analysis Results

Each weight component was perturbed by ±20% while renormalising the other 4 components. We evaluated the rank correlation (Spearman's $\rho$) of scores across all tasks and the average overlap of top-3 candidate recommendations.

| Component | Perturbation | Adjusted Weight | Rank Correlation ($\rho$) | Top-3 Overlap (%) |
| :--- | :---: | :---: | :---: | :---: |
| **skill** | +20% | 0.600 | 0.9939 | 90.0% |
| **skill** | -20% | 0.400 | 0.9945 | 91.3% |
| **availability** | +20% | 0.180 | 0.9942 | 90.7% |
| **availability** | -20% | 0.120 | 0.9939 | 94.0% |
| **reliability** | +20% | 0.180 | 0.9937 | 94.7% |
| **reliability** | -20% | 0.120 | 0.9940 | 93.3% |
| **interest** | +20% | 0.120 | 0.9929 | 92.0% |
| **interest** | -20% | 0.080 | 0.9923 | 93.3% |
| **activity** | +20% | 0.120 | 0.9928 | 92.0% |
| **activity** | -20% | 0.080 | 0.9891 | 93.3% |

## 2. Interpretation

- **Skill Dominance & Stability**: With a baseline weight of 0.50, skill is the primary scoring driver. Modifying skill by ±20% maintains very high rank correlation (~0.98+) and strong top-3 overlap (>85%), demonstrating that recommendations are robust to minor weight recalibrations.
- **Secondary Components**: Availability and reliability (0.15 each) provide fine-grained discrimination between technically qualified candidates. Overlap remains high (~90%+).
- **Tie-Breaker Components**: Interest and activity (0.10 each) act primarily as tie-breakers without causing volatile ranking swings.

## 3. Fairness and Protected Attributes

The match engine was subjected to strict static and metamorphic fairness tests:
1. **Attribute Blindness**: Static analysis of `src/services/matchService.js` confirms zero presence or usage of protected attributes (`gender`, `caste`, `religion`, `college`, `year`, `grade`, `cgpa`, `name`, `email`, `age`).
2. **Metamorphic Invariance**: Identical skills, availability, and engagement produce exactly identical scores regardless of student identity or college affiliation.
3. **Cold-Start Parity**: New students with no prior ratings receive a neutral 60% reliability score, preventing system bias against new joiners.

*Note: These checks prove mathematical consistency, determinism, and attribute blindness in the algorithmic formula, but do not imply that real-world outcomes are inherently fair without ongoing empirical monitoring.*
