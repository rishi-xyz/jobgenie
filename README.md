# JobGenie

A career tool that does the unglamorous parts of a job hunt: it ingests real
postings, scores them against your profile, tracks the applications, roasts
your resume, interviews you about it, and tells you what to learn next —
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
- **Resume roast** — upload a PDF, get a scored opinion, the lines to fix and an
  ATS check. Nothing about it is stored
- **Interview prep** — RAG-grounded question sets, graded per answer, plus a
  **spoken interview** you answer out loud, where each question follows from
  what you just said. It can also start from your resume, on your own API key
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
| Auth | Better Auth 1.7 (email and password) |
| AI | Vercel AI SDK 7 over Cloudflare Workers AI and OpenRouter; per-user BYOK |
| Retrieval | pgvector + Postgres full-text search, fused by rank, optional cross-encoder reranker |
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

Retrieval (grounding for interviews and the resume review) is hybrid: a vector search and a full-text search, fused. The vector half needs
Cloudflare Workers AI credentials; without them, documents are still indexed
and search runs on full text alone, so grounding works on a fresh clone. Index
what is in the database with:

```bash
bun run cron:embeddings:backfill   # the 200 newest of each kind per run
```

Adding the credentials later needs no re-index: `bun run cron:embeddings:repair`
fills in the vectors that are missing.

## Resume uploads

A resume is untrusted input twice over: as a file, and as text a model reads.

- **The file.** PDF only, 4 MB and 10 pages at most, checked by content and not
  by name. It is parsed in a separate Node process (`src/server/resume/pdf`)
  with no network, no environment and no file access beyond the parser itself,
  and that process is killed at 10 seconds or 350 MB. A decompression bomb
  costs its own upload and nothing else. The memory limit is measured through
  `/proc`, so it applies on Linux; elsewhere only the time limit does.
- **The text.** Invisible characters, unreadably small text and lines written to
  an AI are cut, contact details are redacted, and the rest reaches the model
  marked as data. No filter catches every injection, so the damage is bounded
  too: the model has no tools, answers in a fixed schema, and does not set the
  ATS part of the score.

The upload rate limit is held in memory, so it is per server process.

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
bun run test:e2e         # Playwright; needs: bun run db:test:up
```

The end-to-end suite builds and starts the production server itself, with
nothing from your `.env`: sessions are written straight to the test database
instead of going through the form, and the server's outbound HTTP is pointed at
a closed port, so no test can reach a real AI provider. That last part needs
Node 24 or newer (`NODE_USE_ENV_PROXY`), and the suite refuses to start on
anything older. First run:
`bunx playwright install --only-shell chromium`.

## Building for Production

```bash
bun run build
bun run start
```

### Docker

The `Dockerfile` builds the standalone server into a small Node image that runs
as a non-root user and checks itself against `/api/health`. Migrations are a
separate target, run once before the app starts rather than by every container
on boot:

```bash
docker compose --profile app up --build   # db, then migrate, then the app on :3000
```

Or build and run the images yourself:

```bash
docker build -t jobgenie .
docker build --target migrate -t jobgenie-migrate .
docker run --rm -e DATABASE_URL=… jobgenie-migrate
docker run -p 3000:3000 -e DATABASE_URL=… -e BETTER_AUTH_SECRET=… … jobgenie
```

No secret is needed to build, and none ends up in the image: `.dockerignore`
keeps `.env` out of the build context, because Next would otherwise copy it into
the standalone output. Every variable is read from the container's environment
at start. `docker run --env-file` does not strip quotes the way dotenv does, so
values in a file passed that way must be unquoted; compose's `env_file` handles
them.

The container has no scheduler of its own. Point `.github/workflows/cron.yml`
(or any cron) at the deployment, as described below.

## Scheduled tasks

Background work that used to happen on the request path — and some that never
happened at all — runs as eight named tasks:

| Task                  | What it does                                                    |
| --------------------- | --------------------------------------------------------------- |
| `jobs:ingest`         | Fetches every job feed outside its minimum interval, then prunes |
| `jobs:prune`          | Drops postings past each source's retention window              |
| `embeddings:backfill` | Embeds and indexes changed documents, 200 at a time             |
| `embeddings:repair`   | Re-embeds chunks left without a vector by a partial failure     |
| `matches:compute`     | Scores every onboarded profile against recent postings          |
| `insights:refresh`    | Regenerates industry insights whose week has elapsed            |
| `digest:build`        | Collects recent, well-read stories per industry in use          |
| `interviews:sweep`    | Abandons spoken interviews left open, unanswered, for an hour   |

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

The schedule is `.github/workflows/cron.yml`, and it needs `APP_URL` and
`CRON_SECRET` as repository secrets. It is not in `vercel.json` because Vercel's
Hobby plan refuses to deploy a cron job that runs more than once a day, and this
project wants ingestion every three hours.

`vercel.json` turns on Fluid compute. Without it the Hobby plan caps a function
at 60 seconds and refuses to deploy the AI and scheduler routes, which ask for up
to 300.

Each task is bounded and idempotent: the schedule is at-least-once, a task
aborts itself at its own budget rather than being cut off mid-write by the
platform, and a failed run answers 500 so a monitor notices instead of showing a
green run that quietly did nothing.

## Health and admin

`GET /api/health` is public, for a container healthcheck or an uptime monitor.
It answers **503 only when the database is unreachable**. A failing or stale job
feed reports `"status": "degraded"` with a 200, because restarting the web
process does not fix a third-party feed; alert on the `status` field if you want
to hear about feeds. It never includes a feed's error text.

`/admin` shows what the health check summarises: each feed's recent runs with
their errors, AI requests and failures by feature over the last 24 hours, and how
much of the retrieval index is missing embeddings. Everyone but an admin gets a
404. The role is granted from the command line, after the user has signed in
once:

```bash
bun run admin grant you@example.com   # or: revoke, list
```

## Project Structure

```
src/
├── app/
│   ├── (auth)/              # sign-in
│   ├── (platform)/          # dashboard, jobs, applications, resume,
│   │                        # interview, learn, settings
│   └── api/                 # Better Auth handler, cron, resume uploads
├── actions/                 # server actions — the only mutation path
├── server/
│   ├── ai/                  # gateway: providers, quota, guardrails, prompts
│   ├── rag/                 # chunk, embed, index, retrieve, ground
│   ├── jobs/                # feed adapters, normalise, ingest, match
│   ├── applications/        # tracker
│   ├── learning/            # skill gaps, plans, digest
│   ├── insights/            # industry insights
│   ├── resume/              # sandboxed PDF reading, guards, ATS scoring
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

