import { createHash, timingSafeEqual } from "node:crypto";

import { env } from "@/env";
import { log } from "@/lib/logger";
import { CRON_TASK_NAMES, isCronTaskName, runCronTask } from "@/server/cron/tasks";

/**
 * The scheduler's entry point: POST or GET /api/cron/<task>.
 *
 * One route for every task, because the alternative is five near-identical
 * route files and a sixth that is subtly different. The task name is the
 * segment; the registry decides what exists.
 *
 * `force-dynamic` because a scheduled POST must never be served from a cache,
 * and `maxDuration` because the default serverless budget is shorter than a
 * backfill — the task's own budget in the registry is set below this, so the
 * task aborts itself and reports rather than being cut off mid-write.
 *
 * GitHub Actions (.github/workflows/cron.yml) uses POST. GET is supported for
 * Vercel Cron, which issues it with `Authorization: Bearer $CRON_SECRET`.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const logger = log("cron:http");

/**
 * Compares the presented secret in constant time.
 *
 * `a === b` on a secret leaks its length and a prefix through timing. That is a
 * thin channel over the internet, but this is the one endpoint that runs
 * privileged background work on nothing but a bearer token, and the fix is one
 * function call.
 */
function secretMatches(presented: string, expected: string): boolean {
  // timingSafeEqual throws on a length mismatch — itself the leak it exists to
  // prevent — so compare digests, which are always 32 bytes.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(presented), digest(expected));
}

function presentedSecret(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();

  // Vercel Cron sends the bearer header; this is for a self-hosted scheduler
  // that can only set a custom header.
  return request.headers.get("x-cron-secret");
}

async function handle(request: Request, context: RouteContext<"/api/cron/[task]">) {
  const { task } = await context.params;

  /**
   * No secret configured means the endpoint is closed, not open. An unguarded
   * /api/cron/jobs:ingest is a free way for anyone to make the server hammer
   * four job feeds until their rate limits suspend our access.
   */
  if (!env.CRON_SECRET) {
    logger.error({ task }, "cron request refused: CRON_SECRET is not set");
    return Response.json({ error: "scheduler is not configured" }, { status: 503 });
  }

  const presented = presentedSecret(request);
  if (!presented || !secretMatches(presented, env.CRON_SECRET)) {
    // No detail: an unauthenticated caller learns nothing, not even whether
    // the task exists.
    logger.warn({ task }, "cron request rejected");
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  if (!isCronTaskName(task)) {
    return Response.json({ error: "unknown task", tasks: CRON_TASK_NAMES }, { status: 404 });
  }

  const result = await runCronTask(task, { signal: request.signal });

  /**
   * The body always carries the result; the status is for whatever is watching
   * the schedule. A failed task answers 500 so a monitor notices, rather than
   * a green run that quietly did nothing.
   */
  const status = result.status === "ok" ? 200 : result.status === "timeout" ? 504 : 500;
  return Response.json(result, { status });
}

export async function POST(request: Request, context: RouteContext<"/api/cron/[task]">) {
  return handle(request, context);
}

export async function GET(request: Request, context: RouteContext<"/api/cron/[task]">) {
  return handle(request, context);
}
