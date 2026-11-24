# SkillBridge Backend Progress Tracking

## Roadmap & Prompt Status

| Number | Name                                                       | Status  | Date       | Notes                                                                                                                                                                   |
| ------ | ---------------------------------------------------------- | ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Bootstrap project skeleton and memory files                | Done    | 2026-10-23 | Initial skeleton, dependencies, folder structure, .env.example, README, and memory files created.                                                                       |
| 1      | Application foundation & event bus                         | Done    | 2026-10-23 | Built env validation, db connection with backoff, createApp(), server.js, logging, error handler, validate.js, events.js, time.js, paginate.js, /api/health, and tests. |
| 2      | Error handling, logging, and validation middleware         | Done    | 2026-10-23 | Implemented in Prompt 1 foundation (errorHandler, pino redaction, validate middleware).                                                                                 |
| 3      | Database connection and health check                       | Done    | 2026-10-23 | Implemented in Prompt 1 foundation (db.js Mongoose connection, /api/health endpoint).                                                                                   |
| 4      | Requester organisations, moderator verification & audit log| Done    | 2026-11-02 | Organisation & AuditLog models, auditService, org endpoints, moderator verification with audit logging, requireVerifiedOrg middleware.                                   |
| 5      | SkillCoins ledger & economy rules                          | Done    | 2026-11-02 | config/economy.js, CoinLedger model, ledgerService with transactions, daily cap, wallet routes and tests.                                                             |
| 6      | User model and authentication                              | Done    | 2026-10-26 | feat(auth): signup, login and roles. User model, authService, register/login/logout endpoints, JWT cookies, getMe.                                                      |
| 7      | Moderator seed script and role-based access control        | Done    | 2026-10-26 | feat(auth): signup, login and roles. scripts/seedModerator.js, authenticate, optionalAuth, requireRole middleware.                                                       |
| 8      | Task search, filtering and sorting                         | Done    | 2026-11-02 | Built GET /api/projects with query filters (q, skill, effortMin, effortMax, dueBefore, comp, green, sdg, sort, page, limit), buildVisibilityFilter in services/visibility.js, text and compound indexes on Project, clean summary projection, and single-query organisation lookup avoiding N+1. |
| 9      | Applications and atomic assignment                         | Done    | 2026-11-03 | models/Application.js, services/applyGuards.js registry, application endpoints, atomic SELECT in MongoDB transaction, and events.                                     |
| 10     | In-app notification service and domain event listeners     | Done    | 2026-11-03 | models/Notification.js, notificationService, centralized config/messages.js, notificationListeners on application/project/org events, and user notification endpoints. |
| 11     | Work submission, revision requests and acceptance          | Done    | 2026-11-03 | models/Submission.js, submission endpoints (/api/projects/:id/submit, /api/projects/:id/submissions, /api/submissions/:id), revision limit tracking, and atomic acceptance with student profile stat updates |
| 12     | Two-way blind feedback and ratings                         | Done    | 2026-11-03 | models/Feedback.js, rating dimensions validation, 7-day blind reveal mechanics, running average aggregates on StudentProfile and Organisation, and feedback endpoints. |
| 13     | Project creation and draft management                      | Done    | 2026-11-02 | feat(projects): scope clarity card and state machine. Requester draft endpoints and validation, scope clarity card schema, and project state machine transitions.         |
| 14     | Rule-based match scoring engine and preview                | Done    | 2026-11-11 | feat(match): explainable match engine and preview                                                                                                                       |
| 15     | Dashboard aggregate endpoints                              | Done    | 2026-11-12 | feat(dashboard): student and requester dashboards                                                                                                                       |
| 16     | Premium pass model and purchase service                    | Done    | 2026-11-13 | Implemented in Prompt 20 (feat(premium): premium pass engine). 7-day and 30-day pass purchases via coin ledger.                                                         |
| 17     | Early access window logic                                  | Done    | 2026-11-22 | Implemented in Prompt 30 (feat(early-access): early access window). 6-hour early access window check for premium users.                                                 |
| 18     | Scheduled jobs framework and core jobs                    | Done    | 2026-11-03 | models/JobRun.js with (name, key) unique index, src/jobs/index.js (node-cron with Asia/Kolkata), runOnce runner with deterministic keys and failure safety, core jobs (feedbackReveal, deadlineReminders, ghostCheck, draftCleanup), and assignment.ghosted notification listener. |
| 19     | Core freeze                                                | Done    | 2026-11-13 | chore(core): core freeze checkpoint with local tag core-freeze-v1. Built tests/e2e/coreFlow.test.js, scripts/seed.js, Postman collection & environment, complete docs/API.md, and docs/CORE_FREEZE_REPORT.md. |
| 20     | Premium pass engine                                        | Done    | 2026-11-13 | feat(premium): premium pass engine. Built config/premiumFeatures.js registry, services/premiumService.js (isPremium, purchasePass), middleware/requirePremium.js with moderator bypass, GET /api/premium/status, GET /api/premium/pricing, POST /api/premium/purchase with Idempotency-Key. |
| 21     | LLM gateway with monitoring                                | Done    | 2026-11-13 | feat(ai): llm gateway with monitoring. Built services/llm/llmClient.js gateway, provider adapters (mock, gemini, openai, claude), models/LlmUsage.js with 180-day TTL index, 15s timeout, 2 retries with exponential backoff on 429/5xx, circuit breaker (5 failures / 60s), AI_DAILY_CAP per-user quota (429 AI_QUOTA), AI_BUDGET_INR_MONTHLY with config/llmPricing.js (refusal with FAQ fallback), 500-entry 1h LRU cache, utils/promptSafety.js (wrapUserText, truncateInput), src/prompts templates with version logging, and moderator GET /api/admin/llm-usage. |
| 22     | FAQ-grounded help chatbot                                  | Done    | 2026-11-22 | feat(chatbot): faq-grounded chatbot with fallback. Built src/knowledge/faq.json (26 entries), services/chatbotService.js (retrieveFaq, buildContext, handleChatMessage), models/ChatSession.js with 90-day TTL, POST /api/ai/chat with FAQ fallback on AI_UNAVAILABLE / AI_QUOTA, and GET/DELETE /api/ai/chat/:sessionId. |
| 23     | Premium match explanation                                  | Done    | 2026-11-22 | feat(match): premium explainable breakdown. Built GET /api/projects/:id/match/full gated by requirePremium('explainable_match'), services/matchImprovementService.js (howToImprove simulation for missing/low skills and weeklyHours, friendlyText with strict number-guard and template fallback), and preserved free /api/projects/:id/match preview. |
| 24     | Profile views and insights                                 | Done    | 2026-11-22 | feat(insights): profile view insights. Built models/ProfileView.js with 30-day TTL index and compound unique index (studentId, viewerOrgId, day), services/listeners/profileViewListeners.js on profile.viewed (requesters with verified orgs only, hidden students excluded), GET /api/insights/profile-views/summary, GET /api/insights/profile-views (gated by requirePremium('profile_views')), and public GET /api/privacy/disclosures. |
| 25     | Coin stake for Paid tasks                                  | Done    | 2026-11-13 | feat(stakes): paid task coin stake. Built applyGuards paidTaskStakeGuard holding 30 coins in same transaction as application insert (409 INSUFFICIENT_COINS if short), services/listeners/stakeListeners.js releasing hold on application.rejected, application.withdrawn, and submission.accepted, and forfeiting on assignment.ghosted, withdrawal lock (409 WITHDRAW_BLOCKED) after selection, notifications on stake release/forfeit, and GET /api/stakes/me. |
| 26     | Weekly application boost                                   | Done    | 2026-11-22 | feat(boost): weekly application boost. Built BoostUsage model with (userId, weekKey) unique index, POST /api/applications/:id/boost in transaction with ledgerService.spend (free for premium pass holders), IST weekly limit, and boosted sorting in applicant list. |
| 27     | Proposal helper                                            | Done    | 2026-11-22 | feat(ai): proposal helper. Built POST /api/ai/proposal gated by requirePremium('proposal_helper'), prompts/proposal.v1.js (first person, <= 120 words), services/proposalService.js with skill validation against controlled vocabulary, 1-attempt regeneration, and deterministic fallback template with disclaimer. |
| 28     | AI scope card builder                                      | Done    | 2026-11-22 | feat(ai): scope card builder. Built POST /api/ai/scope-card for requesters with verified organisation (no pass required as requesters have no coins), prompts/scopeCard.v1.js with JSON extraction, services/scopeCardBuilderService.js with HTML stripping, skill filtering against controlled vocabulary, needsInput detection, and heuristic extractor fallback. |
| 29     | Streak freeze and milestone coins                          | Done    | 2026-11-22 | feat(streak): freeze and milestone coins. Built POST /api/streak/freeze gated by requirePremium('streak_freeze') (rules: yesterday or day before, streak >= 3 before, 1 per IST month / 409 FREEZE_LIMIT, freezeUsed true on ActivityDay), streak milestone coins (+10 on 7 days, +50 on 30 days via ledger with refId = streak start date, uncapped), and GET /api/streak returning freezeAvailable and nextMilestone. |
| 30     | Early access window                                        | Done    | 2026-11-22 | feat(early-access): early access window. Built visibleToAllAt calculation at publish time (+6h or immediate for urgent volunteer), buildVisibilityFilter with moderator/owner/premium bypass, computed earlyAccess flag in search/matches/detail, and apply guard blocking non-premium applicants with 403 NOT_YET_VISIBLE. |
| 31     | Premium personal analytics                                 | Done    | 2026-11-22 | feat(insights): personal analytics. Built services/analyticsService.js with continuous monthly buckets in IST, MongoDB aggregation pipelines, summary totals, and GET /api/insights/analytics gated by requirePremium('analytics'). |
| 32     | Skill gap roadmap                                          | Done    | 2026-11-22 | feat(ai): skill gap roadmap. Built services/roadmapService.js (gapAnalysis, buildTemplateSummary, validateSummarySkills, generateRoadmapSummary, getRoadmap), POST /api/ai/roadmap gated by requireRole('student') and requirePremium('roadmap'), prompts/roadmap.v1.js, strict skill guard rejecting invented vocabulary, and template fallback on AI failure. |
| 33     | Resume and LinkedIn generator                              | Done    | 2026-11-22 | feat(ai): resume and linkedin generator. Built services/resumeService.js (buildFacts, buildResumeTemplate, buildLinkedInTemplate, validateGuard, generateDraft), POST /api/ai/resume gated by requireRole('student') and requirePremium('resume'), prompts/resume.v1.js, strict number/org/skill guard, 409 NO_VERIFIED_WORK on 0 completed tasks, and deterministic template fallback. |
| 34     | Saved searches and alerts                                  | Done    | 2026-11-22 | feat(alerts): saved searches and alerts. Built SavedSearch model (max 5 per user), CRUD endpoints /api/saved-searches gated by requirePremium('saved_searches'), pure filter matcher (matchesFilters), and project.published alert listener. |
| 35     | Team tasks                                                 | Done    | 2026-11-22 | feat(teams): team tasks. Allowed scopeCard teamSize 1 to 3 (default 1). Team application flow with teamMemberIds, 48h confirmation via POST /api/applications/:id/confirm, lead-only requirePremium('team_tasks') guard, atomic project assignment with project.team, lead-only submissions, multi-member coin payout and tasksCompleted increment on accept, two-way N-member blind feedback (unique (projectId, fromUserId, toUserId)), and invite/confirmation/expiry notifications. |
| 36     | Transactional email service                                | Done    | 2026-11-12 | feat(email): transactional email service                                                                                                |
| 37     | Forgot password and reset                                  | Done    | 2026-11-12 | feat(auth): password reset                                                                                                              |
| 38     | CAPTCHA verification                                       | Done    | 2026-11-12 | feat(security): captcha verification                                                                                                    |
| 39     | Data retention, export and account deletion                | Done    | 2026-11-22 | feat(privacy): retention, export and account deletion. Built config/retention.js holding retention numbers in days (profile views 30, chat sessions 90, notifications 60, email logs 90, LLM usage 180, audit log 365), updated TTL indexes across all 6 models, startup verification check checkRetentionIndexes(), public GET /api/privacy/retention, authenticated GET /api/privacy/export, authenticated POST /api/privacy/delete-account with 409 ACTIVE_WORK guard, full anonymisation, collection erasure, preserved ledger and audit logging, and authored docs/PRIVACY.md. |
| 40     | Integration test suite: Project lifecycle                  | Done    | 2026-11-13 | Implemented in Prompt 19 (chore(core): core freeze checkpoint) via tests/e2e/coreFlow.test.js and tests/integration/projects.test.js.                                   |
| 41     | Final audit and viva notes                                 | Done    | 2026-11-22 | chore(audit): final review and viva notes. Completed docs/AUTHZ_MATRIX.md, docs/AUDIT_REPORT.md, docs/openapi.yaml, docs/VIVA_NOTES.md. Resolved team member access on submissions, dashboard, and passport, added query validation to /api/admin/llm-usage, patched follow-redirects, and documented honest known gaps. |
| 42     | End-to-end (E2E) workflow testing and final verification   | Done    | 2026-11-22 | Implemented across Prompt 19 (tests/e2e/coreFlow.test.js) and Prompt 41 (chore(audit): final review and viva notes).                                                    |
| 43     | Deployment, observability and CI                           | Done    | 2026-11-02 | Health liveness & readiness endpoints (/api/health, /api/health/ready with db ping & LLM mode; jobs placeholder), graceful shutdown, production safety startup checks, GitHub Actions CI workflow, render.yaml, Dockerfile, docs/DEPLOY.md. (Smoke script deferred). |
| 44     | Impact passport and verified work PDF                      | Done    | 2026-11-11 | feat(passport): impact passport and pdf                                                                                                                                 |
| D1     | Schema contract and ER diagram                             | Done    | 2026-11-23 | docs(data): schema contract, er diagram and checker. Authored docs/DATA_CONTRACT.md, docs/ER.md, docs/schema.json, scripts/schemaCheck.mjs and tests/unit/schemaCheck.test.js. |
| D3     | Realistic seed data generator                              | Done    | 2026-11-23 | feat(data): large reproducible seed generator. Built scripts/seedLarge.mjs, docs/SEED_DATA.md, and tests/unit/seedLarge.test.js using @faker-js/faker. |
| A3     | Match engine validation and fairness check                 | Done    | 2026-11-23 | test(match): validation, sensitivity and fairness checks. Built fast-check property tests, 30 golden cases in docs/MATCH_GOLDEN.md, sensitivity analysis script scripts/matchSensitivity.mjs, docs/MATCH_VALIDATION.md, and tests/unit/matchValidation.test.js. |
| D5     | Data integrity checker                                     | Done    | 2026-11-23 | feat(data): integrity checker. Built scripts/integrityCheck.mjs, docs/INTEGRITY.md, docs/integrity-latest.json, GET /api/admin/integrity endpoint, and tests/unit/integrityCheck.test.js. |
| D2     | Index and query audit                                      | Done    | 2026-11-23 | perf(data): index audit and fixes. Built scripts/indexAudit.mjs, docs/INDEX_AUDIT.md, and tests/unit/indexAudit.test.js proving 0 COLLSCAN queries across 25 critical query patterns. |
| A1     | AI evaluation harness                                      | Done    | 2026-11-23 | test(ai): evaluation harness and report. Built eval/datasets/ (chatbot, proposal, scopecard, resume, roadmap), eval/thresholds.json, eval/run.mjs (npm run eval / eval:live), docs/AI_EVAL_REPORT.md, eval/review.csv, and tests/unit/evalHarness.test.js. |
| A2     | Prompt-injection and safety suite                          | Done    | 2026-11-23 | test(ai): injection and safety suite. Built tests/security/ai/attacks.json (42 red-team attack vectors across 10 categories), tests/security/ai/safetySuite.test.js, and docs/AI_SAFETY_REPORT.md. |
| A6     | AI cost and quality report                                 | Done    | 2026-11-23 | feat(ai): cost and quality report. Built scripts/aiReport.mjs (npm run ai:report), GET /api/admin/ai-report (JSON & CSV), docs/AI_COST_QUALITY.md, and tests/unit/aiReport.test.js. |
| D4     | Backup, restore and migrations                             | Done    | 2026-11-23 | feat(ops): backup, restore and migrations. Built scripts/backup.mjs (npm run db:backup), scripts/restore.mjs (npm run db:restore), scripts/restoreDrill.mjs, src/migrations/ runner (npm run migrate/migrate:down), docs/OPS_DATA.md, and tests/unit/opsData.test.js. |
| A4     | Skill normalisation                                        | Done    | 2026-11-23 | feat(ai): skill normalisation. Built src/config/skillAliases.json (64 skills with aliases), src/services/skillNormalizer.js (exact, alias, fuzzy Levenshtein, and optional LLM fallback), hooked into scopeCardBuilderService, POST /api/skills/normalize endpoint, eval/datasets/skills.json, and tests/unit/skillNormalizer.test.js. |
| A5     | Semantic retrieval upgrade                                 | Done    | 2026-11-23 | feat(ai): hybrid semantic retrieval. Built src/services/retrieval/ (KeywordRetriever, HybridRetriever with 0.6 semantic / 0.4 keyword weighting and fallback), scripts/buildEmbeddings.mjs (npm run embed:faq), src/knowledge/faq.vectors.json, and tests/unit/retrieval.test.js. |
| FIX    | Round 14 review fixes                                      | Done    | 2026-11-23 | fix(ops/ai/skills/eval/docs): resolved backup json fallback path & restore drill, wired chatbot through retriever interface with keyword default, authenticated & rate-limited skill normalize endpoint, updated API & authz docs, added Migration to schema contract, enforced live eval sample cap & gateway routing, added ai-report integration test with mock origin disclosure, and documented new env variables. |