## Spoken interviews

`/interview/live` is a mock interview you answer out loud. It is the only
feature here that is more than one provider call per interaction, so it is
worth saying how it fits together:

```
speak ──> POST /api/interview/answer ──> Whisper: transcribe the answer
                                     ──> one model call: grade that answer
                                         AND ask what follows from it
      <── the next question, as text <──
          POST /api/interview/speak  ──> MeloTTS: synthesise one turn
```

Four decisions are load-bearing:

- **The text is the feature; the voice is an enhancement.** Every question is
  on screen before it is spoken, every answer is shown as it was transcribed,
  and typing an answer is a button rather than an error state. A user with no
  microphone, in an open-plan office, or on a browser that cannot record gets
  the whole feature.
- **No audio is stored.** A recording of someone's voice is the most sensitive
  thing this app could hold, and it is useless once transcribed. A turn keeps
  the transcript and the duration; the blob is discarded with the request.
- **`/api/interview/speak` names a turn, not text.** An endpoint that
  synthesised arbitrary text would be a free text-to-speech API with someone
  else's quota attached. The only speakable text is a question this app
  generated, in a session belonging to the caller.
- **Audio is metered, and your own key cannot cover it.** Workers AI bills
  neurons while this app's allowance is counted in tokens, so
  `AUDIO_TOKEN_COST` converts between them with a documented proxy: the
  reservation is computed from the upload's byte length — which the server
  measures, rather than a duration the client claims — and then reconciled
  against the duration Whisper reports it decoded. Both directions appear in
  the usage ledger under `TRANSCRIBE` and `SPEAK`. No BYOK provider here offers
  transcription, so unlike every other feature a user key does not lift this
  cap, and the UI says so.

It needs nothing new in `.env`. It does need the microphone, which is why
`next.config.ts` sends `Permissions-Policy: microphone=(self)`: a blanket
`microphone=()` is enforced before any permission prompt, so `getUserMedia`
rejects and the user is never asked. Recording also requires a secure context —
`localhost` counts, a LAN IP over plain http does not.

## Contributing

1. Branch from `Head`
2. Keep `typecheck`, `lint`, `format:check`, `test` and `test:integration` green
3. One-line commit subjects
4. Open a pull request

## License

MIT — see [LICENSE](LICENSE).
