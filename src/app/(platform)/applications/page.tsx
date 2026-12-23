import { AlertCircle, ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AddApplicationDialog } from "@/components/applications/add-application-dialog";
import { ApplicationBoardView } from "@/components/applications/application-board";
import { FunnelStatsPanel } from "@/components/applications/funnel-stats";
import { STAGE_LABELS } from "@/components/applications/stage-meta";
import { EmptyState } from "@/components/globals/empty-state";
import { PageHeader } from "@/components/globals/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { getApplicationBoard } from "@/server/applications/query";

export const metadata: Metadata = {
  title: "Applications | JobGenie",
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
      <PageHeader
        title="Applications"
        description="Drag a card, or change its stage from the menu on it. Every move is kept in the timeline."
        actions={<AddApplicationDialog />}
      />

      {empty ? (
        <EmptyState
          icon={ClipboardList}
          title="Nothing tracked yet"
          description="Save a posting from the job board, or add one you found elsewhere."
          action={
            <Button asChild variant="outline">
              <Link href="/jobs">Browse jobs</Link>
            </Button>
          }
        />
      ) : (
        <>
          {board.dueSoon.length > 0 ? (
            <Card>
              <CardContent className="space-y-3">
                <h2 className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="size-4 text-warning" aria-hidden="true" />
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
              <CardContent className="space-y-3">
                <h2 className="font-semibold">Closed</h2>
                <ul className="flex flex-wrap gap-2">
                  {board.closed.map((card) => (
                    <li key={card.id}>
                      <Link
                        href={`/applications/${card.id}`}
                        className="inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm transition-colors hover:bg-accent"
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
