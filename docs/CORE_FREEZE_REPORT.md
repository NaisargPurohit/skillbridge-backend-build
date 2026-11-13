# SkillBridge Core Freeze Report

**Date**: 2026-11-13  
**Status**: Core Mandatory Frozen (`core-freeze-v1`)  
**Commit**: `chore(core): core freeze checkpoint`  

---

## 1. Executive Summary

This report documents the formal freeze of the SkillBridge mandatory core backend platform. All foundational features, authentication, role-based access control, organisation management, task lifecycle state transitions, atomic assignments, submission and revision flows, blind two-way ratings, ledger coin economics, in-app notifications, streaks, background job scheduling, explainable skill matching, and the verified impact passport PDF export have been implemented, verified, and locked.

The full end-to-end journey has been validated via an automated end-to-end Supertest scenario (`tests/e2e/coreFlow.test.js`), and demo seed data has been packaged into an idempotent runner (`scripts/seed.js`). Complete Postman collections and environment definitions are ready for frontend handover.

---

## 2. API Endpoints Inventory

The platform exposes **54 API endpoints** under the `/api` namespace, organized into 16 functional modules:

| # | Method | Path | Auth / Role | Description |
|---|--------|------|-------------|-------------|
| 1 | `GET` | `/api/health` | Public | Liveness probe (process uptime & DB connection status) |
| 2 | `GET` | `/api/health/ready` | Public | Readiness probe (DB ping latency, background job status, LLM mode) |
| 3 | `POST` | `/api/auth/register` | Public (CAPTCHA) | Register student or requester account; emits `user.registered` |
| 4 | `POST` | `/api/auth/login` | Public (Rate Limited) | Authenticate user via email & password; issues JWT cookie |
| 5 | `POST` | `/api/auth/logout` | Public | Clears JWT authentication cookie |
| 6 | `GET` | `/api/me` | Authenticated | Retrieve authenticated user profile with computed `isPremium` status |
| 7 | `POST` | `/api/auth/forgot-password` | Public (CAPTCHA) | Request password reset email (constant-time response) |
| 8 | `POST` | `/api/auth/reset-password` | Public | Reset account password with single-use token; increments `tokenVersion` |
| 9 | `POST` | `/api/orgs` | Requester | Create requester organisation (max 1 per requester, defaults to pending) |
| 10 | `GET` | `/api/orgs/me` | Requester | Retrieve owned organisation profile |
| 11 | `PUT` | `/api/orgs/me` | Requester | Update organisation details (locks name/type once verified) |
| 12 | `GET` | `/api/admin/orgs` | Moderator | Paginated organisation review queue filtered by status |
| 13 | `PATCH` | `/api/admin/orgs/:id/verify` | Moderator | Approve or reject organisation with mandatory reason on decline |
| 14 | `GET` | `/api/wallet` | Authenticated | Current SkillCoin balance, pending holds, and 10 recent ledger entries |
| 15 | `GET` | `/api/wallet/history` | Authenticated | Paginated ledger transaction history |
| 16 | `GET` | `/api/skills` | Public | Search 64-item controlled skills vocabulary across 8 categories |
| 17 | `GET` | `/api/students/me` | Student | Retrieve own full student profile with completeness status |
| 18 | `PUT` | `/api/students/me` | Student | Update bio, vocabulary skills, weekly hours, and external links |
| 19 | `PATCH` | `/api/students/me/visibility` | Student | Toggle public search visibility (`hidden`) and public passport (`passportVisible`) |
| 20 | `GET` | `/api/students/:id` | Optional Auth | View public student profile (respects privacy, emits `profile.viewed`) |
| 21 | `POST` | `/api/projects` | Requester (Verified Org) | Create draft project with partial Scope Clarity Card |
| 22 | `GET` | `/api/projects/:id` | Authenticated | Retrieve full task details (enforces draft ownership checks) |
| 23 | `PUT` | `/api/projects/:id` | Requester (Verified Org) | Update draft or published task fields |
| 24 | `POST` | `/api/projects/:id/publish` | Requester (Verified Org) | Validate complete Scope Clarity Card and transition project to `Published` |
| 25 | `DELETE` | `/api/projects/:id` | Requester (Verified Org) | Delete unassigned draft or published project |
| 26 | `GET` | `/api/projects` | Authenticated | Search, filter, and paginate published tasks without N+1 queries |
| 27 | `GET` | `/api/projects/matches` | Student | Top 3 explainable skill matches for student profile |
| 28 | `GET` | `/api/projects/:id/match` | Student | Detailed explainable match score preview for a specific task |
| 29 | `POST` | `/api/projects/:id/apply` | Student | Apply to published task; executes `applyGuards` sequentially |
| 30 | `GET` | `/api/projects/:id/applications` | Requester (Owner) | List applicant applications sorted by boost and timestamp |
| 31 | `DELETE` | `/api/applications/:id` | Student (Applicant) | Withdraw pending application while in `applied` status |
| 32 | `PATCH` | `/api/applications/:id` | Requester (Owner) | Select applicant (atomic transaction to `Assigned`) or reject |
| 33 | `GET` | `/api/notifications` | Authenticated | Paginated in-app notifications |
| 34 | `GET` | `/api/notifications/unread-count` | Authenticated | Fast count of unread notifications |
| 35 | `PATCH` | `/api/notifications/:id/read` | Authenticated | Mark individual notification as read (tenant-isolated) |
| 36 | `POST` | `/api/notifications/read-all` | Authenticated | Mark all notifications as read for current user |
| 37 | `POST` | `/api/projects/:id/submit` | Student (Assigned) | Submit deliverable links; transitions project to `Submitted` |
| 38 | `GET` | `/api/projects/:id/submissions` | Student / Requester | View submission history for a project |
| 39 | `PATCH` | `/api/submissions/:id` | Requester (Owner) | Accept submission (rewards coins) or request revision |
| 40 | `POST` | `/api/projects/:id/feedback` | Student / Requester | Submit blind feedback with rating dimensions and controlled tags |
| 41 | `GET` | `/api/projects/:id/feedback` | Student / Requester | View feedback (conceals counterpart until mutual submission or 7 days) |
| 42 | `POST` | `/api/reports` | Authenticated | Submit report against project, user, organisation, or feedback |
| 43 | `GET` | `/api/admin/reports` | Moderator | List open/actioned reports for moderation review |
| 44 | `PATCH` | `/api/admin/reports/:id` | Moderator | Action report (`dismiss`, `remove_content`, `suspend_user`, `warn`) |
| 45 | `GET` | `/api/admin/audit` | Moderator | Paginated append-only immutable audit log |
| 46 | `GET` | `/api/admin/stats` | Moderator | Platform statistics aggregate (users by role, tasks by status, open reports) |
| 47 | `GET` | `/api/streak` | Authenticated | Current streak, longest streak, and active today status |
| 48 | `GET` | `/api/streak/calendar` | Authenticated | Day-by-day active calendar for target month in Asia/Kolkata timezone |
| 49 | `GET` | `/api/passport/me` | Student | Authenticated student's own Impact Passport data |
| 50 | `GET` | `/api/passport/me/pdf` | Student | Single-page PDF export of authenticated student's own passport |
| 51 | `GET` | `/api/passport/:userId` | Optional Auth | Public Impact Passport (404 on hidden profiles) |
| 52 | `GET` | `/api/passport/:userId/pdf` | Optional Auth | Single-page PDF export with verified work and disclaimer footer |
| 53 | `GET` | `/api/dashboard/student` | Student | Aggregated student dashboard metrics in O(1) database queries |
| 54 | `GET` | `/api/dashboard/requester` | Requester | Aggregated requester dashboard metrics and review queue |

