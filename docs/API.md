# SkillBridge API Documentation

Base path: `/api`

All requests and responses use JSON (`application/json`).

---

## Security Policies & Limits

All routes under `/api` inherit the following baseline security controls:

### 1. HTTP Security Headers
- Protected via **Helmet**:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: SAMEORIGIN`
  - Strict Content Security Policy (CSP) & HSTS in production.
  - `X-Powered-By` header is explicitly stripped.

### 2. Cross-Origin Resource Sharing (CORS)
- **Allowlist Only**: Configured strictly via `CLIENT_ORIGIN` (e.g. `http://localhost:3000`).
- **No Wildcards**: Wildcard `*` origins are forbidden.
- **Credentials**: `credentials: true` enabled for cross-origin authenticated requests with cookies.
- **Exposed Headers**: `x-request-id` is exposed for request tracing.

### 3. Injection Sanitization
- Input payloads in `req.body`, `req.query`, and `req.params` are sanitized via `express-mongo-sanitize`, removing or replacing prohibited MongoDB query operator keys (keys starting with `$` or containing `.`).

### 4. Rate Limiting
All rate limits return HTTP `429 Too Many Requests` with the standard error envelope `{ success: false, error: { code: "RATE_LIMITED", message: "..." } }`.
- **Global Limiter**: 300 requests per 15 minutes per IP (configurable via `RATE_LIMIT_GLOBAL_MAX` and `RATE_LIMIT_GLOBAL_WINDOW_MS`), applied across all `/api` routes.
- **Auth Limiter**: 10 requests per 15 minutes per IP (configurable via `RATE_LIMIT_AUTH_MAX` and `RATE_LIMIT_AUTH_WINDOW_MS`), applied to authentication endpoints.
- **AI Limiter**: 20 requests per hour per user ID (with IP fallback) (configurable via `RATE_LIMIT_AI_MAX` and `RATE_LIMIT_AI_WINDOW_MS`), applied to AI/LLM routes.
- **Report Limiter**: 20 requests per 15 minutes per user ID (with IP fallback), applied to `POST /api/reports`.

### 5. Cookies
- Auth JWT cookies are built with `httpOnly: true`, `secure: true` in production, and `sameSite` set to `lax` (development) or `none`/`strict` (production), with `maxAge` matching `JWT_EXPIRES_IN`.

### 6. Transactional Email Service & Event Triggers
Transactional emails are dispatched asynchronously via `services/emailService.js` without blocking request handling:
- **Provider Adapters**: Selected via `EMAIL_PROVIDER`: `console` (development/tests, logs without raw PII) or `smtp` (Nodemailer using `SMTP_URL`).
- **Events Dispatching Emails**:
  - `org.verified`: Sends `org_verified` template to organisation owner when verified by a moderator.
  - `org.rejected`: Sends `org_rejected` template to organisation owner with rejection reason when rejected by a moderator.
  - `project.assigned`: Sends `task_assigned` template to selected student upon assignment.
  - `deadlineReminders` (scheduled daily job): Sends `deadline_reminder` template to assigned students for tasks due within 48 hours.
  - `password_reset`: Dispatches `password_reset` template containing secure reset link (essential, always delivered).
- **User Notification Preference**:
  - `User.emailNotifications` (boolean, default `true`).
  - Honoured for all non-essential emails (skipped if set to `false`).
  - Essential recovery emails (`password_reset`) are never skipped.
- **Reliability & Privacy**:
  - Automatic retries up to 3 attempts with exponential backoff on delivery failure.
  - Failure never bubbles into callers or disrupts API responses.
  - Delivery outcomes recorded in `EmailLog` with a 90-day TTL index.
  - Recipient emails are hashed and anonymized in logs (`<hash>@<domain>`).

### 7. CAPTCHA Verification
Server-side CAPTCHA verification protects public, abuse-prone authentication routes against automated bot spam and brute-force attempts:
- **Provider Choices**: Selected via `CAPTCHA_PROVIDER`:
  - `off` (or `mock`): Verification passes through without requiring a token (used in development and automated testing).
  - `turnstile`: Cloudflare Turnstile verification (`https://challenges.cloudflare.com/turnstile/v0/siteverify`).
  - `recaptcha`: Google reCAPTCHA verification (`https://www.google.com/recaptcha/api/siteverify`).
- **Protected Routes**:
  - `POST /api/auth/register` (before registration handler).
  - `POST /api/auth/forgot-password` (after rate limiter, before reset link dispatch).
- **Frontend Widget Integration**:
  - The client application embeds the corresponding provider widget (e.g. Cloudflare Turnstile or Google reCAPTCHA widget).
  - Upon challenge completion, the frontend widget obtains a response token and sends it in the JSON request body as `captchaToken`.
- **Security & Reliability Rules**:
  - Verification secrets (`CAPTCHA_SECRET`) are kept strictly on the backend and never exposed to the client.
  - Verification requests to the provider API enforce a strict 5-second timeout (`AbortSignal.timeout(5000)`).
  - Missing or invalid `captchaToken` returns `400 CAPTCHA_FAILED`.
  - In production mode, any verification provider outage fails closed (rejects with `400 CAPTCHA_FAILED`) and logs the failure.

### 8. LLM Gateway & Safe AI Execution
All platform AI features interact with LLMs through the centralized `services/llm/llmClient.js` gateway:
- **Provider Abstraction**: Multi-provider support (Gemini, OpenAI, Claude, and deterministic Mock) selected by `LLM_PROVIDER` and `LLM_MODEL`.
- **Reliability & Circuit Breaking**:
  - 15-second per-request timeout.
  - Up to 2 retries with exponential backoff on HTTP 429 and 5xx errors.
  - Circuit breaker trips after 5 consecutive failures, opening for 60 seconds.
  - Failures normalize to `503 AI_UNAVAILABLE` so callers fall back to deterministic non-AI routines.
- **Quota & Budget Guards**:
  - Daily per-user request cap (`AI_DAILY_CAP`, default 30) returns `429 AI_QUOTA`.
  - Monthly platform budget (`AI_BUDGET_INR_MONTHLY` with `config/llmPricing.js`): logs warning at 80%, refuses tasks except chatbot FAQ fallback at 100%.
- **In-Memory LRU Cache**: 500 entries with 1-hour TTL for tasks flagged cacheable, keyed by SHA-256 prompt hash.
- **Prompt Safety & Privacy**:
  - User inputs wrapped in `<user_data>` tags via `wrapUserText` enforcing data-only treatment.
  - Overlong inputs truncated (`truncateInput`).
  - No raw prompt text or secrets recorded in logs; `LlmUsage` tracks metadata, tokens, latency, cost, and SHA-256 hash with 180-day TTL.

---

## Standard Envelopes

### Success Envelope

```json
{
  "success": true,
  "data": { ... }
}
```

### Error Envelope

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description of error",
    "details": [
      {
        "field": "fieldName",
        "message": "Specific issue with field"
      }
    ]
  }
}
```

---

## Endpoints

### 1. Health Check (Liveness Probe)

Checks system availability, process uptime, and database connection state.

- **Method**: `GET`
- **Path**: `/api/health`
- **Auth**: None (Public)
- **Headers**:
  - `x-request-id` _(optional)_: Unique tracing identifier. Generated automatically if omitted.
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "status": "ok",
      "uptime": 12.45,
      "db": "connected"
    }
  }
  ```
  _(Note: `db` values can be `"connected"`, `"connecting"`, `"disconnected"`, or `"disconnecting"`)_
- **Errors**:
  - `500 INTERNAL_ERROR`: System error while checking state.

### 2. Readiness Check (Readiness Probe)

Checks system readiness to accept client traffic, verifying database ping latency, background job status, and LLM provider mode.

- **Method**: `GET`
- **Path**: `/api/health/ready`
- **Auth**: None (Public)
- **Headers**:
  - `x-request-id` _(optional)_: Unique tracing identifier. Generated automatically if omitted.
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "status": "ready",
      "uptime": 14.82,
      "database": {
        "status": "connected",
        "pingMs": 5
      },
      "jobs": {
        "status": "not configured"
      },
      "llm": {
        "provider": "mock",
        "mode": "mock"
      }
    }
  }
  ```
- **Errors**:
  - `503 SERVICE_UNAVAILABLE`: Returned when critical dependencies (such as the database connection) are unavailable:
    ```json
    {
      "success": false,
      "error": {
        "code": "SERVICE_UNAVAILABLE",
        "message": "Service not ready: database connection unavailable",
        "details": {
          "status": "not_ready",
          "database": {
            "status": "disconnected"
          },
          "jobs": {
            "status": "not configured"
          },
          "llm": {
            "provider": "mock",
            "mode": "mock"
          }
        }
      }
    }
    ```

### 3. User Registration
Registers a new student or requester account. Sets an `httpOnly` authentication cookie and returns the user object and signed JWT. Emits `user.registered` event.

- **Method**: `POST`
- **Path**: `/api/auth/register`
- **Auth**: None (Public)
- **Rate Limit**: Inherits Global Limiter
- **Request Body**:
  ```json
  {
    "name": "Jane Doe",
    "email": "jane@campus.edu",
    "password": "Password123!",
    "role": "student",
    "college": "College of Technology"
  }
  ```
  _(Note: `role` must be `"student"` or `"requester"`. `college` is optional. `password` must be >= 8 chars with at least one letter and one number.)_
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "671cc2...",
        "name": "Jane Doe",
        "email": "jane@campus.edu",
        "role": "student",
        "college": "College of Technology",
        "premiumUntil": null,
        "isPremium": false
      },
      "token": "eyJhbGciOi..."
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing or malformed fields, weak password, or illegal role.
  - `409 DUPLICATE`: Email address is already registered.

### 4. User Login
Authenticates an existing user via email and password. Sets an `httpOnly` cookie.

- **Method**: `POST`
- **Path**: `/api/auth/login`
- **Auth**: None (Public)
- **Rate Limit**: Auth Limiter (10 requests per 15 minutes per IP)
- **Request Body**:
  ```json
  {
    "email": "jane@campus.edu",
    "password": "Password123!"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "671cc2...",
        "name": "Jane Doe",
        "email": "jane@campus.edu",
        "role": "student",
        "college": "College of Technology",
        "premiumUntil": null,
        "isPremium": false
      },
      "token": "eyJhbGciOi..."
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Email or password omitted/malformed.
  - `401 INVALID_CREDENTIALS`: Email not found or incorrect password.
  - `403 ACCOUNT_SUSPENDED`: User account has been suspended by a moderator.
  - `429 RATE_LIMITED`: Exceeded 10 attempts in 15 minutes.

### 4b. Google Sign-In
Verifies a Google ID token against `GOOGLE_CLIENT_ID`, sets the `httpOnly` JWT cookie, and returns `{ user, token }` matching `POST /api/auth/login`. Rejects moderator accounts (`403 FORBIDDEN_ROLE` for existing moderators, `422 VALIDATION_ERROR` for `role=moderator`) and emits `user.registered` on new user creation (granting the 100 SkillCoin signup bonus once to new students).

- **Method**: `POST`
- **Path**: `/api/auth/google`
- **Auth**: None (Public)
- **Rate Limit**: Auth Limiter (10 requests per 15 minutes per IP)
- **Request Body**:
  ```json
  {
    "credential": "<google_id_token>",
    "role": "student",
    "college": "College of Technology"
  }
  ```
  (`role` and `college` are optional for existing/linked users, required for new users.)
- **Success Response** (`200 OK` for existing/linked user, `201 Created` for new user):
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "671cc2...",
        "name": "Jane Doe",
        "email": "jane@campus.edu",
        "role": "student",
        "college": "College of Technology",
        "premiumUntil": null,
        "isPremium": false,
        "coinBalance": 0
      },
      "token": "eyJhbGciOi..."
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing `credential`.
  - `401 INVALID_GOOGLE_TOKEN`: Invalid, expired, wrong-audience, or unverified-email Google token.
  - `403 FORBIDDEN_ROLE`: Existing moderator accounts cannot sign in with Google.
  - `403 ACCOUNT_SUSPENDED`: User account has been suspended by a moderator.
  - `409 NEEDS_PROFILE`: New Google user missing `role` or `college`; `error.details` contains `{ "email": "...", "name": "..." }`.
  - `422 VALIDATION_ERROR`: Invalid `role` (only `student` or `requester` allowed).
  - `429 RATE_LIMITED`: Exceeded 10 attempts in 15 minutes.
  - `501 GOOGLE_AUTH_DISABLED`: `GOOGLE_CLIENT_ID` is not configured.

### 5. User Logout
Clears the JWT authentication cookie.