## Decisions

- Validated all 18 environment variables with Zod in `src/config/env.js`, failing fast with formatted issue listings and exporting a frozen config.
- Implemented `pino-http` with strict header and body credential redactions (cookies, authorization headers, passwords, tokens).
- Built Asia/Kolkata (IST) time utilities with an injectable clock supporting millisecond-precise tests without mocking Date globals.
- Centralized error response mapping into `{ success: false, error: { code, message, details? } }`, stripping stack traces in production.
- Exported `createApp()` factory from `src/app.js` to enable supertest integration testing without binding network sockets.
- Exported `registerListeners()` from `src/services/listeners/index.js` to allow downstream features to register event handlers without modifying core app setup.
- Configured security baseline (`src/middleware/security.js`): Helmet with strict headers, disabled `x-powered-by`, configurable `trust proxy` via `TRUST_PROXY`, strict CORS origin allowlist with `credentials: true` forbidding wildcard `*`, and `express-mongo-sanitize` scrubbing injection operators.
- Created rate limiting module (`src/middleware/rateLimit.js`): `globalLimiter` (300 req / 15 min by default) applied on `/api`, `authLimiter` factory (10 req / 15 min by default), and `aiLimiter` factory (20 req / hour keyed by user id with IP fallback), returning standard `RATE_LIMITED` 429 error envelopes.
- Created cookie utility (`src/utils/cookies.js`) for standard auth cookie options (`httpOnly: true`, `secure: true` in production, `sameSite` lax in dev, and `maxAge` parsed from `JWT_EXPIRES_IN`).
- Designed User model (`src/models/User.js`) with `passwordHash` hidden by default (`select: false`), lowercase and trimmed unique email, role enum (`student`, `requester`, `moderator`), `tokenVersion`, `suspended`, `hidden`, and `premiumUntil`.
- Implemented dummy hash comparison on non-existent email logins to eliminate timing discrepancy attacks and return identical `401 INVALID_CREDENTIALS` error envelopes.
- Restricted public registration strictly to `student` and `requester` roles, guarding `moderator` creation to `scripts/seedModerator.js`.
- Restricted JWT payload to `{ sub, role, tokenVersion }` only; premium status is strictly computed dynamically from the database (`isPremium()`).
- Implemented `authenticate`, `optionalAuth`, and `requireRole` middleware with cookie and Bearer header token resolution, checking `tokenVersion` and `suspended` status.
- Designed `Organisation` model (`src/models/Organisation.js`) with unique `ownerId`, type enum (`department`, `club`, `ngo`, `other`), max 600 character `description`, contact email, validated optional `website`, status enum (`pending`, `verified`, `rejected`), moderation fields (`verifiedBy`, `verifiedAt`, `rejectionReason`), and rating aggregates.
- Built append-only `AuditLog` model (`src/models/AuditLog.js`) and `auditService.record()` enforcing immutability against mutations and deletions via Mongoose middleware.
- Implemented requester organisation management endpoints (`POST /api/orgs`, `GET /api/orgs/me`, `PUT /api/orgs/me`), restricting creation to one per requester (409 on duplicate), resetting rejected organisations to pending upon edit, and locking down editable fields on verified organisations strictly to `description` and `website`.
- Implemented moderator review endpoints (`GET /api/admin/orgs?status=`, `PATCH /api/admin/orgs/:id/verify`) requiring reasons on rejection, preventing self-verification, writing audit log entries, and emitting `org.verified` and `org.rejected` events.
- Created `requireVerifiedOrg` middleware (`src/middleware/requireVerifiedOrg.js`) attaching verified organisation to `req.organisation` and `req.org` and returning `403 ORG_NOT_VERIFIED` for missing or unverified organisations.
- Centralized all economy rewards, costs, and limits in `src/config/economy.js` with frozen `ECONOMY` object from `docs/CONTEXT.md`.
- Implemented append-only `CoinLedger` model (`src/models/CoinLedger.js`) with unique compound index on `(userId, reason, refId)` for idempotency and index on `(userId, createdAt desc)`.
- Added cached `coinBalance` non-negative integer on `User` model, updated strictly by `ledgerService`.
- Built `ledgerService` with all mutations (`earn`, `spend`, `hold`, `release`, `forfeit`) inside Mongoose transactions using `withTransaction` for automated WriteConflict retries.
- Enforced parallel spend overdraw protection via atomic conditional query `{ _id: userId, coinBalance: { $gte: amount } }`, returning `409 INSUFFICIENT_COINS` on insufficient funds.
- Designed `hold`, `release`, and `forfeit` mechanisms: `hold` docks coins; `release` restores them exactly once; `forfeit` zeroes out the hold without refunding and blocks future release with `409 HOLD_ALREADY_SETTLED`.
- Implemented IST daily earning cap (40 coins) with injectable clock boundaries (`istDayBoundaries`), skipping excess earnings and allowing exempt bonuses (`capped: false`).
- Created `services/listeners/ledgerListeners.js` to automatically and idempotently award 100 signup coins to newly registered students on `user.registered`.
- Built authenticated wallet endpoints (`GET /api/wallet` returning balance and 10 latest entries; `GET /api/wallet/history?page&limit` with pagination and Zod query validation).
- Emitted `coin.changed` domain event `{ userId, delta, reason }` after every successful ledger transaction commit.
- Implemented `reconcile(userId)` to verify parity between cached `User.coinBalance` and total ledger entries.
- Created controlled skill vocabulary (`src/config/skills.js`) with 64 curated skills across 8 core categories (`design`, `web`, `data`, `writing`, `research`, `communication`, `sustainability`, `video`) and search/validation utilities.
- Implemented `StudentProfile` model (`src/models/StudentProfile.js`) with unique `userId`, bio capped at 500 characters, skills array capped at 15 items with level range 1-5, vocabulary slug validation, duplicate rejection, links capped at 5 with http/https validation, weekly hours (0-40), interests (max 10), and SDG interests (1-17).
- Registered event bus listener on `user.registered` in `src/services/listeners/profileListeners.js` to automatically and idempotently provision default student profiles upon student account registration.
- Implemented profile completeness check (bio >= 30 chars, >= 3 skills, weeklyHours > 0, >= 1 link) setting `profileCompletedAwarded: true` and emitting `profile.completed` domain event exactly once.
- Stored student privacy toggle `hidden` on the `User` model and `passportVisible` on `StudentProfile`, editable via `PATCH /api/students/me/visibility`.
- Built `GET /api/students/:id` returning public profile view (stripping email) and enforcing privacy: hidden profiles return 404 to unauthenticated and third-party viewers, while allowing access to owner and moderators.
- Emitted `profile.viewed` event with `{ studentId, viewerId, viewerRole, source: 'direct' }` on every successful view by viewers other than the student owner.
- Implemented `/api/health` (liveness) and `/api/health/ready` (readiness) checking database ping via `db.command({ ping: 1 })`, placeholder job status `{ status: 'not configured' }` (pending Prompt 18), and LLM provider configuration, returning standard `503 SERVICE_UNAVAILABLE` when dependencies are offline.
- Filtered health endpoints from HTTP auto-logging in Pino to keep logs clean during automated uptime monitoring, while maintaining request ID tracing across application requests.
- Built graceful shutdown handler in `src/server.js` on `SIGTERM` / `SIGINT` closing the HTTP server and disconnecting the Mongoose database with an unref'd safety timeout.
- Implemented production safety checks at startup in `src/config/productionChecks.js`: failing fast if `JWT_SECRET` is shorter than 32 characters, if `CLIENT_ORIGIN` is not HTTPS, or if cookies are not secure in production; emitting a non-fatal warning if `LLM_PROVIDER` is `mock`.
- Configured GitHub Actions CI workflow (`.github/workflows/ci.yml`) triggering on pushes and pull requests across all branches with Node 20, dependency caching, npm ci, eslint, and Jest test execution with coverage.
- Created `render.yaml` Blueprint for Render web service deployment and production-ready alpine `Dockerfile` using non-root `node` user and container healthcheck.
- Authored `docs/DEPLOY.md` detailing Atlas cluster creation, DB user privileges, IP allowlists, backups, Render configuration, environment variable tables, moderator seeding, rollback procedures, and Vercel CORS/cross-origin cookie configuration, including free-tier sleep warnings.
- Replaced fixed timeouts in `tests/integration/ledger.test.js` event listener tests with polling `waitFor` (checking every 50ms with a 3s timeout) to eliminate race conditions under parallel test execution.
- Designed `Project` model (`src/models/Project.js`) with `orgId`, `createdBy`, `status` (`Draft|Published|Assigned|Submitted|Revision|Accepted|Closed`), `scopeCard`, and indexes on `status`, `orgId`, `'scopeCard.dueDate'`, and `{ status: 1, publishedAt: -1 }`.
- Created centralized state machine (`src/services/projectStateMachine.js`) exporting transition table and `transition(project, toStatus, actor)`, enforcing transitions from Draft through Closed and throwing `409 ILLEGAL_TRANSITION` on illegal moves.
- Created Zod validation schemas (`src/validators/projectValidators.js`): `draftProjectSchema` allowing partial cards, `strictPublishSchema` requiring complete Scope Clarity Cards with `dueDate` >= 2 days in the future, and `updatePublishedProjectSchema` locking down edits on published projects strictly to `summary`, `deliverable`, and `acceptanceCriteria`.
- Built project management endpoints (`POST /api/projects`, `PUT /api/projects/:id`, `POST /api/projects/:id/publish`, `DELETE /api/projects/:id`, `GET /api/projects/:id`) with verified organisation requirement, organisation-based ownership checks, client-sent status protection, and publication event emission (`project.published`).
- Implemented task search, filtering, and pagination (`GET /api/projects`) powered by `src/services/projectSearchService.js` and `src/services/visibility.js` (`buildVisibilityFilter`), with MongoDB text index (weights 3, 2, 1) and compound indexes (`(status, scopeCard.compensation, scopeCard.dueDate)`, `(status, publishedAt desc)`), strict regex escaping, text relevance scoring, summary-only projections preventing applicant/draft leakage, and single-query batch organisation lookups without N+1.

