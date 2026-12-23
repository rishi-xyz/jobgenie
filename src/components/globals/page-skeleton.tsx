import { Skeleton } from "@/components/ui/skeleton";

/** The outline of a page while its data loads: a heading, then cards. */
export function PageSkeleton({ heading = true }: { heading?: boolean }) {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading</span>
      {heading ? (
        <div className="space-y-2">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-5 w-full max-w-md" />
        </div>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-36 rounded-xl" />
        <Skeleton className="h-36 rounded-xl" />
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}