- **Method**: `POST`
- **Path**: `/api/auth/logout`
- **Auth**: None
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "message": "Logged out successfully"
    }
  }
  ```

### 6. Get Current User Profile
Returns the profile and freshly computed `isPremium` status for the authenticated user.

- **Method**: `GET`
- **Path**: `/api/me`
- **Auth**: Required (`Cookie: token=...` or `Authorization: Bearer <token>`)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "671cc2...",
      "name": "Jane Doe",
      "email": "jane@campus.edu",
      "role": "student",
      "college": "College of Technology",
      "premiumUntil": null,
      "isPremium": false
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `401 TOKEN_EXPIRED`: JWT token has expired.
  - `401 TOKEN_REVOKED`: Token version mismatch (e.g. after global sign out).
  - `403 ACCOUNT_SUSPENDED`: Account suspended.

### 7. Request Password Reset (Forgot Password)
Requests a secure single-use password reset link. Always returns HTTP `202 Accepted` with an identical generic message regardless of whether the email address exists in the system. Executes constant-time comparable cryptographic operations on non-existent accounts to eliminate timing side-channels.

- **Method**: `POST`
- **Path**: `/api/auth/forgot-password`
- **Auth**: None (Public)
- **Rate Limit**: `authLimiter` (10 req / 15 min per IP)
- **Request Body**:
  ```json
  {
    "email": "student@univ.edu"
  }
  ```
- **Success Response** (`202 Accepted`):
  ```json
  {
    "success": true,
    "data": {
      "message": "If an account with that email exists, password reset instructions have been sent."
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid or missing email address.
  - `429 RATE_LIMITED`: Exceeded auth rate limit.

### 8. Reset Password with Token
Resets the account password using an unexpired, single-use reset token. Increments `User.tokenVersion` to revoke all active sessions across devices and clears all other reset tokens for the user.

- **Method**: `POST`
- **Path**: `/api/auth/reset-password`
- **Auth**: None (Public)
- **Request Body**:
  ```json
  {
    "token": "7a3f8902c1b4e5d6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0",
    "password": "NewSecurePassword123"
  }
  ```
- **Password Requirements**:
  - Minimum 8 characters.
  - At least one letter and one number (`/^(?=.*[A-Za-z])(?=.*\d).{8,}$/`).
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "message": "Password has been successfully reset. Please log in with your new password."
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing token or password fails validation requirements.
  - `400 INVALID_OR_EXPIRED_TOKEN`: Token is invalid, already used, or expired (30-minute validity window).

### 9. Create Organisation
Creates an organisation profile for the authenticated requester. Each requester can create at most one organisation. Newly created organisations default to `pending` status.

- **Method**: `POST`
- **Path**: `/api/orgs`
- **Auth**: Required (`role: requester`)
- **Rate Limit**: Inherits Global Limiter
- **Request Body**:
  ```json
  {
    "name": "Robotics Club",
    "type": "club",
    "description": "Campus robotics research and competition team",
    "contactEmail": "robotics@campus.edu",
    "website": "https://robotics.campus.edu"
  }
  ```
  _(Note: `type` must be one of `"department"`, `"club"`, `"ngo"`, or `"other"`. `description` is optional and capped at 600 chars. `website` is optional and validated as a valid URL.)_
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724a1...",
      "ownerId": "671cc2...",
      "name": "Robotics Club",
      "type": "club",
      "description": "Campus robotics research and competition team",
      "contactEmail": "robotics@campus.edu",
      "website": "https://robotics.campus.edu",
      "status": "pending",
      "verifiedBy": null,
      "verifiedAt": null,
      "rejectionReason": null,
      "ratingAvg": 0,
      "ratingCount": 0,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing or invalid fields (e.g. invalid type, invalid email, description > 600 chars, malformed website URL).
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User does not possess the `requester` role.
  - `409 DUPLICATE`: Requester already owns an organisation.

### 10. Get My Organisation
Retrieves the organisation belonging to the currently authenticated requester.

- **Method**: `GET`
- **Path**: `/api/orgs/me`
- **Auth**: Required (`role: requester`)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724a1...",
      "ownerId": "671cc2...",
      "name": "Robotics Club",
      "type": "club",
      "description": "Campus robotics research and competition team",
      "contactEmail": "robotics@campus.edu",
      "website": "https://robotics.campus.edu",
      "status": "pending",
      "verifiedBy": null,
      "verifiedAt": null,
      "rejectionReason": null,
      "ratingAvg": 0,
      "ratingCount": 0,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User is not a requester.
  - `404 ORG_NOT_FOUND`: Requester has not created an organisation yet.

### 11. Update My Organisation
Updates details of the authenticated requester's organisation.
- If the organisation is `pending`, all fields can be updated.
- If the organisation is `rejected`, updating details resubmits the organisation, moving `status` back to `pending` and clearing `rejectionReason`.
- If the organisation is `verified`, only `description` and `website` may be changed; attempts to change any other field return `400 FIELD_RESTRICTION`.

- **Method**: `PUT`
- **Path**: `/api/orgs/me`
- **Auth**: Required (`role: requester`)
- **Request Body**:
  ```json
  {
    "description": "Updated team description",
    "website": "https://robotics.campus.edu"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724a1...",
      "ownerId": "671cc2...",
      "name": "Robotics Club",
      "type": "club",
      "description": "Updated team description",
      "contactEmail": "robotics@campus.edu",
      "website": "https://robotics.campus.edu",
      "status": "pending",
      "verifiedBy": null,
      "verifiedAt": null,
      "rejectionReason": null,
      "ratingAvg": 0,
      "ratingCount": 0,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:05:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Field validation failure.
  - `400 FIELD_RESTRICTION`: Verified organisation attempted to modify fields other than `description` and `website`.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User is not a requester.
  - `404 ORG_NOT_FOUND`: Requester does not own an organisation.

### 12. List Organisations (Moderator Review)
Lists registered organisations for moderation review with optional status filtering and pagination.

- **Method**: `GET`
- **Path**: `/api/admin/orgs?status={pending|verified|rejected}&page=1&limit=20`
- **Auth**: Required (`role: moderator`)
- **Query Parameters**:
  - `status` _(optional)_: Filter by status (`pending`, `verified`, or `rejected`).
  - `page` _(optional, default: 1)_: Page number.
  - `limit` _(optional, default: 20, max: 50)_: Number of items per page.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "6724a1...",
          "ownerId": "671cc2...",
          "name": "Robotics Club",
          "type": "club",
          "description": "Campus robotics research and competition team",
          "contactEmail": "robotics@campus.edu",
          "website": "https://robotics.campus.edu",
          "status": "pending",
          "verifiedBy": null,
          "verifiedAt": null,
          "rejectionReason": null,
          "ratingAvg": 0,
          "ratingCount": 0,
          "createdAt": "2026-11-02T10:00:00.000Z",
          "updatedAt": "2026-11-02T10:00:00.000Z"
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 1
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid query parameters.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User does not possess the `moderator` role.

### 13. Verify or Reject Organisation
Approves or rejects a requester organisation. Writing the decision appends an entry to the append-only `AuditLog` and emits `org.verified` or `org.rejected` on the event bus. Requesters cannot verify their own organisation.

- **Method**: `PATCH`
- **Path**: `/api/admin/orgs/:id/verify`
- **Auth**: Required (`role: moderator`)
- **Request Body (Approve)**:
  ```json
  {
    "decision": "approve"
  }
  ```
- **Request Body (Reject - reason required)**:
  ```json
  {
    "decision": "reject",
    "reason": "Missing proof of campus affiliation"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724a1...",
      "ownerId": "671cc2...",
      "name": "Robotics Club",
      "type": "club",
      "description": "Campus robotics research and competition team",
      "contactEmail": "robotics@campus.edu",
      "website": "https://robotics.campus.edu",
      "status": "verified",
      "verifiedBy": "671cc9...",
      "verifiedAt": "2026-11-02T10:10:00.000Z",
      "rejectionReason": null,
      "ratingAvg": 0,
      "ratingCount": 0,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:10:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid decision or missing reason when decision is `reject`.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User is not a moderator.
  - `403 CANNOT_VERIFY_SELF`: Moderator owns the organisation and cannot self-verify.
  - `404 ORG_NOT_FOUND`: Organisation with given `:id` does not exist.

---

### 14. Get Wallet
Retrieves the authenticated user's current SkillCoins cached balance and the 10 most recent ledger entries, ordered newest first.

- **Method**: `GET`
- **Path**: `/api/wallet`
- **Auth**: Required (`student`, `requester`, or `moderator`)
- **Headers**:
  - `Authorization: Bearer <token>` or session cookie
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "balance": 100,
      "entries": [
        {
          "id": "6724a2...",
          "userId": "6724a1...",
          "delta": 100,
          "type": "earn",
          "reason": "signup_bonus",
          "refId": "6724a1...",
          "balanceAfter": 100,
          "meta": {
            "note": "Student registration bonus",
            "capped": false,
            "requestedAmount": 100,
            "creditedAmount": 100,
            "skippedAmount": 0
          },
          "createdAt": "2026-11-02T10:00:00.000Z"
        }
      ]
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `404 USER_NOT_FOUND`: Authenticated user not found.

---

### 15. Get Wallet History
Retrieves paginated history of the authenticated user's coin ledger entries, sorted newest first.

- **Method**: `GET`
- **Path**: `/api/wallet/history`
- **Auth**: Required (`student`, `requester`, or `moderator`)
- **Headers**:
  - `Authorization: Bearer <token>` or session cookie
- **Query Parameters**:
  - `page` _(optional, integer, default: 1)_: Page number.
  - `limit` _(optional, integer, default: 20, max: 50)_: Number of entries per page.
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "6724a2...",
          "userId": "6724a1...",
          "delta": 100,
          "type": "earn",
          "reason": "signup_bonus",
          "refId": "6724a1...",
          "balanceAfter": 100,
          "meta": {
            "capped": false
          },
          "createdAt": "2026-11-02T10:00:00.000Z"
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 1
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid `page` or `limit` parameter.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.

---

### 16. Search Skills Vocabulary
Retrieves the controlled skills vocabulary across 8 categories with optional autocomplete query and category filters.

- **Method**: `GET`
- **Path**: `/api/skills?q=&category=`
- **Auth**: None (Public)
- **Query Parameters**:
  - `q` _(optional, string)_: Filter skills matching query term in slug or label.
  - `category` _(optional, string)_: Filter skills by category (`design`, `web`, `data`, `writing`, `research`, `communication`, `sustainability`, `video`).
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": [
      {
        "slug": "react",
        "label": "React",
        "category": "web"
      },
      {
        "slug": "figma",
        "label": "Figma",
        "category": "design"
      }
    ]
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Malformed query parameters.

---

### 16.1. Normalize Skill String
Normalizes arbitrary user skill inputs (e.g., typos, aliases) into approved canonical skill vocabulary slugs using exact, alias, and fuzzy distance matching.

- **Method**: `POST`
- **Path**: `/api/skills/normalize`
- **Auth**: Required (`authenticate`, rate-limited via `aiLimiter`)
- **Headers**:
  - `Authorization: Bearer <token>` or session cookie
  - `Content-Type: application/json`
- **Request Body**:
  ```json
  {
    "skill": "react development"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "normalized": "react",
      "strategy": "alias",
      "confidence": 0.95
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Skill string missing or exceeds 100 characters.
  - `401 UNAUTHORIZED`: Authentication required.
  - `429 RATE_LIMITED`: AI rate limit exceeded.

---

### 17. Get My Student Profile
Retrieves the authenticated student's full profile including email, skills, links, and completeness award status.

- **Method**: `GET`
- **Path**: `/api/students/me`
- **Auth**: Required (`role: student`)
- **Headers**:
  - `Authorization: Bearer <token>` or session cookie
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724b1...",
      "userId": "6724a1...",
      "bio": "Passionate computer science student specializing in web engineering.",
      "skills": [
        { "name": "react", "level": 4 },
        { "name": "python", "level": 3 }
      ],
      "interests": ["Open Source", "Clean Energy"],
      "sdgInterests": [4, 7, 13],
      "weeklyHours": 15,
      "links": [
        { "label": "Portfolio", "url": "https://alice.dev" }
      ],
      "passportVisible": false,
      "profileCompletedAwarded": true,
      "ratingAvg": 0,
      "ratingCount": 0,
      "onTimeRate": 0,
      "tasksCompleted": 0,
      "name": "Alice Student",
      "email": "alice@campus.edu",
      "college": "School of Engineering",
      "hidden": false,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:05:00.000Z"
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User does not possess the `student` role.

---

### 18. Update My Student Profile
Updates the authenticated student's profile details. Validates skill vocabulary slugs (levels 1-5, max 15, no duplicates), links (max 5, http/https only), weekly hours (0-40), and bio (max 500 chars). Evaluates completeness criteria and emits `profile.completed` domain event when first completed.

- **Method**: `PUT`
- **Path**: `/api/students/me`
- **Auth**: Required (`role: student`)
- **Headers**:
  - `Authorization: Bearer <token>` or session cookie
- **Request Body**:
  ```json
  {
    "bio": "Passionate computer science student specializing in web engineering.",
    "skills": [
      { "name": "react", "level": 4 },
      { "name": "python", "level": 3 },
      { "name": "figma", "level": 2 }
    ],
    "interests": ["Open Source", "Climate Tech"],
    "sdgInterests": [4, 7, 13],
    "weeklyHours": 15,
    "links": [
      { "label": "Portfolio", "url": "https://alice.dev" }
    ],
    "college": "School of Engineering"
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724b1...",
      "userId": "6724a1...",
      "bio": "Passionate computer science student specializing in web engineering.",
      "skills": [
        { "name": "react", "level": 4 },
        { "name": "python", "level": 3 },
        { "name": "figma", "level": 2 }
      ],
      "interests": ["Open Source", "Climate Tech"],
      "sdgInterests": [4, 7, 13],
      "weeklyHours": 15,
      "links": [
        { "label": "Portfolio", "url": "https://alice.dev" }
      ],
      "passportVisible": false,
      "profileCompletedAwarded": true,
      "ratingAvg": 0,
      "ratingCount": 0,
      "onTimeRate": 0,
      "tasksCompleted": 0,
      "name": "Alice Student",
      "email": "alice@campus.edu",
      "college": "School of Engineering",
      "hidden": false,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:10:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Unknown skill slug, duplicate skill, invalid level (< 1 or > 5), invalid URL protocol, or field limit exceeded.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User is not a student.

---

### 19. Update Student Visibility
Updates privacy and passport visibility preferences. `hidden` is stored on the `User` model; `passportVisible` is stored on the `StudentProfile` model.

- **Method**: `PATCH`
- **Path**: `/api/students/me/visibility`
- **Auth**: Required (`role: student`)
- **Headers**:
  - `Authorization: Bearer <token>` or session cookie
- **Request Body**:
  ```json
  {
    "hidden": true,
    "passportVisible": false
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "hidden": true,
      "passportVisible": false,
      "id": "6724b1...",
      "userId": "6724a1..."
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Empty body or non-boolean values.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User is not a student.

---

### 20. Get Public Student Profile
Retrieves public view of a student profile (with email stripped). If the student is hidden, only the student and moderators can view it (returns 404 for all others). On successful view by someone other than the owner, emits `profile.viewed` event.

- **Method**: `GET`
- **Path**: `/api/students/:id`
- **Auth**: Optional (Public or authenticated)
- **Parameters**:
  - `:id`: Student user ID or profile ID.
- **Query Parameters**:
  - `source` (optional): View origin enum `search|direct|application` (default `direct`).
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724b1...",
      "userId": "6724a1...",
      "bio": "Passionate computer science student specializing in web engineering.",
      "skills": [
        { "name": "react", "level": 4 },
        { "name": "python", "level": 3 }
      ],
      "interests": ["Open Source", "Climate Tech"],
      "sdgInterests": [4, 7, 13],
      "weeklyHours": 15,
      "links": [
        { "label": "Portfolio", "url": "https://alice.dev" }
      ],
      "passportVisible": false,
      "profileCompletedAwarded": true,
      "ratingAvg": 0,
      "ratingCount": 0,
      "onTimeRate": 0,
      "tasksCompleted": 0,
      "name": "Alice Student",
      "college": "School of Engineering",
      "hidden": false,
      "createdAt": "2026-11-02T10:00:00.000Z",
      "updatedAt": "2026-11-02T10:10:00.000Z"
    }
  }
  ```
- **Errors**:
  - `404 STUDENT_NOT_FOUND`: Student does not exist or is marked hidden (and viewer is neither the owner nor a moderator).


---

## Scope Clarity Card & Project Lifecycle

### Scope Clarity Card Specification
The Scope Clarity Card (`scopeCard`) is embedded within every project document, capturing all necessary details for students to evaluate task alignment, requirements, effort, and deadlines:

| Field | Type | Rules & Constraints |
| ----- | ---- | ------------------- |
| `title` | String | Max 100 characters. Trimmed. |
| `summary` | String | Max 400 characters. Trimmed. High-level overview of the task. |
| `deliverable` | String | Max 300 characters. Trimmed. Concrete artifact expected upon submission. |
| `acceptanceCriteria` | String[] | 2 to 5 items required on publish. Specific checklist for review. |
| `skills` | Object[] | 1 to 6 items required on publish. Each item: `{ name: string (vocabulary slug), level: 1-5, weight: 1-3 }`. |
| `effortHours` | Integer | 1 to 40 hours. Estimated total commitment. |
| `dueDate` | Date / UTC ISO | Required on publish. Must be at least 2 days in the future from publication. |
| `compensation` | String Enum | `"paid"` or `"volunteer"`. |
| `amountInr` | Number | Required and positive (`> 0`) when `compensation === "paid"`. Money is never processed by SkillBridge; used for display only. |
| `revisionLimit` | Integer | 0 to 3 (default 2). Maximum revision rounds. |
| `sdgTags` | Integer[] | Optional list of UN Sustainable Development Goals (1-17). |
| `isGreen` | Boolean | Default `false`. Indicates green/sustainability micro-work. |
| `supervisorNote` | String | Max 200 characters. Guidance from organisation supervisor. |

---

### 21. Create Draft Project
Creates a new project in `Draft` status for an authenticated requester with a verified organisation. Partial Scope Clarity Cards are permitted on creation. Any client-sent `status` is strictly ignored.

- **Method**: `POST`
- **Path**: `/api/projects`
- **Auth**: Required (`role: requester` with verified organisation)
- **Request Body**:
  ```json
  {
    "title": "Campus Energy Audit Web Prototype",
    "summary": "Develop responsive dashboard prototype for college solar telemetry.",
    "deliverable": "GitHub repository with live demo link.",
    "isUrgent": false,
    "teamSize": 1,
    "compensation": "paid",
    "amountInr": 2500
  }
  ```
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6726...",
      "orgId": "6724...",
      "createdBy": "6720...",
      "status": "Draft",
      "isUrgent": false,
      "teamSize": 1,
      "removed": false,
      "scopeCard": {
        "title": "Campus Energy Audit Web Prototype",
        "summary": "Develop responsive dashboard prototype for college solar telemetry.",
        "deliverable": "GitHub repository with live demo link.",
        "acceptanceCriteria": [],
        "skills": [],
        "effortHours": null,
        "dueDate": null,
        "compensation": "paid",
        "amountInr": 2500,
        "revisionLimit": 2,
        "sdgTags": [],
        "isGreen": false,
        "supervisorNote": ""
      },
      "createdAt": "2026-11-02T16:00:00.000Z",
      "updatedAt": "2026-11-02T16:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Malformed fields or `amountInr` missing when `compensation === "paid"`.
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: User does not have `requester` role.
  - `403 ORG_NOT_VERIFIED`: Requester's organisation is pending, rejected, or missing.

### 22. Get Project by ID
Retrieves a project by ID. Published and subsequent status projects are visible according to the visibility filter: moderators, the project's owner, and premium pass holders see every Published task; free students only see tasks with `visibleToAllAt <= now`. Draft projects are restricted to the owner organisation and moderators. Removed projects are restricted to moderators.
For premium users viewing tasks before `visibleToAllAt`, a computed field `earlyAccess: true` is returned alongside `visibleToAllAt`. Non-premium users accessing a task directly before `visibleToAllAt` receive `404 PROJECT_NOT_FOUND`.

- **Method**: `GET`
- **Path**: `/api/projects/:id`
- **Auth**: Required (any authenticated role)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6726...",
      "status": "Published",
      "publishedAt": "2026-11-02T16:10:00.000Z",
      "visibleToAllAt": "2026-11-02T22:10:00.000Z",
      "earlyAccess": true,
      "scopeCard": { ... }
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: Draft projects viewed by non-owners.
  - `404 PROJECT_NOT_FOUND`: Project not found, removed, or in early-access window for non-premium viewers.
  ```json
  {
    "success": true,
    "data": {
      "id": "6726...",
      "orgId": "6724...",
      "createdBy": "6720...",
      "status": "Published",
      "publishedAt": "2026-11-02T16:05:00.000Z",
      "visibleToAllAt": "2026-11-02T16:05:00.000Z",
      "isUrgent": false,
      "teamSize": 1,
      "scopeCard": { ... }
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing.
  - `403 FORBIDDEN`: Attempting to view a Draft project owned by another organisation.
  - `404 PROJECT_NOT_FOUND`: Project does not exist or has been removed.

### 23. Update Project
Updates an existing project.
- **While Draft**: Owner can update any Scope Clarity Card fields, `isUrgent`, and `teamSize`. Status sent by client is strictly ignored.
- **While Published (with 0 applications)**: Owner can only edit `summary`, `deliverable`, and `acceptanceCriteria`. Any other field modification returns `400 FIELD_RESTRICTION`.
- **Other statuses**: Refused (`400 PROJECT_NOT_EDITABLE`).

- **Method**: `PUT`
- **Path**: `/api/projects/:id`
- **Auth**: Required (Owner requester with verified organisation)
- **Request Body**:
  ```json
  {
    "summary": "Updated project summary description.",
    "deliverable": "Updated deliverable requirements."
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6726...",
      "status": "Draft",
      "scopeCard": { ... }
    }
  }
  ```
- **Errors**:
  - `400 FIELD_RESTRICTION`: Attempting to edit locked fields on a Published project.
  - `400 CANNOT_EDIT_PROJECT_WITH_APPLICATIONS`: Published project has applications.
  - `403 FORBIDDEN`: Requester's organisation does not own this project.
  - `404 PROJECT_NOT_FOUND`: Project not found.

### 24. Publish Project
Validates the embedded Scope Clarity Card with strict rules (all fields required, valid vocabulary skills, `dueDate` at least 2 days in the future). Transitions status from `Draft` to `Published` via the project state machine, sets `publishedAt` and `visibleToAllAt = publishedAt + EARLY_ACCESS_HOURS` (default 6h, from economy rules) except when the task is urgent and volunteer where `visibleToAllAt = publishedAt`, and emits `project.published` event.
Requesters may set `isUrgent: true` at publish time.

- **Method**: `POST`
- **Path**: `/api/projects/:id/publish`
- **Auth**: Required (Owner requester with verified organisation)
- **Request Body**: Optional body with updates (e.g. `{ "isUrgent": true }` or Scope Card fields) to apply prior to strict validation.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6726...",
      "status": "Published",
      "isUrgent": false,
      "publishedAt": "2026-11-02T16:10:00.000Z",
      "visibleToAllAt": "2026-11-02T22:10:00.000Z",
      "scopeCard": { ... }
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Incomplete or invalid Scope Clarity Card (names each missing field).
  - `403 FORBIDDEN`: Requester does not own the project.
  - `404 PROJECT_NOT_FOUND`: Project not found.
  - `409 ILLEGAL_TRANSITION`: Project is not in `Draft` status.

### 25. Delete Project
Permanently deletes a project. Allowed only while the project is in `Draft` status.

- **Method**: `DELETE`
- **Path**: `/api/projects/:id`
- **Auth**: Required (Owner requester with verified organisation)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "message": "Project deleted successfully"
    }
  }
  ```
- **Errors**:
  - `400 CANNOT_DELETE_NON_DRAFT`: Attempting to delete a Published or active project.
  - `403 FORBIDDEN`: Requester does not own the project.
  - `404 PROJECT_NOT_FOUND`: Project not found.

---

### 26. Search, Filter and Paginate Tasks
Searches and lists published tasks using filters, full-text search, and multi-criteria sorting. Every search enforces base visibility (`status: 'Published'`, `removed: false`). Never exposes Drafts, removed tasks, or applicant data. Returns summary projections and fetches organisation details without N+1 query overhead.

- **Method**: `GET`
- **Path**: `/api/projects`
- **Auth**: Required (Authenticated student, requester, or moderator)
- **Query Parameters**:
  | Parameter | Type | Default | Description |
  | --------- | ---- | ------- | ----------- |
  | `q` | String | - | Text query matched against `title` (weight 3), `skills.name` (weight 2), and `summary` (weight 1). Punctuation and regex metacharacters are escaped safely. |
  | `skill` | String | - | Comma-separated list of controlled vocabulary skill slugs (e.g. `react,typescript`). Matches any (`$in`). |
  | `effortMin` | Integer | - | Minimum effort commitment in hours (1–40). Must be $\le$ `effortMax`. |
  | `effortMax` | Integer | - | Maximum effort commitment in hours (1–40). Must be $\ge$ `effortMin`. |
  | `dueBefore` | Date (ISO 8601) | - | Cutoff date: matches tasks due on or before this timestamp. |
  | `comp` | Enum | - | Compensation filter: `"paid"` or `"volunteer"`. |
  | `green` | Boolean | - | Sustainability flag filter: `"true"` or `"false"`. |
  | `sdg` | String | - | Comma-separated list of UN Sustainable Development Goals (1–17, e.g. `7,13`). Matches any (`$in`). |
  | `sort` | Enum | `"newest"` | Sort criteria: `"newest"` (`publishedAt desc`), `"due"` (`dueDate asc`), `"effort"` (`effortHours asc`), or `"relevance"` (text search score when `q` is provided; falls back to `"newest"`). |
  | `page` | Integer | `1` | Page number ($\ge 1$). |
  | `limit` | Integer | `20` | Results per page (capped at maximum `50`). |

- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "6724c3...",
          "title": "React Dashboard Frontend Architecture",
          "summary": "Develop responsive telemetry charts in React for campus solar energy.",
          "skills": [
            { "name": "react", "level": 4, "weight": 3 },
            { "name": "typescript", "level": 3, "weight": 2 }
          ],
          "effortHours": 20,
          "dueDate": "2026-11-12T12:00:00.000Z",
          "compensation": "paid",
          "amountInr": 3500,
          "isGreen": true,
          "sdgTags": [7, 13],
          "organisation": {
            "name": "Green Energy Research Lab",
            "verified": true
          },
          "publishedAt": "2026-11-02T16:15:00.000Z"
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 30
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid query parameter values (e.g., `effortMin > effortMax`, invalid `comp` or `sort` enums).
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.


---

## Match Engine & Match Previews

The SkillBridge Match Engine (`scoreMatch`) is a pure, deterministic, rule-based algorithm that calculates an explainable match score (integer 0–100) between a student profile and a project's Scope Clarity Card.

### Score Components & Weights

| Component | Weight | Calculation Rule | Details |
| --------- | ------ | ---------------- | ------- |
| **Skill** | `0.50` | $\frac{\sum (\text{weight}_i \cdot \min(\text{studentLevel}_i / \text{requiredLevel}_i, 1))}{\sum \text{weight}_i} \times 100$ | Lists matched and missing skills with proficiency levels. If student level exceeds requirement, ratio is capped at 1.0. |
| **Availability** | `0.15` | `100` when `weeklyHours` covers `effortHours` spread over weeks remaining until due date ($\min$ 1 week); otherwise proportional: $(\text{weeklyHours} / \text{requiredWeeklyHours}) \times 100$. | If project deadline has passed (`dueDate` $\le$ `now`), score is `0` (`pastDue: true`). |
| **Reliability** | `0.15` | Average rating scaled to 100 combined with on-time rate: $((\text{ratingAvg} / 5 \times 100) + \text{onTimeRate}) / 2$. | For new students with fewer than 3 ratings, defaults to the neutral baseline value `60`. |
| **Interest** | `0.10` | Overlap between `profile.sdgInterests` or `interests` and the project's `sdgTags` and `skills`: $(\text{matchedCount} / \text{totalProjectTargets}) \times 100$. | Neutral baseline value `50` when the student set no interests or SDG preferences. |
| **Activity** | `0.10` | Platform activity in the last 30 days: $(\text{activeDaysLast30} / 30) \times 100$. | Clamped between 0 and 30 active days. |

### Explanations & Impact Sorting
- `reasons`: Generated from numerical component scores and details using human-readable templates (never by an LLM).
- Sorted by impact: Dimensions that deviate most from the neutral midpoint or carry high weight are prioritized at index 0.
- `toPreview(result)` returns `{ total, reason }` where `reason` is the single most impactful explanation (e.g. naming real matched and missing skills).
- `toFull(result)` returns `{ total, components, reasons }` with comprehensive breakdown.
- Strict non-discrimination: No demographic attributes (`college`, `gender`, `year`, `caste`, `grades`) are ever accepted or evaluated.

---

### 27. Get Matched Tasks for Student
Returns the top 3 visible Published tasks the student has not yet applied to, selected from the latest 200 visible tasks with at least one required skill in common with the student. Scored and sorted by match total descending, returned as a preview plus the task summary.

- **Method**: `GET`
- **Path**: `/api/projects/matches`
- **Auth**: Required (`student` role)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": [
      {
        "total": 85,
        "reason": "Matched react (level 3/2), javascript (level 2/2); missing node-js (level 2)",
        "id": "6724c3a1e2f89c0012345678",
        "title": "Fullstack Community Portal",
        "summary": "Develop responsive frontend modules and integration endpoints.",
        "skills": [
          { "name": "react", "level": 2, "weight": 2 },
          { "name": "javascript", "level": 2, "weight": 1 },
          { "name": "node-js", level: 2, weight: 1 }
        ],
        "effortHours": 10,
        "dueDate": "2026-11-25T12:00:00.000Z",
        "compensation": "volunteer",
        "amountInr": null,
        "isGreen": false,
        "sdgTags": [4],
        "organisation": {
          "name": "Campus Innovation Lab",
          "verified": true
        },
        "publishedAt": "2026-11-11T12:00:00.000Z"
      }
    ]
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: Caller is not a student.

---

### 28. Get Single Task Match Preview
Returns the match preview (`total` and the single most impactful `reason`) for a specific task for the authenticated student.

- **Method**: `GET`
- **Path**: `/api/projects/:id/match`
- **Auth**: Required (`student` role)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "total": 85,
      "reason": "Matched react (level 3/2), javascript (level 2/2); missing node-js (level 2)"
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 FORBIDDEN`: Caller is not a student or task is in `Draft` status.
  - `404 PROJECT_NOT_FOUND`: Project ID does not exist or task is marked removed.

---

### 28.1 Get Full Explainable Match Breakdown (Premium)
Returns the complete explainable match breakdown for a published task. Requires an active Premium Pass with the `explainable_match` feature. Free users receive `403 PREMIUM_REQUIRED` with pass pricing. Includes every scoring component (skill, availability, reliability, interest, activity), matched and missing skills with required levels, hours needed versus available, simulated score improvements, and AI/template friendly text guarded against number tampering.

- **Method**: `GET`
- **Path**: `/api/projects/:id/match/full`
- **Auth**: Required (`student` role, `requirePremium('explainable_match')`)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "total": 56,
      "components": {
        "skill": {
          "score": 62.5,
          "weight": 0.5,
          "details": {
            "matched": [
              { "name": "figma", "studentLevel": 4, "requiredLevel": 2, "weight": 2 },
              { "name": "html-css", "studentLevel": 1, "requiredLevel": 2, "weight": 1 }
            ],
            "missing": [
              { "name": "javascript", "studentLevel": 0, "requiredLevel": 3, "weight": 1 }
            ]
          }
        },
        "availability": {
          "score": 33.33,
          "weight": 0.15,
          "details": {
            "weeklyHours": 5,
            "effortHours": 15,
            "weeksRemaining": 1,
            "requiredWeeklyHours": 15,
            "pastDue": false
          }
        },
        "reliability": {
          "score": 80,
          "weight": 0.15,
          "details": {
            "ratingAvg": 4.0,
            "ratingCount": 4,
            "onTimeRate": 80,
            "isNewStudent": false
          }
        },
        "interest": {
          "score": 25,
          "weight": 0.1,
          "details": {
            "matchedSdgs": [13],
            "matchedSkills": [],
            "studentHasInterests": true
          }
        },
        "activity": {
          "score": 50,
          "weight": 0.1,
          "details": {
            "activeDaysLast30": 15
          }
        }
      },
      "reasons": [
        "Matched figma (level 4/2), html-css (level 1/2); missing javascript (level 3)",
        "Availability is limited: 5 hours/week vs 15 hours/week needed",
        "Consistent track record with 4.0 rating and 80% on-time completion"
      ],
      "improvements": [
        { "action": "add_skill", "skill": "javascript", "toLevel": 3, "gain": 13 },
        { "action": "increase_availability", "weeklyHours": 15, "toHours": 15, "gain": 10 },
        { "action": "add_skill", "skill": "html-css", "toLevel": 2, "gain": 6 }
      ],
      "friendlyText": "You have an overall match score of 56% for Autonomous Drone Navigation. Matched figma, html-css; missing javascript.",
      "textSource": "template" // "ai" if generated and numbers preserved; "template" if fallback
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication credentials missing or invalid.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `explainable_match`. Details include available plans and pricing.
  - `403 FORBIDDEN`: Caller is not a student or task is in `Draft` status.
  - `404 PROJECT_NOT_FOUND`: Project ID does not exist or task is marked removed.

---

### 29. Apply to Project
Applies a student to a published task. Requires an active student profile, task dueDate in the future, project status `Published`, and base visibility. Runs registered guards in sequence before creation. Disallows duplicate applications or applying to one's own task. Client cannot manipulate `status`, `boosted`, or `stakeCoins`. Emits `application.created`.

- **Method**: `POST`
- **Path**: `/api/projects/:id/apply`
- **Auth**: Required (`student` role)
- **Request Body**:
  ```json
  {
    "note": "Experienced React developer interested in robotics telemetry.",
    "teamMembers": []
  }
  ```
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d1...",
      "projectId": "6724c3...",
      "studentId": "6724a8...",
      "note": "Experienced React developer interested in robotics telemetry.",
      "status": "applied",
      "boosted": false,
      "stakeCoins": 0,
      "teamMembers": [],
      "createdAt": "2026-11-03T18:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 PROFILE_REQUIRED`: Student profile does not exist.
  - `400 PROJECT_NOT_PUBLISHED`: Task is Draft or non-Published.
  - `400 PROJECT_EXPIRED`: Project dueDate has already passed.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Non-student user or applicant owns the project.
  - `403 NOT_YET_VISIBLE`: Task is in early access window for premium users.
  - `404 PROJECT_NOT_FOUND`: Project does not exist or was removed.
  - `409 ALREADY_APPLIED`: Student has already applied to this project.

---

### 30. List Project Applications
Lists all applications submitted for a project. Accessible only by the project's owner requester. Applications are sorted by `boosted: desc`, then `createdAt: asc` (boosted first, then oldest first). Includes applicant name, skills summary, note, and boosted flag.

- **Method**: `GET`
- **Path**: `/api/projects/:id/applications`
- **Auth**: Required (`requester` role, owner of the project)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": [
      {
        "id": "6724d2...",
        "projectId": "6724c3...",
        "studentId": "6724b2...",
        "name": "Bob Student",
        "skills": [
          { "name": "figma", "level": 5 },
          { "name": "react", "level": 2 }
        ],
        "note": "Note from Bob",
        "boosted": true,
        "status": "applied",
        "stakeCoins": 0,
        "createdAt": "2026-11-03T18:05:00.000Z",
        "applicant": {
          "id": "6724b2...",
          "name": "Bob Student",
          "skills": [
            { "name": "figma", "level": 5 },
            { "name": "react", "level": 2 }
          ]
        }
      }
    ]
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not the project owner.
  - `404 PROJECT_NOT_FOUND`: Project not found.