- Implemented student applications and atomic assignment: Application model with unique (projectId, studentId) compound index, applyGuards sequential pipeline, student application endpoint (POST /api/projects/:id/apply) validating profile existence, task visibility, future dueDate, and disallowing self/duplicate applications. Built atomic SELECT in MongoDB transaction using conditional update findOneAndUpdate({ _id: projectId, status: 'Published' }) to Assigned, rejecting all other applied applicants, and emitting application.selected, project.assigned, and application.rejected events.

- Implemented in-app notification system: Notification model with compound index (userId, readAt, createdAt desc) and configurable TTL retention index (NOTIFICATION_RETENTION_DAYS, default 60), fail-safe notificationService.notify() that never throws into callers, centralized non-sensitive message templates in config/messages.js, domain event listeners (application.created, project.assigned, application.rejected, org.verified, org.rejected) plus placeholders for future prompts, and authenticated endpoints for notifications listing, unread count, read-all, and strictly owned mark-read (cross-user access returns 404).

- Implemented work submission, revision requests, and acceptance: Submission model with unique (projectId, revisionNo) compound index and validated 1-5 http/https links, endpoints for student submission (/api/projects/:id/submit), submission history listing, and owner requester review (/api/submissions/:id). Enforced scopeCard.revisionLimit boundary (409 REVISION_LIMIT_REACHED), state machine transitions between Assigned/Revision and Submitted/Accepted, and automated StudentProfile stats updating (tasksCompleted and onTimeRate calculation). Wired real in-app notification dispatch on submission.created, revision.requested, and submission.accepted.