---

## 3. Test Suite Inventory and Results

- **Total Test Suites**: 42 passed (100%)
- **Total Tests**: 469 passed (100%)
- **Failing Tests**: 0
- **Execution Time**: ~27-30s

### Breakdown:
- **E2E Test**: `tests/e2e/coreFlow.test.js` (1 comprehensive journey scenario covering complete lifecycle).
- **Integration Test Suites**: 23 suites across auth, organisation, projects, search, applications, submissions, feedback, wallet, notifications, reports, streaks, dashboards, passport, CAPTCHA, emails, and security headers.
- **Unit Test Suites**: 18 suites across models, pure scoring algorithms, state machines, guards, pagination, time utilities, production checks, and seed idempotency.

---

## 4. Service Code Coverage Summary

Target: Aim for at least **70%** coverage across all business services in `src/services/`.

| File | % Statements | % Branch | % Functions | % Lines | Status |
|------|--------------|----------|-------------|---------|--------|
| **All Services Combined** | **86.73%** | **69.13%** | **97.10%** | **87.53%** | **PASSED** |
| `activityService.js` | 86.20% | 75.00% | 75.00% | 86.58% | PASSED |
| `adminService.js` | 100.00% | 59.25% | 100.00% | 100.00% | PASSED |
| `applicationService.js` | 83.73% | 66.66% | 100.00% | 83.33% | PASSED |
| `applyGuards.js` | 100.00% | 100.00% | 100.00% | 100.00% | PASSED |
| `auditService.js` | 100.00% | 50.00% | 100.00% | 100.00% | PASSED |
| `authService.js` | 93.05% | 69.23% | 100.00% | 92.95% | PASSED |
| `dashboardService.js` | 100.00% | 56.71% | 100.00% | 100.00% | PASSED |
| `emailService.js` | 82.53% | 81.25% | 87.50% | 83.05% | PASSED |
| `feedbackService.js` | 91.42% | 79.28% | 100.00% | 92.48% | PASSED |
| `ledgerService.js` | 76.11% | 57.81% | 100.00% | 77.17% | PASSED |
| `matchQueryService.js` | 93.44% | 60.86% | 100.00% | 94.73% | PASSED |
| `matchService.js` | 97.27% | 80.41% | 100.00% | 97.87% | PASSED |
| `notificationService.js` | 97.14% | 90.47% | 100.00% | 97.05% | PASSED |
| `orgService.js` | 90.66% | 68.51% | 100.00% | 90.66% | PASSED |
| `passportService.js` | 95.50% | 73.04% | 100.00% | 95.26% | PASSED |
| `projectSearchService.js` | 100.00% | 77.14% | 100.00% | 100.00% | PASSED |
| `projectService.js` | 74.46% | 69.43% | 100.00% | 79.31% | PASSED |
| `projectStateMachine.js` | 100.00% | 90.00% | 100.00% | 100.00% | PASSED |
| `reportService.js` | 74.61% | 44.00% | 100.00% | 74.41% | PASSED |
| `studentService.js` | 81.05% | 70.00% | 83.33% | 81.05% | PASSED |
| `submissionService.js` | 91.95% | 80.30% | 100.00% | 91.76% | PASSED |
| `visibility.js` | 100.00% | 100.00% | 100.00% | 100.00% | PASSED |
| **All Event Listeners Combined** | **79.19%** | **54.92%** | **94.28%** | **83.59%** | **PASSED** |
| `activityListeners.js` | 83.87% | 50.00% | 100.00% | 83.87% | PASSED |
| `earningListeners.js` | 83.87% | 72.00% | 100.00% | 92.85% | PASSED |
| `emailListeners.js` | 74.35% | 56.00% | 100.00% | 90.32% | PASSED |
| `index.js` | 100.00% | 100.00% | 100.00% | 100.00% | PASSED |
| `ledgerListeners.js` | 80.00% | 58.33% | 66.66% | 80.00% | PASSED |
| `notificationListeners.js` | 77.69% | 50.52% | 100.00% | 80.48% | PASSED |
| `profileListeners.js` | 75.00% | 56.25% | 66.66% | 75.00% | PASSED |

