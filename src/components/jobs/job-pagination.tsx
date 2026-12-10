"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useQueryStates } from "nuqs";
import { useTransition } from "react";

import { Button } from "@/components/ui/button";
import { jobSearchParams } from "@/lib/job-search-params";

/**
 * Page controls.
 *
 * Driven through the same URL state as the filters, so "page 3 of remote Rust
 * jobs" is one link, and the browser's Back button steps through pages the way
 * people expect rather than leaving the list and the URL disagreeing.
 */
export function JobPagination({
  page,
  pages,
  total,
}: {
  page: number;
  pages: number;
  total: number;
}) {
  const [pending, startTransition] = useTransition();
  const [, setFilters] = useQueryStates(jobSearchParams, {
    shallow: false,
    startTransition,
    clearOnDefault: true,
  });

  if (pages <= 1) return null;

  function go(next: number) {
    void setFilters({ page: next === 1 ? null : next });
    // Pagination that leaves you halfway down the previous page is the oldest
    // bug in infinite-scroll-adjacent UI.
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <nav className="flex items-center justify-between gap-4" aria-label="Pagination">
      <p className="text-sm text-muted-foreground">
        Page {page} of {pages} · {total.toLocaleString()} postings
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1 || pending}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= pages || pending}
          onClick={() => go(page + 1)}
        >
          Next
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