- Implemented two-way blind feedback and ratings: Feedback model with unique (projectId, fromUserId) compound index, role-specific rating dimensions (student reviewing requester: clarity, responsiveness, fairness; requester reviewing student: quality, communication, timeliness), 1-5 integer ratings with single-decimal overall average, controlled feedback tags, 7-day timed reveal window (createdAt of first review + 7 days), immediate reveal upon mutual submission closing project via state machine, O(1) running average updates on StudentProfile and Organisation (no full re-scans), and blind /api/projects/:id/feedback endpoints strictly preventing counterpart leaks before reveal.

- Implemented reports, moderation, and audit tools:
  - Designed `Report` model (`src/models/Report.js`) with `reporterId`, `targetType` (`project|user|feedback|organisation`), `targetId`, `reason` (`spam|unsafe|misleading|harassment|other`), `details` (max 500 chars), `status` (`open|actioned|dismissed`), `actionBy`, `actionNote`, `actionAt`, and `createdAt`. Enforced uniqueness on `(reporterId, targetType, targetId)` strictly for open reports via partial unique index.

- Implemented Premium Pass Engine (Prompt 20):
  - Defined centralized feature registry in `src/config/premiumFeatures.js` listing all 10 premium features and 7d (60 coins) and 30d (150 coins) plans from `config/economy.js`.
  - Built `src/services/premiumService.js` with `isPremium(user, clock)` reading strictly from DB `premiumUntil` with injectable clock, and `purchasePass(userId, plan, idempotencyKey, clock)` executing coin spend (`ledgerService.spend`) and pass extension in a single Mongoose transaction.
  - Implemented strict idempotency on `purchasePass`: replaying with the same `idempotencyKey` does not charge coins again or extend pass twice.
  - Created `src/middleware/requirePremium.js` blocking users without active pass with `403 PREMIUM_REQUIRED` and details `{ feature, plans }`, while moderators bypass the gate.
  - Built endpoints `GET /api/premium/pricing` (public), `GET /api/premium/status` (authenticated), and `POST /api/premium/purchase` (requiring `Idempotency-Key` header, returning `409 INSUFFICIENT_COINS` on insufficient funds).

