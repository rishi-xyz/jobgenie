import { checkHealth } from "@/server/health";

/**
 * GET /api/health (task 7.2).
 *
 * Public and unauthenticated, because the things that call it — a Docker
 * HEALTHCHECK, an uptime monitor, a load balancer — carry no session. It says
 * nothing a visitor could not infer, and no feed error text (see
 * src/server/health.ts).
 *
 * 503 only when the database is unreachable; `degraded` is still a 200.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const report = await checkHealth();
  return Response.json(report, {
    status: report.status === "down" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
