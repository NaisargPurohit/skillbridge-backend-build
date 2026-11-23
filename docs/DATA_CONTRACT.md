# SkillBridge Data Contract & Collection Specifications

This document defines the authoritative schema contract for all 21 MongoDB collections in SkillBridge, detailing purpose, fields, constraints, indexing strategies, relationship semantics, read/write services, data retention policies, embedding versus referencing design decisions, and data volume projections.

---

## 1. Design Decisions

### 1.1 Embedding vs. Referencing
In MongoDB schema design, embedding is chosen when data has high cohesion and is always read and modified together with the parent document. Referencing is chosen for 1:N or N:M relationships with unbounded growth, independent query lifecycles, or concurrent updates:
- **`Project.scopeCard` (Embedded)**: A project's Scope Clarity Card defines its deliverable, criteria, skills, hours, and compensation. It is strictly 1:1 with the project, has a bounded size (< 2KB), is always read whenever the project is viewed or edited, and is never queried as an independent top-level entity.
- **`Project.team` (Embedded)**: Team assignment details (`leadStudentId`, `confirmedMembers[]`) represent bounded transactional metadata (1-3 members) tied to the active assignment lifecycle.
- **`StudentProfile.skills`, `links`, `interests` (Embedded arrays)**: Sub-documents within a student's profile are bounded (max 15 skills, max 5 links, max 10 interests), read and updated as a single profile document, and benefit from atomic document replacement.
- **`Application` (Referenced)**: Applications are referenced via `projectId` and `studentId`. A single popular project may receive dozens or hundreds of applications; embedding them within `Project` would risk hitting the 16MB document limit and cause massive write conflicts between competing applicants.
- **`Submission` (Referenced)**: Submissions represent distinct milestones with revision histories, review comments, and timestamps. Referencing allows isolated querying, student-specific submissions history, and separate audit trails.
- **`Feedback` (Referenced)**: Reviews contain confidential rating dimensions and comments subject to blind reveal timing (7 days or mutual completion). Embedding feedback inside `Project` would risk leaking unrevealed counterpart reviews during task details retrieval.
- **`CoinLedger` (Referenced)**: CoinLedger is an append-only immutable financial ledger. Keeping it in its own collection ensures high write throughput, unbounded transaction histories, and clean aggregation pipelines.

### 1.2 MongoDB Relational Integrity & Transactions
MongoDB does not offer database-level foreign key constraints or cascading deletes:
- **Enforcement in Services**: Referential integrity is enforced at the service layer (e.g. `applyGuards.js`, `projectStateMachine.js`, `stakeService.js`). Before referencing an ID, services verify existence, status, ownership, and role permissions.
- **Integrity Checker**: An asynchronous integrity checker (`scripts/integrityCheck.mjs`, run via `npm run integrity` and exposed to moderators at `/api/admin/integrity`) scans the database for orphaned references, inconsistent balances, or broken status invariants.
- **Multi-Document ACID Transactions**: MongoDB multi-document transactions (requiring a replica set, supported in local development and tests via `mongodb-memory-server`) are utilized for mission-critical operations requiring all-or-nothing guarantees:
  1. Task application and coin stake reservation (`applyGuards.js` + `stakeService.js`).
  2. Task assignment atomic transition and applicant rejection (`applicationController.js`).
  3. Work acceptance, coin payout, and completed task incrementation (`submissionController.js`).
  4. Premium pass purchases and coin deductions (`premiumService.js`).
  5. Application boost deduction and ranking flag (`boostService.js`).

---

## 2. Collection Specifications

### 2.1 User
- **Purpose**: Central identity, authentication, role, status, and cached coin balance.
- **Fields**:
  - `_id`: ObjectId, required, primary key.
  - `name`: String, required, trimmed.
  - `email`: String, required, unique, lowercase, trimmed.
  - `passwordHash`: String, required (select: false).
  - `role`: String, required, enum: `['student', 'requester', 'moderator']`.
  - `college`: String, optional, trimmed.
  - `premiumUntil`: Date, optional, default: `null`.
  - `hidden`: Boolean, optional, default: `false`.
  - `emailNotifications`: Boolean, optional, default: `true`.
  - `suspended`: Boolean, optional, default: `false`.
  - `tokenVersion`: Number, optional, default: `0`.
  - `coinBalance`: Number, optional, default: `0`, min: `0`.
  - `createdAt`: Date, optional (UTC timestamp).