---

### 31. Withdraw Application
Withdraws an existing application. Can only be invoked by the applicant student, and only while the application is in `applied` status. Emits `application.withdrawn`.

- **Method**: `DELETE`
- **Path**: `/api/applications/:id`
- **Auth**: Required (`student` role, applicant only)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d1...",
      "projectId": "6724c3...",
      "studentId": "6724a8...",
      "status": "withdrawn",
      "note": "Experienced React developer...",
      "boosted": false,
      "stakeCoins": 0,
      "createdAt": "2026-11-03T18:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 CANNOT_WITHDRAW`: Application is not in `applied` status (e.g. selected, rejected, or already withdrawn).
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not the applicant.
  - `404 APPLICATION_NOT_FOUND`: Application not found.

---

### 31b. Confirm Team Task Invite
Confirms participation in a team task application. An invited student confirms within 48 hours of invite creation. Lazy expiration marks overdue invites as expired. Notifies the lead upon confirmation.

- **Method**: `POST`
- **Path**: `/api/applications/:id/confirm`
- **Auth**: Required (`student` role, invited team member only)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "confirmed": true,
      "application": {
        "id": "6724d1...",
        "projectId": "6724c3...",
        "studentId": "6724a8...",
        "teamMembers": ["6724b2..."],
        "teamConfirmations": [
          {
            "userId": "6724b2...",
            "status": "confirmed",
            "confirmedAt": "2026-11-22T19:00:00.000Z",
            "expiresAt": "2026-11-24T19:00:00.000Z"
          }
        ],
        "status": "applied"
      }
    }
  }
  ```
- **Errors**:
  - `400 CANNOT_CONFIRM`: Application is not in `applied` status.
  - `400 INVITE_EXPIRED`: The 48-hour confirmation window has expired.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not an invited team member for this application.
  - `404 APPLICATION_NOT_FOUND`: Application not found.

---

### 32. Patch Application (Select or Reject)
Selects or rejects an application. Accessible only by the owner requester.
- `reject`: sets application status to `rejected` and emits `application.rejected`.
- `select`: executes atomically within a MongoDB transaction. Uses a conditional update on `{ _id: projectId, status: 'Published' }` transitioning the project to `Assigned`, setting `assignedTo` and `assignedAt`. Marks chosen application `selected` and all other `applied` applications `rejected`. Emits `application.selected`, `project.assigned`, and `application.rejected` for each rejected applicant.

- **Method**: `PATCH`
- **Path**: `/api/applications/:id`
- **Auth**: Required (`requester` role, project owner)
- **Request Body**:
  ```json
  {
    "action": "select"
  }
  ```
  _(or `"action": "reject"`)_
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d1...",
      "projectId": "6724c3...",
      "studentId": "6724a8...",
      "status": "selected",
      "boosted": false,
      "stakeCoins": 0,
      "note": "Experienced React developer...",
      "createdAt": "2026-11-03T18:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid action specified (must be `"select"` or `"reject"`).
  - `400 CANNOT_SELECT_APPLICATION`: Application is not in `applied` status.
  - `400 CANNOT_REJECT_APPLICATION`: Application is not in `applied` status.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller does not own the project.
  - `404 APPLICATION_NOT_FOUND`: Application not found.
  - `404 PROJECT_NOT_FOUND`: Project not found.
  - `409 TASK_ALREADY_ASSIGNED`: Project is no longer `Published` or has already been assigned to another student.

---

### 32b. Boost Application
Lets a student boost one application per week. The caller must be the applicant, the application must be in status `applied`, and the associated project must be in status `Published`.
Premium pass holders boost for free. Non-premium users pay the stand-alone price (10 SkillCoins) via `ledgerService.spend` (`reason: 'app_boost'`, `refId: applicationId`).
Only one boost per user per week (IST ISO week); a second attempt returns `409 BOOST_LIMIT`.
Sets `Application.boosted = true`. Charging and boosting are executed atomically within a single Mongoose transaction.

- **Method**: `POST`
- **Path**: `/api/applications/:id/boost`
- **Roles**: `student` (applicant only)
- **Auth**: Required (`student` role, applicant only)
- **Premium**: Not required (hybrid gating: premium = free, others pay `ECONOMY.APPLICATION_BOOST_COST` of 10 coins; one per IST week, 409 `BOOST_LIMIT`)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d1...",
      "projectId": "6724c3...",
      "studentId": "6724a8...",
      "status": "applied",
      "boosted": true,
      "stakeCoins": 0,
      "note": "Experienced React developer...",
      "createdAt": "2026-11-03T18:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 APPLICATION_NOT_APPLIED`: Application is not in `applied` status.
  - `400 ALREADY_BOOSTED`: Application is already boosted.
  - `400 PROJECT_NOT_PUBLISHED`: Associated project is not in `Published` status.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not the applicant student.
  - `404 APPLICATION_NOT_FOUND`: Application not found.
  - `404 PROJECT_NOT_FOUND`: Project not found.
  - `409 BOOST_LIMIT`: User has already boosted an application this week.
  - `409 INSUFFICIENT_COINS`: Non-premium student does not have enough SkillCoins (10 required).

