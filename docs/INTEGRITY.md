# SkillBridge Data Integrity Checker Specification

This document documents the 8 automated checks performed by `scripts/integrityCheck.mjs` (`npm run integrity` and `GET /api/admin/integrity`), detailing why each check matters, failure impact, and how to resolve detected issues.

---

## 1. Integrity Checks Overview

| Check Name | Severity | Primary Collections | Description & Business Invariant |
| :--- | :---: | :--- | :--- |
| **`referential_integrity`** | Error | `Application`, `Submission`, `Feedback`, `Notification`, `Project`, `User` | Validates that foreign key references (`projectId`, `studentId`, `fromUserId`, `toUserId`, `userId`) point to existing documents in MongoDB. |
| **`project_assignment_invariants`** | Error | `Project`, `Application` | A task in `Assigned`, `Submitted`, `Revision`, or `Accepted` must have a defined `assignedTo` student, exactly one `selected` application, and that application must belong to `assignedTo`. |
| **`acceptance_and_closure`** | Error | `Project`, `Submission`, `Feedback` | An `Accepted` or `Closed` project must have `acceptedAt` timestamp and an `accepted` submission record. A `Closed` project with feedback must have both reviews revealed or a past `revealAt`. |
| **`coin_ledger_parity`** | Error | `User`, `CoinLedger` | Asserts that every user's cached `coinBalance` equals the mathematical sum of their ledger deltas, no balances are negative, and no duplicate `(userId, reason, refId)` entries exist. |
| **`entity_existence_invariants`** | Error | `User`, `StudentProfile`, `Organisation`, `Project` | Every student must possess a provisioned `StudentProfile`; every verified organisation must have `verifiedBy` and `verifiedAt`; and every requester posting projects must own an organisation. |
| **`feedback_invariants`** | Error | `Feedback` | Guarantees at most one review per author/counterpart per project, and enforces blind reveal parity (both reviews revealed or both unrevealed). |
| **`activity_and_streak_invariants`** | Error | `ActivityDay` | Enforces uniqueness on `(userId, date)` (YYYY-MM-DD in IST). |
| **`ttl_index_retention`** | Error | All TTL collections | Validates that MongoDB TTL indexes exist and have `expireAfterSeconds` values matching `src/config/retention.js`. |

---

## 2. In-Depth Diagnostics and Remediation

### 2.1 Referential Integrity (`referential_integrity`)
- **Why it matters**: Dangling pointers cause null dereferences, 500 errors during dashboard aggregation, and orphan data leaks.
- **Resolution**: Identify the orphan document ID in the report sample. Inspect audit logs to see if a user was deleted or cascade failed, and delete the orphan record or re-link if parent exists.

### 2.2 Project Assignment (`project_assignment_invariants`)
- **Why it matters**: Protects against race conditions during task assignment. Multiple selected applications would allow two students to complete the same work or cause coin payout conflicts.
- **Resolution**: Use the state machine to re-synchronize project assignment or mark the conflicting application `rejected`.

### 2.3 Acceptance & Closure (`acceptance_and_closure`)
- **Why it matters**: Ensures student portfolios and verified work records on the Impact Passport represent legitimately reviewed and accepted deliverables.
- **Resolution**: Populate missing `acceptedAt` from the latest accepted submission timestamp or trigger `feedbackService.revealDueFeedback()`.

### 2.4 Coin Ledger Parity (`coin_ledger_parity`)
- **Why it matters**: SkillCoins unlock premium features and represent platform reputation. Discrepancies undermine trust and transaction validity.
- **Remediation via `--fix`**: Safe automated repair is supported via `npm run integrity -- --fix --yes`. It recalculates the user's `coinBalance` from the sum of all their immutable `CoinLedger` deltas, updates `User.coinBalance`, and logs an audit trail entry.

### 2.5 Entity Existence (`entity_existence_invariants`)
- **Why it matters**: Students without profiles cannot be scored by the match engine; requesters without organisations cannot legitimately post campus micro-tasks.
- **Resolution**: Provision default student profile via `profileService` or reject draft projects for requesters without approved organisations.

---

## 3. Running the Checker

### Command-Line Interface (CLI):
```bash
# Standard read-only audit
npm run integrity

# Dry run of safe repairs
npm run integrity -- --fix

# Execute safe repairs (coinBalance reconciliation)
npm run integrity -- --fix --yes
```

### Admin REST API:
- **Endpoint**: `GET /api/admin/integrity`
- **Auth**: Bearer token or cookie for user with role `moderator`.
- **Response**:
```json
{
  "success": true,
  "data": {
    "timestamp": "2026-11-23T12:00:00.000Z",
    "clean": true,
    "errorCount": 0,
    "warningCount": 0,
    "checks": [...]
  }
}
```