- Implemented LLM Gateway with Monitoring (Prompt 21):
  - Built centralized gateway `services/llm/llmClient.js` with `generate({ task, system, messages, maxTokens, json, userId, cacheable, promptVersion })`.
  - Created small, fetch-based provider adapters in `services/llm/providers/` (`gemini.js`, `openai.js`, `claude.js`, `mock.js`) selected by `LLM_PROVIDER` and `LLM_MODEL`, defaulting to deterministic `mock.js` in tests or when no key is set.
  - Built reliability protections: 15-second timeout, up to 2 retries with exponential backoff on HTTP 429 and 5xx errors, and circuit breaker tripping after 5 consecutive failures for 60 seconds, normalizing errors to `503 AI_UNAVAILABLE` so callers fall back cleanly.
  - Implemented `models/LlmUsage.js` with 180-day TTL index recording every call (userId, task, provider, model, tokens, latency, status, cached, promptHash, cost).
  - Enforced per-user daily request cap (`AI_DAILY_CAP`, default 30) returning `429 AI_QUOTA` and monthly budget tracking (`AI_BUDGET_INR_MONTHLY` with `config/llmPricing.js`): warning at 80%, refusal of non-essential tasks at 100% while allowing chatbot FAQ fallback.
  - Implemented 500-entry 1-hour in-memory LRU cache (`services/llm/llmCache.js`) for cacheable tasks keyed by SHA-256 prompt hash.
  - Built `utils/promptSafety.js` (`wrapUserText`, `truncateInput`, `hashPrompt`) and prompt templates in `src/prompts/` exporting `{ version, build }`.
  - Created moderator endpoint `GET /api/admin/llm-usage` aggregating calls, tokens, estimated cost, failure rates, and fallback rates by day and by task.

- Implemented Coin Stake for Paid Tasks (Prompt 25):
  - Registered `paidTaskStakeGuard` in `src/services/stakeService.js` via `applyGuards` registry; holds 30 coins (`ECONOMY.PAID_WORK_STAKE`) inside the same Mongoose transaction as the application insert.
  - If the student's coin balance is insufficient, `ledgerService.hold` throws `409 INSUFFICIENT_COINS`, aborting the transaction so zero applications are created in the database.
  - Volunteer tasks require 0 coins and leave balances untouched.
  - Built `src/services/listeners/stakeListeners.js` releasing the hold on `application.rejected`, `application.withdrawn`, and `submission.accepted`, and forfeiting the hold on `assignment.ghosted`, strictly idempotent via `CoinLedger`.
  - Enforced withdrawal block after selection on paid tasks (`409 WITHDRAW_BLOCKED`) directing students to contact the requester.
  - Added student in-app notifications on stake release and forfeiture.
  - Implemented authenticated `GET /api/stakes/me` listing active, released, and forfeited stakes with summary counts.
- Round 8 review fixes: postman, env example, test timeout
  - Built `POST /api/reports` for authenticated users with `reportLimiter` (20 req / 15 min), preventing users from reporting themselves or content they own (own user ID, project, organisation, or feedback), and preventing duplicate open reports.
  - Implemented moderator review endpoints (`GET /api/admin/reports?status&page`, `PATCH /api/admin/reports/:id`) guarded by `requireRole('moderator')`. Supported actions: `dismiss` (marks dismissed), `remove_content` (sets `Project.removed = true` and closes project when transition to `Closed` is legal), `suspend_user` (sets `User.suspended = true`, increments `tokenVersion`, and prevents suspending fellow moderators), and `warn` (dispatches in-app warning notification). Every action writes an append-only audit log entry and notifies the reporter of the outcome.
  - Implemented moderator audit log listing (`GET /api/admin/audit?page`) with pagination sorted by newest first, and platform statistics (`GET /api/admin/stats`) returning users by role, organisations by status, projects by status, and open reports.

- Implemented streak tracking, calendar engine, and coin earning rules:
  - Designed `ActivityDay` model (`src/models/ActivityDay.js`) with compound unique index on `(userId, date)` (YYYY-MM-DD in IST), action log array, action count, and `freezeUsed` flag.
  - Built `activityService` (`src/services/activityService.js`):
    - `log(userId, action, now)`: Idempotently upserts daily activity record, increments action count, appends action type, and emits `activity.logged` domain event.
    - `getStreak(userId, now)`: Computes consecutive IST active days for `current` streak (counting streak alive from yesterday when inactive today), historical `longest` streak across month/year boundaries, and `activeToday` flag, treating days with `freezeUsed: true` as active for streak continuity.
    - `getMonth(userId, month, now)`: Generates complete month calendar with IST day-by-day active flags, action counts, and freeze usage.
  - Registered `activityListeners` (`src/services/listeners/activityListeners.js`) listening on `application.created`, `submission.created`, `feedback.submitted`, `submission.accepted` (student), and `profile.completed` to automatically log user activity.
  - Registered `earningListeners` (`src/services/listeners/earningListeners.js`) executing idempotent coin rewards through `ledgerService`:
    - `profile.completed`: +10 coins (`reason: 'profile_complete'`, `refId: userId`, `capped: false`).
    - `submission.accepted`: +20 coins to student (`reason: 'task_accepted'`, `refId: projectId`, `capped: true`), and +15 coins once per user lifetime for first accepted task (`reason: 'first_task'`, `refId: userId`, `capped: false`).
    - `feedback.revealed`: +5 coins to user who received overall rating >= 4 (`reason: 'feedback_good'`, `refId: feedbackId`, `capped: true`).
    - Streak milestone rewards (7-day +10, 30-day +50) are explicitly deferred to Prompt 29.
  - Built authenticated streak endpoints: `GET /api/streak` returning `{ current, longest, activeToday }` and `GET /api/streak/calendar?month=YYYY-MM` with query validation returning month calendar.

- Implemented scheduled background jobs framework and core jobs:
  - Designed `JobRun` model (`src/models/JobRun.js`) with compound unique index on `(name, key)` enabling cross-instance cluster safety and duplicate execution prevention.
  - Built `jobs/index.js` scheduler running `node-cron` with timezone `Asia/Kolkata`, gated by `ENABLE_JOBS` (disabled by default in development `.env`).
  - Built `runOnce(jobName, now, options)` runner with deterministic deduplication keys (hourly in IST for `feedbackReveal`, daily in IST for `deadlineReminders` and `ghostCheck`, weekly in IST for `draftCleanup`), catching exceptions, logging start/finish, recording errors to `jobruns` without throwing out, and skipping repeated runs for the same key.
  - Implemented 4 core jobs:
    - `feedbackReveal`: hourly, calls `feedbackService.revealDueFeedback`.
    - `deadlineReminders`: daily 09:00, sends in-app deadline notification to assigned students on tasks due within 48 hours, tracked once per task via `Project.deadlineReminderSent`.
    - `ghostCheck`: daily 00:30, scans tasks in `Assigned` status where `dueDate` is >3 days past and no submission exists, atomically sets `project.ghostFlagged: true` once, emits `assignment.ghosted`, and notifies both student and requester.
    - `draftCleanup`: weekly, deletes stale `Draft` projects untouched for 60+ days.
  - Added CLI runner script (`scripts/runJob.js`) and documented manual execution commands and jobs architecture in `docs/API.md`.

- Implemented rule-based, explainable skill match engine and match preview:
  - Created centralized configuration (`src/config/match.js` and `config/match.js`): weights (skill `0.50`, availability `0.15`, reliability `0.15`, interest `0.10`, activity `0.10`), neutral reliability `60` (< 3 ratings), neutral interest `50` (unset preferences).
  - Built pure deterministic scoring function `scoreMatch({ profile, project, activeDaysLast30, now })` in `src/services/matchService.js`:
    - Strict purity: zero `await`, zero database or network calls, and strictly zero demographic/protected attributes (`college`, `gender`, `year`, `caste`, `grades`).
    - Skill: coverage scaled by proficiency levels with cap at 1.0 when student level exceeds requirement, returning structured matched and missing skills with levels.
    - Availability: 100 when weeklyHours covers effort spread over weeks remaining (minimum 1 week); 0 if deadline has passed.
    - Reliability: average rating scaled to 100 combined with onTimeRate, defaulting to 60 for new students (< 3 ratings).
    - Interest: overlap between student's stated interests / SDGs and project targets; 50 neutral when unset.
    - Activity: `(activeDaysLast30 / 30) * 100` clamped to [0, 30].
    - Reasons: human-readable templates (never LLM) sorted by impact, allowing `toPreview` to return `{ total, reason }` naming real matched and missing skills.
  - Built student match query endpoints in `src/services/matchQueryService.js` and `src/controllers/projectController.js`:
    - `GET /api/projects/matches`: returns top 3 visible Published tasks the student has not applied to, selected from latest 200 tasks sharing at least one skill, formatted as match preview plus task summary with batch organisation lookup.
    - `GET /api/projects/:id/match`: returns single task preview for authenticated student.


