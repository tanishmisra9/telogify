<p align="center">
  <img src=".github/readme-logo.svg" width="320" alt="Telogify: Every weekend, cut the noise." />
</p>

<p align="center">
  <a href="https://github.com/tanishmisra9/telogify/actions/workflows/ci.yml"><img src="https://github.com/tanishmisra9/telogify/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license">
  <img src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <a href="https://www.telogify.com"><img src="https://img.shields.io/badge/live-telogify.com-2ea44f" alt="Live"></a>
</p>

F1 telemetry intelligence. Ingests a full FastF1 race weekend (all sessions) and produces
**3 quantified, telemetry-grounded insights** per race, plus qualifying car-character
insights and a season-long constructor/power-unit deployment view, delivered as a web page
and a post-race email digest. The insights are the product.

## Core principle: zero quantitative hallucination

A deterministic backend computes every number (corner deltas, straight speeds, stint pace,
finishing gaps, ERS deployment) and stores it in Postgres. The insight engine is a LangGraph
ReAct agent with bound tools that query Postgres (OpenAI by default, switchable to Anthropic
via `LLM_PROVIDER`). The model never invents a number; it retrieves exact values via tool
calls and writes prose around them. Every number in a published insight is traceable to a
logged tool return in `source_tool_calls_json`, and a guardrail + validation gate blocks
anything that isn't (see `backend/telogify/agent/guardrails.py` and `validation.py`).

## Stack

- **Backend:** Python 3.12, FastAPI, LangGraph, SQLModel + Alembic, Postgres, LangChain chat
  models (OpenAI default, Anthropic switchable via `LLM_PROVIDER`), FastF1, Resend, pytest.
  Manual CLI trigger only (no scheduler).
- **Frontend:** Vite + React + TypeScript + Tailwind v4 + Framer Motion. Custom SVG charts (no
  chart library). Vitest for unit tests.
- **Infra:** Railway (backend + Postgres), Vercel (frontend).

## Backend setup

```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt && pip install -e .
cp .env.example .env            # fill in secrets (see below)

# local Postgres (Homebrew postgresql@16)
createdb telogify_dev && createdb telogify_test
alembic upgrade head            # apply migrations to telogify_dev
```

### Environment variables (`backend/.env`)

| Var | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres URL. Local default `postgresql://localhost:5432/telogify_dev`. `postgres://` is auto-normalized. |
| `LLM_PROVIDER` | Insight agent backend: `openai` (default) or `anthropic`. Set in `.env`; no code change to switch. |
| `OPENAI_API_KEY` | Required when `LLM_PROVIDER=openai`. |
| `OPENAI_MODEL` | Code default `gpt-4.1` (`config.py`, `.env.example`); production sets `gpt-5.5`. |
| `ANTHROPIC_API_KEY` | Required when `LLM_PROVIDER=anthropic`. |
| `ANTHROPIC_MODEL` | Defaults to `claude-sonnet-5`. |
| `RESEND_API_KEY` | Required by `send-digest`. Pre-domain, uses Resend's shared sender. |
| `RESEND_FROM` | Sender, e.g. `Telogify <insights@telogify.app>` once the domain is verified. |
| `FASTF1_CACHE` | FastF1 on-disk cache dir (default `.fastf1_cache`). |
| `WEB_BASE_URL` | Base URL the email CTA links to. |

### CLI

```bash
telogify run-weekend 2025 11          # ingest + compute + generate and persist 3 insights
telogify run-weekend 2026             # all completed rounds for the season (one agent call per weekend)
telogify run-weekend 2026 --dry-run   # preview which rounds would run, no API spend

telogify run-insights 2026            # LLM-only: regenerate insights for all ingested completed rounds
telogify run-insights 2026 8          # LLM-only: regenerate insights for one round (no FastF1 re-ingest)
telogify run-insights 2026 --dry-run  # preview insight regen rounds, no API spend

telogify run-season-deployment 2026   # LLM verdicts for the season deployment section, one per power-unit manufacturer

telogify ingest 2026                  # FastF1 ingest only, no analysis/candidates/LLM call, zero API spend --
                                       # the cheap path to re-run every extractor after one of them changes
telogify ingest 2026 8                # same, for a single round
telogify ingest 2026 --dry-run        # preview which rounds would be ingested

telogify diagnose 2025 11             # ranking sanity: clean-lap counts + attribution confidence
telogify list-insights                # print all persisted insights, grouped by weekend
telogify list-insights 2026           # same, filtered to one season
telogify send-digest 2025 11          # email the 3 insights to subscribers via Resend
telogify preview-digest 2025 11       # render the email digest to a local HTML file, no send, no API key
```

