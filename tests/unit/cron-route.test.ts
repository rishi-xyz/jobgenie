import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CronRunResult } from "@/server/cron/tasks";

/**
 * The scheduler endpoint's guard.
 *
 * This route runs privileged background work — four outbound job feeds, the
 * embedding budget, the model — on nothing but a bearer token, so the guard is
 * the whole security story and is tested as such. The work itself is mocked.
 */

const SECRET = "test-cron-secret-0123456789";

const runCronTask = vi.fn<(name: string, options?: unknown) => Promise<CronRunResult>>();
// LOG_LEVEL is in here because mocking @/env also replaces what the logger
// reads, and the suite's silent level with it.
const envValues: { CRON_SECRET: string | undefined; LOG_LEVEL: string } = {
  CRON_SECRET: SECRET,
  LOG_LEVEL: "silent",
};

vi.mock("@/env", () => ({ env: envValues }));
vi.mock("@/server/cron/tasks", () => ({
  runCronTask,
  CRON_TASK_NAMES: ["jobs:ingest", "jobs:prune"],
  isCronTaskName: (value: string) => ["jobs:ingest", "jobs:prune"].includes(value),
}));

const { GET, POST } = await import("@/app/api/cron/[task]/route");

function context(task: string) {
  return { params: Promise.resolve({ task }) } as RouteContext<"/api/cron/[task]">;
}

function request(headers: Record<string, string> = {}) {
  return new Request("https://jobgenie.test/api/cron/jobs:ingest", { method: "POST", headers });
}

beforeEach(() => {
  envValues.CRON_SECRET = SECRET;
  runCronTask.mockResolvedValue({
    task: "jobs:ingest",
    status: "ok",
    startedAt: new Date().toISOString(),
    durationMs: 12,
    detail: { totals: { upserted: 3 } },
  });
});

afterEach(() => vi.clearAllMocks());

describe("authorization", () => {
  it("runs the task for a correct bearer token", async () => {
    const response = await POST(
      request({ authorization: `Bearer ${SECRET}` }),
      context("jobs:ingest"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ task: "jobs:ingest", status: "ok" });
    expect(runCronTask).toHaveBeenCalledWith("jobs:ingest", expect.anything());
  });

  it("accepts the secret in x-cron-secret, for a scheduler that cannot set a bearer", async () => {
    const response = await POST(request({ "x-cron-secret": SECRET }), context("jobs:prune"));
    expect(response.status).toBe(200);
  });

  it("supports GET, because that is what Vercel Cron issues", async () => {
    const get = new Request("https://jobgenie.test/api/cron/jobs:ingest", {
      headers: { authorization: `Bearer ${SECRET}` },
    });

    expect((await GET(get, context("jobs:ingest"))).status).toBe(200);
  });

  it("rejects a request with no secret", async () => {
    const response = await POST(request(), context("jobs:ingest"));

    expect(response.status).toBe(401);
    expect(runCronTask).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret, and one of a different length", async () => {
    for (const presented of ["nope", `${SECRET}x`, SECRET.slice(0, -1), ""]) {
      const response = await POST(
        request({ authorization: `Bearer ${presented}` }),
        context("jobs:ingest"),
      );
      expect(response.status).toBe(401);
    }

    // A length mismatch must not throw out of timingSafeEqual, which is why
    // the comparison runs over digests rather than the raw strings.
    expect(runCronTask).not.toHaveBeenCalled();
  });

  it("tells an unauthorised caller nothing, not even whether the task exists", async () => {
    const response = await POST(request(), context("no-such-task"));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthorized" });
  });

  it("refuses to run at all when no secret is configured", async () => {
    /**
     * Closed, not open. An unguarded /api/cron/jobs:ingest is a free way for
     * anyone to make the server hammer four job feeds until their rate limits
     * suspend our access.
     */
    envValues.CRON_SECRET = undefined;

    const response = await POST(
      request({ authorization: "Bearer anything" }),
      context("jobs:ingest"),
    );

    expect(response.status).toBe(503);
    expect(runCronTask).not.toHaveBeenCalled();
  });
});

describe("dispatch", () => {
  it("answers 404 with the list for an authorised request for an unknown task", async () => {
    const response = await POST(
      request({ authorization: `Bearer ${SECRET}` }),
      context("matches:compute"),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: "unknown task",
      tasks: ["jobs:ingest", "jobs:prune"],
    });
  });

  it("answers 500 when the task failed, with the result in the body", async () => {
    // A green run that quietly did nothing is the failure mode worth avoiding.
    runCronTask.mockResolvedValue({
      task: "jobs:ingest",
      status: "error",
      startedAt: new Date().toISOString(),
      durationMs: 5,
      error: "connection terminated unexpectedly",
    });

    const response = await POST(
      request({ authorization: `Bearer ${SECRET}` }),
      context("jobs:ingest"),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ status: "error" });
  });

  it("answers 504 when the task ran out of budget", async () => {
    runCronTask.mockResolvedValue({
      task: "embeddings:backfill",
      status: "timeout",
      startedAt: new Date().toISOString(),
      durationMs: 300_000,
      error: "task budget exceeded",
    });

    const response = await POST(
      request({ authorization: `Bearer ${SECRET}` }),
      context("jobs:ingest"),
    );
    expect(response.status).toBe(504);
  });
});