---

### 33. List User Notifications
Lists in-app notifications for the authenticated user, sorted in descending order of creation (newest first). Supports pagination and unread filtering. Cross-user access is blocked.

- **Method**: `GET`
- **Path**: `/api/notifications`
- **Auth**: Required (Any authenticated user)
- **Query Parameters**:
  | Parameter | Type | Default | Description |
  | --------- | ---- | ------- | ----------- |
  | `unread` | Boolean/Integer | - | When set to `1` or `true`, returns only unread notifications (`readAt: null`). |
  | `page` | Integer | `1` | Page number ($\ge 1$). |
  | `limit` | Integer | `20` | Items per page (max `50`). |
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "6724d9...",
          "userId": "6724a8...",
          "type": "application.created",
          "title": "New Application Received",
          "message": "A student has applied to your task \"Build Autonomous Robot UI\".",
          "link": "/projects/6724c3.../applications",
          "readAt": null,
          "createdAt": "2026-11-03T18:00:00.000Z"
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 1
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.

---

### 34. Get Unread Notification Count
Retrieves the total count of unread notifications for the authenticated user.

- **Method**: `GET`
- **Path**: `/api/notifications/unread-count`
- **Auth**: Required (Any authenticated user)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "count": 3,
      "unreadCount": 3
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.

---

### 35. Mark Notification as Read
Marks a specific notification as read by setting `readAt` to current timestamp. Enforces strict user ownership: attempting to mark another user's notification returns `404 NOTIFICATION_NOT_FOUND`.

- **Method**: `PATCH`
- **Path**: `/api/notifications/:id/read`
- **Auth**: Required (Any authenticated user; owner only)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d9...",
      "userId": "6724a8...",
      "type": "application.created",
      "title": "New Application Received",
      "message": "A student has applied to your task...",
      "link": "/projects/6724c3.../applications",
      "readAt": "2026-11-03T18:15:00.000Z",
      "createdAt": "2026-11-03T18:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `404 NOTIFICATION_NOT_FOUND`: Notification does not exist or belongs to another user.

---

### 36. Mark All Notifications as Read
Marks all unread notifications for the authenticated user as read in a single batch operation.

- **Method**: `POST`
- **Path**: `/api/notifications/read-all`
- **Auth**: Required (Any authenticated user)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "message": "All notifications marked as read",
      "updatedCount": 5
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.

---

### 37. Submit Work for Project
Submits work links for an assigned task. Accessible only by the assigned student when the project is in `Assigned` or `Revision` status. Transitions the project to `Submitted` through the project state machine. Computes sequential `revisionNo` based on existing submissions count. Determines `isLate` by comparing the current timestamp against `scopeCard.dueDate`. The client cannot manipulate `status`, `isLate`, or `revisionNo`. Emits `submission.created`.

- **Method**: `POST`
- **Path**: `/api/projects/:id/submit`
- **Auth**: Required (`student` role, assigned student only)
- **Request Body**:
  ```json
  {
    "links": [
      {
        "label": "GitHub Repository",
        "url": "https://github.com/alice/autonomous-rover"
      }
    ],
    "note": "Completed all dashboard charts and mock telemetry handlers."
  }
  ```
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724e1...",
      "projectId": "6724c3...",
      "studentId": "6724a8...",
      "revisionNo": 1,
      "links": [
        {
          "label": "GitHub Repository",
          "url": "https://github.com/alice/autonomous-rover"
        }
      ],
      "note": "Completed all dashboard charts and mock telemetry handlers.",
      "isLate": false,
      "status": "submitted",
      "requesterComment": "",
      "createdAt": "2026-11-03T19:00:00.000Z",
      "decidedAt": null
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Links missing, empty, or using invalid protocols (e.g. `javascript:`, `ftp:`).
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not the assigned student.
  - `404 PROJECT_NOT_FOUND`: Project not found.
  - `409 ILLEGAL_TRANSITION`: Project status is not `Assigned` or `Revision` (e.g. already `Submitted`).

---

### 38. List Project Submissions
Lists all submissions for a project in descending order of revision number (`revisionNo: -1`). Accessible only by the assigned student, confirmed team members on `project.team`, or the project owner requester.

- **Method**: `GET`
- **Path**: `/api/projects/:id/submissions`
- **Auth**: Required (Assigned student, confirmed team members, or owner requester)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": [
      {
        "id": "6724e1...",
        "projectId": "6724c3...",
        "studentId": "6724a8...",
        "revisionNo": 1,
        "links": [
          {
            "label": "GitHub Repository",
            "url": "https://github.com/alice/autonomous-rover"
          }
        ],
        "note": "Initial submission",
        "isLate": false,
        "status": "submitted",
        "requesterComment": "",
        "createdAt": "2026-11-03T19:00:00.000Z",
        "decidedAt": null
      }
    ]
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is neither the assigned student nor the owner requester.
  - `404 PROJECT_NOT_FOUND`: Project not found.

