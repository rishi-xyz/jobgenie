import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { EmptyState } from "@/components/globals/empty-state";
import { PageHeader } from "@/components/globals/page-header";
import { JobCard } from "@/components/jobs/job-card";
import { JobFilters } from "@/components/jobs/job-filters";
import { JobPagination } from "@/components/jobs/job-pagination";
import { RefreshMatchesButton } from "@/components/jobs/refresh-matches-button";
import { EmploymentType } from "@/generated/prisma/enums";
import { hasActiveFilters, loadJobSearchParams } from "@/lib/job-search-params";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { listJobs, popularTags } from "@/server/jobs/query";

export const metadata: Metadata = {
  title: "Jobs | JobGenie",
  description: "Postings from four job boards, scored against your profile.",
};

/**
 * The job board.
 *
 * Filtering, sorting and pagination all happen in Postgres against the URL's
 * own state, so this page re-runs on the server for every change — which is
 * why the filter bar sets `shallow: false`. The alternative, fetching every
 * posting and filtering in the browser, would ship a megabyte of JSON to rank
 * twenty cards.
 */
export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireOnboardedUser("/jobs");
  const params = await loadJobSearchParams(searchParams);

  const [page, tags] = await Promise.all([
    listJobs(
      user.id,
      {
        q: params.q || null,
        remote: params.remote,
        sources: params.source,
        employmentTypes: params.type,
        workModes: params.mode,
        tags: params.tag,
        salaryMin: params.salary,
        postedWithinDays: params.within,
        minScore: params.score,
        savedOnly: params.saved,
      },
      { sort: params.sort, page: params.page },
    ),
    popularTags(16),
  ]);

  const unscored = page.jobs.length > 0 && page.jobs.every((job) => job.score === null);

  const filtered = hasActiveFilters(params);

  return (
    <div className="group/jobs space-y-6">
      <PageHeader
        title="Jobs"
        description="Postings from four boards, scored against your profile."
        actions={<RefreshMatchesButton />}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_16rem] xl:gap-8">
        <section aria-label="Filters" className="xl:sticky xl:top-20 xl:order-2">
          <JobFilters
            sources={page.bySource}
            employmentTypes={Object.values(EmploymentType)}
            tags={tags}
          />
        </section>

        {/* Filtering is a round trip to Postgres. Dimming the list says the
            click landed while the old results are still on screen. */}
        <section
          aria-label="Postings"
          className="min-w-0 space-y-4 transition-opacity group-has-[[data-pending]]/jobs:opacity-50"
        >
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {page.total.toLocaleString("en")} {page.total === 1 ? "posting" : "postings"}
            {filtered ? " match your filters" : ""}
          </p>

          {unscored ? (
            <p className="rounded-lg bg-accent px-4 py-3 text-sm text-accent-foreground">
              These postings have not been scored for you yet. Matching runs every few hours, or use{" "}
              <strong>Refresh matches</strong> to do it now.
            </p>
          ) : null}

          {page.jobs.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={filtered ? "No postings match those filters" : "No postings yet"}
              description={
                filtered
                  ? "Try clearing a filter, or widening the date range."
                  : /**
                     * The honest empty state. An un-ingested database is the
                     * normal state of a fresh install, and "no jobs found" with
                     * no explanation sends people looking for a bug in the
                     * filters.
                     */
                    "Nothing has been ingested yet. Run bun run cron jobs:ingest, or wait for the schedule."
              }
            />
          ) : (
            <div className="space-y-3">
              {page.jobs.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </div>
          )}

          <JobPagination page={page.page} pages={page.pages} />
        </section>
      </div>
    </div>
  );
}
