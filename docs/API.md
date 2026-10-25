# SkillBridge API Documentation

Base path: `/api`

All requests and responses use JSON (`application/json`).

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