- **Indexes**:
  - `{ email: 1 }` [UNIQUE]: Serves login and registration deduplication.
  - `{ suspended: 1 }`: Serves security filtering and moderator user audits.
- **Relationships**: 1:1 with `StudentProfile` (for students), 1:1 with `Organisation` (for requesters).
- **Writers**: `authService.js`, `ledgerService.js`, `reportController.js`, `premiumService.js`.
- **Readers**: `authenticate` middleware, `authService.js`, `dashboardService.js`, `reportController.js`.
- **Retention**: Indefinite (or until account deletion via `/api/privacy/delete-account`).

### 2.2 StudentProfile
- **Purpose**: Student portfolio, verified skill levels, availability, and reputation stats.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required, unique.
  - `bio`: String, optional, max 500 chars, default: `''`.
  - `skills`: Array of `{ name: String, level: Number (1-5) }`, max 15.
  - `interests`: Array of String, max 10.
  - `sdgInterests`: Array of Number (1-17).
  - `weeklyHours`: Number, optional, default: `10`, range: `0-40`.
  - `links`: Array of String (URL), max 5.
  - `passportVisible`: Boolean, optional, default: `true`.
  - `profileCompletedAwarded`: Boolean, optional, default: `false`.
  - `ratingAvg`: Number, optional, default: `null`.
  - `ratingCount`: Number, optional, default: `0`.
  - `onTimeRate`: Number, optional, default: `100`.
  - `tasksCompleted`: Number, optional, default: `0`.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ userId: 1 }` [UNIQUE]: Primary lookup for student profile by user ID.
  - `{ profileCompletedAwarded: 1 }`: Serves profile completion bonus idempotency and reporting.
- **Relationships**: Belongs to `User`.
- **Writers**: `studentProfileController.js`, `submissionController.js` (stats updates), `feedbackService.js` (ratings).
- **Readers**: `studentProfileController.js`, `matchService.js`, `passportService.js`, `dashboardService.js`.
- **Retention**: Indefinite.

### 2.3 Organisation
- **Purpose**: Requester organisation verification, profile details, and host rating aggregates.
- **Fields**:
  - `_id`: ObjectId, required.
  - `ownerId`: ObjectId (ref: User), required, unique.
  - `name`: String, required, max 120 chars.
  - `type`: String, required, enum: `['department', 'club', 'ngo', 'other']`.
  - `description`: String, required, max 600 chars.
  - `contactEmail`: String, required, lowercase.
  - `website`: String, optional.
  - `status`: String, required, enum: `['pending', 'verified', 'rejected']`, default: `'pending'`.
  - `verifiedBy`: ObjectId (ref: User), optional, default: `null`.
  - `verifiedAt`: Date, optional, default: `null`.
  - `rejectionReason`: String, optional, default: `null`.
  - `ratingAvg`: Number, optional, default: `null`.
  - `ratingCount`: Number, optional, default: `0`.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ ownerId: 1 }` [UNIQUE]: 1:1 mapping between requester user and organisation.
  - `{ status: 1 }`: Moderator verification queue queries.
- **Relationships**: Owned by `User`. Has many `Project`s.
- **Writers**: `orgController.js` (requester & moderator), `feedbackService.js` (running rating average).
- **Readers**: `requireVerifiedOrg` middleware, `orgController.js`, `projectSearchService.js`, `dashboardService.js`.
- **Retention**: Indefinite.

