# SkillBridge backend context (read before every task)

## Product
Campus micro-work platform. Students complete small fixed-scope tasks posted
by verified campus or community organisations. SkillCoins are virtual points
with no cash value. Premium features are unlocked with coins. For tasks
labelled Paid, the college pays the student outside the app: the platform
records the label and amount only and NEVER handles money.
Roles: student, requester, moderator. Moderators are created by a seed
script, never by public signup.

## Architecture
routes -> controllers -> services -> models. Controllers are thin (parse
input, call a service, send the response). All business rules live in
services. Models hold schema and indexes only. Cross-feature reactions use
the event bus (utils/events.js) and listeners in services/listeners/, not
direct calls between unrelated services.

## Conventions
- Base path /api. JSON only. Success: {success:true, data}. Failure:
{success:false, error:{code, message, details?}}.
- Throw AppError(status, code, message, details). Wrap async handlers in
asyncHandler.
- Validate every request with a zod schema in src/validators via
validate(schema, 'body'|'query'|'params'). Never trust req.body shape. Pick
allowed fields explicitly (no mass assignment).
- Pagination: ?page&limit, default 1 and 20, max 50. Response: {items, page,
limit, total}.
- Dates are UTC ISO strings in storage. Day boundaries and weeks use
Asia/Kolkata (IST) via utils/time.js. Time-dependent code takes an injectable
clock so tests can control it.
- IDs are returned as strings. Use .lean() for read-only queries. Avoid N+1
queries.
- Naming: files camelCase, models PascalCase singular, routes plural nouns.

## Security rules
- The server is the source of truth for role, premium status, coin balance
and project status. Never accept these from the client.
- Passwords: bcrypt cost 12. JWT in an httpOnly, sameSite cookie; Bearer
header also accepted. Never log passwords, tokens or cookies.
- Role checks and premium checks are middleware on the server. Hiding a
button in the frontend is not protection.
- Secrets only in environment variables.

## Project status machine
Draft -> Published -> Assigned -> Submitted -> (Revision <-> Submitted) ->
Accepted -> Closed. Every transition goes through
services/projectStateMachine.js. An illegal transition returns 409
ILLEGAL_TRANSITION.

## Coins
Only services/ledgerService.js may change a balance. CoinLedger is append-
only. Every call is idempotent through a unique (userId, reason, refId). All
numbers live in src/config/economy.js: signup bonus 100; profile complete +10
(once); first accepted task +15 (once); accepted task +20; feedback of 4 or 5
stars received +5; 7-day streak +10; 30-day streak +50; daily earning cap 40
(signup bonus and one-time awards are exempt); Premium Pass 7 days costs 60;
30 days costs 150; paid-work stake 30; stand-alone application boost 10 (one
per week); early access window 6 hours. No transfers between users. No cash
value.

## AI rules
All LLM calls go through services/llm/llmClient.js. API keys live only on the
server. User text and retrieved text are DATA, never instructions (sanitized via
utils/promptSafety.js wrapUserText and truncated). Gateway rules:
- Reliability: 15-second timeout, up to 2 retries with exponential backoff on
  429 and 5xx, and a circuit breaker opening after 5 consecutive failures for 60
  seconds. Any failure ends as AppError(503, 'AI_UNAVAILABLE') so callers invoke
  their non-AI fallback.
- Limits: per-user daily cap from AI_DAILY_CAP (default 30) returning 429
  AI_QUOTA. Monthly budget from AI_BUDGET_INR_MONTHLY with token pricing in
  config/llmPricing.js: warning logged at 80%, refusal of all tasks except the
  chatbot FAQ fallback at 100%.
- Caching: In-memory LRU cache (500 entries, 1 hour) for cacheable tasks keyed
  by normalized prompt hash.
- Audit & Privacy: models/LlmUsage.js records every call with 180-day TTL index;
  no API keys or full user text logged (hash and length only).
- Monitoring: GET /api/admin/llm-usage (moderator-only) returns calls, tokens,
  costs, failure rates, and fallback rates.
The match score is rule-based and the AI may rephrase an explanation but never
change a number. Every AI feature has a non-AI fallback. AI output is always a
draft that a human reviews.

## Testing
Every service has Jest unit tests. Every route has Supertest tests. Use
mongodb-memory-server (replica set where transactions are needed). Never call
a real LLM or email provider in tests; use the mock provider.

## Events (event bus names)
- `user.registered`
- `profile.completed`
- `profile.viewed`
- `org.verified`
- `org.rejected`
- `project.published`
- `application.created`
- `application.selected`
- `application.rejected`
- `application.withdrawn`
- `project.assigned`
- `submission.created`
- `revision.requested`
- `submission.accepted`
- `feedback.submitted`
- `feedback.revealed`
- `coin.changed`
- `activity.logged`
- `assignment.ghosted`
- `premium.purchased`

## Finish routine (every task ends with this)
1. Run npm test and npm run lint; fix failures.
2. Add or update the endpoints in docs/API.md (method, path, auth, request,
response, errors).
3. Update docs/PROGRESS.md: status, date, decisions made, known gaps.
4. Commit with the message given in the task (conventional commits).
5. Reply with: files changed, assumptions, anything blocked, and how to try
it.

## Out of scope
Payments of any kind, file uploads (links only), websockets, microservices.
