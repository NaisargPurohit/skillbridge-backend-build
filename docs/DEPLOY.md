# SkillBridge Backend Deployment & Operations Guide

This guide details step-by-step instructions for deploying the SkillBridge backend to production on **Render** with a **MongoDB Atlas** database cluster, and connecting it to a **Vercel** frontend.

> [!WARNING]
> **Free Tier Sleep / Cold Start Notice**
> On Render's free tier, the web service automatically spins down (sleeps) after 15 minutes of inactivity. When a new incoming request arrives, the service takes approximately **45 to 60 seconds** to boot (cold start). For presentations, demos, or testing, send a ping request to `GET /api/health` 1-2 minutes prior so the service is fully awake.

---

## 1. MongoDB Atlas Setup

### 1.1 Create Cluster
1. Log in to [MongoDB Atlas](https://cloud.mongodb.com/).
2. Create a new project named `SkillBridge`.
3. Create a cluster:
   - Select **M0 Free Tier** (shared instance) or higher.
   - Choose a cloud provider (AWS/GCP) and region closest to your Render service (e.g., `us-east-1` or `eu-central-1`).
   - Cluster Name: `skillbridge-cluster`.

### 1.2 Create Database User
1. Navigate to **Database Access** under Security.
2. Click **Add New Database User**:
   - Authentication method: **Password**.
   - Username: e.g. `skillbridge_app`.
   - Autogenerate a secure password (store securely in a password manager; never commit to git).
   - Database User Privileges: Select **Built-in Role** -> **Read and write to any database** (or restrict to `skillbridge_prod`).
3. Click **Add User**.

### 1.3 Configure Network Access (IP Allowlist)
1. Navigate to **Network Access** under Security.
2. Click **Add IP Address**:
   - Since Render dynamically allocates outbound IP addresses on its standard tier, add `0.0.0.0/0` (Allow Access from Anywhere) with a description: `Render dynamic IPs`.
   - *Security Note*: Because access is open by IP, protect access with a strong database user password and TLS.
3. Click **Confirm**.

### 1.4 Automated Backups & Snapshots
- For M0 Free clusters: Daily snapshot backups are available through Atlas interface.
- For dedicated tiers (M10+): Continuous Cloud Backups with Point-in-Time Recovery (PITR) are recommended and configured in the **Backup** tab.

### 1.5 Obtain Connection String
1. On the Cluster Overview, click **Connect**.
2. Select **Drivers** (Node.js version 5.5 or later).
3. Copy the SRV URI template:
   ```text
   mongodb+srv://<username>:<password>@<cluster-domain>.mongodb.net/skillbridge_prod?retryWrites=true&w=majority
   ```
4. Replace `<username>` and `<password>` with the credentials created in step 1.2.

---

## 2. Render Deployment

The backend can be deployed either via the **Render Blueprint** (`render.yaml`) or manually via the Render dashboard.

### 2.1 Option A: Blueprint Deploy (Recommended)
1. Push this repository to GitHub.
2. In the Render Dashboard, click **New** -> **Blueprint**.
3. Connect your repository. Render reads `render.yaml` automatically.
4. Fill in the unsynced secret environment variables (`MONGO_URI`, `CLIENT_ORIGIN`, `MODERATOR_PASSWORD`, etc.) as prompted.
5. Click **Apply**.

### 2.2 Option B: Manual Web Service Setup
1. In Render Dashboard, click **New** -> **Web Service**.
2. Connect your Git repository.
3. Configure the following fields:
   - **Name**: `skillbridge-api`
   - **Region**: Oregon (US West) or closest to your database
   - **Branch**: `main` (or active release branch)
   - **Runtime**: `Node` (or `Docker` using the included Dockerfile)
   - **Build Command**: `npm install` (or `npm ci --omit=dev`; dev dependencies such as `mongodb-memory-server` are no longer imported at server startup)
   - **Start Command**: `node src/server.js`
   - **Plan**: `Free` (or `Starter`)
   - **Health Check Path**: `/api/health`

---

## 3. Environment Variables Reference Table

Set these variables in the Render Dashboard under **Environment**:

| Variable Name | Required | Default / Example | Description & Production Safety Requirements |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | **Yes** | `production` | Setting to `production` enables strict safety checks and error masking. |
| `PORT` | **Yes** | `10000` (Render default) | Port Express binds to. Render injects this automatically. |
| `MONGO_URI` | **Yes** | `mongodb+srv://...` | MongoDB Atlas connection string. |
| `JWT_SECRET` | **Yes** | `min 32 characters` | **Critical**: Must be at least 32 characters long. Startup fails fast if `< 32`. |
| `JWT_EXPIRES_IN` | No | `7d` | Token validity duration (`7d`, `24h`, etc.). |
| `CLIENT_ORIGIN` | **Yes** | `https://skillbridge.vercel.app` | Allowed frontend origin. **Critical**: Must use `https://` in production. |
| `TRUST_PROXY` | **Yes** | `true` | Must be `true` behind Render's reverse proxy for correct IP rate limiting. |
| `COOKIE_SAME_SITE` | No | `none` | Cross-origin auth cookie setting. Use `none` for cross-site (Render API + Vercel frontend). |
| `COOKIE_SECURE` | No | `true` | Auth cookies must have `secure: true` in production (enforced at startup). |
| `ENABLE_JOBS` | No | `true` | Enables background scheduled jobs. |
| `LLM_PROVIDER` | No | `mock` / `gemini` | `mock` logs a warning in production; set to `gemini` when Gemini keys are configured. |
| `LLM_MODEL` | No | `gemini-1.5-flash` | Legacy/generic LLM model identifier (used for non-Gemini providers). |
| `LLM_API_KEY` | No | - | Legacy/generic provider API key (used for non-Gemini providers). |
| `GEMINI_API_KEY` | Conditional | - | **Required when `LLM_PROVIDER=gemini`**. Google AI Studio API key (sent via `x-goog-api-key` header). |
| `GEMINI_MODEL` | Conditional | `gemini-3.8-flash` | **Required when `LLM_PROVIDER=gemini`**. Gemini model ID (no hardcoded default). |
| `GEMINI_TIMEOUT_MS` | No | `12000` | Request timeout in milliseconds for Gemini `generateContent` calls. |
| `GEMINI_MAX_OUTPUT_TOKENS` | No | `400` | Maximum output tokens per Gemini response. |
| `GEMINI_DAILY_CAP` | No | `100` | Global daily Gemini API call cap (counted per UTC day in memory; falls back to mock after cap). |
| `AI_DAILY_CAP` | No | `100` | Platform daily LLM request cap. |
| `AI_BUDGET_INR_MONTHLY` | No | `5000` | Monthly safety budget in INR. |
| `EMAIL_PROVIDER` | No | `mock` | Email service transport (`mock` or `smtp`). |
| `SMTP_URL` | No | - | SMTP connection URI when `EMAIL_PROVIDER=smtp`. |
| `CAPTCHA_PROVIDER` | No | `mock` | CAPTCHA verification provider. |
| `CAPTCHA_SECRET` | No | - | Secret key for CAPTCHA verification. |
| `MODERATOR_EMAIL` | **Yes** | `moderator@skillbridge.edu` | Email for default seeded moderator. |
| `MODERATOR_PASSWORD` | **Yes** | `min 8 characters` | Strong password used by `seedModerator.js`. |
| `GOOGLE_CLIENT_ID` | No | `123456...apps.googleusercontent.com` | Optional Google OAuth Web Client ID for `POST /api/auth/google`. When unset, the endpoint returns `501 GOOGLE_AUTH_DISABLED`. Set this in Render Dashboard **Environment** to enable Google Sign-In. |

---

## 4. First Deploy & Verification

1. Once environment variables are configured, trigger the first deployment in Render.
2. Monitor the Render deployment logs. The server logs structured JSON with `SkillBridge backend running on port 10000`.
3. Verify the **Liveness** endpoint:
   ```bash
   curl -i https://skillbridge-api.onrender.com/api/health
   ```
   Expected response:
   ```json
   {
     "success": true,
     "data": {
       "status": "ok",
       "uptime": 15.42,
       "db": "connected"
     }
   }
   ```
4. Verify the **Readiness** endpoint:
   ```bash
   curl -i https://skillbridge-api.onrender.com/api/health/ready
   ```
   Expected response (HTTP 200):
   ```json
   {
     "success": true,
     "data": {
       "status": "ready",
       "uptime": 18.25,
       "database": {
         "status": "connected",
         "pingMs": 14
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

---

## 5. Seeding Production Database

To initialize the platform administrator / moderator:

### 5.1 Seed Moderator
Run the seed script in Render's **Shell** tab:
```bash
node scripts/seedModerator.js
```
Alternatively, run it from an authorized local machine pointing to production MongoDB URI:
```bash
MONGO_URI="mongodb+srv://..." MODERATOR_EMAIL="moderator@skillbridge.edu" MODERATOR_PASSWORD="<pwd>" node scripts/seedModerator.js
```
The script runs idempotently, updating role if user exists or creating the account if not.

### 5.2 Live-Safe Demo Seed Data (`seed:demo` / `unseed:demo`)
To populate a small, clearly labelled demo dataset on the live Atlas database (3 verified sample organisations, 3 unusable `@example.invalid` requester accounts, and 14 `Published` sample tasks, without creating students, submissions, reviews, or wallet entries, and without modifying any real data):

1. **Run on Windows PowerShell against Atlas** (set `$env:MONGO_URI` from your saved string; never print or commit the URI):
   ```powershell
   $env:MONGO_URI = "<your-saved-atlas-uri>"
   npm run seed:demo -- --confirm
   ```
   - Both `MONGO_URI` and `--confirm` are required; the script refuses to run if either is missing, and is idempotent (re-running creates no duplicates).
   - **DNS preload workaround (Windows)**: If `mongodb+srv://` SRV DNS resolution fails on your local network, invoke Node with the DNS preload workaround file you used previously:
     ```powershell
     node -r <path-to-dns-preload-file> scripts/seedDemo.js --confirm
     ```

2. **Verify via the API** (count of published tasks):
   ```powershell
   (Invoke-RestMethod "https://<your-api-host>/api/projects?status=Published&limit=50").data.pagination.total
   ```
   Confirm the published task count increased by 14 (and `[Demo]` tasks appear in `data.projects`).

3. **Remove demo data** (e.g., before the real viva):
   ```powershell
   npm run unseed:demo -- --confirm
   ```
   (Or `node -r <path-to-dns-preload-file> scripts/unseedDemo.js --confirm` when using the DNS preload workaround.) This deletes only the documents created by `seedDemo.js` and leaves all real users, wallets, organisations, and tasks untouched.

---

## 6. Rollback Procedures

If an issue occurs after deploying a new release:
1. In the Render Dashboard, open **Events** or **Deploys**.
2. Find the previous stable build.
3. Click the three dots `...` next to the deployment and select **Rollback to this deploy**.
4. Render immediately switches traffic back to the prior container image or build artifact.

---

## 7. Connecting Frontend (Vercel) & CORS Setup

### 7.1 Frontend Configuration (Vercel)
In your Vercel project settings (**Settings -> Environment Variables**):
- Set `NEXT_PUBLIC_API_URL` (or `VITE_API_BASE_URL`):
  ```text
  https://skillbridge-api.onrender.com/api
  ```

### 7.2 Backend CORS Origin Allowlist
In the Render backend dashboard:
- Set `CLIENT_ORIGIN` to your exact Vercel production domain:
  ```text
  https://skillbridge.vercel.app
  ```
- If you have preview domains or custom domains, provide them comma-separated:
  ```text
  https://skillbridge.vercel.app,https://skillbridge-staging.vercel.app
  ```

### 7.3 Cross-Origin Authentication Cookies
Because the API (`onrender.com`) and frontend (`vercel.app`) reside on different domains:
- `COOKIE_SAME_SITE` must be set to `none`.
- `COOKIE_SECURE` must be `true` (enforced automatically in production).
- Browser requests from the frontend client must specify `credentials: 'include'` (in `fetch`) or `withCredentials: true` (in `axios`) so cookies are transmitted across origins.

---

## 8. Verifying Live Gemini Connectivity

After setting `GEMINI_API_KEY` and `GEMINI_MODEL` (for example `gemini-3.8-flash`) in your environment, you can run a single live smoke check:

```bash
GEMINI_API_KEY="<your-key>" GEMINI_MODEL="gemini-3.8-flash" node scripts/geminiCheck.mjs
```

The script asks `"What are SkillCoins?"` once via the `x-goog-api-key` header and prints only the HTTP status code and the first 200 characters of the response (never the API key).


