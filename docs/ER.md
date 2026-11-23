# SkillBridge Entity-Relationship Diagram

This diagram visualizes the 21 MongoDB collections and their domain relationships. In MongoDB, relationships are either embedded directly within parent documents or referenced via ObjectIds.

## Entity-Relationship Diagram

```mermaid
erDiagram
    %% Identity & Profiles
    User ||--o| StudentProfile : "owns profile (1:1)"
    User ||--o| Organisation : "owns organisation (1:1)"
    User ||--o{ CoinLedger : "has ledger entries"
    User ||--o{ ActivityDay : "logs daily activity"
    User ||--o{ Notification : "receives"
    User ||--o{ ResetToken : "requests"
    User ||--o{ SavedSearch : "saves searches"
    User ||--o{ BoostUsage : "uses weekly boost"

    %% Organisations & Projects
    Organisation ||--o{ Project : "posts tasks"
    User ||--o{ Project : "creates / assigned to"

    %% Applications, Submissions & Feedback
    Project ||--o{ Application : "receives"
    User ||--o{ Application : "applies with"
    Project ||--o{ Submission : "tracks"
    User ||--o{ Submission : "submits"
    Project ||--o{ Feedback : "reviewed under"
    User ||--o{ Feedback : "authors / receives"

    %% Telemetry, AI, Moderation & System
    User ||--o{ ProfileView : "viewed / viewed by"
    Organisation ||--o{ ProfileView : "views profile"
    User ||--o{ ChatSession : "chats with AI"
    User ||--o{ LlmUsage : "triggers AI task"
    User ||--o{ Report : "reports / moderated by"
    User ||--o{ AuditLog : "actor of action"

    %% System singletons / audit
    EmailLog
    JobRun
    Migration

    User {
        ObjectId _id PK
        string email UK
        string role
        number coinBalance
        date premiumUntil
        boolean suspended
    }

    StudentProfile {
        ObjectId _id PK
        ObjectId userId FK,UK
        number ratingAvg
        number tasksCompleted
        number onTimeRate
    }

    Organisation {
        ObjectId _id PK
        ObjectId ownerId FK,UK
        string name
        string status
        number ratingAvg
    }

    Project {
        ObjectId _id PK
        ObjectId orgId FK
        ObjectId createdBy FK
        ObjectId assignedTo FK
        string status
        object scopeCard "Embedded"
        object team "Embedded"
    }

    Application {
        ObjectId _id PK
        ObjectId projectId FK
        ObjectId studentId FK
        string status
        boolean boosted
        number stakeCoins
    }

    Submission {
        ObjectId _id PK
        ObjectId projectId FK
        ObjectId studentId FK
        number revisionNo
        string status
    }

    Feedback {
        ObjectId _id PK
        ObjectId projectId FK
        ObjectId fromUserId FK
        ObjectId toUserId FK
        number overall
        date revealAt
    }

    CoinLedger {
        ObjectId _id PK
        ObjectId userId FK
        number delta
        string type
        string reason
        string refId
    }

    ActivityDay {
        ObjectId _id PK
        ObjectId userId FK
        string date "YYYY-MM-DD"
        number count
        boolean freezeUsed
    }

    Notification {
        ObjectId _id PK
        ObjectId userId FK
        string type
        date readAt
    }

    Report {
        ObjectId _id PK
        ObjectId reporterId FK
        string targetType
        ObjectId targetId
        string status
    }

    AuditLog {
        ObjectId _id PK
        ObjectId actorId FK
        string action
        string targetType
        ObjectId targetId
    }

    ProfileView {
        ObjectId _id PK
        ObjectId studentId FK
        ObjectId viewerOrgId FK
        string day
    }

    ChatSession {
        ObjectId _id PK
        ObjectId userId FK
        array messages
    }

    LlmUsage {
        ObjectId _id PK
        ObjectId userId FK
        string task
        number promptTokens
        number completionTokens
    }

    SavedSearch {
        ObjectId _id PK
        ObjectId userId FK
        string name
        boolean alertsEnabled
    }

    BoostUsage {
        ObjectId _id PK
        ObjectId userId FK
        string weekKey
        ObjectId applicationId FK
    }

    ResetToken {
        ObjectId _id PK
        ObjectId userId FK
        string tokenHash UK
        date expiresAt
    }

    EmailLog {
        ObjectId _id PK
        string to "SHA256"
        string template
        string status
    }

    JobRun {
        ObjectId _id PK
        string name
        string key UK
        date ranAt
    }

    Migration {
        ObjectId _id PK
        string name UK
        date appliedAt
        number batch
        date createdAt
        date updatedAt
    }
```

## Legend & Groupings

1. **Identity & Reputation (Orange / Core)**:
   - `User`: Base authentication and financial account.
   - `StudentProfile`: Portfolio, skills array, and performance stats.
   - `Organisation`: Campus group, department, or NGO posting micro-tasks.
2. **Task & Work Lifecycle (Blue / Flow)**:
   - `Project`: Fixed-scope micro-task containing embedded `scopeCard` and `team`.
   - `Application`: Student pitch, stake holding, and team confirmation.
   - `Submission`: Work deliverable links and revision requests.
   - `Feedback`: 2-way blind review revealed after 7 days or mutual completion.
3. **Engagement & Economy (Green / Gamification)**:
   - `CoinLedger`: Immutable audit ledger of SkillCoin rewards, spends, and holds.
   - `ActivityDay`: Daily IST login and action tracking for streaks.
   - `BoostUsage`: Weekly application spotlight tracking.
   - `SavedSearch`: Custom filter subscriptions with alert dispatch.
4. **Platform, AI & Governance (Purple / Operations)**:
   - `Notification`: In-app alert queue with 60-day TTL.
   - `ChatSession`: Campus FAQ help chatbot sessions with 90-day TTL.
   - `LlmUsage`: Gateway token counting, cost tracking, and provider logs (180-day TTL).
   - `ProfileView`: Requester profile viewing history for student insights (30-day TTL).
   - `Report`: Abuse and content moderation flags.
   - `AuditLog`: Append-only compliance action log with 365-day TTL.
   - `ResetToken`: Time-bounded password recovery tokens (0s TTL).
   - `EmailLog`: Hashed transactional email delivery tracking (90-day TTL).
   - `JobRun`: Distributed cron execution logs and concurrency locking.
   - `Migration`: Permanent database migration history and batch execution log.