Every single service exceeds the 70% statement and line coverage requirement.

---

## 5. Premium Hooks Architecture

To enable monetization, premium passes, early access windows, and staking mechanics without altering core business workflows, four central premium hooks have been pre-architected and tested:

### 1. `applyGuards`
- **Definition**: Defined in `src/services/applyGuards.js` lines 7–44 (registry array `guards` line 7, `register` function lines 14–19, `runGuards` runner lines 26–30, `clearGuards` lines 35–37, `getGuards` line 44).
- **Usage**: Used in `src/services/applicationService.js` line 83 (executed sequentially inside `applyToProject`: `await runGuards({ project, student: user, application: applicationData });`).
- **Capabilities**:
  - Allows registration of asynchronous guard functions `async ({ project, student, application })`.
  - Halts execution and aborts application creation with standard error envelopes if any guard throws `AppError`.
  - Pre-wired for:
    - Paid-work coin stakes (holding 30 coins before applying to paid tasks).
    - Standalone 10-coin application boosts (limited to 1 per week).
    - Weekly student application quotas for non-premium members.

### 2. `buildVisibilityFilter`
- **Definition**: Defined in `src/services/visibility.js` lines 12–20 (`export const buildVisibilityFilter = (user = null, currentTime = null) => { ... }`).
- **Usage**:
  - Used in `src/services/projectSearchService.js` line 27 (inside `buildProjectFilter`: `const baseFilter = buildVisibilityFilter(user, currentTime);`).
  - Used in `src/services/applicationService.js` line 45 (inside `applyToProject`: `...buildVisibilityFilter(user, now()),`).
  - Used in `src/services/matchQueryService.js` line 67 (inside `findEligibleProjects`: `const baseFilter = buildVisibilityFilter(user, currentTime);`).
- **Capabilities**:
  - Pure query filter generator accepting `(user, currentTime)`.
  - Guarantees non-premium users only view tasks outside early access windows.
  - Pre-wired for:
    - 6-hour early access window for premium pass holders on newly published tasks (`publishedAt` <= `now - 6h` for non-premium; `publishedAt` <= `now` for premium).

