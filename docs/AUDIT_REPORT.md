# SkillBridge Backend Final Security & Architectural Audit Report

**Audit Conducted**: Final Release Audit (Round 11, Prompt 41)  
**Role**: Independent Senior Security Reviewer & Technical Writer  
**Target Repository**: SkillBridge Backend  
**Audit Scope**: All HTTP routes, middleware, controllers, domain services, models, background jobs, database queries, and test suites.

---

## 1. Executive Summary

A comprehensive architectural, security, and authorization audit was conducted on the SkillBridge backend codebase. The platform enforces strict architectural layer separation (`routes -> controllers -> services -> models`) and communicates domain events asynchronously through a centralized event bus (`utils/events.js`).

### Audit Verdict
- **Overall Security Posture**: **STRONG**
- **Authentication & RBAC**: Fully enforced on the server; zero reliance on client claims.
- **State Machine Integrity**: All project lifecycle transitions pass through an explicit finite state machine (`services/projectStateMachine.js`).
- **Financial & Economy Integrity**: SkillCoins ledger is strictly append-only, enforced by unique idempotency keys, atomic MongoDB transactions, and concurrency overdraw guards.
- **AI Safety & Determinism**: All AI invocations pass through the centralized LLM gateway (`services/llm/llmClient.js`), inputs are sanitized with `<user_data>` delimiters, outputs are validated against strict guards, and the match score is 100% rule-based and immutable to LLMs.
- **Identified Issues**: 4 issues identified during audit (1 High dependency vulnerability, 2 Medium authorization/visibility gaps on team tasks, 1 Low query validation gap). All issues have been fixed with automated regression tests verified.

---

## 2. Review by Vulnerability Category

### 2.1. Authorisation & Ownership Checks
- **Design Review**: Every sensitive route validates caller identity (`authenticate`), role (`requireRole`), and document ownership. 
- **Audit Finding (Resolved)**: In team tasks (Prompt 35), `project.team` was introduced to hold all assigned team members. However, `submissionService.listSubmissions` checked only `project.assignedTo` (the team lead) and rejected non-lead team members with `403 FORBIDDEN`. Similarly, `passportService.build`, `dashboardService.getStudentDashboard`, and `analyticsService.getPersonalAnalytics` queried solely `assignedTo: user._id`.
- **Remediation**: Added `isTeamMember` check in `listSubmissions` and broadened project queries in passport, dashboard, and analytics to `{ $or: [{ assignedTo: userObjectId }, { team: userObjectId }] }`. Regression tests added in `tests/integration/teamTasks.test.js`.

### 2.2. Mass Assignment
- **Design Review**: Controllers never pass raw `req.body` directly to database creation or update queries.
- **Input Validation**: All requests pass through strict Zod schemas (`src/validators/`) using `validate(schema, 'body'|'query'|'params')`.
- **Field Whitelisting**: Schemas explicitly pick allowed editable properties. Sensitive fields (`role`, `coinBalance`, `premiumUntil`, `status`, `verified`, `assignedTo`, `tokens`) are rejected or ignored.

### 2.3. NoSQL Injection
- **Design Review**: Baseline security middleware applies `express-mongo-sanitize`, stripping forbidden MongoDB operator keys starting with `$` or containing `.`.
- **Zod Typing**: Input shapes are coerced and validated with strict types and regular expressions. ObjectIds are validated via `mongoose.Types.ObjectId.isValid()`.

### 2.4. Client-Sent Role, Status, Premium, or Coin Tampering
- **Design Review**: The backend is the single source of truth:
  - Role: Read exclusively from validated JWT session; public registration strictly rejects `moderator`.
  - Project Status: Transitions solely via `projectStateMachine.js`.
  - Coin Balance: Updated strictly via `ledgerService.js` inside Mongoose transactions; client cannot supply balance.
  - Premium Status: Evaluated dynamically from database `user.premiumUntil > now()`.

### 2.5. Unbounded Queries & Pagination
- **Design Review**: All listing endpoints enforce standardized pagination (`paginate.js`):
  - Default: `page = 1`, `limit = 20`.
  - Hard cap: `limit` clamped to maximum `50`.
  - Saved searches: Hard application cap of `5` per student (`MAX_SAVED_SEARCHES_PER_USER`).
  - Match queries: Candidate project evaluation is bounded to the latest `200` published tasks.

### 2.6. N+1 Database Queries
- **Design Review**: The codebase avoids N+1 queries through batch lookups and Mongoose aggregations:
  - `projectSearchService.js`: Collects unique `orgIds` and executes a single `$in` query to populate organisation names.
  - `applicationService.js`: Collects applicant `studentIds` and loads users and profiles in two batch queries.
  - `dashboardService.js`: Executes O(1) constant-time parallel aggregations using `Promise.all` regardless of the number of active tasks or applications.

### 2.7. Secrets & Sensitive Data in Logs and Error Messages
- **Design Review**:
  - Logger (`pino-http`): Serializers explicitly redact `cookie`, `authorization`, and `x-access-token` headers.
  - Passwords: User `passwordHash` is configured with `{ select: false }` on the Mongoose model. Passwords use bcrypt cost 12.
  - Emails in Logs: `EmailLog` hashes and masks recipient email addresses (`<hash>@<domain>`).
  - LLM Usage: `LlmUsage` records prompt length and SHA-256 hash; no raw user text or API keys are stored.
  - Error Handler: Stack traces are suppressed in production mode; error envelopes return standard sanitized `{ success: false, error: { code, message, details? } }`.