### Migrations

```bash
alembic revision --autogenerate -m "message"   # after changing models.py
alembic upgrade head
```

### Tests

```bash
pytest                                          # requires telogify_test to exist; tests create/drop their own tables
pytest --cov=telogify --cov-report=term-missing # same, with a coverage report (90% gate)
```

### API (local)

```bash
uvicorn telogify.api.main:app --reload    # http://localhost:8000
```

## Frontend setup

```bash
cd frontend
npm install
cp .env.example .env     # set VITE_API_URL if the backend is not on localhost:8000
npm run dev              # http://localhost:5173
npm run build            # production build to dist/
npm test                 # vitest unit tests (pure lib functions)
```

Routes: landing (`/`), weekends index (`/weekends`), race weekend page
(`/weekends/:year/:round`: 3 insights, pace/degradation/qualifying charts including "The fight
to pole" P1-vs-P2 telemetry scrub, and finishing order, with a left-hand section rail on wide
screens that jumps to each section and chart), season snapshot (`/season[/:year]`:
constructor ranking (recency-weighted pace/quali blend), form guide, season-wide trend and ERS
deployment charts), and subscribe
(`/subscribe`, a double opt-in signup form; `/subscribe/verify` and `/unsubscribe` complete it).

## Deploy

**Backend (Railway):** create a project, add the Postgres plugin (injects `DATABASE_URL`),
and point a service at this repo with root directory `backend`. `backend/railway.toml`
runs `alembic upgrade head` then `uvicorn` on deploy. Set `LLM_PROVIDER` and the matching API key
(`OPENAI_API_KEY` or `ANTHROPIC_API_KEY`), plus `RESEND_API_KEY`, `RESEND_FROM`, and
`WEB_BASE_URL` in the service variables.

**Frontend (Vercel):** import the repo with root directory `frontend` (Vite is
auto-detected, output `dist`). `frontend/vercel.json` rewrites all routes to `index.html`
for client-side routing. Set `VITE_API_URL` to the Railway backend URL.

CI (`.github/workflows/ci.yml`) runs the backend tests, the frontend tests and build, and the version check.

## Versioning

`frontend/package.json` `version` is the one release number. The footer shows it (Vite injects it as
`__APP_VERSION__`) and links to `/changelog`, which renders `frontend/src/lib/changelog.ts`.
`backend/pyproject.toml` carries the same number.

- **major**: a full redesign. **minor**: a new user-visible feature or page. **patch**: a bug fix, a round of
  polish, a refactor or chore. **tweak** (a fourth number, `1.12.2.1`): one small change to something already
  there, such as a hover, a spacing or a line of copy. Lower numbers reset to 0 (a tweak of 0 is not written).
  1.0.0 is the public launch (26 July 2026). Pick the smallest level that fits.
  Releases from 1.10.1 on were renumbered on 4 December 2026 under that rule, so commit messages from 3 and
  4 December carry the old, higher numbers.
- **Every change that ships bumps the version and adds a changelog entry in the same commit**: one plain line
  per visible change, written for visitors. Docs-only changes don't bump. A feature branch carries one bump
  over `main`; add to that entry instead of bumping on every push.
- `cd frontend && npm version <x.y.z> --no-git-tag-version` (updates the lockfile too), then the
  `pyproject.toml` line and the changelog. `npm version` rejects four parts, so for a tweak edit `package.json`
  and the lockfile's two `version` lines by hand (`npm ci` accepts it).
- Check: `node scripts/check-version.mjs [base]` from the repo root (Node 22.18+, which runs the `.ts` changelog directly) (base defaults to `origin/main`). CI's
  `version` job runs it on every push and PR.

## Contributing

`.githooks/pre-commit` runs `gitleaks protect --staged` to block committing secrets. It's
tracked in the repo but not auto-activated on clone:

```bash
git config core.hooksPath .githooks   # once per clone
brew install gitleaks                 # if the binary isn't already present
```

## Validation

```bash
telogify run-weekend 2025 11   # Austrian GP; persists 3 insights with traceable numbers
telogify diagnose 2025 11      # sane clean-lap counts, no mid-field team buried
telogify send-digest 2025 11   # well-formed email with the 3 insights and a working CTA
```
