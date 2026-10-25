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