### 2.4 AuditLog
- **Purpose**: Append-only immutable compliance log of administrative, financial, and sensitive actions.
- **Fields**:
  - `_id`: ObjectId, required.
  - `actorId`: ObjectId (ref: User), required.
  - `action`: String, required.
  - `targetType`: String, required, enum: `['organisation', 'user', 'project', 'feedback', 'system']`.
  - `targetId`: ObjectId, required.
  - `reason`: String, optional.
  - `meta`: Mixed/Object, optional.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ actorId: 1 }`: Audit trail queries by administrator.
  - `{ action: 1 }`: Queries by action type.
  - `{ targetId: 1 }`: Compliance history for a specific entity.
  - `{ createdAt: 1 }` [TTL: 31,536,000s (365 days)]: Regulatory compliance retention.
- **Relationships**: References `User` (actor).
- **Writers**: `auditService.js`.
- **Readers**: `adminController.js` (moderators only).
- **Retention**: 365 days (via MongoDB TTL index).

### 2.5 Project (with embedded ScopeCard and Team)
- **Purpose**: Core micro-task lifecycle entity representing fixed-scope campus work.
- **Fields**:
  - `_id`: ObjectId, required.
  - `orgId`: ObjectId (ref: Organisation), required.
  - `createdBy`: ObjectId (ref: User), required.
  - `status`: String, required, enum: `['Draft', 'Published', 'Assigned', 'Submitted', 'Revision', 'Accepted', 'Closed']`, default: `'Draft'`.
  - `assignedTo`: ObjectId (ref: User), optional, default: `null`.
  - `assignedAt`, `acceptedAt`, `closedAt`, `publishedAt`, `visibleToAllAt`: Date.
  - `isUrgent`: Boolean, default: `false`.
  - `teamSize`: Number, default: `1`, min: 1, max: 3.
  - `team`: Object (Embedded: `leadStudentId`, `confirmedMembers[]`).
  - `removed`: Boolean, default: `false`.
  - `ghostFlagged`: Boolean, default: `false`.
  - `deadlineReminderSent`: Boolean, default: `false`.
  - `scopeCard`: Object (Embedded: `title`, `summary`, `deliverable`, `acceptanceCriteria[]`, `skills[]`, `effortHours`, `dueDate`, `compensation`, `amountInr`, `revisionLimit`, `sdgTags[]`, `isGreen`, `supervisorNote`, `teamSize`).
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ orgId: 1 }`: Tasks belonging to an organisation.
  - `{ createdBy: 1 }`: Requester task listings.
  - `{ status: 1 }`: State machine and visibility filtering.
  - `{ removed: 1 }`, `{ ghostFlagged: 1 }`, `{ deadlineReminderSent: 1 }`: Background worker and moderation queries.
  - `{ 'scopeCard.title': 'text', 'scopeCard.summary': 'text', 'scopeCard.skills.name': 'text' }` [TEXT]: Full-text search on task catalog.
  - `{ status: 1, 'scopeCard.compensation': 1, 'scopeCard.dueDate': 1 }`: Filtered project catalog searches.
  - `{ 'scopeCard.dueDate': 1 }`: Deadline monitoring and reminders.
  - `{ status: 1, publishedAt: -1 }`: Default public catalog sorting by recency.
  - `{ assignedTo: 1, status: 1, 'scopeCard.dueDate': 1 }`: Student active dashboard and deadlines.
  - `{ createdBy: 1, status: 1 }`: Requester dashboard status breakdown.
- **Relationships**: Belongs to `Organisation` and `User` (createdBy). References `User` (assignedTo). Has many `Application`s, `Submission`s, `Feedback`.
- **Writers**: `projectController.js`, `applicationController.js`, `submissionController.js`, `projectStateMachine.js`, `jobs/index.js`.
- **Readers**: `projectSearchService.js`, `matchService.js`, `dashboardService.js`, `passportService.js`.
- **Retention**: Indefinite.