---

### 39. Review Submission (Accept or Request Revision)
Reviews the latest submission for a project. Accessible only by the owner requester and only when the latest submission is in `submitted` status.
- `request_revision`: requires a non-empty `comment` (max 500 characters). Enforces the project's `scopeCard.revisionLimit`: if total revision requests reach or exceed the limit, returns `409 REVISION_LIMIT_REACHED`. Transitions the project status to `Revision` and sets submission status to `revision_requested`. Emits `revision.requested`.
- `accept`: transitions the project to `Accepted` with `acceptedAt: now()`, sets submission status to `accepted`, increments the student's `StudentProfile.tasksCompleted` by 1, recomputes the student's `onTimeRate` (% of accepted submissions that were not late), and emits `submission.accepted`. Double accept returns `409 SUBMISSION_ALREADY_ACCEPTED`.

- **Method**: `PATCH`
- **Path**: `/api/submissions/:id`
- **Auth**: Required (`requester` role, project owner only)
- **Request Body**:
  ```json
  {
    "action": "request_revision",
    "comment": "Please add responsive CSS styling for mobile screens."
  }
  ```
  _(or `"action": "accept"`, `"comment": "Optional approval comment"`)_
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724e1...",
      "projectId": "6724c3...",
      "studentId": "6724a8...",
      "revisionNo": 1,
      "status": "accepted",
      "requesterComment": "Optional approval comment",
      "decidedAt": "2026-11-03T19:15:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid action or comment length.
  - `400 COMMENT_REQUIRED`: Comment missing when requesting a revision.
  - `400 NOT_LATEST_SUBMISSION`: Submission is not the latest revision.
  - `400 SUBMISSION_NOT_REVIEWABLE`: Submission status is not `submitted`.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not the project owner requester.
  - `404 SUBMISSION_NOT_FOUND`: Submission not found.
  - `404 PROJECT_NOT_FOUND`: Project not found.
  - `409 REVISION_LIMIT_REACHED`: Revision limit for the task reached.
  - `409 SUBMISSION_ALREADY_ACCEPTED`: Submission was already accepted.


---

### 40. Submit Feedback for Project
Submits two-way blind feedback for an `Accepted` task.
- When submitted by the assigned student, the rating dimensions must match the requester dimensions: `clarity`, `responsiveness`, and `fairness` (integers 1–5).
- When submitted by the project owner requester, the rating dimensions must match the student dimensions: `quality`, `communication`, and `timeliness` (integers 1–5).
- `overall` is calculated as the average of the 3 dimensions, rounded to one decimal place.
- Optional `tags` (up to 5 from the controlled feedback vocabulary) and optional plain text `comment` (max 500 characters).
- Computes `revealAt` as `createdAt of the first review + 7 days`.
- The second submission by the same user returns `409 ALREADY_SUBMITTED`.
- Always emits `feedback.submitted`.
- When both reviews have been submitted:
  - Sets `revealedAt` on both reviews.
  - Transitions the project to `Closed` through the project state machine.
  - Updates running average aggregates (`ratingAvg`, `ratingCount`) on `StudentProfile` and `Organisation` with no full re-scan.
  - Emits `feedback.revealed`.

- **Method**: `POST`
- **Path**: `/api/projects/:id/feedback`
- **Auth**: Required (Assigned student or project owner requester)
- **Request Body (Student reviewing Requester)**:
  ```json
  {
    "ratings": {
      "clarity": 5,
      "responsiveness": 4,
      "fairness": 5
    },
    "tags": ["clear_requirements", "prompt_feedback"],
    "comment": "Very supportive supervisor throughout the sprint."
  }
  ```
- **Request Body (Requester reviewing Student)**:
  ```json
  {
    "ratings": {
      "quality": 5,
      "communication": 5,
      "timeliness": 4
    },
    "tags": ["high_quality_work", "reliable"],
    "comment": "Outstanding delivery and clean architecture."
  }
  ```
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724f2...",
      "projectId": "6724c3...",
      "fromUserId": "6724a8...",
      "toUserId": "6724b1...",
      "fromRole": "student",
      "ratings": {
        "clarity": 5,
        "responsiveness": 4,
        "fairness": 5
      },
      "overall": 4.7,
      "tags": ["clear_requirements", "prompt_feedback"],
      "comment": "Very supportive supervisor throughout the sprint.",
      "revealAt": "2026-11-10T19:00:00.000Z",
      "revealedAt": null,
      "createdAt": "2026-11-03T19:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing fields or invalid body format.
  - `400 INVALID_RATING_DIMENSIONS`: Dimensions do not match the expected set for the caller's role.
  - `400 INVALID_RATING_VALUE`: Rating value is not an integer between 1 and 5.
  - `400 INVALID_FEEDBACK_TAGS` / `INVALID_FEEDBACK_TAG`: Tags exceed 5, contain duplicates, or are not in vocabulary.
  - `400 COMMENT_TOO_LONG`: Comment exceeds 500 characters.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is neither the assigned student nor the project owner requester.
  - `404 PROJECT_NOT_FOUND`: Project not found.
  - `409 PROJECT_NOT_ACCEPTED`: Project is not in `Accepted` status.
  - `409 ALREADY_SUBMITTED`: Feedback already submitted by the caller for this project.

---

### 41. Get Project Feedback (Blind Reveal)
Retrieves feedback status for an assigned project. Strictly conceals the counterpart review until both sides have submitted or 7 days have passed (`revealAt`).
- If unrevealed: returns the caller's own review, a boolean flag `counterpartSubmitted` indicating whether the counterpart has submitted, and `counterpartFeedback: null`. No text, ratings, or tags from the counterpart are leaked.
- If revealed: returns both the caller's review and the counterpart's full review (`counterpartFeedback`).

- **Method**: `GET`
- **Path**: `/api/projects/:id/feedback`
- **Auth**: Required (Assigned student or project owner requester)
- **Request Body**: None
- **Success Response - Before Reveal** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "revealed": false,
      "myFeedback": {
        "id": "6724f2...",
        "projectId": "6724c3...",
        "fromUserId": "6724a8...",
        "toUserId": "6724b1...",
        "fromRole": "student",
        "ratings": {
          "clarity": 5,
          "responsiveness": 4,
          "fairness": 5
        },
        "overall": 4.7,
        "tags": ["clear_requirements"],
        "comment": "Very supportive supervisor.",
        "revealAt": "2026-11-10T19:00:00.000Z",
        "revealedAt": null,
        "createdAt": "2026-11-03T19:00:00.000Z"
      },
      "counterpartSubmitted": true,
      "counterpartFeedback": null
    }
  }
  ```
- **Success Response - After Reveal** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "revealed": true,
      "myFeedback": {
        "id": "6724f2...",
        "projectId": "6724c3...",
        "fromUserId": "6724a8...",
        "toUserId": "6724b1...",
        "fromRole": "student",
        "ratings": {
          "clarity": 5,
          "responsiveness": 4,
          "fairness": 5
        },
        "overall": 4.7,
        "tags": ["clear_requirements"],
        "comment": "Very supportive supervisor.",
        "revealAt": "2026-11-10T19:00:00.000Z",
        "revealedAt": "2026-11-03T19:10:00.000Z",
        "createdAt": "2026-11-03T19:00:00.000Z"
      },
      "counterpartSubmitted": true,
      "counterpartFeedback": {
        "id": "6724f3...",
        "projectId": "6724c3...",
        "fromUserId": "6724b1...",
        "toUserId": "6724a8...",
        "fromRole": "requester",
        "ratings": {
          "quality": 5,
          "communication": 5,
          "timeliness": 4
        },
        "overall": 4.7,
        "tags": ["high_quality_work", "reliable"],
        "comment": "Outstanding delivery and clean architecture.",
        "revealAt": "2026-11-10T19:00:00.000Z",
        "revealedAt": "2026-11-03T19:10:00.000Z",
        "createdAt": "2026-11-03T19:10:00.000Z"
      }
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is neither the assigned student nor the project owner requester.
  - `404 PROJECT_NOT_FOUND`: Project not found.


---

### 42. Create Report

- **Method**: `POST`
- **Path**: `/api/reports`
- **Auth**: Required (`authenticate`)
- **Rate Limit**: 20 requests per 15 minutes per user
- **Headers**:
  - `Cookie: token=<jwt>` or `Authorization: Bearer <jwt>`
- **Request Body**:
  ```json
  {
    "targetType": "project",
    "targetId": "6724c3...",
    "reason": "misleading",
    "details": "Scope mentions unrealistic deliverables and deadlines."
  }
  ```
  - `targetType`: Required enum `project`, `user`, `feedback`, `organisation`.
  - `targetId`: Required valid 24-character hexadecimal ObjectId string.
  - `reason`: Required enum `spam`, `unsafe`, `misleading`, `harassment`, `other`.
  - `details`: Optional string (max 500 characters).
- **Rules**:
  - Cannot report yourself (reporting own user ID, project, organisation, or feedback is blocked).
  - Open reports enforce uniqueness on `(reporterId, targetType, targetId)`.
- **Success Response** (`201 Created`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d1...",
      "reporterId": "6724a8...",
      "targetType": "project",
      "targetId": "6724c3...",
      "reason": "misleading",
      "details": "Scope mentions unrealistic deliverables and deadlines.",
      "status": "open",
      "actionBy": null,
      "actionNote": null,
      "actionAt": null,
      "createdAt": "2026-11-03T19:30:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 CANNOT_REPORT_SELF`: Cannot report yourself or your own content.
  - `400 VALIDATION_ERROR`: Missing or invalid targetType, reason, or malformed targetId.
  - `401 UNAUTHORIZED`: Authentication required.
  - `404 NOT_FOUND`: Target entity (user, project, organisation, feedback) not found.
  - `409 DUPLICATE_REPORT` / `409 DUPLICATE`: An open report for this target already exists by this reporter.
  - `429 RATE_LIMITED`: Exceeded report submission limit.

---

### 43. List Reports (Moderator Review)

- **Method**: `GET`
- **Path**: `/api/admin/reports`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Query Parameters**:
  - `status`: Optional enum `open`, `actioned`, `dismissed`.
  - `page`: Optional integer >= 1 (default 1).
  - `limit`: Optional integer 1-50 (default 20).
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "6724d1...",
          "reporterId": "6724a8...",
          "targetType": "project",
          "targetId": "6724c3...",
          "reason": "misleading",
          "details": "Scope mentions unrealistic deliverables and deadlines.",
          "status": "open",
          "actionBy": null,
          "actionNote": null,
          "actionAt": null,
          "createdAt": "2026-11-03T19:30:00.000Z"
        }
      ],
      "total": 1,
      "page": 1,
      "limit": 20
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Requires moderator role.

---

### 44. Action Report (Moderator Review)

- **Method**: `PATCH`
- **Path**: `/api/admin/reports/:id`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Request Body**:
  ```json
  {
    "action": "remove_content",
    "note": "Scope violates campus terms regarding realistic deliverables."
  }
  ```
  - `action`: Required enum `dismiss`, `remove_content`, `suspend_user`, `warn`.
  - `note`: Required non-empty string (max 1000 characters).
- **Action Side Effects**:
  - `dismiss`: Sets report `status` to `dismissed`, records audit entry, and notifies reporter.
  - `remove_content`: Sets `Project.removed = true`, closes project where legal (e.g. status `Accepted`), sets report `status` to `actioned`, records audit entry, and notifies reporter.
  - `suspend_user`: Sets `User.suspended = true`, increments `User.tokenVersion` (invalidating all sessions), sets report `status` to `actioned`, records audit entry, and notifies reporter. Moderators cannot suspend fellow moderators.
  - `warn`: Sends in-app warning notification to the target user, sets report `status` to `actioned`, records audit entry, and notifies reporter.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "id": "6724d1...",
      "reporterId": "6724a8...",
      "targetType": "project",
      "targetId": "6724c3...",
      "reason": "misleading",
      "details": "Scope mentions unrealistic deliverables and deadlines.",
      "status": "actioned",
      "actionBy": "6724b0...",
      "actionNote": "Scope violates campus terms regarding realistic deliverables.",
      "actionAt": "2026-11-03T19:35:00.000Z",
      "createdAt": "2026-11-03T19:30:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing action or note.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Requires moderator role.
  - `403 CANNOT_SUSPEND_MODERATOR`: A moderator cannot suspend another moderator.
  - `404 REPORT_NOT_FOUND`: Report does not exist.
  - `409 REPORT_ALREADY_RESOLVED`: Report has already been resolved.

---

### 45. List Audit Logs (Moderator Review)

- **Method**: `GET`
- **Path**: `/api/admin/audit`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Query Parameters**:
  - `page`: Optional integer >= 1 (default 1).
  - `limit`: Optional integer 1-50 (default 20).
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "6724e1...",
          "actorId": "6724b0...",
          "action": "report.remove_content",
          "targetType": "Report",
          "targetId": "6724d1...",
          "reason": "Scope violates campus terms regarding realistic deliverables.",
          "meta": {
            "action": "remove_content",
            "targetType": "project",
            "targetId": "6724c3..."
          },
          "createdAt": "2026-11-03T19:35:00.000Z"
        }
      ],
      "total": 1,
      "page": 1,
      "limit": 20
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Requires moderator role.

---

### 46. Platform Admin Statistics

- **Method**: `GET`
- **Path**: `/api/admin/stats`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "users": {
        "student": 120,
        "requester": 25,
        "moderator": 3
      },
      "organisations": {
        "pending": 4,
        "verified": 18,
        "rejected": 2
      },
      "projects": {
        "Draft": 5,
        "Published": 14,
        "Assigned": 8,
        "Submitted": 3,
        "Revision": 1,
        "Accepted": 12,
        "Closed": 30
      },
      "openReports": 2,
      "reports": {
        "open": 2,
        "actioned": 15,
        "dismissed": 8
      }
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Requires moderator role.

---

### 46.1. Get LLM Usage Statistics

Retrieves platform-wide AI/LLM metrics, token usage, costs in INR, failure rates, and fallback rates across date ranges, broken down by day and by task.

- **Method**: `GET`
- **Path**: `/api/admin/llm-usage?from={isoDate}&to={isoDate}`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Query Parameters**:
  - `from` (optional): ISO 8601 start date.
  - `to` (optional): ISO 8601 end date.
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "calls": 120,
      "tokens": {
        "promptTokens": 15000,
        "completionTokens": 5000,
        "totalTokens": 20000
      },
      "estimatedCost": 0.45,
      "failureRate": 0.025,
      "fallbackRate": 0.15,
      "byDay": [
        {
          "day": "2026-11-13",
          "calls": 45,
          "tokens": { "promptTokens": 6000, "completionTokens": 2000, "totalTokens": 8000 },
          "estimatedCost": 0.18,
          "failureRate": 0.0,
          "fallbackRate": 0.11
        }
      ],
      "byTask": [
        {
          "task": "match_explanation",
          "calls": 80,
          "tokens": { "promptTokens": 10000, "completionTokens": 3000, "totalTokens": 13000 },
          "estimatedCost": 0.30,
          "failureRate": 0.0125,
          "fallbackRate": 0.10
        }
      ]
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Requires moderator role.

