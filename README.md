# SkillBridge Backend

Campus micro-work platform backend where students complete fixed-scope tasks posted by verified campus or community organizations, earning virtual SkillCoins.

---

## Tech Stack

- **Runtime**: Node.js (v20+) with native ES Modules (`"type": "module"`)
- **Web Framework**: Express 4 (`^4.21.x`)
- **Database**: MongoDB with Mongoose 8 (`^8.x`) (replica set required for multi-document ACID transactions)
- **Validation**: Zod
- **Security & Auth**: JSON Web Tokens (JWT), bcrypt (cost 12), Helmet, CORS, cookie-parser, express-mongo-sanitize, express-rate-limit
- **Logging**: Pino & pino-http
- **Scheduling**: node-cron
- **Email**: Nodemailer (with mock provider fallback for testing)
- **Testing**: Jest (ESM mode), Supertest, mongodb-memory-server
- **Linting & Formatting**: ESLint (flat config) & Prettier

---

## Directory Structure

```
skillbridge-backend/
├── docs/                     # Architectural context, progress tracking, and API specs
│   ├── CONTEXT.md            # System memory, conventions, and security rules
│   ├── PROGRESS.md           # Prompt roadmap and milestone progress tracker
│   └── postman/              # Postman collections and environments
├── scripts/                  # Administrative and seed scripts (e.g., seedModerator)
├── src/
│   ├── config/               # Application configuration and economy rules
│   ├── controllers/          # Thin request/response handlers
│   ├── jobs/                 # Background and scheduled cron tasks
│   ├── knowledge/            # Retrieval/RAG documents for AI matching
│   ├── middleware/           # Auth, validation, error, and rate-limiting middleware
│   ├── models/               # Mongoose schemas, models, and indexes
│   ├── prompts/              # LLM system and user prompt templates
│   ├── routes/               # Express route definitions
│   ├── services/             # Core business logic and state machine
│   │   └── listeners/        # Event bus decoupled reaction handlers
│   ├── utils/                # Helper utilities (events, time, errors)
│   └── validators/           # Zod schemas for input validation
├── tests/
│   ├── e2e/                  # End-to-end integration workflows
│   ├── integration/          # Multi-component integration tests
│   └── unit/                 # Isolated service and logic unit tests
├── .env.example              # Template for environment variables
├── eslint.config.js          # ESLint configuration
├── jest.config.js            # Jest test configuration
└── package.json
```

---

## Getting Started

### Prerequisites

- Node.js `20.x` or higher
- npm `10.x` or higher
- A running MongoDB instance configured as a replica set (see below)

### 1. Installation

Clone the repository and install dependencies:

```bash
npm install
```

### 2. Environment Variables

Copy the example environment configuration:

```bash
cp .env.example .env
```

Review and adjust the configuration values in `.env` as needed.

---

## MongoDB Setup (Replica Set Required)

SkillBridge relies on MongoDB multi-document transactions for atomic coin ledger updates and project state transitions. Transactions require a replica set even in local development.

### Option A: Local MongoDB via Docker (Recommended)

1. Run a MongoDB container configured with replica set `rs0`:

```bash
docker run -d --name skillbridge-mongo -p 27017:27017 mongo:7.0 --replSet rs0
```

2. Initialize the single-node replica set:

```bash
docker exec -it skillbridge-mongo mongosh --eval "rs.initiate({_id: 'rs0', members: [{_id: 0, host: '127.0.0.1:27017'}]})"
```

3. Configure your `.env`:

```env
MONGO_URI=mongodb://127.0.0.1:27017/skillbridge?replicaSet=rs0
```

### Option B: Local Native MongoDB Service

If you have MongoDB installed directly on your machine:

1. Update your MongoDB configuration file (`mongod.conf`):

```yaml
replication:
  replSetName: 'rs0'
```

2. Restart the MongoDB service:
   - **Windows**: `Restart-Service MongoDB`
   - **macOS / Linux**: `sudo systemctl restart mongod` or `brew services restart mongodb-community`

3. In `mongosh`, execute:

```javascript
rs.initiate({
  _id: 'rs0',
  members: [{ _id: 0, host: '127.0.0.1:27017' }],
});
```

4. Verify status:

```javascript
rs.status();
```

### Option C: MongoDB Atlas (Free M0 Cluster)

MongoDB Atlas clusters are configured as multi-node replica sets by default.

1. Create a free account at [mongodb.com/cloud/atlas](https://www.mongodb.com/cloud/atlas).
2. Provision a free `M0` cluster.
3. Under **Database Access**, create a user with read/write privileges.
4. Under **Network Access**, whitelist your IP address (or `0.0.0.0/0` for development).
5. Copy the connection string and place it in `.env`:

```env
MONGO_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/skillbridge?retryWrites=true&w=majority
```

---

## Available Scripts

- **`npm run dev`**: Starts the development server using Node's native file watcher (`node --watch`).
- **`npm start`**: Starts the production server (`node src/server.js`).
- **`npm test`**: Executes the test suite using Jest with ES module support.
- **`npm run lint`**: Runs ESLint to check for code quality and syntax issues.
- **`npm run format`**: Formats all project files using Prettier.

---

## Architecture & Conventions

- See [docs/CONTEXT.md](docs/CONTEXT.md) for architectural guidelines, coin economy constants, security rules, and project state machine transitions.
- See [docs/PROGRESS.md](docs/PROGRESS.md) to view the roadmap and milestone completion tracking.
