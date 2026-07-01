# DevFlow Agent — User Manual

**Repository:** [github.com/thensanity/DevFlow](https://github.com/thensanity/DevFlow)

DevFlow Agent is an all-in-one desktop application that connects **Jira**, **Cursor AI**, **automated code review**, and **Git CI/CD** into a single pipeline. A optional **cloud backend** lets Jira webhooks queue jobs that your desktop machine executes locally (where your repo and Cursor SDK credentials live).

---

## What DevFlow Does

```
Jira Ticket → Detect → AI Code Gen → AI Review → Commit/Push → PR (optional) → Jira Update → CI/CD
```

| Layer | Role |
|-------|------|
| **Desktop app** | Electron UI, pipeline orchestration, Git + Cursor on your machine |
| **Cloud backend** | Public webhook endpoint, job queue, worker API, audit log |
| **CI providers** | GitHub Actions, GitLab CI, Bitbucket Pipelines |

---

## Installation

### Desktop (development)

```bash
git clone https://github.com/thensanity/DevFlow.git
cd DevFlow
npm install
npm run dev
```

### Desktop (installer)

```bash
npm run dist
```

Installers are written to `release/` (Windows NSIS, macOS DMG, Linux AppImage).

### Cloud backend

```bash
npm run server:install
cp server/.env.example server/.env
# Edit server/.env — set API_KEY, WEBHOOK_SECRET, JWT_SECRET

npm run server:dev
```

Or with Docker:

```bash
docker compose up --build
```

---

## First-Time Setup

1. Launch the app — the **onboarding wizard** walks through Cursor, Jira, and Git.
2. Open **Settings** and fill in:
   - **Cursor API Key** — [Cursor Dashboard → Integrations](https://cursor.com/dashboard/integrations)
   - **Jira** — Base URL, email, [API token](https://id.atlassian.com/manage-profile/security/api-tokens), project key
   - **Git** — Local repository path, default branch, provider (auto or manual)
3. Click **Test All Connections** in Settings (or complete the onboarding **Verify** step).
4. Tag Jira tickets with `devflow-agent` (or customize JQL in Settings).

---

## Daily Workflow

### Dashboard

| Action | Description |
|--------|-------------|
| **Refresh tickets** | Fetches pending Jira issues matching your JQL |
| **Run Next Ticket** | Runs the pipeline on the best readiness-scored ticket |
| **Run** (per row) | Runs pipeline for a specific ticket |
| **Smart Pick** | One-click run on highest-readiness ticket |

### Pipeline stages

1. **Preflight** — Validates config, Jira, Git, Cursor
2. **Detect** — Loads ticket; transitions to In Progress
3. **Generate** — Cursor agent implements on a feature branch
4. **Review** — AI review loop with optional auto-fix retries
5. **Approval** (optional) — Manual diff review before push
6. **Commit / Push** — Commits and pushes to remote
7. **Create PR** (optional) — Opens PR/MR on GitHub, GitLab, or Bitbucket
8. **Update Jira** — Posts review comment; transitions to Done if approved

### System tray

Enable **Minimize to system tray** in Settings. Closing the window keeps polling and notifications active. Tray menu: Show Window, Run Next Ticket, Quit.

---

## Settings Reference

### Core

| Setting | Purpose |
|---------|---------|
| Cursor API Key | Authenticates Cursor SDK agent runs |
| Jira URL / Email / Token | Jira Cloud REST API |
| Project Key | Default project for ticket creation |
| JQL | Query for pending tickets (default filters by label `devflow-agent`) |
| Repo Path | Local Git repository root |
| Git Provider | Auto-detect, GitHub, GitLab, or Bitbucket |
| Poll Interval | How often to check Jira when auto-run is enabled |

### Cloud Backend

| Setting | Purpose |
|---------|---------|
| Connect to cloud backend | Enable server integration |
| Backend URL | e.g. `http://localhost:8787` or your deployed URL |
| Backend API Key | Matches server `API_KEY` |
| Tenant ID | Multi-tenant slug (default: `default`) |
| Use JWT auth | Exchange API key for JWT tokens |
| Run as worker | Poll server and execute jobs on this machine |
| Worker tags | Comma-separated affinity tags (e.g. `frontend,gpu`) |
| Prefer this machine | Queue jobs from app with this machine as preferred worker |

When **worker mode** is on, automatic local Jira polling is paused to avoid duplicate pipelines.

### App Updates

| Setting | Purpose |
|---------|---------|
| Auto-check updates | Periodic check in packaged builds |
| Update feed URL | Generic `electron-updater` feed (hosts `latest.yml`) |

### Security

API keys and tokens are stored in the OS keychain when available (`safeStorage`), not in plain config files. Config export always strips secrets.

---

## Advanced Tab

| Feature | Description |
|---------|-------------|
| **Dry run** | Generate + review only; no commit/push |
| **Approval gate** | Block push until you approve the diff |
| **Auto PR/MR** | Create pull/merge request after push |
| **Custom prompts** | Override codegen and review instructions |
| **Branch template** | e.g. `feature/{key}-{slug}` |
| **Issue filters** | Exclude issue types, minimum priority |
| **Batch queue** | Enqueue multiple tickets sequentially |
| **Local webhook** | HTTP server for instant Jira triggers (port 3847) |
| **Cron scheduler** | Scheduled runs, e.g. weekdays 9am and 5pm |
| **Slack / Discord** | Notifications on success/failure |
| **Pipeline history** | Click a row for full stage log, review, and diff |
| **Config export/import** | Backup settings (secrets excluded) |

---

## Cloud Backend Manual

### Architecture

```
Jira Cloud ──webhook──▶ Backend Server ──job queue──▶ Desktop Worker ──▶ Git + Cursor AI
```

### Jira webhook setup

1. Deploy the server with a public HTTPS URL.
2. In Jira → **Settings → Webhooks**:
   - **URL:** `https://your-server.com/webhooks/jira/default` (or `/webhooks/jira/:tenant`)
   - **Header:** `Authorization: Bearer YOUR_WEBHOOK_SECRET`
   - Optional HMAC: `X-DevFlow-Signature: sha256=<hex of raw body>`
   - Optional tenant: `X-DevFlow-Tenant: default`
3. Enable **Run as worker** in the desktop app on the machine that has the repo.

### Job affinity

Route jobs to specific machines:

```json
POST /api/jobs/trigger
{
  "issueKey": "PROJ-42",
  "preferredWorkerId": "my-laptop-hostname-1.0.0",
  "affinityTags": ["gpu", "frontend"]
}
```

Workers register tags on startup from **Settings → Worker tags**.

### Admin operations (Dashboard Cloud Backend panel)

- **Queue job** — Manual trigger by issue key
- **Release stuck** — Recover timed-out jobs
- **Cleanup old** — Remove completed jobs past retention
- **Audit log** — Webhook, job, and admin events
- **Retry / Cancel** — Per-job actions on failed or pending jobs

### API authentication

| Method | Usage |
|--------|--------|
| API key | `Authorization: Bearer <API_KEY>` |
| JWT | `POST /api/auth/token` with `{ apiKey, tenantId, role }` → use returned token |
| Worker role | JWT with `role: "worker"` — poll/heartbeat/progress/complete only |
| Admin role | Full access to jobs, admin, SSE, stats |

---

## CI/CD Setup

### From Dashboard

1. **Install Workflow** — Writes provider CI file + `scripts/devflow-ci-review.mjs`
2. **Deploy + Wire Secrets + Push** — Installs, wires `CURSOR_API_KEY`, commits, pushes
3. **Wire CURSOR_API_KEY Only** — Updates remote secret without changing workflow files

### Provider tokens

| Provider | Token | Scopes |
|----------|-------|--------|
| GitHub | PAT | `repo`, `workflow` |
| GitLab | Personal token | `api`, Maintainer+ |
| Bitbucket | App password | Repository write, Pipelines admin |

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| No tickets shown | Check JQL, project key, and `devflow-agent` label on tickets |
| Pipeline busy | Only one pipeline runs at a time (global lock); wait or check tray |
| Cloud worker not picking jobs | Verify backend URL, API key, worker enabled; check affinity tags |
| Approval hangs (cloud) | Set headless timeout in Advanced; approve in UI when notified |
| Stash not restored | Fixed in recent builds — auto-stash is popped after every run |
| Health check fails | Open Health panel; fix red items (Jira token, repo path, Cursor key) |
| Updates not working | Auto-update only in packaged builds; set feed URL with valid `latest.yml` |

---

## Development & Testing

```bash
# Desktop
npm run dev
npm run typecheck
npm test

# Server
npm run server:dev
cd server && npm test && npm run build

# Full stack
docker compose up --build
```

---

## License

MIT — see [LICENSE](LICENSE) if present, otherwise MIT as stated in package.json.