---

### 46.2. Get Data Integrity Health Signal
Runs automated data integrity invariants across referential relations, project status state machines, ledger sums, and TTL indexes, returning a comprehensive system health report.

- **Method**: `GET`
- **Path**: `/api/admin/integrity`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "timestamp": "2026-11-23T12:00:00.000Z",
      "clean": true,
      "errorCount": 0,
      "warningCount": 0,
      "checks": [
        {
          "name": "referential_integrity",
          "severity": "error",
          "count": 0,
          "violations": []
        }
      ]
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Moderator role required.

---

### 46.3. Get AI Cost and Quality Report
Retrieves platform-wide AI operational telemetry, token consumption volume, incurred cost in INR, cache hit rates, latency percentiles, and campus scale budget projections in JSON or CSV format.

- **Method**: `GET`
- **Path**: `/api/admin/ai-report?from={isoDate}&to={isoDate}&format={json|csv}`
- **Auth**: Required (`authenticate`, `requireRole('moderator')`)
- **Query Parameters**:
  - `from` (optional): ISO 8601 start date.
  - `to` (optional): ISO 8601 end date.
  - `format` (optional): Output format (`json` default, or `csv`).
- **Success Response** (`200 OK` - JSON):
  ```json
  {
    "success": true,
    "data": {
      "period": { "from": "all-time", "to": "latest" },
      "totals": {
        "calls": 120,
        "promptTokens": 15000,
        "completionTokens": 5000,
        "totalTokens": 20000,
        "costINR": 0.05,
        "cacheHitRate": 0.15,
        "failureRate": 0.0,
        "refusalRate": 0.0
      },
      "latency": { "p50": 35, "p95": 110 },
      "byFeature": {},
      "byModel": {},
      "costProjections": {
        "users_100": 0.40,
        "users_500": 1.98,
        "users_1000": 3.96,
        "budget_limit_inr": 5000
      }
    }
  }
  ```
- **Success Response** (`200 OK` - CSV):
  Returns `text/csv` attachment with header `section,metric,value`.
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Moderator role required.

---

### 47. Get Streak Statistics

Retrieves the current consecutive active day streak, longest historical streak, whether the user has been active today in IST, whether a streak freeze is available for the current month, and the next streak milestone (7, 30, or null).

- **Method**: `GET`
- **Path**: `/api/streak`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "current": 3,
      "longest": 7,
      "activeToday": true,
      "freezeAvailable": true,
      "nextMilestone": 7
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHORIZED`: Authentication required.

---

### 47.1 Freeze Streak Missed Day

Marks one missed IST day (yesterday or the day before) as frozen so the user's streak continues without breaking. Gated to students holding an active Premium Pass with the `streak_freeze` feature. The streak before the missed day must be at least 3 days. Exactly one freeze is permitted per IST calendar month (`409 FREEZE_LIMIT`). A streak freeze preserves continuity without creating fake activity counts (count remains 0).

- **Method**: `POST`
- **Path**: `/api/streak/freeze`
- **Auth**: Required (`authenticate`, `requirePremium('streak_freeze')`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**:
  ```json
  {
    "date": "2026-11-21" // optional, defaults to eligible missed day (yesterday or day before)
  }
  ```
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "frozenDate": "2026-11-21",
      "freezeUsed": true,
      "currentStreak": 4,
      "longestStreak": 7
    }
  }
  ```
- **Errors**:
  - `400 INVALID_FREEZE_DATE`: Specified date is not yesterday or the day before in IST.
  - `400 DAY_HAS_ACTIVITY`: Selected day already has logged activity or is already frozen.
  - `400 STREAK_TOO_SHORT`: Streak before the missed day is fewer than 3 days.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `streak_freeze`.
  - `409 FREEZE_LIMIT`: User has already used a streak freeze in the current IST calendar month.

---

### 48. Get Streak Calendar

Retrieves daily activity counts and flags for every day in the specified IST month. If `month` query parameter is omitted, defaults to the current month in IST.

- **Method**: `GET`
- **Path**: `/api/streak/calendar`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Query Parameters**:
  - `month` _(optional)_: Year and month in `YYYY-MM` format (e.g. `2026-11`).
- **Request Body**: None
- **Success Response** (`200 OK`):
  ```json
  {
    "success": true,
    "data": {
      "month": "2026-11",
      "days": [
        {
          "date": "2026-11-01",
          "active": true,
          "count": 2,
          "freezeUsed": false
        },
        {
          "date": "2026-11-02",
          "active": false,
          "count": 0,
          "freezeUsed": false
        }
      ]
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: `month` query parameter is not in `YYYY-MM` format.
  - `401 UNAUTHORIZED`: Authentication required.


---

## Scheduled Background Jobs

Background jobs are powered by `node-cron` running in timezone `Asia/Kolkata`. The scheduler is controlled by the `ENABLE_JOBS` environment variable (defaults to `false` in local development). When `ENABLE_JOBS=false`, the server boots cleanly without scheduling any cron tasks.

### Concurrency and Deduplication

Every job execution uses the `JobRun` model (`jobruns` collection in MongoDB) with a compound unique index on `(name, key)`:
- Jobs are guaranteed idempotent: running the same job twice for the same deduplication key performs no duplicate operations and writes no extra rows to `jobruns`.
- Server clusters / multiple instances sharing the database safely coordinate via the unique constraint, ensuring only one instance executes a scheduled run.
- Failures are caught and recorded to `JobRun.error` alongside logging; unhandled exceptions never crash the server process.

### Registered Core Jobs

| Job Name | Schedule (Asia/Kolkata) | Deduplication Key Format | Purpose |
| --- | --- | --- | --- |
| `feedbackReveal` | Hourly (`0 * * * *`) | `YYYY-MM-DD-Hhh` | Evaluates unrevealed reviews where `revealAt` has passed, marks them revealed, transitions projects to `Closed`, and updates rating aggregates. |
| `deadlineReminders` | Daily at 09:00 IST (`0 9 * * *`) | `YYYY-MM-DD` | Scans tasks in `Assigned` or `Revision` status due within 48 hours and notifies assigned students once (`deadlineReminderSent`). |
| `ghostCheck` | Daily at 00:30 IST (`30 0 * * *`) | `YYYY-MM-DD` | Scans tasks in `Assigned` status where `dueDate` is more than 3 days past and no submission exists. Atomically sets `project.ghostFlagged: true` once, emits `assignment.ghosted`, and notifies both student and requester. |
| `draftCleanup` | Weekly on Sunday 00:00 IST (`0 0 * * 0`) | `YYYY-Www` | Purges stale `Draft` projects untouched for 60+ days (`updatedAt < now - 60d`). |

### Running Jobs Manually

Any job can be executed directly on demand using either the CLI runner script or a `node -e` inline command:

#### Option 1: CLI Runner Script
```bash
node scripts/runJob.js ghostCheck
```
Supported job names: `feedbackReveal`, `deadlineReminders`, `ghostCheck`, `draftCleanup`.

#### Option 2: `node -e` Inline Command
```bash
node -e "import('./src/config/db.js').then(d => d.connectDB()).then(() => import('./src/jobs/index.js')).then(j => j.runOnce('ghostCheck')).then(r => { console.log(r); process.exit(0); })"
```

#### Programmatic Invocation (Code / Tests)
```javascript
import { runOnce } from './src/jobs/index.js';

// Executes ghostCheck with current or injected timestamp
const result = await runOnce('ghostCheck', new Date());
// Returns: { success: true, name: 'ghostCheck', key: '2026-11-03', result: { ghostFlaggedCount: 1 } }
// If re-run for same key: { skipped: true, name: 'ghostCheck', key: '2026-11-03', reason: 'ALREADY_RUN' }
```


---

## Impact Passport (Verified Micro-Work Portfolio)

The Impact Passport provides a privacy-safe, verifiable summary of completed and accepted work on SkillBridge.

### Core Guarantees & Privacy Rules
- **Verified Work Only**: Only tasks in `Accepted` or `Closed` status assigned to the student are included. `Draft`, `Published`, `Assigned`, `Submitted`, and `Revision` tasks are strictly ignored.
- **Privacy Safe**: Student email, student phone, and IDs of other users (requesters, counterpart reviewers, createdBy) are NEVER exposed.
- **Unrevealed Feedback Concealment**: Unrevealed feedback is completely absent. `ratingReceived` appears on a task only if the feedback has been mutually revealed or released past the 7-day reveal window.
- **Privacy & Hidden Profile Enforcement**: Profiles marked `hidden: true` on the `User` model never produce a public passport (returns 404 to anonymous visitors, other students, and requesters). Similarly, if `passportVisible: false` on `StudentProfile`, public requests receive 404. The student owner and moderators can always view their own/target passport.
- **Estimates Labeled**: Task hours are always explicitly labeled with `hoursBasis: "estimated_from_scope_card"`. The generated PDF contains a mandatory disclaimer footer stating that hours are estimates from task cards and that the platform does not guarantee skill levels.

---

### 49. Get My Impact Passport

Retrieves the authenticated student's own Impact Passport.

- **Method**: `GET`
- **Path**: `/api/passport/me`
- **Auth**: Required (`student` role). Cookie or `Authorization: Bearer <token>`.
- **Query Parameters**: None

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "userId": "6727c6ef1c4e95123456789a",
    "name": "Maya Patel",
    "studentName": "Maya Patel",
    "bio": "Junior studying computer science and environmental engineering.",
    "skills": [
      { "name": "python", "level": 4 },
      { "name": "data-analysis", "level": 3 }
    ],
    "tasks": [
      {
        "title": "Campus Solar Energy Audit",
        "organisation": "Campus Energy Lab",
        "organisationName": "Campus Energy Lab",
        "sdgTags": [7, 13],
        "isGreen": true,
        "effortHours": 10,
        "acceptedAt": "2026-11-03T10:00:00.000Z",
        "ratingReceived": 5
      }
    ],
    "completedTasks": [
      {
        "title": "Campus Solar Energy Audit",
        "organisation": "Campus Energy Lab",
        "organisationName": "Campus Energy Lab",
        "sdgTags": [7, 13],
        "isGreen": true,
        "effortHours": 10,
        "acceptedAt": "2026-11-03T10:00:00.000Z",
        "ratingReceived": 5
      }
    ],
    "totals": {
      "tasks": 1,
      "hours": 10,
      "greenTasks": 1
    },
    "averageRating": 5.0,
    "ratingAvg": 5.0,
    "badges": ["first_task", "green_task", "five_star"],
    "hoursBasis": "estimated_from_scope_card",
    "generatedAt": "2026-11-11T21:45:00.000Z"
  }
}
```

#### Error Responses
- `401 UNAUTHORIZED`: Authentication required.
- `403 FORBIDDEN`: Non-student user role calling endpoint.

---

### 50. Get Public Impact Passport by User ID

Retrieves a student's Impact Passport by student User ID.

- **Method**: `GET`
- **Path**: `/api/passport/:userId`
- **Auth**: Optional (`optionalAuth`).
- **Access Control Matrix**:
  - Visible profile (`hidden: false`, `passportVisible: true`): Allowed for owner, moderator, other student, requester, and anonymous visitors.
  - Hidden profile (`hidden: true`): 404 for all third-party visitors and anonymous requests. Accessible strictly by owner and moderators.
  - Hidden passport (`passportVisible: false`): 404 for all third-party visitors and anonymous requests. Accessible strictly by owner and moderators.

#### Success Response (`200 OK`)
Same JSON response structure as `/api/passport/me`.

#### Error Responses
- `404 PASSPORT_NOT_FOUND`: Student not found, profile hidden, or passport visibility disabled.

---

### 51. Download My Impact Passport PDF

Generates a single-page PDF document using `pdfkit` containing the verified work history, totals, earned badges, skills, and mandatory estimate disclaimer footer for the authenticated student.

- **Method**: `GET`
- **Path**: `/api/passport/me/pdf`
- **Auth**: Required (`authenticate`, `role: student`)
- **Headers**:
  - `Cookie: token=<jwt>` or `Authorization: Bearer <jwt>`
- **Request Body**: None
- **Response Headers**:
  - `Content-Type`: `application/pdf`
  - `Content-Disposition`: `inline; filename="passport-<userId>.pdf"`
  - `Content-Length`: `<buffer length>`
- **Response Body**: Binary PDF stream starting with `%PDF-1.3` (or higher).
- **Mandatory Footer**:
  - `* Note: Effort hours are estimates from the task cards and that the platform does not guarantee skill levels.`

#### Error Responses
- `401 UNAUTHORIZED`: Authentication required.
- `403 FORBIDDEN`: Non-student user role calling endpoint.
- `404 PASSPORT_NOT_FOUND`: Student profile not found.

---

### 52. Download Public Impact Passport PDF by User ID

Generates a single-page PDF document using `pdfkit` containing the verified work history, totals, earned badges, skills, and mandatory estimate disclaimer footer for any student by user ID, enforcing student profile privacy rules.

- **Method**: `GET`
- **Path**: `/api/passport/:userId/pdf`
- **Auth**: Optional (`optionalAuth`).
- **Access Control Matrix**: Identical to `GET /api/passport/:userId`.
  - Visible profile (`hidden: false`, `passportVisible: true`): Allowed for owner, moderator, other student, requester, and anonymous visitors.
  - Hidden profile (`hidden: true`): 404 for all third-party visitors and anonymous requests. Accessible strictly by owner and moderators.
  - Hidden passport (`passportVisible: false`): 404 for all third-party visitors and anonymous requests. Accessible strictly by owner and moderators.
- **Request Body**: None
- **Response Headers**:
  - `Content-Type`: `application/pdf`
  - `Content-Disposition`: `inline; filename="passport-<userId>.pdf"`
  - `Content-Length`: `<buffer length>`
- **Response Body**: Binary PDF stream starting with `%PDF-1.3` (or higher).
- **Mandatory Footer**:
  - `* Note: Effort hours are estimates from the task cards and that the platform does not guarantee skill levels.`

#### Error Responses
- `404 PASSPORT_NOT_FOUND`: Student not found, profile hidden, or passport visibility disabled.

---

### 53. Get Student Dashboard Aggregates

Returns consolidated dashboard metrics for the authenticated student in a single round-trip.