### 2.6 Application
- **Purpose**: Student application for a published task, including pitch note, boost flag, and coin stake.
- **Fields**:
  - `_id`: ObjectId, required.
  - `projectId`: ObjectId (ref: Project), required.
  - `studentId`: ObjectId (ref: User), required.
  - `note`: String, required, max 500 chars.
  - `status`: String, required, enum: `['applied', 'selected', 'rejected', 'withdrawn']`, default: `'applied'`.
  - `boosted`: Boolean, default: `false`.
  - `stakeCoins`: Number, default: `0`.
  - `teamMembers`: Array of ObjectId (ref: User).
  - `teamConfirmations`: Array of Object (`studentId`, `confirmed`, `confirmedAt`).
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ projectId: 1 }`: Project applicant listings.
  - `{ studentId: 1 }`: Student application history.
  - `{ projectId: 1, studentId: 1 }` [UNIQUE]: Prevents duplicate applications for the same task.
  - `{ projectId: 1, status: 1 }`: Filter applications by status.
  - `{ projectId: 1, boosted: -1, createdAt: 1 }`: Applicant review queue with boosted applications sorted first.
  - `{ studentId: 1, createdAt: -1 }`: Student dashboard recent applications.
- **Relationships**: References `Project` and `User` (student).
- **Writers**: `applicationController.js`, `stakeService.js`, `boostService.js`.
- **Readers**: `applicationController.js`, `dashboardService.js`, `stakeService.js`.
- **Retention**: Indefinite.

### 2.7 Submission
- **Purpose**: Deliverables submitted by assigned student, revision tracking, and requester review outcome.
- **Fields**:
  - `_id`: ObjectId, required.
  - `projectId`: ObjectId (ref: Project), required.
  - `studentId`: ObjectId (ref: User), required.
  - `revisionNo`: Number, required, default: `1`.
  - `links`: Array of String (URL), required (1-5 links).
  - `note`: String, optional, max 1000 chars.
  - `isLate`: Boolean, default: `false`.
  - `status`: String, required, enum: `['submitted', 'revision_requested', 'accepted']`, default: `'submitted'`.
  - `requesterComment`: String, optional.
  - `decidedAt`: Date, optional.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ projectId: 1 }`: Project submissions list.
  - `{ studentId: 1 }`: Student submissions list.
  - `{ status: 1 }`: Requester review queue.
  - `{ createdAt: 1 }`: Submission chronology.
  - `{ projectId: 1, revisionNo: 1 }` [UNIQUE]: Prevents duplicate revision numbers per project.
  - `{ projectId: 1, createdAt: -1 }`: Fetch latest submission for a project.
- **Relationships**: References `Project` and `User` (student).
- **Writers**: `submissionController.js`.
- **Readers**: `submissionController.js`, `dashboardService.js`, `integrityCheck.mjs`.
- **Retention**: Indefinite.

### 2.8 Feedback
- **Purpose**: Two-way blind reviews and multidimensional star ratings between students and requesters.
- **Fields**:
  - `_id`: ObjectId, required.
  - `projectId`: ObjectId (ref: Project), required.
  - `fromUserId`: ObjectId (ref: User), required.
  - `toUserId`: ObjectId (ref: User), required.
  - `fromRole`: String, required, enum: `['student', 'requester']`.
  - `ratings`: Object with integer dimensions 1-5.
  - `overall`: Number, required, min: 1, max: 5.
  - `tags`: Array of String (controlled vocabulary).
  - `comment`: String, optional, max 1000 chars.
  - `revealAt`: Date, required (createdAt + 7 days).
  - `revealedAt`: Date, optional, default: `null`.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ projectId: 1 }`: Reviews for a project.
  - `{ fromUserId: 1 }`: Reviews authored by a user.
  - `{ toUserId: 1 }`: Reviews received by a user.
  - `{ projectId: 1, fromUserId: 1, toUserId: 1 }` [UNIQUE]: Exactly one review per author/counterpart pair per task.
  - `{ revealedAt: 1, revealAt: 1 }`: Background cron job finding feedback due for automatic reveal.
  - `{ toUserId: 1, revealedAt: 1, createdAt: -1 }`: Student/requester dashboard recent revealed reviews.
- **Relationships**: References `Project` and two `User`s.
- **Writers**: `feedbackController.js`, `feedbackService.js` (reveal engine).
- **Readers**: `feedbackController.js`, `passportService.js`, `dashboardService.js`.
- **Retention**: Indefinite.

### 2.9 CoinLedger
- **Purpose**: Immutable, append-only transaction ledger recording every SkillCoin credit, debit, and hold.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `delta`: Number, required (positive, negative, or zero for forfeit).
  - `type`: String, required, enum: `['credit', 'debit', 'hold', 'release', 'forfeit']`.
  - `reason`: String, required, enum: `['signup_bonus', 'profile_complete', 'task_reward', 'task_accepted', 'first_task', 'feedback_good', 'streak_7', 'streak_30', 'premium_pass', 'boost', 'paid_work_stake', 'stake_hold', 'stake_release', 'stake_forfeit', 'correction']`.
  - `refId`: String, required (e.g. projectId, applicationId, or date string).
  - `balanceAfter`: Number, required, min: 0.
  - `meta`: Mixed/Object, optional.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ userId: 1 }`: User wallet balance calculations and audits.
  - `{ userId: 1, reason: 1, refId: 1 }` [UNIQUE]: Idempotency guard preventing duplicate rewards or spends.
  - `{ userId: 1, createdAt: -1 }`: Paginated wallet history query.
