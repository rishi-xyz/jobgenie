"use client";

import { Check, Search, SlidersHorizontal, X } from "lucide-react";
import { useQueryStates } from "nuqs";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { attributionFor } from "@/server/jobs/attribution";
import { jobSearchParams } from "@/lib/job-search-params";
import { formatEmploymentType } from "@/lib/job-format";
import { cn } from "@/lib/utils";
import type { EmploymentType, JobSource } from "@/generated/prisma/enums";

/**
 * The filter bar.
 *
 * State lives in the URL, through the same parser map the page parses with, so
 * a filtered search is a link: shareable, bookmarkable, and intact after a
 * refresh or a trip to a posting and back. Component state would lose all of
 * that, and the server could not read it at all.
 *
 * `shallow: false` is the important part. By default nuqs updates the URL
 * without telling the server, which is right for a client-filtered list and
 * wrong here: filtering happens in Postgres, so the server component has to
 * re-run. `useTransition` gives that round trip a visible pending state.
 */

const WITHIN_OPTIONS = [
  { value: "0", label: "Any time" },
  { value: "1", label: "Last 24 hours" },
  { value: "3", label: "Last 3 days" },
  { value: "7", label: "Last week" },
  { value: "30", label: "Last month" },
];

const SORT_OPTIONS = [
  { value: "match", label: "Best match" },
  { value: "recent", label: "Most recent" },
  { value: "salary", label: "Highest salary" },
  { value: "relevance", label: "Most relevant" },
];

export function JobFilters({
  sources,
  employmentTypes,
  tags,
}: {
  sources: { source: JobSource; count: number }[];
  employmentTypes: EmploymentType[];
  tags: { tag: string; count: number }[];
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [filters, setFilters] = useQueryStates(jobSearchParams, {
    shallow: false,
    startTransition,
    // Every filter change resets to the first page: page 7 of a different
    // result set is a different, usually empty, set of postings.
    clearOnDefault: true,
  });

  function toggle<T extends string>(current: T[], value: T): T[] {
    return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  }

  const activeCount =
    [filters.remote, filters.saved, filters.score !== null, filters.salary !== null].filter(Boolean)
      .length +
    filters.source.length +
    filters.type.length +
    filters.tag.length;
  const active = activeCount > 0 || filters.q.length > 0 || filters.within !== null;

  return (
    // The page dims its results while this is set; see jobs/page.tsx.
    <div className="space-y-4" data-pending={pending ? "" : undefined}>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
          void setFilters({ q: value || null, page: null });
        }}
      >
        <div className="relative min-w-0 flex-1">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          {/**
           * Uncontrolled, and submitted rather than synced on every keystroke:
           * each change is a full-text search plus a count query in Postgres,
           * so per-character filtering would be one round trip per letter
           * typed. The `key` makes "Clear filters" reset the box, which is the
           * one case where the URL has to win over what was typed.
           */}
          <Input
            key={filters.q}
            name="q"
            type="search"
            defaultValue={filters.q}
            placeholder="Title, company or skill"
            aria-label="Search postings"
            className="pl-9"
          />
        </div>
        <Button type="submit" disabled={pending}>
          Search
        </Button>
      </form>

      <div className="grid grid-cols-2 gap-2 xl:grid-cols-1 xl:gap-4">
        <div className="space-y-1.5">
          <p className="text-sm font-medium max-xl:sr-only">Sort by</p>
          <Select
            value={filters.sort}
            onValueChange={(value) =>
              void setFilters({ sort: value as typeof filters.sort, page: null })
            }
          >
            <SelectTrigger aria-label="Sort postings">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <p className="text-sm font-medium max-xl:sr-only">Date posted</p>
          <Select
            value={String(filters.within ?? 0)}
            onValueChange={(value) =>
              void setFilters({ within: Number(value) || null, page: null })
            }
          >
            <SelectTrigger aria-label="Filter by date posted">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WITHIN_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 xl:hidden">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls="job-filter-groups"
          onClick={() => setOpen((previous) => !previous)}
        >
          <SlidersHorizontal aria-hidden="true" />
          {activeCount > 0 ? `Filters (${activeCount} on)` : "Filters"}
        </Button>
        {active ? clearButton() : null}
      </div>

      {/* Always open beside the list on wide screens; folded above it on narrow
          ones, where thirty chips would push every posting off the page. */}
      <div id="job-filter-groups" className={cn("space-y-5 xl:block", open ? "block" : "hidden")}>
        <FilterGroup label="Show">
          <FilterChip
            label="Remote only"
            active={filters.remote}
            onClick={() => void setFilters({ remote: !filters.remote || null, page: null })}
          />
          <FilterChip
            label="Scored 60 or more"
            active={filters.score !== null}
            onClick={() => void setFilters({ score: filters.score ? null : 60, page: null })}
          />
          <FilterChip
            label="Saved"
            active={filters.saved}
            onClick={() => void setFilters({ saved: !filters.saved || null, page: null })}
          />
        </FilterGroup>

        <FilterGroup label="Type">
          {employmentTypes.map((type) => (
            <FilterChip
              key={type}
              label={formatEmploymentType(type)}
              active={filters.type.includes(type)}
              onClick={() => void setFilters({ type: toggle(filters.type, type), page: null })}
            />
          ))}
        </FilterGroup>

        {tags.length > 0 ? (
          <FilterGroup label="Skills">
            {tags.map(({ tag }) => (
              <FilterChip
                key={tag}
                label={tag}
                active={filters.tag.includes(tag)}
                onClick={() => void setFilters({ tag: toggle(filters.tag, tag), page: null })}
              />
            ))}
          </FilterGroup>
        ) : null}

        {sources.length > 0 ? (
          <FilterGroup label="Board">
            {sources.map(({ source, count }) => (
              <FilterChip
                key={source}
                label={`${attributionFor(source)?.name ?? source} (${count})`}
                active={filters.source.includes(source)}
                onClick={() =>
                  void setFilters({ source: toggle(filters.source, source), page: null })
                }
              />
            ))}
          </FilterGroup>
        ) : null}

        {active ? <div className="max-xl:hidden">{clearButton()}</div> : null}
      </div>
    </div>
  );

  function clearButton() {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() =>
          void setFilters({
            q: null,
            remote: null,
            source: null,
            type: null,
            mode: null,
            tag: null,
            salary: null,
            within: null,
            score: null,
            saved: null,
            page: null,
          })
        }
      >
        <X aria-hidden="true" />
        Clear filters
      </Button>
    );
  }
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </fieldset>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full border px-3 text-xs transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:h-10 pointer-coarse:text-sm",
        active
          ? "border-primary bg-primary font-medium text-primary-foreground"
          : "border-input bg-card hover:bg-accent",
      )}
    >
      {active ? <Check className="size-3" aria-hidden="true" /> : null}
      {label}
    </button>
  );
}
