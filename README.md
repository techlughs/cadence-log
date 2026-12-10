# CadenceLog

Async daily engineering standups, recurring blocker analytics, and automated Slack digests.

![Standup Overview & Check-In Feed](docs/overview.png)
![Recurring Blocker Trends & Weekly Member Progress](docs/analytics.png)

## Why I Built This

Synchronous daily standups interrupt deep-work blocks across distributed time zones, while dumping status updates into raw chat threads buries recurring engineering bottlenecks. I built CadenceLog to give engineering teams a structured, asynchronous check-in workflow that automatically surfaces repeat impediments—such as flaky CI/CD pipelines or stalled code reviews—and compiles daily executive digests for Slack without manual status chasing.

## Architecture

- **Backend (`server/`)**: Node.js, Express, TypeScript, Zod validation, JWT authentication (`bcryptjs` + `jsonwebtoken`), PostgreSQL (`pg`), and Vitest + Supertest integration tests.
- **Frontend (`client/`)**: React, TypeScript, Vite.
- **Digest Generation**: Aggregates daily team check-ins into an executive standup summary via OpenAI (`gpt-4o-mini`) when `OPENAI_API_KEY` is configured, falling back to a deterministic rule-based summarizer when running offline or without a key, and dispatches payloads to a configured Slack Incoming Webhook.

## Database Schema

- `teams`: Workspace metadata and optional `slack_webhook_url`.
- `members`: Team engineers with salted password hashes and workspace roles (`lead`, `member`).
- `standup_entries`: Daily check-ins (`yesterday_work`, `today_plan`, `blocker_text`, `blocker_category`, `blocker_resolved`), constrained to one entry per member per calendar date (`UNIQUE (member_id, entry_date)`).
- `daily_digests`: Generated team digests per date with Slack delivery status (`UNIQUE (team_id, digest_date)`).

## API Endpoints

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Create a new team workspace and lead account |
| `POST` | `/api/auth/join` | Public | Join an existing team workspace via team UUID |
| `POST` | `/api/auth/login` | Public | Authenticate and receive a 7-day JWT |
| `GET` | `/api/standups/workspace?date=YYYY-MM-DD` | Bearer | Fetch daily entries, 7-day member cadence, 14-day blocker trends, and daily digest |
| `POST` | `/api/standups/entries` | Bearer | Create or upsert the authenticated engineer's standup for a date |
| `PATCH` | `/api/standups/entries/:id/resolve` | Bearer | Toggle resolved status on a team blocker |
| `POST` | `/api/standups/digest` | Bearer | Generate daily summary and dispatch to Slack if configured |
| `PATCH` | `/api/standups/slack` | Bearer | Save or clear the team's Slack Incoming Webhook URL |

## What I'd Improve Next

- **Scheduled Cron Digests**: Add a background worker (`node-cron` or BullMQ) so teams can configure an automatic daily cutoff time (e.g., `09:30 UTC`) for Slack digest delivery rather than triggering summaries manually.
- **Multi-Squad Scoping**: Introduce sub-teams or squads under a parent organization so large engineering departments keep feeds and blocker metrics scoped to individual 6–10 person teams.
- **GitHub PR & CI Webhook Ingestion**: Automatically pre-populate yesterday's completed work from merged GitHub pull requests and flag failing CI runs as candidate blockers.

## Local Setup

### Prerequisites

- Node.js 20+
- PostgreSQL 15+

### 1. Configure Environment

Create `server/.env`:

```env
PORT=4100
DATABASE_URL=postgres://postgres:postgres@localhost:5432/cadence_log
JWT_SECRET=replace_with_a_32_char_secret
CLIENT_ORIGIN=http://localhost:5173
OPENAI_API_KEY=
```

### 2. Run Backend & Integration Tests

```bash
cd server
npm install
npm test
npm run dev
```

### 3. Run Frontend Console

```bash
cd client
npm install
npm run dev
```