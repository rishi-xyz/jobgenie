import { AlertCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AddApplicationDialog } from "@/components/applications/add-application-dialog";
import { ApplicationBoardView } from "@/components/applications/application-board";
import { FunnelStatsPanel } from "@/components/applications/funnel-stats";
import { STAGE_LABELS } from "@/components/applications/stage-meta";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { getApplicationBoard } from "@/server/applications/query";

export const metadata: Metadata = {
  title: "Applications · JobGenie",
  description: "Track every application through screening, interviews and offers.",
};

/**
 * The tracker.
 *
 * `Application` and `ApplicationEvent` have been in the schema from the start
 * with nothing reading or writing them; this is the screen they were for.
 */
export default async function ApplicationsPage() {
  const user = await requireOnboardedUser("/applications");
  const board = await getApplicationBoard(user.id);

  const empty = board.stats.total === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="gradient-title text-4xl font-bold md:text-5xl">Applications</h1>
          <p className="text-sm text-muted-foreground">
            Drag a card, or use its stage dropdown. Every move is kept in the timeline.
          </p>
        </div>
        <AddApplicationDialog />
      </div>

      {empty ? (
        <Card className="border-dashed">
          <CardContent className="space-y-2 p-8 text-center">
            <p className="font-medium">Nothing tracked yet</p>
            <p className="text-sm text-muted-foreground">
              Save a posting from{" "}
              <Link href="/jobs" className="underline underline-offset-4">
                the job board
              </Link>
              , or add one you found elsewhere.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {board.dueSoon.length > 0 ? (
            <Card>
              <CardContent className="space-y-2 p-5">
                <h2 className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  Needs attention
                </h2>
                <ul className="space-y-1.5">
                  {board.dueSoon.map((card) => (
                    <li key={card.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Link
                        href={`/applications/${card.id}`}
                        className="font-medium hover:underline"
                      >
                        {card.title}
                      </Link>
                      <span className="text-muted-foreground">at {card.company}</span>
                      <Badge variant={card.overdue ? "destructive" : "secondary"}>
                        {card.overdue ? "Overdue" : "Due soon"}
                      </Badge>
                      <span className="text-muted-foreground">
                        {card.nextAction ?? "Follow up"}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <ApplicationBoardView board={board} />

          {board.closed.length > 0 ? (
            <Card>
              <CardContent className="space-y-2 p-5">
                <h2 className="font-semibold">Closed</h2>
                <ul className="flex flex-wrap gap-2">
                  {board.closed.map((card) => (
                    <li key={card.id}>
                      <Link
                        href={`/applications/${card.id}`}
                        className="inline-flex items-center gap-2 rounded-md border px-2 py-1 text-sm hover:bg-muted"
                      >
                        <span className="font-medium">{card.title}</span>
                        <span className="text-muted-foreground">{card.company}</span>
                        <Badge variant="outline">{STAGE_LABELS[card.stage]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <FunnelStatsPanel stats={board.stats} />
        </>
      )}
    </div>
  );
}