### 2.8. Inconsistent Error Envelopes
- **Design Review**: Centralized error middleware in `src/middleware/errorHandler.js` intercepts all error types (AppError, ZodError, Mongoose ValidationError, Mongo 11000 duplicate keys, CastError, JWT errors, CORS errors) and normalizes them into the standard error envelope.

### 2.9. Concurrency & Race Conditions
- **Task Assignment**: `applicationService.patchApplication` wraps applicant selection in a Mongoose replica-set transaction. It executes an atomic conditional update `Project.findOneAndUpdate({ _id, status: 'Published' }, { status: 'Assigned' })`. Verified with 20 concurrent parallel select calls in `tests/integration/applications.test.js`.
- **Coin Ledger**: `ledgerService.spend` uses conditional query `{ _id: userId, coinBalance: { $gte: amount } }` inside a retryable transaction, preventing parallel overdraws.
- **Application Boosts**: Enforces a unique compound index on `BoostUsage` `(userId, weekKey)` preventing double boosting in the same IST week.
- **Paid Work Stakes**: Held atomically in the same transaction as application insertion; releases and forfeitures are idempotent and guarded against double release.

### 2.10. AI Paths, Prompt Injection & Determinism Guards
- **Prompt Safety**: All user-supplied text is sanitized via `utils/promptSafety.js` (`wrapUserText`), wrapped in `<user_data>` delimiters, and treated strictly as data.
- **Score Determinism**: `matchService.scoreMatch()` is a 100% pure mathematical function. The AI only formats friendly commentary text, and `friendlyText` enforces a strict number-guard regex preventing the LLM from altering any numbers or inventing scores.
- **Skill Hallucination Prevention**: Roadmap, proposal, and resume generators validate output against `SKILLS` controlled vocabulary and verified database work records, falling back to deterministic templates on guard failure.

---

## 3. Issues Found, Remediation & Severity Matrix

| Issue ID | Category | Severity | Description | Remediation | Proving Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AUDIT-01** | Dependency | **HIGH** | Vulnerability in `follow-redirects` (1.16.0 - 1.16.1): cross-realm sensitive headers leak on redirect (GHSA-mrwp-f3q8-3g9p). | Ran `npm audit fix` updating `follow-redirects` in lockfile to patched release. | `npm audit` report (0 high, 0 critical) |
| **AUDIT-02** | Authorization | **MEDIUM** | Team members on team tasks (`project.team`) were blocked from viewing submissions list with `403 FORBIDDEN` because `listSubmissions` only verified `project.assignedTo` (lead). | Added `isTeamMember` check to `submissionService.listSubmissions`. | `tests/integration/teamTasks.test.js`<br>• *allows confirmed team member to view submissions* |
| **AUDIT-03** | Authorization / Visibility | **MEDIUM** | Completed and active team tasks did not display in a team member's Impact Passport, Student Dashboard, or Personal Analytics because queries filtered strictly on `assignedTo: user._id`. | Updated queries in `passportService.js`, `dashboardService.js`, and `analyticsService.js` to `{ $or: [{ assignedTo: userObjectId }, { team: userObjectId }] }`. | `tests/integration/teamTasks.test.js`<br>• *allows confirmed team member to view active dashboard tasks and completed passport work* |
| **AUDIT-04** | Input Validation | **LOW** | Moderator route `GET /api/admin/llm-usage` lacked schema validation for optional `?from=` and `?to=` date query parameters. | Defined `listLlmUsageQuerySchema` in `reportValidators.js` and added `validate(listLlmUsageQuerySchema, 'query')` in `adminRoutes.js`. | `tests/integration/llmGateway.test.js`<br>• *rejects invalid query date format with 400 VALIDATION_ERROR* |

---

## 4. NPM Audit Report & Vulnerability Justification

### Audit Execution
```bash
npm audit
```

### Audit Findings
- **Critical Vulnerabilities**: 0
- **High Vulnerabilities**: 0
- **Moderate Vulnerabilities**: 18 (all localized in development/test tooling)

### Justification of Remaining Findings
The 18 moderate vulnerabilities stem from transitive dependencies inside `jest@30-alpha`, specifically `minimatch` (GHSA-g3hv-75wg-m249) and `glob` (GHSA-3g3m-2fjr-6pw4). Resolving them would require running `npm audit fix --force` which downgrades Jest to `29.7.0` (a breaking change that disables native Node.js ESM VM module support). 
Because these dependencies are strictly dev-dependencies used only during local testing and CI test execution, and are **never** bundled or executed in production runtime containers, they pose zero threat to production workloads or user data.

---

## 5. Final Audit Verdict

The SkillBridge backend has passed the comprehensive security and architectural audit. All authorization boundaries are verified, input validation is enforced across all endpoints, concurrency safety is guaranteed via database transactions, and all identified issues have been remediated with passing automated regression tests.
