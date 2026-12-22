import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/health (task 7.2).
 *
 * The property worth pinning is the split: only the database decides the HTTP
 * status, while a failing or stale feed degrades the report and still answers
 * 200, so a container healthcheck never restart-loops over a third-party feed.
 */

const queryRaw = vi.fn<() => Promise<unknown>>();
const lastIngestionRuns = vi.fn<() => Promise<unknown[]>>();

vi.mock("@/lib/prisma", () => ({ client: { $queryRaw: queryRaw } }));
vi.mock("@/server/jobs/ingest", () => ({ lastIngestionRuns }));

const { assessIngestion, STALE_AFTER_MS, STUCK_AFTER_MS } = await import("@/server/health");
const { GET } = await import("@/app/api/health/route");

const NOW = new Date("2026-12-22T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function run(source: string, status: string, startedAgoMs: number) {
  return {
    source,
    status,
    startedAt: ago(startedAgoMs),
    finishedAt: status === "RUNNING" ? null : ago(startedAgoMs - 1_000),
  } as Parameters<typeof assessIngestion>[0][number];
}

describe("assessIngestion", () => {
  const sources = ["ARBEITNOW", "REMOTIVE"] as Parameters<typeof assessIngestion>[2];

  it("passes a recent success", () => {
    const [arbeitnow] = assessIngestion([run("ARBEITNOW", "SUCCEEDED", 60_000)], NOW, sources);
    expect(arbeitnow).toMatchObject({ source: "ARBEITNOW", status: "SUCCEEDED", ok: true });
  });

  it("fails a success older than the stale window", () => {
    const [arbeitnow] = assessIngestion(
      [run("ARBEITNOW", "SUCCEEDED", STALE_AFTER_MS + 1)],
      NOW,
      sources,
    );
    expect(arbeitnow.ok).toBe(false);
  });

  it("fails a failed run however recent", () => {
    const [arbeitnow] = assessIngestion([run("ARBEITNOW", "FAILED", 1_000)], NOW, sources);
    expect(arbeitnow.ok).toBe(false);
  });

  it("passes a run in progress, and fails one that was cut off", () => {
    expect(assessIngestion([run("ARBEITNOW", "RUNNING", 60_000)], NOW, sources)[0].ok).toBe(true);
    expect(
      assessIngestion([run("ARBEITNOW", "RUNNING", STUCK_AFTER_MS + 1)], NOW, sources)[0].ok,
    ).toBe(false);
  });

  it("reports a configured source with no run on record as NEVER", () => {
    const report = assessIngestion([run("ARBEITNOW", "SUCCEEDED", 1_000)], NOW, sources);
    expect(report[1]).toEqual({
      source: "REMOTIVE",
      status: "NEVER",
      startedAt: null,
      finishedAt: null,
      ok: false,
    });
  });
});

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    queryRaw.mockReset().mockResolvedValue([{ "?column?": 1 }]);
    lastIngestionRuns
      .mockReset()
      .mockResolvedValue(
        ["ARBEITNOW", "REMOTIVE", "JOBICY", "REMOTEOK"].map((s) => run(s, "SUCCEEDED", 60_000)),
      );
  });

  it("is ok with a reachable database and fresh feeds", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.status).toBe("ok");
    expect(body.database.ok).toBe(true);
  });

  it("is degraded but still 200 when a feed is failing", async () => {
    lastIngestionRuns.mockResolvedValue([run("ARBEITNOW", "FAILED", 1_000)]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("degraded");
  });

  it("is degraded, not down, when the run history cannot be read", async () => {
    lastIngestionRuns.mockRejectedValue(new Error("relation does not exist"));
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "degraded", ingestion: null });
  });

  it("is down with a 503 when the database is unreachable", async () => {
    queryRaw.mockRejectedValue(new Error("ECONNREFUSED"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      status: "down",
      database: { ok: false },
      ingestion: null,
    });
    expect(lastIngestionRuns).not.toHaveBeenCalled();
  });

  it("never leaks a feed's error text", async () => {
    lastIngestionRuns.mockResolvedValue([
      { ...run("ARBEITNOW", "FAILED", 1_000), error: "https://upstream.example/secret?token=abc" },
    ]);
    const text = await (await GET()).text();
    expect(text).not.toContain("upstream.example");
  });
});
