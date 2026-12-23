import { formatDistanceStrict } from "date-fns";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { humanize } from "@/lib/utils";
import type { AdminOverview } from "@/server/admin/overview";

/**
 * The admin page's sections (task 7.2). Server components: the page is read
 * once per load and has nothing to interact with beyond expanding an error.
 */

const ago = (date: Date, now: Date) => formatDistanceStrict(date, now, { addSuffix: true });

function duration(start: Date, end: Date | null): string {
  if (!end) return "—";
  const ms = end.getTime() - start.getTime();
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`;
}

function hours(ms: number): string {
  return `${Math.round(ms / 3_600_000)}h`;
}

function StatusBadge({ status }: { status: string }) {
  const variant =
    status === "SUCCEEDED" || status === "ok"
      ? "secondary"
      : status === "FAILED" || status === "down" || status === "NEVER"
        ? "destructive"
        : "outline";
  return <Badge variant={variant}>{humanize(status)}</Badge>;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function SummarySection({ overview }: { overview: AdminOverview }) {
  const { health, index, totals } = overview;
  const failingSources = health.ingestion?.filter((source) => !source.ok).length;

  return (
    <section aria-labelledby="summary-heading" className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 id="summary-heading" className="text-lg font-semibold">
          Health
        </h2>
        <StatusBadge status={health.status} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Database"
          value={health.database.ok ? `${health.database.latencyMs} ms` : "unreachable"}
          hint="Round trip for SELECT 1"
        />
        <Stat
          label="Job feeds"
          value={
            failingSources === undefined
              ? "unknown"
              : `${(health.ingestion?.length ?? 0) - failingSources} / ${health.ingestion?.length ?? 0} ok`
          }
          hint="Failing, stale over 12h, or never run counts against"
        />
        <Stat
          label="Chunks without an embedding"
          value={index.chunksMissingEmbedding.toLocaleString()}
          hint={`of ${index.chunks.toLocaleString()}; filled by embeddings:repair`}
        />
        <Stat
          label="Users and jobs"
          value={`${totals.users.toLocaleString()} / ${totals.jobs.toLocaleString()}`}
        />
      </div>
    </section>
  );
}

export function IngestionSection({
  ingestion,
  now,
}: {
  ingestion: AdminOverview["ingestion"];
  now: Date;
}) {
  return (
    <section aria-labelledby="ingestion-heading" className="space-y-3">
      <h2 id="ingestion-heading" className="text-lg font-semibold">
        Job feeds
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {ingestion.map(({ source, minIntervalMs, runs }) => (
          <Card key={source}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                {source}
                {runs[0] ? <StatusBadge status={runs[0].status} /> : <StatusBadge status="NEVER" />}
              </CardTitle>
              <CardDescription>
                {runs[0] ? `Last run ${ago(runs[0].startedAt, now)}` : "No run on record"}, at most
                every {hours(minIntervalMs)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {runs.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Run <code>bun run cron:jobs:ingest</code> or check that the scheduler has{" "}
                  <code>CRON_SECRET</code>.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-md text-sm">
                    <caption className="sr-only">Recent {source} runs, newest first</caption>
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th scope="col" className="pb-2 font-medium">
                          Started
                        </th>
                        <th scope="col" className="pb-2 font-medium">
                          Status
                        </th>
                        <th scope="col" className="pb-2 text-right font-medium">
                          Took
                        </th>
                        <th scope="col" className="pb-2 text-right font-medium">
                          Seen / new / skipped
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => (
                        <tr key={run.id} className="border-t align-top">
                          <td className="py-2">
                            <time dateTime={run.startedAt.toISOString()}>
                              {ago(run.startedAt, now)}
                            </time>
                            {run.error ? (
                              <details className="mt-1">
                                <summary className="cursor-pointer text-xs text-destructive">
                                  Error
                                </summary>
                                <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap">
                                  {run.error}
                                </pre>
                              </details>
                            ) : null}
                          </td>
                          <td className="py-2">
                            <StatusBadge status={run.status} />
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {duration(run.startedAt, run.finishedAt)}
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {run.itemsSeen} / {run.itemsUpserted} / {run.itemsSkipped}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}

export function AiSection({ ai, now }: { ai: AdminOverview["ai"]; now: Date }) {
  return (
    <section aria-labelledby="ai-heading" className="space-y-3">
      <h2 id="ai-heading" className="text-lg font-semibold">
        AI requests, last 24 hours
      </h2>
      <Card>
        <CardContent className="overflow-x-auto">
          {ai.byFeature.length === 0 ? (
            <p className="text-sm text-muted-foreground">No AI requests in the last 24 hours.</p>
          ) : (
            <table className="w-full min-w-xl text-sm">
              <caption className="sr-only">AI requests by feature</caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="pb-2 font-medium">
                    Feature
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Requests
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Tokens in / out
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Avg latency
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Blocked
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Errors
                  </th>
                </tr>
              </thead>
              <tbody>
                {ai.byFeature.map((row) => (
                  <tr key={row.feature} className="border-t">
                    <td className="py-2">{row.feature}</td>
                    <td className="py-2 text-right tabular-nums">{row.requests}</td>
                    <td className="py-2 text-right tabular-nums">
                      {row.inputTokens.toLocaleString()} / {row.outputTokens.toLocaleString()}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {row.avgLatencyMs === null ? "—" : `${row.avgLatencyMs} ms`}
                    </td>
                    <td className="py-2 text-right tabular-nums">{row.blocked}</td>
                    <td
                      className={`py-2 text-right tabular-nums ${row.errors > 0 ? "text-destructive" : ""}`}
                    >
                      {row.errors}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {ai.recentFailures.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent failures and blocks</CardTitle>
            <CardDescription>No user or prompt is shown here, on purpose.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {ai.recentFailures.map((row) => (
                <li key={row.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <time
                    dateTime={row.createdAt.toISOString()}
                    className="w-28 shrink-0 text-xs text-muted-foreground"
                  >
                    {ago(row.createdAt, now)}
                  </time>
                  <span className="font-medium">{row.feature}</span>
                  <span className="text-muted-foreground">
                    {row.provider}, {row.model}
                    {row.byok ? ", own key" : ""}
                  </span>
                  <Badge variant={row.blocked ? "outline" : "destructive"}>
                    {row.blocked
                      ? `blocked: ${row.blockReason ?? "moderation"}`
                      : (row.errorCode ?? "error")}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}

export function IndexSection({ index }: { index: AdminOverview["index"] }) {
  return (
    <section aria-labelledby="index-heading" className="space-y-3">
      <h2 id="index-heading" className="text-lg font-semibold">
        Retrieval index
      </h2>
      <Card>
        <CardContent>
          {index.documentsByKind.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing indexed yet. <code>bun run cron:embeddings:backfill</code> builds it.
            </p>
          ) : (
            <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {index.documentsByKind.map(({ kind, count }) => (
                <div key={kind}>
                  <dt className="text-xs text-muted-foreground">{kind}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{count.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
