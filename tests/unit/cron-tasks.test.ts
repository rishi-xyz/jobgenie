import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The task runner.
 *
 * The underlying work is mocked here on purpose: what needs proving is the
 * wrapper's contract — that a task never throws at its caller, that a failure
 * is reported rather than propagated, and that an over-budget task is reported
 * as a timeout rather than as an error. A scheduler that cannot tell those
 * apart retries the wrong things.
 */

const ingestJobs = vi.fn();
const pruneStaleJobs = vi.fn();
const backfill = vi.fn();
const repairMissingEmbeddings = vi.fn();
const refreshStaleInsights = vi.fn();
const computeAllMatches = vi.fn();
const sweepStaleSessions = vi.fn();

vi.mock("@/server/jobs/ingest", () => ({ ingestJobs, pruneStaleJobs }));
vi.mock("@/server/rag/indexer", () => ({ backfill, repairMissingEmbeddings }));
vi.mock("@/server/insights/refresh", () => ({ refreshStaleInsights }));
vi.mock("@/server/jobs/compute", () => ({ computeAllMatches }));
vi.mock("@/server/interview/session", () => ({ sweepStaleSessions }));

const { CRON_TASKS, CRON_TASK_NAMES, isCronTaskName, runCronTask } =
  await import("@/server/cron/tasks");

beforeEach(() => {
  ingestJobs.mockResolvedValue({
    startedAt: new Date(),
    finishedAt: new Date(),
    results: [
      { source: "ARBEITNOW", status: "SUCCEEDED", seen: 3, upserted: 3, skipped: 0, pruned: 1 },
    ],
    totals: { seen: 3, upserted: 3, skipped: 0, pruned: 1 },
  });
  pruneStaleJobs.mockResolvedValue({ pruned: 2, bySource: { JOBICY: 2 } });
  backfill.mockResolvedValue({ created: 1, updated: 0, unchanged: 0, failed: 0, tokensUsed: 10 });
  repairMissingEmbeddings.mockResolvedValue({ repaired: 4, tokensUsed: 40 });
  refreshStaleInsights.mockResolvedValue({ refreshed: 1, skipped: 0, failed: 0, slugs: [] });
  computeAllMatches.mockResolvedValue({ users: 2, scored: 800, written: 800, failed: 0 });
  sweepStaleSessions.mockResolvedValue({ abandoned: 0 });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("the registry", () => {
  it("registers only tasks that are implemented", () => {
    // A task that answers "not implemented" is worse than a 404: the scheduler
    // reports success, the dashboard shows a green run, and nothing happened.
    expect(CRON_TASK_NAMES).toEqual([
      "jobs:ingest",
      "jobs:prune",
      "embeddings:backfill",
      "embeddings:repair",
      "matches:compute",
      "insights:refresh",
      "digest:build",
      "interviews:sweep",
    ]);
  });

  it("gives every task a description and a budget", () => {
    for (const name of CRON_TASK_NAMES) {
      const task = CRON_TASKS[name];
      expect(task.name).toBe(name);
      expect(task.description.length).toBeGreaterThan(20);
      // Below the route's maxDuration of 300s, so the task aborts itself
      // rather than being cut off mid-write by the platform.
      expect(task.maxDurationMs).toBeGreaterThan(0);
      expect(task.maxDurationMs).toBeLessThanOrEqual(300_000);
    }
  });

  it("recognises only the names it registered", () => {
    expect(isCronTaskName("jobs:ingest")).toBe(true);
    expect(isCronTaskName("digest:build")).toBe(true);
    expect(isCronTaskName("chat:summarise")).toBe(false);
    // The registry is a plain object, so a prototype key must not pass.
    expect(isCronTaskName("toString")).toBe(false);
    expect(isCronTaskName("__proto__")).toBe(false);
  });
});

describe("runCronTask", () => {
  it("reports a successful run with its detail", async () => {
    const result = await runCronTask("jobs:ingest");

    expect(result).toMatchObject({ task: "jobs:ingest", status: "ok" });
    expect(result.detail).toMatchObject({ totals: { upserted: 3 } });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(new Date(result.startedAt).getTime()).toBeLessThanOrEqual(Date.now());
    expect(result.error).toBeUndefined();
  });

  it("flattens a feed's own failure into the run's detail", async () => {
    // One feed failing is not the task failing: three working sources are
    // worth more than an all-or-nothing ingest.
    ingestJobs.mockResolvedValue({
      startedAt: new Date(),
      finishedAt: new Date(),
      results: [
        {
          source: "REMOTEOK",
          status: "FAILED",
          seen: 0,
          upserted: 0,
          skipped: 0,
          pruned: 0,
          error: "HTTP 503",
        },
      ],
      totals: { seen: 0, upserted: 0, skipped: 0, pruned: 0 },
    });

    const result = await runCronTask("jobs:ingest");

    expect(result.status).toBe("ok");
    expect(result.detail?.sources).toEqual([
      expect.objectContaining({ source: "REMOTEOK", status: "FAILED", error: "HTTP 503" }),
    ]);
  });

  it("returns an error instead of throwing", async () => {
    // The caller is an HTTP handler and a CLI; neither should have to catch.
    pruneStaleJobs.mockRejectedValue(new Error("connection terminated unexpectedly"));

    const result = await runCronTask("jobs:prune");

    expect(result).toMatchObject({ task: "jobs:prune", status: "error" });
    expect(result.error).toContain("connection terminated");
    expect(result.detail).toBeUndefined();
  });

  it("passes a signal every task can abort on", async () => {
    await runCronTask("embeddings:backfill");

    const [options] = backfill.mock.calls[0];
    expect(options.signal).toBeInstanceOf(AbortSignal);
    // The budget is what keeps a backfill from spending the day's neurons.
    expect(options.limit).toBe(200);
  });

  it("reports a task that outlives its budget as a timeout, not an error", async () => {
    /**
     * The distinction matters to whatever is watching: an error is a bug or an
     * outage, a timeout is a task that needs a smaller slice. Reported as the
     * same thing, a backfill that is simply too big looks like a broken feed.
     */
    refreshStaleInsights.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );

    vi.useFakeTimers();
    const run = runCronTask("insights:refresh");
    await vi.advanceTimersByTimeAsync(CRON_TASKS["insights:refresh"].maxDurationMs + 1);
    const result = await run;

    expect(result.status).toBe("timeout");
    expect(result.error).toContain("budget");
  });

  it("stops when its caller gives up", async () => {
    // A closed HTTP connection or a Ctrl-C in the CLI must reach the task.
    const caller = new AbortController();
    repairMissingEmbeddings.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted by caller")));
        }),
    );

    const run = runCronTask("embeddings:repair", { signal: caller.signal });
    caller.abort();

    await expect(run).resolves.toMatchObject({ status: "error", error: "aborted by caller" });
  });
});