- Implemented Impact Passport and PDF export from verified work only:
  - Designed `src/services/passportService.js`:
    - `build(userId)`: queries `Accepted` and `Closed` tasks assigned to the student (ignores `Draft`, `Published`, `Assigned`, `Submitted`, `Revision`, and removed tasks).
    - Single-query batch organisation lookup eliminating N+1 queries.
    - Strict blind feedback concealment: unrevealed feedback (`revealedAt: null`) is completely omitted (`ratingReceived` is undefined, comments/IDs absent).
    - Computed summary totals `{ tasks, hours, greenTasks }`, running average rating (rounded to 1 decimal place, or null if no revealed reviews), and explicit `hoursBasis: 'estimated_from_scope_card'`.
    - Computed badges: `first_task` (>= 1 task), `five_tasks` (>= 5 tasks), `green_task` (>= 1 green task), `streak_7` (longest/current >= 7), `streak_30` (longest/current >= 30), and `five_star` (revealed rating == 5 or averageRating == 5).
    - Strict privacy protection: student email, phone, and all other user IDs (requester, createdBy, assignedTo) are never included.
  - Implemented access control rules on `GET /api/passport/:userId` and `GET /api/passport/:userId/pdf`:
    - Hidden profiles (`User.hidden = true`) and unshared passports (`StudentProfile.passportVisible = false`) return 404 to all third-party visitors and anonymous requests ("Hidden profiles never produce a public passport").
    - Profile owner and moderators always have access.
  - Built single-page PDF generation via `pdfkit` at `GET /api/passport/:userId/pdf` (and `/api/passport/me/pdf`):
    - Professional layout with student details, summary totals, badges, verified skills, and completed task table with row limit ensuring single-page constraint.
    - Mandatory disclaimer footer: `* Note: Effort hours are estimates from the task cards and that the platform does not guarantee skill levels.`
  - Endpoints created: `GET /api/passport/me`, `GET /api/passport/me/pdf`, `GET /api/passport/:userId`, `GET /api/passport/:userId/pdf`.
  - Comprehensive unit and integration test coverage across full access matrix (owner, other student, requester, moderator, anonymous for both visible and hidden profiles), badge rules, unrevealed feedback absence, totals, and PDF content.
