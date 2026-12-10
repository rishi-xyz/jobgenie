import { Card, CardContent } from "@/components/ui/card";
import { STAGE_ACCENTS, STAGE_LABELS } from "@/components/applications/stage-meta";
import { BOARD_STAGES, type FunnelStats } from "@/server/applications/query";
import { cn } from "@/lib/utils";

/**
 * The funnel.
 *
 * Measured from the event log — how far each application ever got — not from
 * where cards sit now. Counted the other way, a rejection after three
 * interviews shows as zero interviews, so the further someone gets, the worse
 * their numbers look.
 */
export function FunnelStatsPanel({ stats }: { stats: FunnelStats }) {
  if (stats.total === 0) return null;

  const widest = Math.max(...BOARD_STAGES.map((stage) => stats.reached[stage]), 1);

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Your funnel</h2>
          <p className="text-sm text-muted-foreground">
            {stats.active} active · {stats.rejected} rejected · {stats.withdrawn} withdrawn
          </p>
        </div>

        <div className="space-y-2">
          {BOARD_STAGES.map((stage, index) => {
            const count = stats.reached[stage];
            const conversion = stats.conversion.find((row) => row.stage === stage);

            return (
              <div key={stage} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-sm text-muted-foreground">
                  {STAGE_LABELS[stage]}
                </span>
                <div className="h-6 flex-1 overflow-hidden rounded bg-muted">
                  <div
                    className={cn("h-full rounded", STAGE_ACCENTS[stage])}
                    // Relative to the widest stage, which is the funnel's own
                    // mouth: a bar chart against 100% would be five slivers.
                    style={{ width: `${Math.max((count / widest) * 100, count > 0 ? 4 : 0)}%` }}
                  />
                </div>
                <span className="w-10 shrink-0 text-right text-sm tabular-nums">{count}</span>
                <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                  {index > 0 && conversion ? `${Math.round(conversion.rate * 100)}%` : ""}
                </span>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-muted-foreground">
          Counted by how far each application ever got, so a rejection after an interview still
          counts as an interview.
        </p>
      </CardContent>
    </Card>
  );
}
