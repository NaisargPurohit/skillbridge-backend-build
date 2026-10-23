# SkillBridge Backend Progress Tracking

## Roadmap & Prompt Status

| Number | Name                                                       | Status  | Date       | Notes                                                                                             |
| ------ | ---------------------------------------------------------- | ------- | ---------- | ------------------------------------------------------------------------------------------------- |
| 0      | Bootstrap project skeleton and memory files                | Done    | 2026-10-23 | Initial skeleton, dependencies, folder structure, .env.example, README, and memory files created. |
| 1      | Event bus and event definitions                            | Pending | -          | utils/events.js and event catalog                                                                 |
| 2      | Error handling, logging, and validation middleware         | Pending | -          | AppError, asyncHandler, pino logger, zod validator                                                |
| 3      | Database connection and health check                       | Pending | -          | Mongoose connection with replica set support and /api/health endpoint                             |
| 4      | Economy config and time utilities                          | Pending | -          | src/config/economy.js, utils/time.js with Asia/Kolkata clock                                      |
| 5      | User model and authentication                              | Pending | -          | User schema, student/requester signup, login, JWT cookie/bearer                                   |
| 6      | Moderator seed script and role-based access control        | Pending | -          | scripts/seedModerator.js, role authorization middleware                                           |
| 7      | User profile management and completion rewards             | Pending | -          | Profile update endpoints and one-time profile completion bonus                                    |
| 8      | CoinLedger model and ledgerService                         | Pending | -          | Append-only ledger, balance queries, idempotent transactions                                      |
| 9      | Economy rules enforcement                                  | Pending | -          | Daily earning cap, signup bonus award                                                             |
| 10     | Project model and schema indexes                           | Pending | -          | Project schema, tags, indexes, paid label & amount                                                |
| 11     | Project state machine                                      | Pending | -          | services/projectStateMachine.js transition validator                                              |
| 12     | Project creation and draft management                      | Pending | -          | Requester draft endpoints and validation                                                          |
| 13     | Project publishing and moderation                          | Pending | -          | Publishing transitions and moderator review flow                                                  |
| 14     | Project listing, search, filtering, and pagination         | Pending | -          | /api/projects with query filters, pagination, lean()                                              |
| 15     | Premium pass model and purchase service                    | Pending | -          | 7-day and 30-day pass purchases via coin ledger                                                   |
| 16     | Early access window logic                                  | Pending | -          | 6-hour early access window check for premium users                                                |
| 17     | Project application flow and stake handling                | Pending | -          | Student task application with paid-work stake                                                     |
| 18     | Application boost feature                                  | Pending | -          | 10 coin application boost (one per week limit)                                                    |
| 19     | Project assignment and status transition                   | Pending | -          | Requester accepts application -> project assigned                                                 |
| 20     | Task submission and file link attachments                  | Pending | -          | Student submits work (links only, no file uploads)                                                |
| 21     | Task revision requests and re-submission flow              | Pending | -          | Requester requests revision <-> student re-submits                                                |
| 22     | Task acceptance and completion rewards                     | Pending | -          | Acceptance, coin rewards (+20, +15 first task), stake refund                                      |
| 23     | Task closure and cancellation transitions                  | Pending | -          | Final closed states and failure handling                                                          |
| 24     | Rating and feedback service                                | Pending | -          | 1-5 star reviews, 4/5 star bonus (+5 coins)                                                       |
| 25     | Streaks calculation service and milestone rewards          | Pending | -          | Daily activity tracking, 7-day (+10) and 30-day (+50) rewards                                     |
| 26     | LLM client base service and provider abstraction           | Pending | -          | services/llm/llmClient.js with mock and API provider support                                      |
| 27     | AI budget tracking and daily cap enforcement               | Pending | -          | Daily request cap and monthly budget guardrails                                                   |
| 28     | Rule-based match scoring engine                            | Pending | -          | Deterministic scoring algorithm comparing skills and project tags                                 |
| 29     | AI match explanation generator                             | Pending | -          | LLM rephrasing with prompt guardrails and non-AI fallback                                         |
| 30     | AI task drafting assistant                                 | Pending | -          | Task scope drafting assistant for requesters with non-AI fallback                                 |
| 31     | Email notification service and templates                   | Pending | -          | Nodemailer transport with mock provider fallback                                                  |
| 32     | Event bus listeners for project and coin events            | Pending | -          | services/listeners/ handlers for decoupled reactions                                              |
| 33     | Event bus listeners for streaks, notifications, and badges | Pending | -          | Event listeners for user activity and rewards                                                     |
| 34     | Scheduled jobs (cron)                                      | Pending | -          | Daily streak evaluations, pass expirations via node-cron                                          |
| 35     | Security hardening                                         | Pending | -          | Helmet, CORS, mongo-sanitize, rate limiting                                                       |
| 36     | CAPTCHA verification middleware                            | Pending | -          | Bot mitigation on signup/login with mock provider                                                 |
| 37     | Postman collection and environment setup                   | Pending | -          | Complete API collection in docs/postman/                                                          |
| 38     | Integration test suite: Auth and user workflows            | Pending | -          | Supertest test suite for authentication and profiles                                              |
| 39     | Integration test suite: Project lifecycle                  | Pending | -          | Supertest test suite for end-to-end state transitions                                             |
| 40     | Integration test suite: Ledger and economy                 | Pending | -          | Supertest and unit tests for coin rules and concurrency                                           |
| 41     | End-to-end (E2E) workflow testing and final verification   | Pending | -          | Full campus micro-work user journeys and audit                                                    |

## Decisions

- Used ECMAScript modules (`"type": "module"`) natively in Node.js 20+ with Jest configured for ES module testing via `--experimental-vm-modules`.
- Pinned Express to version 4 (`^4.21.2` / `^4.22.x`) per architectural constraint; avoided Express 5.
- Adopted Mongoose 8 (`^8.x`) for data modeling and transactions.
- Set up directory skeleton with `.gitkeep` files to ensure all architectural tiers are version-tracked from day one.
- Configured ESLint with flat config (`eslint.config.js`) and Prettier (`.prettierrc`) for code quality.

## Known gaps

- Feature code (routes, controllers, services, models) has intentionally not been written in prompt 0.
- Event catalog in `docs/CONTEXT.md` will be defined in Prompt 1.
- Initial API specification document `docs/API.md` will be created as routes are implemented starting in upcoming prompts.