- Implemented dashboard aggregate endpoints (Prompt 15):
  - Designed `dashboardService` with parallel `Promise.all` execution of independent lean queries and MongoDB aggregations (`$lookup`) guaranteeing O(1) constant query counts as task/application/feedback volume grows.
  - Added query optimization compound indexes on `Project` (`{ assignedTo: 1, status: 1, 'scopeCard.dueDate': 1 }`, `{ createdBy: 1, status: 1 }`), `Application` (`{ studentId: 1, createdAt: -1 }`), and `Feedback` (`{ toUserId: 1, revealedAt: 1, createdAt: -1 }`).
  - Built `GET /api/dashboard/student`: returns wallet balance, streak (`{ current, longest, activeToday }`), active tasks (`Assigned`, `Submitted`, `Revision`), recent applications (latest 10 with status and task title), upcoming deadlines (due within 7 days), unread notifications count, recent feedback (latest 3 revealed), and feedback to give (accepted tasks where student hasn't reviewed yet).
  - Built `GET /api/dashboard/requester`: returns task counts across all statuses (defaulting to 0), published tasks with applicant count for each, review queue (`Submitted` tasks with latest submission id), feedback to give (`Accepted` tasks without requester feedback), and organisation status and rating.
  - Enforced strict tenant isolation preventing any cross-user data leakage and role restrictions via `requireRole('student')` and `requireRole('requester')`.
- Implemented transactional email service (Prompt 36):
  - Built `src/services/emailService.js` with provider adapters: `console` (logs without raw PII, used in dev/tests) and `smtp` (Nodemailer via `SMTP_URL`), supporting injectable custom adapter for tests.
  - Fail-safe delivery: `send({ to, template, data, user, isEssential })` never throws into caller; implements up to 3 retries with exponential backoff and records all outcomes to `EmailLog`.
  - Created `src/models/EmailLog.js` with anonymized recipient addresses (`hashEmail`), attempts counter, status (`sent`, `failed`, `skipped`), and 90-day TTL index.
  - Created templates in `src/templates/email/` (`org_verified`, `org_rejected`, `password_reset`, `task_assigned`, `deadline_reminder`) with strict HTML escaping across all parameters.
  - Added `User.emailNotifications` (default true) and honoured it for non-essential emails while strictly guaranteeing delivery for essential password recovery.
  - Registered `emailListeners` for `org.verified`, `org.rejected`, and `project.assigned` events, and added deadline reminder email dispatch to `deadlineRemindersJob`.
- Implemented forgot-password and reset-password account recovery (Prompt 37):
  - Designed `ResetToken` model (`src/models/ResetToken.js`) storing `userId`, `tokenHash` (SHA-256), `expiresAt` with TTL index (30-minute validity), and `usedAt`. Raw tokens are never logged or stored in the database.
  - Built `POST /api/auth/forgot-password` protected by `authLimiter`: always returns 202 Accepted with identical generic message for known and unknown accounts, running comparable cryptographic calculations for non-existent emails to prevent timing discrepancy attacks.
  - Dispatches `password_reset` email linking to `${CLIENT_ORIGIN}/reset-password?token=${rawToken}` marked as essential to bypass user notification opt-out.
  - Built `POST /api/auth/reset-password`: validates password strength rule (>= 8 chars, >= 1 letter, >= 1 number), validates single-use unexpired token by hash, sets bcrypt cost 12 password hash, marks token used, deletes all other reset tokens for the user, and increments `User.tokenVersion` to invalidate all prior sessions.
- Implemented server-side CAPTCHA verification middleware (Prompt 38):
  - Created `src/middleware/verifyCaptcha.js` supporting provider adapters: `off`/`mock` (passthrough for dev/test), `turnstile` (Cloudflare Turnstile), and `recaptcha` (Google reCAPTCHA).
  - Applied to public abuse-prone endpoints: `POST /api/auth/register` (before handler) and `POST /api/auth/forgot-password` (after rate limiter and before handler).
  - Enforced server-side secret management with 5-second verification timeout (`AbortSignal.timeout(5000)`).
  - Enforced fail-closed security policy in production mode where provider timeouts or outages reject with `400 CAPTCHA_FAILED` and log the outage.
- Completed Core Freeze Checkpoint (Prompt 19):
  - Created end-to-end user journey test (`tests/e2e/coreFlow.test.js`) verifying the complete lifecycle via Supertest: moderator seed & approval, requester organisation setup, task draft & publication, applications from multiple students, atomic assignment with counterpart rejection, work submission, revision request, resubmission, acceptance, blind two-way feedback, mutual reveal & automatic closure, coin rewards (+100 signup, +10 profile, +20 accepted, +15 first task, +5 high rating), streak activity, tenant-isolated notifications, dashboard numbers, and verified impact passport data and PDF generation.
  - Implemented idempotent database seeder (`scripts/seed.js`) generating demo data prefixed with `[SAMPLE]` (1 moderator, 2 organisations, 6 students with complete profiles, and 12 tasks across Draft, Published, Assigned, Submitted, Revision, Accepted, and Closed states with associated submissions, feedback, and applications). Added verification test in `tests/unit/seed.test.js`.
  - Authored comprehensive Postman collection (`docs/postman/skillbridge.postman_collection.json`) and local environment (`docs/postman/skillbridge.postman_environment.json`) covering 55 requests across 16 feature modules with automated status and envelope assertion test scripts.
  - Completed `docs/API.md` with strictly sequential numbering (1 to 53) and consistent request/response/error contracts across all platform endpoints.
  - Authored `docs/CORE_FREEZE_REPORT.md` documenting all 53 endpoints, 42 test suites / 468 passed tests, coverage summary (>70% across all services and listeners, averaging 86.73% statements / 87.53% lines), pre-architected premium hooks (`applyGuards`, `buildVisibilityFilter`, `profile.viewed`, `assignment.ghosted`), and npm audit findings.
  - Bug fixes identified and resolved:
    - Fixed typo in `src/services/listeners/notificationListeners.js` line 225 where notification `link` for `feedback.revealed` was set to regex literal `/projects/` instead of template string `` `/projects/${payload.projectId}` ``.
    - Replaced fixed timeouts in `tests/unit/earningListeners.test.js` with polling `waitFor` helpers to eliminate intermittent race conditions under high CPU load and test coverage runs.
    - Added safe null-check on `mongoReplSet` in `tests/integration/passwordReset.test.js` `afterAll` hook to prevent unhandled TypeError if connection is interrupted.
    - Core freeze checkpoint fixes: enforced production environment guard in `scripts/seed.js` with refusal unit test in `tests/unit/seed.test.js`, documented exact source line numbers for the 4 premium hooks in `docs/CORE_FREEZE_REPORT.md`, and split `GET /api/passport/me/pdf` into Section 51 of `docs/API.md` for complete 1-to-1 matching across all 54 mounted routes.
- Requesters have no coins in the current plan, so the AI Scope Card Builder (Prompt 28, POST /api/ai/scope-card) is available to requesters with a verified organisation without a premium pass. The team may change it later.
- Implemented Skill Gap Roadmap (Prompt 32):
  - Created `services/roadmapService.js` with pure deterministic `gapAnalysis(profile, openTasks)` comparing student skills against visible Published tasks, ranking by demand count descending, tie-breaking by skill name, capping at top 5 gaps, and attaching up to 3 stepping-stone tasks (required level <= student level + 1).
  - Built `src/prompts/roadmap.v1.js` instructing the LLM gateway to draft an encouraging 3-sentence summary mentioning only the computed gaps.
  - Implemented strict skill guard (`validateSummarySkills`) scanning against controlled vocabulary `SKILLS` and rejecting any unapproved skills, falling back to a deterministic 3-sentence template summary.
  - Built `POST /api/ai/roadmap` protected by `authenticate`, `requireRole('student')`, `requirePremium('roadmap')`, and `aiLimiter`.
  - Excluded invisible tasks (Draft, Closed, removed: true) from openTasks and stepTasks.
- Implemented Resume and LinkedIn Generator (Prompt 33):
  - Created `services/resumeService.js` building structured facts from verified Impact Passport data (`passportService.build`): skills, completed task titles, unique organisations, estimated hours, task count, and badges.
  - Enforced 409 NO_VERIFIED_WORK with helpful message when student has zero completed tasks.
  - Built deterministic base templates: bullet points for style `'resume'`, short cohesive paragraph for style `'linkedin'`.
  - Implemented strict fact guard (`validateGuard`) verifying that every number, organisation name, and skill in the polished draft appears in the verified facts list; otherwise discards polish and returns the deterministic template draft.
  - Built `POST /api/ai/resume` protected by `authenticate`, `requireRole('student')`, `requirePremium('resume')`, and `aiLimiter`.
- Implemented Profile Views and Insights (Prompt 24):
  - Designed `ProfileView` model (`src/models/ProfileView.js`) with 30-day TTL index from `config/retention.js` and unique compound index on `(studentId, viewerOrgId, day)` deduplicating views from the same organisation per IST day.
  - Created event listener `profileViewListeners.js` on `profile.viewed`: records views strictly when viewer is a requester with a verified organisation and student is not hidden.
  - Updated `GET /api/students/:id` to accept optional validated query parameter `source` (`search|direct|application`, default `direct`).
  - Built endpoints: `GET /api/insights/profile-views/summary` (students only, returning count7d, count30d, and lock status), `GET /api/insights/profile-views` (students only, gated by `requirePremium('profile_views')`, returning paginated organisationName, viewedAt, source without exposing viewer personal account), and `GET /api/privacy/disclosures` (public transparency text).
- Implemented Streak Freeze and Milestone Coins (Prompt 29):
  - DECISION RECORDED: The plan's earning table gives 7-day (+10 coins) and 30-day (+50 coins) streak milestone awards to all users, while streak freeze is gated strictly to premium users (`requirePremium('streak_freeze')`). This is recorded for the team to confirm.
  - Built `POST /api/streak/freeze`: allows freezing one missed IST day (yesterday or day before) if streak prior to that day was at least 3 days and no freeze was used in the current calendar month (`409 FREEZE_LIMIT`). Sets `ActivityDay.freezeUsed = true` without creating fake activity counts.
  - Milestone coins in `activityService.log`: when a streak extends to exactly 7 or 30 days, awards coins via `ledgerService.earn` with `refId` set to the streak start date (`capped: false`). Idempotent per streak; broken streaks restarting with a new start date can earn again.
  - Updated `GET /api/streak`: returns `freezeAvailable` (boolean) and `nextMilestone` (7, 30, or null) alongside `current`, `longest`, and `activeToday`.
- Implemented Weekly Application Boost (Prompt 26):
  - Created `BoostUsage` model with compound unique index on `(userId, weekKey)` tracking IST ISO week boosts.
  - Built `POST /api/applications/:id/boost`: applicant-only (`403 FORBIDDEN` for wrong user), application must be `applied` and project `Published`.
  - Free for active premium pass holders; non-premium students pay 10 SkillCoins (`ECONOMY.APPLICATION_BOOST_COST`) via `ledgerService.spend` with reason `'app_boost'`.
  - Atomically charged and boosted in one transaction, marking `Application.boosted = true`. Second boost in same week blocked with `409 BOOST_LIMIT`.
  - Verified applicant list ordering sorts boosted applications first, then oldest first (`createdAt: asc`).
- Implemented Early Access Window (Prompt 30):
  - In `publishProject`, set `visibleToAllAt = publishedAt + EARLY_ACCESS_HOURS` (6h from economy config) except for urgent volunteer tasks where `visibleToAllAt = publishedAt`. Supports `isUrgent` set at publish time.
  - Extended `buildVisibilityFilter(user, now)`: moderators, task owner, and premium users see every Published task; everyone else only sees tasks where `visibleToAllAt <= now` (or tasks without early access window).
  - Search (`searchProjects`), matches (`matchQueryService`), and detail (`getProjectById`) use `buildVisibilityFilter` and return computed `earlyAccess: true` alongside `visibleToAllAt` for premium viewers before the window opens.
  - Detail endpoint returns `404 PROJECT_NOT_FOUND` on direct URL access by free users before `visibleToAllAt`.
  - Registered `earlyAccessGuard` in `applyGuards` blocking non-premium students from applying before `visibleToAllAt` with `403 NOT_YET_VISIBLE`.
- Implemented Premium Personal Analytics (Prompt 31):
  - Created `services/analyticsService.js` with continuous monthly buckets in IST timezone (`Asia/Kolkata`).
  - Implemented parallel MongoDB aggregation pipelines ($match, $group, $dateToString) for completed projects (`Accepted`, `Closed`), estimated hours (`scopeCard.effortHours`), feedback ratings (`overall`), ledger transactions (`CoinLedger`), and active days (`ActivityDay`).
  - Filled empty months with zeros so charts receive continuous data.
  - Labelled hours as estimated from Scope Cards (`hoursBasis: 'estimated_from_scope_cards'`).
  - Computed all-time summary cards (`totalTasks`, `totalHours`, `averageRating`, `currentStreak`).
  - Implemented in-memory caching with 5-minute TTL and invalidation listeners on `submission.accepted` and `feedback.revealed`.
  - Built endpoint `GET /api/insights/analytics?months=6` protected by `authenticate`, `requireRole('student')`, `requirePremium('analytics')`, and `analyticsQuerySchema`.
- Implemented Saved Searches and Alerts (Prompt 34):
  - Created `SavedSearch` model (`src/models/SavedSearch.js`) with userId, name (max 50), filters, alertsEnabled (default true), lastNotifiedAt, and notifiedProjectIds array to prevent duplicate alerts.
  - Enforced maximum limit of 5 saved searches per user (`409 SAVED_SEARCH_LIMIT`).
  - Built endpoints `POST`, `GET`, `PATCH`, `DELETE /api/saved-searches` protected by `authenticate`, `requireRole('student')`, and `requirePremium('saved_searches')`.
  - Enforced strict ownership checks blocking cross-user modification or deletion (`403 FORBIDDEN`).
  - Created pure matching engine `src/services/savedSearchMatcher.js` (`matchesFilters`) implementing identical filtering semantics as MongoDB queries (q, skill, effortMin, effortMax, dueBefore, comp, green, sdg).
  - Built parity test confirming 100% agreement between `matchesFilters` and real database queries across 50 randomly generated tasks and filters.
  - Created event listener `savedSearchListeners.js` on `project.published`: queries only alert-enabled searches (`alertsEnabled: true`), verifies pass expiry (`isPremium`), checks early-access visibility, dispatches notification once per task, and updates `lastNotifiedAt`.
  - Scaling Note: Alert matching currently queries all alert-enabled saved searches (`alertsEnabled: true`) and evaluates `matchesFilters` in memory per published project. For massive scale (>100k active saved searches), this should be partitioned into a background queue (e.g., BullMQ / Cloud Tasks / PubSub) with indexed inverted index matching or distributed batch workers.
- Implemented Data Retention, Export and Account Deletion (Prompt 39):
  - Created centralized `config/retention.js` and `src/config/retention.js` defining retention numbers in days and seconds: profile views (30), chat sessions (90), notifications (60), email logs (90), LLM usage (180), and audit log (365).
  - Aligned TTL indexes across all 6 models (`ProfileView`, `ChatSession`, `Notification`, `EmailLog`, `LlmUsage`, `AuditLog`) to read directly from `RETENTION`.
  - Added startup verification check `checkRetentionIndexes(logger)` in `src/server.js` validating schema indexes against configuration and warning on discrepancies.
  - Implemented public `GET /api/privacy/retention` returning days and plain-language policies for front-end Privacy Policy display.
  - Implemented authenticated `GET /api/privacy/export` returning caller's profile, applications, submissions, written feedback, ledger entries, notifications, and saved searches, strictly segregated from other users' private data.
  - Implemented authenticated `POST /api/privacy/delete-account` requiring re-authentication via password and explicit `confirm: 'DELETE'`.
  - Guarded account deletion with `409 ACTIVE_WORK` if student or requester has tasks in `Assigned`, `Submitted`, or `Revision` states.
  - On deletion: anonymized user credentials (`name: 'Deleted user'`, `email: 'deleted-<id>@invalid'`, scrambled password, incremented `tokenVersion`, cleared cookies), permanently purged personal collections (`StudentProfile`, `ProfileView`, `ChatSession`, `Notification`, `SavedSearch`), and strictly preserved ledger rows and completed task records without personal links.
  - Appended immutable audit log record `USER_ACCOUNT_DELETED` without personal PII.
  - Authored comprehensive documentation in `docs/PRIVACY.md` and updated `docs/API.md`.
- Implemented Team Tasks (Prompt 35):
  - Allowed `scopeCard.teamSize` from 1 to 3 (default 1), preserving identical behaviour for solo tasks (`teamSize: 1`).
  - Implemented team application handling: lead applies with `teamMemberIds` (active students, non-duplicate, count equal to `teamSize - 1`, lead excluded).
  - Gated team application creation to lead with active premium pass (`requirePremium('team_tasks')` on apply path for team tasks).
  - Created team confirmation workflow via `POST /api/applications/:id/confirm` with 48-hour expiration window and lazy check auto-expiration.
  - Blocked project selection until every invited team member has confirmed (`400 TEAM_NOT_CONFIRMED`).
  - Enhanced atomic assignment: on select, `project.assignedTo` is the lead and `project.team` contains all members (`[lead, ...teamMembers]`).
  - Enforced that only the lead can submit work (`POST /api/projects/:id/submit`).
  - Extended submission acceptance: upon acceptance, `tasksCompleted` increments on `StudentProfile` for all members, and `task_accepted` (+20 coins) is paid out to every team member in `CoinLedger` alongside any first-task bonus.
  - Extended feedback schema: transitioned unique compound index to `(projectId, fromUserId, toUserId)` so requester submits one review per team member and each member reviews requester once; automated blind reveal and project closure once all expected reviews ($2 \times N$) exist or 7-day timer elapses.
  - Added in-app notifications for team invites, confirmations, and invite expirations.
  - Authored comprehensive integration test suite `tests/integration/teamTasks.test.js` verifying schema validation, lead premium gate, confirmation/expiry flows, atomic assignment, payout to all members, feedback revelation, and solo task backward compatibility.
- Completed Final Security Audit and Viva Notes (Prompt 41):
  - Built `docs/AUTHZ_MATRIX.md` cataloging all 81 routes, allowed roles, ownership verification, premium gates, and dedicated proving integration tests.
  - Conducted thorough vulnerability audit across authorization, mass assignment, NoSQL injection, client parameter tampering, unbounded queries, N+1 lookups, credential redaction, error envelopes, concurrency race conditions, and AI prompt safety.
  - Authored `docs/AUDIT_REPORT.md` documenting audit scope, category findings, remediation steps, severity matrix, and npm audit analysis.
  - Generated complete OpenAPI 3.0.3 specification in `docs/openapi.yaml` from real application routes and checked against `docs/API.md`.
  - Authored `docs/VIVA_NOTES.md` with 20 likely examiner questions and short, precise, technically accurate answers grounded in the code.
  - Remediated team task authorization gap in `submissionService.listSubmissions`, granting confirmed team members access to view project submissions.
  - Broadened project queries in `passportService.js`, `dashboardService.js`, and `analyticsService.js` to `{ $or: [{ assignedTo: userObjectId }, { team: userObjectId }] }` ensuring team members' completed tasks reflect on their impact passport, dashboard, and personal analytics.
  - Added query parameter schema validation (`listLlmUsageQuerySchema`) to `GET /api/admin/llm-usage` in `src/validators/reportValidators.js` and `src/routes/adminRoutes.js`.
  - Fixed high-severity vulnerability in `follow-redirects` via `npm audit fix` (0 high, 0 critical remain).
  - Added regression test suites in `tests/integration/teamTasks.test.js` and `tests/integration/llmGateway.test.js`.

## Known gaps

- **In-Process Cron Runner**: Background jobs (`src/jobs/index.js`) run via `node-cron` in-process. In horizontally scaled deployments with multiple container replicas, jobs should be scheduled via a dedicated worker process or distributed task queue (e.g. BullMQ / Redis) to avoid redundant job triggers, although `JobRun` deterministic keys provide database-level idempotency protection.
- **In-Memory Caching Scoping**: The LRU cache for LLM gateway queries and the 5-minute personal analytics cache reside in Node.js process memory. In multi-instance deployments, caching is local per instance rather than centrally distributed.
- **Dynamic Job Status in Readiness Probe**: `/api/health/ready` currently reports placeholder job status `{ status: 'not configured' }` rather than dynamically aggregating latest execution status from `JobRun`.
- **Saved Search Event-Driven Matching Scaling**: Alert matching on `project.published` evaluates filter criteria in-memory across all alert-enabled saved searches. For high user volumes (>100k active saved searches), matching should be offloaded to an asynchronous background worker or message queue.
- **Dedicated CLI Smoke Script (`scripts/smoke.js`)**: Deferred from earlier core freeze checkpoints; end-to-end integration and user journeys are comprehensively verified by `tests/e2e/coreFlow.test.js`.
- **Database Connection in Development**: Development execution requires a reachable MongoDB instance (or Atlas credentials populated in `.env`); test execution utilizes isolated `mongodb-memory-server` replica sets.