- **Relationships**: References `User`.
- **Writers**: `ledgerService.js` (exclusive writer).
- **Readers**: `ledgerService.js`, `walletController.js`, `integrityCheck.mjs`.
- **Retention**: Indefinite (Financial immutability requirement).

### 2.10 ActivityDay
- **Purpose**: Daily active user event log tracking campus engagement and continuous streaks in IST.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `date`: String, required, regex: `^\d{4}-\d{2}-\d{2}$` (IST YYYY-MM-DD).
  - `actions`: Array of String (`'application'`, `'submission'`, `'feedback'`, `'task_accepted'`, etc.).
  - `count`: Number, default: `1`.
  - `freezeUsed`: Boolean, default: `false`.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ userId: 1 }`: User activity history.
  - `{ userId: 1, date: 1 }` [UNIQUE]: Exactly one record per user per calendar day in IST.
- **Relationships**: References `User`.
- **Writers**: `activityService.js`, `streakController.js`.
- **Readers**: `activityService.js`, `matchService.js`, `dashboardService.js`.
- **Retention**: Indefinite (Streaks and engagement history).

### 2.11 Notification
- **Purpose**: In-app alerts informing users of application status, reviews, deadlines, and badges.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `type`: String, required, enum: `['system', 'application_received', 'application_selected', 'application_rejected', 'task_assigned', 'submission_created', 'revision_requested', 'submission_accepted', 'feedback_revealed', 'deadline_reminder', 'ghost_warning', 'streak_freeze', 'org_verified', 'org_rejected', 'warning']`.
  - `title`: String, required.
  - `message`: String, required.
  - `link`: String, optional.
  - `readAt`: Date, optional, default: `null`.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ userId: 1 }`: User notifications list.
  - `{ userId: 1, readAt: 1, createdAt: -1 }`: Unread notification badge count and active notifications list.
  - `{ createdAt: 1 }` [TTL: 5,184,000s (60 days)]: Automatic expiration of stale notifications.
- **Relationships**: References `User`.
- **Writers**: `notificationService.js`.
- **Readers**: `notificationController.js`, `dashboardService.js`.
- **Retention**: 60 days (via MongoDB TTL index).

### 2.12 Report
- **Purpose**: Moderation flags submitted against inappropriate projects, users, organisations, or feedback.
- **Fields**:
  - `_id`: ObjectId, required.
  - `reporterId`: ObjectId (ref: User), required.
  - `targetType`: String, required, enum: `['project', 'user', 'feedback', 'organisation']`.
  - `targetId`: ObjectId, required.
  - `reason`: String, required, enum: `['spam', 'unsafe', 'misleading', 'harassment', 'other']`.
  - `details`: String, optional, max 500 chars.
  - `status`: String, required, enum: `['open', 'actioned', 'dismissed']`, default: `'open'`.
  - `actionBy`: ObjectId (ref: User), optional.
  - `actionNote`: String, optional.
  - `actionAt`: Date, optional.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ reporterId: 1 }`: User reporting history.
  - `{ targetId: 1 }`: Moderation flags targeting a specific item.
  - `{ status: 1 }`: Moderator triage queue.
  - `{ reporterId: 1, targetType: 1, targetId: 1 }` [UNIQUE, partialFilterExpression: `{ status: 'open' }`]: Prevents duplicate open reports from the same user on the same target.
  - `{ status: 1, createdAt: -1 }`: Moderator dashboard priority sorting.
- **Relationships**: References `User` (reporter and moderator).
- **Writers**: `reportController.js`.
- **Readers**: `reportController.js`, `dashboardService.js`.
- **Retention**: Indefinite.

### 2.13 JobRun
- **Purpose**: Distributed execution log for scheduled background cron jobs ensuring cluster-safe single execution.
- **Fields**:
  - `_id`: ObjectId, required.
  - `name`: String, required.
  - `key`: String, required (e.g. `feedbackReveal:2026-11-23:14`).
  - `ranAt`: Date, default: `Date.now`.
  - `result`: Mixed/Object, optional.
  - `error`: String, optional.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ name: 1 }`: Job execution history by name.
  - `{ ranAt: 1 }`: Chronological job execution logs.
  - `{ name: 1, key: 1 }` [UNIQUE]: Distributed deduplication lock preventing parallel or duplicate runs.
