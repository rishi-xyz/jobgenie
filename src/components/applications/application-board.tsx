"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { formatDistanceToNowStrict } from "date-fns";
import { AlertCircle, Building2, ExternalLink, GripVertical, MapPin } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";

import { moveApplication } from "@/actions/applications";
import { ALL_STAGES, STAGE_ACCENTS, STAGE_LABELS } from "@/components/applications/stage-meta";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ApplicationStage } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";
import { formatSalary } from "@/lib/job-format";
import type { ApplicationBoard, ApplicationCard } from "@/server/applications/query";

/**
 * The kanban board.
 *
 * `useOptimistic` moves the card the instant it is dropped and rolls back if
 * the action fails. Waiting for a round trip before the card moves is the
 * thing that makes a drag-and-drop board feel broken — and the server is the
 * one writing the timeline event, so there is a round trip either way.
 *
 * Every card also carries a stage dropdown. That is not redundancy: dragging
 * is a mouse gesture, and a board that can only be operated by dragging cannot
 * be operated at all by someone using a screen reader or a keyboard. dnd-kit's
 * KeyboardSensor helps, but an explicit control is clearer than remembering
 * that space-then-arrow moves a card.
 */
export function ApplicationBoardView({ board }: { board: ApplicationBoard }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<ApplicationCard | null>(null);

  const [columns, moveOptimistically] = useOptimistic(
    board.columns,
    (state, { id, stage }: { id: string; stage: ApplicationStage }) => {
      const card = state.flatMap((column) => column.applications).find((item) => item.id === id);
      if (!card) return state;

      return state.map((column) => ({
        ...column,
        applications:
          column.stage === stage
            ? [{ ...card, stage }, ...column.applications.filter((item) => item.id !== id)]
            : column.applications.filter((item) => item.id !== id),
      }));
    },
  );

  const sensors = useSensors(
    // A few pixels of slop, or every click on a card's link counts as a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  function move(id: string, stage: ApplicationStage, from: ApplicationStage) {
    if (stage === from) return;

    startTransition(async () => {
      moveOptimistically({ id, stage });
      try {
        await moveApplication(id, stage);
        // The server's revalidate is what makes the move durable in the page's
        // own data; without this the optimistic state reverts on the next
        // render.
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not move that application");
        router.refresh();
      }
    });
  }

  function onDragStart(event: DragStartEvent) {
    const card = columns
      .flatMap((column) => column.applications)
      .find((item) => item.id === event.active.id);
    setDragging(card ?? null);
  }

  function onDragEnd(event: DragEndEvent) {
    setDragging(null);
    const stage = event.over?.id as ApplicationStage | undefined;
    const card = columns
      .flatMap((column) => column.applications)
      .find((item) => item.id === event.active.id);

    // Dropped outside any column: nothing happened, which is what the user
    // meant by letting go over empty space.
    if (!stage || !card) return;
    move(card.id, stage, card.stage);
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => `Picked up application ${active.id}`,
          onDragOver: ({ over }) =>
            over ? `Over ${STAGE_LABELS[over.id as ApplicationStage]}` : "Not over a column",
          onDragEnd: ({ over }) =>
            over ? `Moved to ${STAGE_LABELS[over.id as ApplicationStage]}` : "Left where it was",
          onDragCancel: () => "Move cancelled",
        },
      }}
    >
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {columns.map((column) => (
          <Column
            key={column.stage}
            stage={column.stage}
            applications={column.applications}
            onMove={move}
          />
        ))}
      </div>

      {/* The dragged card follows the cursor instead of leaving a hole. */}
      <DragOverlay>
        {dragging ? <CardBody card={dragging} dragging onMove={() => {}} /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({
  stage,
  applications,
  onMove,
}: {
  stage: ApplicationStage;
  applications: ApplicationCard[];
  onMove: (id: string, stage: ApplicationStage, from: ApplicationStage) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });

  return (
    <section
      ref={setNodeRef}
      aria-label={STAGE_LABELS[stage]}
      className={cn(
        "flex min-h-[8rem] flex-col gap-2 rounded-lg border bg-muted/30 p-2 transition-colors",
        isOver && "border-brand bg-brand/5",
      )}
    >
      <header className="flex items-center gap-2 px-1 py-1">
        <span className={cn("h-2 w-2 rounded-full", STAGE_ACCENTS[stage])} aria-hidden="true" />
        <h2 className="text-sm font-medium">{STAGE_LABELS[stage]}</h2>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {applications.length}
        </span>
      </header>

      {applications.length === 0 ? (
        <p className="px-1 py-6 text-center text-xs text-muted-foreground">Nothing here</p>
      ) : (
        applications.map((card) => <DraggableCard key={card.id} card={card} onMove={onMove} />)
      )}
    </section>
  );
}

function DraggableCard({
  card,
  onMove,
}: {
  card: ApplicationCard;
  onMove: (id: string, stage: ApplicationStage, from: ApplicationStage) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id });

  return (
    <div ref={setNodeRef} className={cn(isDragging && "opacity-40")}>
      <CardBody card={card} handleProps={{ ...attributes, ...listeners }} onMove={onMove} />
    </div>
  );
}

function CardBody({
  card,
  handleProps,
  dragging,
  onMove,
}: {
  card: ApplicationCard;
  handleProps?: Record<string, unknown>;
  dragging?: boolean;
  onMove: (id: string, stage: ApplicationStage, from: ApplicationStage) => void;
}) {
  const salary = formatSalary(card);

  return (
    <article
      className={cn(
        "space-y-2 rounded-md border bg-background p-3 shadow-sm",
        dragging && "rotate-1 shadow-lg",
      )}
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          aria-label={`Move ${card.title}`}
          className="-ml-1 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted"
          {...handleProps}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm leading-tight font-medium">
            <Link href={`/applications/${card.id}`} className="hover:underline">
              {card.title}
            </Link>
          </h3>
          <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
            <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
            {card.company}
          </p>
        </div>

        {card.score !== null ? (
          <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
            {Math.round(card.score)}
          </span>
        ) : null}
      </div>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {card.isRemote || card.location ? (
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {card.isRemote ? "Remote" : card.location}
          </span>
        ) : null}
        {salary ? <span>{salary}</span> : null}
        {card.appliedAt ? (
          <span>applied {formatDistanceToNowStrict(card.appliedAt)} ago</span>
        ) : null}
      </p>

      {card.nextAction ? (
        <p
          className={cn(
            "flex items-start gap-1 text-xs",
            card.overdue ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
          )}
        >
          {card.overdue ? (
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          ) : null}
          <span className="line-clamp-2">{card.nextAction}</span>
        </p>
      ) : null}

      <div className="flex items-center gap-1">
        {/* The accessible path to the same move the drag performs. */}
        <Select
          value={card.stage}
          onValueChange={(value) => onMove(card.id, value as ApplicationStage, card.stage)}
        >
          <SelectTrigger className="h-7 flex-1 text-xs" aria-label={`Stage for ${card.title}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ALL_STAGES.map((stage) => (
              <SelectItem key={stage} value={stage} className="text-xs">
                {STAGE_LABELS[stage]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {card.url ? (
          <a
            href={card.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open the posting for ${card.title}`}
            className="rounded p-1.5 text-muted-foreground hover:bg-muted"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </div>

      {card.jobId === null ? (
        <Badge variant="outline" className="text-[10px]">
          Added by hand
        </Badge>
      ) : null}
    </article>
  );
}