- **Method**: `GET`
- **Path**: `/api/dashboard/student`
- **Auth**: Required (`authenticate`, `requireRole('student')`)
- **Headers**:
  - `Cookie: token=<jwt>` or `Authorization: Bearer <jwt>`
- **Request Body**: None

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "wallet": {
      "balance": 120
    },
    "walletBalance": 120,
    "streak": {
      "current": 4,
      "longest": 7,
      "activeToday": true
    },
    "activeTasks": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d1",
        "title": "Build Energy Telemetry Dashboard",
        "status": "Assigned",
        "dueDate": "2026-11-20T12:00:00.000Z"
      }
    ],
    "recentApplications": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d2",
        "projectId": "64f1a2b3c4d5e6f7a8b9c0d3",
        "status": "applied",
        "taskTitle": "Design Campus Event Poster",
        "createdAt": "2026-11-12T08:30:00.000Z"
      }
    ],
    "upcomingDeadlines": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d1",
        "title": "Build Energy Telemetry Dashboard",
        "status": "Assigned",
        "dueDate": "2026-11-15T12:00:00.000Z"
      }
    ],
    "unreadNotifications": 3,
    "unreadNotificationsCount": 3,
    "recentFeedback": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d4",
        "projectId": "64f1a2b3c4d5e6f7a8b9c0d5",
        "fromRole": "requester",
        "overall": 5,
        "ratings": {
          "quality": 5,
          "communication": 5,
          "timeliness": 5
        },
        "tags": ["great_communication", "high_quality"],
        "comment": "Outstanding deliverable provided ahead of schedule.",
        "revealedAt": "2026-11-10T14:00:00.000Z"
      }
    ],
    "feedbackToGive": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d6",
        "title": "Migrate Database Schema",
        "status": "Accepted",
        "acceptedAt": "2026-11-11T10:00:00.000Z"
      }
    ]
  }
}
```

#### Error Responses
- `401 UNAUTHORIZED`: Authentication required.
- `403 FORBIDDEN`: Non-student user role calling endpoint.

---

### 54. Get Requester Dashboard Aggregates

Returns consolidated dashboard metrics for the authenticated requester in a single round-trip.

- **Method**: `GET`
- **Path**: `/api/dashboard/requester`
- **Auth**: Required (`authenticate`, `requireRole('requester')`)
- **Headers**:
  - `Cookie: token=<jwt>` or `Authorization: Bearer <jwt>`
- **Request Body**: None

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "taskCounts": {
      "Draft": 1,
      "Published": 3,
      "Assigned": 2,
      "Submitted": 1,
      "Revision": 0,
      "Accepted": 4,
      "Closed": 2
    },
    "publishedTasks": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d7",
        "title": "Solar Panel Audit Analysis",
        "status": "Published",
        "dueDate": "2026-11-25T18:00:00.000Z",
        "applicantCount": 5
      }
    ],
    "reviewQueue": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d8",
        "title": "Campus Tree Mapping",
        "status": "Submitted",
        "dueDate": "2026-11-18T18:00:00.000Z",
        "latestSubmissionId": "64f1a2b3c4d5e6f7a8b9c0d9",
        "submissionId": "64f1a2b3c4d5e6f7a8b9c0d9"
      }
    ],
    "feedbackToGive": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0da",
        "title": "Water Consumption Report",
        "status": "Accepted",
        "acceptedAt": "2026-11-11T16:00:00.000Z"
      }
    ],
    "organisation": {
      "id": "64f1a2b3c4d5e6f7a8b9c0db",
      "name": "Green Campus Initiative",
      "status": "verified",
      "ratingAvg": 4.8,
      "ratingCount": 6,
      "rating": {
        "average": 4.8,
        "count": 6
      }
    },
    "organisationStatus": "verified",
    "organisationRating": {
      "average": 4.8,
      "count": 6
    }
  }
}
```

#### Error Responses
- `401 UNAUTHORIZED`: Authentication required.
- `403 FORBIDDEN`: Non-requester user role calling endpoint.

---

## 18. Premium Pass Engine

Endpoints and middleware gating premium platform features via SkillCoins.

