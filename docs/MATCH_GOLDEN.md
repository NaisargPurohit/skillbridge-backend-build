# SkillBridge Match Engine Golden Test Cases

This document details 30 hand-calculated test cases verifying the deterministic scoring arithmetic of `scoreMatch`.

## Formula Reference
- **Weights**:
  - Skill: $w_s = 0.50$
  - Availability: $w_a = 0.15$
  - Reliability: $w_r = 0.15$
  - Interest: $w_i = 0.10$
  - Activity: $w_{act} = 0.10$
- Total: $\text{round}(0.50 \cdot S + 0.15 \cdot A + 0.15 \cdot R + 0.10 \cdot I + 0.10 \cdot Act)$

---

## 30 Hand-Calculated Cases

| # | Case Description | Skill ($S$) | Avail ($A$) | Rel ($R$) | Int ($I$) | Act ($Act$) | Calculation & Arithmetic | Expected Total |
|---|:---|:---:|:---:|:---:|:---:|:---:|:---|:---:|
| 1 | Perfect match across all dimensions | 100 | 100 | 100 | 100 | 100 | $0.50(100) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(100) = 100$ | 100 |
| 2 | Zero match across all dimensions (with non-matching interests) | 0 | 0 | 0 | 0 | 0 | $0.50(0) + 0.15(0) + 0.15(0) + 0.10(0) + 0.10(0) = 0$ | 0 |
| 3 | Brand-new student (0 ratings, no interests, 0 days) | 0 | 100 | 60 | 50 | 0 | $0.50(0) + 0.15(100) + 0.15(60) + 0.10(50) + 0.10(0) = 0 + 15 + 9 + 5 + 0 = 29$ | 29 |
| 4 | Brand-new student with perfect skill match | 100 | 100 | 60 | 50 | 0 | $0.50(100) + 0.15(100) + 0.15(60) + 0.10(50) + 0.10(0) = 50 + 15 + 9 + 5 + 0 = 79$ | 79 |
| 5 | Past due task (dueDate in past) | 100 | 0 | 100 | 100 | 100 | $0.50(100) + 0.15(0) + 0.15(100) + 0.10(100) + 0.10(100) = 50 + 0 + 15 + 10 + 10 = 85$ | 85 |
| 6 | Past due task for brand-new student | 100 | 0 | 60 | 50 | 0 | $0.50(100) + 0.15(0) + 0.15(60) + 0.10(50) + 0.10(0) = 50 + 0 + 9 + 5 + 0 = 64$ | 64 |
| 7 | Student with no skills in profile | 0 | 100 | 100 | 100 | 100 | $0.50(0) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(100) = 0 + 15 + 15 + 10 + 10 = 50$ | 50 |
| 8 | Project with no skills required | 0 | 100 | 100 | 100 | 100 | $0.50(0) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(100) = 50$ | 50 |
| 9 | Skill level above requirement (lvl 5 vs lvl 2 -> capped at 1.0) | 100 | 100 | 100 | 100 | 100 | $0.50(100) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(100) = 100$ | 100 |
| 10 | Skill level below requirement (lvl 1 vs lvl 2 -> ratio 0.5) | 50 | 100 | 100 | 100 | 100 | $0.50(50) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(100) = 25 + 15 + 15 + 10 + 10 = 75$ | 75 |
| 11 | Two required skills, student matches one fully (ratio 1.0, 0.0) | 50 | 100 | 100 | 100 | 100 | $0.50(50) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(100) = 75$ | 75 |
| 12 | Three required skills, weights [2, 1, 1], student matches weight 2 skill | 50 | 100 | 100 | 100 | 100 | Weighted: $2(1.0)/4 \cdot 100 = 50 \implies 25 + 15 + 15 + 10 + 10 = 75$ | 75 |
| 13 | Four required skills, matched at levels [1/2, 2/2, 3/4, 0/2] | 56.25 | 100 | 100 | 100 | 100 | Sum: $(0.5 + 1 + 0.75 + 0)/4 = 0.5625 \cdot 100 = 56.25 \implies 28.125 + 50 = 78.125 \to 78$ | 78 |
| 14 | Partial availability (5h weekly vs 10h required -> 50%) | 100 | 50 | 100 | 100 | 100 | $0.50(100) + 0.15(50) + 0.15(100) + 0.10(100) + 0.10(100) = 50 + 7.5 + 15 + 10 + 10 = 92.5 \to 93$ | 93 |
| 15 | Multi-week availability (10h weekly, 20h effort over 4 weeks -> req 5h/w -> 100%) | 100 | 100 | 100 | 100 | 100 | Effort spread covers requirement: $50 + 15 + 15 + 10 + 10 = 100$ | 100 |
| 16 | Tight deadline availability (2h weekly, 10h effort over 1 week -> 20%) | 100 | 20 | 100 | 100 | 100 | $0.50(100) + 0.15(20) + 0.15(100) + 0.10(100) + 0.10(100) = 50 + 3 + 15 + 10 + 10 = 88$ | 88 |
| 17 | Rating count < 3 gives neutral 60 reliability | 100 | 100 | 60 | 100 | 100 | $0.50(100) + 0.15(100) + 0.15(60) + 0.10(100) + 0.10(100) = 50 + 15 + 9 + 10 + 10 = 94$ | 94 |
| 18 | Rating count exactly 3 (4.0 avg, 100% on-time -> (80+100)/2 = 90%) | 100 | 100 | 90 | 100 | 100 | $0.50(100) + 0.15(100) + 0.15(90) + 0.10(100) + 0.10(100) = 50 + 15 + 13.5 + 10 + 10 = 98.5 \to 99$ | 99 |
| 19 | Rating count 5 (3.0 avg, 80% on-time -> (60+80)/2 = 70%) | 100 | 100 | 70 | 100 | 100 | $0.50(100) + 0.15(100) + 0.15(70) + 0.10(100) + 0.10(100) = 50 + 15 + 10.5 + 10 + 10 = 95.5 \to 96$ | 96 |
| 20 | Rating count 10 (5.0 avg, 100% on-time -> 100%) | 100 | 100 | 100 | 100 | 100 | Perfect score: 100 | 100 |
| 21 | Unset interest and SDG preferences gives neutral 50% | 100 | 100 | 100 | 50 | 100 | $0.50(100) + 0.15(100) + 0.15(100) + 0.10(50) + 0.10(100) = 50 + 15 + 15 + 5 + 10 = 95$ | 95 |
| 22 | Partial SDG overlap (1 of 2 matches -> 50%) | 100 | 100 | 100 | 50 | 100 | Matches 1 of 2: $50 + 15 + 15 + 5 + 10 = 95$ | 95 |
| 23 | Direct interest overlap with project skills (2 matches -> 100%) | 100 | 100 | 100 | 100 | 100 | $50 + 15 + 15 + 10 + 10 = 100$ | 100 |
| 24 | Zero activity days in last 30 (0/30 -> 0%) | 100 | 100 | 100 | 100 | 0 | $0.50(100) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(0) = 50 + 15 + 15 + 10 + 0 = 90$ | 90 |
| 25 | Partial activity days (15 of 30 -> 50%) | 100 | 100 | 100 | 100 | 50 | $0.50(100) + 0.15(100) + 0.15(100) + 0.10(100) + 0.10(50) = 50 + 15 + 15 + 10 + 5 = 95$ | 95 |
| 26 | Activity days clamped at 30 (35 days -> 100%) | 100 | 100 | 100 | 100 | 100 | Clamped: $50 + 15 + 15 + 10 + 10 = 100$ | 100 |
| 27 | Moderate overall profile (Skill 60%, Avail 70%, Rel 80%, Int 50%, Act 40%) | 60 | 70 | 80 | 50 | 40 | $0.50(60) + 0.15(70) + 0.15(80) + 0.10(50) + 0.10(40) = 30 + 10.5 + 12 + 5 + 4 = 61.5 \to 62$ | 62 |
| 28 | Realistic student matching 1 of 2 skills (lvl 2/2 and 0/3 -> 50%), 10h avail vs 8h effort (100%), 1 rating (neutral 60%), no interests (neutral 50%), 6 active days (20%) | 50 | 100 | 60 | 50 | 20 | $0.50(50) + 0.15(100) + 0.15(60) + 0.10(50) + 0.10(20) = 25 + 15 + 9 + 5 + 2 = 56$ | 56 |
| 29 | High skill (80%), 0 availability (past due), 90% rel, 100% int, 100% act | 80 | 0 | 90 | 100 | 100 | $0.50(80) + 0.15(0) + 0.15(90) + 0.10(100) + 0.10(100) = 40 + 0 + 13.5 + 10 + 10 = 73.5 \to 74$ | 74 |
| 30 | Low skill (20%), 100% avail, 40% rel, 0% int, 10% act | 20 | 100 | 40 | 0 | 10 | $0.50(20) + 0.15(100) + 0.15(40) + 0.10(0) + 0.10(10) = 10 + 15 + 6 + 0 + 1 = 32$ | 32 |