### 3. `profile.viewed`
- **Definition**: Defined in `src/utils/events.js` line 6 (`PROFILE_VIEWED: 'profile.viewed'`).
- **Emission**: Emitted in `src/services/studentService.js` lines 322–328 (inside `getStudentById`, emitted when viewed by someone other than the profile owner: `emit(EVENTS.PROFILE_VIEWED, { studentId: studentUser._id.toString(), viewerId: viewer ? viewer._id.toString() : null, viewerRole: viewer ? viewer.role : 'anonymous', source: 'direct' });`).
- **Capabilities**:
  - Provides decoupled event emission for who viewed your profile analytics.
  - Ready for premium insights features (e.g. notifying students when campus organisations view their portfolio).

### 4. `assignment.ghosted`
- **Definition**: Defined in `src/utils/events.js` line 22 (`ASSIGNMENT_GHOSTED: 'assignment.ghosted'`).
- **Emission**: Emitted in `src/jobs/ghostCheckJob.js` lines 45–50 (inside `ghostCheckJob`, emitted when an assigned task exceeds 3 days past due with no submissions: `emit(EVENTS.ASSIGNMENT_GHOSTED, { projectId: updated._id.toString(), studentId: updated.assignedTo.toString(), requesterId: updated.createdBy ? updated.createdBy.toString() : undefined, projectTitle: updated.scopeCard?.title });`).
- **Usage**: Handled in `src/services/listeners/notificationListeners.js` lines 233–264 (listener subscribed on `EVENTS.ASSIGNMENT_GHOSTED` dispatching in-app notifications to student and requester).
- **Capabilities**:
  - In-app notification dispatched to both student and requester.
  - Pre-wired for:
    - Automatic coin stake forfeiture to the ledger.
    - Automated task relisting or requester early re-assignment.

---

## 6. npm Audit Findings

Run with `npm audit` on current dependencies:
- **Total Vulnerabilities**: 23 (3 low, 18 moderate, 2 high, 0 critical)
- **High Severity Vulnerabilities**:
  1. `follow-redirects` (1.16.0 - 1.16.1): Cross-realm sensitiveHeaders arrays are discarded and custom credentials can follow redirects (GHSA-mrwp-f3q8-3g9p). Transitive dependency of Supertest/Axios. Fix available via `npm audit fix`.
  2. `mongoose` (8.0.0 - 8.24.6): Connection-level `sanitizeFilter` not applied, discriminator key prototype poisoning (GHSA-gg4r-jv3p-qx3c, GHSA-wr5m-5jph-8m96, GHSA-8332-j7wj-wjw4, GHSA-6972-9mcm-vhwj). Addressed by application-level query sanitization (`express-mongo-sanitize`) and strict Zod input parsing before reaching Mongoose queries. Fix available via upstream Mongoose patch update.
- **Critical Severity Vulnerabilities**: **0 (None)**.

---

## 7. Known Gaps & Deferred Items

The following features are purposefully deferred to subsequent prompts and do not block the core freeze:
1. **Streak Milestone Coin Awards**:
   - 7-day streak (+10 coins) and 30-day streak (+50 coins) milestone evaluations are deferred to Prompt 29.
2. **Streak Freeze Purchase & Settlement**:
   - The `freezeUsed` flag on `ActivityDay` is already supported by `activityService.getStreak()` for streak continuity; the interactive purchase endpoint is scheduled for a future prompt.
3. **Live Atlas Database Connection**:
   - Tested and verified with in-memory MongoDB replica sets; connecting to live Atlas in development will occur once credentials in `.env` are configured.
4. **LLM Provider API Integration**:
   - Tested using mock LLM mode; real Gemini/OpenAI API provider integration will be connected in Prompt 27.
5. **Real Last-Job-Run Telemetry**:
   - Real last-job-run metadata on `/api/health/ready` will be wired in Prompt 40.

---

## 8. Frontend Handover Artifacts

1. **Postman Collection**: `docs/postman/skillbridge.postman_collection.json` (55 requests grouped across 16 feature folders with automated test scripts asserting status codes and standard envelopes).
2. **Postman Environment**: `docs/postman/skillbridge.postman_environment.json` (Variables for `baseUrl`, `studentToken`, `requesterToken`, `moderatorToken`, `projectId`, `orgId`, etc.).
3. **API Documentation**: `docs/API.md` (Consistent specification for all 54 endpoints with request/response schemas, error codes, and headers).
4. **Demo Data Seed Script**: `scripts/seed.js` (Idempotent seeder creating 1 moderator, 2 organisations, 6 students, and 12 tasks in different states with `[SAMPLE]` prefix).