### 18.1 Get Premium Pricing & Features
- **Method / Path**: `GET /api/premium/pricing`
- **Auth**: Public / None
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "plans": [
      {
        "plan": "7d",
        "days": 7,
        "coins": 60,
        "description": "7-day premium access"
      },
      {
        "plan": "30d",
        "days": 30,
        "coins": 150,
        "description": "30-day premium access"
      }
    ],
    "features": [
      { "key": "explainable_match", "name": "Explainable Match", "description": "AI and breakdown for task matches" },
      { "key": "profile_views", "name": "Profile Views", "description": "See who viewed your student profile" },
      { "key": "proposal_helper", "name": "Proposal Helper", "description": "AI assistant for drafting task proposals" },
      { "key": "analytics", "name": "Analytics", "description": "In-depth performance and activity analytics" },
      { "key": "roadmap", "name": "Roadmap", "description": "Personalised skill and learning roadmap" },
      { "key": "resume", "name": "Resume Generator", "description": "Export verified skill and experience resume" },
      { "key": "saved_searches", "name": "Saved Searches", "description": "Save search filters and get alerts" },
      { "key": "team_tasks", "name": "Team Tasks", "description": "Collaborate with peers on team tasks" },
      { "key": "streak_freeze", "name": "Streak Freeze", "description": "Protect your active streak during missed days" },
      { "key": "early_access", "name": "Early Access", "description": "6-hour early access window to newly published tasks" }
    ]
  }
}
```

### 18.2 Get Premium Status
- **Method / Path**: `GET /api/premium/status`
- **Auth**: Bearer token or HTTP-only auth cookie (`authenticate`)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "isPremium": true,
    "premiumUntil": "2026-11-20T12:00:00.000Z",
    "balance": 40
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.

### 18.3 Purchase Premium Pass
- **Method / Path**: `POST /api/premium/purchase`
- **Auth**: Bearer token or HTTP-only auth cookie (`authenticate`)
- **Headers**:
  - `Idempotency-Key`: Required string (e.g. UUID)
- **Request Body**:
```json
{
  "plan": "7d"
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "isPremium": true,
    "premiumUntil": "2026-11-20T12:00:00.000Z",
    "balance": 40
  }
}
```
- **Error Responses**:
  - `400 IDEMPOTENCY_KEY_REQUIRED`: Header `Idempotency-Key` missing or empty.
  - `400 VALIDATION_ERROR`: Invalid plan (must be `7d` or `30d`).
  - `401 UNAUTHORIZED`: Authentication required.
  - `409 INSUFFICIENT_COINS`: User balance is lower than plan cost.

### 18.4 Premium Feature Guard Middleware (`requirePremium(featureKey)`)
When an endpoint is protected with `requirePremium(featureKey)`, unauthenticated users receive `401 UNAUTHORIZED`. Students without an active pass receive `403 PREMIUM_REQUIRED`:
```json
{
  "success": false,
  "error": {
    "code": "PREMIUM_REQUIRED",
    "message": "Active premium pass required",
    "details": {
      "feature": "explainable_match",
      "plans": [
        { "plan": "7d", "days": 7, "coins": 60, "description": "7-day premium access" },
        { "plan": "30d", "days": 30, "coins": 150, "description": "30-day premium access" }
      ]
    }
  }
}
```
Moderators bypass this check automatically.

---

## 19. Coin Stake for Paid Tasks

Integrity mechanism requiring student coin stakes when applying to Paid tasks.

### 19.1 Paid Task Stake Policy & Guards
- **Coin Stake Requirement**: Applying to projects with `compensation: 'paid'` requires a 30-coin hold (`ECONOMY.PAID_WORK_STAKE`).
- **Insufficient Coins**: If the student's balance is less than 30 coins, the API returns `409 INSUFFICIENT_COINS` and creates no application.
- **Volunteer Tasks**: Volunteer tasks require zero stake coins and do not touch coin balances.
- **Lifecycle Settlements**:
  - **Release**: Hold is released (coins restored +30) on `application.rejected`, `application.withdrawn`, or `submission.accepted`.
  - **Forfeit**: Hold is forfeited (coins lost, 0 delta) on `assignment.ghosted`.
  - **Selection Lock**: Once selected for a paid task, students cannot withdraw (`409 WITHDRAW_BLOCKED`) and must contact the requester.
- **Notifications**: Student receives an in-app notification when a stake is released or forfeited.

### 19.2 Get My Stakes
- **Method / Path**: `GET /api/stakes/me`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "active": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d1",
        "applicationId": "64f1a2b3c4d5e6f7a8b9c0d2",
        "projectId": "64f1a2b3c4d5e6f7a8b9c0d3",
        "projectTitle": "Paid Web Development Task",
        "amount": 30,
        "status": "active",
        "createdAt": "2026-11-13T10:00:00.000Z"
      }
    ],
    "released": [
      {
        "id": "64f1a2b3c4d5e6f7a8b9c0d4",
        "applicationId": "64f1a2b3c4d5e6f7a8b9c0d5",
        "projectId": "64f1a2b3c4d5e6f7a8b9c0d6",
        "projectTitle": "Completed Paid Task",
        "amount": 30,
        "status": "released",
        "createdAt": "2026-11-10T10:00:00.000Z",
        "releasedAt": "2026-11-12T14:00:00.000Z"
      }
    ],
    "forfeited": [],
    "totalHeld": 30,
    "totalReleased": 30,
    "totalForfeited": 0
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.

---

## 20. AI Help Chatbot

### 20.1 Send Message to Help Chatbot
- **Method / Path**: `POST /api/ai/chat`
- **Auth**: Required (`authenticate`, `aiLimiter`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**:
```json
{
  "sessionId": "64f1a2b3c4d5e6f7a8b9c0d1", // optional
  "message": "How do I earn SkillCoins on SkillBridge?" // max 500 characters
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "reply": "Students earn SkillCoins through platform milestones: +100 signup bonus upon registration, +10 for completing their profile...",
    "source": "ai", // or "faq" upon AI failure or quota limit
    "sessionId": "64f1a2b3c4d5e6f7a8b9c0d1",
    "suggestions": [
      "What is the daily SkillCoin earning cap?",
      "What is the Premium Pass and how do I unlock it?",
      "How does the project workflow work on SkillBridge?"
    ]
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Message is missing, empty, or exceeds 500 characters.
  - `401 UNAUTHORIZED`: Authentication required.
  - `404 NOT_FOUND`: Session ID does not exist or belongs to another user.
  - `429 RATE_LIMITED`: Exceeded rate limit.

### 20.2 Get Chat Session
- **Method / Path**: `GET /api/ai/chat/:sessionId`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "id": "64f1a2b3c4d5e6f7a8b9c0d1",
    "userId": "64f1a2b3c4d5e6f7a8b9c0d0",
    "messages": [
      {
        "role": "user",
        "content": "How do I earn SkillCoins?",
        "createdAt": "2026-11-22T10:00:00.000Z"
      },
      {
        "role": "assistant",
        "content": "You can earn SkillCoins...",
        "createdAt": "2026-11-22T10:00:01.000Z"
      }
    ],
    "expiresAt": "2027-02-20T10:00:00.000Z"
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `404 NOT_FOUND`: Session not found or does not belong to the user.

### 20.3 Delete Chat Session
- **Method / Path**: `DELETE /api/ai/chat/:sessionId`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "message": "Chat session deleted successfully"
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `404 NOT_FOUND`: Session not found or does not belong to the user.

---

## 21. AI Proposal Helper

### 21.1 Draft Application Proposal
Drafts an honest, first-person cover note (max 120 words) for a student's application to a published project. Requires an active Premium Pass with the `proposal_helper` feature. Strictly validates skills against the student profile and task requirements (rejecting invented skills). The draft is returned with a disclaimer and is never automatically saved or sent.

- **Method / Path**: `POST /api/ai/proposal`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('proposal_helper')`, `aiLimiter`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**:
```json
{
  "projectId": "64f1a2b3c4d5e6f7a8b9c0d3"
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "draft": "I am writing to apply for Autonomous Drone Navigation Dashboard. I have practical experience in Figma and HTML & CSS, and I look forward to delivering the Figma dashboard components by the deadline.",
    "source": "ai", // or "template" upon skill validation failure or AI outage
    "disclaimer": "AI-drafted. Review and edit before sending."
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Project ID is missing or invalid.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `proposal_helper`. Details include available plans and pricing.
  - `403 FORBIDDEN`: Caller is not a student or project is in `Draft` status.
  - `404 PROJECT_NOT_FOUND`: Project not found or removed.

---

## 22. AI Scope Card Builder

### 22.1 Generate Draft Scope Clarity Card
Transforms a requester's rough free-text paragraph into a structured draft Scope Clarity Card. Gated to requesters with a verified organisation (no premium pass required as requesters have no coin balance in the current plan). Strictly enforces controlled vocabulary for required skills, strips malicious HTML/script tags, prevents hallucinated dates/compensation, flags missing required fields in `needsInput`, and falls back to a deterministic heuristic extractor if the AI provider fails or produces invalid JSON. The generated draft is never saved automatically.

- **Method / Path**: `POST /api/ai/scope-card`
- **Auth**: Required (`authenticate`, `requireRole('requester')`, `requireVerifiedOrg`, `aiLimiter`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**:
  ```json
  {
    "text": "We need a clean 3-page landing page built with React and Tailwind. Deliverable is clean source code and documentation. Estimated effort is roughly 25 hours."
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "success": true,
    "data": {
      "card": {
        "title": "Clean 3-Page Landing Page Built With React And Tailwind",
        "deliverable": "Clean source code and documentation",
        "background": "We need a clean 3-page landing page built with React and Tailwind.",
        "requiredSkills": [
          "react",
          "tailwind-css"
        ],
        "effortHours": 25,
        "compensation": null,
        "revisionLimit": 2,
        "notes": ""
      },
      "needsInput": [
        "dueDate"
      ],
      "droppedSkills": [],
      "source": "ai" // or "heuristic" upon AI failure or invalid JSON
    }
  }
  ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Text is missing, empty, or exceeds 2000 characters.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a requester.
  - `403 ORG_NOT_VERIFIED`: Requester's organisation is not verified.
  - `429 RATE_LIMITED`: Exceeded rate limit.

---

## 23. AI Skill Gap Roadmap

### 23.1 Generate Skill Gap Roadmap
Suggests which skills a student should build next using real, visible open tasks. Evaluates the student's verified skills against all currently visible Published tasks, identifies skill level gaps, ranks them deterministically by demand count (tasks needing them), and attaches up to 3 stepping-stone tasks (tasks requiring at most one level above the student's current proficiency). An encouraging 3-sentence summary is generated by the LLM gateway using only the computed gaps. Strict guardrails ensure that any output mentioning skills outside the computed gap list triggers fallback to a deterministic template summary.

- **Method / Path**: `POST /api/ai/roadmap`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('roadmap')`, `aiLimiter`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**: Empty `{}` or optional `{ "providerOverride": ... }`
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "gaps": [
      {
        "skill": "figma",
        "currentLevel": 1,
        "targetLevel": 3,
        "demandCount": 4,
        "stepTasks": [
          {
            "projectId": "64f1a2b3c4d5e6f7a8b9c0d1",
            "title": "Mobile Wireframing Sprint"
          }
        ]
      }
    ],
    "summary": "Building skills in figma will unlock the greatest number of active tasks on SkillBridge. Consider starting with the recommended stepping stone tasks to advance your proficiency step-by-step. Focused practice on these high-demand skills will steadily expand your campus micro-work opportunities.",
    "source": "ai" // or "template" on guard violation or AI outage
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a student.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `roadmap`.
  - `429 RATE_LIMITED`: AI rate limit exceeded.

---

## 24. AI Resume and LinkedIn Generator

### 24.1 Generate Resume Section or LinkedIn Summary
Drafts an honest, verified resume section (bullet points) or LinkedIn summary (short cohesive paragraph) strictly from the student's verified Impact Passport data (`passportService.build`). If the student has zero completed tasks, returns `409 NO_VERIFIED_WORK`. Always generates a deterministic template draft first, then optionally polishes the wording via the LLM gateway. Enforces a strict fact guard: every number, organisation name, and skill in the polished draft must appear in the verified facts list; otherwise, the polish is discarded and the deterministic template draft is returned.

- **Method / Path**: `POST /api/ai/resume`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('resume')`, `aiLimiter`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**:
```json
{
  "style": "resume" // or "linkedin"
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "draft": "• Completed 2 verified projects for Design Department, Tech Club on SkillBridge.\n• Contributed approximately 25 estimated hours applying skills in figma, html-css.\n• Delivered verified work including: Campus Portal Wireframe, Club Landing Page.\n• Earned platform badges: first_task, streak_7.",
    "factsUsed": {
      "skills": ["figma", "html-css"],
      "completedTasks": ["Campus Portal Wireframe", "Club Landing Page"],
      "organisations": ["Design Department", "Tech Club"],
      "hours": 25,
      "taskCount": 2,
      "badges": ["first_task", "streak_7"]
    },
    "source": "ai", // or "template" on guard violation or AI outage
    "disclaimer": "Draft based on your verified SkillBridge work. Review before using."
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Invalid or missing `style` parameter.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a student.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `resume`.
  - `409 NO_VERIFIED_WORK`: Student has no verified completed tasks on SkillBridge.
  - `429 RATE_LIMITED`: AI rate limit exceeded.

---

## 25. Profile View Insights & Privacy Disclosures

### 25.1 Get Profile Views Summary
Returns high-level profile view summary counts (last 7 days and last 30 days) for the authenticated student, along with a flag indicating whether the detailed list is locked. Free students see counts only; premium students can access the detailed list.

- **Method / Path**: `GET /api/insights/profile-views/summary`
- **Auth**: Required (`authenticate`, `requireRole('student')`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "count7d": 4,
    "count30d": 12,
    "isLocked": false,
    "locked": false
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a student.

### 25.2 Get Paginated Profile Views List
Returns a paginated list of organisation views for students holding an active Premium Pass with the `profile_views` feature. To protect privacy, viewer personal names, individual accounts, and staff identities are never disclosed; only the organisation name, view timestamp, and source (`direct|search|application`) are returned.

- **Method / Path**: `GET /api/insights/profile-views`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('profile_views')`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Query Parameters**:
  - `page` (optional): Page number (default `1`).
  - `limit` (optional): Page limit (default `20`, max `50`).
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "organisationName": "Robotics Research Lab",
        "viewedAt": "2026-11-20T10:15:30.000Z",
        "source": "application"
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 1
  }
}
```
- **Error Responses**:
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a student.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `profile_views`.

### 25.3 Privacy Disclosures (Public)
Public plain-language transparency disclosures explaining to requesters that organisation-level views are visible to students and how long view logs are retained.

- **Method / Path**: `GET /api/privacy/disclosures`
- **Auth**: Public (No authentication required)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "disclosure": "When you view a student profile on SkillBridge as a verified requester, your verified organisation name is visible to that student in their profile view insights. Individual accounts and personal names are never revealed. Profile view records are retained for 30 days before automatic deletion.",
    "text": "When you view a student profile on SkillBridge as a verified requester, your verified organisation name is visible to that student in their profile view insights. Individual accounts and personal names are never revealed. Profile view records are retained for 30 days before automatic deletion.",
    "retentionDays": 30,
    "granularity": "organisation",
    "profileViews": {
      "disclosure": "When you view a student profile on SkillBridge as a verified requester, your verified organisation name is visible to that student in their profile view insights. Individual accounts and personal names are never revealed. Profile view records are retained for 30 days before automatic deletion.",
      "retentionDays": 30,
      "granularity": "organisation"
    }
  }
}
```

### 25.4 Get Premium Personal Analytics
Returns comprehensive personal analytics and chart data for premium students over the requested number of months (default 6, max 12). Includes continuous monthly buckets (IST) with zeros for empty months, SDG tag counts across completed tasks, monthly coins earned and spent, active days, and summary cards. Results are cached in memory for 5 minutes and invalidated on `submission.accepted` and `feedback.revealed`.

- **Method / Path**: `GET /api/insights/analytics`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('analytics')`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Query Parameters**:
  - `months` (optional): Number of months to retrieve (integer, 1 to 12, default `6`).
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "monthlyBuckets": [
      {
        "month": "2026-04",
        "tasksCompleted": 1,
        "estimatedHours": 10,
        "averageRatingReceived": 5,
        "coinsEarned": 50,
        "coinsSpent": 10,
        "activeDaysPerMonth": 2,
        "activeDays": 2
      },
      {
        "month": "2026-05",
        "tasksCompleted": 1,
        "estimatedHours": 15,
        "averageRatingReceived": 4.5,
        "coinsEarned": 20,
        "coinsSpent": 0,
        "activeDaysPerMonth": 3,
        "activeDays": 3
      }
    ],
    "sdgSplit": {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 1,
      "5": 0,
      "6": 0,
      "7": 2,
      "8": 0,
      "9": 0,
      "10": 0,
      "11": 0,
      "12": 0,
      "13": 1,
      "14": 0,
      "15": 0,
      "16": 0,
      "17": 0
    },
    "summaryCards": {
      "totalTasks": 2,
      "totalHours": 25,
      "averageRating": 4.67,
      "currentStreak": 3
    },
    "hoursBasis": "estimated_from_scope_cards",
    "hoursLabel": "Estimated from Scope Cards"
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: `months` parameter is outside 1-12 or not an integer.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a student.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `analytics`.

---

## 26. Saved Searches & Task Alerts

### 26.1 Create Saved Search
Saves a new task search with custom filter criteria for an authenticated premium student. Each user may create a maximum of 5 saved searches. When `alertsEnabled` is true, the student receives in-app notifications whenever a newly published task matches the search criteria.

- **Method / Path**: `POST /api/saved-searches`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('saved_searches')`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
  - `Content-Type`: `application/json`
- **Request Body**:
```json
{
  "name": "Frontend Volunteer Projects",
  "filters": {
    "skill": "react, typescript",
    "comp": "volunteer",
    "effortMin": 5,
    "effortMax": 20,
    "green": true,
    "sdg": "7, 13"
  },
  "alertsEnabled": true
}
```
- **Response `201 Created`**:
```json
{
  "success": true,
  "data": {
    "id": "664422001122334455667788",
    "userId": "663311001122334455667799",
    "name": "Frontend Volunteer Projects",
    "filters": {
      "skill": "react, typescript",
      "comp": "volunteer",
      "effortMin": 5,
      "effortMax": 20,
      "green": true,
      "sdg": "7, 13"
    },
    "alertsEnabled": true,
    "lastNotifiedAt": null,
    "createdAt": "2026-05-15T12:00:00.000Z"
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Missing or invalid name / filter criteria.
  - `401 UNAUTHORIZED`: Authentication required.
  - `403 FORBIDDEN`: Caller is not a student.
  - `403 PREMIUM_REQUIRED`: Caller lacks an active Premium Pass for `saved_searches`.
  - `409 SAVED_SEARCH_LIMIT`: User already has 5 saved searches.

### 26.2 List Saved Searches
Lists all saved searches created by the authenticated student, ordered newest first.

- **Method / Path**: `GET /api/saved-searches`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('saved_searches')`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": [
    {
      "id": "664422001122334455667788",
      "userId": "663311001122334455667799",
      "name": "Frontend Volunteer Projects",
      "filters": {
        "skill": "react, typescript",
        "comp": "volunteer"
      },
      "alertsEnabled": true,
      "lastNotifiedAt": "2026-05-15T14:30:00.000Z",
      "createdAt": "2026-05-15T12:00:00.000Z"
    }
  ]
}
```

### 26.3 Update Saved Search
Updates the name, filter criteria, or alert notification status of an existing saved search. Only the owner can modify their saved search.

- **Method / Path**: `PATCH /api/saved-searches/:id`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('saved_searches')`)
- **Request Body**:
```json
{
  "name": "Updated Search Name",
  "alertsEnabled": false
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "id": "664422001122334455667788",
    "name": "Updated Search Name",
    "alertsEnabled": false
  }
}
```
- **Error Responses**:
  - `403 FORBIDDEN`: Caller is not the owner of this saved search.
  - `404 SAVED_SEARCH_NOT_FOUND`: Saved search does not exist.

---

## 27. Privacy, Data Retention, Export & Deletion

### 27.1 Get Retention Policies (Public)
Returns configured data retention numbers in days and plain-language descriptions for display on the Privacy Policy page.

- **Method / Path**: `GET /api/privacy/retention`
- **Auth**: Public (No authentication required)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "retention": {
      "profileViews": 30,
      "chatSessions": 90,
      "notifications": 60,
      "emailLogs": 90,
      "llmUsage": 180,
      "auditLog": 365
    },
    "days": {
      "profileViews": 30,
      "chatSessions": 90,
      "notifications": 60,
      "emailLogs": 90,
      "llmUsage": 180,
      "auditLog": 365
    },
    "policies": [
      {
        "key": "profileViews",
        "category": "Profile views",
        "days": 30,
        "description": "Profile view insights are retained for 30 days to protect student and requester privacy."
      }
    ],
    "summary": [
      {
        "category": "Profile views",
        "days": 30,
        "policy": "Profile views are retained for 30 days, then automatically and permanently purged."
      }
    ]
  }
}
```

### 27.2 Export Personal Data
Returns a complete JSON export of all personal platform records belonging to the authenticated caller.

- **Method / Path**: `GET /api/privacy/export`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "664422001122334455667788",
      "name": "Alex Student",
      "email": "alex@campus.edu",
      "role": "student"
    },
    "profile": { ... },
    "applications": [ ... ],
    "submissions": [ ... ],
    "feedback": [ ... ],
    "ledger": [ ... ],
    "notifications": [ ... ],
    "exportedAt": "2026-11-22T18:00:00.000Z"
  }
}
```

### 27.3 Delete Account & Right to Erasure
Permanently deletes and anonymises the caller's account and personal collections. Strictly blocked if active tasks exist.

- **Method / Path**: `POST /api/privacy/delete-account`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Request Body**:
```json
{
  "password": "UserPassword123!",
  "confirm": "DELETE"
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "message": "Account deleted and personal data anonymised successfully",
    "userId": "664422001122334455667788"
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Password missing or confirmation string is not `'DELETE'`.
  - `401 INVALID_CREDENTIALS`: Password does not match.
  - `409 ACTIVE_WORK`: Cannot delete account while participating in active tasks (`Assigned`, `Submitted`, `Revision`).


### 26.4 Delete Saved Search
Deletes an existing saved search owned by the authenticated student.

- **Method / Path**: `DELETE /api/saved-searches/:id`
- **Auth**: Required (`authenticate`, `requireRole('student')`, `requirePremium('saved_searches')`)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "id": "664422001122334455667788",
    "deleted": true
  }
}
```
- **Error Responses**:
  - `403 FORBIDDEN`: Caller is not the owner of this saved search.
  - `404 SAVED_SEARCH_NOT_FOUND`: Saved search does not exist.

---

## 27. Privacy, Data Retention, Export & Deletion

### 27.1 Get Retention Policies (Public)
Returns configured data retention numbers in days and plain-language descriptions for display on the Privacy Policy page.

- **Method / Path**: `GET /api/privacy/retention`
- **Auth**: Public (No authentication required)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "retention": {
      "profileViews": 30,
      "chatSessions": 90,
      "notifications": 60,
      "emailLogs": 90,
      "llmUsage": 180,
      "auditLog": 365
    },
    "days": {
      "profileViews": 30,
      "chatSessions": 90,
      "notifications": 60,
      "emailLogs": 90,
      "llmUsage": 180,
      "auditLog": 365
    },
    "policies": [
      {
        "key": "profileViews",
        "category": "Profile views",
        "days": 30,
        "description": "Profile view insights are retained for 30 days to protect student and requester privacy."
      }
    ],
    "summary": [
      {
        "category": "Profile views",
        "days": 30,
        "policy": "Profile views are retained for 30 days, then automatically and permanently purged."
      }
    ]
  }
}
```

### 27.2 Export Personal Data
Returns a complete JSON export of all personal platform records belonging to the authenticated caller.

- **Method / Path**: `GET /api/privacy/export`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "664422001122334455667788",
      "name": "Alex Student",
      "email": "alex@campus.edu",
      "role": "student"
    },
    "profile": { ... },
    "applications": [ ... ],
    "submissions": [ ... ],
    "feedback": [ ... ],
    "ledger": [ ... ],
    "notifications": [ ... ],
    "exportedAt": "2026-11-22T18:00:00.000Z"
  }
}
```

### 27.3 Delete Account & Right to Erasure
Permanently deletes and anonymises the caller's account and personal collections. Strictly blocked if active tasks exist.

- **Method / Path**: `POST /api/privacy/delete-account`
- **Auth**: Required (`authenticate`)
- **Headers**:
  - `Authorization`: `Bearer <token>` (or auth cookie)
- **Request Body**:
```json
{
  "password": "UserPassword123!",
  "confirm": "DELETE"
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "message": "Account deleted and personal data anonymised successfully",
    "userId": "664422001122334455667788"
  }
}
```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Password missing or confirmation string is not `'DELETE'`.
  - `401 INVALID_CREDENTIALS`: Password does not match.
  - `409 ACTIVE_WORK`: Cannot delete account while participating in active tasks (`Assigned`, `Submitted`, `Revision`).









