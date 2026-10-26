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

### 5. Cookies
- Auth JWT cookies are built with `httpOnly: true`, `secure: true` in production, and `sameSite` set to `lax` (development) or `none`/`strict` (production), with `maxAge` matching `JWT_EXPIRES_IN`.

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

### 1. Health Check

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

### 2. User Registration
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

### 3. User Login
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

### 4. User Logout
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

### 5. Get Current User Profile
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