- **Relationships**: Standalone system collection.
- **Writers**: `src/jobs/index.js` (`runOnce`).
- **Readers**: `src/jobs/index.js`, health check endpoints.
- **Retention**: Indefinite (or managed via operational cleanup).

### 2.14 ChatSession
- **Purpose**: Conversation history and FAQ context for the AI campus help chatbot.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `messages`: Array of `{ role: 'user' | 'assistant' | 'system', content: String, timestamp: Date }`.
  - `expiresAt`: Date, optional.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ userId: 1 }`: Active chat lookup for a user.
  - `{ createdAt: 1 }` [TTL: 7,776,000s (90 days)]: Privacy-compliant session expiration.
- **Relationships**: References `User`.
- **Writers**: `chatbotService.js`, `chatbotController.js`.
- **Readers**: `chatbotController.js`.
- **Retention**: 90 days (via MongoDB TTL index).

### 2.15 LlmUsage
- **Purpose**: Token counting, cost estimation, provider metrics, and audit log for AI interactions.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), optional.
  - `task`: String, required (e.g. `'scope_card'`, `'proposal'`, `'roadmap'`, `'resume'`, `'chat'`).
  - `provider`: String, required (`'mock'`, `'gemini'`, `'openai'`, `'claude'`).
  - `model`: String, required.
  - `promptTokens`: Number, required, default: `0`.
  - `completionTokens`: Number, required, default: `0`.
  - `latencyMs`: Number, required, default: `0`.
  - `status`: String, required, enum: `['success', 'error', 'refused']`.
  - `cached`: Boolean, default: `false`.
  - `promptVersion`: String, optional.
  - `promptHash`: String, optional.
  - `promptLength`: Number, optional.
  - `estimatedCostINR`: Number, default: `0`.
  - `errorMessage`: String, optional.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ userId: 1 }`: User AI quota enforcement.
  - `{ task: 1 }`: Feature-specific usage breakdown.
  - `{ status: 1 }`: Failure rate monitoring.
  - `{ createdAt: 1 }` [TTL: 15,552,000s (180 days)]: Storage retention limit.
  - `{ createdAt: -1, task: 1 }`: Admin usage monitoring time-series aggregations.
  - `{ userId: 1, createdAt: -1 }`: User-specific rate and quota tracking.
- **Relationships**: References `User`.
- **Writers**: `services/llm/llmClient.js`.
- **Readers**: `adminController.js` (`/api/admin/llm-usage`).
- **Retention**: 180 days (via MongoDB TTL index).

### 2.16 ProfileView
- **Purpose**: Record organisation views of student profiles for premium student insights.
- **Fields**:
  - `_id`: ObjectId, required.
  - `studentId`: ObjectId (ref: User), required.
  - `viewerId`: ObjectId (ref: User), required.
  - `viewerOrgId`: ObjectId (ref: Organisation), required.
  - `viewerOrgName`: String, required.
  - `source`: String, required, enum: `['direct', 'search', 'applicant_list']`, default: `'direct'`.
  - `day`: String, required, regex: `^\d{4}-\d{2}-\d{2}$` (IST YYYY-MM-DD).
  - `viewedAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ studentId: 1 }`: Student profile insights summary.
  - `{ viewedAt: 1 }` [TTL: 2,592,000s (30 days)]: Privacy-first profile view expiration.
  - `{ studentId: 1, viewerOrgId: 1, day: 1 }` [UNIQUE]: Daily deduplication per viewing organisation.
  - `{ studentId: 1, viewedAt: -1 }`: Recent profile viewer listings.
- **Relationships**: References `User` (student), `User` (viewer), `Organisation` (viewerOrgId).
- **Writers**: `profileViewListeners.js` (on `profile.viewed` event).
- **Readers**: `insightsController.js` (`/api/insights/profile-views`).
- **Retention**: 30 days (via MongoDB TTL index).

