# JobGenie

A career tool that does the unglamorous parts of a job hunt: it ingests real
postings, scores them against your profile, tracks the applications, tears
down your resume against a specific posting, and tells you what to learn next —
each answer grounded in retrieved text and able to show its sources.

Every AI feature runs through one gateway with quotas, moderation, structured
output and an audit trail, and works with no provider keys configured at all
(the features return a typed "add your own key" result instead of crashing).

## Features

- **Job board** — four public feeds ingested, deduplicated by fingerprint, with
  filters and per-posting pages
- **Matching** — profiles scored 0–100 against recent postings, with the
  reasons and the missing skills spelled out
- **Application tracker** — stages, next actions and an event trail per
  application
- **Resume builder and teardown** — versioned markdown, ATS scoring, PDF
  export, and a roast that cites the posting's own words
- **Cover letters** — grounded in your resume and the posting, with citations
- **Interview prep** — RAG-grounded question sets, graded per answer
- **Learning** — skill gaps derived from the jobs you actually match, plus a
  plan and an industry digest
- **BYOK** — bring your own provider key, stored AES-256-GCM encrypted, which
  also lifts your daily token cap

## Tech Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16.4 (App Router, Turbopack), React 19.3 |
| Language | TypeScript 5.9, strict |
| Database | PostgreSQL 18 + pgvector 0.8, Prisma 7.10 (Rust-free client, `pg` driver adapter) |
| Auth | Better Auth 1.7 (email/password, Google, GitHub) |
| AI | Vercel AI SDK 7 over Cloudflare Workers AI and OpenRouter; per-user BYOK |
| Retrieval | pgvector + `pg_trgm` full-text, hybrid fusion with a cross-encoder reranker |
| UI | Tailwind CSS 4, Radix primitives, Recharts, next-themes |
| Validation | Zod 4 on every boundary, including `src/env.ts` at boot |
| Tests | Vitest 5 (unit + integration against a real Postgres), Playwright |
| Runtime | Bun 1.3 |

## Prerequisites

- Bun 1.2+ (Node 20.9+ also works for the app itself)
- Docker, for Postgres with pgvector
- No AI provider key is required to run the app

## Installation

```bash
git clone https://github.com/yourusername/jobgenie.git
cd jobgenie
bun install          # runs `prisma generate` via postinstall
cp .env.example .env # then fill in the blanks
```

`.env.example` documents every variable; `src/env.ts` validates them at boot,
so a missing or malformed value fails the start with a readable error rather
than turning into `undefined` at runtime. The minimum is `DATABASE_URL`,
`BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`.

Bring up the database and apply migrations:

```bash
bun run db:up        # starts pgvector/pgvector:0.8.7-pg18 on port 5433
bun run db:deploy    # prisma migrate deploy
bun run db:seed      # optional sample data
```

Port 5433 is deliberate: it keeps the container clear of a system Postgres on
5432. The test database is a separate container on 5435 (`bun run db:test:up`).

## Development

```bash
bun run dev          # next dev --turbopack, http://localhost:3000
```

Checks, all of which must pass:

```bash
bun run typecheck
bun run lint
bun run format:check
bun run test             # unit
bun run test:integration # needs: bun run db:test:up
bun run test:e2e         # Playwright
```

## Building for Production

```bash
bun run build
bun run start
```

## Scheduled tasks

Background work that used to happen on the request path — and some that never
happened at all — runs as seven named tasks:

| Task                  | What it does                                                    |
| --------------------- | --------------------------------------------------------------- |
| `jobs:ingest`         | Fetches every job feed outside its minimum interval, then prunes |
| `jobs:prune`          | Drops postings past each source's retention window              |
| `embeddings:backfill` | Embeds and indexes changed documents, 200 at a time             |
| `embeddings:repair`   | Re-embeds chunks left without a vector by a partial failure     |
| `matches:compute`     | Scores every onboarded profile against recent postings          |
| `insights:refresh`    | Regenerates industry insights whose week has elapsed            |
| `digest:build`        | Collects recent, well-read stories per industry in use          |

Run one locally:

```bash
bun run cron jobs:ingest          # or: bun run cron   to list them
```

In a deployment they are HTTP endpoints, guarded by a bearer token:

```bash
curl -X POST "$APP_URL/api/cron/jobs:ingest" -H "Authorization: Bearer $CRON_SECRET"
```

`CRON_SECRET` (`openssl rand -hex 32`) is **required**: with none set the
endpoint answers 503 rather than running unauthenticated, because an open
`/api/cron/jobs:ingest` is a free way for anyone to make the server hammer four
job feeds until their rate limits suspend our access.

Two schedules are committed, and they are not redundant. `vercel.json` is for a
Pro deployment; `.github/workflows/cron.yml` is what actually runs on the free
tier, where Vercel allows two cron jobs evaluated once a day and this project
wants ingestion every three hours. The Actions workflow needs `APP_URL` and
`CRON_SECRET` as repository secrets.

Each task is bounded and idempotent: the schedule is at-least-once, a task
aborts itself at its own budget rather than being cut off mid-write by the
platform, and a failed run answers 500 so a monitor notices instead of showing a
green run that quietly did nothing.

## Project Structure

```
src/
├── app/
│   ├── (auth)/              # sign-in
│   ├── (platform)/          # dashboard, jobs, applications, resume,
│   │                        # interview, ai-cover-letter, learn, settings
│   └── api/                 # Better Auth handler, cron endpoints
├── actions/                 # server actions — the only mutation path
├── server/
│   ├── ai/                  # gateway: providers, quota, guardrails, prompts
│   ├── rag/                 # chunk, embed, index, retrieve, ground
│   ├── jobs/                # feed adapters, normalise, ingest, match
│   ├── applications/        # tracker
│   ├── learning/            # skill gaps, plans, digest
│   ├── insights/            # industry insights
│   ├── resume/              # ATS scoring
│   ├── cron/                # the seven scheduled tasks
│   └── auth/                # session helpers
├── components/              # UI, feature-first, ui/ holds the primitives
├── lib/                     # prisma client, schemas, logger, helpers
├── generated/prisma/        # generated client (committed, not formatted)
└── env.ts                   # validated environment
prisma/                      # schema + SQL migrations
tests/                       # unit, integration, rag, e2e, fixtures
```

Two rules hold the shape together: mutations go through `src/actions`, which
calls into `src/server`, and nothing in `src/server` is imported by a client
component (`server-only` enforces it). `src/generated/prisma` is committed and
excluded from Prettier and ESLint.

## The AI gateway

Every generation takes one path, `runStructured` in `src/server/ai/run.ts`:

```
resolve model → reserve quota → check input → generate (schema-constrained)
    → validate → check output → reconcile usage → log
```

Each step is there because its absence caused a real bug: four module-scope
model clients, no quota, raw interpolation of attacker-controlled text,
`JSON.parse` on fenced output, unvalidated objects spread into `upsert`, and no
record that any call ever happened. The quota is refunded on every failure
path, so a provider outage cannot silently eat a user's daily allowance.

Models are data in `src/server/ai/models.ts` — one place to add a model, change
a default or reorder a fallback chain.

## Contributing

1. Branch from `Head`
2. Keep `typecheck`, `lint`, `format:check`, `test` and `test:integration` green
3. One-line commit subjects
4. Open a pull request

## License

MIT — see [LICENSE](LICENSE).
