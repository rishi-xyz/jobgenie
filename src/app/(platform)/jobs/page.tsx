import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { JobCard } from "@/components/jobs/job-card";
import { JobFilters } from "@/components/jobs/job-filters";
import { JobPagination } from "@/components/jobs/job-pagination";
import { RefreshMatchesButton } from "@/components/jobs/refresh-matches-button";
import { Card, CardContent } from "@/components/ui/card";
import { EmploymentType } from "@/generated/prisma/enums";
import { hasActiveFilters, loadJobSearchParams } from "@/lib/job-search-params";
import { requireOnboardedUser } from "@/server/auth/require-user";
import { listJobs, popularTags } from "@/server/jobs/query";

export const metadata: Metadata = {
  title: "Jobs · JobGenie",
  description: "Postings from four job boards, scored against your profile and resume.",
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="gradient-title text-4xl font-bold md:text-5xl">Jobs</h1>
          <p className="text-sm text-muted-foreground">
            Postings from four boards, scored against your profile and resume.
          </p>
        </div>
        <RefreshMatchesButton />
      </div>

      <JobFilters
        sources={page.bySource}
        employmentTypes={Object.values(EmploymentType)}
        tags={tags}
      />

      {unscored ? (
        <Card className="border-dashed">
          <CardContent className="p-4 text-sm text-muted-foreground">
            These postings have not been scored for you yet. Matching runs every few hours — or use{" "}
            <strong>Refresh matches</strong> to do it now.
          </CardContent>
        </Card>
      ) : null}

      {page.jobs.length === 0 ? (
        <EmptyState filtered={hasActiveFilters(params)} />
      ) : (
        <div className="space-y-3">
          {page.jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}

      <JobPagination page={page.page} pages={page.pages} total={page.total} />
    </div>
  );
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <Card className="border-dashed">
      <CardContent className="space-y-2 p-8 text-center">
        <p className="font-medium">
          {filtered ? "No postings match those filters" : "No postings yet"}
        </p>
        <p className="text-sm text-muted-foreground">
          {filtered
            ? "Try clearing a filter, or widening the date range."
            : /**
               * The honest empty state. An un-ingested database is the normal
               * state of a fresh install, and "no jobs found" with no
               * explanation sends people looking for a bug in the filters.
               */
              "Nothing has been ingested yet. Run bun run cron jobs:ingest, or wait for the schedule."}
        </p>
      </CardContent>
    </Card>
  );
}