### 2.17 BoostUsage
- **Purpose**: Record weekly application boost usage ensuring 1 boost per student per IST calendar week.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `weekKey`: String, required (e.g. `'2026-W47'`).
  - `applicationId`: ObjectId (ref: Application), required.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ userId: 1 }`: User boost history.
  - `{ applicationId: 1 }`: Check if application was boosted.
  - `{ userId: 1, weekKey: 1 }` [UNIQUE]: Guarantees strictly at most 1 boost per user per IST week.
- **Relationships**: References `User` and `Application`.
- **Writers**: `boostService.js`.
- **Readers**: `boostService.js`.
- **Retention**: Indefinite.

### 2.18 SavedSearch
- **Purpose**: Premium student saved project search filters with automatic email/in-app alert dispatching.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `name`: String, required, max 60 chars.
  - `filters`: Object (query criteria: `q`, `skills`, `compensation`, `isGreen`, `sdgTags`, `effortMax`).
  - `alertsEnabled`: Boolean, default: `true`.
  - `lastNotifiedAt`: Date, optional, default: `null`.
  - `notifiedProjectIds`: Array of ObjectId (ref: Project).
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ userId: 1 }`: List saved searches for user (max 5 enforced in service).
  - `{ alertsEnabled: 1 }`: Background event matcher finding active search alerts.
  - `{ userId: 1, createdAt: -1 }`: Recency sorting for user searches.
  - `{ alertsEnabled: 1, userId: 1 }`: Compound index for efficient active alert dispatching.
- **Relationships**: References `User`.
- **Writers**: `savedSearchController.js`, `savedSearchListeners.js`.
- **Readers**: `savedSearchController.js`, `savedSearchListeners.js`.
- **Retention**: Indefinite.

### 2.19 EmailLog
- **Purpose**: Transactional email dispatch audit log with hashed recipient addresses and retry tracking.
- **Fields**:
  - `_id`: ObjectId, required.
  - `to`: String, required (SHA-256 hashed email for GDPR/privacy compliance).
  - `template`: String, required, enum: `['org_verified', 'org_rejected', 'password_reset', 'task_assigned', 'deadline_reminder', 'test_email']`.
  - `status`: String, required, enum: `['sent', 'failed', 'skipped']`.
  - `attempts`: Number, default: `1`.
  - `error`: String, optional.
  - `createdAt`: Date, default: `Date.now`.
- **Indexes**:
  - `{ to: 1 }`: Delivery inquiries by hashed recipient.
  - `{ template: 1 }`: Email volume analytics by template.
  - `{ status: 1 }`: Failed email monitoring and triage.
  - `{ createdAt: 1 }` [TTL: 7,776,000s (90 days)]: Automatic cleanup of historical transmission logs.
- **Relationships**: Standalone audit collection.
- **Writers**: `emailService.js`.
- **Readers**: System administrators, test harnesses.
- **Retention**: 90 days (via MongoDB TTL index).

### 2.20 ResetToken
- **Purpose**: Secure password reset tokens with single-use enforcement and rapid expiration.
- **Fields**:
  - `_id`: ObjectId, required.
  - `userId`: ObjectId (ref: User), required.
  - `tokenHash`: String, required, unique (SHA-256 hash of random token).
  - `expiresAt`: Date, required.
  - `usedAt`: Date, optional, default: `null`.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ userId: 1 }`: Active reset token lookups by user.
  - `{ tokenHash: 1 }` [UNIQUE]: Fast token verification.
  - `{ expiresAt: 1 }` [TTL: 0s]: Automatic deletion at the exact timestamp in `expiresAt`.
- **Relationships**: References `User`.
- **Writers**: `authService.js`.
- **Readers**: `authService.js`.
- **Retention**: Dynamic TTL expires upon `expiresAt` (typically 1 hour).

### 2.21 Migration
- **Purpose**: Tracks applied database migrations and schema evolution batches.
- **Fields**:
  - `_id`: ObjectId, required.
  - `name`: String, required, unique, trimmed.
  - `appliedAt`: Date, optional, default: Date.now.
  - `batch`: Number, required, default: 1.
  - `createdAt`, `updatedAt`: Date.
- **Indexes**:
  - `{ name: 1 }` [UNIQUE]: Prevents duplicate application of the same migration.
- **Relationships**: Standalone system table.
- **Writers**: `scripts/migrate.mjs`.
- **Readers**: `scripts/migrate.mjs`.
- **Retention**: Permanent (audit history of database schema changes).

---

## 3. Growth & Sizing Note (1,000 Students & 5,000 Tasks)

### 3.1 Projections
Assuming an active campus ecosystem with **1,000 students**, **150 requesters / organisations**, and **5,000 posted tasks**:
- **User**: ~1,155 documents (~500 bytes each) = ~580 KB.
- **StudentProfile**: ~1,000 documents (~1.5 KB each) = ~1.5 MB.
- **Organisation**: ~150 documents (~800 bytes each) = ~120 KB.
- **Project**: ~5,000 documents (~2.5 KB each with embedded ScopeCard and Team) = ~12.5 MB.
- **Application**: Assuming an average of 6 applicants per published task = ~30,000 documents (~600 bytes each) = ~18 MB.
- **Submission**: ~7,500 documents (including 1-2 revisions on select tasks) (~1 KB each) = ~7.5 MB.
- **Feedback**: ~8,000 reviews (mutual feedback on accepted/closed tasks) (~800 bytes each) = ~6.4 MB.
- **CoinLedger**: ~40,000 ledger entries (signup, tasks, stakes, passes, streaks) (~350 bytes each) = ~14 MB.
- **ActivityDay**: ~30,000 records (active days over a semester) (~300 bytes each) = ~9 MB.
- **Notification**: ~60,000 created over time, bounded by 60-day TTL to ~15,000 live docs (~300 bytes each) = ~4.5 MB.
- **ProfileView**: Bounded by 30-day TTL to ~5,000 live docs (~250 bytes each) = ~1.25 MB.
- **ChatSession**: Bounded by 90-day TTL to ~3,000 live sessions (~2 KB each) = ~6 MB.
- **LlmUsage**: Bounded by 180-day TTL to ~25,000 live records (~400 bytes each) = ~10 MB.
- **AuditLog**: Bounded by 365-day TTL to ~15,000 live logs (~400 bytes each) = ~6 MB.
- **EmailLog**: Bounded by 90-day TTL to ~12,000 logs (~300 bytes each) = ~3.6 MB.
- **ResetToken**: Typically < 50 active tokens (< 100 KB).

**Total Storage footprint**: ~97 MB of document data and ~35 MB of B-tree indexes, comfortably fitting well within standard MongoDB Atlas M0 (512MB free tier) and M10 production tiers with zero RAM pressure.

### 3.2 Collections Requiring TTL or Archiving
1. **`ProfileView`**: Automated TTL of **30 days** (`expireAfterSeconds: 2592000`).
2. **`Notification`**: Automated TTL of **60 days** (`expireAfterSeconds: 5184000`).
3. **`ChatSession`**: Automated TTL of **90 days** (`expireAfterSeconds: 7776000`).
4. **`EmailLog`**: Automated TTL of **90 days** (`expireAfterSeconds: 7776000`).
5. **`LlmUsage`**: Automated TTL of **180 days** (`expireAfterSeconds: 15552000`).
6. **`AuditLog`**: Automated TTL of **365 days** (`expireAfterSeconds: 31536000`).
7. **`ResetToken`**: Immediate TTL at expiration (`expireAfterSeconds: 0` on `expiresAt`).
8. **`Project`**: Draft projects untouched for > 60 days are purged weekly by the `draftCleanup` cron job.

---

## 4. Decisions
- **ScopeCard Storage**: Scope clarity card is permanently embedded within `Project` rather than in a separate collection. It is never queried outside the context of its project, and embedding eliminates redundant `$lookup` operations across search, detail, and match pipelines.
- **Team Storage**: Collaborative team metadata is embedded inside `Project.team` while team candidate records and confirmation states are maintained in `Application.teamConfirmations`.
- **All Dates UTC**: All database timestamps (`createdAt`, `updatedAt`, `dueDate`, `revealedAt`, etc.) are saved as standard UTC BSON Dates. Day boundaries and streak determinations are computed in IST (`Asia/Kolkata`) via `src/utils/time.js`.
- **Pre-existing Mongoose Models**: The backend was previously developed; schema contract values in `docs/schema.json` and this document reflect the audited code truth of the implementation.
